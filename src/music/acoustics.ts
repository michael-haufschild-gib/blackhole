const returnTime = 2
const returnLevel = 0.05

function normalize(samples: Float32Array, power: number) {
  const scale = 0.67 / Math.sqrt(power)
  for (let i = 0; i < samples.length; i++) samples[i] *= scale
}

// Independent early returns and a darkening tail. Random signs belong
// to the room impulse only. There is no noise generator in the mix.
function* impulse(ctx: BaseAudioContext) {
  const rate = ctx.sampleRate
  const count = Math.ceil(rate * 4.25)
  const buffer = ctx.createBuffer(2, count, rate)
  let seed = 29234
  for (let ear = 0; ear < 2; ear++) {
    const samples = buffer.getChannelData(ear)
    let state = 0, power = 0
    const first = (0.04 + ear * 0.009) * rate
    const decay = Math.exp(-1.44 / rate)
    let weight = 1
    for (let base = Math.round(first); base < count; base += 24576) {
      const end = Math.min(base + 24576, count)
      for (let i = base; i < end; i++) {
        seed = (Math.imul(1664525, seed) + 1013904223) >>> 0
        state += (0.09 + weight * 0.36) * (seed / 2147483648 - 1 - state)
        const sample = state * weight * Math.min(1, (i - first) / (rate * 0.074))
        samples[i] = sample
        power += sample * sample
        weight *= decay
      }
      yield
    }
    normalize(samples, power)
    samples[Math.round(rate * (0.028 + ear * 0.009))] += 0.21
    samples[Math.round(rate * (0.077 - ear * 0.016))] += 0.13
    samples[Math.round(rate * (0.098 + ear * 0.017))] -= 0.083
    yield
  }
  return fold(ctx, buffer)
}

// Keep the first 2.25 seconds exact. A quiet delayed copy supplies the
// last two seconds of diffuse decay. Subtract its overlap here to avoid
// hearing the early reflections again as a distinct echo.
function fold(ctx: BaseAudioContext, buffer: AudioBuffer) {
  const offset = Math.round(returnTime * ctx.sampleRate)
  const length = buffer.length - offset
  const retained = ctx.createBuffer(2, length, ctx.sampleRate)
  for (let ear = 0; ear < 2; ear++) {
    const source = buffer.getChannelData(ear)
    const target = retained.getChannelData(ear)
    target.set(source.subarray(0, length))
    for (let i = offset; i < length; i++) target[i] -= returnLevel * source[i - offset]
  }
  return retained
}

function convolve(ctx: BaseAudioContext, buffer: AudioBuffer) {
  const hall = ctx.createConvolver()
  hall.normalize = false
  hall.buffer = buffer
  return hall
}

export function gain(ctx: BaseAudioContext, value: number) {
  const level = ctx.createGain()
  level.gain.value = value
  return level
}

function filter(ctx: BaseAudioContext, type: BiquadFilterType, cutoff: number) {
  const node = ctx.createBiquadFilter()
  node.type = type
  node.frequency.value = cutoff
  node.Q.value = -3
  return node
}

// Echo the held pair a dotted quarter to the left and a half
// note to the right at 72 bpm. After that, both taps meet in the
// middle and repeat. Each round trip passes two low-pass filters.
function echoes(ctx: BaseAudioContext, dry: GainNode, hall: AudioNode) {
  const send = gain(ctx, 0.18)
  send.channelCount = 1
  send.channelCountMode = 'explicit'
  const left = 1.25
  const right = 5 / 3
  const feedback = 0.39
  const first = send.connect(filter(ctx, 'lowpass', 1380))
  // Feed both sides from a single point on the loop. Even the
  // two matching sends need separate gains. Sharing one lets the
  // browser move a return by a render quantum in either ear.
  const repeat = send.connect(filter(ctx, 'lowpass', 1380))
  const filtered = repeat.connect(filter(ctx, 'lowpass', 1380))
  const loop = ctx.createDelay(3)
  filtered.connect(loop)
  loop.delayTime.value = left + right
  const both = loop.connect(gain(ctx, feedback))
  loop.connect(gain(ctx, feedback * feedback)).connect(first)
  loop.connect(gain(ctx, feedback * feedback)).connect(repeat)

  function tap(seconds: number, position: number) {
    const line = ctx.createDelay(2)
    first.connect(line)
    line.delayTime.value = seconds
    const output = ctx.createStereoPanner()
    output.pan.value = position
    both.connect(output)
    line.connect(output).connect(dry)
    output.connect(gain(ctx, 0.61)).connect(hall)
  }
  tap(left, -0.76)
  tap(right, 0.76)
  return { send, loop }
}

export function stage(ctx: BaseAudioContext, response = convolve(ctx, finish(impulse(ctx)))) {
  // Leave headroom even when closing the old movement during a seek.
  // Reserve 12 dB before the WaveShaper clamps its input at ±1.
  const headroom = 4
  const dry = gain(ctx, 1 / headroom)
  const hall = gain(ctx, 1)
  const late = ctx.createDelay(returnTime)
  late.delayTime.value = returnTime
  hall.connect(late).connect(gain(ctx, returnLevel)).connect(response)
  hall.connect(response).connect(filter(ctx, 'lowpass', 2450)).connect(dry)
  const master = gain(ctx, 0)
  const { send: echo, loop } = echoes(ctx, dry, hall)
  const body = filter(ctx, 'highpass', 24)
  const soft = filter(ctx, 'lowpass', 4110)
  // Restore the input scale in the curve, with a gentle soft
  // knee and 1024 interpolation steps per unit of original signal.
  const ceiling = ctx.createWaveShaper()
  const curve = new Float32Array(2 * headroom * 1024 + 1)
  for (let i = 0; i < curve.length; i++) {
    const sample = i / 1024 - headroom
    curve[i] = 0.52 * Math.tanh(2.64 * sample)
  }
  ceiling.curve = curve
  dry.connect(body).connect(soft).connect(ceiling).connect(master).connect(ctx.destination)
  function close() {
    master.disconnect()
    loop.disconnect()
  }
  return { ctx, dry, hall, master, echo, response, close }
}

export type Stage = ReturnType<typeof stage>

// Reuse the impulse, without carrying the delayed signal into a new scene.
export function freshStage({ ctx, response }: Stage) {
  return stage(ctx, convolve(ctx, response.buffer!))
}

export function seat(stage: Stage, wet: number, cutoff?: number) {
  const { ctx, dry, hall } = stage
  const input = gain(ctx, 0)
  const tone = cutoff ? filter(ctx, 'lowpass', cutoff) : undefined
  const direct = tone ? input.connect(tone) : input
  direct.connect(dry)
  const ambience = gain(ctx, wet)
  direct.connect(ambience).connect(hall)
  return { input, ambience, tone }
}

// The live path yields while building audio buffers. Offline rendering
// can exhaust the identical generator before scheduling the score.
export function finish<T>(work: Generator<void, T>) {
  let step = work.next()
  while (!step.done) step = work.next()
  return step.value
}

// Post the next small batch to ourselves. Nested zero-delay
// timers add several milliseconds of silence at each handoff.
export async function prepare<T>(work: Generator<void, T>) {
  const { port1, port2 } = new MessageChannel()
  function resume() {
    return new Promise<void>(resolve => {
      port1.onmessage = () => resolve()
      port2.postMessage(null)
    })
  }
  try {
    let start = performance.now()
    let step = work.next()
    while (!step.done) {
      if (performance.now() - start >= 1.5) {
        await resume()
        start = performance.now()
      }
      step = work.next()
    }
    return step.value
  } finally {
    port1.close()
    port2.close()
  }
}

export async function warmUp(ctx: BaseAudioContext) {
  const response = await prepare(impulse(ctx))
  // Assigning the native impulse is the longest indivisible operation.
  await new Promise<void>(resolve => window.setTimeout(resolve, 0))
  return convolve(ctx, response)
}
