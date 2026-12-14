import assert from 'node:assert/strict'

async function install() {
  const [{ Soundscape }, { scene }] = await Promise.all([import('/src/sound.ts'), import('/tests/audio/fixtures.mjs')])
  const Native = window.AudioContext
  const music = new Soundscape()
  const probe = { created: 0, playing: 0, max: 0, track: 'orbit', enabled: false, paused: false }
  const samples = new Float32Array(2048)
  let context, analyser, start = performance.now()
  const track = source => {
    probe.playing++
    probe.max = Math.max(probe.playing, probe.max)
    source.addEventListener('ended', () => { probe.playing-- })
    return source
  }
  window.AudioContext = function Capture() {
    probe.created++
    context = new Native()
    analyser = context.createAnalyser()
    const osc = context.createOscillator.bind(context)
    const sampled = context.createBufferSource.bind(context)
    const gain = context.createGain.bind(context)
    context.createOscillator = () => track(osc())
    context.createBufferSource = () => track(sampled())
    context.createGain = () => {
      const node = gain()
      const connect = node.connect.bind(node)
      node.connect = (...args) => {
        if (args[0] === context.destination) connect(analyser)
        return connect(...args)
      }
      return node
    }
    return context
  }
  document.querySelector('button').onclick = async () => {
    probe.enabled = !probe.enabled
    await music.setEnabled(probe.enabled)
  }
  window.jump = track => {
    start = performance.now()
    probe.track = track
  }
  window.hold = paused => {
    probe.paused = paused
    music.setPaused(paused)
  }
  window.inspect = () => {
    analyser?.getFloatTimeDomainData(samples)
    return {
      ...probe, state: context?.state, time: context?.currentTime,
      peak: Math.max(...samples), resources: performance.getEntriesByType('resource').map(r => r.name),
    }
  }
  function frame() {
    music.update(scene(probe.track, (performance.now() - start) / 1000))
    requestAnimationFrame(frame)
  }
  frame()
}

async function rejects() {
  const { Soundscape } = await import('/src/sound.ts')
  const original = window.AudioContext
  let closed = false
  window.AudioContext = function Denied() {
    const ctx = new original()
    const release = ctx.close.bind(ctx)
    ctx.resume = () => Promise.reject(new Error('Unlock denied'))
    ctx.close = () => { closed = true; return release() }
    return ctx
  }
  try {
    await new Soundscape().setEnabled(true)
  } catch (error) {
    return closed && error.message === 'Unlock denied'
  } finally {
    window.AudioContext = original
  }
  return false
}

export async function controls(page) {
  await page.evaluate(install)
  const get = () => page.evaluate(() => window.inspect())
  const toggle = () => page.locator('button').click()
  const running = () => page.waitForFunction(() => window.inspect().state === 'running' && window.inspect().peak > 0.005)
  const suspended = () => page.waitForFunction(() => window.inspect().state === 'suspended')
  const idle = await get()
  assert.equal(idle.created, 0)
  assert.ok(idle.resources.every(url => !url.includes('/music/score')))
  await toggle()
  await running()
  await page.evaluate(() => window.hold(true))
  await suspended()
  const time = (await get()).time
  await page.waitForTimeout(135)
  assert.equal((await get()).time, time, 'suspended audio must not advance')
  await page.evaluate(() => { window.jump('song'); window.hold(false) })
  await running()
  await toggle()
  await toggle()
  await page.waitForTimeout(290)
  await running()
  for (const place of ['orbit', 'song', 'orbit', 'rear', 'song', 'orbit']) {
    await page.evaluate(where => window.jump(where), place)
    await page.waitForTimeout(118)
  }
  await page.waitForTimeout(1450)
  const final = await get()
  assert.equal(final.created, 1)
  assert.ok(final.playing > 0 && final.playing < 40, 'old scenes still playing')
  assert.ok(final.resources.every(url => !/\.(mp[34]|ogg|wav|m4a|aac|flac)(\?|$)/.test(url)))
  await toggle()
  await suspended()
  assert.equal(await page.evaluate(rejects), true, 'a failed unlock must release the context')
  return { contexts: final.created, playing: final.playing, peakVoices: final.max }
}
