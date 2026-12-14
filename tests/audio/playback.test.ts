import assert from 'node:assert/strict'
import { test } from 'node:test'
import { CROSSING, Descent, FLIGHT_STEP, REFOCUS } from '../../src/flight/descent.ts'
import { ENCOUNTER, HORIZON } from '../../src/flight/tour.ts'
import { Playback, position } from '../../src/music/playback.ts'
import type { Scene } from '../../src/music/notation.ts'

const free: Scene = {
  throttle: 0, boost: 0, surf: 0, proximity: 0, surge: 0, starAge: Infinity,
  shock: 0, heading: 1, rate: 1, playback: 1,
}

function guided(elapsed: number, rate: number, compact = false): Scene {
  const cue = elapsed + (compact && elapsed >= 2.5 ? ENCOUNTER : 0)
  return cue < HORIZON
    ? { ...free, tour: { elapsed, cue }, rate }
    : { ...free, descent: cue - HORIZON, rate }
}

function near(scene: Scene, target: number) {
  const actual = position(scene)
  assert.ok(actual !== undefined && Math.abs(actual - target) < 1e-7, actual + ' instead of ' + target)
  assert.equal(scene.rate, 1)
}

test('both routes keep the same notes and echo spacing through 1×, 2×, 4× and back', () => {
  for (const compact of [false, true]) {
    const music = new Playback()
    let elapsed = 0
    for (let i = 0; i <= 440; i++) {
      const now = i / 40
      const rate = [1, 2, 4, 1, 0.1, 1][Math.floor(now / 2)]
      if (i) elapsed += rate / 40
      const heard = music.read(guided(elapsed, rate, compact), now)
      near(heard, now + (compact && now >= 2.5 ? ENCOUNTER : 0))
      assert.ok(Math.abs(heard.tour!.elapsed - now) < 1e-7)
    }
  }
})

test('a very late route decision cannot cut into an already sounding phrase', () => {
  const music = new Playback()
  for (let i = 0; i <= 104; i++) near(music.read(guided(i / 40, 0.1, true), i / 4), i / 4)
})

test('the visual horizon never restarts the music, even if the opening was shortened', () => {
  for (const compact of [false, true]) {
    const music = new Playback()
    const cut = compact ? ENCOUNTER : 0
    music.read(guided(0, 4, compact), 0)
    music.read(guided(10, 4, compact), 2.5)
    const now = (HORIZON - cut) / 4
    near(music.read(guided(now * 4, 4, compact), now), now + cut)
    near(music.read(guided(now * 4 + 1, 1, compact), now + 1), now + cut + 1)
  }
})

test('muting and restarting or switching to free flight discard stale offsets', () => {
  const music = new Playback()
  near(music.read(guided(0, 2), 1), 0)
  near(music.read(guided(8, 2), 5), 4)
  music.pause()
  near(music.read(guided(8, 2), 12), 4)
  near(music.read(guided(10, 2), 13), 5)
  music.pause()
  near(music.read(guided(27, 2), 14), 27)
  near(music.read(guided(0, 1), 15), 0)
  assert.equal(music.read(free, 16), free)
  const legacy = { ...guided(5, 0.1), playback: undefined }
  assert.equal(music.read(legacy, 17), legacy)
  near(music.read(guided(HORIZON + 1, 4), 18), HORIZON + 1)
})

test('slow flight repeats whole bars until the visual cue, then follows the singer exactly', () => {
  for (const rate of [0.1, 0.5, 2, 4]) {
    const music = new Playback()
    const focus = HORIZON + REFOCUS
    for (let i = 0; i / 4 * rate < focus - 2; i++) {
      const now = i / 4
      const heard = position(music.read(guided(now * rate, rate), now))!
      assert.ok(heard >= 0 && heard < focus, 'premature vocal pickup')
      const bars = (now - heard) * 0.3
      assert.ok(Math.abs(bars - Math.round(bars)) < 1e-6, 'lost the beat')
    }
    for (const beat of [0, 1, 2, 34, 66]) {
      near(music.read(guided(focus + beat, 1), focus / rate + beat), focus + beat)
    }
  }
})

test('fractional frame arithmetic cannot move an oscillator start by a sample', () => {
  for (const compact of [false, true]) {
    const written = new Playback(), changed = new Playback()
    let elapsed = 0, normal = 0
    for (let i = 0; i < 180; i++) {
      const at = i / 30
      const rate = [1, 2, 4, 1, 0.1, 1][Math.floor(at)]
      if (i) {
        elapsed += rate / 30
        normal += 1 / 30
      }
      const a = written.read(guided(normal, 1, compact), at)
      const b = changed.read(guided(elapsed, rate, compact), at)
      assert.deepEqual(a.tour, b.tour)
    }
  }
})

test('a slow display applies the same capped step before and after a visual speed change', () => {
  for (const compact of [false, true]) {
    const reference = new Playback(), music = new Playback()
    let elapsed = 0
    for (let i = 0; i <= 80; i++) {
      const now = i / 8
      const speed = [1, 2, 4, 1, 0.1, 1][Math.floor(now / 2)]
      if (i) elapsed += 0.065 * speed
      const normal = reference.read(guided(i * 0.065, 1, compact), now)
      const changed = music.read(guided(elapsed, speed, compact), now)
      assert.deepEqual(changed.tour, normal.tour)
    }
  }
})

// Keep the shader pending through the first second of a 4×
// descent. The camera waits at black, then spends its time credit
// in capped steps while audio callbacks continue at 60 Hz.
function delayedCrossing() {
  const dive = new Descent([0, 0, 1])
  const idle = { thrust: 0, turn: 0, rise: 0, pitch: 0, yaw: 0, boost: false }
  const music = new Playback()
  const frames = []
  let previous = HORIZON
  for (let i = 0; i <= 90; i++) {
    const rate = dive.rate(4)
    const travel = dive.step(i ? 1 / 60 : 0, rate, i > 60)
    dive.update(travel, idle)
    const scene = music.read({ ...free, descent: dive.elapsed, rate }, i / 60)
    const cue = position(scene)!
    frames.push({ screen: dive.elapsed, travel, advance: cue - previous })
    previous = cue
  }
  return frames
}

test('detached audio keeps playing while Descent waits for the shader at 4×', () => {
  const held = delayedCrossing().filter(f => f.screen === CROSSING && !f.travel)
  assert.ok(held.length > 5, 'the camera never waited')
  for (const { advance } of held) {
    assert.ok(Math.abs(advance - 1 / 60) < 1e-7, 'audio step during hold ' + advance)
  }
})

test('Descent repays the wait at 4× without speeding up the detached score', () => {
  const catchingUp = delayedCrossing().filter(f => f.travel === 4 * FLIGHT_STEP)
  assert.ok(catchingUp.length > 1, 'the camera never caught up')
  for (const { advance } of catchingUp) {
    assert.ok(Math.abs(advance - 1 / 60) < 1e-7, 'audio step during catch-up ' + advance)
  }
})
