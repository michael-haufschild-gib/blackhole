import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Vec } from '../../src/flight/geometry.ts'
import { head, mic, Palette } from '../../src/knuffi/joints.ts'
import { animate } from '../../src/knuffi/pose.ts'
import { expression, refrain } from '../../src/music/voice.ts'

function impulse(a: Vec, b: Vec, c: Vec) {
  return Math.hypot(a[0] - 2 * b[0] + c[0], a[1] - 2 * b[1] + c[1], a[2] - 2 * b[2] + c[2])
}

// Fast consonants can open the jaw in two frames. If a whole head
// follows that envelope, the microphone suddenly moves by nine pixels.
test('the crown and microphone carry their weight through fast consonants', () => {
  const p = new Palette()
  const frame = new Float32Array(36)
  const grille: Vec[] = [], crown: Vec[] = []
  let micKick = 0, headKick = 0
  for (let i = 0; i <= refrain * 60 + 2; i++) {
    const t = (i / 60) % refrain
    const { open, width, emphasis, beat } = expression(t)
    frame[18] = t
    frame.set([open, width, emphasis, beat], 24)
    animate(p, frame)
    grille.push(p.point(mic, [0, 0.463, 0]))
    crown.push(p.point(head, [0, 0.79, 0]))
    if (i < 2 || (t > 19 && t < 21)) continue // airborne turn
    micKick = Math.max(micKick, impulse(grille[i], grille[i - 1], grille[i - 2]))
    headKick = Math.max(headKick, impulse(crown[i], crown[i - 1], crown[i - 2]))
  }
  assert.ok(micKick < 0.022 && headKick < 0.022, 'mic ' + micKick + ', crown ' + headKick)
})
