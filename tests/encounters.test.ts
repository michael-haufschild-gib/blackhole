import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Flight, type Controls } from '../src/flight.ts'
import { TOUR_LEAD_IN, TOUR_DURATION } from '../src/flight/tour.ts'
import { ARRIVAL, CROSSING, REFOCUS } from '../src/flight/descent.ts'
import { entrance, refrain } from '../src/music/voice.ts'
import { Tides } from '../src/render/tides.ts'
import { AutoScale } from '../src/render/resolution.ts'
import { approach, duration, Inspiral, sections, stellarRadius, trackOffset, uniformFloats } from '../src/render/inspiral.ts'

const inward = { thrust: 1, boost: true }
const look = [0.35, 1.7, 1.3, 1.5, 1]
function fly(flight: Flight, seconds: number, input: Partial<Controls> = {}, hz = 60) {
  const keys = { thrust: 0, rise: 0, turn: 0, yaw: 0, pitch: 0, boost: false, ...input }
  for (let i = 0; i < Math.round(seconds * hz); i++) flight.update(1 / hz, keys)
}

test('a powered inward flight crosses at either speed, while Start zoom and lateral passes stay safe', () => {
  for (const hz of [24, 60, 120]) {
    const f = new Flight()
    f.select('free')
    fly(f, 11.5, inward, hz)
    assert.equal(f.descent, undefined)
    fly(f, 1.5, inward, hz)
    assert.ok(f.descent, 'should be past the point of no return')
    f.reset()
    fly(f, 6, inward, hz)
    assert.equal(f.descent, undefined, 'zooming in Start must be safe')
    f.select('tour')
    fly(f, 8, { ...inward, turn: -1 }, hz)
    assert.equal(f.descent, undefined)
    f.reset()
    f.select('free')
    fly(f, 25, { thrust: 1 }, hz)
    assert.ok(f.descent, 'normal forward thrust must enter, without holding Shift')
  }
})

test('forward flight crosses on an oblique trajectory instead of sliding around the inner boundary', () => {
  for (const hz of [16, 24, 60, 120]) {
    const f = new Flight()
    f.select('free')
    // A 0.042 rad turn passes at ~2.01 Rs without a boundary.
    fly(f, 1, { turn: 0.05 }, hz)
    fly(f, 25, { thrust: 1 }, hz)
    assert.ok(f.descent, 'a grazing entry stalled at ' + hz + ' Hz')
  }
})

test('gentle stick input near the limit enters, but coasting and reverse do not', () => {
  const f = new Flight()
  for (let i = 0; i < 5; i++) f.zoom(-0.6)
  fly(f, 4)
  f.select('free')
  fly(f, 0.15, inward)
  assert.equal(f.descent, undefined)
  fly(f, 1.5)
  assert.equal(f.descent, undefined)
  fly(f, 0.8, { thrust: -1 })
  assert.ok(f.radius > 2.6)
  fly(f, 5, { thrust: 0.42 })
  assert.ok(f.descent)
})

function approachMotion(initial: Float32Array, before: Float32Array, mode: string) {
  const orbitStep = Math.hypot(initial[0] - before[0], initial[2] - before[2])
  const gasStep = initial[23] - before[23]
  assert.ok(gasStep > 0 && (mode !== 'tour' || orbitStep > 0))
  return (frame: Float32Array) => {
    assert.ok(Math.abs((frame[23] - initial[23]) / gasStep - 1) < 0.005, 'gas changed speed at handoff')
    if (mode === 'tour') {
      const distance = Math.hypot(frame[0] - initial[0], frame[2] - initial[2])
      assert.ok(Math.abs(distance / orbitStep - 1) < 0.001, 'camera changed speed at handoff')
    }
    initial.set(frame)
  }
}

test('disk and camera maintain their approach velocities until the crossing is black', () => {
  for (const mode of ['dive', 'tour']) {
    const f = new Flight()
    f.preset(mode, 1.6)
    const before = new Float32Array(36)
    for (let i = 0; !f.descent && i < (TOUR_DURATION + TOUR_LEAD_IN + 1) * 60; i++) {
      before.set(f.frame(1.6, 900, look).frame)
      fly(f, 1 / 60)
    }
    assert.ok(f.descent)
    const initial = f.frame(1.6, 900, look).frame.slice()
    const moving = approachMotion(initial, before, mode)
    assert.ok(initial[32] >= 0, 'the lens switched before the fade')
    assert.equal(Math.abs(initial[3]), 0)
    assert.equal(CROSSING, 3.25)
    for (let tick = 1; tick < 60 * CROSSING - 0.5; tick++) {
      fly(f, 1 / 60, { thrust: -1, turn: 1 })
      const { frame } = f.frame(1.6, 900, look)
      assert.ok(frame[32] >= 0 && frame[23] > initial[23], 'frozen exterior')
      assert.ok(Math.abs(frame[3] + tick / (60 * CROSSING)) < 1e-5)
      moving(frame)
    }
    fly(f, 0.25)
    assert.ok(f.frame(1.6, 900, look).frame[32] < 0, 'missed the interior')
    const stopped = f.time
    fly(f, 3)
    assert.equal(f.time, stopped)
  }
})

test('only a reset can end the fall', () => {
  const f = new Flight()
  f.select('free')
  fly(f, 13, inward)
  const entry = f.descent!
  const start = entry.elapsed
  fly(f, 2, { thrust: -1, boost: true, rise: 1 })
  assert.ok(Math.abs(entry.elapsed - start - 2) < 1e-6)
  f.select('start')
  f.zoom(0.6)
  f.select('tour')
  f.camera = 'Wide'
  f.tour()
  assert.equal(f.descent, entry)
  assert.equal(f.mode, 'free')
  assert.equal(f.camera, 'Chase')
  f.reset()
  assert.equal(f.descent, undefined)
  assert.equal(f.time, 0)
  assert.equal(f.mode, 'start')
})

test('look behind, drag and arrow steering rotate the view without changing progress', () => {
  const f = new Flight()
  f.select('free')
  fly(f, 14 + CROSSING, inward)
  const d = f.descent!
  const render = () => f.frame(1.6, 900, look)
  assert.equal(render().ship, null)
  assert.ok(render().frame[14] < -0.99)
  d.turn()
  fly(f, 1.6)
  assert.ok(render().frame[14] > 0.99)
  const before = render().frame.slice()
  f.update(0, { ...inward, yaw: 1, pitch: 0, turn: 0, rise: 0 })
  assert.deepEqual(render().frame, before)
  f.drag(Math.PI, 0)
  fly(f, 1)
  assert.ok(render().frame[14] < -0.99)
  fly(f, 2.25, { yaw: 1 })
  assert.ok(render().frame[14] > 0.9)
  fly(f, entrance + refrain - d.elapsed, { thrust: -1 })
  assert.ok(d.arrived)
  assert.ok(render().frame.every(Number.isFinite))
  assert.equal(f.descent, d)
})

test('preview links use an actual fly-in and a fixed, level frontal view of the entire disk', () => {
  const f = new Flight()
  assert.equal(f.preset('dive', 0.46), true)
  assert.ok(f.radius > 3)
  fly(f, 4)
  assert.ok(f.descent)
  f.reset()
  assert.equal(f.preset('star', 1.6), true)
  assert.ok(f.radius > 24)
  assert.equal(f.position[1], 0)
  const frame = f.frame(1.6, 900, look).frame.slice()
  assert.ok(frame[5] === 0)
  assert.ok(frame[13] === 0)
  assert.equal(frame[14], -1)
  assert.ok(frame[11] * frame[7] * frame[2] > 16)
  fly(f, 50)
  const later = f.frame(1.6, 900, look).frame
  assert.deepEqual(later.slice(0, 3), frame.slice(0, 3))
  assert.deepEqual(later.slice(4, 16), frame.slice(4, 16))
})

function advance(tides: Tides, f: Flight, windows: number, quality = 'Auto', fps = 60) {
  let result
  for (let i = 0; i < windows; i++) {
    fly(f, 0.5)
    tides.observe(fps, true)
    result = tides.event(f.frame(1.6, 900, look).frame, quality)
  }
  return result
}

test('tidal disruption is intermittent, anchored in space and frozen by pause', () => {
  const f = new Flight()
  const tides = new Tides(false)
  assert.equal(advance(tides, f, 4), undefined)
  const first = advance(tides, f, 9)?.slice()
  assert.ok(first && first[3] > 0)
  const frame = f.frame(1.6, 900, look).frame
  const still = tides.event(frame, 'Auto')!
  assert.deepEqual(still.slice(0, 4), first.slice(0, 4))
  assert.equal(still[7], 0, 'no energy injected while paused')
  const next = advance(tides, f, 6)
  assert.ok(next && next[0] > first[0])
  assert.equal(next[1], first[1], 'trajectory cannot slide with the camera')
  assert.ok(advance(tides, f, 65), 'the first pass keeps the same star')
  assert.ok(advance(tides, f, 70), 'keep the encounter alive through the second pulse')
  assert.equal(advance(tides, f, 50), undefined, 'let debris settle before another visit')
  let last = 0
  let visits = 0
  for (let i = 0; i < 460; i++) {
    const event = advance(tides, f, 1)
    if (event) {
      if (event[0] === 0) visits++
      else assert.ok(Math.abs(event[0] - last - 0.5) < 0.001, 'encounter clock skipped')
    }
    last = event?.[0] ?? 0
  }
  assert.ok(visits > 0 && visits < 3)
})

test('mobile, Performance, struggling or scaled desktops never start a disruption', () => {
  const desktop = new Tides(false)
  const phone = new Tides(true)
  const limited = new Tides(false)
  const f = new Flight()
  for (let i = 0; i < 100; i++) {
    fly(f, 0.5)
    const frame = f.frame(1.6, 900, look).frame
    desktop.observe(60, true)
    phone.observe(60, true)
    limited.observe(i < 50 ? 49 : 60, i < 50)
    assert.equal(desktop.event(frame, 'Performance'), undefined)
    assert.equal(phone.event(frame, 'Ultra'), undefined)
    assert.equal(limited.event(frame, 'Auto'), undefined)
  }
  assert.equal(phone.ready, false, 'skip loading the shader')
  assert.equal(limited.ready, false)
  assert.equal(desktop.ready, true)
})

test('frame pressure blocks new encounters but cannot take a visible star or its debris away', () => {
  const f = new Flight()
  const tides = new Tides(false)
  const auto = new AutoScale(false, true)
  const first = advance(tides, f, 16)!.slice()
  assert.ok(first[3] > 0.99)
  let impact = 0
  for (let step = 1; step <= 150; step++) {
    const fps = step < 3 || step === 73 || step > 86 ? 42 : 60
    tides.observe(fps, auto.level === 1)
    auto.observe(fps)
    fly(f, 0.5)
    const quality = step > 85 && step < 104 ? 'Performance' : 'Auto'
    const star = tides.event(f.frame(1.6, 900, look).frame, quality)
    assert.ok(star, 'star vanished at ' + (first[0] + step / 2))
    assert.equal(star[3], 1)
    assert.equal(star[1], first[1])
    assert.equal(star[0], first[0] + step / 2)
    assert.ok(Number.isFinite(tides.age))
    if (step === 1) assert.equal(tides.ready, false, 'defer future launches')
    impact = Math.max(impact, tides.shock)
  }
  assert.ok(impact > 0.9, 'missing core impact')
  assert.ok(auto.level < 1, 'base renderer must still adapt')
  assert.equal(advance(tides, f, 12, 'Auto', 42), undefined, 'debris should settle')
  f.reset()
  assert.equal(advance(tides, f, 16), undefined, 'recheck power before another encounter')
})

test('a Wide camera move cannot change which face of the disk the star orbits above', () => {
  const f = new Flight()
  f.camera = 'Wide'
  f.drag(0, -0.75)
  const tides = new Tides(false)
  const event = advance(tides, f, 10)!
  const eye = f.position
  const start = event[2]
  assert.ok(Math.abs(start - Math.asin(eye[1] / f.radius)) < 0.001)
  f.drag(0.45, 1.43)
  fly(f, 1)
  assert.equal(tides.event(f.frame(1.6, 900, look).frame, 'Auto')![2], start)
})

test('a hidden launch surface cannot poison the star lens on resize', () => {
  const f = new Flight()
  f.preset('star', 0)
  for (const aspect of [1.6, 0.43, 2.34]) {
    const { frame } = f.frame(aspect, 900, [0.35, 1.7, 1, 1, 1])
    assert.ok(frame.every(Number.isFinite))
    assert.ok(Math.abs(f.radius * frame[7] * frame[11] - 17.6) < 0.01)
  }
})

test('respawn retires the current visitor, then starts a fresh orbit on the far side', () => {
  const f = new Flight()
  const tides = new Tides(false)
  const first = advance(tides, f, 21)!.slice()
  assert.ok(first[0] > 2)
  assert.ok(tides.respawn())
  const next = advance(tides, f, 1)!
  assert.ok(next[0] < 0.6 && next[1] !== first[1])
  assert.equal(new Tides(true).respawn(), false)
})

test('zoom through the stellar orbit and back without dissolving or restarting the visitor', () => {
  const f = new Flight()
  const tides = new Tides(false)
  const birth = advance(tides, f, 24)!.slice()
  for (const direction of [-1, 1]) {
    for (let i = 0; i < 10; i++) {
      f.zoom(direction * 0.51)
      const current = advance(tides, f, 1)
      assert.ok(current, 'lost star at radius ' + f.radius)
      assert.equal(current[3], 1, 'artificial fade at radius ' + f.radius)
      assert.equal(current[1], birth[1])
      assert.ok(Math.abs(current[0] - birth[0] - (f.time - 12)) < 1e-4)
    }
    assert.ok(direction < 0 ? f.radius < 2.1 : f.radius > 70)
  }
})

test('a manual respawn inside the disk starts a new orbit without waiting for zoom-out', () => {
  const f = new Flight()
  const tides = new Tides(false)
  for (let i = 0; i < 3; i++) f.zoom(-0.6)
  assert.equal(advance(tides, f, 14), undefined)
  assert.ok(f.radius < 12)
  assert.ok(tides.respawn())
  assert.ok(tides.canPrepare(f.radius))
  const visitor = advance(tides, f, 4)!
  assert.ok(visitor[0] > 1 && visitor[3] === 1)
})

test('the widest zoom starts outside the left edge even on ultrawide displays', () => {
  for (const aspect of [1.6, 1.78, 2.4]) {
    const f = new Flight()
    f.camera = 'Wide'
    f.zoom(0.6)
    f.zoom(0.6)
    f.zoom(0.6)
    fly(f, 5)
    const frame = f.frame(aspect, 900, look).frame
    const tides = new Tides(false)
    for (let i = 0; i < 3; i++) tides.observe(60, true)
    const star = tides.event(frame, 'Auto')!
    const center = trackOffset + 2 * sections
    const fromEye = [0, 1, 2].map(i => star[center + i] - frame[i])
    const component = (start: number) => fromEye.reduce((sum, n, i) => sum + n * frame[start+i], 0)
    const edge = component(4) + component(12) * frame[7] * frame[11]
    assert.ok(edge < -0.75, 'a full stellar radius must clear the left edge at ' + aspect)
    const lead = -tides.age
    assert.ok(lead > 0)
    fly(f, lead + 1)
    const later = tides.event(f.frame(aspect, 900, look).frame, 'Auto')!
    assert.ok(later[24] < 20.6 && later[24] > 19.5 && later[3] === 1)
  }
})

test('a prograde orbit stays level above the disk in every camera hemisphere', () => {
  for (const latitude of [-1.52, -0.3, 0, 0.04, 1.2]) {
    const yaw = 1.98
    const orbit = new Inspiral(yaw, latitude)
    const data = new Float32Array(uniformFloats)
    const i = trackOffset + 2 * sections
    orbit.write(data, 0)
    let x = data[i], z = data[i+2], sweep = 0
    const height = data[i+1]
    assert.ok(Math.abs(height) > 0.55 && Math.abs(height) < 1.05)
    assert.ok(Math.hypot(x, z) > 14.55)
    assert.ok(x * Math.sin(yaw) + z * Math.cos(yaw) < 0, 'start on the far side')
    assert.ok(x * Math.cos(yaw) - z * Math.sin(yaw) < -17, 'enter from outside the disk')
    for (let frame = 1; frame <= (approach + 50) * 30; frame++) {
      orbit.write(data, frame / 30)
      const u = data[i], v = data[i+2]
      const r = Math.hypot(x,z), s = Math.hypot(u,v)
      // The fluid shader advects toward increasing atan2(x,z).
      const angle = Math.atan2(z * u - x * v, z * v + x * u)
      assert.ok(Math.abs(angle * 30 - 2.81 / ((r + s) * 0.5) ** 1.5) < 0.0001)
      assert.ok(s < r)
      assert.equal(data[i+1], height, 'no inclined pass or vertical bob')
      sweep += angle
      x = u
      z = v
    }
    assert.ok(sweep > 4 * Math.PI)
  }
})

function streamExtent(data: Float32Array, bound: Float32Array, t: number) {
  let extent = 0
  for (let j = 0; j <= sections; j++) {
    const i = trackOffset + 4 * j
    const r = Math.hypot(data[i], data[i + 1], data[i + 2])
    assert.ok(r >= 2.44 && r <= bound[j] + 0.00001, 'no outward spray')
    bound[j] = r
    if (j) extent += Math.hypot(data[i] - data[i-4], data[i+1] - data[i-3], data[i+2] - data[i-2])
    if (t === duration) assert.ok(Math.abs(data[i+1]) < 0.02, 'stream leaves the orbital plane')
  }
  return extent
}

function checkDisruption(latitude: number) {
  const orbit = new Inspiral(-1.34, latitude)
  const data = new Float32Array(uniformFloats)
  const bound = new Float32Array(sections + 1).fill(Infinity)
  for (let t = 0; t <= duration; t += 0.25) {
    orbit.write(data, t)
    const extent = streamExtent(data, bound, t)
    if (t === 0) assert.ok(extent < 2.2 * stellarRadius)
    if (t === approach + 34) {
      assert.ok(extent > 40 * stellarRadius, 'the envelope should be torn open on the second passage')
      assert.ok(data[21] > 0.6, 'the core should survive the first tear')
    }
    if (t === approach + 49) {
      assert.ok(extent > 78 * stellarRadius, 'stretch across another orbit before dissolution')
      assert.ok(data[21] > 0.3)
    }
    if (t === approach + 58) assert.ok(data[21] === 0 && data[26] > 0, 'hot debris outlives the star')
  }
}

test('the stream stays bound, stretches under differential rotation and settles at the disk', () => {
  for (const latitude of [0, 0.43, -0.34, -1.52, 1.49]) checkDisruption(latitude)
})

test('the last approach takes the shortest turn after repeated looks around', () => {
  const f = new Flight()
  f.preset('dive', 1.6)
  fly(f, 3)
  const d = f.descent!
  while (d.elapsed < REFOCUS) fly(f, 1 / 60, { yaw: 1 })
  function yaw() {
    const { frame } = f.frame(1.6, 900, look)
    return Math.atan2(-frame[12], -frame[14])
  }
  let angle = yaw(), travel = 0
  while (d.elapsed < ARRIVAL - 1) {
    d.turn()
    f.drag(0.53, 0)
    fly(f, 1 / 60, { yaw: 1 })
    const delta = yaw() - angle
    travel += Math.abs(Math.atan2(Math.sin(delta), Math.cos(delta)))
    angle = yaw()
  }
  assert.ok(travel <= Math.PI + 1e-5)
  assert.equal(Math.abs(angle), 0)
})
