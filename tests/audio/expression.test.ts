import assert from 'node:assert/strict'
import { test } from 'node:test'
import { flightMix, passageMix } from '../../src/music/dynamics.ts'
import type { Ensemble } from '../../src/music/ensemble.ts'
import { hz, type Part, type Scene } from '../../src/music/notation.ts'
import { journey } from '../../src/music/journey.ts'
import { passage, performanceFor } from '../../src/music/passage.ts'
import { orbit } from '../../src/music/orbit.ts'
import { HORIZON } from '../../src/flight/tour.ts'

const still = {
  starAge: Infinity, heading: 1, rate: 1, throttle: 0, boost: 0,
  surf: 0, surge: 0, shock: 0, proximity: 0.21,
}

// Read the section gains before smoothing. Gaze and approach can both
// change without advancing the score or starting another instrument.
function faders(at: number, frame: Partial<Scene>) {
  const gain = new Map<Part, number>()
  const players = {
    set(part: Part, value: number) { gain.set(part, value) },
    weight(_hz: number, value: number) { gain.set('weight', value) },
    distance() {},
  } as Ensemble
  const scene = { ...still, ...frame }
  if (scene.tour) passageMix(players, scene, scene.tour.cue, at)
  else if (scene.descent === undefined) flightMix(players, scene, at, at)
  else passageMix(players, scene, HORIZON + scene.descent, at)
  return (part: Part) => gain.get(part) ?? 0
}

test('looking away in Free Flight draws out distant tones and eases the bass', () => {
  const inward = faders(86, {})
  const stars = faders(86, { heading: -1 })
  assert.ok(stars('pair') > 1.18 * inward('pair'))
  assert.ok(stars('depth') < 0.85 * inward('depth'))
})

test('climbing clear of the disk widens the high chord without adding sub-bass', () => {
  const plane = faders(86, { altitude: 0.01 })
  const clear = faders(86, { altitude: -0.41 })
  assert.ok(clear('air') > 1.24 * plane('air'))
  assert.ok(clear('weight') <= plane('weight'))
})

test('an actual inward fall gathers the crossing chord and reversing lets it go', () => {
  const close = { boost: 0.7, throttle: 0.89, proximity: 0.97 }
  const fall = faders(220, { ...close, inbound: 0.88 })
  const brake = faders(220, { ...close, inbound: 0 })
  const far = faders(220, { ...close, inbound: 0.88, proximity: 0.09 })
  assert.ok(fall('wake') > 0.55)
  assert.ok(fall('field') < brake('field') / 2)
  assert.equal(brake('wake'), 0)
  assert.equal(far('wake'), 0)
  for (const { time, span } of orbit.changes) {
    const axis = orbit.movement.notes.filter(n => n.part === 'wake' && n.at <= time + 1e-6 && n.at + n.length >= time + span - 1e-6)
    assert.deepEqual(new Set(axis.map(n => n.key % 12)), new Set([2, 9]))
  }
})

test('the Free Flight pair carries common pitches over changes instead of attacking every other bar', () => {
  for (const key of [57, 62]) {
    const pedal = orbit.movement.notes.filter(n => n.part === 'pair' && n.key === key)
    assert.ok(pedal.some(n => n.length >= 32 * journey.beat), 'unbroken pedal ' + key)
  }
})

test('both long arcs let the ninth return to D as the minor third enters', () => {
  for (const start of [0, 480]) {
    const phrase = orbit.changes.filter(cue => cue.time >= start && cue.time < start + 85)
    const question = phrase.findIndex(c => c.chord[4] === 64)
    assert.ok(question >= 0, 'missing suspension at ' + start)
    const { chord, time, span } = phrase[question]
    assert.equal(chord[2], 50)
    const answer = phrase[question + 1]
    assert.equal(answer.chord[4], 62)
    assert.equal(answer.chord[2], 53)
    const high = orbit.movement.notes.find(n => n.part === 'pair' && n.key === 64 && n.at === time)
    assert.equal(high?.length, span, 'ninth lingered over the new third')
  }
})

test('the E sharp above C sharp becomes the minor third of the merger chord', () => {
  const after = journey.compact[8]
  const before = journey.compact[7]
  const merger = journey.interior.find(c => c.beat === journey.contact)!
  assert.deepEqual(new Set(after.chord.map(n => n % 12)), new Set([2, 5, 9]))
  assert.deepEqual(merger.chord, after.chord)
  assert.equal(before.chord[2], 53)
  assert.equal(after.chord[2], 53)
  assert.equal(after.chord[0] - before.chord[0], 1)
})

test('the bass marks the merger and the octave opens when the front reaches the camera', () => {
  const change = (beat: number, part: Part) => faders(0, { descent: beat * journey.beat })(part)
  assert.ok(change(journey.contact, 'depth') > 1.1 * change(295, 'depth'))
  assert.ok(change(journey.front, 'glow') > 1.08 * change(journey.contact, 'glow'))
  assert.equal(journey.interior.find(c => c.beat === journey.front)?.name, 'Gm7')
})

test('looking back keeps the distant pair in earshot through the shock front, then centers for the singer', () => {
  const rear = (t: number) => faders(t, { descent: t, heading: -1 })('wake')
  const ahead = (t: number) => faders(t, { descent: t, heading: 1 })('wake')
  const front = journey.front * journey.beat
  assert.ok(rear(front) > ahead(front) + 0.3)
  assert.equal(rear(280), ahead(280))
})

test('the Free Flight sub-bass follows the bass through the final cadence', () => {
  const pedal = orbit.movement.notes.filter(n => n.part === 'pedal')
  for (const { time, span, chord, drone } of orbit.changes) {
    if (drone < 0.7) continue
    const at = time + span / 2
    const bass = pedal.find(n => n.at < at && n.at + n.length > at)
    assert.equal(bass?.key, chord[0] - 12, 'untuned sub-bass at ' + at)
    assert.ok(faders(at, { proximity: 0 })('pedal') > 0.56)
  }
})

test('F4 is a single voice at the sixths, the turning walls and the crest', () => {
  assert.ok(orbit.movement.notes.every(n => n.key <= 64))
  const high = passage.notes.filter(n => n.key > 64)
  const fromEntry = high.map(n => Math.round((n.at - HORIZON) / journey.beat))
  assert.deepEqual(fromEntry, [8, 84, 87, 90, 144, 256, 320])
  for (const [i, note] of high.entries()) {
    assert.equal(note.key, 65)
    assert.ok(!i || high[i-1].at + high[i-1].length <= note.at)
    if (fromEntry[i] >= 84 && fromEntry[i] <= 90) {
      assert.equal(note.tone, 'bloom')
      assert.ok(note.level <= 0.095 && note.length < 2.5)
    } else {
      assert.equal(note.part, 'pair')
      assert.ok(note.level < 0.05 && note.length <= 5)
    }
  }
})

test('both Tour edits and Free Flight open in D sharp minor', () => {
  for (const opening of [journey.exterior[0], journey.compact[0], orbit.changes[0]]) {
    assert.deepEqual(new Set(opening.chord.map(n => n % 12)), new Set([3, 6, 10]))
  }
})

test('the low D sharp holds through four opening bars on either route', () => {
  for (const start of [0, journey.extension]) {
    const time = start * journey.beat
    const notes = performanceFor({ cue: time, elapsed: 0 }).notes.filter(n => n.part === 'depth' && n.key === 39 && n.at === time)
    assert.equal(notes.length, 1)
    assert.equal(notes[0].length, 16 * journey.beat)
    assert.equal(notes[0].legato!.release, 0)
  }
})

test('the first bar introduces the middle voice over D sharp and holds the upper pair back', () => {
  for (const free of [false, true]) {
    const at = (t: number) => faders(t, free ? { proximity: 0.06 } : { tour: { cue: t, elapsed: t } })
    const first = at(2)
    assert.ok(first('depth') > 0.1 && first('depth') < 0.26)
    assert.ok(first('field') > 0.14, 'inaudible first bar')
    assert.ok(first('pair') < 0.5 * first('field'), 'too much chord over the rhythm')
    assert.ok(at(12)('pair') > first('pair') * 1.5, 'answer comes in too soon')
    assert.ok(at(36)('pair') > at(12)('pair'), 'upper notes never emerge')
  }
})

test('both Tour routes ease up from first touch as the bass and its sub-bass arrive', () => {
  for (const cut of [0, journey.extension * journey.beat]) {
    const at = (elapsed: number) => faders(elapsed, { tour: { cue: elapsed < 2.5 ? elapsed : elapsed + cut, elapsed } })
    for (const part of ['depth', 'weight'] as const) {
      const first = at(0)(part)
      assert.ok(first > 0 && first < 0.15 * at(1)(part), 'hard entrance in ' + part)
      assert.ok(at(6)(part) > at(1)(part) * 1.11, 'the first swell is too short')
    }
  }
})

test('speed pressure stays in tune with the current bass outside the approach', () => {
  const frame = { ...still, throttle: 0.8, boost: 0.63, surf: 1 }
  let pitch = 0
  const players = { set() {}, weight(value: number) { pitch = value } } as Ensemble
  for (const { time, span, chord } of orbit.changes) {
    flightMix(players, frame, time + span / 2, 0)
    const root = hz(chord[0] - 12)
    assert.ok(Math.abs(pitch - root) < 0.2, 'untuned pressure at ' + time)
  }
})

test('Tour pressure moves with the chromatic bass throughout the opening', () => {
  let actual = 0
  const players = { set() {}, weight(value: number) { actual = value } } as Ensemble
  for (const change of journey.exterior.filter(cue => cue.beat <= 80)) {
    const at = change.beat * journey.beat + 1
    passageMix(players, { ...still, tour: { cue: at, elapsed: at } }, at, at)
    const written = hz(change.chord[0] - 12)
    assert.ok(Math.abs(actual - written) < 0.2, 'wrong bass for ' + change.name)
  }
})
