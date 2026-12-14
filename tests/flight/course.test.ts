import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Flight, type Camera } from '../../src/flight.ts'
import { arc, dot, type Vec } from '../../src/flight/geometry.ts'
import { ENCOUNTER, SKIM_END, SKIM_START, TOUR_DURATION, TOUR_LEAD_IN, tourPath } from '../../src/flight/tour.ts'

const idle = { thrust: 0, turn: 0, rise: 0, yaw: 0, pitch: 0, boost: false }
const look = [0.35, 1.7, 1.3, 1.5, 1]

// Undo the off-center projection of the ship's local -Z axis. Express
// the nose in camera coordinates, with positive depth along the view.
function attitude(f: Flight, aspect: number) {
  const { frame, ship } = f.frame(aspect, 900, look)
  assert.ok(ship)
  const x = ship[12] / ship[15], y = ship[13] / ship[15]
  const w = frame[7] * frame[11], h = frame[11]
  const nose: Vec = [-(ship[8] - x * ship[11]) * w, -(ship[9] - y * ship[11]) * h, -ship[11]]
  const facing = dot(nose, [x*w, y*h, 1]) / Math.hypot(x*w, y*h, 1)
  const roll = Math.atan2(ship[1] - y * ship[3], ship[5] - y * ship[7])
  const world = (i: number) => nose[0] * frame[4+i] + nose[1] * frame[8+i] + nose[2] * frame[12+i]
  const heading: Vec = [world(0), world(1), world(2)]
  return { nose, facing, roll, heading }
}

function difference(a: Vec, b: Vec): Vec {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
}

function checkCourse(star: boolean, camera: Camera, aspect: number, hz: number) {
  const f = new Flight()
  f.camera = camera
  f.tour()
  const lead = TOUR_LEAD_IN + (star ? ENCOUNTER : 0)
  for (let tick = 1; tick <= (lead + TOUR_DURATION) * hz; tick++) {
    const seconds = tick / hz
    const previous = f.position
    const age = star && seconds > 0.5 && seconds < 75 ? seconds - 0.5 : Infinity
    f.update(1 / hz, idle, age)
    if (seconds < lead + SKIM_START || tick % hz) continue
    const motion = difference(f.position, previous)
    const { heading, facing } = attitude(f, aspect)
    const along = dot(motion, heading) / Math.hypot(...motion)
    const at = ` in ${camera} at ${seconds}s`
    assert.ok(along > 0.8, 'ship flying sideways' + at + ', heading cosine ' + along)
    assert.ok(facing > 0.5, 'lost the aft view' + at)
  }
}

test('the Tour points the nose along the orbit while leaving the drives visible', () => {
  checkCourse(false, 'Chase', 1.6, 24)
  checkCourse(true, 'Wide', 0.46, 60)
})

test('skipping draws or changing frame rate keeps the same course', () => {
  function skim(hz: number, draw: boolean) {
    const f = new Flight()
    f.tour()
    for (let i = 0; i < (TOUR_LEAD_IN + SKIM_START + 4) * hz; i++) {
      f.update(1 / hz, idle)
      if (draw) f.frame(1.6, 900, look)
    }
    return attitude(f, 1.6).nose
  }
  const slow = skim(24, true)
  assert.deepEqual(skim(24, false), slow)
  assert.ok(Math.hypot(...difference(skim(60, true), slow)) < 0.01)
})

function follow(f: Flight, seconds: number, aspect: number) {
  const hz = 60
  let previous = attitude(f, aspect)
  for (let tick = 1; tick <= hz * seconds; tick++) {
    f.update(1 / hz, idle)
    const next = attitude(f, aspect)
    const turn = Math.hypot(...difference(next.nose, previous.nose)) * hz
    const spin = arc(next.roll - previous.roll) * hz
    assert.ok(turn < 0.65, 'nose snapped at frame ' + tick + ', rate ' + turn)
    assert.ok(spin > 0.2 && spin < 0.6, 'wheel stalled or jumped at frame ' + tick)
    previous = next
  }
}

test('the last bank carries through the horizon without snapping the hull upright', () => {
  const f = new Flight()
  f.tour()
  for (let i = 0; i < (TOUR_LEAD_IN + TOUR_DURATION - 6) * 60; i++) f.update(1 / 60, idle)
  follow(f, 9, 1.6)
  assert.ok(f.descent)
})

test('takeover holds the hull pose and releases it smoothly, even after flying in Pilot', () => {
  for (const [time, mode] of [[19, 'free'], [42, 'start'], [104, 'free']] as const) {
    const f = new Flight()
    f.camera = 'Pilot'
    f.tour()
    for (let i = 0; i < (TOUR_LEAD_IN + time) * 30; i++) f.update(1 / 30, idle)
    f.camera = 'Chase'
    const last = attitude(f, 0.46)
    f.select(mode)
    assert.deepEqual(attitude(f, 0.46), last)
    follow(f, 5, 0.46)
  }
})

const degree = Math.PI / 180

function at(seconds: number) {
  const f = new Flight()
  f.tour()
  for (let i = 0; i < (TOUR_LEAD_IN + seconds) * 30; i++) f.update(1/30, idle)
  return f
}

function pose(f: Flight) {
  const { frame } = f.frame(1.6, 900, look)
  // Measure the eye above the disk and the projection of world up.
  // Pitching the lens down alone must not count as a climb.
  const elevation = Math.asin(frame[1] / f.radius)
  const roll = Math.atan2(frame[5], frame[9])
  return { elevation, roll }
}

test('the Tour climbs above the skim in one sweeping bank and levels into the plunge', () => {
  const f = at(SKIM_END)
  const first = pose(f)
  let previous = first, peak = first.elevation, deepest = first.roll, travel = 0
  for (let i = 0; i < (TOUR_DURATION - SKIM_END) * 30; i++) {
    f.update(1/30, idle)
    const next = pose(f)
    const turn = Math.abs(arc(next.roll - previous.roll))
    assert.ok(turn * 30 < 10 * degree, 'camera rolled too fast at ' + f.tourPosition)
    travel += turn
    peak = Math.max(peak, next.elevation)
    deepest = Math.min(deepest, next.roll)
    previous = next
  }
  assert.ok(first.elevation < 5 * degree && peak > 20 * degree, 'never climbed off the disk')
  assert.ok(previous.elevation < peak - 5 * degree, 'never descended from the crest')
  assert.ok(deepest < -55 * degree && Math.abs(previous.roll) < 3 * degree, 'lost the bank or its release')
  // A single bank travels from the initial tilt to the deepest tilt
  // and back. Allow a small correction as the low pass ends.
  const sweep = first.roll - deepest + previous.roll - deepest
  assert.ok(travel < sweep + 8 * degree, 'camera rocked back and forth')
})

test('taking over at the steepest bank levels the camera without spinning up the wheel', () => {
  let crest = SKIM_END
  for (let t = SKIM_END; t < TOUR_DURATION; t++) {
    if (tourPath(t).bank < tourPath(crest).bank) crest = t
  }
  for (const mode of ['free', 'start'] as const) {
    const f = at(crest)
    const last = attitude(f, 0.46)
    const before = f.frame(0.46, 900, look).frame.slice()
    f.select(mode)
    assert.deepEqual(f.frame(0.46, 900, look).frame, before)
    assert.deepEqual(attitude(f, 0.46), last)
    follow(f, 8, 0.46)
    assert.ok(Math.abs(pose(f).roll) < 3 * degree, mode + ' kept the bank')
  }
})

test('the stern fills the closing shot without swinging a pod out of the frame', () => {
  const f = at(SKIM_END)
  let peak = 0
  for (let tick = 0; tick < (TOUR_DURATION - SKIM_END) * 30; tick++) {
    f.update(1/30, idle)
    if (tick % 5) continue
    for (const aspect of [0.25, 0.46, 1, 1.6, 2.39, 4.5]) {
      const { ship, frame } = f.frame(aspect, 900, look)
      assert.ok(ship)
      // The wheel and its jets fit inside a unit sphere. Account for
      // the perspective of the near edge on the closest pass.
      const rim = frame[34] / Math.sqrt(1 - 1 / ship[15] ** 2)
      const x = Math.abs(ship[12] / ship[15]) + rim / aspect
      const y = Math.abs(ship[13] / ship[15]) + rim
      assert.ok(Math.max(x, y) < 0.95, 'hull clipped in ' + aspect + ' at ' + f.tourPosition)
      if (aspect === 1.6) peak = Math.max(peak, rim)
    }
  }
  assert.ok(peak > 0.3, 'lost the close pass')
})
