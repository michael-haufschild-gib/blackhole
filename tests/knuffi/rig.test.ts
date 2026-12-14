import assert from 'node:assert/strict'
import { test } from 'node:test'
import { buildSinger } from '../../src/knuffi/actor.ts'
import { material, stride } from '../../src/knuffi/geometry.ts'
import { count, left, mic, mouth, offset, Palette, right, tongue } from '../../src/knuffi/joints.ts'
import { animate, inView } from '../../src/knuffi/pose.ts'
import { sole, steps } from '../../src/knuffi/steps.ts'
import type { Vec } from '../../src/flight/geometry.ts'
import { expression, refrain } from '../../src/music/voice.ts'

function frame() {
  const f = new Float32Array(36)
  f.set([1, 0, 0, 1.6, 0, 1, 0, 0.35, 0, 0, -1, 900], 4)
  f.set([0, 1, 0, -1.46, -6, 0, 1, 1, 1, 1], 18)
  return f
}

function distance(a: Vec, b: Vec) {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
}

test('the microphone follows the grip without clipping through the widest singing pose', () => {
  const p = new Palette(), f = frame()
  for (let i = 0; i <= refrain * 24; i++) {
    f[18] = i / 24
    animate(p, f)
    const grille = p.point(mic, [0, 0.463, 0])
    const gap = distance(grille, p.point(mouth, [0, 0, 0]))
    assert.ok(gap > 0.354 && gap < 0.67, 'microphone placement at ' + f[18])
    const handle = p.point(mic, [0, 0, 0])
    const grip = p.point(right.hand, [-0.041, 0, 0.031])
    assert.ok(distance(handle, grip) < 1e-6)
  }
})

function scale(p: Palette, joint: number, axis: number) {
  const i = offset(joint) + axis
  return Math.hypot(p.data[i], p.data[i + 4], p.data[i + 8])
}

test('vowel opening moves both tongue and jaw, and width changes independently', () => {
  const p = new Palette()
  const f = frame()
  f[24] = f[25] = 0
  animate(p, f)
  const shut = scale(p, mouth, 1)
  const narrow = scale(p, mouth, 0)
  const resting = p.point(tongue, [0, 0, 0])
  f[24] = 1
  animate(p, f)
  const open = scale(p, mouth, 1)
  assert.ok(open > 6 * shut)
  assert.ok(p.point(tongue, [0, 0, 0])[1] < resting[1] - 0.06)
  f[25] = 1
  animate(p, f)
  assert.equal(scale(p, mouth, 1), open)
  assert.ok(scale(p, mouth, 0) > narrow * 1.5)
})

test('the end of the shutter follows the next pose at a turn and across the refrain', () => {
  const p = new Palette(), f = frame()
  for (const t of [-0.002, 2.433, 10.685, 19.8, 20.2, refrain - 0.006]) {
    f[18] = t
    const start = animate(p, f).slice()
    f[18] = (f[18] + 1 / 120) % refrain
    const { open, width, emphasis } = expression(f[18])
    f.set([open, width, emphasis], 24)
    const close = animate(p, f)
    for (const joint of [mic, mouth, left.eye, right.foot]) {
      const i = offset(joint)
      assert.deepEqual(start.slice(i + 24, i + 36), close.slice(i, i + 12))
    }
  }
})

test('the singer closes both eyes against the face during the airborne turn', () => {
  const p = new Palette(), f = frame()
  for (const t of [19.78, 20, 20.22]) {
    f[18] = t
    animate(p, f)
    for (const eye of [left.eye, right.eye]) {
      assert.ok(scale(p, eye, 1) < 0.06)
      assert.ok(scale(p, eye, 2) < 0.28)
    }
  }
})

function checkLimbs(p: Palette, side: typeof left, center: Vec) {
  assert.ok(distance(center, p.point(side.foot, [0, 0, 0])) < 1e-6)
  const heel = p.point(side.foot, [0, 0.086, -0.09])
  const ankle = p.point(side.ankle, [0, 0.5, 0])
  assert.ok(distance(heel, ankle) < 1e-6)
  const palm = p.point(side.hand, [0, 0, 0])
  const wrist = p.point(side.lower, [0, 0.5, 0])
  assert.ok(distance(palm, wrist) < 1e-6)
}

test('a full performance keeps foot contact in agreement with both stage shadows', () => {
  const p = new Palette()
  const f = frame()
  let kicks = 0
  for (let i = -160; i <= refrain * 30; i++) {
    f[18] = i / 30
    animate(p, f)
    const marks = steps(f[18])
    const low = Math.min(marks.left[1], marks.right[1])
    if (marks.leap === 0) assert.equal(low, sole)
    else assert.ok(low > sole)
    checkLimbs(p, left, marks.left)
    checkLimbs(p, right, marks.right)
    if (Math.max(marks.left[1], marks.right[1]) - sole > 0.27) kicks++
  }
  assert.ok(kicks > 0)
})

test('64 beats loop without a cut, including after a turn, and a still clock freezes every joint', () => {
  const p = new Palette()
  const f = frame()
  f[23] = 0.29
  const first = animate(p, f).slice(36)
  f[18] = 20
  const spin = animate(p, f).slice()
  assert.deepEqual(animate(p, f), spin)
  assert.ok(p.point(mouth, [0, 0, 0])[2] < -0.5)
  f[18] = refrain
  const last = animate(p, f).subarray(36)
  for (let i = 0; i < first.length; i++) assert.ok(Math.abs(first[i] - last[i]) < 1e-5)
})

test('an absent or off-camera singer needs no palette update or depth target', () => {
  const f = frame()
  assert.equal(inView(f), true)
  f[19] = 0
  assert.equal(inView(f), false)
  f[19] = 1
  f[14] = 1
  assert.equal(inView(f), false)
  f[14] = -1
  f[20] = 12
  assert.equal(inView(f), false)
  f[20] = -3.9
  assert.equal(inView(f), true, 'leave room for the outstretched paw')
})

function inspect(v: Float32Array, indices: Uint32Array) {
  const parts = new Set<number>()
  const materials = new Set<number>()
  let normalError = 0
  for (let i = 0; i < v.length; i += stride) {
    parts.add(v[i + 3])
    materials.add(v[i + 7])
    const normal = Math.hypot(v[i + 4], v[i + 5], v[i + 6])
    normalError = Math.max(normalError, Math.abs(normal - 1))
  }
  assert.ok(normalError < 1e-5)
  assert.equal(parts.size, count - 1) // The root carries only its children's poses.
  assert.deepEqual(materials, new Set(Object.values(material)))
  assert.ok(v.every(Number.isFinite))
  assert.ok(indices.every(i => i < v.length / stride))
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i] * stride, b = indices[i + 1] * stride, c = indices[i + 2] * stride
    assert.equal(v[a + 3], v[b + 3], 'mixed joints on the same face')
    assert.equal(v[a + 3], v[c + 3], 'mixed joints on the same face')
    assert.equal(v[a + 7], v[b + 7], 'mixed materials on the same face')
    assert.equal(v[a + 7], v[c + 7], 'mixed materials on the same face')
  }
}

test('compact geometry preserves all the joints and materials with fewer than half the triangles', async () => {
  const high = await buildSinger(false)
  const low = await buildSinger(true)
  for (const mesh of [high, low]) {
    assert.equal(mesh.faces * 3, mesh.indices.length)
    assert.equal(mesh.cursor * stride, mesh.vertices.length)
    inspect(mesh.vertices, mesh.indices)
  }
  assert.ok(low.faces < high.faces * 0.5)
  assert.ok(low.vertices.byteLength < high.vertices.byteLength * 0.5)
})
