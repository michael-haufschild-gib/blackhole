import { HORIZON } from '../flight/tour.ts'
import { clamp } from '../flight/geometry.ts'
import { gain } from './acoustics.ts'
import { fade, hz, turn, type Note, type Voice, type Tone } from './notation.ts'
import { sustain, type Sustain } from './sustain.ts'
import { singer } from './singer.ts'
import { phrase } from './phrasing.ts'
import { strokes } from './strokes.ts'

// Shape the pressure of the low pulse separately from the soft
// reply. Keep each pitch centred, including the upper answer.
const spectra = {
  sub:   [1, 0.28, 0.054, 0.012],
  // The low instruments carry the octave. Above them, keep most
  // of the colour in the body of the note and let the top disperse.
  bass:  [1, 0.35, 0.116, 0.041, 0.023, 0.011, 0.009, 0.004],
  cloud: [1, 0.162, 0.067, 0.033, 0.022, 0.015, 0.013, 0.019, 0.019, 0.017, 0.014, 0.011, 0.008, 0.005],
  water: [0.95, 0.153, 0.098, 0.052, 0.039, 0.026, 0.032, 0.038, 0.033, 0.024, 0.019, 0.016, 0.012, 0.007],
  shade: [1, 0.208, 0.102, 0.066, 0.052, 0.037, 0.036, 0.042, 0.041, 0.035, 0.031, 0.025, 0.019],
  clear: [1, 0.092, 0.028, 0.016, 0.019, 0.017, 0.012, 0.01, 0.008, 0.006],
  swell: [1, 0.26, 0.083, 0.052, 0.031, 0.021, 0.014, 0.011, 0.009, 0.007, 0.006, 0.004],
  pad:   [1, 0.125, 0.072, 0.041, 0.029, 0.026, 0.019, 0.014, 0.011, 0.008, 0.005],
  halo:  [0.97, 0.175, 0.077, 0.056, 0.036, 0.03, 0.028, 0.033, 0.035, 0.032, 0.02, 0.012],
  glass: [0.65, 0.138, 0.081, 0.061, 0.038, 0.045, 0.031, 0.044, 0.032, 0.028, 0.021, 0.017, 0.013],
  tide:  [1, 0.56, 0.28, 0.078, 0.038, 0.026, 0.021, 0.027, 0.019, 0.012],
  bloom: [1, 0.166, 0.081, 0.062, 0.046, 0.034, 0.028, 0.019, 0.01],
  veil:  [0.95, 0.076, 0.035, 0.015, 0.011, 0.009],
  pulse: [1, 0.083, 0.048, 0.033, 0.025, 0.017, 0.012, 0.007],
  aura:  [0.86, 0.193, 0.109, 0.068, 0.05, 0.039, 0.032, 0.026, 0.022, 0.019, 0.015, 0.009, 0.004],
  choir: [0.45, 0.12, 0.08, 0.068, 0.047, 0.045, 0.031, 0.023, 0.017, 0.013, 0.009],
}

type Colour = keyof typeof spectra
// Number of periods in a wavetable, width of its upper partials,
// focus of the first and second, and overall gain. Distribute
// energy around the harmonic and keep the pitch centre fixed.
// Separate the high partials into a wide, almost unvoiced breath.
const air: Partial<Record<Colour, [number, number, number, number, number]>> = {
  cloud: [131, 0.091, 0.9996, 0.21, 0.65],
  water: [137, 0.119, 0.98, 0.22, 0.68],
  shade: [149, 0.131, 0.93, 0.12, 0.69],
  halo: [151, 0.087, 0.95, 0.22, 0.59],
  glass: [139, 0.151, 0.84, 0.09, 0.63],
  aura: [113, 0.068, 0.93, 0.23, 0.59],
  choir: [149, 0.17, 0.25, 0.11, 0.34],
  bloom: [197, 0.12, 0.72, 0.11, 0.7],
  veil: [211, 0.105, 0.94, 0.48, 0.66],
}

function diffuse(ctx: BaseAudioContext, name: Colour) {
  const [cycles, width, centre, focus, gain] = air[name]!
  const real = new Float32Array(cycles * (spectra[name].length + 1))
  const imag = new Float32Array(real.length)
  let seed = cycles
  for (const [i, strength] of spectra[name].entries()) {
    const middle = cycles * (i + 1)
    const half = i ? Math.ceil(cycles * width * Math.sqrt(i / 2)) : 3
    const dry = i ? focus / Math.sqrt(i) : centre
    // Sum of the squared Hann weights, excluding the centre bin.
    const wet = Math.sqrt((1 - dry * dry) / (0.75 * half - 1))
    for (let j = -half; j <= half; j++) {
      seed = (Math.imul(1664525, seed) + 1013904223) >>> 0
      const phase = seed * (turn / 4294967296)
      const window = Math.cos(j * Math.PI / (2 * half))
      const power = strength * gain * (j === 0 ? dry : wet * window * window)
      real[middle + j] = Math.sin(phase) * power
      imag[middle + j] = Math.cos(phase) * power
    }
  }
  return ctx.createPeriodicWave(real, imag, { disableNormalization: true })
}

// Rise, release and maximum detune. The band keeps its own
// long, overlapping envelopes below the original sung gestures.
const shape: Record<Tone, [number, number, number]> = {
  sub: [0.38, 0.44, 0.28],
  swell: [1.89, 2.35, 1.1],
  pad: [2.16, 2.41, 1.6],
  halo: [0.18, 0.31, 1.03],
  glass: [0.29, 0.33, 0.9],
  tide: [0.17, 0.26, 0.74],
  bloom: [0.44, 0.51, 1.1],
  veil: [0.35, 0.42, 0.8],
  pulse: [1.65, 2.33, 0.95],
  aura: [0.32, 0.44, 1.26],
  choir: [0.37, 0.48, 1.32],
  vocal: [0.008, 0.021, 0],
}

const travelling: Partial<Record<Tone, Colour>> = { swell: 'bass', pad: 'cloud', pulse: 'clear' }

function colour(note: Voice): Colour | undefined {
  if (note.tone === 'vocal') return
  if (note.part === 'band') return note.tone
  if (note.part === 'field') {
    const t = note.at
    if (note.legato && t >= HORIZON && t < HORIZON + 148) return 'water'
    if ((note.legato && t >= HORIZON + 205) || (!note.legato && t >= 480)) return 'shade'
  }
  return travelling[note.tone] ?? note.tone
}

function movement(note: Voice, t: number) {
  if (note.part === 'solo') return 1
  if (note.part === 'band') return 0.86 + 0.14 * Math.cos(turn * 2 * t)
  return phrase(note, t, true)
}

function volume(note: Voice, span: number, skip: number, rate: number) {
  const [rise, tail] = shape[note.tone]
  // Keep the overlap of the two-second sung bars full enough to
  // sustain the harmony through the rests between syllables.
  const edge = (note.part === 'band' ? 0.31 : 0.44) * span
  const band = note.part === 'band'
  const launch = note.at === 0 && note.part === 'depth'
  const attack = Math.min(edge, rise / rate, band || launch ? Infinity : 0.46)
  const release = Math.min(edge, tail / rate, band ? Infinity : 0.31)
  const duration = span - skip
  const size = clamp(Math.ceil(duration * 52), 24, 4096)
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

function drift(note: Voice, span: number, skip: number) {
  const depth = shape[note.tone][2] * (note.part === 'band' ? 1 : 0.62)
  const count = 2 + Math.ceil((span - skip) * 8)
  const values = new Float32Array(count)
  const phase = note.key * 3.87 + 0.93 * note.pan
  const spread = note.part === 'band' ? 2.4 : 0.63
  for (let i = 0; i < count; i++) {
    const t = note.at + skip + (span - skip) * i / (count - 1)
    const wave = Math.sin(1.23 * t + phase + 0.56 * Math.cos(0.77 * t - phase))
    values[i] = depth * wave + spread * note.pan
  }
  return values
}

// A minute of written music can take much longer in slow flight.
// Write a little pitch drift ahead of the gain envelope, keeping
// it in real time even while the chord itself is held.
function tuning(osc: OscillatorNode, note: Voice, at: number, skip: number) {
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
  const motion = strokes(ctx)
  const voices = new Map<keyof typeof spectra, PeriodicWave>()

  function table(name: keyof typeof spectra) {
    let value = voices.get(name)
    if (!value) {
      value = air[name] ? diffuse(ctx, name) : waveform(ctx, spectra[name])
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
    yield* motion.warm()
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
    osc.frequency.value = hz(key) / (air[name]?.[0] ?? 1)
    return osc
  }

  function play(note: Note, target: GainNode, at: number, skip: number, rate: number) {
    const span = note.length / rate
    const length = span - skip
    if (length < 0.024) return
    const played = gain(ctx, 0)
    pan(played, target, note.pan)
    if (note.delay !== undefined) return motion.play(note, played, at, skip, length)
    if (!note.legato) played.gain.setValueCurveAtTime(volume(note, span, skip, rate), at, length)
    const palette = colour(note)
    if (!palette) {
      const source = ctx.createBufferSource()
      source.buffer = sing(note.key, note.word, note.length)
      source.connect(played)
      source.start(at, skip)
      source.stop(at + length)
      return { source }
    }
    const osc = synth(palette, note.key)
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
