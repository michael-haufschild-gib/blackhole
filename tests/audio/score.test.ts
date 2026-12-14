import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ARRIVAL, Descent } from '../../src/flight/descent.ts'
import { dance } from '../../src/music/dance.ts'
import { orbit, tension } from '../../src/music/orbit.ts'
import { passage } from '../../src/music/passage.ts'
import { bars, expression, refrain } from '../../src/music/voice.ts'
import type { Movement, Note } from '../../src/music/notation.ts'

test('the score has finite, positive note spans and no onsets past a wrap', () => {
  for (const score of [orbit.movement, passage, dance]) {
    let last = -1
    for (const note of score.notes) {
      assert.ok(note.at >= 0 && note.at < score.repeat && note.at >= last)
      assert.ok(note.level > 0 && note.level <= 1)
      assert.ok(note.key >= (note.part === 'pedal' ? 19 : 24) && note.key <= 90 && Math.abs(note.pan) <= 1)
      assert.ok(note.length > 0.04 && note.length <= score.longest)
      last = note.at
    }
  }
})

function onsets(score: Movement, from: number, until: number, step: number) {
  const events: [number, Note][] = []
  for (let t = from; t < until; t += step) {
    score.between(t, Math.min(until, t + step), (note, at) => events.push([at, note]))
  }
  return events
}

test('uneven scheduling windows do not omit or double the downbeat', () => {
  for (const score of [orbit.movement, passage, dance]) {
    const duration = Math.min(50, score.repeat) + Math.min(350, 2 * score.repeat)
    const all = onsets(score, 0, duration, duration)
    for (const step of [1 / 30, 0.157, 0.5, 2]) {
      const split = onsets(score, 0, duration, step)
      assert.equal(split.length, all.length)
      for (const [j, [when, note]] of split.entries()) {
        assert.equal(note, all[j][1])
        assert.ok(Math.abs(when - all[j][0]) < 1e-9)
      }
    }
  }
})

test('a late arrival starts in the current bar even after several hours', () => {
  const now = 12 * 3600
  const a = onsets(dance, 0, 4, 0.135)
  const b = onsets(dance, now, now + 4, 0.135)
  assert.equal(a.length, b.length)
  for (const [i, [when, note]] of b.entries()) {
    assert.equal(note, a[i][1])
    assert.ok(Math.abs(when - now - a[i][0]) < 1e-9)
  }
})

test('the lips and singer perform exactly the same syllables, with room to breathe', () => {
  const sung = dance.notes.filter(note => note.part === 'solo')
  let cursor = 0
  for (const [i, bar] of bars.entries()) {
    let end = 0
    for (const [at, key, word, length] of bar) {
      const t = 2 * i + at
      const voice = sung[cursor++]
      assert.ok(at >= end && at + length <= 2)
      assert.deepEqual([voice.at, voice.key, voice.word, voice.length], [t, key, word, length])
      assert.ok(expression(t).open < 0.001)
      assert.ok(expression(t + length * 0.59).open > 0.48)
      assert.ok(expression(t + length).open < 0.001)
      end = at + length
    }
  }
  assert.equal(cursor, sung.length)
  assert.ok(expression(0.1).width > expression(0.36).width)
  assert.equal(expression(-2).open, 0)
})

test('articulation is bounded and repeats through the lyrical downbeat', () => {
  for (let i = 0; i <= refrain * 120; i++) {
    const time = i / 120
    const frame = expression(time)
    const again = expression(time + refrain)
    for (const key of ['open', 'emphasis', 'beat', 'width'] as const) {
      assert.ok(frame[key] >= 0 && frame[key] <= 1)
      assert.ok(Math.abs(frame[key] - again[key]) < 1e-9)
    }
    if (i % 60 === 0) assert.equal(frame.beat, 1)
  }
})

test('the two disruptions shape distinct climaxes and settle after an aborted visit', () => {
  const mix = (starAge: number) => tension({
    starAge, shock: 0, throttle: 0, boost: 0, surf: 0, proximity: 0.2, heading: 1, rate: 1, surge: 0,
  }, 0.38)
  assert.equal(mix(Infinity).heat, 0)
  assert.equal(mix(-35).capture, 0)
  assert.ok(mix(48.6).heat > 0.6)
  assert.ok(mix(56).heat < 0.06)
  assert.ok(mix(66.1).heat > 0.99)
  assert.ok(mix(82).rise < mix(48.6).rise)
})

test('a syllable on an exact scheduling boundary survives later refrains', () => {
  const boundary = 2 * refrain + 2.26
  const notes = onsets(dance, boundary, boundary + 0.01, 0.01)
  assert.equal(notes.length, 1)
  assert.equal(notes[0][0], boundary)
  assert.equal(notes[0][1].part, 'solo')
})

test('a slow stage frame advances the singer without multiplying the camera input', () => {
  const camera = (step: number) => {
    const dive = new Descent([0, 0, 1])
    dive.elapsed = ARRIVAL + 2 - step
    dive.update(step, { thrust: 0, pitch: 0.5, yaw: 1, turn: 0, rise: 0, boost: false })
    assert.equal(dive.elapsed, ARRIVAL + 2)
    return dive.frame(1.6, 800, [0.35, 1.7]).frame.slice(20, 24)
  }
  assert.deepEqual(camera(0.5), camera(0.065))
})
