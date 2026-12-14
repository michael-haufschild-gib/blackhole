import assert from 'node:assert/strict'
import type { Note } from '../../src/music/notation.ts'
import { sustain } from '../../src/music/sustain.ts'

// Seek a quarter second early so the short fade on a late join has
// worn off. Read the envelope sent to the gain of this oscillator.
export function gainAt(note: Note, at: number) {
  const age = at - note.at
  if (age <= 0 || age >= note.length) return 0
  const lead = Math.min(age, 0.25)
  let level = 0
  const volume = {
    context: { currentTime: 0 },
    gain: {
      setValueCurveAtTime(data: Float32Array, _begin: number, span: number) {
        assert.equal(data[0], 0, 'abrupt entrance')
        const index = Math.min(data.length - 1, lead * (data.length - 1) / span)
        const left = Math.floor(index)
        level = data[left] + (index - left) * (data[Math.ceil(index)] - data[left])
      },
    },
  } as GainNode
  sustain(note, volume, 0, age - lead, 1, () => {}).follow(0, at - lead, 1)
  return level
}
