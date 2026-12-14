import assert from 'node:assert/strict'
import { test } from 'node:test'
import { journey } from '../../src/music/journey.ts'
import { orbit } from '../../src/music/orbit.ts'
import { passage, performanceFor } from '../../src/music/passage.ts'
import { phrase } from '../../src/music/phrasing.ts'
import { gainAt } from './gain.ts'

const { beat } = journey
const offsets = [0, 1.5, 3]

test('hear the third continuously while the signal travels, even between echoes', () => {
  for (const movement of [passage, orbit.movement]) {
    const free = movement === orbit.movement
    const line = movement.notes.filter(n => n.part === 'field' && n.at < 20)
    let heard = 0
    for (let i = 0; i < 400; i++) {
      const time = i / 20
      const note = line.find(n => time >= n.at && time < n.at + n.length)!
      const strength = free ? phrase(note, time, true) : gainAt(note, time) / note.level
      if (strength > 0.25) heard++
    }
    assert.ok(heard > 360, 'gaps in the first 20 s, heard ' + 100 * heard / 400 + '%')
    const signals = movement.notes.filter(n => n.part === 'motion' && n.at < 20)
    assert.ok(signals.length >= 4 && signals.length <= 10, 'crowded signal ' + signals.length)
    assert.ok(signals.some(n => n.delay && n.delay >= 2.5))
  }
})

test('the opening makes space after the answer and saves the reverse swell for transitions', () => {
  for (const score of [passage, orbit.movement]) {
    const calls = score.notes.filter(n => n.part === 'motion' && n.at < 72 && !n.delay)
    assert.equal(calls.filter(n => n.tone === 'drop' && n.at < 25).length, 2)
    assert.ok(calls.filter(n => n.tone === 'lift').length <= 2)
    const middle = score.notes.find(n => n.at === 0 && n.part === 'field')!
    const levels = Array.from({ length: 41 }, (_, i) => phrase(middle, i / 4 + 1, score === orbit.movement))
    assert.ok(Math.max(...levels) / Math.min(...levels) < 1.13, 'repeated swell in the middle of the first chord')
  }
})

test('hold G sharp over the semitone, inversion and final two chords without reattacking', () => {
  const galaxy = journey.interior.filter(c => c.beat >= 188)
  for (const section of [journey.exterior, galaxy, orbit.changes]) {
    const movement = section === orbit.changes ? orbit.movement : passage
    const start = section === galaxy ? journey.horizon.exterior : 0
    const at = (start + section[3].beat) * beat
    const end = (start + section[8].beat) * beat
    const tie = movement.notes.find(n => n.part === 'pair' && n.key === 56 && n.at <= at && n.at + n.length >= end - 1e-6)
    assert.ok(tie, 'broken G sharp at ' + at)
    for (const cue of section.slice(4, 8)) {
      const t = (start + cue.beat) * beat
      const strength = movement === passage ? gainAt(tie, t) / tie.level : phrase(tie, t, true)
      assert.ok(strength > 0.27, 'written tie is inaudible at ' + t)
    }
  }
})

test('the galaxy recalls both pitches of the opening in half the time above the same minor chord', () => {
  const at = (journey.horizon.exterior + 188) * beat
  function signal(start: number, length: number) {
    const line = passage.notes.filter(n => n.tone === 'drop' && n.at >= start && n.at < start + length)
    assert.deepEqual(line.map(n => n.key), [58, 58, 58, 63, 63, 63])
    return line.filter(n => !n.delay).map(n => (n.at - start) / length)
  }
  const memory = signal(0, 16 * beat)
  for (const [i, t] of signal(at, 8 * beat).entries()) assert.ok(Math.abs(t - memory[i]) < 1e-6)
})

test('the lake reflects the opening fourth downwards and from the other side', () => {
  const notes = passage.notes.filter(n => n.part === 'motion' && n.at >= 356 * beat && n.at < 372 * beat)
  assert.deepEqual(notes.map(n => n.key), [60, 60, 60, 55, 55, 55])
  assert.deepEqual(notes.map(n => n.delay), [0, 2.5, 5, 0, 2.5, 5])
  assert.ok(notes[0].pan > 0 && notes[3].pan < 0)
  for (const n of notes.filter(n => !n.delay)) {
    const time = n.at + 0.35
    const held = passage.notes.filter(p => p.part === 'pair' && p.key === n.key && gainAt(p, time))
    assert.equal(held.length, 1)
    assert.ok(gainAt(held[0], time) < 0.25 * held[0].level, 'sustained chord masks the answer')
  }
})

test('the galaxy shifts two independent pulses into unison on the same held G sharp', () => {
  function overlap(from: number) {
    const pair = passage.notes.filter(n => n.part === 'pair' && n.at <= from * beat && n.at + n.length >= (from + 8) * beat - 1e-6)
    assert.deepEqual(pair.map(n => n.key).sort(), [56, 61])
    let both = 0, either = 0
    for (let i = 0; i < 128; i++) {
      const t = (from + i / 16) * beat
      const playing = pair.filter(n => gainAt(n, t) > n.level * 0.8).length
      if (playing) either++
      if (playing === 2) both++
    }
    assert.ok(either > 30, 'lost the rhythm')
    return both / either
  }
  assert.ok(overlap(458) < 1/3, 'the two voices start together')
  assert.ok(overlap(478) > 2/3, 'the two voices never meet')
})

test('the short flight leaves the signal exposed until the third chord', () => {
  const offset = journey.extension
  const compact = performanceFor({ elapsed: 0, cue: offset * beat })
  for (const seat of ['air', 'glow', 'pedal']) {
    const at = compact.notes.find(n => n.part === seat)!.at
    assert.ok(at >= (offset + 24) * beat, 'early ' + seat + ' at ' + at)
    assert.ok(at < (offset + 60) * beat, 'missed disk approach')
  }
})

test('the high C carries through the falling scale and colours the B flat as a ninth', () => {
  const line = passage.notes.filter(n => n.part === 'pair' && n.key === 60)
  const first = (journey.horizon.exterior + 68) * beat
  const last = (journey.horizon.exterior + 90) * beat
  const c = line.find(n => n.at <= first && n.at + n.length > last)
  assert.ok(c)
  for (const i of [72, 78, 84, 90]) {
    const time = (journey.horizon.exterior + i) * beat
    assert.ok(gainAt(c, time) > 0.9 * c.level, 'lost the common tone at ' + i)
  }
  const end = c.at + c.length
  assert.ok(end > last + 0.35 && end < last + beat)
  assert.ok(passage.notes.some(n => n.part === 'pair' && n.key === 62 && n.at === end))
})

test('the music gathers into the turning walls, then leaves the water open', () => {
  const bass = passage.notes.filter(n => n.part === 'tide')
  const count = (from: number) => {
    let total = 0
    for (let i = 0; i < 16; i++) {
      const beatAt = from + i / 2
      const at = (beatAt + 0.17) * beat
      const last = (beatAt - 0.03) * beat
      const strength = (time: number) => Math.max(...bass.map(n => gainAt(n, time) / n.level))
      if (strength(at) > 0.42 && strength(last) < 0.16) total++
    }
    return total
  }
  assert.ok(count(320) > count(304) && count(304) > count(288))
  assert.equal(count(324), 16)
  assert.equal(count(360), 0)
  const wall = journey.interior.find(c => c.beat === 84)!
  assert.deepEqual(wall.chord.slice(0, 5), [34, 41, 50, 53, 60])
  const run = journey.interior.filter(c => c.beat >= 98 && c.beat <= 110)
  assert.deepEqual(run.map(c => c.chord[0]), [31, 33, 34, 36, 38])
})

test('the inner voices exchange eighths while C stays audible over the first wall', () => {
  const under = (key: number, at: number) => {
    const note = passage.notes.find(n => n.legato && n.key === key && n.at < at && n.at + n.length > at)!
    return gainAt(note, at) / note.level
  }
  for (let i = 0; i < 8; i++) {
    const t = (325.2 + i / 2) * beat
    const d = under(50, t), f = under(53, t)
    assert.ok(i % 2 ? f > 2 * d : d > 2 * f, 'lost the inner rhythm at ' + t)
    assert.ok(under(60, t) > 1)
  }
})

test('the final eighths put extra weight on groups of three, three and two', () => {
  const line = passage.notes.filter(n => n.part === 'tide')
  for (let bar = 536; bar < 568; bar += 4) {
    const levels = Array.from({ length: 8 }, (_, i) =>
      Math.max(...line.map(n => gainAt(n, (bar + i / 2 + 0.15) * beat) / n.level)))
    const strongest = levels.flatMap((value, i) => value >= 0.88 ? [i / 2] : [])
    assert.deepEqual(strongest, offsets, 'lost the pulse at ' + bar)
  }
})
