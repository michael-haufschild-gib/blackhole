import { HORIZON } from '../flight/tour.ts'
import { entrance } from './voice.ts'
import { journey } from './journey.ts'
import { fade, turn, type Note } from './notation.ts'

// Two bars of soft answers on two and four. In the lower voices a
// 3 + 3 + 2 accent takes shape, first in quarters, then in eighths.
const answers = [0.187, 1.35, 0.27, 0.78, 0.16, 1.18, 0.32, 0.87]
const accents = [1, 0.32, 0.56, 0.87, 0.47, 0.68, 0.94, 0.41]

function contour(shape: readonly number[], position: number) {
  const i = Math.floor(position)
  const at = (i + shape.length) % shape.length
  const from = shape[at]
  return from + (shape[(at + 1) % shape.length] - from) * fade(position - i, 0, 1)
}

function wave(cycles: number) {
  return 0.5 + 0.5 * Math.cos(turn * cycles)
}

// Lift the upper octave through the first rupture and the
// rising bass, then at the suspension, the F chords and the
// first false cadence. Leave a full breath between these crests.
const peaks = [40, 80, 128, 168, 241, 306, 362, 422, 465, 534]
function lift(beat: number) {
  for (const apex of peaks) {
    if (beat < apex + 12) return fade(beat, apex - 26, apex) * (1 - fade(beat, apex, apex + 12))
  }
  return fade(beat, 552, 572)
}

// Open the quick pulses into one held fifth before the singer
// establishes the new tempo on beat 576.
function hold(beat: number, pulse: number, level: number) {
  return pulse + (level - pulse) * fade(beat, 572, 575)
}

// Bring the eighth notes and upper swells into time with one
// another from the return of the descending bass to the last C#.
function gather(beat: number) {
  return fade(beat, 496, 568)
}

function tide(beat: number, phase: number) {
  const press = fade(beat, 136, 264)
  const hurry = fade(beat, 246, 496)
  const accent = contour(accents, phase)
  const long = 0.29 + 0.82 * accent
  const drive = gather(beat)
  const quarter = (0.51 + 1.38 * accent) * wave(phase) ** 3
  const step = 0.178 + quarter * (1 + 0.56 * drive)
  const at = 2 * (phase + (beat - phase) * drive)
  const eighth = (0.454 + 1.21 * contour(accents, at)) * wave(at - 0.16) ** 2
  const extra = eighth * (1 + 0.52 * drive) - 0.116
  return hold(beat, long + (step - long) * press + extra * hurry, 1.1)
}

// The fifth answers the tonic across a whole bar. The same
// voices draw closer together on approach, then sing as one.
const answer = [0.18, 1.66, 0.46, 0.09, 0.23, 1.32, 0.42, 0.067]
function pair(beat: number, phase: number, top: boolean) {
  const early = contour(answer, 0.74 * (phase - beat) + 0.5 * beat - (top ? 1.62 : 0))
  const pulse = contour(answer, phase - (top ? 1.38 : 0))
  const growing = early + (pulse - early) * fade(beat, 44, 96)
  const steady = contour(answers, phase)
  return growing + (steady - growing) * fade(beat, 152, 242)
}

// Bring out the upper octave as the first bass line descends.
// Let it hang in space across the horizon, then take up the pulse.
function upper(beat: number, phase: number, top: boolean) {
  const detail = fade(beat, 2, 22) * (1 - fade(beat, 184, 252))
  // The octave sits opposite its partner in stereo. Mirror the lean
  // to follow that partner a fraction of a beat later.
  const answer = 0.122 + 1.41 * pair(beat, beat - 0.43 * (phase - beat) - 1.25, top)
  const halo = 0.36 + 0.54 * wave(phase / 2)
  const arc = 0.26 * lift(beat) + 0.11 * fade(beat, 218, 424)
  return arc + halo + (answer - halo) * detail
}

// By the false cadence the whole register moves with the bass.
// The inner voices arrive a little behind the upper pair.
function stride(beat: number, phase: number) {
  const press = fade(beat, 358, 478) * (1 - fade(beat, 562, 575))
  const accent = 0.63 + 0.61 * contour(accents, phase)
  const drive = gather(beat)
  const at = beat + 0.29 * (phase - beat) * (1 - drive)
  const step = accent * wave(at - 0.055) ** 2
  return 1 + (step - 0.43) * press * (1 + 0.9 * drive)
}

function breathing(note: Note, t: number) {
  const beat = t / journey.beat
  // The two sides lean into and out of time with one another over
  // six bars. Keep that shape across ties and the shorter pickup.
  const sway = Math.sin(turn * beat / 24)
  const phase = beat + note.pan * (0.34 + 0.16 * sway) + 0.06 * Math.sin(turn * beat / 12)
  const drift = 0.945 + 0.055 * Math.sin(turn * beat / 9 + note.pan * 2)
  switch (note.part) {
    case 'depth': return drift * (0.91 + 0.13 * wave(beat / 4))
    case 'field': {
      const colour = note.tone === 'veil' ? 0.22 : -0.16
      return drift * (1 + 0.21 * note.pan * sway + colour * (lift(beat) - 0.33))
    }
    case 'pedal': return 0.55 + (1.15 + 0.17 * Math.cos(turn * beat / 8)) * wave(beat / 2) ** 2
    case 'pair': return drift * pair(beat, phase, note.pan > 0) * (1 - 0.23 * note.pan * sway)
    case 'air': return drift * upper(beat, phase, note.pan < 0) * stride(beat, phase)
    case 'glow': {
      const move = fade(beat, 88, 212)
      const long = 0.42 + 0.63 * wave((phase - 0.5) / 2)
      const short = 0.26 + (0.47 + 0.77 * contour(accents, phase)) * wave(0.34 * phase + 0.66 * beat) ** 2
      const echo = 0.42 * fade(beat, 336, 534) * wave(2 * beat + 0.7 * (phase - beat) - 0.32) ** 2
      return drift * hold(beat, long + (short - long) * move + echo, 0.92)
    }
    case 'tide': return drift * tide(beat, (beat + phase) / 2)
    case 'choir': {
      const colour = 0.41 + 0.53 * wave(phase / 4) + 0.28 * wave(phase / 2) + 0.392 * lift(beat)
      return drift * colour * stride(beat, phase - 0.37)
    }
    default: return drift
  }
}

// Release the bright voices first. Leave the bare D and A under
// the first syllable, then let the singer's own bass take over.
// The legato envelope keeps this handoff on the audio clock.
function releaseToSolo(part: Note['part'], t: number) {
  const since = t - (HORIZON + entrance)
  if (since < -1.5) return 1
  if (part === 'depth' || part === 'pedal') return 1 - fade(since, -0.88, 1.17)
  if (part === 'field' || part === 'tide') return 1 - fade(since, -0.88, 0.59)
  return 1 - fade(since, -1.12, 0.19)
}

// A common tone can outlive dozens of chords. Never commit its
// envelope or stop time minutes in advance. Continue the same
// oscillator in short sections, easing back onto the camera's beat
// after a late frame, a hold for shaders or a change of time scale.
export function sustain(
  note: Note, volume: GainNode, begin: number, skip: number, rate: number, tune: (until: number) => void,
) {
  const { attack, release } = note.legato!
  let start = note.at
  let through = begin
  let position = skip * rate

  function level(seconds: number, t: number) {
    const edge = fade(t, 0, attack) * fade(note.length - t, 0, release)
    const onset = skip > 0 ? fade(seconds, 0, 0.081) : 1
    const power = Math.sin(0.5 * Math.PI * edge)
    const at = note.at + t
    return note.level * onset * power * breathing(note, at) * releaseToSolo(note.part, at)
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

  return { follow, shift(seconds: number) { start += seconds } }
}

export type Sustain = ReturnType<typeof sustain>
