import assert from 'node:assert/strict'

// Read the canvas in the drawing frame, before a non-preserved WebGL
// buffer is released. Only numeric diagnostics leave the page.
export async function frameStats(full = false) {
  const canvas = document.querySelector('#space')
  const sample = document.createElement('canvas')
  sample.width = full ? canvas.width : 100
  sample.height = full ? canvas.height : 100
  const ctx = sample.getContext('2d', { willReadFrequently: true })
  function read() {
    ctx.drawImage(canvas, 0, 0, sample.width, sample.height)
    const { data } = ctx.getImageData(0, 0, sample.width, sample.height)
    let shadows = 0, highlights = 0, digest = 0
    for (let i = 0; i < data.length; i += 4) {
      const value = (data[i] + 2 * data[i + 1] + data[i + 2]) / 4
      if (value < 80) shadows++
      if (value > 150) highlights++
      const rgb = data[i] + (data[i + 1] << 8) + (data[i + 2] << 16)
      digest = Math.imul(digest ^ rgb, 16777619)
    }
    return { shadows, highlights, digest }
  }
  for (let i = 0; i < 12; i++) {
    // Request a fresh rendering of the same instant even when paused.
    window.dispatchEvent(new Event('input'))
    await new Promise(requestAnimationFrame)
    const stats = read()
    if (stats.highlights) return stats
  }
  throw Error('No illuminated frame reached the canvas')
}

function observe() {
  const Native = window.AudioContext
  const audio = window.audio = { contexts: 0, unlocked: false }
  window.AudioContext = class extends Native {
    constructor(...args) {
      super(...args)
      audio.contexts++
      audio.context = this
    }

    resume() {
      audio.unlocked ||= navigator.userActivation.isActive && !!window.event?.isTrusted
      return super.resume()
    }
  }
}

async function welcome(page) {
  await page.locator('#boot').waitFor({ state: 'detached' })
  assert.equal(await page.locator('dialog:modal #start').count(), 1, 'no startup dialog')
  assert.ok(await page.locator('#start:focus').count(), 'Start is the first keyboard target')
  assert.equal(await page.locator('#start-sound').getAttribute('aria-pressed'), 'true')
  assert.equal(await page.evaluate(() => window.audio.contexts), 0)
}

async function guide(page) {
  const text = await page.locator('#guide li:visible').allTextContents()
  return text.join(' ').replace(/\s+/g, ' ')
}

async function keyboardStart(page) {
  await page.keyboard.press('Shift+Tab')
  assert.ok(await page.locator('#start-sound:focus-visible').count(), 'Sound is keyboard reachable')
  await page.keyboard.press('Space')
  assert.equal(await page.locator('#start-sound').getAttribute('aria-pressed'), 'false')
  assert.equal(await page.evaluate(() => window.audio.contexts), 0, 'changing the preference must stay silent')
  await page.keyboard.press('Tab')
  await page.keyboard.press('Space')
  await page.getByRole('button', { name: 'Enable sound' }).waitFor()
  assert.ok(await page.getByRole('button', { name: 'Pause', exact: true }).isVisible(), 'Space must start once')
  assert.equal(await page.evaluate(() => window.audio.contexts), 0)
}

async function manual(page) {
  await page.goto('/?view=free')
  await welcome(page)
  const text = await guide(page)
  assert.match(text, /WASD/i, 'manual flight needs a movement key')
  assert.doesNotMatch(text, /zoom/i, 'the free-flight wheel changes thrust')
  for (const [width, height] of [[568, 320], [320, 240], [280, 420]]) {
    await page.setViewportSize({ width, height })
    assert.equal(await guide(page), text, 'keep keyboard hints in narrow desktop windows')
    const clipped = await page.locator('#launch, .briefing, #guide, #start, #start-sound').evaluateAll(items =>
      items.filter(el => el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1)
        .map(el => el.id || el.className))
    assert.deepEqual(clipped, [], `Launch content at ${width} × ${height}`)
  }
  await keyboardStart(page)
}

// Hold the score module through a real speed change. An unlocked
// AudioContext alone does not mean instruments are ready to play.
async function takeOver(page, action, opening) {
  if (action === 'steer') {
    await page.keyboard.down('w')
    await page.waitForFunction(() => document.body.dataset.mode === 'free', null, { timeout: 2000 })
    await page.keyboard.up('w')
  } else await page.keyboard.press('m')
  await page.waitForFunction(value => document.querySelector('#radius').textContent !== value, opening, { timeout: 2000 })
  assert.equal(await page.locator('#sound').getAttribute('aria-busy'), null)
  await page.evaluate(() => window.releaseScore())
}

async function coldTour(page, action) {
  const module = '**/src/music/score.ts*'
  await page.route(module, async route => {
    const response = await route.fetch()
    const hold = 'await new Promise(resolve => { window.releaseScore = resolve })'
    await route.fulfill({ response, body: hold + '\n' + await response.text() })
  })
  try {
    await page.goto('/')
    await welcome(page)
    const radius = page.locator('#radius')
    const opening = await radius.textContent()
    await page.locator('#start').click()
    await page.waitForFunction(() => window.releaseScore)
    if (action) return await takeOver(page, action, opening)
    await page.locator('#playback-speed').click()
    await page.locator('#playback-speed').click()
    assert.equal(await page.locator('#playback-speed').innerText(), '4×')
    await page.evaluate(async () => {
      for (let i = 0; i < 18; i++) await new Promise(requestAnimationFrame)
    })
    assert.equal(await radius.textContent(), opening, 'Tour skipped the first chord during loading')
    assert.equal(await page.locator('#sound').getAttribute('aria-busy'), 'true')
    await page.evaluate(() => window.releaseScore())
    await page.waitForFunction(value => document.querySelector('#radius').textContent !== value, opening)
    assert.equal(await page.locator('#sound').getAttribute('aria-busy'), null)
    assert.equal(await page.evaluate(() => window.audio.context.state), 'running')
  } finally {
    await page.unroute(module)
  }
}

export async function testStart(browser, baseURL) {
  const page = await browser.newPage({ baseURL, viewport: { width: 960, height: 640 } })
  const score = new Set()
  page.on('request', request => {
    const path = new URL(request.url()).pathname
    if (/\/music\/(score|journey|harmony)\.ts$/.test(path)) score.add(path)
  })
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  try {
    await page.addInitScript(observe)
    await page.goto('/?view=dive')
    await welcome(page)
    const dive = await guide(page)
    assert.match(dive, /auto.*dive/i)
    assert.match(dive, /after (entry|crossing)/i, 'dragging before entry cancels the dive')
    assert.doesNotMatch(dive, /zoom|controls/i, 'zoom and help are disabled during descent')
    const radius = await page.locator('#radius').textContent()
    for (const key of ['2', '?', 'Escape', 'm']) await page.keyboard.press(key)
    await page.waitForTimeout(310)
    assert.equal(await page.locator('#radius').textContent(), radius, 'dive started during instructions')
    await welcome(page)
    assert.deepEqual([...score], [], 'Loaded the score before the launch gesture')
    await page.keyboard.press('Enter')
    await page.waitForFunction(() => window.audio.context?.state === 'running')
    assert.ok(await page.evaluate(() => window.audio.unlocked), 'Web Audio must start during the gesture')
    await page.getByRole('button', { name: 'Mute sound' }).waitFor()
    await page.waitForFunction(r => document.querySelector('#radius').textContent !== r, radius)
    await page.keyboard.press('m')
    await page.waitForFunction(() => window.audio.context.state === 'suspended')
    await page.keyboard.press('m')
    await page.waitForFunction(() => window.audio.context.state === 'running')
    assert.equal(await page.evaluate(() => window.audio.contexts), 1)
    assert.ok(score.has('/src/music/harmony.ts'), 'Missing harmony on sound start')
    score.clear()
    await page.goto('/?view=start')
    await welcome(page)
    assert.match(await guide(page), /scroll to zoom/i, 'Start adjusts distance to the hole')
    assert.equal(await page.locator('#radius').textContent(), '48.0')
    await page.locator('#start-sound').click()
    assert.equal(await page.locator('#start-sound').getAttribute('aria-pressed'), 'false')
    await page.locator('#start').click()
    await page.getByRole('button', { name: 'Enable sound' }).waitFor()
    assert.equal(await page.locator('.modes [aria-pressed=true]').innerText(), 'Start')
    assert.equal(await page.evaluate(() => window.audio.contexts), 0)
    assert.deepEqual([...score], [], 'Loaded the score on a muted launch')
    await manual(page)
    await coldTour(page)
    await coldTour(page, 'mute')
    await coldTour(page, 'steer')
    assert.deepEqual(errors, [])
  } finally {
    await page.close()
  }
}
