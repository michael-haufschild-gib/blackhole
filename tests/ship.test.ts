import assert from 'node:assert/strict'
import { test } from 'node:test'
import { SKIM_START, TOUR_LEAD_IN } from '../src/flight/tour.ts'
import { Flight } from '../src/flight.ts'

const idle = { thrust: 0, turn: 0, rise: 0, boost: false, yaw: 0, pitch: 0 }

function advance(f: Flight, ticks: number) {
  for (let i = 0; i < ticks; i++) f.update(1 / 60, idle)
}

function podAxis(f: Flight) {
  const { frame } = f.frame(1.6, 900, [1, 1, 1, 1])
  return Math.atan2(frame[29] - frame[25], (frame[24] - frame[28]) * frame[7])
}

// Undo the camera's off-axis projection. A bank during a tour changes
// the apparent pod angle even when the ring completes a full turn.
function phase(f: Flight) {
  const { ship } = f.frame(1.6, 900, [1, 1, 1, 1])
  assert.ok(ship)
  const y = ship[13] / ship[15]
  return Math.atan2(ship[1] - y * ship[3], ship[5] - y * ship[7])
}

test('opposing engine pods turn continuously at the same rate in every flight mode', () => {
  for (const mode of ['start', 'tour', 'free'] as const) {
    for (const camera of ['Chase', 'Wide'] as const) {
      const f = new Flight()
      f.select(mode)
      f.camera = camera
      advance(f, mode === 'tour' ? 0 : 300)
      let previous = podAxis(f)
      let last = phase(f), total = 0
      for (let second = 0; second < 16; second++) {
        advance(f, 60)
        const angle = podAxis(f)
        const turn = Math.atan2(Math.sin(angle - previous), Math.cos(angle - previous))
        assert.ok(
          turn > 0.22 && turn < 0.62,
          mode + ' ' + camera + ' roll stalled or jumped, radians/s=' + turn,
        )
        const next = phase(f)
        total += Math.atan2(Math.sin(next - last), Math.cos(next - last))
        last = next
        previous = angle
      }
      assert.ok(Math.abs(total - 2 * Math.PI) < 0.31, 'wheel failed to complete one turn in ' + mode)
      f.update(0, idle)
      assert.equal(podAxis(f), previous, 'paused wheel still turning')
    }
  }
})

function pose(f: Flight, aspect: number) {
  const { ship, frame } = f.frame(aspect, 960, [1, 1, 1, 1])
  assert.ok(ship)
  const distance = Math.hypot(ship[20], ship[21], ship[22])
  assert.ok(Math.abs(distance / ship[15] - 1) < 1e-5, 'specular eye differs from chase position')
  assert.ok(Math.abs(distance * frame[11] * frame[34] - 1) < 1e-5, 'craft and disk use incompatible lenses')
  return { distance, size: frame[34], x: (aspect * ship[12]) / ship[15], y: ship[13] / ship[15] }
}

test('a nearby craft shrinks against the disk as the chase camera pulls back', () => {
  for (const aspect of [1.78, 1, 0.46]) {
    const f = new Flight()
    f.zoom(-0.6)
    f.zoom(-0.3)
    advance(f, 240)
    const near = pose(f, aspect)
    f.camera = 'Wide'
    assert.ok(pose(f, aspect).size < 0.62 * near.size, 'Wide still reads as a giant ship')
    f.camera = 'Chase'
    for (let i = 0; i < 3; i++) f.zoom(0.6)
    advance(f, 240)
    const far = pose(f, aspect)
    assert.ok(far.distance > 2.5 * near.distance && far.size < 0.42 * near.size, 'lost distance at 72 Rs')
    f.tour()
    advance(f, TOUR_LEAD_IN * 60)
    assert.ok(pose(f, aspect).size > 0.15, 'close pass no longer reveals the crew modules')
    advance(f, (SKIM_START + 1) * 60)
    f.select('free')
    advance(f, 300)
    assert.ok(pose(f, aspect).size < 0.036, 'Free craft too large at grazing altitude')
  }
})

test('near hull has bounded parallax while steering and eases back into formation', () => {
  const f = new Flight()
  const coasting = new Flight()
  for (const flight of [f, coasting]) {
    flight.tour()
    advance(flight, (TOUR_LEAD_IN + SKIM_START + 1) * 60)
    flight.select('free')
    advance(flight, 300)
  }
  function displacement() {
    const a = pose(f, 1.6)
    const b = pose(coasting, 1.6)
    return Math.hypot(a.x - b.x, a.y - b.y)
  }
  f.drag(0.54, 0.31)
  assert.equal(displacement(), 0)
  for (const flight of [f, coasting]) advance(flight, 10)
  assert.ok(displacement() > 0.025 && displacement() < 0.18, 'hull locked to screen or flung out of frame')
  for (const flight of [f, coasting]) advance(flight, 160)
  assert.ok(displacement() < 0.002, 'chase drift persisted after the turn')
})

test('disk illumination follows the source as the hull rolls and the viewer banks', () => {
  for (const camera of ['Chase', 'Wide'] as const) {
    const f = new Flight()
    f.camera = camera
    for (const dy of [0, 0.55, -1.13]) {
      f.drag(0.45, dy)
      advance(f, 120)
      const { frame, ship } = f.frame(1.6, 640, [1, 1, 1, 1])
      assert.ok(ship)
      const component = (i: number) =>
        -(frame[0] * frame[i] + frame[1] * frame[i + 1] + frame[2] * frame[i + 2]) / f.radius
      const z = -(ship[3] * ship[16] + ship[7] * ship[17] + ship[11] * ship[18])
      const xy = (j: number) =>
        (ship[j] * ship[16] +
          ship[j + 4] * ship[17] +
          ship[j + 8] * ship[18] +
          (z * ship[j + 12]) / ship[15]) *
        frame[11]
      const error = Math.hypot(xy(0) * frame[7] - component(4), xy(1) - component(8), z + component(12))
      assert.ok(error < 1e-5, camera + ' uses an unrelated direction for the disk light')
      assert.ok(ship[19] > 0)
      const dark = f.frame(1.6, 640, [1, 1, 0, 1]).ship
      assert.equal(dark?.[19], 0, 'disk lamp stays on with disk light disabled')
    }
  }
})
