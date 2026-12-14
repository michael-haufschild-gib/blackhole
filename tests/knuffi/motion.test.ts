import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Vec } from '../../src/flight/geometry.ts'
import { head, hips, left, mic, nose, Palette, right } from '../../src/knuffi/joints.ts'
import { animate } from '../../src/knuffi/pose.ts'
import { bars, expression, refrain } from '../../src/music/voice.ts'

function impulse(a: Vec, b: Vec, c: Vec) {
  return Math.hypot(a[0] - 2 * b[0] + c[0], a[1] - 2 * b[1] + c[1], a[2] - 2 * b[2] + c[2])
}

function sample(t: number, p: Palette, frame: Float32Array) {
  const { open, width, emphasis, beat } = expression(t)
  frame[18] = t
  frame.set([open, width, emphasis, beat], 24)
  animate(p, frame)
}

function poseAt(t: number) {
  const p = new Palette()
  sample(t, p, new Float32Array(36))
  const center = p.point(hips, [0, 0, 0])
  const chest = p.point(hips, [-0.24, 0.07, 0.58])
  const palm = p.point(left.hand, [0, 0, 0])
  const face = p.point(head, [0, 0, 0])
  return {
    bib: Math.hypot(palm[0] - chest[0], palm[1] - chest[1], palm[2] - chest[2]),
    span: center[0] - palm[0],
    reach: p.point(left.hand, [0, 0.22, 0.06])[1] - face[1],
    chin: p.point(nose, [0, 0, 0])[1] - face[1],
    eyes: [left.eye, right.eye].map(j => p.point(j, [0, 1, 0])[1] - p.point(j, [0, 0, 0])[1]),
    height: center[1],
    facing: p.point(hips, [0, 0, 1])[0] - center[0],
  }
}

function note(bar: number, index: number, phase = 0.5) {
  const [at, , , length] = bars[bar][index]
  return poseAt(2 * bar + at + phase * length)
}

test('the low answer touches the bib then opens to the audience through the long wa', () => {
  assert.ok(note(4, 0).bib < 0.21)
  assert.ok(note(7, 4).bib < 0.21)
  for (const phase of [0.3, 0.5, 0.7]) {
    const answer = note(4, 2, phase)
    assert.ok(answer.span > 1 && answer.reach < -0.2)
  }
})

test('the spin winds up, tucks in flight and opens on the first sustained note after landing', () => {
  const ready = poseAt(19.4), leap = poseAt(20), land = poseAt(20.58)
  assert.ok(ready.facing < -0.1 && ready.bib < 0.23)
  assert.ok(leap.bib < 0.23 && leap.height > ready.height + 0.2)
  assert.ok(land.height < leap.height - 0.22 && land.span > 1)
  assert.ok(note(10, 3).span > 1)
})

test('the high reaches resolve into a closed-eye bow and rise for the pickup', () => {
  for (const held of [note(8, 2), note(12, 2), note(15, 0)]) {
    assert.ok(held.reach > 0 && held.chin > 0.12)
  }
  const bow = note(15, 2)
  assert.ok(bow.bib < 0.22 && bow.chin < -0.22)
  assert.ok(bow.eyes.every(height => Math.abs(height) < 0.06))
  const pickup = note(15, 3)
  assert.ok(pickup.chin > -0.1 && pickup.eyes.every(height => height > 0.8))
})

// The palm has a radius of 0.14. Check the middle whisker where
// the fingertips passed through it during the opening wave.
test('the free paw clears the whiskers and the raised grille keeps its elbow support', () => {
  const p = new Palette()
  const frame = new Float32Array(36)
  for (let i = -120; i <= refrain * 60; i++) {
    const t = i / 60
    sample(t, p, frame)
    const paw = p.point(left.hand, [0, 0, 0])
    const hair = p.point(left.cheek, [-0.52, 0, 0.3])
    const grip = p.point(right.hand, [0, 0, 0])
    const elbow = p.point(right.lower, [0, -0.5, 0])
    assert.ok(Math.hypot(...paw.map((v, i) => v - hair[i])) > 0.19, 'whisker contact at ' + t)
    assert.ok(Math.hypot(...grip.map((v, i) => v - elbow[i])) < 0.88, 'stretched forearm at ' + t)
  }
})

// Fast consonants can open the jaw in two frames. If a whole head
// follows that envelope, the microphone suddenly moves by nine pixels.
test('the crown, microphone and free paw carry their weight through fast consonants', () => {
  const p = new Palette()
  const frame = new Float32Array(36)
  const grille: Vec[] = [], crown: Vec[] = [], paw: Vec[] = []
  let micKick = 0, headKick = 0, pawKick = 0
  for (let i = 0; i <= refrain * 60 + 2; i++) {
    const t = (i / 60) % refrain
    sample(t, p, frame)
    grille.push(p.point(mic, [0, 0.463, 0]))
    crown.push(p.point(head, [0, 0.79, 0]))
    paw.push(p.point(left.hand, [0, 0.22, 0.06]))
    if (i < 2 || (t > 19 && t < 21)) continue // airborne turn
    micKick = Math.max(micKick, impulse(grille[i], grille[i - 1], grille[i - 2]))
    headKick = Math.max(headKick, impulse(crown[i], crown[i - 1], crown[i - 2]))
    pawKick = Math.max(pawKick, impulse(paw[i], paw[i - 1], paw[i - 2]))
  }
  assert.ok(micKick < 0.022 && headKick < 0.022, 'mic ' + micKick + ', crown ' + headKick)
  assert.ok(pawKick < 0.021, 'paw ' + pawKick)
})
