import { fade, hz, turn } from './notation.ts'
import { mouthTiming } from './voice.ts'

// Small vocal tract with moving resonances. Each syllable begins at a
// different tongue and lip position before opening up into its vowel.
const vowels: Record<string, number[]> = {
  a: [1090, 1880, 3120],
  e: [674, 2460, 3140],
  i: [475, 2960, 3390],
  o: [721, 1230, 2780],
  u: [505, 1175, 2810],
}
const starts: Record<string, number[]> = {
  b: [315, 910, 2520],
  p: [330, 920, 2580],
  d: [470, 2210, 3020],
  m: [305, 1030, 1550],
  w: vowels.u,
  y: vowels.i,
}

const rate = 24000
const block = 32

// Moving two-pole resonator. Interpolate the angle coefficient between
// control points, keeping both poles strictly inside the unit circle.
class Formant {
  private radius: number
  private decay: number
  private factor = 0
  private scale = 0
  private step = 0
  private gain = 0
  private previous = 0
  private before = 0

  constructor(width: number) {
    this.radius = Math.exp(-0.5 * turn * width / rate)
    this.decay = this.radius ** 2
  }

  aim(f: number) {
    const omega = turn * f / rate
    this.step = (2 * this.radius * Math.cos(omega) - this.factor) / block
    this.gain = ((1 - this.decay) * Math.sin(omega) - this.scale) / block
  }

  voice(excitation: number) {
    this.factor += this.step
    this.scale += this.gain
    const out = this.scale * excitation + this.factor * this.previous - this.decay * this.before
    this.before = this.previous
    this.previous = out
    return out
  }
}

// Glottal flow derivative. A gentle rise, a shorter closure and a
// little air between pulses. The two lobes have equal area.
function larynx(cycle: number) {
  if (cycle < 0.46) return 0.27 * Math.sin(Math.PI * cycle / 0.46)
  if (cycle < 0.5842) return -Math.sin(Math.PI * (cycle - 0.46) / 0.1242)
  return 0
}

function pitch(f: number, t: number, duration: number, lift: number) {
  // Scoop through the consonant, even in the quickest scat. The little
  // falling inflection waits for the tail so the vowel stays in tune.
  const settle = lift * Math.exp(-65 * t)
  const release = (0.012 + 0.013 * Math.cos(f * 0.08) ** 2) * fade(t / duration, 0.83, 1)
  const vibrato = 0.0075 * fade(t, 0.063, 0.202) * Math.sin(turn * (6.15 + 0.5 * Math.cos(f)) * t)
  return f * (1 - settle - release + vibrato)
}

// Air pressure at a consonant release and the amount of closed-mouth
// hum under it. Air only excites the tract. It never reaches the mix raw.
const mouths: Record<string, [number, number]> = {
  b: [0.53, 0.29],
  p: [0.74, 0.12],
  d: [0.46, 0.21],
  m: [0, 0.86],
  w: [0.03, 0.61],
  y: [0.04, 0.58],
}

function syllable(samples: Float32Array, key: number, word: string, duration: number) {
  const f = hz(key - 12), lift = word[0] === 'w' ? 0.05 : 0.032
  const [air, nasal] = mouths[word[0]]
  const { delay, opening } = mouthTiming(word, duration)
  const closed = starts[word[0]], open = vowels[word[1]]
  const throat = [new Formant(235), new Formant(299), new Formant(350)]
  let cycle = 0, power = 0, frequency = pitch(f, 0, duration, lift)
  let seed = key * 11, breath = 0
  for (let start = 0; start < samples.length; start += block) {
    const time = Math.min(duration, (start + block) / rate)
    const next = pitch(f, time, duration, lift)
    const step = (next - frequency) / block
    const vowel = fade(time, delay, delay + opening)
    for (const [j, tube] of throat.entries()) tube.aim(closed[j] + vowel * (open[j] - closed[j]))
    for (let i = start; i < Math.min(samples.length, start + block); i++) {
      const t = i / rate, u = fade(t, delay, delay + 0.014)
      frequency += step
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      breath += 0.67 * (seed / 2147483648 - 1 - breath)
      cycle = (cycle + (frequency + 6.1 * breath) / rate) % 1
      const consonant = air * Math.exp(-(((t - delay) / 0.008) ** 2))
      const source = larynx(cycle) * (0.076 + 0.924 * u) + breath * (0.08 + consonant)
      const first = (1 - 0.25 * fade(t, 0.04, 0.24)) * throat[0].voice(source)
      const body = first + 1.09 * throat[1].voice(source) + 0.49 * throat[2].voice(source)
      const hum = (0.046 + nasal * 0.098 * (1 - u)) * Math.sin(turn * cycle)
      const envelope = fade(t, 0, 0.011) * fade(duration - t, 0, Math.min(0.049, 0.33 * duration))
      samples[i] = envelope * Math.atan(2.91 * (body + hum))
      power += samples[i] ** 2
    }
  }
  const level = 0.33 / Math.sqrt(power / samples.length + 0.003)
  for (let i = 0; i < samples.length; i++) samples[i] *= level
}

// Cache the short opening pickup with the oscillator tables. Generate
// the rest on demand, at most once per written syllable.
export function singer(ctx: BaseAudioContext) {
  const cache = new Map<string, AudioBuffer>()
  return (key: number, word: string, duration: number) => {
    const id = key + word + duration
    let sound = cache.get(id)
    if (!sound) {
      sound = ctx.createBuffer(1, Math.round(duration * rate), rate)
      syllable(sound.getChannelData(0), key, word, duration)
      cache.set(id, sound)
    }
    return sound
  }
}
