// node tests/audio/transport.mjs [--webkit | --firefox]
// Native starts/stops, including cancelled attacks, across three repeats.
import assert from 'node:assert/strict'
import { CROSSING, REFOCUS } from '../../src/flight/descent.ts'
import { withBrowser } from './render.mjs'

async function measureClock(crossing) {
  const [{ Score }, { scene }, { dance }, { entrance, refrain }, { measure }] = await Promise.all([
    import('/src/music/score.ts'), import('/tests/audio/fixtures.mjs'), import('/src/music/dance.ts'),
    import('/src/music/voice.ts'), import('/tests/audio/measure.mjs'),
  ])
  const resume = crossing + 4
  const duration = resume + 1.75
  const ctx = new OfflineAudioContext(2, duration * 48000, 48000)
  const events = []
  let longest = 0
  // A cluster's wavetable can contain hundreds of periods. The
  // oscillator frequency alone can't distinguish it from a sub or
  // a pressure effect. Only the tuned voices get a pitch curve.
  function observe(source, event) {
    const schedule = source.detune.setValueCurveAtTime.bind(source.detune)
    source.detune.setValueCurveAtTime = (curve, at, span) => {
      event.tuned = true
      if (at >= 4000) longest = Math.max(longest, span)
      return schedule(curve, at, span)
    }
  }
  for (const factory of ['createBufferSource', 'createOscillator']) {
    const create = ctx[factory].bind(ctx)
    ctx[factory] = () => {
      const source = create()
      const start = source.start.bind(source)
      const stop = source.stop.bind(source)
      const event = { end: Infinity }
      if (source.frequency) observe(source, event)
      source.start = (time, ...rest) => {
        events.push(Object.assign(event, { time, pitch: source.frequency?.value }))
        return start(time, ...rest)
      }
      source.stop = end => {
        event.end = end
        return stop(end)
      }
      return source
    }
  }
  const score = new Score(ctx)
  const audible = event => event.end > event.time
  const dive = (time, rate = 1) => ({ ...scene('dive', time), rate })
  const instruments = from => events.slice(from).filter(e => e.tuned && audible(e))
  function held() {
    for (let i = 0; i / 30 <= duration; i++) {
      const now = i / 30
      const t = Math.min(now, Math.max(crossing, now - 4))
      const turn = Math.max(0, Math.min(1, (t - crossing) * 2))
      score.update({ ...dive(t), heading: Math.cos(Math.PI * turn) }, now)
    }
    const voices = instruments(0)
    return voices.filter(e => e.time <= crossing && e.end > resume + 0.9).length
  }
  function passage(start, rate) {
    score.update(scene('orbit', 0), start - 1)
    const from = events.length
    const step = 0.065 * rate
    for (let i = 0; i * step < 12; i++) score.update(dive(i * step, rate), start + i / 8)
    let end = start, gap = 0
    const tones = instruments(from).sort((a, b) => a.time - b.time)
    for (const event of tones) {
      gap = Math.max(gap, event.time - end)
      end = Math.max(end, event.end)
    }
    return { rate, gap, attacks: tones.length }
  }
  // The lower of the two delayed tones is tied for over two minutes.
  // A small speed change must move its release with the picture.
  const { passage: movement } = await import('/src/music/passage.ts')
  const { Director, HORIZON, ENCOUNTER } = await import('/src/flight/tour.ts')
  const { hz } = await import('/src/music/notation.ts')
  const tie = movement.notes.find(n => n.part === 'pair' && n.at < 75 && n.at + n.length > 195)
  function sustain(start, rate) {
    score.update(scene('orbit', 0), start - 1)
    const from = events.length
    let now = start
    const until = tie.at + tie.length
    let cue = 75
    while (cue < until + 1) {
      const speed = cue < 85 ? 1 : rate
      score.update({ ...scene('orbit', 0), tour: { cue, elapsed: cue }, rate: speed }, now)
      now += 0.05
      cue += 0.05 * speed
    }
    score.update(dive(0), now + (HORIZON - cue) / rate)
    const first = instruments(from).filter(e => e.time === start && Math.abs(e.pitch - hz(tie.key)) < 0.002)
    return first[0].end - (now - (cue - until) / rate)
  }
  // Listen to the D2 through the compact pickup and across the full opening.
  // A fresh D at the same pitch can audibly double or cancel the first.
  function pickup(start, at) {
    score.update(scene('orbit', 0), start - 1)
    const from = events.length
    const director = new Director()
    const edit = at || 2.5
    for (let i = 0; director.elapsed < edit + 2; i++) {
      const age = i/60 - 0.5
      director.advance(1/60, at && age >= 0 ? age : Infinity)
      if (director.elapsed < edit - 2) continue
      const now = start + director.elapsed - edit + 2
      score.update({ ...scene('orbit', 0), tour: director.score }, now)
    }
    const held = instruments(from).some(e =>
      Math.abs(e.pitch - hz(38)) < 0.002 && e.time < start + 1.75 && e.end > start + 3.75)
    return { at, held }
  }
  // The first falling bass note is the same cue on both routes.
  // It must land once even across a mute or a stalled display.
  const bass = movement.notes.find(n => n.part === 'depth' && n.key === 36)
  function recovery(start, { mode, first = bass.at - 14, rate = 1, wall = 0.05, shift = 0 }) {
    score.update(scene('orbit', 0), start - 1)
    const from = events.length
    const step = Math.min(wall, 0.065) * rate
    for (let i = 0; first + i * step < bass.at + 1; i++) {
      const cue = first + i * step
      const elapsed = mode === 'compact' ? cue - ENCOUNTER : cue
      if (mode === 'mute' && cue >= first + 3 && cue < first + 7) {
        score.quiet(start + 3)
        continue
      }
      const now = start + i * wall + (cue >= first + 7 ? shift : 0)
      score.update({ ...scene('orbit', 0), tour: { elapsed, cue }, rate }, now)
    }
    const notes = instruments(from)
    const through = start + (mode === 'full' ? 11 : 2)
    const held = notes.some(e => Math.abs(e.pitch - hz(38)) < 0.002 && e.time === start && e.end > through)
    const falls = notes.filter(e => Math.abs(e.pitch - hz(bass.key)) < 0.002)
    const errors = falls.map(e => {
      const cue = first + (e.time - start - shift) * step / wall
      return Math.abs(cue - bass.at)
    })
    return { mode, held, count: new Set(falls.map(e => e.time)).size, drift: Math.max(...errors) }
  }
  const expected = []
  dance.between(0, refrain * 3, (note, at) => {
    if (note.part === 'solo') expected.push(at)
  })
  function song(start, fps, offset) {
    score.update(scene('orbit', 0), start - 1)
    const from = events.length
    const begin = entrance - 2 + offset
    const first = start + entrance - begin
    const last = first + 3 * refrain
    // The frame that reaches the stage is still a capped flight step.
    if (!offset) score.update(dive(begin - 0.065), start - 1 / fps)
    for (let i = 0; start + i / fps < last; i++) score.update(dive(begin + i / fps), start + i / fps)
    const line = events.slice(from).filter(e => !e.pitch && audible(e) && e.time < last - 1e-5)
    const drift = line.map((event, i) => Math.abs(event.time - first - (expected[i] ?? 0)))
    const tied = instruments(from).some(e => Math.abs(e.pitch - hz(38)) < 0.002 && e.time < start && e.end > first)
    return { fps, offset, tied, expected: expected.length, heard: line.length, worst: Math.max(...drift) }
  }
  // A late rAF callback still carries the earlier display timestamp.
  // Later the display stalls for 800 ms. Audio keeps playing while the
  // camera takes only one 500 ms step. At 120 Hz the last dispatch
  // can be three frames older still. The queued 'mi' must sound once.
  function hesitation(start) {
    score.update(scene('orbit', 0), start - 2)
    const from = events.length
    function frames(first, last, lag = 0) {
      for (let i = first; i <= last; i++) score.update(dive(entrance + i / 120), start + i / 120 + lag)
    }
    frames(-120, 45)
    frames(46, 46, 0.1)
    frames(60, 245)
    frames(305, 719, 0.3)
    const line = events.slice(from).filter(e => !e.pitch && audible(e) && e.time < start + 6.3 - 1e-5)
    const targets = expected.filter(t => t < 6).map(t => t <= 2.5 ? t : t + 0.3)
    const drift = line.map((event, i) => Math.abs(event.time - start - (targets[i] ?? 0)))
    return { expected: targets.length, heard: line.length, worst: Math.max(...drift) }
  }
  const opening = held()
  const slow = [0.1, 1, 2].map((rate, i) => passage(10 + i * 250, rate))
  const songs = [[60, 0.085], [60, 0.045], [8, 0], [3, 0]].map(([fps, shift], i) => song(800 + 100 * i, fps, shift))
  const ties = [0.9, 1.1].map((rate, i) => sustain(1400 + 200 * i, rate))
  const pickups = [0, 9, 38, 54, 61, 65].map((at, i) => pickup(2000 + 8 * i, at))
  const returns = [
    { mode: 'full', first: 18 }, { mode: 'late', first: 67 }, { mode: 'compact', first: 66 },
    { mode: 'mute', shift: -3.8 }, { mode: 'clock jump', shift: 3 },
    { mode: 'fast', rate: 2 }, { mode: '8 fps', wall: 0.125 },
    { mode: '3 fps', wall: 1/3 }, { mode: '2 fps', wall: 0.5 },
  ].map((settings, i) => recovery(2080 + 115 * i, settings))
  // Let the real camera accelerate back to normal speed. The high A
  // continues through the whole ramp. A display slower than 2 fps
  // should still be following it without attacking the same chord.
  const { Descent, REFOCUS, FLIGHT_STEP, STAGE_STEP } = await import('/src/flight/descent.ts')
  function approach(start, rate, fps) {
    score.update(scene('orbit', 0), start - 1)
    const from = events.length
    const d = new Descent([0, 0, 1])
    d.elapsed = REFOCUS - 3.25
    let now = start
    while (d.elapsed < entrance) {
      const speed = d.rate(rate)
      score.update(dive(d.elapsed, speed), now)
      const cap = d.steerable ? FLIGHT_STEP : STAGE_STEP
      d.update(Math.min(1 / fps, cap) * speed, { yaw: 0, pitch: 0 })
      now += 1 / fps
    }
    const notes = instruments(from)
    const continuous = notes.some(e => Math.abs(e.pitch - hz(69)) < 0.002 && e.time === start && e.end >= now - 1 / fps)
    return { rate, fps, continuous, starts: notes.length }
  }
  const ramps = [[0.1, 60], [0.5, 8], [2, 2], [0.1, 1.8]].map(([rate, fps], i) => approach(3200 + 180 * i, rate, fps))
  const staggered = hesitation(3960)
  // The first compact chord contains a tie lasting over two
  // minutes. At a tenth speed on a 2 fps display do not schedule
  // hours of oscillator automation from a single frame.
  const small = new Director()
  for (let i = 0; small.elapsed < 3.55; i++) {
    small.advance(0.1 * FLIGHT_STEP, Infinity)
    score.update({ ...scene('orbit', 0), tour: small.score, rate: 0.1 }, 4000 + i * 0.5)
  }
  const { step, over4400 } = measure(await ctx.startRendering())
  return { opening, slow, songs, staggered, ties, pickups, returns, ramps, longest, step, over4400 }
}

// Drive the real application's frame callback on a synthetic 8 Hz
// display. Keep the score muted and observe the shader's actual clock.
function install() {
  const schedule = window.requestAnimationFrame.bind(window)
  let next, now = 1000
  window.requestAnimationFrame = callback => {
    if (callback.name !== 'tick') return schedule(callback)
    next = callback
    return 0
  }
  window.framesAt = (count, ms) => {
    for (let i = 0; i < count; i++) next(now += ms)
    return window.time
  }
}

async function performanceClock(page) {
  const module = body => route => route.fulfill({ contentType: 'application/javascript', body })
  await page.route('**/src/renderer.ts*', module(`
    export const compactDevice = () => true
    export const loadAssets = () => ({ sky: { close() {} }, plasma: { close() {} } })
  `))
  await page.route('**/src/gl.ts*', module(`
    export const createGL = () => ({
      name: 'Clock test', resize() {}, async prepare() {},
      draw(f) { window.time = f[3] < 0 || Object.is(f[3], -0) ? -f[3] * ${CROSSING} : -1 },
      descend(frame) { window.time = frame[3] },
    })
  `))
  await page.addInitScript(install)
  await page.goto(new URL('/?gl&view=dive', page.url()).href)
  await page.locator('#start-sound').click()
  await page.locator('#start').click()
  const frames = (count, ms) => page.evaluate(([n, dt]) => window.framesAt(n, dt), [count, ms])
  // Allow the asynchronous passage setup to settle at the crossing.
  const pending = await frames(340, 50)
  const before = await frames(1, 125)
  const motion = await frames(40, 125) - before
  const start = await frames(Math.ceil((REFOCUS - before - motion + 1) * 20), 50)
  const song = await frames(768, 125) - start
  await page.locator('#pause').click()
  const held = await frames(20, 500)
  await page.locator('#pause').click()
  const resume = await frames(1, 5000)
  const visible = await page.evaluate(() => {
    const hidden = value => {
      Object.defineProperty(document, 'hidden', { configurable: true, value })
      document.dispatchEvent(new Event('visibilitychange'))
    }
    hidden(true)
    window.framesAt(5, 2000)
    hidden(false)
    return window.framesAt(1, 5000)
  })
  const stalled = await frames(1, 10000) - visible
  await page.locator('#restart').click()
  const reset = await frames(1, 125)
  return { pending, before, motion, start, song, pause: resume - held, hidden: visible - resume, stalled, reset }
}

function checkSongs(songs) {
  for (const song of songs) {
    if (!song.offset) assert.ok(song.tied, 'lost the low D when the singer took over')
    assert.equal(song.heard, song.expected, 'lost or doubled syllable')
    assert.ok(song.worst < 1e-5, 'syllable drift')
  }
}

await withBrowser(async page => {
  const score = await page.evaluate(measureClock, CROSSING)
  const stage = await performanceClock(page)
  console.log('Performance', JSON.stringify({ score, stage }))
  assert.equal(score.opening, 22, 'hold the same 22 voices through the crossing')
  assert.ok(score.step < 0.17 && score.over4400 < -30, 'discontinuity after loading')
  for (const edit of score.pickups) assert.ok(edit.held, 'restarted D2 across opening at ' + edit.at)
  for (const result of score.returns) {
    assert.ok(result.held, 'restarted D2 during ' + result.mode)
    assert.equal(result.count, 1, 'lost or repeated bass change after ' + result.mode)
    assert.ok(result.drift < 0.01, 'bass change off the beat after ' + result.mode)
  }
  for (const result of score.slow) {
    assert.ok(result.gap < 0.01, 'sustained chord vanished at 8 fps')
    assert.ok(result.attacks < 260, 'slow display rescheduled every frame')
  }
  for (const delta of score.ties) assert.ok(Math.abs(delta) < 0.22, 'a long note released off the beat by ' + delta)
  for (const result of score.ramps) {
    assert.ok(result.continuous, 'lost A4 returning to real time at ' + result.rate + 'x on ' + result.fps + ' fps')
    assert.ok(result.starts < 80, 'restarted the chord while approaching the singer')
  }
  assert.ok(score.longest > 0 && score.longest < 10, 'unbounded pitch curve ' + score.longest)
  checkSongs(score.songs)
  assert.equal(score.staggered.heard, score.staggered.expected, 'replayed a queued syllable after a stall')
  assert.ok(score.staggered.worst < 0.01, 'a late display callback displaced the next vowel')
  assert.equal(stage.pending, CROSSING, 'loading must stop the visual clock at black')
  assert.ok(stage.before < 10 && Math.abs(stage.motion - 40 * 0.065) < 1e-4, 'changed early flight stepping')
  assert.ok(stage.start > REFOCUS && Math.abs(stage.song - 96) < 1e-4, 'three refrains must take 96 seconds')
  assert.equal(stage.pause, 0, 'pause credit advanced the song')
  assert.equal(stage.hidden, 0, 'background time advanced the song')
  assert.equal(stage.reset, -1, 'reset failed to leave the stage')
  assert.ok(stage.stalled > 0 && stage.stalled <= 0.5, 'unbounded jump after a long stall')
})
