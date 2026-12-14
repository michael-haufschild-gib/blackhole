import assert from 'node:assert/strict'
import { test } from 'node:test'
import { journey } from '../../src/music/journey.ts'
import { passage, performanceFor } from '../../src/music/passage.ts'
import { orbit } from '../../src/music/orbit.ts'
import type { Note } from '../../src/music/notation.ts'
import { phrase } from '../../src/music/phrasing.ts'
import { gainAt } from './gain.ts'

test('only the two major sevenths use neighbouring pitch classes, two octaves apart', () => {
  const chords = [...journey.exterior, ...journey.interior, ...orbit.changes]
  for (const { chord } of chords) {
    const intervals = chord.flatMap((a, i) => chord.slice(i + 1).map(b => b - a))
    const close = intervals.filter(n => [1, 11].includes(n % 12))
    const seventh = [35, 33].includes(chord[0]) && chord[3] === chord[0] + 23
    assert.deepEqual(close, seventh ? [23] : [], 'unresolved semitone in ' + chord)
  }
})

test('the actual echoes and octave voices never rub a minor second against the seventh', () => {
  for (const score of [passage, orbit.movement]) {
    const notes = score.notes.filter(n => n.part !== 'wake')
    for (const [i, note] of notes.entries()) {
      for (let j = i + 1; j < notes.length && notes[j].at < note.at + note.length - 1e-7; j++) {
        assert.notEqual(Math.abs(note.key - notes[j].key), 1, 'minor second at ' + notes[j].at)
      }
    }
  }
})

test('a changing tone is out of the dry mix before the next chord', () => {
  for (const note of passage.notes) {
    if (!note.legato) continue
    assert.equal(note.legato.release, 0, 'long tail on ' + note.key + ' starting ' + note.at)
    assert.equal(gainAt(note, note.at + note.length - 0.01), 0, 'late chord release')
  }
})

test('the cast changes during the flight rather than doubling every pitch from launch', () => {
  const cast = (t: number) => passage.notes.filter(n => n.at <= t && n.at + n.length > t)
  assert.ok(cast(2).length <= 6, 'crowded opening')
  assert.ok(cast(310).length > cast(2).length, 'no new voices inside')
  for (const part of ['tide', 'choir']) {
    assert.ok(!cast(310).some(n => n.part === part), part + ' had no rest')
    assert.ok(cast(475).some(n => n.part === part), part + ' never came back')
  }
  assert.ok(cast(479.8).length < cast(475).length, 'no breath before the first vowel')
})

function sounds(note: Note, free: boolean) {
  for (let dt = 0.05; dt < note.length; dt += 0.075) {
    const at = note.at + dt
    const level = note.legato ? gainAt(note, at) / note.level : phrase(note, at, free)
    if (level > 0.03) return true
  }
  return false
}

test('the score never allocates a whole phrase to a resting player', () => {
  const shorter = performanceFor({ elapsed: 0, cue: journey.extension * journey.beat })
  for (const movement of [passage, shorter, orbit.movement]) {
    for (const note of movement.notes) {
      assert.ok(sounds(note, movement === orbit.movement), 'silent ' + note.part + ' from ' + note.at)
    }
  }
})
