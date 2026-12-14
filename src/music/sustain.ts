import { HORIZON } from '../flight/tour.ts'
import { entrance } from './voice.ts'
import { fade, type Note } from './notation.ts'
import { phrase } from './phrasing.ts'

const curtain = HORIZON + entrance

// At the crystal the old figures stop together. A single low
// breath remains. Leave space for the first syllable, then open
// the major third underneath it before the second syllable.
function breathing(note: Note, t: number) {
  const since = t - curtain
  const current = phrase(note, t)
  if (since < -3.65) return current
  const open = fade(since, -3.65, -3.1)
  const low = 0.96 - 0.45 * fade(since, -2.91, -0.35)
  let answer = 0
  if (note.part === 'depth') answer = low * (1 - fade(since, -0.39, 0.91))
  if (note.part === 'pair') answer = 0.57 * (1 - fade(since, -1.18, 0.37))
  if (note.part === 'field') answer = (0.63 + 0.43 * fade(since, -0.37, 0.26)) * (1 - fade(since, 0.46, 1.48))
  return current + (answer - current) * open
}

// A common tone can outlive dozens of chords. Never commit its
// envelope or stop time minutes in advance. Continue the same
// oscillator in short sections, easing back onto the camera's beat
// after a late frame, a hold for shaders or a change of time scale.
export function sustain(
  note: Note, volume: GainNode, begin: number, skip: number, rate: number, tune: (until: number) => void,
) {
  const { attack } = note.legato!
  let start = note.at
  let through = begin
  let position = skip * rate

  function level(seconds: number, t: number) {
    // Yield the pitch before the next chord. Even a short note in
    // the final two-beat changes falls away on its own side of the bar.
    const tail = note.part === 'depth' && !note.pan ? 0.22 : Math.min(0.26 * note.length, 0.34 + 0.38 * Math.abs(note.pan))
    const edge = fade(t, 0, attack) * fade(note.length - t, 0.035, tail)
    const onset = skip > 0 ? fade(seconds, 0, 0.081) : 1
    const power = Math.sin(0.5 * Math.PI * edge)
    const at = note.at + t
    return note.level * onset * power * breathing(note, at)
  }

  function follow(now: number, time: number, speed: number) {
    if (through > now + 0.235) return Infinity
    const step = 0.5
    const to = Math.max(position, time - start + (through + step - now) * speed)
    const last = to >= note.length
    const end = Math.min(note.length, to)
    const length = last ? step * (end - position) / (to - position) : step
    const size = Math.max(8, Math.ceil((end - position) * 52))
    const data = new Float32Array(size + 1)
    for (let i = 0; i <= size; i++) {
      const x = i / size
      data[i] = level(through - begin + length * x, position + (end - position) * x)
    }
    // A live AudioParam moves a late curve to the current render
    // quantum without shortening it. Read that clock again after
    // committing and leave a sub-sample guard at equal gain.
    const at = Math.max(through, volume.context.currentTime)
    if (length > 0.00001) volume.gain.setValueCurveAtTime(data, at, length - 1e-7)
    through = Math.max(at, volume.context.currentTime) + length
    position = end
    tune(through)
    return last ? through : Infinity
  }

  function shift(seconds: number) {
    // Both edits share the first four bars. Keep the sounding
    // notes and their original envelopes through the cut.
    start += seconds
  }
  return { follow, shift }
}

export type Sustain = ReturnType<typeof sustain>
