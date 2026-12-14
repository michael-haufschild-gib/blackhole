import assert from 'node:assert/strict'
import { test } from 'node:test'
import { HORIZON } from '../../src/flight/tour.ts'
import { journey, type Cue } from '../../src/music/journey.ts'
import { dance } from '../../src/music/dance.ts'
import type { Movement } from '../../src/music/notation.ts'
import { harmony, orbit } from '../../src/music/orbit.ts'
import { passage, performanceFor } from '../../src/music/passage.ts'
import { entrance } from '../../src/music/voice.ts'
import { Tides } from '../../src/render/tides.ts'
import { scene } from './fixtures.mjs'

test('the sound check measures the shock that reaches the listener in the wide view', () => {
  const star = new Tides(false, true)
  for (let i = 0; i < 3; i++) star.observe(60, true)
  const frame = new Float32Array(36)
  frame[2] = 48
  frame[4] = frame[9] = 1
  frame[7] = 1.6
  frame[11] = 17.6 / (48 * 1.6)
  frame[14] = -1
  for (const t of [1.5, 36, 49, 50.1, 52, 56, 65, 67.6, 70, 72, 81]) {
    frame[23] = t
    star.event(frame, 'Auto')
    const audio = scene('star', t)
    assert.ok(Math.abs(audio.shock - star.shock) < 1e-5, `shock level at ${t}`)
  }
})

test('rhythm stays inside the written harmony, with no foreground solo before the singer', () => {
  for (const score of [orbit.movement, passage, dance]) {
    for (const [at, tones] of pitchClasses(score)) {
      assert.ok(tones.size >= 2, `isolated note at ${at}`)
    }
  }
})

function pitchClasses(score: Movement) {
  const grouped = new Map<number, Set<number>>()
  for (const note of score.notes) {
    if (score === dance && note.part === 'solo') continue
    if (note.delay === undefined) assert.ok(note.length >= 1.5, `short held note at ${note.at}`)
    else assert.ok(note.part === 'motion' && note.length <= 4.1 && note.length >= 0.35, 'wrong articulation')
    assert.ok(!['felt', 'drum', 'pluck', 'vocal'].includes(note.tone))
    const chord = grouped.get(note.at) ?? new Set()
    chord.add(note.key % 12)
    grouped.set(note.at, chord)
  }
  if (score !== dance) includeTies(grouped, score)
  return grouped
}

function includeTies(grouped: Map<number, Set<number>>, score: Movement) {
  for (const [at, tones] of grouped) for (const n of held(at, score)) tones.add(n.key % 12)
}

function held(at: number, score = passage) {
  return score.notes.filter(n => n.at <= at + 1e-6 && n.at + n.length > at + 1e-6)
}

// The upper ninth or fourth is prepared above the changing bass.
function arrival(cue: Cue, last?: Cue) {
  if (!last) return false
  if (last.name === 'Bbadd9' && cue.name === 'Bb') return true
  return last.name === 'D#m' || cue.name === 'Bmaj7' || cue.name === 'A#m7'
}

function verifyChord(start: number, cue: Cue, last?: Cue) {
  const at = start + cue.beat * journey.beat
  const notes = held(at + (arrival(cue, last) ? journey.beat : 0))
  const core = notes.filter(n => ['depth', 'tide', 'field', 'pair'].includes(n.part))
  const keys = new Set(core.map(n => n.key))
  const [root, , third, answer, crest] = cue.chord
  const expected = at >= HORIZON + entrance - 4 * journey.beat ? [root, third, answer] : [root, third, answer, crest]
  for (const pitch of expected) assert.ok(keys.has(pitch), 'missing ' + pitch + ' at ' + at)
  for (const pitch of keys) assert.ok(cue.chord.slice(0, 5).includes(pitch), 'extra pitch at ' + at)
  assert.equal(notes.filter(n => n.part === 'field').length, 1, 'doubled inner voice')
  for (const n of notes) assert.ok(cue.chord.some(k => (n.key - k) % 12 === 0))
}

test('the active voices follow the harmony through the last suspension and the first sung chord', () => {
  for (const [i, cue] of journey.exterior.entries()) verifyChord(0, cue, journey.exterior[i-1])
  for (const [i, cue] of journey.interior.entries()) verifyChord(HORIZON, cue, journey.interior[i-1])
  const major = new Set([2, 6, 9])
  for (const note of passage.notes) {
    if (note.at + note.length > HORIZON + entrance) assert.ok(major.has(note.key % 12), 'unresolved ' + note.key)
  }
})

test('only one prepared upper note carries through the three breaths and resolves inside a beat', () => {
  const galaxy = journey.interior.filter(c => c.beat >= 188)
  const cut = journey.extension * journey.beat
  const short = performanceFor({ cue: cut, elapsed: 0 })
  for (const [line, score, offset] of [
    [journey.exterior, passage, 0], [journey.compact, short, cut],
    [galaxy, passage, HORIZON], [orbit.changes, orbit.movement, 0],
  ] as const) {
    for (const i of [1, 2, 3]) {
      const time = line[i].beat * journey.beat + offset
      const voices = held(time, score).filter(n => n.part !== 'wake' && !line[i].chord.some(p => (n.key - p) % 12 === 0))
      assert.deepEqual(voices.map(n => n.key), [line[i-1].chord[4]])
      const resolve = voices[0].at + voices[0].length
      assert.ok(resolve > time + 0.35 && resolve < time + journey.beat)
      const next = held(resolve, score).find(n => n.part === 'pair' && n.pan < 0)
      assert.equal(next?.key, line[i].chord[4])
      assert.ok(Math.abs(next.at - resolve) < 1e-6, 'overlapping dry voices')
    }
  }
})

test('Free Flight changes harmonic rhythm and keeps close voice leading across the loop seam', () => {
  const { changes, movement } = orbit
  assert.equal(movement.repeat, 12 * 60)
  assert.equal(changes.length, 105)
  const bars = changes.map(c => c.span / (4 * journey.beat))
  assert.deepEqual(new Set(bars), new Set([1, 2, 3, 4]))
  for (let start = 0; start < movement.repeat; start += 80) {
    const section = changes.filter(c => c.time >= start && c.time < start + 80)
    assert.equal(section[0].time, start)
    assert.equal(section.reduce((sum, c) => sum + c.span / (4 * journey.beat), 0), 24)
  }
  assert.ok(changes.some(c => c.weight === 0 && c.drone === 0))
  assert.ok(changes.some(c => c.weight === 1 && c.drone === 1))
  for (const [i, { chord, span }] of changes.entries()) {
    assert.ok(span >= 4 * journey.beat)
    const after = changes[(i + 1) % changes.length].chord
    for (const [voice, key] of chord.entries()) {
      assert.ok(Math.abs(key - after[voice]) <= (voice === 0 ? 7 : 5), `voice ${voice} at chord ${i}`)
      if (voice) assert.ok(key > chord[voice - 1])
    }
  }
})

test('every change in Free Flight reaches the pressure oscillator at the written time', () => {
  const { changes, movement } = orbit
  for (const { time, span, chord } of changes) {
    for (const offset of [0.0001, span - 0.0001]) {
      assert.equal(harmony(time + offset).root, chord[0])
      assert.equal(harmony(movement.repeat + time + offset).root, chord[0])
    }
  }
})

test('Free Flight moves through several borrowed harmonies and gives each arc its own progression', () => {
  const { changes } = orbit
  const borrowed = changes.filter(c => c.chord.some(k => k % 12 === 8 || k % 12 === 3))
  assert.ok(borrowed.length >= 8)
  assert.ok(borrowed.some(c => c.time < 240) && borrowed.some(c => c.time >= 240))
  const paths = new Set<string>()
  for (let start = 0; start < orbit.movement.repeat; start += 80) {
    paths.add(changes.filter(c => c.time >= start && c.time < start + 80).map(c => c.chord[0]).join(','))
  }
  assert.equal(paths.size, 9)
})
