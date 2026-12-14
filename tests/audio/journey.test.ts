import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Director, ENCOUNTER, HORIZON } from '../../src/flight/tour.ts'
import { entrance } from '../../src/music/voice.ts'
import { passage } from '../../src/music/passage.ts'
import { journey, type Cue } from '../../src/music/journey.ts'

const { beat, extension, compact, exterior, interior } = journey

function closeVoices(from: Cue, to: Cue) {
  for (const [i, pitch] of to.chord.entries()) {
    const limit = i >= 4 ? 2 : i === 0 ? 7 : 5
    assert.ok(Math.abs(pitch - from.chord[i]) <= limit, `voice ${i} from ${from.name} to ${to.name}`)
  }
}

test('the extra minute holds the same low D over each chord and leads into the compact score', () => {
  assert.equal(extension * beat, ENCOUNTER)
  assert.equal(journey.horizon.compact * beat, 140)
  assert.equal(journey.horizon.exterior * beat, HORIZON)
  const opening = exterior.filter(c => c.beat < extension)
  for (const cue of opening) {
    assert.equal(cue.chord[0], 38, 'hold the low D')
    closeVoices(cue, compact[0])
  }
  assert.deepEqual(exterior.slice(opening.length), compact.map(c => ({ ...c, beat: c.beat + extension })))
  assert.equal(compact.at(-1)!.name, 'Dsus')
  assert.equal(journey.horizon.compact - compact.at(-1)!.beat, 4)
  assert.deepEqual(exterior.at(-1)!.chord, interior[0].chord)
})

test('chords stay open and at least one of the two high tones holds across every change', () => {
  for (const section of [exterior, interior]) {
    assert.equal(section[0].beat, 0)
    for (const [i, cue] of section.entries()) {
      assert.ok(cue.chord.every((p, j, row) => !j || p > row[j - 1]))
      if (!i) continue
      const last = section[i - 1]
      assert.ok(cue.beat - last.beat >= 2, 'less than two beats for a sustained chord')
      closeVoices(last, cue)
      assert.ok(cue.chord[4] === last.chord[4] || cue.chord[5] === last.chord[5], `moving pair at ${cue.beat}`)
    }
  }
})

test('the pedal carries contrary motion inside a stationary high pair', () => {
  const opens = exterior.some(({ chord: a }, i) => {
    const b = exterior[i + 1]?.chord
    return b && a[0] === b[0] && a[4] === b[4] && a[5] === b[5] && a[2] > b[2] && a[3] < b[3]
  })
  assert.ok(opens)
})

test('the same falling bass compresses from a long first statement to the final approach', () => {
  const line = [38, 36, 34, 33]
  const spans = (part: readonly Cue[]) => part.flatMap((cue, i) =>
    line.every((p, j) => part[i + j]?.chord[0] === p) ? [part[i + 3].beat - cue.beat] : [])
  const before = spans(compact), after = spans(interior)
  assert.ok(before.length >= 2 && after.length >= 2)
  assert.ok(before[0] > before.at(-1)! && before.at(-1)! >= after[0])
  assert.ok(after.at(-1)! <= before[0] / 3)
})

test('save the major third for the singer at 280 seconds', () => {
  const fifth = interior.at(-2)!, arrival = interior.at(-1)!
  assert.equal(arrival.beat * beat, entrance)
  assert.equal(arrival.beat - fifth.beat, 4)
  assert.deepEqual(new Set(fifth.chord.map(n => n % 12)), new Set([2, 9]))
  assert.deepEqual(new Set(arrival.chord.map(n => n % 12)), new Set([2, 6, 9]))
  for (const cue of [...exterior, ...interior.slice(0, -1)]) {
    assert.ok(!cue.chord.some(p => p % 12 === 6), 'F# arrived too early')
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
  const held = (t: number) => passage.notes.filter(n => n.at < t && n.at + n.length > t)
  const across = held(HORIZON).filter(n => n.at + n.length > HORIZON + 5)
  assert.ok(across.length >= 12, 'the music restarted at the horizon')
  assert.ok(!passage.notes.some(n => n.at === HORIZON), 'a note attacked on the scene switch')
  const top = passage.notes.filter(n => n.part === 'pair' && n.key === 69)
  assert.ok(top.some(n => n.length >= 32), 'the high A keeps restarting')
  assert.ok(held(ends).length >= 8)
  assert.ok(passage.notes.some(n => n.at === ends && n.key === 54))
})
