import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Flight } from '../src/flight.ts'
import { Lens } from '../src/render/lens.ts'

const idle = { thrust: 0, strafe: 0, rise: 0, boost: false, yaw: 0, pitch: 0 }
const look = [1, 1, 1, 1]

test('grazing shot starts level in Free flight and stays at 7.6 Rs until steered', () => {
  const f = new Flight()
  f.flyby()
  f.grazing()
  const frame = () => f.frame(716 / 764, 764, look).frame.slice()
  const start = frame()
  assert.equal(f.mode, 'free')
  assert.equal(f.camera, 'Chase')
  assert.equal(f.speed, 0)
  assert.equal(f.radius, 7.6)
  assert.ok(start[1] > 0.75 && start[1] < 0.83)
  assert.ok(start[12] < -0.92 && Math.abs(start[13] + 0.052) < 0.005)
  for (let i = 0; i < 180; i++) f.update(1 / 60, idle)
  const later = frame()
  assert.deepEqual(start.slice(0, 3), later.slice(0, 3))
  assert.deepEqual(start.slice(4, 16), later.slice(4, 16))
  f.update(0.1, { ...idle, thrust: 1, pitch: -1 })
  assert.notEqual(frame()[13], later[13])
  assert.ok(f.speed > 0)
})

function silhouette(f: Flight, aspect: number) {
  const { frame } = f.frame(aspect, 900, look)
  const toward = (i: number) =>
    -(frame[i] * frame[0] + frame[i + 1] * frame[1] + frame[i + 2] * frame[2]) / f.radius
  const b = (1.5 * Math.sqrt(3) * Math.sqrt(1 - 1 / f.radius)) / f.radius
  const diameter = Math.tan(Math.asin(b)) / (toward(12) * frame[11])
  const x = toward(4) / (2 * toward(12) * frame[11] * aspect)
  const y = toward(8) / (2 * toward(12) * frame[11])
  return { x, y, diameter }
}

test('opening drift keeps the shadow recognizable on both narrow and wide displays', () => {
  const f = new Flight()
  for (const time of [0, 6, 13, 19, 27, 41, 50]) {
    f.time = time
    for (const aspect of [0.42, 0.63, 0.75, 0.938, 1.15, 1.6, 2.3]) {
      const { x, y, diameter } = silhouette(f, aspect)
      const at = 'aspect=' + aspect + ' t=' + time
      assert.ok(Math.abs(x) < 0.1 && Math.abs(y) < 0.075, 'lost center at ' + at)
      assert.ok(Math.abs(x) + diameter / (2 * aspect) < 0.494, 'clipped limb at ' + at)
      assert.ok(diameter / Math.min(1, aspect) > 0.47 && diameter < 0.68, 'opening scale at ' + at)
    }
  }
})

// Project both halves of the actual critical curve. Testing a cone
// centered on the origin misses the spin-induced shift toward the edge.
function projectedBounds(f: Flight, aspect: number, spin: number) {
  const { frame } = f.frame(aspect, 900, look)
  const lens = new Lens().uniforms(frame, spin, 0)
  const c = frame[2] / f.radius
  const s = frame[1] / f.radius
  const positions = []
  for (let k = 0; k <= 128; k++) {
    const angle = lens[36] - lens[40 + k]
    const x = k / 64 - 1
    for (const sign of [-1, 1]) {
      const y = Math.sqrt(1 - x * x) * sign
      function axis(i: number) {
        const inward = -frame[i + 1] * s - frame[i + 2] * c
        const tangent = x * frame[i] + y * (frame[i + 1] * c - frame[i + 2] * s)
        return Math.cos(angle) * inward + Math.sin(angle) * tangent
      }
      positions.push(axis(4) / (2 * axis(12) * frame[11] * aspect))
    }
  }
  return [Math.min(...positions), Math.max(...positions)]
}

test('the whole Kerr shadow fits from a portrait phone to an ultrawide display', () => {
  const f = new Flight()
  for (const spin of [0, 0.6, 0.999]) {
    for (const time of [0, 12, 27]) {
      f.time = time
      for (const aspect of [0.42, 0.46, 0.68, 0.79, 0.92, 1, 1.2, 1.42, 1.6, 2.3]) {
        const [left, right] = projectedBounds(f, aspect, spin)
        const at = 'spin=' + spin + ', aspect=' + aspect + ', t=' + time
        assert.ok(left > -0.49 && right < 0.49, 'clipped Kerr limb ' + [left, right] + ' at ' + at)
        assert.ok((right - left) * Math.max(1, aspect) > 0.46, 'lost apparent scale at ' + at)
      }
    }
  }
})

test('zoom out never grows the shadow on the way to 72 Rs', () => {
  for (const time of [0, 12, 27]) {
    for (const aspect of [0.42, 0.72, 0.938, 1.6]) {
      const f = new Flight()
      f.time = time
      f.drag(0.01, 0)
      let last = silhouette(f, aspect).diameter
      for (let r = 20; r <= 72; r += 0.25) {
        f.radius = r
        const { diameter } = silhouette(f, aspect)
        assert.ok(diameter < last, 'zoom reverses at ' + r + ' Rs, aspect=' + aspect)
        last = diameter
      }
    }
  }
})

// Keep a margin beyond the capture cone in at least one corner of the
// image while flying straight in. A single visible pixel at the corner
// would still feel like a black frame. Manual steering remains unrestricted.
function visible(frame: Float32Array, radius: number) {
  const aperture = (1.5 * Math.sqrt(3) * Math.sqrt(1 - 1 / radius)) / radius
  const margin = Math.asin(aperture) + 0.12
  const dot = (i: number) =>
    -(frame[0] * frame[i] + frame[1] * frame[i + 1] + frame[2] * frame[i + 2]) / radius
  const x = frame[11] * frame[7]
  const y = frame[11]
  const corner = dot(12) - x * Math.abs(dot(4)) - y * Math.abs(dot(8))
  return corner / Math.hypot(1, x, y) < Math.cos(margin)
}

test('forward thrust from the opening shot grazes the limb in Free flight', () => {
  for (const aspect of [0.46, 0.68, 0.72, 0.93, 1.1, 1.12, 1.6, 2.0]) {
    for (const time of [0, 27]) {
      const f = new Flight()
      f.time = time
      f.frame(aspect, 900, look)
      f.select('free')
      for (let tick = 0; tick < 701; tick++) {
        f.update(1 / 60, { ...idle, thrust: 1 })
        const { frame } = f.frame(aspect, 900, look)
        assert.ok(
          visible(frame, f.radius),
          'dark frame at aspect=' + aspect + ' time=' + time + ' tick=' + tick,
        )
      }
    }
  }
})

function shot(f: Flight, aspect: number) {
  const { frame, ship } = f.frame(aspect, 900, look)
  assert.ok(ship)
  return { frame: frame.slice(), x: 0.5 * ship[12] / ship[15], y: 0.5 * ship[13] / ship[15] }
}

function watchTour(aspect: number, hz: number) {
  const f = new Flight()
  f.tour()
  let last = shot(f, aspect)
  const first = last.frame[34]
  assert.ok(first > 0.14 && first < 0.39, 'launch should be beside the ship')
  let vx = 0, vy = 0, travel = 0, crossings = 0
  for (let tick = 1; tick <= 150 * hz; tick++) {
    const mode = f.mode
    f.update(1 / hz, idle)
    const next = shot(f, aspect)
    const a = last.frame, b = next.frame
    const at = ' at ' + tick / hz + 's, aspect ' + aspect
    // Check the projected hub itself. The lens can be perfectly smooth
    // while the ship traverses a fifth of the screen in one second.
    const dx = (next.x - last.x) * hz, dy = (next.y - last.y) * hz
    assert.ok(Math.hypot(dx, dy) < 0.085, 'ship rushed across frame' + at)
    assert.ok(Math.hypot(dx - vx, dy - vy) * hz < 0.12, 'ship lurched' + at)
    vx = dx
    vy = dy
    travel += Math.hypot(dx, dy) / hz
    assert.ok(Math.abs(f.radius - Math.hypot(a[0], a[1], a[2])) * hz < 3.12, 'teleport' + at)
    const shift = Math.hypot(b[12] - a[12], b[13] - a[13], b[14] - a[14])
    assert.ok(shift * hz < 0.24 && Math.abs(b[11] / a[11] - 1) * hz < 0.18, 'camera cut' + at)
    assert.ok(Math.abs(b[34] / a[34] - 1) * hz < 0.6, 'jump in projected ship size' + at)
    assert.ok(Math.abs(b[21] - a[21]) * hz < 0.18, 'abrupt change of plasma clock' + at)
    crossings += Number(mode !== f.mode)
    last = next
  }
  assert.equal(crossings, 2)
  assert.ok(travel > 1.6, 'ship stays pinned to the screen')
  assert.ok(!f.touring && f.mode === 'orbit' && Math.abs(f.radius - 19.65) < 0.001)
}

test('tour skims the plasma, dives toward the inner rim and crosses below the disk', () => {
  const f = new Flight()
  f.tour()
  let tick = 0
  function at(seconds: number) {
    for (; tick < seconds * 30; tick++) f.update(1 / 30, idle)
    const { frame } = shot(f, 1.6)
    return { height: frame[1], size: frame[34], radius: f.radius, mode: f.mode }
  }
  const launch = at(0)
  const wide = at(12)
  assert.ok(wide.size < launch.size / 12 && wide.height > 8, 'lost the wide view')
  const skim = at(41)
  assert.equal(skim.mode, 'surf')
  assert.ok(skim.radius < 8.5 && skim.height > 0 && skim.height < 0.3, 'missed the plasma skim')
  assert.ok(at(57).size > 0.08, 'no close pass alongside the ship in Surf')
  assert.ok(at(76).radius < 5.5, 'never reached the inner rim')
  assert.ok(at(120).height < -3 && f.touring, 'missed the underside of the disk')
})

test('tour pulls clear of the ring, climbs and dives into real Disk Surf without a cut', () => {
  for (const [aspect, hz] of [[0.46, 30], [1, 24], [1.6, 60], [2.39, 120]]) watchTour(aspect, hz)
})

test('a paused tour holds its pose, genuine pilot input takes over at any point', () => {
  const changes: ((flight: Flight) => void)[] = [
    (f) => f.drag(0.22, -0.13),
    (f) => f.zoom(0.05),
    (f) => f.select(f.mode),
    (f) => {
      f.camera = 'Pilot'
    },
    (f) => f.update(1 / 60, { ...idle, thrust: 1 }),
    (f) => f.update(1 / 60, { ...idle, rise: 1 }),
    (f) => f.update(1 / 60, { ...idle, boost: true }),
  ]
  for (const tick of [45, 19 * 30, 30 * 30, 54 * 30, 76 * 30, 100 * 30, 139 * 30]) {
    for (const change of changes) {
      const f = new Flight()
      f.tour()
      for (let i = 0; i < tick; i++) f.update(1 / 30, idle)
      const pose = f.frame(1.6, 480, look).frame.slice()
      f.update(0, idle)
      f.drag(0, 0)
      f.zoom(0)
      assert.ok(f.touring)
      assert.deepEqual(f.frame(1.6, 480, look).frame, pose)
      const r = f.radius
      change(f)
      assert.ok(!f.touring && Math.abs(f.radius - r) < 0.08, 'pilot takeover cut or ignored')
    }
  }
})

test('releasing the tour during a bank or a partial mode change preserves the view', () => {
  for (const aspect of [0.46, 1.6]) {
    for (const second of [0.5, 24, 29.75, 30.25, 55, 75, 88, 99.75, 100.25, 132]) {
      const f = new Flight()
      f.tour()
      for (let i = 0; i < second * 60; i++) f.update(1 / 60, idle)
      const start = shot(f, aspect)
      f.select(f.mode)
      assert.deepEqual(shot(f, aspect), start)
      f.update(1 / 60, idle)
      const next = shot(f, aspect)
      for (const i of [4, 8, 12]) {
        const delta = [i, i + 1, i + 2].map((k) => next.frame[k] - start.frame[k])
        assert.ok(Math.hypot(...delta) < 0.005, 'camera jerk at ' + second)
      }
      assert.ok(Math.abs(next.frame[11] / start.frame[11] - 1) < 0.005, 'lens jerk at ' + second)
      assert.ok(Math.hypot(next.x - start.x, next.y - start.y) < 0.002, 'ship jerk at ' + second)
    }
  }
})
