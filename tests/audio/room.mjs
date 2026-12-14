// node tests/audio/room.mjs [--webkit | --firefox] [--trials=5] [--rate=48000] [--sustain]
// Native activation uses a trusted click and remains silent. Audio probes
// run offline through the same graph, including the filters and limiter.
import assert from 'node:assert/strict'
import { withBrowser } from './render.mjs'

async function install({ rate, live, impulse, sustain }) {
  const { warmUp, stage } = await import('/src/music/acoustics.ts')

  const { slicesDuring } = await import('/tests/audio/timing.mjs')
  async function assemble(ctx) {
    // Retain the original room for a null test, prior to the finite
    // delay optimization. Keep the shipping generator unmodified.
    if (impulse) {
      const create = ctx.createBuffer.bind(ctx)
      ctx.createBuffer = (...args) => {
        const buffer = create(...args)
        if (buffer.numberOfChannels === 2 && buffer.duration >= 4.25) window.original = buffer
        return buffer
      }
    }
    const start = performance.now()
    const { result, intervals } = await slicesDuring(async () => stage(ctx, await warmUp(ctx)))
    window.room = result
    const work = intervals.reduce((a, b) => a + b, 0)
    const wall = performance.now() - start
    return { work, wall, maxSlice: Math.max(...intervals), tasks: intervals.length }
  }

  async function steady(ctx) {
    const { hall, echo, master } = window.room
    master.gain.value = 1
    for (const f of [98, 149, 369]) {
      const note = ctx.createOscillator()
      note.frequency.value = f
      const bus = note.connect(ctx.createGain())
      bus.gain.value = 0.04
      bus.connect(hall)
      bus.connect(echo)
      note.start()
    }
    const start = performance.now()
    const output = await ctx.startRendering()
    const elapsed = performance.now() - start
    const samples = output.getChannelData(0)
    let rms = 0, crest = 0
    for (let i = 0; i < samples.length; i++) {
      rms += samples[i] ** 2
      crest = Math.max(crest, Math.abs(samples[i]))
    }
    return {
      renderPerSecond: elapsed / output.duration,
      level: 10 * Math.log10(rms / output.length), peak: 20 * Math.log10(crest),
    }
  }

  async function run() {
    const before = performance.now()
    const frames = sustain ? rate * 8 : 128
    const ctx = live
      ? new AudioContext({ sampleRate: rate })
      : new OfflineAudioContext(2, impulse ? rate * 17 : frames, rate)
    const created = performance.now()
    if (live) await ctx.resume()
    const ready = performance.now()
    const cost = await assemble(ctx)
    if (live) await ctx.close()
    else if (sustain) Object.assign(cost, await steady(ctx))
    else if (!impulse) await ctx.startRendering()
    return { rate: ctx.sampleRate, creation: created - before, resume: ready - created, ...cost }
  }

  document.querySelector('button').onclick = () => { window.trial = run() }
}

async function response() {
  const { stage } = await import('/src/music/acoustics.ts')
  const { ctx, master, hall, echo } = window.room
  const original = window.original
  const rate = ctx.sampleRate
  const click = ctx.createBuffer(1, 128, rate)
  click.getChannelData(0)[0] = 0.5
  master.gain.value = 1
  for (const [at, input] of [[0, hall], [5, echo]]) {
    const source = ctx.createBufferSource()
    source.buffer = click
    source.connect(input)
    source.start(at)
  }
  const start = performance.now()
  const audio = await ctx.startRendering()
  const render = Math.round(performance.now() - start)
  const left = audio.getChannelData(0), right = audio.getChannelData(1)
  const db = power => +(10 * Math.log10(Math.max(1e-14, power))).toFixed(2)
  const frame = t => Math.round(t * rate)
  function energy(from, to) {
    let sum = 0
    for (let i = frame(from); i < frame(to); i++) sum += left[i] ** 2 + right[i] ** 2
    return db(0.5 * sum / (frame(to) - frame(from)))
  }
  function peak(samples, target) {
    let index = frame(target - 0.003)
    for (let i = index; i < frame(target + 0.011); i++) {
      if (Math.abs(samples[i]) > Math.abs(samples[index])) index = i
    }
    return { ms: +(1000 * (index / rate - target)).toFixed(3), level: db(samples[index] ** 2) }
  }
  const tap = t => [peak(left, t + 5), peak(right, t + 5)]
  let level = 0
  for (let i = 0; i < left.length; i++) level = Math.max(level, Math.abs(left[i]), Math.abs(right[i]))
  // Compare with the uncompromised stereo impulse on identical output
  // stages. Measure the direct chamber before the first delay enters.
  async function error() {
    const benchmark = new OfflineAudioContext(2, rate * 5, rate)
    const raw = benchmark.createConvolver()
    raw.normalize = false
    raw.buffer = original
    const rig = stage(benchmark, raw)
    rig.master.gain.value = 1
    const note = benchmark.createBufferSource()
    note.buffer = click
    note.connect(raw)
    note.start()
    const expected = await benchmark.startRendering()
    let total = 0, deviation = 0, early = 0
    for (let ear = 0; ear < 2; ear++) {
      const a = audio.getChannelData(ear)
      const b = expected.getChannelData(ear)
      for (let i = 0; i < b.length; i++) {
        const diff = (a[i] - b[i]) ** 2
        total += b[i] ** 2
        deviation += diff
        if (i < 2.2 * rate) early += diff
      }
    }
    return { first2200: db(early / total), residual: db(deviation / total) }
  }
  async function mono() {
    const one = new OfflineAudioContext(1, rate * 5, rate)
    const rig = stage(one)
    rig.master.gain.value = 1
    const note = one.createBufferSource()
    note.buffer = click
    note.connect(rig.hall)
    note.start()
    const actual = (await one.startRendering()).getChannelData(0)
    let diff = 0, sum = 0, stereo = 0
    for (let i = 0; i < actual.length; i++) {
      const combined = 0.5 * (left[i] + right[i])
      diff += (actual[i] - combined) ** 2
      sum += combined ** 2
      stereo += (left[i] ** 2 + right[i] ** 2) * 0.5
    }
    return { mono: db(sum / stereo), mixError: db(diff / sum) }
  }
  const thirdRound = 5 + 3 * (1.25 + 5 / 3)
  return {
    render, ...await error(), ...await mono(), peak: db(level ** 2),
    late: [peak(left, thirdRound + 1.25), peak(right, thirdRound + 5 / 3)],
    quantum: 128000 / rate,
    returns: [peak(left, 0.028), peak(right, 0.037)],
    taps: [tap(1.25), tap(5 / 3), tap(1.25 + 5 / 3), tap(2.5 + 5 / 3), tap(1.25 + 10 / 3)],
    tail: [energy(0.2, 0.7), energy(1.2, 1.7), energy(3.2, 3.7)],
    quiet: [energy(0, 0.026), energy(4.44, 6.24)],
    feedback: [energy(6.25, 8.25), energy(14.25, 16.25)],
  }
}

function validate(signal) {
  const { peak, returns, taps, tail, quiet } = signal
  assert.ok(signal.first2200 < -75 && signal.residual < -23, 'room differs from reference impulse')
  assert.ok(signal.mono > -6 && signal.mixError < -70, 'collapsed or incorrect mono downmix')
  assert.ok(peak > -58 && peak < -8, 'empty room or overloaded return')
  for (const point of [...returns, ...taps[0], ...taps[1]]) {
    assert.ok(point.level > -70 && Math.abs(point.ms) < 1.8, 'lost or late reflection')
  }
  // The two return paths cover the same total distance. Their first
  // shared echo should reach both ears together on every run.
  assert.ok(Math.abs(taps[2][0].ms - taps[2][1].ms) < 0.12, 'split stereo feedback')
  // A single input sample contains less energy per Hz at 96 kHz.
  // Check each repeated tap against its own channel's first return.
  for (const ear of [0, 1]) {
    checkTap(taps[ear][ear], taps[2][ear], 9)
    checkTap(taps[ear][ear], taps[3 + ear][ear], 20)
  }
  assert.ok(taps[0][0].level - taps[0][1].level > 6, 'first echo must lead left')
  assert.ok(taps[1][1].level - taps[1][0].level > 6, 'second echo must lead right')
  assert.ok(quiet.every(level => level < -100), 'energy before the first audible returns')
  assert.ok(tail[0] - tail[1] > 9 && tail[1] - tail[2] > 18, 'tail lacks decay')
  assert.ok(tail[0] - tail[2] < 51, 'long room tail disappeared')
  decayOf(signal)
}

function checkTap(first, echo, loss) {
  const decay = first.level - echo.level
  assert.ok(Math.abs(decay - loss) < 3 && Math.abs(echo.ms) < 1, 'lost feedback return')
}

function decayOf(signal) {
  const { feedback, taps } = signal
  // Three complete round trips at 0.39 per side give about 49 dB
  // attenuation. Compare the return to its own first two seconds,
  // independent of the send gain and energy per impulse sample.
  const decay = feedback[0] - feedback[1]
  assert.ok(decay > 38 && decay < 60, 'unstable or missing delay feedback')
  // Native feedback can cost one render quantum per cycle after
  // the first pass. Both sides must still agree within 0.12 ms.
  assert.ok(Math.abs(signal.late[0].ms - signal.late[1].ms) < 0.12, 'split late stereo feedback')
  for (const [i, echo] of signal.late.entries()) {
    const loss = taps[i][i].level - echo.level
    const timely = echo.ms >= 0 && echo.ms < 2 + 2 * signal.quantum
    assert.ok(loss > 46 && loss < 63 && timely, 'missing or late third trip')
  }
}

const option = name => Number(process.argv.find(arg => arg.startsWith('--' + name + '='))?.split('=')[1])
const rates = option('rate') ? [option('rate')] : [44100, 48000, 96000]
const trials = option('trials') || 3

function summarize(rows) {
  const medians = {}
  for (const key of Object.keys(rows[0])) {
    const sorted = rows.map(row => row[key]).sort((a, b) => a - b)
    medians[key] = +sorted[Math.floor(sorted.length / 2)].toFixed(2)
  }
  const peaks = rows.map(row => +row.maxSlice.toFixed(2))
  return { ...medians, peaks }
}

async function profile(page, rate, live) {
  const rows = []
  const sustain = process.argv.includes('--sustain')
  let audio
  for (let i = 0; i < trials; i++) {
    await page.reload()
    const impulse = !live && !sustain && i === 0
    await page.evaluate(install, { live, rate, impulse, sustain })
    await page.locator('button').click()
    rows.push(await page.evaluate(() => window.trial))
    if (impulse) audio = await page.evaluate(response)
  }
  console.log(JSON.stringify({ live, requested: rate, ...summarize(rows), audio }))
  if (audio) validate(audio)
  if (sustain) {
    assert.ok(rows.every(row => row.level > -40 && row.peak < -1), 'missing or clipped sustained return')
  }
}

await withBrowser(async page => {
  for (const rate of rates) {
    if (!process.argv.includes('--sustain')) await profile(page, rate, true)
    await profile(page, rate, false)
  }
})
