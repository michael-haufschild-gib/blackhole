import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Flight, type Camera, type Controls } from '../src/flight.ts'
import { INNER_RIM, SKIM_END, SKIM_START, TOUR_LEAD_IN } from '../src/flight/tour.ts'
import { buildShip } from '../src/ship.ts'

function fly(f: Flight, seconds: number, keys: Partial<Controls> = {}, hz = 60) {
  const c = { thrust: 0, turn: 0, rise: 0, boost: false, yaw: 0, pitch: 0, ...keys }
  for (let i = 0; i < seconds * hz; i++) f.update(1 / hz, c)
}
const look = [1, 1, 1, 1]

test('circular orbit keeps radius and moves the plasma clock', () => {
  const f = new Flight()
  const r = f.radius
  const p = f.position
  fly(f, 3)
  assert.ok(f.position[0] > p[0])
  assert.ok(Math.abs(Math.hypot(...f.position) - r) < 1e-6)
  assert.equal(f.frame(1.77, 900, look).frame[23], 3)
})

test('the low pass and plasma share a slower orbital clock while steering stays responsive', () => {
  const f = new Flight()
  f.tour()
  fly(f, TOUR_LEAD_IN + SKIM_START + 5)
  const time = f.time
  const azimuth = () => Math.atan2(f.position[0], f.position[2])
  const angle = azimuth()
  let swept = 0
  for (let i = 0; i < 60; i++) {
    fly(f, 1/60)
    swept += 4 * f.speed * Math.sqrt(1 - 1 / f.radius) * 0.24 / (60 * f.radius)
  }
  assert.ok(Math.abs(f.time - time - 0.24) < 1e-5)
  assert.ok(Math.abs(azimuth() - angle - swept) < 1e-5)
  assert.equal(f.frame(1.78, 900, look).frame[23], Math.fround(f.time))
  fly(f, 1.5, { thrust: 1, boost: true })
  assert.equal(f.mode, 'free')
  assert.ok(f.speed > 0.86)
  const transition = f.time
  f.select('start')
  assert.equal(f.time, transition)
  fly(f, 6)
  const settled = f.time
  fly(f, 1)
  assert.ok(Math.abs(f.time - settled - 1) < 1e-5)
})

test('the tour holds altitude over the inner disk while banking', () => {
  const f = new Flight()
  f.select('tour')
  fly(f, TOUR_LEAD_IN + SKIM_START)
  for (let i = 0; i < (SKIM_END - SKIM_START) * 60; i++) {
    fly(f, 1/60)
    assert.ok(f.position[1] > 0.14 && f.position[1] < 0.8)
    assert.ok(f.radius > 4.4 && f.radius < 8.81)
    assert.ok(f.surf > 0.999 && f.speed > 0.34 && f.speed < 0.72)
  }
})

test('free flight approaches, stops inside the modeled range, and can retreat', () => {
  const f = new Flight()
  f.select('free')
  const start = f.radius
  fly(f, 1, { thrust: 1 })
  assert.ok(f.radius < start && f.speed > 0)
  fly(f, 8, { thrust: 1, boost: true })
  assert.ok(f.radius >= 2.08)
  fly(f, 1.5)
  assert.ok(f.speed < 0.03)
  f.reset()
  f.select('free')
  fly(f, 1, { thrust: -1 })
  assert.ok(f.radius > start)
})

function snapshot(f: Flight, aspect: number) {
  const { frame, ship } = f.frame(aspect, 900, look)
  // Flight reuses these uniform buffers on every frame.
  return { frame: frame.slice(), ship: ship?.slice() }
}

function assertSmoothStep(before: ReturnType<typeof snapshot>, next: ReturnType<typeof snapshot>) {
  for (const i of [4, 5, 6, 8, 9, 10, 11, 12, 13, 14]) {
    assert.ok(Math.abs(next.frame[i] - before.frame[i]) < 0.03)
  }
  if (next.ship && before.ship) {
    for (const i of [12, 13]) {
      assert.ok(Math.abs(next.ship[i] / next.ship[15] - before.ship[i] / before.ship[15]) < 0.02)
    }
  }
}

function assertModeTransitions(camera: Camera, aspect: number) {
  const f = new Flight()
  f.camera = camera
  for (const mode of ['free', 'start', 'free', 'start'] as const) {
    const before = snapshot(f, aspect)
    f.select(mode)
    assert.deepEqual(snapshot(f, aspect), before, `${camera} cut when switching to ${mode}`)
    fly(f, 1 / 60)
    assertSmoothStep(before, snapshot(f, aspect))
    // Reverse one transition before it settles.
    fly(f, mode === 'start' ? 0.35 : 3)
    if (mode === 'free') assert.equal(snapshot(f, aspect).frame[11], before.frame[11])
  }
}

test('mode changes preserve the shot and ease camera and ship offsets together', () => {
  for (const aspect of [1.77, 0.46]) {
    for (const camera of ['Chase', 'Pilot', 'Wide'] as const) {
      assertModeTransitions(camera, aspect)
    }
  }
})

function closeOrbit(camera: Camera) {
  const f = new Flight()
  f.camera = camera
  for (let i = 0; i < 6; i++) f.zoom(-0.6)
  fly(f, 4)
  return f
}

test('entering free flight takes over the actual sightline even at minimum orbit', () => {
  for (const aspect of [0.46, 0.92, 1.78, 2.17]) {
    for (const camera of ['Chase', 'Pilot', 'Wide'] as const) {
      const f = closeOrbit(camera)
      const { frame: entry } = snapshot(f, aspect)
      f.select('free')
      for (let i = 0; i < 90; i++) {
        fly(f, 1 / 60)
        const { frame } = snapshot(f, aspect)
        for (const j of [0, 1, 2, 12, 13, 14]) {
          assert.ok(
            Math.abs(entry[j] - frame[j]) < 1e-5,
            `${camera} at aspect ${aspect} dropped the limb at frame ${i}, axis ${j}`,
          )
        }
      }
      fly(f, 0.5, { yaw: 1 })
      assert.ok(Math.abs(snapshot(f, aspect).frame[12] - entry[12]) > 0.01)
    }
  }
})

test('resolution rounding cannot flip the horizon or displace the chase ship', () => {
  const f = closeOrbit('Chase')
  for (const aspect of [0.85, 0.92]) {
    assertSmoothStep(snapshot(f, aspect - 0.0001), snapshot(f, aspect + 0.0001))
  }
})

function assertOrthonormal(frame: Float32Array) {
  assert.ok(frame.every(Number.isFinite))
  for (const i of [4, 8, 12]) {
    assert.ok(Math.abs(Math.hypot(...frame.slice(i, i + 3)) - 1) < 1e-5)
    const j = i === 12 ? 4 : i + 4
    assert.ok(
      Math.abs(frame[i] * frame[j] + frame[i + 1] * frame[j + 1] + frame[i + 2] * frame[j + 2]) < 1e-5,
    )
  }
}

test('cameras stay orthonormal after long flights and steep changes', () => {
  const f = new Flight()
  for (const mode of ['free', 'start', 'tour'] as const) {
    f.select(mode)
    fly(f, 20, { pitch: 1, yaw: -1, turn: 0.6, thrust: 1, boost: true }, 24)
    for (const camera of ['Chase', 'Pilot', 'Wide'] as const) {
      f.camera = camera
      const { frame, ship } = f.frame(0.46, 844, look)
      assertOrthonormal(frame)
      if (camera === 'Pilot') assert.equal(ship, null)
      else assert.ok(ship?.every(Number.isFinite))
    }
  }
})

test('mouse orbit keeps the shadow fixed without roll, lens drift or catch-up', () => {
  for (const aspect of [2.3, 1.6, 0.46]) {
    for (const camera of ['Chase', 'Pilot', 'Wide'] as const) {
      const f = new Flight()
      f.camera = camera
      // Project the direction to the origin into the camera. These three
      // components and focal length completely determine the shadow conic.
      function projection() {
        const { frame } = f.frame(aspect, 900, look)
        const toward = (i: number) =>
          -(frame[i] * frame[0] + frame[i + 1] * frame[1] + frame[i + 2] * frame[2]) / f.radius
        return [toward(4), toward(8), toward(12), frame[11], f.roll]
      }
      const before = projection()
      for (const [dx, dy] of [
        [0.77, 0.7],
        [-1.8, -1.95],
        [1.22, 2.5],
        [0.36, 0],
        [0, 0],
      ]) {
        f.drag(dx, dy)
        for (let i = 0; i < 60; i++) {
          fly(f, 1 / 60)
          const values = projection()
          values.forEach((v, j) => assert.ok(Math.abs(v - before[j]) < 2e-6, `${camera}, axis ${j} drifted`))
        }
      }
    }
  }
})

test('maximum zoom keeps the shadow centered through angle changes on either disk face', () => {
  const f = new Flight()
  for (let i = 0; i < 3; i++) f.zoom(0.6)
  fly(f, 5)
  assert.ok(Math.abs(f.radius - 72) < 1e-6)
  for (const angle of [0.463, -0.463, 0]) {
    f.drag(0.23, angle - Math.asin(f.position[1] / f.radius))
    fly(f, 2)
    for (const aspect of [1.78, 0.46]) {
      const { frame } = f.frame(aspect, 900, look)
      const toward = (i: number) =>
        -(frame[i] * frame[0] + frame[i + 1] * frame[1] + frame[i + 2] * frame[2]) / f.radius
      const x = toward(4) / (2 * toward(12) * frame[11] * aspect)
      const y = toward(8) / (2 * toward(12) * frame[11])
      assert.ok(Math.abs(x) < 0.025 && Math.abs(y) < 0.05, `offset at ${angle} rad was ${x}, ${y}`)
    }
  }
  f.drag(0, 0.463)
  fly(f, 3)
  assert.ok(Math.abs(f.radius - 72) < 1e-6)
  assert.ok(Math.abs(f.position[1] / f.radius - Math.sin(0.463)) < 1e-6)
})

test('the tour enlarges the critical curve throughout the first disk approach', () => {
  for (const aspect of [1.78, 0.46]) {
    const f = new Flight()
    const relativeSize = () => {
      const b = (1.5 * Math.sqrt(3) * Math.sqrt(1 - 1 / f.radius)) / f.radius
      return Math.tan(Math.asin(b)) / f.frame(aspect, 900, look).frame[11]
    }
    f.tour()
    fly(f, TOUR_LEAD_IN)
    const orbit = relativeSize()
    let last = orbit
    for (let i = 0; i < 10 * SKIM_START; i++) {
      fly(f, 0.1)
      const current = relativeSize()
      assert.ok(current > last - 0.01, 'shadow shrank during approach')
      last = current
    }
    assert.ok(last > 1.2 * orbit, 'near shadow should be appreciably larger')
    assert.ok(last > Math.min(1.08, aspect), 'critical curve should fill the view')
  }
})

// At the ship's screen row y, the ray in camera space is normalize([x,y,1]).
// The ray on the limb makes the critical angle with the direction to the hole.
// Solve for the right-hand intersection, including camera bank and pitch.
function limbAtShip(frame: Float32Array, ship: Float32Array) {
  const radius = Math.hypot(frame[0], frame[1], frame[2])
  const toward = (i: number) =>
    -(frame[i] * frame[0] + frame[i + 1] * frame[1] + frame[i + 2] * frame[2]) / radius
  const y = (frame[11] * ship[13]) / ship[15]
  const criticalImpactSquared = (1.5 * Math.sqrt(3)) ** 2
  const cosSquared = 1 - (criticalImpactSquared * (1 - 1 / radius)) / (radius * radius)
  const horizontal = toward(4)
  const base = toward(12) + y * toward(8)
  const a = cosSquared - horizontal * horizontal
  const b = horizontal * base
  const c = cosSquared * (1 + y * y) - base * base
  const x = (b + Math.sqrt(b * b - a * c)) / a
  return 0.5 + x / (2 * frame[11] * frame[7])
}

test('the tour holds the projected limb just to the right of the ship on both screens', (t) => {
  for (const aspect of [1.78, 0.46]) {
    const f = new Flight()
    f.tour()
    fly(f, TOUR_LEAD_IN)
    for (const [radius, seconds] of [[8.8, SKIM_START], [4.85, INNER_RIM - SKIM_START]]) {
      fly(f, seconds)
      assert.ok(Math.abs(f.radius - radius) < 0.05)
      const { frame, ship } = f.frame(aspect, 900, look)
      assert.ok(ship)
      const center = 0.5 + (0.5 * ship[12]) / ship[15]
      const limb = limbAtShip(frame, ship)
      const gap = (limb - center) * aspect
      const shot = `R=${radius}, aspect=${aspect}, ship x=${center.toFixed(3)}, limb x=${limb.toFixed(3)}`
      t.diagnostic(shot)
      assert.ok(limb > 0.5 && limb < 0.9, `limb escaped the composition at ${shot}`)
      assert.ok(gap > 0.04 && gap < 0.22, `limb left the ship's shoulder at ${shot}`)
    }
  }
})

// Project the actual hull, including perspective and ship attitude. Express
// its larger extent in fractions of viewport height for either orientation.
function hullExtent(vertices: Float32Array, ship: Float32Array, aspect: number) {
  let left = Infinity,
    bottom = Infinity,
    right = -Infinity,
    top = -Infinity
  for (let i = 0; i < vertices.length; i += 12) {
    const project = (j: number) =>
      vertices[i] * ship[j] + vertices[i + 1] * ship[j + 4] + vertices[i + 2] * ship[j + 8] + ship[j + 12]
    const w = project(3)
    const x = project(0) / w
    const y = project(1) / w
    left = Math.min(left, x)
    right = Math.max(right, x)
    bottom = Math.min(bottom, y)
    top = Math.max(top, y)
  }
  assert.ok(Math.max(-left, right, -bottom, top) < 1, 'ship clipped by the viewport')
  return 0.5 * Math.max((right - left) * aspect, top - bottom)
}

test('all pods stay in frame from launch through the opening pullback', () => {
  const { vertices } = buildShip()
  for (const aspect of [0.38, 390 / 844, 0.75, 1, 1.6, 2.17]) {
    for (const view of ['tour', 'start']) {
      const f = new Flight()
      f.preset(view, aspect)
      for (let i = 0; i <= 4 * (TOUR_LEAD_IN + 5); i++) {
        const { ship } = f.frame(aspect, 900, look)
        assert.ok(ship)
        hullExtent(vertices, ship, aspect)
        fly(f, 0.25)
      }
    }
  }
})

test('chase ship stays small and readable in orbit and close to the disk', () => {
  const { vertices } = buildShip()
  for (const aspect of [1.78, 0.46]) {
    const f = new Flight()
    const projected = () => {
      const { frame, ship } = f.frame(aspect, 900, look)
      assert.ok(ship)
      const size = hullExtent(vertices, ship, aspect)
      assert.ok(Math.abs(size / frame[34] - 1) < 0.12, 'projected hull and drive glare scales disagree')
      return size / Math.min(1, aspect)
    }
    f.tour()
    fly(f, TOUR_LEAD_IN + SKIM_START - 4)
    const orbit = projected()
    fly(f, 5)
    const surf = projected()
    // Bound the real hull as a fraction of the short side. Portrait
    // frames the same sweep more tightly to preserve the arc.
    const [low, high] = aspect < 1 ? [0.1, 0.14] : [0.05, 0.08]
    assert.ok(orbit > low && orbit < high, `orbit hull spans ${orbit}`)
    assert.ok(surf > low && surf < orbit * 0.9, `surf hull spans ${surf}`)
  }
})

function assertDiskLighting(frame: Float32Array, ship: Float32Array) {
  const normal = ship.slice(28, 31)
  assert.ok(Math.abs(Math.hypot(...normal) - 1) < 1e-5, 'disk normal must have unit length')
  const axis = (i: number) => ship[i] * normal[0] + ship[i + 4] * normal[1] + ship[i + 8] * normal[2]
  // Undo the ship's off-center projection. Its local disk normal must map
  // back to world +Y, even as the ship rolls independently of the camera.
  const scale = ship[15] * frame[34]
  const x = ((axis(0) - (ship[12] / ship[15]) * axis(3)) * frame[7]) / scale
  const y = (axis(1) - (ship[13] / ship[15]) * axis(3)) / scale
  const forward = axis(3)
  assert.ok(Math.hypot(x - frame[5], y - frame[9], forward - frame[13]) < 1e-5, 'disk rotated with ship')
}

test('disk lighting follows world up across banks, spins and both sides of the disk', () => {
  for (const camera of ['Chase', 'Wide'] as const) {
    const f = new Flight()
    f.camera = camera
    for (const rise of [1, -1]) {
      fly(f, rise > 0 ? 1 : 2.5, { rise })
      const { frame, ship } = f.frame(1.78, 900, look)
      assert.ok(ship)
      assert.ok(rise * frame[1] > 0)
      assertDiskLighting(frame, ship)
    }
    f.tour()
    fly(f, TOUR_LEAD_IN + INNER_RIM)
    const { frame, ship } = f.frame(0.46, 844, look)
    assert.ok(ship)
    assertDiskLighting(frame, ship)
  }
})

test('only genuine inward travel counts toward the crossing swell', () => {
  const f = new Flight()
  fly(f, 2)
  assert.equal(f.inwardSpeed, 0)
  f.select('free')
  fly(f, 1.7, { thrust: 1, boost: true })
  assert.ok(f.inwardSpeed > 0.9 && f.inwardSpeed <= 1)
  f.drag(Math.PI, 0)
  fly(f, 0.6, { thrust: 1 })
  assert.ok(f.inwardSpeed > 0.5, 'looking away reversed the swell')
  fly(f, 1, { thrust: -1 })
  assert.equal(f.inwardSpeed, 0, 'backing out should release tension')
  fly(f, 0.6, { thrust: 1 })
  assert.ok(f.inwardSpeed > 0)
  f.select('start')
  assert.equal(f.inwardSpeed, 0, 'stale thrust after switching to Start')
})
