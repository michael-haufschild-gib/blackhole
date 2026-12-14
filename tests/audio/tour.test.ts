import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Flight } from '../../src/flight.ts'
import { ENCOUNTER, HORIZON } from '../../src/flight/tour.ts'
import { flightMix, passageMix } from '../../src/music/dynamics.ts'
import type { Ensemble } from '../../src/music/ensemble.ts'
import type { Part, Scene } from '../../src/music/notation.ts'
import { passage, performanceFor } from '../../src/music/passage.ts'
import { journey } from '../../src/music/journey.ts'
import { phrase } from '../../src/music/phrasing.ts'
import { entrance } from '../../src/music/voice.ts'
import { Tides } from '../../src/render/tides.ts'

const idle = { thrust: 0, turn: 0, rise: 0, yaw: 0, pitch: 0, boost: false }
const look = [0.35, 1.7, 1.3, 1.5, 1]

// Measure score targets before smoothing, pan and room. The browser checks
// cover the rendered signal. Free flight retains its autonomous clock.
function targets(scene: Scene, now: number) {
  const levels = new Map<Part, number>()
  const players = {
    set(part: Part, level: number, _now: number) { levels.set(part, level) },
    weight(_hz: number, level: number, _now: number) { levels.set('weight', level) },
    distance() {},
  } as Ensemble
  const at = scene.descent === undefined ? scene.tour?.cue : HORIZON + scene.descent
  if (at !== undefined) passageMix(players, scene, at, now)
  else flightMix(players, scene, now, now)
  return levels
}

function sample(flight: Flight, tides: Tides, now: number) {
  const tour = flight.tourScore
  const descent = flight.descent?.elapsed
  const at = tour?.cue ?? (HORIZON + descent!)
  const levels = targets({
    tour, descent, throttle: flight.throttle, boost: flight.boost, proximity: Math.min(1, 3 / flight.radius),
    surf: flight.surf, surge: flight.surge, starAge: tides.age, shock: tides.shock, heading: 1, rate: 1,
  }, now)

  // Count once per voice, regardless of the number of ties and releases.
  let sub = (levels.get('weight') ?? 0) ** 2
  let full = sub, upper = 0, pulse = 0
  for (const note of performanceFor(tour).notes) {
    if (note.at > at || note.at + note.length - (note.legato?.release ?? 0) <= at) continue
    const power = (note.level * (levels.get(note.part) ?? 0) * phrase(note, at)) ** 2
    full += power
    if (note.part === 'pedal') sub += power
    if (note.part === 'tide') pulse += power
    if (note.part === 'air' || note.part === 'choir') upper += power
  }
  return { now, at, position: flight.tourPosition, age: tides.age, sub, full, upper, pulse, descent }
}

function updateStar(tides: Tides, flight: Flight, aspect: number, frame: number) {
  if (tides.ready) tides.event(flight.frame(aspect, 900, look).frame, 'Auto', flight)
  if (frame && frame % 30 === 0) tides.observe(60, true, flight.opening)
}

function route(compact: boolean) {
  const flight = new Flight(), tides = new Tides(compact)
  const aspect = compact ? 0.46 : 1.6
  flight.preset('tour', aspect)
  const samples = []
  const duration = HORIZON + entrance - (compact ? ENCOUNTER : 0)
  for (let i = 0; i < duration * 60; i++) {
    if (i) flight.update(1 / 60, idle, tides.age)
    if (!flight.descent) updateStar(tides, flight, aspect, i)
    if (i % 15 === 0) samples.push(sample(flight, tides, i / 60))
  }
  assert.ok(Math.abs(flight.descent!.elapsed - entrance) < 0.02)
  return samples
}

function meanLevels(samples: ReturnType<typeof sample>[]) {
  assert.ok(samples.length, 'Tour missed a cue')
  const db = (key: 'sub' | 'full' | 'upper' | 'pulse') =>
    10 * Math.log10(samples.reduce((sum, s) => sum + s[key], 0) / samples.length)
  return { sub: db('sub'), full: db('full'), upper: db('upper'), pulse: db('pulse') }
}

function rises(change: number, minimum: number, cue: string) {
  assert.ok(change >= minimum, cue + ' changed by ' + change.toFixed(1) + ' dB')
}

for (const compact of [false, true]) {
  test('the Tour builds through the horizon to the first syllable ' + (compact ? 'without' : 'with') + ' the star', () => {
    const samples = route(compact)
    assert.equal(samples.some(s => Number.isFinite(s.age)), !compact)
    const cue = (from: number, to: number) => meanLevels(samples.filter(s => s.now >= from && s.now < to))
    const contact = samples.find(s => s.descent !== undefined)!
    assert.equal(contact.now, compact ? HORIZON - ENCOUNTER : HORIZON)
    assert.equal(contact.at, HORIZON)
    const skim = samples.find(s => s.position !== undefined && s.position >= 0)!
    assert.ok(skim.at >= 82 - 1e-6 && skim.at < 82.26, 'late arrival at the disk')
    const opening = cue(0, 20)
    const entry = cue(contact.now - 10, contact.now + 10)
    const peak = cue(contact.now + entrance - 20, contact.now + entrance)
    const bank = cue(contact.now - 55, contact.now - 27)
    const darkness = cue(contact.now - 5, contact.now + 5)
    const water = cue(contact.now + 80, contact.now + 110)
    const galaxy = cue(contact.now + 155, contact.now + 185)
    // The pulse changes hands. It must actually stop in between
    // sections, even if the short edit has skipped part of the arc.
    assert.ok(Number.isFinite(bank.pulse))
    assert.equal(darkness.pulse, -Infinity)
    assert.equal(water.pulse, -Infinity)
    rises(galaxy.pulse - bank.pulse, 2, 'the galaxy gains momentum')
    rises(peak.pulse - galaxy.pulse, 2, 'the final drive')
    rises(entry.full - opening.full, 6, 'louder at entry')
    rises(entry.sub - opening.sub, 6, 'bass at entry')
    rises(peak.full - opening.full, 12, 'whole journey')
    assert.ok(peak.upper > peak.full - 20 && peak.sub > peak.full - 20)
  })
}

test('the long score withdraws the upper pair before the last climb', () => {
  const still = {
    throttle: 0, boost: 0, proximity: 0, surf: 0, surge: 0, starAge: Infinity, shock: 0, heading: 1, rate: 1,
  }
  const level = (part: Part, at: number) => targets(still, at).get(part)!
  const dark = level('pair', 460)
  assert.ok(dark < 0.2 * level('pair', 480), 'no space before the return')
  assert.ok(level('depth', 460) > dark, 'the low voices should remain after the pair')
  assert.ok(level('air', 626) > level('air', 340), 'last crest needs more light than the first')
  const renewed = targets(still, 720)
  for (const [part, start] of targets(still, 0)) {
    assert.ok(Math.abs(start - renewed.get(part)!) < 1e-6, 'fader jumped at the loop ' + part)
  }
})

// Full scored mix before pan and room. A single rhythmic instrument
// under a thick held chord should fail outside the four-bar ascent.
function weight(t: number) {
  const levels = targets({
    throttle: 0, boost: 0, proximity: 1, surf: 0, surge: 0, starAge: Infinity,
    shock: 0, heading: 1, rate: 1, descent: t - HORIZON,
  }, t)
  let power = 0
  for (const note of passage.notes) {
    if (note.at > t || note.at + note.length <= t || note.part === 'wake') continue
    power += (note.level * (levels.get(note.part) ?? 0) * phrase(note, t)) ** 2
  }
  return power
}

test('the full mix breathes on either side of the four-bar ascent', () => {
  const { beat } = journey
  for (const [from, to] of [[535, 548], [564, 571.5]]) {
    let clear = 0
    const count = 2 * (to - from)
    for (let onset = from; onset < to; onset += 0.5) {
      if (weight((onset + 0.15) * beat) > 5 * weight((onset + 0.44) * beat)) clear++
    }
    assert.ok(clear >= 0.8 * count, 'at beat ' + from + ' only ' + clear + ' of ' + count + ' eighths breathe')
  }
})
