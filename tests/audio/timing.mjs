// Inspect the native clock. A frame may schedule 215 ms ahead. The old
// movement must never launch such a note after a seek or cancellation.
function listen(ctx) {
  const notes = []
  for (const factory of ['createOscillator', 'createBufferSource']) {
    const create = ctx[factory].bind(ctx)
    ctx[factory] = () => {
      const node = create()
      const start = node.start.bind(node)
      const stop = node.stop.bind(node)
      const event = { end: Infinity }
      node.start = (time, ...rest) => {
        notes.push(Object.assign(event, { time, pitch: node.frequency?.value }))
        return start(time, ...rest)
      }
      node.stop = end => {
        event.end = end
        return stop(end)
      }
      return node
    }
  }
  return notes
}

// Record the work between yields separately from time spent waiting.
export async function slicesDuring(prepare) {
  const Channel = window.MessageChannel
  const timer = window.setTimeout
  const intervals = []
  let start = performance.now()
  const resume = () => { start = performance.now() }
  const pause = () => intervals.push(performance.now() - start)
  window.MessageChannel = class extends Channel {
    constructor() {
      super()
      const post = this.port2.postMessage.bind(this.port2)
      this.port2.postMessage = (...args) => {
        pause()
        post(...args)
      }
      this.port1.addEventListener('message', resume)
    }
  }
  window.setTimeout = (task, ms, ...args) => {
    pause()
    return timer(() => {
      resume()
      task(...args)
    }, ms)
  }
  try {
    const result = await prepare()
    intervals.push(performance.now() - start)
    return { result, intervals }
  } finally {
    window.MessageChannel = Channel
    window.setTimeout = timer
  }
}

async function stage() {
  const { entrance } = await import('/src/music/voice.ts')
  const [{ Score }, { scene }, { orbit }, { passage }] = await Promise.all([
    import('/src/music/score.ts'), import('/tests/audio/fixtures.mjs'),
    import('/src/music/orbit.ts'), import('/src/music/passage.ts'),
  ])
  const ctx = new OfflineAudioContext(2, 48000, 48000)
  const notes = listen(ctx)
  const dive = (at, rate = 1) => ({ ...scene('dive', at), rate })
  const tick = performance.now()
  const { result: score, intervals } = await slicesDuring(() => Score.open(ctx))
  const ready = performance.now()
  const buffers = []
  const create = ctx.createBuffer.bind(ctx)
  ctx.createBuffer = (...args) => {
    const generated = create(...args)
    buffers.push(generated.duration)
    return generated
  }
  score.update(dive(entrance - 0.11), 0)
  const first = performance.now()
  const queued = notes.filter(e => e.time > 0.035)
  const outside = scene('orbit', 0)
  score.update(outside, 0.035)
  const stale = queued.filter(e => e.end > e.time).length
  const cold = { slices: intervals.length, maxSlice: Math.max(...intervals), prepare: ready - tick, first: first - ready, allocations: buffers.slice() }
  const backlog = gap(score, outside, orbit.movement)
  const layers = overlap(score, notes, outside, dive)
  const { HORIZON } = await import('/src/flight/tour.ts')
  const mark = passage.notes.find(n => n.at >= HORIZON + 7 && n.at < HORIZON + 26 && n.part === 'depth').at - HORIZON
  const rates = [1, 0.1, 2].map((rate, i) => shift(score, notes, dive, outside, mark, rate, i))
  return { queued: queued.length, stale, cold, backlog, layers, rates }
}

function gap(score, outside, movement) {
  let span = 0
  const original = movement.between
  movement.between = function (from, to, play) {
    span = to - from
    original.call(this, from, to, play)
  }
  score.update(outside, 3600)
  movement.between = original
  return { span, longest: movement.longest }
}

function overlap(score, notes, outside, dive) {
  const batches = []
  let layers = 0
  for (let i = 0; i < 12; i++) {
    const now = 3601 + 0.098 * i
    const index = notes.length
    score.update(i % 2 ? outside : dive(0, 0.1), now)
    batches.push(notes.slice(index))
    const audible = e => e.time <= now + 0.072 && e.end > now + 0.072
    layers = Math.max(layers, batches.filter(batch => batch.some(audible)).length)
  }
  return layers
}

function shift(score, notes, dive, outside, mark, rate, index) {
  const base = 3610 + 3 * index
  score.update(outside, base - 0.3)
  const before = notes.length
  score.update(dive(mark - 0.18), base)
  for (let i = 0; i < 39; i++) {
    score.update(dive(mark - 0.14 + i * 0.04 * rate, rate), base + 0.04 + i * 0.04)
  }
  const onset = base + 0.04 + 0.14 / rate
  const events = notes.slice(before).filter(e => e.end > e.time && e.pitch !== undefined)
  const line = events.filter(e => Math.abs(e.time - onset) < 0.00001)
  return {
    rate, pitch: line.map(e => e.pitch),
    early: rate < 1 && events.some(e => Math.abs(e.time - base - 0.18) < 0.00001),
  }
}

// A context can fail asynchronously while its owner has hidden the tab
// or changed their mind. The next click must not inherit that rejection.
async function denied() {
  const { Soundscape } = await import('/src/sound.ts')
  const music = new Soundscape()
  const Native = window.AudioContext
  const active = []
  let closes = 0
  window.AudioContext = function Instrumented() {
    const ctx = new Native()
    ctx.resume = () => Promise.resolve()
    if (!active.length) ctx.createBuffer = () => { throw new Error('Failed to prepare') }
    active.push(ctx)
    const close = ctx.close.bind(ctx)
    ctx.close = () => { closes++; return close() }
    return ctx
  }
  try {
    await music.setEnabled(false)
    music.setPaused(true)
    music.setPaused(false)
    const before = active.length
    const waking = music.setEnabled(true)
    await music.setEnabled(false)
    await waking
    await music.setEnabled(true)
    const recovered = active.length === 2 && closes === 1
    await music.setEnabled(false)
    return { before, recovered }
  } catch (error) {
    return { failure: error.message }
  } finally {
    window.AudioContext = Native
    for (const ctx of active) if (ctx.state !== 'closed') await ctx.close()
  }
}

function testMovement(i, scene) {
  if (i < 30) return scene('song', 2.8 + i / 30)
  if (i < 60) return scene(i % 9 < 5 ? 'orbit' : 'entry', 3.11 + i / 30)
  const rate = i < 91 ? 0.1 : 2
  const t = i < 91 ? 18.03 + (i - 60) / 300 : 18.133 + (i - 91) / 15
  return { ...scene('dive', t), rate }
}

async function transitions() {
  const [{ Score }, { scene }, { measure }] = await Promise.all([
    import('/src/music/score.ts'), import('/tests/audio/fixtures.mjs'), import('/tests/audio/measure.mjs'),
  ])
  const ctx = new OfflineAudioContext(2, 7 * 48000, 48000)
  const score = new Score(ctx)
  for (let i = 0; i < 24; i++) score.update(scene('song', 2 + i / 30), i / 30)
  score.quiet(0.8)
  for (let i = 0; i < 150; i++) score.update(testMovement(i, scene), 2 + i / 30)
  const { seconds, step, over4400 } = measure(await ctx.startRendering())
  return { seconds, step, over4400 }
}

// The mute timer freezes the audio clock just after the fade. Advancing
// the camera in silence must not unfreeze echoes from a different chord.
async function tails() {
  const [{ Score }, { scene, tours }] = await Promise.all([
    import('/src/music/score.ts'), import('/tests/audio/fixtures.mjs'),
  ])
  const rate = 48000, end = tours.tour.singer - 10
  const length = 6, wake = length + 0.2
  const frames = (start, seconds) => Array.from({ length: seconds * 30 }, (_, i) => scene('tour', start + i / 30))
  const peak = frames(end - length, length)
  async function render(lead, after) {
    const ctx = new OfflineAudioContext(2, (wake + 2) * rate, rate)
    const score = new Score(ctx)
    if (lead) {
      peak.forEach((frame, i) => score.update(frame, i / 30))
      score.quiet(length)
    }
    after.forEach((frame, i) => score.update(frame, wake + i / 30))
    return ctx.startRendering()
  }
  async function residual(cue) {
    const after = frames(cue, 2)
    const cold = await render(false, after)
    const warm = await render(true, after)
    let expected = 0, difference = 0
    for (let ear = 0; ear < 2; ear++) {
      const a = cold.getChannelData(ear), b = warm.getChannelData(ear)
      for (let i = wake * rate; i < a.length; i++) {
        expected += a[i] ** 2
        difference += (a[i] - b[i]) ** 2
      }
    }
    return 10 * Math.log10(Math.max(1e-16, difference) / expected)
  }
  return { pause: await residual(end), replay: await residual(0.3) }
}

export async function timing() {
  const facts = await stage()
  const activation = await denied()
  const fades = await transitions()
  return { ...facts, activation, fades, tails: await tails() }
}
