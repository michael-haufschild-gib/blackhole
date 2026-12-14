import assert from 'node:assert/strict'
import { test } from 'node:test'
import { HORIZON } from '../../src/flight/tour.ts'
import { journey } from '../../src/music/journey.ts'
import { dance } from '../../src/music/dance.ts'
import type { Movement } from '../../src/music/notation.ts'
import { orbit } from '../../src/music/orbit.ts'
import { passage } from '../../src/music/passage.ts'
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

test('flight and descent use slow harmonic layers with no individual attacks or foreground solo', () => {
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
    assert.ok(note.length >= 1.5, `short note at ${note.at}`)
    assert.ok(!['felt', 'drum', 'pluck', 'vocal'].includes(note.tone))
    const chord = grouped.get(note.at) ?? new Set()
    chord.add(note.key % 12)
    grouped.set(note.at, chord)
  }
  // Include pitches tied across changes in the other parts.
  if (score === passage) {
    for (const [at, tones] of grouped) for (const n of held(at)) tones.add(n.key % 12)
  }
  return grouped
}

function held(at: number) {
  return passage.notes.filter(n => n.at <= at && n.at + n.length - n.legato!.release > at + 1e-6)
}

test('all six voices follow the harmony through the last suspension and the first sung chord', () => {
  const sections = [[0, journey.exterior], [HORIZON, journey.interior]] as const
  for (const [start, changes] of sections) {
    for (const cue of changes) {
      const at = start + cue.beat * journey.beat
      const notes = held(at + 1e-6)
      const core = notes.filter(n => ['depth', 'field', 'pair'].includes(n.part))
      assert.equal(core.length, 8, 'missing or duplicate player at ' + at)
      assert.deepEqual(new Set(core.map(n => n.key)), new Set(cue.chord), 'voicing at ' + at)
      for (const n of notes) assert.ok(cue.chord.some(k => (n.key - k) % 12 === 0))
    }
  }
  const major = new Set([2, 6, 9])
  for (const note of passage.notes) {
    if (note.at + note.length > HORIZON + entrance) assert.ok(major.has(note.key % 12), 'unresolved ' + note.key)
  }
})

test('the exterior uses the same harmonic rhythm and close voice leading across the loop seam', () => {
  const { changes, movement } = orbit
  assert.equal(movement.repeat, 12 * 60)
  assert.equal(changes.length, 108)
  assert.equal(new Set(changes.map(c => c.span)).size, 1)
  assert.ok(changes.some(c => c.weight === 0 && c.drone === 0))
  assert.ok(changes.some(c => c.weight === 1 && c.drone === 1))
  for (const [i, { chord, span }] of changes.entries()) {
    assert.ok(span >= 5)
    const after = changes[(i + 1) % changes.length].chord
    for (const [voice, key] of chord.entries()) {
      assert.ok(Math.abs(key - after[voice]) <= (voice === 0 ? 7 : 5), `voice ${voice} at chord ${i}`)
      if (voice) assert.ok(key > chord[voice - 1])
    }
  }
})
