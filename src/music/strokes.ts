import { finish } from './acoustics.ts'
import { fade, hz, turn, type Stroke, type Timbre } from './notation.ts'

// A single distance cue, a reverse swell, a pressure wave and
// a much shorter breath for the last approach. All spectra are
// synthetic. Width opens after the attack and closes before the
// pitch disappears. The centre of each note is identical in mono.
type Shape = {
  key: number, span: number, crest: number, width: number,
  body: (phase: number, pressure: number, position: number) => number,
}

const sin = Math.sin
const shapes: Record<Timbre, Shape> = {
  drop: {
    key: 58, span: 1.51, crest: 0.29, width: 0.185,
    // Let the octave recede at the crest. Adding it to a large
    // modulation peak here used to make each answer sound brassy.
    body: (p, a) => 0.58*sin(p + 0.092*a*sin(p + 0.34)) + (0.059 - 0.026*a)*sin(2*p + 0.49) + 0.016*a*sin(3*p + 1.03),
  },
  lift: {
    key: 55, span: 2.36, crest: 0.73, width: 0.41,
    // The octave gathers first. The fundamental comes into focus
    // as the outer partials dissolve into a breath.
    body: (p, a, x) => {
      const focus = fade(x, 0.17, 0.76)
      const edge = 0.135*sin(2*p + 1.4) + 0.037*sin(4*p) + 0.013*sin(6*p + 0.4)
      return (0.231 + 0.121 * focus) * sin(p + 0.066 * a * sin(2 * p)) + (1 - focus) * edge
    },
  },
  tread: {
    key: 36, span: 0.97, crest: 0.39, width: 0,
    body: (p, a) => 0.88*sin(p + 0.54*a*sin(p)) + 0.109*a*sin(3*p + 0.8),
  },
  spark: {
    key: 52, span: 0.51, crest: 0.56, width: 0.23,
    body: (p, a) => 0.67*sin(p + 0.16*a*sin(2*p + 0.71)) + 0.109*a*sin(2*p + 1.78) + 0.055*a*sin(4*p),
  },
}

export function duration(tone: Timbre, key: number) {
  const shape = shapes[tone]
  return shape.span * hz(shape.key) / hz(key)
}

export function contour(tone: Timbre, position: number) {
  const { crest } = shapes[tone]
  return fade(position, 0, crest) * fade(1 - position, 0, 1 - crest)
}

// A window and a partial are both sinusoids. Step them by
// recurrence so only the start of a grain needs trig. Reset at
// each window to bound drift, even at the lowest frequency.
function grain(samples: Float32Array, start: number, length: number, level: number, step: number, phase: number) {
  const first = Math.max(0, start)
  const end = Math.min(samples.length, start + length)
  const speed = turn / length
  const pitch = 2 * Math.cos(step), width = 2 * Math.cos(speed)
  let x = sin(first * step + phase), last = sin((first - 1) * step + phase)
  let w = Math.cos((first - start) * speed), previous = Math.cos((first - start - 1) * speed)
  for (let i = first; i < end; i++) {
    samples[i] += (0.5 - 0.5 * w) * level * x
    const next = pitch * x - last, window = width * w - previous
    last = x
    x = next
    previous = w
    w = window
  }
}

// Each partial has its own raised-cosine windows. Their phases
// are independent in each ear. All windows contain at least
// a dozen complete cycles.
function* air(samples: Float32Array, step: number, seed: number, gather: boolean) {
  for (const [multiple, seconds, level] of [
    [1, 0.33, 0.47], [2, 0.24, 0.36], [3, 0.147, 0.31], [4, 0.15, 0.21],
    [5, 0.104, 0.21], [7, 0.118, 0.14], [8, 0.094, 0.11], [10, 0.081, 0.055],
  ]) {
    const centre = 0.84 - Math.log2(multiple) * 0.137
    const length = Math.round(seconds * rate)
    const hop = Math.round(length * 0.32)
    for (let start = -2 * hop; start < samples.length; start += hop) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      const phase = turn * seed / 4294967296
      // In the rising gesture bring the highest fragments into
      // focus first. Gather through the octaves into one low pitch.
      const x = (start + length / 2) / samples.length
      const focus = gather ? 0.29 + 1.41 * Math.exp(-(((x - centre) / 0.136) ** 2)) : 1
      grain(samples, start, length, level * focus, step * multiple, phase)
      yield
    }
  }
}

// The highest partial here is below 3.2 kHz. A short, reusable
// buffer leaves the audio thread only resampling and panning.
const rate = 16000

function colour(shape: Shape, tone: Timbre, x: number, p: number, air: number) {
  const pressure = fade(x, 0.04, 0.41) * fade(1 - x, 0, 0.4)
  const breath = tone === 'lift' ? 0.91 - 0.55 * pressure : 0.38 + 0.62 * fade(x, 0.07, 0.58)
  const level = shape.body(p, pressure, x) + shape.width * air * breath
  return 0.84 * contour(tone, x) * level
}

function* body(ctx: BaseAudioContext, tone: Timbre) {
  const { span, key, width } = shapes[tone]
  const count = Math.round(span * rate)
  const channels = width ? 2 : 1
  const result = ctx.createBuffer(channels, count, rate)
  const step = turn * hz(key) / rate
  for (let ear = 0; ear < channels; ear++) {
    const samples = result.getChannelData(ear)
    if (width) yield* air(samples, step, key + 33 * ear, tone === 'lift')
    for (let base = 0; base < count; base += 2048) {
      for (let i = base; i < Math.min(count, base + 2048); i++) {
        const x = i / (count - 1)
        samples[i] = colour(shapes[tone], tone, x, i * step, samples[i])
      }
      yield
    }
  }
  return result
}

// Schedule the returns individually. They can cross a bar line
// on a tied pitch, but never survive into an unrelated chord.
export function strokes(ctx: BaseAudioContext) {
  const bodies = new Map<Timbre, AudioBuffer>()
  function* warm() {
    for (const name of Object.keys(shapes) as Timbre[]) bodies.set(name, yield* body(ctx, name))
  }

  function buffer(name: Timbre) {
    if (!bodies.has(name)) bodies.set(name, finish(body(ctx, name)))
    return bodies.get(name)!
  }

  function play(note: Stroke, level: GainNode, at: number, skip: number, length: number) {
    const source = ctx.createBufferSource()
    source.buffer = buffer(note.tone)
    const ratio = hz(note.key) / hz(shapes[note.tone].key)
    source.playbackRate.value = ratio
    if (note.delay) {
      const distance = ctx.createBiquadFilter()
      distance.type = 'lowpass'
      distance.frequency.value = 1130 / (1 + 0.32 * note.delay)
      distance.Q.value = -4
      source.connect(distance).connect(level)
    } else source.connect(level)
    // A seek or fast playback can cut into the natural decay.
    const edge = Math.min(0.12, 0.37 * length)
    level.gain.setValueAtTime(skip ? 0 : note.level, at)
    if (skip) level.gain.linearRampToValueAtTime(note.level, at + edge)
    level.gain.setValueAtTime(note.level, at + length - edge)
    level.gain.linearRampToValueAtTime(0, at + length)
    source.start(at, skip * ratio)
    source.stop(at + length)
    return { source, tie: undefined }
  }
  return { warm, play }
}
