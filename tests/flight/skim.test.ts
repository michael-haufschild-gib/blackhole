import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Flight } from '../../src/flight.ts'
import { clamp, ease } from '../../src/flight/geometry.ts'
import { ENCOUNTER, SKIM_END, SKIM_START, TOUR_LEAD_IN } from '../../src/flight/tour.ts'
import { DEFAULT_SPIN, Lens } from '../../src/render/lens.ts'

const idle = { thrust: 0, turn: 0, rise: 0, yaw: 0, pitch: 0, boost: false }
const look = [0.35, 1.7, 1.3, 1.5, 1]

function* views(f: Flight, seconds: number) {
  for (const camera of ['Chase', 'Wide'] as const) {
    f.camera = camera
    for (const aspect of [0.38, 0.46, 0.675, 1, 1.6, 2.39]) {
      const { frame, ship } = f.frame(aspect, 900, look)
      assert.ok(ship)
      const at = `${camera} at ${seconds}s, aspect ${aspect}`
      yield { frame, x: ship[12] / ship[15], y: ship[13] / ship[15], at }
    }
  }
}

function* route(star: boolean) {
  const f = new Flight()
  f.tour()
  const lead = TOUR_LEAD_IN + (star ? ENCOUNTER : 0)
  for (let tick = 1; tick <= (lead + SKIM_END) * 30; tick++) {
    const seconds = tick / 30
    const age = star && seconds > 0.5 && seconds < 75 ? seconds - 0.5 : Infinity
    f.update(1 / 30, idle, age)
    if (tick % 30 === 0 && seconds >= lead + SKIM_START) yield* views(f, seconds)
  }
}

function* skim() {
  yield* route(false)
  yield* route(true)
}

// Normalized device coordinates, with +Y up. Interpolate the Kerr
// contour between adjacent lens samples as in space.wgsl.
function captured(lens: Float32Array, x: number, y: number) {
  const ray = (i: number) => lens[12+i] + lens[11] * (x * lens[7] * lens[4+i] + y * lens[8+i])
  const a = ray(0), b = ray(1), c = ray(2)
  const radius = Math.hypot(lens[0], lens[1], lens[2])
  const along = -(a * lens[0] + b * lens[1] + c * lens[2]) / radius
  const tangent = Math.sqrt(Math.max(1e-10, a*a + b*b + c*c - along*along))
  const east = (a * lens[2] - c * lens[0]) / (radius * tangent)
  const index = clamp(64 + 64 * east * lens[37], 0, 128)
  const i = Math.min(127, Math.floor(index))
  const offset = ease(lens[40+i], lens[41+i], index - i)
  return Math.atan2(tangent, along) < lens[36] - offset
}

test('the skim keeps the rotating rim beside the hull, even in portrait', () => {
  const lens = new Lens()
  for (const { frame, y, at } of skim()) {
    assert.ok(captured(lens.uniforms(frame, 0, 1), 0, y), 'zero-spin rim left center at ' + at)
    const normal = lens.uniforms(frame, DEFAULT_SPIN, 1)
    assert.ok(captured(normal, 0, y) && !captured(normal, 0.84, y), 'lost the rim beside the hull at ' + at)
    // At maximum spin the limb can wrap past the hull. Keep the arc
    // crossing the upper third so the direction of travel stays clear.
    const fast = lens.uniforms(frame, 0.999, 1)
    assert.ok(captured(fast, -0.25, 1/3) && !captured(fast, 0.9, 1/3), 'lost the upper arc at ' + at)
  }
})

test('the skim looks along the disk and keeps the hull below its horizon', () => {
  for (const { frame, x, y, at } of skim()) {
    const horizon = -frame[13] / (frame[11] * frame[9])
    const hull = frame[13] + frame[11] * (x * frame[7] * frame[5] + y * frame[9])
    assert.ok(Math.abs(horizon) < 0.2, 'disk horizon left the middle fifth at ' + at)
    assert.ok(hull < 0, 'hull rose above the disk horizon at ' + at)
  }
})

test('the stern stays legible as a scale reference through both sweeps of the gas', () => {
  // Use the smaller screen dimension, since portrait fits the
  // horizontal span of the scene. Avoid losing the wheel on a phone.
  for (const { frame, at } of skim()) {
    const diameter = frame[34] / Math.min(1, frame[7])
    assert.ok(diameter > 0.031, `unreadable hull ${diameter} at ${at}`)
    assert.ok(diameter < 0.14, `obscured disk with ${diameter} at ${at}`)
  }
})
