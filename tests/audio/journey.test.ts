import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Director, ENCOUNTER, HORIZON } from '../../src/flight/tour.ts'
import { bars, entrance } from '../../src/music/voice.ts'
import { passage } from '../../src/music/passage.ts'
import { journey, type Cue } from '../../src/music/journey.ts'
import { gainAt } from './gain.ts'
import { orbit } from '../../src/music/orbit.ts'

const { beat, extension, compact, exterior, interior } = journey

function closeVoices(from: Cue, to: Cue) {
  for (const [i, pitch] of to.chord.entries()) {
    const limit = i >= 4 ? 3 : 5
    assert.ok(Math.abs(pitch - from.chord[i]) <= limit, `voice ${i} from ${from.name} to ${to.name}`)
  }
}

test('both openings lead to the same bank without a second launch at the edit', () => {
  assert.equal(extension * beat, ENCOUNTER)
  assert.equal(journey.horizon.compact * beat, 140)
  assert.equal(journey.horizon.exterior * beat, HORIZON)
  assert.deepEqual(exterior.slice(0, 2), compact.slice(0, 2))
  assert.equal(exterior[1].beat, 16)
  assert.deepEqual(exterior.slice(0, 8).map(c => c.beat), [0, 16, 32, 48, 60, 80, 96, 104])
  assert.equal(exterior.filter(c => c.name === 'D#m').length, 1)
  assert.deepEqual(exterior.slice(12), compact.slice(8).map(c => ({ ...c, beat: c.beat + extension })))
  assert.equal(compact.at(-1)!.name, 'Dsus')
  assert.equal(journey.horizon.compact - compact.at(-1)!.beat, 4)
  assert.deepEqual(exterior.at(-1)!.chord, interior[0].chord)
})

function commonTone(last: Cue, cue: Cue, inside: boolean) {
  const rest = inside ? [196, 204, 212, 283, 318, 322].includes(cue.beat)
    : ['Bmaj7', 'A#m7'].includes(cue.name) || last.name === 'D#m'
  const held = cue.chord.slice(0, 5).some((n, j) => n === last.chord[j])
  assert.equal(held, !rest, 'wrong breath at ' + cue.beat)
  if (inside && [90, 283].includes(cue.beat)) assert.equal(cue.name, 'Bb')
}

test('keep common voices tied between the chromatic phrases and the last ascent', () => {
  for (const section of [exterior, compact, interior]) {
    assert.equal(section[0].beat, 0)
    for (const [i, cue] of section.entries()) {
      assert.ok(cue.chord.every((p, j, row) => !j || p > row[j - 1]))
      if (!i) continue
      const last = section[i - 1]
      assert.ok(cue.beat - last.beat >= 2, 'less than two beats for a sustained chord')
      closeVoices(last, cue)
      commonTone(last, cue, section === interior)
    }
  }
})

test('the major fourth turns minor over the same pedal in both halves', () => {
  for (const section of [exterior, interior]) {
    const i = section.findIndex(cue => cue.name === 'G/D')
    const before = section[i], after = section[i+1]
    assert.equal(after.name, 'Gm/D')
    assert.deepEqual(before.chord.slice(0, 3), after.chord.slice(0, 3))
    assert.equal(before.chord[3] - after.chord[3], 1)
    assert.equal(before.chord[4], after.chord[4])
  }
})

test('the same falling bass compresses from a long first statement to the final approach', () => {
  const line = [38, 36, 34, 33]
  function spans(part: readonly Cue[]) {
    // Changing the ninth to the third over B flat doesn't move the bass.
    const bass = part.filter((c, i) => c.name !== 'Bb' || part[i - 1]?.name !== 'Bbadd9')
    return bass.flatMap((cue, i) =>
      line.every((p, j) => bass[i + j]?.chord[0] === p) ? [bass[i + 3].beat - cue.beat] : [])
  }
  const before = spans(exterior), after = spans(interior)
  assert.deepEqual(spans(compact), [24, 18])
  assert.deepEqual(before, [24, 24, 18])
  assert.deepEqual(after, [18, 16, 12, 9])
})

test('save the major third for the singer at 280 seconds', () => {
  const fifth = interior.at(-2)!, arrival = interior.at(-1)!
  assert.equal(arrival.beat * beat, entrance)
  assert.equal(arrival.beat - fifth.beat, 4)
  assert.deepEqual(new Set(fifth.chord.map(n => n % 12)), new Set([2, 9]))
  assert.deepEqual(new Set(arrival.chord.map(n => n % 12)), new Set([2, 6, 9]))
  for (const cue of [...exterior, ...interior.slice(0, -1)]) {
    const classes = cue.chord.map(p => p % 12)
    assert.ok(!classes.includes(2) || !classes.includes(6), 'D major arrived too early')
  }
})

test('the lower line moves from quarters to mixed values and finally all eighths', () => {
  const low = passage.notes.filter(n => n.part === 'tide')
  function count(first: number) {
    const keys = new Set<number>()
    for (let i = 0; i < 16; i++) {
      const at = (first + i / 2 + 0.19) * beat
      const notes = low.filter(n => gainAt(n, at) > n.level * 0.5)
      assert.ok(notes.length <= 1, 'multiple bass strokes at ' + at)
      if (notes.length) keys.add(i)
    }
    return keys.size
  }
  assert.equal(count(432), 8)
  assert.ok(count(504) > 8 && count(504) < 16)
  assert.equal(count(552), 16)
})

test('every eighth releases beneath the ascent and before the last breath', () => {
  const bass = passage.notes.filter(n => n.part === 'tide')
  for (let onset = 535; onset < 571.5; onset += 0.5) {
    const at = (onset + 0.15) * beat
    const stroke = bass.find(n => n.at <= at && n.at + n.length > at)
    assert.ok(stroke, 'missing stroke at beat ' + onset)
    const level = (offset: number) => gainAt(stroke, (onset + offset) * beat) / stroke.level
    assert.ok(level(0.15) > 0.6, 'weak stroke at beat ' + onset)
    assert.ok(level(0.41) < 0.3, 'late release at beat ' + onset)
    // The last 0.1 µs of each AudioParam curve is a guard. Linear
    // interpolation across it can return a fraction of a sample.
    assert.ok(level(0.49) < 1e-7, 'no pause at beat ' + onset)
  }
})

test('the high F and its supporting third continue between the low strokes', () => {
  const upper = passage.notes.filter(n => n.part === 'pair' || n.part === 'field')
  for (const gap of [560.44, 560.94, 561.44]) {
    const held = upper.filter(n => gainAt(n, gap * beat) > n.level * 0.6)
    assert.deepEqual(new Set(held.map(n => n.key)), new Set([57, 60, 65]))
  }
})

test('the major third blooms under the first sung D before the singer takes it up', () => {
  // The note can exist on paper while the outgoing synth fades faster
  // than its attack. Inspect the actual envelope through the first vowel.
  const at = HORIZON + entrance
  const [, , , duration] = bars[0][0]
  const thirds = passage.notes.filter(n => n.at === at && n.part === 'field' && n.key === 54)
  assert.ok(thirds.length)
  for (const note of thirds) {
    const level = gainAt(note, at + duration) / note.level
    assert.ok(level > 0.18, `F# reached only ${(100 * level).toFixed(1)}% under the first syllable`)
  }
})

function starAge(t: number, admitted: number, until: number) {
  return t >= admitted && t < until ? t - admitted : Infinity
}

function simulate(until: number, admitted = 0.5) {
  const director = new Director()
  const full = until > admitted
  let jumps = 0, previous = 0
  const duration = full ? HORIZON : HORIZON - ENCOUNTER
  for (let i = 0; i < duration * 30; i++) {
    // Once seen, even a single valid age commits both the camera and
    // the score. Later missing samples must never cause a partial cut.
    const pose = director.advance(1/30, starAge(i/30, admitted, until))
    const { cue, elapsed } = director.score
    const step = cue - previous
    const skip = !full && elapsed >= 2.5 ? ENCOUNTER : 0
    assert.ok(Math.abs(cue - elapsed - skip) < 1e-7, 'score changed routes after ' + until)
    if (step > 0.034) {
      jumps++
      assert.ok(Math.abs(step - ENCOUNTER - 1/30) < 1e-7, 'partial cut')
    } else assert.ok(Math.abs(step - 1/30) < 1e-7, 'tempo slipped')
    assert.equal(pose.finished, i + 1 === duration * 30, 'wrong horizon cue')
    previous = cue
  }
  assert.equal(jumps, full ? 0 : 1)
  assert.ok(Math.abs(previous - HORIZON) < 1e-7)
}

test('the two routes stay on the beat even if star readings stop', () => {
  for (const until of [0, 0.51, 1.01, 3, 6, 7.53, 26, 35, 42.2, 51, 55, 58, 62, 63.73, 69, 71, Infinity]) simulate(until)
  simulate(69.9, 2.46)
})

test('keep common tones sounding and carry the actual instruments through darkness', () => {
  const ends = HORIZON + entrance
  const held = (t: number) => passage.notes.filter(n => n.at < t && n.at + n.length > t + 1e-6)
  const across = held(HORIZON).filter(n => n.at + n.length > HORIZON + 5)
  assert.ok(across.length === 8, 'the music restarted at the horizon')
  assert.ok(!passage.notes.some(n => n.at === HORIZON), 'a note attacked on the scene switch')
  const top = passage.notes.filter(n => n.part === 'pair' && n.key === 62)
  const pivot = exterior.find(cue => cue.name === 'Dm')!.beat * beat
  assert.ok(top.some(n => n.at === pivot && n.at + n.length >= HORIZON - 4 * beat), 'D keeps restarting')
  assert.deepEqual(new Set(held(ends).map(n => n.key)), new Set([38, 57]))
  assert.ok(passage.notes.some(n => n.at === ends && n.key === 54))
})

test('at the merger the leading tone resolves and the root strikes under a held A', () => {
  assert.equal(journey.contact, 301)
  const change = HORIZON + journey.contact * beat
  const pair = passage.notes.filter(n => n.part === 'pair')
  const high = pair.find(n => n.key === 61 && Math.abs(n.at + n.length - change) < 1e-6)
  const resolved = pair.find(n => n.key === 62 && n.at === change)
  const held = pair.find(n => n.key === 57 && n.at < change && n.at + n.length > change + 1)
  const bass = passage.notes.find(n => n.part === 'tide' && n.at === change && n.key === 38)
  assert.ok(high && resolved && held && bass)
  assert.equal(gainAt(high, change - 0.015), 0, 'C sharp lingered into D minor')
  assert.ok(gainAt(bass, change + 0.14) > 0.5 * bass.level, 'missing downbeat')
  assert.ok(gainAt(resolved, change + 0.51) > 0, 'D never arrived')
})

test('only the four bars after the shock answer the falling bass with a complete ascent', () => {
  assert.equal(journey.front, 308)
  const steps = interior.filter(cue => cue.beat >= journey.front && cue.beat <= 324)
  const rise = [31, 33, 34, 36, 38, 40, 41, 43, 45]
  assert.deepEqual(steps.map(cue => cue.chord[0]), rise)
  for (const [i, cue] of steps.entries()) {
    assert.equal(cue.beat, 308 + 2 * i)
    const at = HORIZON + cue.beat * beat
    const stroke = passage.notes.find(n => Math.abs(n.at - at) < 1e-6 && n.part === 'tide')
    assert.ok(stroke && stroke.key === rise[i])
    assert.ok(gainAt(stroke, at + 0.14) > 0.5 * stroke.level)
  }
  assert.equal(steps[6].chord[4], 65, 'reserve F4 for the last arrival in major')
})

test('the third slips down a semitone in three registers as each new landscape opens', () => {
  for (const [beat, voice, high, low] of [[44, 4, 62, 61], [120, 2, 52, 51], [172, 3, 57, 56]]) {
    const index = interior.findIndex(cue => cue.beat === beat)
    assert.ok(index > 0, 'missing cadence at ' + beat)
    const last = interior[index - 1].chord
    const current = interior[index].chord
    assert.equal(last[voice], high)
    assert.equal(current[voice], low)
    assert.equal(last[0], current[0], 'keep the bass underneath the turn at ' + beat)
    assert.ok(last.filter((key, i) => key === current[i]).length >= 3)
    const t = HORIZON + beat * journey.beat
    const before = passage.notes.find(n => n.key === high && n.legato && Math.abs(n.at + n.length - t) < 1e-6)
    const after = passage.notes.find(n => n.key === low && n.legato && Math.abs(n.at - t) < 1e-6)
    assert.ok(before && after)
    assert.equal(gainAt(before, t - 0.015), 0)
    assert.ok(gainAt(after, t + 1.5) > 0.18 * after.level, 'silent borrowed third at ' + beat)
  }
})


// Transpose every member by a fourth, including the chromatic
// E major seventh. Keep both bars of the final major chord.
const sequence = ['D#m', 'C#', 'Bmaj7', 'A#m7', 'Amaj7', 'G#m7', 'C#', 'C#']
const pitches = [
  [3, 6, 10], [1, 5, 8], [11, 3, 6, 10], [10, 1, 5, 8],
  [9, 1, 4, 8], [8, 11, 3, 6], [1, 5, 8], [1, 5, 8],
]

test('the complete D sharp minor progression opens both launches and returns in the galaxy', () => {
  for (const section of [exterior, compact, interior.filter(cue => cue.beat >= 188)]) {
    assert.deepEqual(section.slice(0, 8).map(cue => cue.name), sequence)
    checkProgression(section)
  }
  checkProgression(orbit.changes)
  checkProgression(orbit.changes.slice(-8))
})

function checkProgression(section: readonly { chord: readonly number[] }[]) {
  assert.deepEqual(section[6].chord, section[7].chord)
  for (const [i, tones] of pitches.entries()) {
    const chord = section[i].chord
    assert.equal(chord[0], [39, 37, 35, 34, 33, 35, 37, 37][i], 'wrong bass for ' + sequence[i])
    assert.deepEqual(new Set(chord.slice(0, 5).map(k => k % 12)), new Set(tones))
    if (tones.length === 4) assert.equal(chord[i === 5 ? 1 : 3] % 12, tones[3], 'missing seventh')
    const last = section[i-1]?.chord
    if (last) assert.ok(chord.every((key, j) => Math.abs(key - last[j]) <= 2), 'leap approaching ' + sequence[i])
    if (i >= 3) assert.equal(chord[3], 56, 'G sharp moved')
  }
}
