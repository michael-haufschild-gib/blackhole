// Five pipe pitches and an answering motif, in MIDI notes.
const score = [
  [
    [38, 45, 53, 57, 64],
    [76, 74],
  ],
  [[36, 43, 53, 57, 62], [69]],
  [
    [34, 41, 50, 57, 60],
    [65, 72],
  ],
  [[31, 38, 53, 58, 62], []],
  [
    [33, 41, 53, 60, 67],
    [72, 69],
  ],
  [[36, 43, 52, 55, 62], [67]],
  [
    [39, 46, 53, 55, 62],
    [65, 67],
  ],
  [[38, 46, 53, 55, 62], [70]],
  [
    [34, 41, 50, 55, 60],
    [74, 72],
  ],
  [[33, 41, 53, 60, 67], []],
  [
    [31, 38, 53, 58, 65],
    [69, 70],
  ],
  [[33, 40, 55, 57, 62], [64]],
] as const

// Impulse response for the score only. No independent background source.
function hallImpulse(ctx: BaseAudioContext, seconds: number) {
  const buffer = ctx.createBuffer(2, Math.ceil(ctx.sampleRate * seconds), ctx.sampleRate)
  for (let i = 0; i < 2; i++) {
    const samples = buffer.getChannelData(i)
    for (let j = 0; j < samples.length; j++) {
      const t = j / ctx.sampleRate
      const decay = Math.min(1, t * 15) * Math.exp(-1.65 * t)
      samples[j] = (Math.random() * 2 - 1) * decay
    }
  }
  return buffer
}

function bassVoice(ctx: AudioContext, master: GainNode) {
  // Upper partials imply the same falling bass note on small speakers.
  const wave = ctx.createPeriodicWave(
    Float32Array.of(0, 0, 0.45, 0, 0, -0.24, 0, 0.12, 0),
    Float32Array.of(0, 1, 0, 0.32, 0.21, 0, -0.18, 0, 0.1),
  )
  const bass = new OscillatorNode(ctx, { periodicWave: wave, frequency: 30 })
  const pressure = new GainNode(ctx, { gain: 0 })
  bass.connect(pressure).connect(master)
  bass.start()

  let tail = 0
  let last = 0
  return (t: number, surge: number, proximity: number, surf: number) => {
    // Let the pitched accent decay on the audio clock.
    tail = Math.max(surge, tail * Math.exp((last - t) * 1.1))
    last = t
    const depth = 0.77 + 0.28 * proximity + 0.15 * surf
    bass.frequency.setTargetAtTime(30 + 19 * surge - 7 * tail, t, 0.15)
    pressure.gain.setTargetAtTime(depth * (0.014 + 0.023 * proximity + 0.14 * tail), t, 0.085)
  }
}

function graph(ctx: AudioContext) {
  const master = new GainNode(ctx, { gain: 0 })
  master.connect(ctx.destination)
  const music = new GainNode(ctx)
  music.connect(master)
  const hall = new ConvolverNode(ctx, { buffer: hallImpulse(ctx, 4) })
  const damping = new BiquadFilterNode(ctx, { frequency: 2300, Q: -3 })
  music.connect(hall).connect(damping).connect(master)

  const pipes = ctx.createPeriodicWave(
    new Float32Array(9),
    Float32Array.of(0, 1, 0.35, 0.16, 0.11, 0.035, 0.022, 0, 0.014),
  )
  const engine = new OscillatorNode(ctx, { periodicWave: pipes, frequency: 34 })
  const thrust = new GainNode(ctx, { gain: 0 })
  engine.connect(thrust).connect(master)
  engine.start()

  const bass = bassVoice(ctx, master)
  return { ctx, master, music, pipes, engine, thrust, bass }
}

type Graph = ReturnType<typeof graph>

function phrase({ ctx, music, pipes }: Graph, bar: number, start: number) {
  const [chord, melody] = score[bar % score.length]
  const length = 9 + 1.5 * Math.sin(bar * 1.48)

  function note(midi: number, time: number, level: number, pan: number, bell = false) {
    const osc = new OscillatorNode(ctx, { frequency: 440 * 2 ** ((midi - 69) / 12) })
    const volume = new GainNode(ctx, { gain: 0 })
    const stereo = new StereoPannerNode(ctx, { pan })
    osc.connect(volume).connect(stereo).connect(music)
    const gain = volume.gain
    if (bell) {
      gain
        .setValueAtTime(0, time)
        .linearRampToValueAtTime(level, time + 0.14)
        .exponentialRampToValueAtTime(0.00001, time + 9)
    } else {
      osc.setPeriodicWave(pipes)
      osc.detune.setValueAtTime(6 * pan, time).linearRampToValueAtTime(2 * pan, time + length)
      gain
        .setValueAtTime(0, time)
        .linearRampToValueAtTime(level, time + 2.8)
        .linearRampToValueAtTime(level * 0.72, time + length * 0.72)
        .linearRampToValueAtTime(level * 0.9, time + length)
        .linearRampToValueAtTime(0, time + length + 3.8)
    }
    osc.start(time)
    osc.stop(time + (bell ? 9 : length + 3.8))
  }

  note(chord[0], start, 0.085, 0)
  for (let i = 1; i < chord.length; i++) {
    const width = 0.26 + 0.11 * i
    const level = 0.051 - i * 0.006
    note(chord[i], start + i * 0.14, level, -width)
    note(chord[i], start + i * 0.21, level, width)
  }
  melody.forEach((pitch, i) => {
    const pan = 0.53 * Math.sin(bar + i + 1)
    const t = start + length * (0.32 + i * 0.38)
    note(pitch, t, 0.039, pan, true)
    note(pitch + 12, t + 0.45, 0.007, -pan, true)
  })
  return start + length
}

export class Soundscape {
  private audio?: Graph
  private enabled = false
  private paused = false
  private bar = 0
  private next = 0
  private last = -1
  private sleep?: number

  async setEnabled(enabled: boolean) {
    if (enabled) this.audio ??= graph(new AudioContext())
    this.enabled = enabled
    await this.sync()
  }

  setPaused(paused: boolean) {
    if (paused === this.paused) return
    this.paused = paused
    void this.sync()
  }

  private async sync() {
    if (!this.audio) return
    const { ctx, master } = this.audio
    window.clearTimeout(this.sleep)
    if (this.enabled && !this.paused) {
      master.gain.setTargetAtTime(0.8, ctx.currentTime, 0.18)
      await ctx.resume()
    } else {
      master.gain.setTargetAtTime(0, ctx.currentTime, 0.045)
      // Suspend after the fade. Context time (and thus the score) freezes.
      this.sleep = window.setTimeout(() => void ctx.suspend(), 360)
    }
  }

  update(throttle: number, boost: number, proximity: number, surf: number, surge = 0) {
    if (!this.audio || !this.enabled || this.paused) return
    const { ctx, music, thrust, engine } = this.audio
    const t = ctx.currentTime
    if (t - this.last < 1 / 30) return
    this.last = t
    // Schedule whole overlapping phrases on the audio clock ahead of the frame loop.
    if (t + 3 > this.next) {
      this.next = phrase(this.audio, this.bar++, Math.max(this.next, t + 0.02))
    }
    this.audio.bass(t, surge, proximity, surf)
    engine.frequency.setTargetAtTime(34 + 10 * throttle + 17 * boost - 5 * proximity, t, 0.35)
    thrust.gain.setTargetAtTime(0.015 + 0.047 * throttle + 0.056 * boost + 0.034 * proximity, t, 0.19)
    music.gain.setTargetAtTime(0.75 + 0.2 * proximity + 0.2 * surf, t, 1.8)
  }
}
