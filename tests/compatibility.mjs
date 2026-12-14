// After npm run build, run node tests/compatibility.mjs [--webkit-default].
// Use local Chrome or CHROME_BIN and a Playwright WebKit installation.
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { chromium, webkit } from 'playwright-core'
import { preview } from 'vite'
import { restrictGL } from './flight/rgba8.mjs'
import { frameStats } from './performance/start.mjs'

const portrait = { width: 390, height: 844 }
const landscape = { width: 844, height: 390 }

// The failure has to occur after compiling real pipelines but before claiming
// the canvas. Reporting a missing adapter would skip that entire path.
function rejectValidation() {
  const pop = GPUDevice.prototype.popErrorScope
  GPUDevice.prototype.popErrorScope = async function () {
    const error = await pop.call(this)
    if (error) return error
    const injected = new GPUValidationError('Compatibility test: rejected pipeline')
    window.injectedValidationFailure = true
    return injected
  }
}

function rejectConfigure() {
  GPUCanvasContext.prototype.configure = function () {
    window.claimed = this.canvas.id
    throw new Error('Compatibility test: canvas configuration failed')
  }
}

async function open(page, scenario, errors) {
  let moduleFailed = false
  if (scenario.rejectImport) {
    await page.route('**/assets/gpu-*.js', route => {
      moduleFailed = true
      return route.fulfill({ contentType: 'text/javascript', body: 'throw Error("GPU module unavailable")' })
    }, { times: 1 })
  }
  if (scenario.init) await page.addInitScript(scenario.init)
  await page.goto(scenario.url)
  await page.waitForFunction(() => document.documentElement.dataset.renderer || document.querySelector('#boot.error'))
  assert.deepEqual(errors, [], `${scenario.name} startup`)
  if (scenario.rejectImport) assert.ok(moduleFailed, 'WebGPU module should be requested first')
  if (scenario.init === rejectConfigure) assert.equal(await page.evaluate(() => window.claimed), 'space')
  const renderer = await page.locator('html').getAttribute('data-renderer')
  if (scenario.automatic) assert.ok(['WebGL 2', 'WebGPU'].includes(renderer))
  else assert.equal(renderer, 'WebGL 2')
  await page.locator('#boot').waitFor({ state: 'detached' })
  await page.evaluate(() => document.fonts.ready)
  await page.locator('#start').tap()
  await page.getByRole('button', { name: 'Mute sound' }).waitFor()
  assert.equal(await page.locator('.modes [aria-pressed=true]').textContent(), 'Tour')
  assert.equal(await page.locator('#camera').getAttribute('aria-label'), 'Chase')
  const solver = await page.evaluate(() => performance.getEntriesByType('resource')
    .find(entry => /\/kerr-[^/]+\.js$/i.test(new URL(entry.name).pathname))?.name)
  assert.equal(solver, undefined, 'Touch-first browsers should not download the optional tracer')
  const maps = await page.evaluate(() => performance.getEntriesByType('resource')
    .map(entry => new URL(entry.name).pathname)
    .filter(path => /\.(webp|bin)$/.test(path)).sort())
  assert.deepEqual(maps, ['/compact/sky.webp', '/compact/strands.webp', '/compact/vapor.bin'],
    'Touch-first browsers should load only the compact sky and plasma')
  if (scenario.init === restrictGL) {
    const blocked = await page.evaluate(() => [...new Set(window.blockedExtensions)].sort())
    assert.deepEqual(blocked, ['EXT_color_buffer_float', 'EXT_color_buffer_half_float'])
  }
  if (scenario.init === rejectValidation) {
    assert.equal(await page.evaluate(() => window.injectedValidationFailure), true,
      'Expected a real WebGPU device to reach the validation scope')
  }
  return renderer
}

async function checkFrame(page, size) {
  await page.locator('#hide').tap()
  await page.waitForFunction(() => getComputedStyle(document.querySelector('#hud')).opacity === '0')
  const stats = await page.evaluate(frameStats)
  assert.ok(stats.shadows > 100 && stats.highlights > 100, `Blank or flat scene: ${JSON.stringify(stats)}`)
  await page.touchscreen.tap(size.width / 2, size.height / 2)
  await page.waitForFunction(() => getComputedStyle(document.querySelector('#hud')).opacity === '1')
  return stats
}

function unreadableButtons() {
  function problem(button) {
    const box = button.getBoundingClientRect()
    if (box.left < 0 || box.top < 0 || box.right > innerWidth || box.bottom > innerHeight) return 'clipped'
    if (button.offsetWidth < 44 || button.offsetHeight < 44) return 'undersized'
    if (button.scrollWidth > button.clientWidth + 1) return 'label truncated'
    if (!button.getAttribute('aria-label') && !button.innerText.trim()) return 'unnamed'
    return ''
  }
  return Array.from(document.querySelectorAll('#hud button')).flatMap((button) => {
    if (!button.getClientRects().length) return []
    const issue = problem(button)
    return issue ? [(button.id || button.innerText) + ' ' + issue] : []
  })
}

// Record the pressed state inside the native touch event. A tap can begin and
// end before Playwright has a chance to poll classes in the next frame.
function observeTouches() {
  const pad = document.querySelector('#flight-pad')
  window.pressed = []
  pad.addEventListener('pointerdown', (event) => {
    if (event.pointerType !== 'touch') return
    const target = event.target.closest('#stick, button')
    const held = target.id === 'stick'
      ? target.querySelector('i').style.transform
      : target.classList.contains('active')
    if (held) window.pressed.push(target.id)
  })
}

async function testPad(page) {
  const button = page.locator('button[data-mode="free"]')
  await button.tap()
  assert.equal(await button.getAttribute('aria-pressed'), 'true')
  assert.deepEqual(await page.evaluate(unreadableButtons), [])
  await page.evaluate(() => { window.pressed = [] })
  await page.locator('#stick').tap({ position: { x: 39, y: 10 } })
  for (const id of ['ascend', 'descend', 'boost']) await page.locator('#' + id).tap()
  assert.deepEqual(await page.evaluate(() => window.pressed), ['stick', 'ascend', 'descend', 'boost'])
  assert.equal(await page.locator('#flight-pad button.active').count(), 0)
  assert.equal(await page.locator('#stick i').evaluate((knob) => knob.style.transform), '')
  await page.locator('button[data-mode="start"]').tap()
  assert.ok(await page.locator('#stick').isHidden())
}

async function testSettings(page, renderer) {
  await page.locator('#pause').tap()
  await page.getByRole('button', { name: 'Resume', exact: true }).waitFor()
  await page.locator('#settings-button').tap()
  await page.locator('#renderer').filter({ hasText: renderer }).waitFor()
  assert.match(await page.locator('#renderer').textContent(), /Kerr shadow/)
  const quality = page.getByRole('button', { name: 'Performance', exact: true })
  await quality.tap()
  assert.equal(await quality.getAttribute('aria-pressed'), 'true')
  await page.locator('#reset-settings').tap()
  assert.equal(await quality.getAttribute('aria-pressed'), 'false')
  await page.locator('#settings header button').tap()
  await page.locator('#pause').tap()
  await page.locator('#camera').tap()
  await page.locator('button[data-camera="Wide"]').tap()
  assert.equal(await page.locator('#camera').getAttribute('aria-label'), 'Wide')
  await page.locator('button[data-mode="tour"]').tap()
  assert.equal(await page.locator('#camera').getAttribute('aria-label'), 'Wide')
  assert.ok(await page.locator('#stick').isHidden())
}

async function exercise(page, renderer) {
  const frames = []
  await page.evaluate(observeTouches)
  for (const size of [portrait, landscape]) {
    await page.setViewportSize(size)
    await page.waitForFunction(({ width, height }) => {
      const canvas = document.querySelector('#space')
      return canvas.clientWidth === width && canvas.clientHeight === height &&
        Math.abs(canvas.width / canvas.height - width / height) < 0.02
    }, size)
    const pixels = await page.locator('#space').evaluate(canvas => canvas.width * canvas.height)
    assert.ok(pixels <= 810_000, `Touch Auto pixel budget exceeded at ${size.width}×${size.height}: ${pixels}`)
    frames.push(await checkFrame(page, size))
    await testPad(page)
  }
  await testSettings(page, renderer)
  if (renderer === 'WebGL 2') {
    const error = await page.locator('#space').evaluate((canvas) => canvas.getContext('webgl2').getError())
    assert.equal(error, 0, 'unexpected WebGL error')
  }
  return frames
}

async function testScenario(browser, baseURL, scenario) {
  const page = await browser.newPage({
    baseURL, viewport: portrait, isMobile: true, hasTouch: true, deviceScaleFactor: 3,
    reducedMotion: 'no-preference',
  })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text())
  })
  try {
    const renderer = await open(page, scenario, errors)
    const frames = await exercise(page, renderer)
    assert.deepEqual(errors, [])
    console.log(JSON.stringify({ scenario: scenario.name, renderer, frames }))
  } catch (error) {
    console.error(scenario.name, errors)
    throw error
  } finally {
    await page.close()
  }
}

function chromeOptions() {
  if (process.env.CHROME_BIN) return { executablePath: process.env.CHROME_BIN }
  if (process.env.PLAYWRIGHT_BROWSERS_PATH && existsSync(chromium.executablePath())) {
    return { executablePath: chromium.executablePath() }
  }
  return { channel: 'chrome' }
}

async function run(baseURL) {
  const chrome = await chromium.launch(chromeOptions())
  try {
    await testScenario(chrome, baseURL, { name: 'Chromium RGBA8', url: '/', init: restrictGL })
    await testScenario(chrome, baseURL, { name: 'Chromium validation fallback', url: '/', init: rejectValidation })
    await testScenario(chrome, baseURL, { name: 'Chromium import fallback', url: '/', rejectImport: true })
    await testScenario(chrome, baseURL, { name: 'Chromium canvas fallback', url: '/', init: rejectConfigure })
  } finally {
    await chrome.close()
  }
  const safari = await webkit.launch()
  try {
    await testScenario(safari, baseURL, { name: 'WebKit forced GL', url: '/?gl' })
    if (process.argv.includes('--webkit-default')) {
      await testScenario(safari, baseURL, { name: 'WebKit default', url: '/', automatic: true })
    }
  } finally {
    await safari.close()
  }
}

const server = await preview({ preview: { host: '127.0.0.1', port: 0 }, logLevel: 'error' })
try {
  await run(server.resolvedUrls.local[0])
} finally {
  await server.close()
}
