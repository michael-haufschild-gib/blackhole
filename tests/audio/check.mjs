// Run from the project root with node tests/audio/check.mjs [--webkit] [--timing | --tour].
import assert from 'node:assert/strict'
import { journey } from '../../src/music/journey.ts'
import { entrance } from '../../src/music/voice.ts'
import { controls } from './controls.mjs'
import { tours } from './fixtures.mjs'
import { recovery } from './recovery.mjs'
import { mix, withBrowser } from './render.mjs'

function check(signal) {
  for (const [name, value] of Object.entries(signal)) {
    if (name !== 'seconds') assert.ok(Number.isFinite(value), 'invalid audio measurement ' + name)
  }
  assert.equal(signal.flat, 0, 'flattened audio peaks')
  assert.ok(signal.peak < -1.1, 'provide headroom for coincident voices')
  assert.ok(signal.rms > -34 && signal.rms < -10, 'music missing or overloaded')
  assert.ok(signal.side > -32 && signal.side < -2, 'lost the room or center image')
  assert.ok(signal.step < 0.17, 'possible discontinuity')
  assert.ok(signal.over4400 < -30, 'too much high-band energy')
  assert.ok(signal.over1200 > -36, 'lost the upper articulations')
}

function star(signal) {
  const near = signal.seconds
  const news = Math.max(...near.slice(48, 52))
  const loss = Math.max(...near.slice(66, 70))
  assert.ok(news > near[34] + 3, 'missing envelope attack')
  assert.ok(loss > near[57] + 3, 'missing core surge')
  assert.ok(loss > near[80] + 3, 'debris needs room to settle')
}

// Six bars per group on the directed route. Allow each pulse
// to breathe, but keep climbing, even across the crossing.
function crescendo(name, levels, rise, span = 40) {
  const phrases = []
  for (let t = 0; t < levels.length; t += span) {
    const group = levels.slice(t, t + span)
    const power = group.reduce((sum, db) => sum + 10 ** (db / 10), 0) / group.length
    phrases.push(10 * Math.log10(power))
  }
  console.log(name, 'RMS', phrases.map(db => db.toFixed(2)).join(' '))
  for (let i = 1; i < phrases.length; i++) {
    assert.ok(phrases[i] > phrases[i-1], 'lost forward momentum after ' + (i * span))
  }
  assert.ok(phrases.at(-1) - phrases[0] >= rise, 'no sustained crescendo')
}

function dive(signal, fixture) {
  const at = signal.seconds
  const tour = tours[fixture]
  const horizon = tour?.horizon ?? 3
  const singer = tour?.singer ?? horizon + entrance
  const crossing = at.slice(horizon, horizon + 4)
  assert.ok(Math.min(...crossing) >= at[horizon - 1] - 7.5, 'score dropped away at the horizon')
  assert.ok(Math.min(...crossing) > -29, 'the chord must ring through the crossing')
  const inside = at.slice(horizon, singer)
  assert.ok(Math.min(...inside) > -34, 'passage fell silent before arrival')
  assert.ok(Math.min(...at.slice(singer - 2, tour?.seconds ?? singer + 9)) > -28, 'lost the last chord or the singer')
  if (!tour) return crescendo('Passage', inside, 6)
  assert.equal(at.length, tour.seconds)
  const gap = at.findIndex((db, i) => db < -45 || (i > 0 && db < at[i-1] - 8))
  assert.equal(gap, -1, fixture + ' dropped out at second ' + gap)
  crescendo(fixture, at.slice(0, singer), 18, 20)
}

// Repeat the actual approach with only the sung line omitted.
// Compare its effect on the limited mix to the backing during
// the first call, including any lingering synth and delay tails.
async function openingCall() {
  const [{ Score }, { instruments }, { bars }, { scene }] = await Promise.all([
    import('/src/music/score.ts'), import('/src/music/instruments.ts'),
    import('/src/music/voice.ts'), import('/tests/audio/fixtures.mjs'),
  ])
  const rate = 48000
  async function arrival(sung) {
    const ctx = new OfflineAudioContext(2, 10 * rate, rate)
    const bank = instruments(ctx)
    const { play } = bank
    bank.play = (note, ...args) => {
      if (sung || note.tone !== 'vocal') return play(note, ...args)
    }
    const score = new Score(ctx, undefined, bank)
    for (let i = 0; i < 300; i++) score.update(scene('arrival', i / 30), i / 30)
    const sound = await ctx.startRendering()
    return [sound.getChannelData(0), sound.getChannelData(1)]
  }
  const full = await arrival(true)
  const backing = await arrival(false)
  return bars[0].slice(0, 3).map(([at, , word, duration]) => {
    let voice = 0, rest = 0
    const from = Math.round((9 + at + 0.022) * rate)
    const to = Math.round((9 + at + duration - 0.021) * rate)
    for (let ear = 0; ear < 2; ear++) for (let i = from; i < to; i++) {
      rest += backing[ear][i] ** 2
      voice += (full[ear][i] - backing[ear][i]) ** 2
    }
    return { word, balance: 10 * Math.log10(voice / rest) }
  })
}

// A long frame can finish after the first sound was due. A live
// AudioParam clamps its start to the current time. The next envelope
// must still follow it, including on a fresh, cold audio context.
async function lateFrame(page) {
  await page.evaluate(async () => {
    const { Score } = await import('/src/music/score.ts')
    const { scene } = await import('/tests/audio/fixtures.mjs')
    async function play() {
      const ctx = new AudioContext()
      try {
        await ctx.resume()
        const music = await Score.open(ctx)
        music.stage.master.disconnect()
        await new Promise(resolve => setTimeout(resolve, 130))
        const at = Math.max(0, ctx.currentTime - 0.06)
        for (let j = 0; j < 28; j++) {
          const t = j / 30
          music.update({ ...scene('orbit', t), tour: { cue: t, elapsed: t } }, at + t)
        }
        return ctx.currentTime - at
      } finally {
        await ctx.close()
      }
    }
    document.querySelector('button').onclick = () => { window.late = play() }
  })
  await page.locator('button').click()
  assert.ok(await page.evaluate(() => window.late) > 0.04, 'late frame needs a running audio clock')
}

async function timing(page) {
  await lateFrame(page)
  const facts = await page.evaluate(async () => (await import('/tests/audio/timing.mjs')).timing())
  const { fades, activation } = facts
  console.log('Transport', JSON.stringify(facts))
  assert.ok(facts.tails.pause > -45, 'pause dropped the current chord’s reverb')
  assert.ok(facts.tails.replay < -30, 'old reverb swamped the new opening')
  assert.ok(fades.step < 0.17 && fades.over4400 < -30, 'clicks or harshness during transitions')
  assert.ok(fades.seconds[0] > -33 && fades.seconds[1] < -48 && fades.seconds[2] > -33, 'mute timing')
  assert.deepEqual(activation, { before: 0, recovered: true }, 'stale preparation rejection blocked the next gesture')
  assert.ok(facts.queued, 'probe must catch a pending entrance')
  assert.equal(facts.stale, 0, 'the singer can start after an aborted descent')
  assert.ok(facts.layers <= 2, 'retired movements accumulating during repeated visits')
  assert.ok(facts.backlog.span < facts.backlog.longest + 1, 'replaying a hidden hour of missed cues')
  assert.ok(facts.cold.slices > 1 || facts.cold.prepare < 2, 'activation must cooperate with animation')
  assert.deepEqual(facts.cold.allocations, [], 'synthesizing the opening syllables in an animation frame')
  const [normal, slow, fast] = facts.rates
  assert.ok(normal.pitch.length > 0, 'missing reference onset')
  assert.equal(slow.early, false, 'old tempo survived the rate change')
  assert.deepEqual(slow.pitch, normal.pitch, 'lost or transposed slow cue')
  assert.deepEqual(fast.pitch, normal.pitch, 'lost or transposed fast cue')
}

// In slow motion the sustained frequencies have longer to line
// up. A full-speed pass can miss peaks that hit the shaper's limit.
async function heldChord(page) {
  const { signal } = await mix(page, 'held', { seconds: 18, rate: 48000 })
  console.log('Held chord', signal.peak, signal.flat, signal.step, signal.over4400)
  assert.equal(signal.flat, 0, 'the strongest chord clipped in slow motion')
  assert.ok(signal.peak < -1.1, 'no room above the sustained chord')
  assert.ok(signal.over4400 < -30, 'harsh upper harmonics during a hold')
}

async function checkTour(page, { horizon, singer }) {
  const pad = await page.evaluate(async end => {
    const { approachPad } = await import('/tests/audio/measure.mjs')
    return approachPad(window.recording, end)
  }, horizon)
  console.log('Approach upper pad, dB relative to full mix', pad)
  assert.ok(pad < -13.5, 'upper pad dominates the approach')

  const { before, final } = await page.evaluate(async ({ beat, end }) => {
    const { momentum } = await import('/tests/audio/measure.mjs')
    return momentum(window.recording, beat, end)
  }, { beat: journey.beat, end: singer })
  console.log('Last two phrases, pulse depth in dB', before.toFixed(2), final.toFixed(2))
  assert.ok(final > before, 'lost the pulse in the last twelve bars')
}

async function listen(page, fixture, rate) {
  const { signal, render, p99 } = await mix(page, fixture, { rate })
  check(signal)
  if (fixture === 'star') {
    star(signal)
    assert.ok(signal.upperPad < -13.5, 'upper pad dominates free flight')
  }
  if (tours[fixture]) await checkTour(page, tours[fixture])
  if (fixture === 'entry' || tours[fixture]) dive(signal, fixture)
  const { seconds, ...summary } = signal
  console.log(JSON.stringify({ fixture, rate, duration: seconds.length, render, p99, ...summary }))
}

await withBrowser(async page => {
  if (process.argv.includes('--timing')) return timing(page)
  if (process.argv.includes('--tour')) {
    await heldChord(page)
    for (const name of Object.keys(tours)) await listen(page, name, 48000)
    return
  }
  console.log('Playback', await controls(page))
  await page.reload()
  await timing(page)
  for (const [fixture, rate] of [['orbit', 44100], ['surf', 44100], ['star', 48000], ['entry', 48000], ['song', 44100], ['stress', 48000]]) {
    await listen(page, fixture, rate)
  }
  for (const { word, balance } of await page.evaluate(openingCall)) {
    assert.ok(balance > -6.5 && balance < 8, 'first sung ' + word + ' balance ' + balance)
  }
  await recovery(page)
})
