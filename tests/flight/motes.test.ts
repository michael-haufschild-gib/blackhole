import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Descent } from '../../src/flight/descent.ts'
import { basis } from '../../src/flight/geometry.ts'
import { drawMotes } from '../../src/render/motes.ts'

function camera(time: number, width: number, height: number, turn = 0, tilt = 0) {
  const ride = new Descent([0, 0.26, 0.966])
  ride.drag(turn, tilt)
  ride.update(2, { thrust: 0, turn: 0, rise: 0, yaw: 0, pitch: 0, boost: false })
  ride.elapsed = time
  return ride.frame(width / height, height, [0.35, 1.7]).frame
}

// Decode firstVertex exactly as the instanced shader does. Every
// signed plane should own a full square or half of whole hash cells.
function sheets(frame: Float32Array) {
  const radii = new Map<number, number>()
  drawMotes(frame, (first, count) => {
    const side = Math.floor(first / 4096)
    const id = Math.floor(first / 128) % 32
    const radius = (first / 4) % 32
    assert.ok(Number.isInteger(radius) && radius > 0 && radius <= 25)
    assert.ok(id >= 0 && id < 18 && !radii.has(id))
    assert.ok(side >= 0 && side <= 4)
    assert.equal(count, (side ? 2 : 4) * radius * radius)
    radii.set(id, radius)
  })
  return radii
}

test('no mote draws during black, water or the performance', () => {
  for (const time of [4, 8, 120, 145, 278, 285]) {
    assert.equal(sheets(camera(time, 1440, 900)).size, 0)
  }
})

test('front and rear select opposite nine sheets, both visible over the shoulder', () => {
  const forward = sheets(camera(50, 1440, 900))
  const behind = sheets(camera(50, 1440, 900, Math.PI))
  const side = sheets(camera(50, 1440, 900, Math.PI / 2))
  assert.equal(forward.size, 9)
  assert.equal(behind.size, 9)
  assert.equal(side.size, 18)
  assert.ok(forward.get(0)! < 7)
  for (let i = 0; i < 9; i++) assert.equal(forward.get(i), behind.get(i + 9))
})

function cover(frame: Float32Array, radii: Map<number, number>, x: number, y: number) {
  const ray = (i: number) => frame[i+12] + frame[11] * (frame[i+4] * x * frame[7] + frame[i+8] * y)
  const z = -ray(2)
  if (Math.abs(z) < 0.001) return
  // Independent ray-plane construction. Include drift in either direction.
  // A rotation of the cells cannot enlarge the projected radial distance.
  const slope = Math.hypot(ray(0), ray(1)) / Math.abs(z)
  for (const ratio of [Math.abs(slope - 0.079), slope, slope + 0.079]) {
    const exit = 9 / Math.hypot(1, ratio)
    for (let k = 0; k < exit; k++) {
      const extent = 2.7 * ratio * Math.min(k + 1, exit)
      assert.ok((radii.get(z > 0 ? k : k + 9) ?? 0) >= extent, 'mote cell clipped at sheet ' + k)
    }
  }
}

test('swept cell bounds cover every plane crossing at corners and grazing angles', () => {
  for (const [time, width, height, yaw, pitch] of [
    [15, 585, 1266, 0, 0], [50, 1440, 900, 0.16, 0], [90, 900, 900, 0.45, 0.28],
    [170, 2560, 1080, 1.57, 0], [200, 853, 481, -1.41, -0.74], [220, 432, 936, 3.14, 0],
    [240, 1440, 900, 0, 1.48], [270, 1440, 900, Math.PI, -0.07],
  ]) {
    const frame = camera(time, width, height, yaw, pitch)
    const radii = sheets(frame)
    for (let i = -12; i <= 12; i++) {
      for (let j = -8; j <= 8; j++) cover(frame, radii, i / 12, j / 8)
    }
  }
})

function cull(frame: Float32Array) {
  const sides = new Set<number>()
  drawMotes(frame, first => sides.add(Math.floor(first / 4096)))
  assert.equal(sides.size, 1)
  return [...sides][0]
}

// The sign of each coordinate is independent of plane depth.
// Try extreme turns and shear toward either edge at all corners.
function assertSide(frame: Float32Array, x: number, y: number) {
  const side = cull(frame)
  if (!side) return
  const ray = (i: number) => frame[i+12] + frame[11] * (frame[i+4] * x * frame[7] + frame[i+8] * y)
  for (const angle of [-0.054, 0, 0.054]) {
    const a = Math.cos(angle), b = Math.sin(angle)
    const u = side <= 2 ? a*ray(0) - b*ray(1) : b*ray(0) + a*ray(1)
    const bound = 0.079*Math.abs(ray(2))
    assert.ok(side % 2 ? u > bound : u < -bound, 'cut into a visible half sheet')
  }
}

test('half sheets survive rear yaw, pole crossings, arbitrary roll and field of view', () => {
  const f = camera(90, 1440, 900)
  const methods = new Set<number>()
  for (const [yaw, pitch] of [[0,0], [1.57,0], [-1.57,0], [0.7,1.54], [3,-1.56], [-2.35,0.41], [3.14,0]]) {
    for (const roll of [0, 0.85, 1.57, -2.63]) {
      const axes = basis(yaw, pitch, roll)
      f.set(axes.right, 4)
      f.set(axes.up, 8)
      f.set(axes.front, 12)
      for (const [aspect, tan] of [[0.4,1.73], [1,0.29], [1.6,0.87], [3.7,1.21]]) {
        f[7] = aspect
        f[11] = tan
        methods.add(cull(f))
        assertSide(f, -1, -1)
        assertSide(f, -1, 1)
        assertSide(f, 1, -1)
        assertSide(f, 1, 1)
      }
    }
  }
  assert.deepEqual(methods, new Set([0, 1, 2, 3, 4]))
})
