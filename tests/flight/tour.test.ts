import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Flight, type Camera } from '../../src/flight.ts'
import { TOUR_DURATION, TOUR_LEAD_IN } from '../../src/flight/tour.ts'
import { criticalAngle } from '../../src/flight/free.ts'
import { Tides } from '../../src/render/tides.ts'
import { Lens } from '../../src/render/lens.ts'

const idle = { thrust: 0, turn: 0, rise: 0, yaw: 0, pitch: 0, boost: false }
const look = [0.35, 1.7, 1.3, 1.5, 1]

test('Start presents the whole disk head-on, just above the midplane', () => {
  for (const aspect of [0.42, 0.75, 1, 1.6, 2.37]) {
    const f = new Flight()
    assert.equal(f.mode, 'start')
    assert.ok(f.preset('start', aspect))
    const { frame } = f.frame(aspect, 900, look)
    const span = f.radius * frame[7] * frame[11]
    assert.equal(f.radius, 48)
    assert.ok(span > 16.6 && span < 20.5)
    assert.equal(frame[5], 0)
    assert.ok(frame[1] > 1 && frame[1] < 4)
    assert.ok(Math.abs(frame[1] / f.radius + frame[13]) < 1e-6)
  }
})

test('the director preserves the camera and steering takes over in Free Flight', () => {
  const f = new Flight()
  f.camera = 'Pilot'
  f.select('tour')
  for (const camera of ['Pilot', 'Wide', 'Chase'] as const) {
    f.camera = camera
    f.update(1/30, idle)
    assert.equal(f.mode, 'tour')
    assert.equal(!f.frame(1.6, 900, look).ship, camera === 'Pilot')
  }
  f.drag(0.1, 0)
  assert.equal(f.mode, 'free')
  assert.equal(f.camera, 'Chase')
})

function armFraming(age: number, span: number) {
  // The outer stream crosses the near limb at 6.7 Rs projected
  // from the center. Keep it in view, then pull in for the core.
  if (age > 48) assert.ok(span < 7.6, 'too distant for the stripped envelope')
  if (age > 50 && age < 56) assert.ok(span > 6.8, 'clipped the trailing arm')
  if (age > 65) assert.ok(span < 6.7, 'too distant for the core impact')
}

function viewer(f: Flight, tides: Tides) {
  const stats = { spawn: Infinity, observed: 0, gas: Infinity }
  let previous = f.radius
  function watch(i: number) {
    const { frame } = f.frame(1.6, 900, look)
    if (i % 15 === 0) tides.observe(60, true, f.opening)
    const event = tides.event(frame, 'Auto', f)
    if (tides.age < 71) assert.ok(Math.abs(previous - f.radius) * 30 < 2.5, 'rushed the opening')
    previous = f.radius
    if (!event || tides.age >= 71) return
    stats.spawn = Math.min(stats.spawn, i / 30)
    const span = f.radius * frame[7] * frame[11]
    if (tides.age < 5) assert.ok(span > 16, 'opening clipped the outer rim')
    if (tides.age > 23) {
      assert.ok(span < 10 && f.radius <= 25, 'still too distant to see the plasma')
      assert.ok(frame[1] / f.radius > 0.09, 'the stream merges with the edge-on disk')
    }
    armFraming(tides.age, span)
    assert.ok(Math.abs(frame[5]) < 0.001 && Math.abs(frame[1] / f.radius + frame[13]) < 1e-5, 'lost frontal view')
    if (tides.age > 47) stats.observed++
  }
  return { watch, stats }
}

function spiral(f: Flight) {
  let angle = 0, radius = 0, last = 0
  function progress() {
    if (radius) assert.ok(f.radius <= radius && f.radius >= 2.08, 'turned away from the horizon')
    radius = f.radius
    const p = f.position
    const phase = Math.atan2(p[0], p[2])
    if (last) angle += Math.atan2(Math.sin(phase-last), Math.cos(phase-last))
    last = phase
  }
  function verify() {
    assert.ok(angle > Math.PI * 2, 'the final approach must spiral')
    assert.ok(radius < 2.1)
  }
  return { progress, verify }
}

function run(available: boolean, camera: Camera = 'Chase') {
  const f = new Flight()
  f.camera = camera
  f.select('tour')
  const tides = new Tides(!available)
  const { watch, stats } = viewer(f, tides)
  const ending = spiral(f)
  let dive: number | undefined
  for (let i = 1; i < 560 * 30; i++) {
    f.update(1/30, idle, tides.age)
    if (f.descent) {
      dive ??= i / 30
      if (f.descent.arrived) break
      continue
    }
    watch(i)
    if (f.position[1] < 0.36 && f.surf > 0.77) stats.gas = Math.min(stats.gas, i / 30)
    ending.progress()
  }
  assert.ok(f.descent?.arrived, 'Tour must arrive at the singer without steering')
  assert.ok(dive)
  ending.verify()
  return { ...stats, dive }
}

test('the star leads the tour on a capable device and the route still works without it', () => {
  const fast = run(true)
  const compact = run(false)
  assert.equal(fast.spawn, 0.5)
  assert.ok(fast.observed >= 700)
  assert.equal(compact.spawn, Infinity)
  assert.ok(fast.gas < 94 && compact.gas < 34, 'delayed descent into the gas at ' + fast.gas)
  assert.equal(compact.dive, 140, 'short approach fell out of time')
  assert.equal(fast.dive, 200, 'full approach fell out of time')
})

test('replay makes a fresh power decision before the camera commits to the long approach', () => {
  const f = new Flight(), tides = new Tides(false)
  tides.prepare()
  for (const frames of [1800, 12000]) {
    f.tour()
    for (let i = 1; i <= frames; i++) {
      if (i % 30 === 0) tides.observe(60, true, f.opening)
      f.update(1/60, idle, tides.age)
      tides.event(f.frame(1.6, 900, look).frame, 'Auto', f)
      if (i < frames) assert.ok(!f.descent, 'replay left the star early')
    }
  }
  assert.ok(f.descent, 'lost the full 200 second approach')
})

test('the launch lens, arrival of the star and frame rate do not move the horizon cue', () => {
  for (const [hz, camera, delay] of [
    [24, 'Chase', 0.6], [30, 'Pilot', 1.6], [60, 'Chase', 1.9], [120, 'Wide', 0.55], [144, 'Pilot', 0.5],
  ] as const) {
    const f = new Flight(), tides = new Tides(false)
    f.camera = camera
    f.tour()
    let steps = 0
    while (!f.descent && steps < 210 * hz) {
      steps++
      f.update(1 / hz, idle, tides.age)
      if (steps === Math.ceil(delay * hz)) tides.observe(60, true, f.opening)
      tides.event(f.frame(1.6, 900, look).frame, 'Auto', f)
    }
    assert.ok(f.descent)
    assert.equal(f.radius, 2.08)
    assert.equal(steps, 200 * hz, camera + ' at ' + hz + 'Hz lost its cue')
  }
})

test('the approach joins the hull pass without a radial lurch or a frantic last orbit', () => {
  for (const available of [true, false]) {
    const f = new Flight(), tides = new Tides(!available)
    f.tour()
    let speed = 0, heading = 0, last = f.radius, lastFov = f.frame(1.6, 900, look).frame[11]
    for (let tick = 1; tick <= 205 * 60 && !f.descent; tick++) {
      f.update(1 / 60, idle, tides.age)
      const { frame } = f.frame(1.6, 900, look)
      if (tick === 30) tides.observe(60, true, f.opening)
      tides.event(frame, 'Auto', f)
      const radial = (last - f.radius) * 60
      const yaw = Math.atan2(frame[0], frame[2])
      const delta = yaw - heading
      const turn = Math.atan2(Math.sin(delta), Math.cos(delta)) * 60
      const at = ' at ' + tick / 60
      assert.ok(turn >= 0 && turn < 0.36, 'rushed or reversed angular motion' + at)
      assert.ok(tick === 1 || Math.abs(radial - speed) * 60 < 1.2, 'abrupt change of radial speed' + at)
      assert.ok(Math.abs(Math.log(frame[11] / lastFov)) * 60 < 0.10, 'lens rushed' + at)
      heading = yaw
      speed = radial
      last = f.radius
      lastFov = frame[11]
    }
  }
})

test('losing an active visitor does not cut to the short approach', () => {
  for (const stop of [1, 4, 9, 16, 22, 29, 48, 65, 73]) {
    const f = new Flight()
    f.tour()
    let last = f.frame(1.6, 900, look).frame.slice()
    for (let tick = 1; tick <= (stop + 18) * 60; tick++) {
      const age = tick > 30 && tick < stop * 60 ? tick / 60 + 1 : Infinity
      f.update(1 / 60, idle, age)
      const { frame } = f.frame(1.6, 900, look)
      const distance = Math.hypot(frame[0] - last[0], frame[1] - last[1], frame[2] - last[2])
      assert.ok(distance < 0.062, 'view jumped after ' + stop + 's')
      assert.ok(Math.abs(frame[11] / last[11] - 1) < 0.003, 'lens jumped after ' + stop + 's')
      last = frame.slice()
    }
  }
})

// Angular diameter alone misses a pullback as the lens swings away
// from the limb. Sample rays across the actual off-axis composition.
function captured(f: Float32Array, spin: number) {
  const lens = new Lens().uniforms(f, spin, 1)
  const r = Math.hypot(f[0], f[1], f[2])
  const n = 40
  let count = 0
  for (let j = 0; j < n; j++) {
    const v = ((2 * j + 1) / n - 1) * f[11]
    for (let i = 0; i < n; i++) {
      const u = ((2 * i + 1) / n - 1) * f[11] * f[7]
      const x = f[12] + f[4] * u + f[8] * v
      const y = f[13] + f[5] * u + f[9] * v
      const z = f[14] + f[6] * u + f[10] * v
      const along = -(x * f[0] + y * f[1] + z * f[2]) / r
      const tangent = Math.sqrt(Math.max(1e-10, 1 + u*u + v*v - along*along))
      const east = (x * f[2] - z * f[0]) / (r * tangent)
      const index = Math.max(0, Math.min(128, Math.round(64 + 64 * east * lens[37])))
      if (Math.atan2(tangent, along) < lens[36] - lens[40 + index]) count++
    }
  }
  return count / (n * n)
}

function checkComposition(f: Flight, aspect: number, maximum: Map<string, number>) {
  for (const camera of ['Wide', 'Chase'] as const) {
    f.camera = camera
    const { frame } = f.frame(aspect, 900, look)
    for (const spin of [0, 0.6, 0.999]) {
      const key = [aspect, camera, spin].join('/')
      const fraction = captured(frame, spin)
      const high = Math.max(maximum.get(key) ?? 0, fraction)
      maximum.set(key, high)
      const limit = spin > 0.9 && aspect <= 1 ? 0.04 : 0.024
      assert.ok(high - fraction < limit, key + ' lost ' + (high - fraction) + ' at ' + f.radius)
    }
  }
}

test('the spiral keeps closing on the off-axis shadow at low, medium and high spin', () => {
  const f = new Flight()
  f.tour()
  const maximum = new Map<string, number>()
  for (let tick = 1; tick < (TOUR_LEAD_IN + TOUR_DURATION) * 30; tick++) {
    f.update(1/30, idle)
    if (f.radius > 4.8 || tick % 30 !== 0) continue
    for (const aspect of [0.46, 1, 1.6, 2.39]) checkComposition(f, aspect, maximum)
  }
  assert.equal(maximum.size, 24)
  for (const [view, high] of maximum) assert.equal(high, 1, 'light escaped in ' + view)
})

function checkFall(aspect: number, camera: 'Chase' | 'Wide') {
  const f = new Flight()
  f.camera = camera
  f.tour()
  let start = 0, size = 0
  for (let i = 1; i <= (TOUR_LEAD_IN + TOUR_DURATION + 1) * 30; i++) {
    f.update(1/30, idle)
    if (f.descent) break
    if (f.radius > 3.7) continue
    const { frame } = f.frame(aspect, 900, look)
    const next = Math.tan(criticalAngle(f.radius)) / frame[11]
    start ||= next
    assert.ok(next >= size - 1e-6, 'shadow retreated at radius ' + f.radius)
    size = next
  }
  assert.ok(size > 1.32 * start, 'no sense of approach')
  assert.ok(size > 2 * Math.hypot(1, aspect), 'rim still in view at the handoff')
}

test('the shadow keeps growing once we turn from the disk towards the horizon', () => {
  for (const aspect of [0.46, 1, 1.6, 2.39]) {
    checkFall(aspect, 'Chase')
    checkFall(aspect, 'Wide')
  }
})

function checkPilotReflection(mode: string) {
  const f = new Flight()
  f.preset(mode, 1.6)
  f.camera = 'Pilot'
  for (let i = 0; i < 145 * 60 && !f.descent; i++) f.update(1 / 60, idle)
  assert.ok(f.descent)
  let previous = Infinity
  for (let i = 0; i <= 180; i++) {
    const { frame, ship } = f.frame(1.6, 900, look)
    assert.equal(ship, null)
    assert.equal(frame[32], 0)
    assert.equal(frame[34], 0)
    if (i < 180) assert.ok(frame[24] > 0 && frame[24] < previous, mode + ' lost the last light')
    else assert.ok(frame[24] < 1e-7)
    previous = frame[24]
    f.update(1 / 60, idle)
  }
}

test('Pilot retains a fading reflection until the three seconds of darkness', () => {
  for (const mode of ['tour', 'dive']) checkPilotReflection(mode)
})

test('Tour moves from the first frame and opens above the disk', () => {
  const f = new Flight()
  f.tour()
  for (let tick = 0; tick < 10 * 60; tick++) {
    const r = f.radius
    assert.ok(f.position[1] / r > 0.139, 'edge-on opening')
    f.update(1/60, idle, tick >= 30 ? tick/60 : Infinity)
    assert.ok((r - f.radius) * 60 > 0.72, 'motion stalled at ' + tick)
  }
})
