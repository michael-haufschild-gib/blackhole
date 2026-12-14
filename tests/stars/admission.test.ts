import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Flight } from '../../src/flight.ts'
import { Tides } from '../../src/render/tides.ts'
import { sections, trackOffset } from '../../src/render/inspiral.ts'

const idle = { thrust: 0, rise: 0, turn: 0, yaw: 0, pitch: 0, boost: false }
const look = [0.35, 1.7, 1.3, 1.5, 1]

test('only a full-speed rehearsal admits a star, without advancing its clock', () => {
  for (const allowed of [false, true]) {
    const f = new Flight(), tides = new Tides(false)
    f.tour()
    tides.observe(60, true, true)
    tides.prepare()
    const sample = () => tides.event(f.frame(1.6, 900, look).frame, 'Auto', f)
    for (let i = 0; i < 36; i++) {
      f.update(1 / 60, idle, tides.age)
      const probe = sample()!
      assert.equal(probe[3], 0, 'visible rehearsal')
      assert.ok(probe[20] > 42 && probe[26] > 0, 'missing breakup workload')
      assert.equal(tides.age, Infinity)
      assert.equal(tides.shock, 0)
    }
    tides.observe(allowed ? 60 : 43, true, f.opening)
    const result = sample()
    if (allowed) {
      assert.ok(result && result[20] < 0 && result[0] === 0)
      assert.ok(Number.isFinite(tides.age))
    } else {
      assert.equal(result, undefined)
      assert.equal(tides.age, Infinity)
      tides.observe(60, true, true)
      assert.equal(sample(), undefined, 'one fast window undid a failed rehearsal')
    }
  }
})

test('4× Tour leaves real time for the breakup trial and advances all of the wake', () => {
  const f = new Flight(), tides = new Tides(false)
  f.tour()
  const draw = () => tides.event(f.frame(1.6, 900, look).frame, 'Auto', f, false, 4)
  for (let i = 1; i <= 70; i++) {
    f.update(4 / 60, idle, tides.age, 4)
    if (i === 30) {
      tides.observe(60, true, f.opening)
      tides.prepare()
    }
    if (i === 70) tides.observe(60, true, f.opening)
    draw()
    if (i < 70) assert.equal(tides.age, Infinity)
  }
  assert.ok(Number.isFinite(tides.age), 'fast Tour bypassed a healthy star')
  for (const dt of [4 / 30, 4 * 0.065]) {
    f.update(dt, idle, tides.age, 4)
    assert.ok(Math.abs(draw()![7] - dt) < 1e-5, 'lost momentum during a slow frame')
  }
})

function checkInterruption(change: string) {
  const f = new Flight(), tides = new Tides(false)
  f.tour()
  tides.prepare()
  tides.observe(60, true, true)
  const draw = (quality: string, w = 1440, h = 900) => {
    f.update(1 / 60, idle, tides.age)
    return tides.event(f.frame(w / h, h, look).frame, quality, f)
  }
  const interrupted = change === 'Performance'
  for (let i = 0; i < (interrupted ? 6 : 35); i++) draw('Auto')
  if (interrupted) for (let i = 0; i < 29; i++) draw('Performance')
  tides.observe(60, true, true)
  if (change === 'replay') f.tour()
  const sample = () => draw(change === 'High' ? 'High' : 'Auto',
    change === 'width' ? 1728 : 1440, change === 'height' ? 1080 : 900)
  assert.ok(tides.warming(sample()), change + ' must start a fresh warmup')
  assert.equal(tides.age, Infinity)
  for (let i = 1; i < 35; i++) assert.equal(sample()?.[3], 0)
  tides.observe(60, true, true)
  assert.equal(sample()?.[0], 0)
  assert.ok(Number.isFinite(tides.age))
}

test('interrupted or resized rehearsals cannot clear a new launch', () => {
  for (const change of ['Performance', 'High', 'height', 'width', 'replay']) checkInterruption(change)
})

test('drawing the ship, tracing Kerr rays or doubling fluid steps requires fresh samples', () => {
  for (const change of ['hull', 'tracer', 'rate']) {
    const f = new Flight(), tides = new Tides(false)
    f.tour()
    f.camera = 'Pilot'
    tides.prepare()
    tides.observe(60, true, true)
    for (let i = 0; i < 35; i++) {
      f.update(1 / 60, idle, tides.age)
      tides.event(f.frame(1.6, 900, look).frame, 'Auto', f)
    }
    tides.observe(60, true, true)
    if (change === 'hull') f.camera = 'Chase'
    const draw = () => tides.event(f.frame(1.6, 900, look).frame, 'Auto', f, change === 'tracer', change === 'rate' ? 2 : 1)
    assert.ok(tides.warming(draw()), change)
    assert.equal(tides.age, Infinity)
    for (let i = 1; i < 35; i++) {
      f.update(1 / 60, idle, tides.age)
      draw()
    }
    tides.observe(60, true, true)
    assert.equal(draw()?.[0], 0)
    assert.ok(Number.isFinite(tides.age))
  }
})

test('looking away never lets a manual request rehearse an empty sky', () => {
  const f = new Flight(), tides = new Tides(false)
  f.select('free')
  f.drag(Math.PI, 0)
  for (let i = 0; i < 60; i++) f.update(1 / 60, idle)
  tides.prepare()
  for (let i = 0; i < 3; i++) tides.observe(60, true)
  tides.respawn()
  const { frame } = f.frame(1.6, 900, look)
  assert.ok(frame[14] > 0.97)
  const trial = tides.event(frame, 'Auto', f)!
  for (let j = 0; j <= sections; j++) {
    const i = trackOffset + 4 * j
    const x = trial[i] - trial[4], y = trial[i+1] - trial[5], z = trial[i+2] - trial[6]
    const depth = x*trial[16] + y*trial[17] + z*trial[18]
    assert.ok(depth > 0, 'material behind the rehearsal camera')
  }
  assert.equal(trial[11], frame[7])
  assert.equal(trial[19], frame[15])
  assert.equal(trial[3], 0)
  assert.equal(trial[7], 0)
  assert.equal(tides.age, Infinity)
})

function delayedRequest(f: Flight, tides: Tides, tour: boolean) {
  f.select('free')
  assert.ok(tides.respawn())
  if (tour) f.tour()
  else f.reset()
  // No star pipeline yet. A delayed load can miss the entire opening.
  for (let i = 0; i < (tour ? 300 : 60); i++) f.update(1 / 60, idle)
  tides.prepare()
  for (let i = 0; i < 3; i++) tides.observe(60, true)
  for (let i = 0; i < 60; i++) {
    f.update(1 / 60, idle, tides.age)
    const frame = f.frame(1.6, 900, look).frame
    assert.equal(tides.event(frame, 'Auto', f), undefined, 'stale stellar request')
  }
  if (tour) assert.ok(Math.abs(f.tourScore!.cue - 66) < 1e-7)
  assert.equal(tides.age, Infinity)
}

test('a queued Free Flight visitor cannot follow a reset while shaders are still loading', () => {
  const f = new Flight(), tides = new Tides(false)
  f.onReset = () => tides.reset()
  delayedRequest(f, tides, true)
  delayedRequest(f, tides, false)
})
