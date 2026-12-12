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

function watchTour(aspect: number) {
  const f = new Flight()
  f.tour()
  const shot = () => f.frame(aspect, 900, look).frame.slice()
  let last = shot()
  const first = last[34]
  assert.ok(first > 0.14 && first < 0.39, 'launch should be beside the ship')
  for (let tick = 1; tick <= 65 * 60; tick++) {
    f.update(1 / 60, idle)
    const next = shot()
    const at = ' at ' + tick / 60 + 's'
    assert.ok(Math.abs(f.radius - Math.hypot(last[0], last[1], last[2])) < 0.052, 'teleport' + at)
    const shift = Math.hypot(next[12] - last[12], next[13] - last[13], next[14] - last[14])
    assert.ok(shift < 0.018 && Math.abs(next[11] / last[11] - 1) < 0.027, 'camera cut' + at)
    assert.ok(Math.abs(next[34] / last[34] - 1) < 0.036, 'jump in projected ship size' + at)
    if (tick === 12 * 60) {
      assert.ok(next[34] < first / 12 && next[1] > 8, 'lost the wide view')
    }
    if (tick === 34 * 60) {
      assert.ok(f.touring && f.mode === 'surf' && f.radius < 8.5 && next[1] < 0.3)
    }
    last = next
  }
  assert.ok(!f.touring && f.mode === 'orbit' && Math.abs(f.radius - 19.65) < 0.001)
}

test('tour pulls clear of the ring, climbs and dives into real Disk Surf without a cut', () => {
  for (const aspect of [0.46, 1.6]) watchTour(aspect)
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
  for (const tick of [45, 19 * 30, 38 * 30, 54 * 30]) {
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
