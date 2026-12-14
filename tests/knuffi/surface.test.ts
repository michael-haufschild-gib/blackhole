import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildSinger } from '../../src/knuffi/actor.ts'
import { face } from '../../src/knuffi/coat.ts'
import { stride } from '../../src/knuffi/geometry.ts'
import { head, left, mouth, offset, Palette, right, teeth, tongue } from '../../src/knuffi/joints.ts'
import { animate } from '../../src/knuffi/pose.ts'

test('the two eye sockets darken only the face, never the back of the head during the turn', () => {
  function coat(x: number, side: number) {
    const y = 0.191
    return face(x, y, side * Math.sqrt(1 - x * x - y * y))[0]
  }
  for (const sign of [-1, 1]) {
    const eye = 0.495 * sign
    const back = coat(eye, -1)
    const nearby = (coat(eye - 0.19, -1) + coat(eye + 0.19, -1)) / 2
    assert.ok(back > 0.93 * nearby, 'eye patch on the back of the head')
    assert.ok(coat(eye, 1) < 0.75 * back, 'lost the shadow around the eye')
  }
})

// Project every forearm vertex, including the fur tips, into the palm's
// own coordinate system. The joint's normal matrix holds the cofactors.
function reach(vertices: Float32Array, p: Palette, part: typeof left) {
  const m = p.data
  const h = offset(part.hand)
  const det = m[h] * m[h + 12] + m[h + 1] * m[h + 13] + m[h + 2] * m[h + 14]
  let furthest = -Infinity
  for (let i = 0; i < vertices.length; i += stride) {
    if (vertices[i + 3] !== part.lower) continue
    const [x, y, z] = p.point(part.lower, [vertices[i], vertices[i + 1], vertices[i + 2]])
    const a = (x - m[h + 3]) * m[h + 14]
    const b = (y - m[h + 7]) * m[h + 18]
    const c = (z - m[h + 11]) * m[h + 22]
    furthest = Math.max(furthest, (a + b + c) / det)
  }
  return furthest
}

test('the fur of both forearms meets the wrist without growing through the palm or grip', async () => {
  const p = new Palette()
  const frame = new Float32Array(36)
  frame[26] = 0.6
  for (const compact of [false, true]) {
    const { vertices } = await buildSinger(compact)
    for (const t of [-1.35, 0, 1.78, 2.08, 3.3, 4.08, 8.75, 20, 27.5]) {
      frame[18] = t
      animate(p, frame)
      for (const part of [left, right]) {
        const front = reach(vertices, p, part)
        assert.ok(front < 0.08 && front > -0.09, 'forearm reach ' + front + ' at ' + t)
      }
    }
  }
})

test('open singing vowels keep both incisors rooted above the smile and tongue on the lower lip', () => {
  const p = new Palette()
  const frame = new Float32Array(36)
  frame[18] = 2.08
  frame[24] = frame[25] = 1
  const m = animate(p, frame)
  const h = offset(head)
  const det = m[h] * m[h + 12] + m[h + 1] * m[h + 13] + m[h + 2] * m[h + 14]
  function height(joint: number, y: number) {
    const [a, b, c] = p.point(joint, [0, y, 0])
    return (m[h + 13] * a + m[h + 17] * b + m[h + 21] * c) / det
  }
  const root = height(mouth, 0.14) - height(teeth, 0.047)
  const support = height(tongue, -0.055) - height(mouth, -0.14)
  assert.ok(Math.abs(root) < 0.03, 'detached incisors, gap ' + root)
  assert.ok(Math.abs(support) < 0.022, 'detached tongue, gap ' + support)
})
