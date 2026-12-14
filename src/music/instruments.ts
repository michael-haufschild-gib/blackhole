import { clamp } from '../flight/geometry.ts'
import { gain } from './acoustics.ts'
import { fade, hz, turn, type Note, type Tone } from './notation.ts'
import { sustain, type Sustain } from './sustain.ts'
import { singer } from './singer.ts'

// Band-limited additive synths. Keep the fundamental, then open the
// upper partials as a separate layer when the scene grows brighter.
const spectra = {
  sub:   [1, 0.27, 0.098, 0.021],
  swell: [1, 0.43, 0.31, 0.137, 0.062, 0.078, 0.032],
  pad:   [1, 0.33, 0.21, 0.052, 0.076, 0.029, 0.022, 0.017, 0.008],
  halo:  [0.85, 0.64, 0.22, 0.31, 0.097, 0.077, 0.091, 0.048, 0.042, 0.021, 0.036],
  glass: [0.94, 0.52, 0.133, 0.067, 0.04, 0.017],
  // The sixth partial carries the low pulse into the middle register.
  tide:  [0.33, 0.65, 0.61, 0.86, 0.17, 0.52, 0.1, 0.3, 0.07, 0.106, 0.06, 0.09, 0.044],
  veil:  [0.89, 0.6, 0.67, 0.39, 0.37, 0.27, 0.23, 0.16, 0.12, 0.087, 0.068],
  pulse: [1, 0.124, 0.055, 0.027, 0.015],
  aura:  [0.39, 0.67, 0.84, 0.34, 0.12, 0.086, 0.13, 0.083, 0.047],
  choir: [0.49, 0.27, 0.117, 0.33, 0.31, 0.192, 0.082, 0.039, 0.026],
}

// Rise, release and maximum detune. No percussion or transient generators.
const shape: Record<Tone, [number, number, number]> = {
  sub: [1.54, 2.14, 0.4],
  swell: [1.89, 2.35, 1.1],
  pad: [2.16, 2.41, 3.8],
  halo: [2.68, 2.66, 4.9],
  glass: [2.18, 2.52, 3.32],
  tide: [1.57, 1.69, 3.24],
  veil: [2.69, 2.43, 2.53],
  pulse: [1.65, 2.33, 1.6],
  aura: [3.11, 3.21, 4.3],
  choir: [3.61, 2.83, 5.8],
  vocal: [0.008, 0.021, 0],
}

function movement(note: Note, t: number) {
  if (note.part === 'solo') return 1
  if (note.part === 'band') return 0.86 + 0.14 * Math.cos(turn * 2 * t)
  const drift = 0.91 + 0.09 * Math.cos(0.74 * t + note.pan * 2 + note.key)
  // A four-beat breath. Let the second swell recede into the echoes
  // of the first. The octave above it answers on the offbeat. As the
  // brighter registers enter the chord acquires a steady quarter pulse.
  const bar = turn * 0.3 * t
  const half = 0.5 - 0.5 * Math.cos(2 * bar)
  const beat = 0.5 - 0.5 * Math.cos(4 * bar)
  if (note.part === 'pair') return drift * (0.079 + (1.35 + 0.29 * Math.sin(bar)) * half ** 3)
  if (note.part === 'air') return drift * (0.24 + 0.63 * (1 - half) + 0.44 * beat)
  if (note.part === 'choir') return drift * (0.58 - 0.31 * Math.cos(bar + note.pan) + 0.29 * beat)
  if (note.part === 'depth') return drift * (0.74 + 0.38 * beat)
  if (note.part === 'glow') return drift * (0.17 + 1.05 * beat + 0.21 * half)
  return drift
}

function volume(note: Note, span: number, skip: number, rate: number) {
  const [rise, tail] = shape[note.tone]
  const attack = Math.min(0.44 * span, rise / rate)
  const release = Math.min(0.44 * span, tail / rate)
  const duration = span - skip
  const size = clamp(Math.ceil(duration * 52), 24, 960)
  const data = new Float32Array(size + 1)
  for (let i = 1; i < size; i++) {
    const t = duration * i / size
    const envelope = fade(t + skip, 0, attack) * fade(duration - t, 0, release)
    const onset = skip > 0 ? fade(t, 0, 0.081) : 1
    const time = note.at + (t + skip) * rate
    data[i] = note.level * onset * envelope * movement(note, time)
  }
  return data
}

function drift(note: Note, span: number, skip: number) {
  const depth = shape[note.tone][2]
  const count = 2 + Math.ceil((span - skip) * 8)
  const values = new Float32Array(count)
  const phase = note.key * 3.87 + 0.93 * note.pan
  for (let i = 0; i < count; i++) {
    const t = note.at + skip + (span - skip) * i / (count - 1)
    const wave = Math.sin(1.23 * t + phase + 0.56 * Math.cos(0.77 * t - phase))
    values[i] = depth * wave + 6.2 * note.pan
  }
  return values
}

// A minute of written music can take much longer in slow flight.
// Write a little pitch drift ahead of the gain envelope, keeping
// it in real time even while the chord itself is held.
function tuning(osc: OscillatorNode, note: Note, at: number, skip: number) {
  const seconds = 4
  return (until: number) => {
    if (at >= until) return
    const curve = drift(note, skip + seconds, skip)
    at = Math.max(at, osc.context.currentTime)
    osc.detune.setValueCurveAtTime(curve, at, seconds - 1e-7)
    at = Math.max(at, osc.context.currentTime) + seconds
    skip += seconds
  }
}

// A single oscillator can produce a moving cluster around each
// harmonic if the wavetable spans many cycles. Keep the lower
// fundamentals centred. Closer partials in the high octave beat
// slowly enough to hear the chord bloom as the two layers overlap.
const periods = { veil: 83, glass: 251, tide: 139, aura: 223 }
type Cloud = keyof typeof periods
function clustered(name: Tone): name is Cloud {
  return Object.hasOwn(periods, name)
}

function cloud(ctx: BaseAudioContext, name: Cloud) {
  // The highest group has n neighbors to either side of harmonic n.
  const real = new Float32Array((periods[name] + 1) * spectra[name].length + 1)
  const imag = new Float32Array(real.length)
  const wide = name === 'aura' || name === 'glass'
  const offset = name === 'aura' ? 8.32 : 6.92
  const centreGain = name === 'glass' ? 2 : 1
  for (const [i, amplitude] of spectra[name].entries()) {
    const centre = periods[name] * (i + 1)
    const count = wide ? i + 1 : Math.ceil(i / 2)
    const scale = amplitude / Math.sqrt(1 + count * 2)
    for (let j = -count; j <= count; j++) {
      const phase = (i + j * offset) * (0.86 * j + 3.69 * i)
      const k = j === 0 ? centreGain * scale : scale
      real[centre+j] = Math.sin(phase) * k
      imag[centre+j] = Math.cos(phase) * k
    }
  }
  return ctx.createPeriodicWave(real, imag)
}

function pan(input: GainNode, target: AudioNode, position: number) {
  const ctx = input.context
  if (!position || !ctx.createStereoPanner) return input.connect(target)
  const stereo = ctx.createStereoPanner()
  stereo.pan.value = position
  return input.connect(stereo).connect(target)
}

function waveform(ctx: BaseAudioContext, strengths: number[]) {
  const real = new Float32Array(strengths.length + 1)
  const imag = new Float32Array(real.length)
  for (const [i, amplitude] of strengths.entries()) {
    const phase = i * i * 0.36
    real[i + 1] = Math.sin(phase) * amplitude
    imag[i + 1] = Math.cos(phase) * amplitude
  }
  return ctx.createPeriodicWave(real, imag)
}

export function instruments(ctx: BaseAudioContext) {
  const sing = singer(ctx)
  const voices = new Map<keyof typeof spectra, PeriodicWave>()

  function table(name: keyof typeof spectra) {
    let value = voices.get(name)
    if (!value) {
      value = clustered(name) ? cloud(ctx, name) : waveform(ctx, spectra[name])
      voices.set(name, value)
    }
    return value
  }

  // Build each native oscillator table once, between frames of a live
  // launch. Offline rendering can still create only the voices it uses.
  function* warm(entrance: Note[], lead: number) {
    for (const name of Object.keys(spectra) as (keyof typeof spectra)[]) {
      table(name)
      yield
    }
    // A single long display frame can schedule the first few vowels
    // together. Prepare just that pickup on the same cooperative path.
    for (const note of entrance) {
      if (note.at >= lead) break
      if (note.tone !== 'vocal') continue
      sing(note.key, note.word, note.length)
      yield
    }
  }

  function synth(name: keyof typeof spectra, key: number) {
    const osc = ctx.createOscillator()
    osc.setPeriodicWave(table(name))
    osc.frequency.value = hz(key) / (clustered(name) ? periods[name] : 1)
    return osc
  }

  function play(note: Note, target: GainNode, at: number, skip: number, rate: number) {
    const span = note.length / rate
    const length = span - skip
    if (length < 0.024) return
    const played = gain(ctx, 0)
    pan(played, target, note.pan)
    if (!note.legato) played.gain.setValueCurveAtTime(volume(note, span, skip, rate), at, length)
    if (note.tone === 'vocal') {
      const source = ctx.createBufferSource()
      source.buffer = sing(note.key, note.word, note.length)
      source.connect(played)
      source.start(at, skip)
      source.stop(at + length)
      return { source }
    }
    const osc = synth(note.tone, note.key)
    osc.connect(played)
    osc.start(at)
    let tie: Sustain | undefined
    if (note.legato) tie = sustain(note, played, at, skip, rate, tuning(osc, note, at, skip))
    else {
      osc.detune.setValueCurveAtTime(drift(note, span, skip), at, length)
      osc.stop(at + length)
    }
    return { source: osc, tie }
  }
  return { play, synth, warm }
}

export type Instruments = ReturnType<typeof instruments>
