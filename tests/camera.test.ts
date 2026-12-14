import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Flight } from '../src/flight.ts'
import { INNER_RIM, SKIM_END, SKIM_START, START_RADIUS, TOUR_LEAD_IN, TOUR_DURATION } from '../src/flight/tour.ts'
import { Lens } from '../src/render/lens.ts'

const idle = { thrust: 0, turn: 0, rise: 0, boost: false, yaw: 0, pitch: 0 }
const look = [1, 1, 1, 1]

test('Free Flight takes the centered bearing from Start, and holds the lens while stationary', () => {
  const f = new Flight()
  f.preset('free', 716 / 764)
  const frame = () => f.frame(716 / 764, 764, look).frame.slice()
  const start = frame()
  assert.equal(f.mode, 'free')
  assert.equal(f.camera, 'Chase')
  assert.equal(f.speed, 0)
  assert.equal(f.radius, 48)
  for (let i = 0; i < 180; i++) f.update(1 / 60, idle)
  const later = frame()
  assert.deepEqual(start.slice(0, 3), later.slice(0, 3))
  assert.deepEqual(start.slice(12, 16), later.slice(12, 16))
  assert.equal(later[11], start[11])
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
      assert.ok(diameter / aspect > 0.13 && diameter / aspect < 0.15, 'opening scale at ' + at)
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
        assert.ok((right - left) > 0.11 && (right - left) < 0.16, 'lost apparent scale at ' + at)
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
      f.radius = 19.65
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

test('forward thrust from Start retains escaping light all the way to the crossing', () => {
  for (const aspect of [0.46, 0.68, 0.72, 0.93, 1.1, 1.12, 1.6, 2.0]) {
    for (const time of [0, 27]) {
      const f = new Flight()
      f.time = time
      f.frame(aspect, 900, look)
      f.select('free')
      for (let tick = 0; tick < 1480; tick++) {
        f.update(1 / 60, { ...idle, thrust: 1 })
        if (f.descent) break
        const { frame } = f.frame(aspect, 900, look)
        assert.ok(
          visible(frame, f.radius),
          'dark frame at aspect=' + aspect + ' time=' + time + ' tick=' + tick,
        )
      }
      assert.ok(f.descent)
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
  assert.ok(last.frame[34] < 0.04, 'wide opening view')
  let vx = 0, vy = 0, travel = 0, crossings = 0
  for (let tick = 1; tick < (TOUR_LEAD_IN + TOUR_DURATION) * hz; tick++) {
    const mode = f.mode
    f.update(1 / hz, idle)
    const next = shot(f, aspect)
    if (tick === TOUR_LEAD_IN * hz) {
      assert.ok(next.frame[34] > 0.14 && next.frame[34] < 0.39, 'missed the first hull pass')
    }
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
    const maximum = tick > (TOUR_LEAD_IN + SKIM_END) * hz ? 0.38 : 0.21
    assert.ok(shift * hz < maximum, 'camera cut' + at)
    assert.ok(Math.abs(Math.log(b[11] / a[11])) * hz < 0.1, 'lens rushed' + at)
    assert.ok(Math.abs(b[34] / a[34] - 1) * hz < 0.36, 'jump in projected ship size' + at)
    assert.ok(Math.abs(b[21] - a[21]) * hz < 0.18, 'abrupt change of plasma clock' + at)
    crossings += Number(mode !== f.mode)
    last = next
  }
  assert.equal(crossings, 0)
  // A single descent covers less screen distance than a return trip.
  assert.ok(travel > 0.85 && travel < 1.35, 'drifting or meandering chase framing')
  assert.ok(f.touring && Math.abs(f.radius - 2.08) < 0.001)
}

test('tour comes off the debris, surfs over the plasma, then spirals inward', () => {
  const f = new Flight()
  f.tour()
  let tick = 0
  function at(seconds: number) {
    for (; tick < (TOUR_LEAD_IN + seconds) * 30; tick++) f.update(1 / 30, idle)
    const { frame } = shot(f, 1.6)
    return { height: frame[1], size: frame[34], radius: f.radius, mode: f.mode }
  }
  const launch = at(0)
  const near = at(SKIM_START - 1)
  assert.ok(near.radius < launch.radius && near.height < launch.height / 5, 'lost the descent to the gas')
  // Retreat enough to read the gas without turning the wheel into a point.
  const pullback = launch.size / near.size
  assert.ok(pullback > 3 && pullback < 4, `unexpected opening pullback of ${pullback}`)
  const skim = at(SKIM_START + 2)
  assert.equal(skim.mode, 'tour')
  assert.ok(skim.radius < 8.6 && skim.height > 0 && skim.height < 0.3, 'missed the plasma skim')
  assert.ok(at(INNER_RIM).radius < 5, 'never reached the inner rim')
  assert.ok(at(TOUR_DURATION - 10).radius < 3.5 && f.touring, 'pulled away before the plunge')
})

test('tour moves from the hull to the disk and spirals in without a cut', () => {
  for (const [aspect, hz] of [[0.46, 30], [1, 24], [1.6, 60], [2.39, 120]]) watchTour(aspect, hz)
})

test('a paused tour holds its pose, genuine pilot input takes over at any point', () => {
  const changes: ((flight: Flight) => void)[] = [
    (f) => f.drag(0.22, -0.13),
    (f) => f.zoom(0.05),
    (f) => f.select('free'),
    (f) => f.select('start'),
    (f) => f.update(1 / 60, { ...idle, thrust: 1 }),
    (f) => f.update(1 / 60, { ...idle, rise: 1 }),
    (f) => f.update(1 / 60, { ...idle, boost: true, turn: 1 }),
  ]
  for (const tick of [45, 15 * 30, 21 * 30, 31 * 30, 44 * 30, 53 * 30, 65 * 30, (TOUR_DURATION + TOUR_LEAD_IN - 2) * 30]) {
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

function returnToStart(f: Flight, aspect: number, hz: number, from: string) {
  const camera = f.camera
  const pose = () => f.frame(aspect, 900, look).frame.slice()
  let last = pose()
  let velocity: number[] | undefined
  f.select('start')
  assert.deepEqual(pose(), last, camera + ' cut on selecting Start at ' + from)
  for (let i = 0; i < 5 * hz; i++) {
    const radius = f.radius
    f.update(1 / hz, idle)
    const next = pose()
    const at = ' on ' + camera + ' at ' + from + ' + ' + i / hz
    const turn = [12, 13, 14].map((k) => (next[k] - last[k]) * hz)
    if (velocity) assert.ok(Math.hypot(...velocity.map((v, j) => v - turn[j])) * hz < 6, 'turn jerk' + at)
    velocity = turn
    assert.ok(Math.abs(Math.log(f.radius / radius)) * hz < 1.65, 'teleport' + at)
    assert.ok(Math.abs(Math.log(next[11] / last[11])) * hz < 1.2, 'lens jerk' + at)
    if (last[34]) assert.ok(Math.abs(Math.log(next[34] / last[34])) * hz < 1.9, 'ship jump' + at)
    if (camera === 'Pilot') {
      assert.equal(next[34], 0, 'unexpected hull' + at)
      assert.ok(next[24] <= last[24] && (last[24] - next[24]) * hz < 3, 'reflection jumped' + at)
    }
    last = next
  }
  assert.ok(Math.abs(f.radius - START_RADIUS) < 0.01)
  assert.equal(f.camera, camera)
}

test('Start releases the actual Tour lens and eases back from the hull, disk and shadow', () => {
  for (const second of [TOUR_LEAD_IN, TOUR_LEAD_IN + 24, TOUR_LEAD_IN + TOUR_DURATION - 0.1]) {
    for (const [camera, aspect, hz] of [['Wide', 1.6, 60], ['Chase', 0.46, 30], ['Pilot', 1.6, 120]] as const) {
      const f = new Flight()
      f.preset('tour', aspect)
      f.camera = camera
      for (let i = 0; i < Math.round(second * hz); i++) f.update(1 / hz, idle)
      returnToStart(f, aspect, hz, 'Tour ' + second)
    }
  }
})

function closeApproach(mode: string) {
  const f = new Flight()
  f.preset(mode, 1.6)
  if (mode === 'start') {
    for (let i = 0; i < 6; i++) f.zoom(-0.6)
  }
  const keys = mode === 'free' ? { ...idle, thrust: 1, boost: true } : idle
  const target = mode === 'start' ? 2.081 : 2.5
  for (let i = 0; i < 1200 && f.radius > target; i++) f.update(1 / 60, keys)
  assert.ok(!f.descent && f.radius < 2.5)
  return f
}

test('Start eases out of a close manual orbit or Free Flight at the rim', () => {
  for (const mode of ['start', 'free', 'dive']) returnToStart(closeApproach(mode), 1.6, 60, mode)
})

test('Start levels a manually inclined overview even at the original distance', () => {
  const f = new Flight()
  f.drag(0, 1.5)
  for (let i = 0; i < 80; i++) f.update(1 / 60, idle)
  assert.equal(f.radius, START_RADIUS)
  returnToStart(f, 1.6, 60, 'vertical orbit')
})

test('Start carries the pilot view across a pause and a reversed handoff', () => {
  const f = new Flight()
  f.preset('free', 1.6)
  const fly = (frames: number) => {
    for (let i = 0; i < frames; i++) f.update(1 / 60, idle)
  }
  const hull = () => f.frame(1.6, 900, look).ship!.slice()
  for (const turn of [2.9, -2.6]) {
    f.drag(turn, 0.7)
    fly(40)
    const before = hull()
    f.select('start')
    assert.deepEqual(hull(), before, 'the hull rotated while paused')
    fly(18)
    const midway = hull()
    f.select('free')
    assert.deepEqual(hull(), midway)
  }
})

test('reselecting Start keeps the retreat smooth, zoom or piloting takes over at current range', () => {
  const f = new Flight()
  f.tour()
  const fly = (ticks: number) => {
    for (let i = 0; i < ticks; i++) f.update(1 / 60, idle)
  }
  fly((TOUR_LEAD_IN + TOUR_DURATION - 1) * 60)
  shot(f, 1.6)
  f.select('start')
  fly(60)
  const radius = f.radius
  f.select('start')
  fly(1)
  assert.ok(f.radius > radius && f.radius / radius < 1.03)
  f.zoom(-0.1)
  fly(12)
  assert.ok(f.radius < radius, 'zoom fought the retreat')
  const pose = shot(f, 1.6)
  f.select('free')
  assert.deepEqual(shot(f, 1.6), pose)
})

test('releasing the tour during a bank or a partial mode change preserves the view', () => {
  for (const aspect of [0.46, 1.6]) {
    for (const second of [0.5, 17, 21, 25.75, 26.25, 32, 40, 44.75, 45.25, 50, 56, 63, 69]) {
      const f = new Flight()
      f.tour()
      for (let i = 0; i < second * 60; i++) f.update(1 / 60, idle)
      const start = shot(f, aspect)
      f.select('free')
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
