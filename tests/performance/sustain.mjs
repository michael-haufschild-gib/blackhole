// Exercise the built application, including actual Auto resolution changes.
// Separate submitted frames, GPU completion and display callbacks.
// Run npm run build first. Set LEG_SECONDS for long runs.
import { sample, watchFrames } from './telemetry.mjs'
import { chromium, webkit } from 'playwright-core'
import { preview } from 'vite'
import { resolve } from 'node:path'
import { strict as assert } from 'node:assert'
const options = process.argv.slice(2)
const isWebKit = options.includes('--webkit')
const retina = options.includes('--retina')
const phone = options.includes('--phone')
const gl = options.includes('--gl')
const rounds = Number(process.env.CYCLES || 1)
const ms = 1000 * Number(process.env.LEG_SECONDS || 15)
const portrait = { width: 390, height: 844 }
const landscape = { width: 844, height: 390 }
const desktop = { width: 1440, height: 900 }
const viewport = phone ? portrait : desktop
const root = resolve(process.env.PROFILE_ROOT || '.')
const server = await preview({ root, preview: { host: '127.0.0.1', port: 5218 }, logLevel: 'error' })
const errors = []
let browser

function install() {
  // Observe first draw before the short opacity transition is complete.
  const observe = new MutationObserver(() => {
    if (!document.querySelector('#boot.done')) return
    window.firstDraw = performance.now()
    observe.disconnect()
  })
  observe.observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ['class'] })
}

// A reset clears all held controls. Engage the pilot only after changing
// modes and use the actual touch stick for the mobile strafe.
async function touchStick(page) {
  const session = await page.context().newCDPSession(page)
  const stick = page.locator('#stick')
  await stick.waitFor({ state: 'visible' })
  const { x, y, width, height } = await stick.boundingBox()
  const press = { x: x + width / 2 - 26, y: y + height / 2 }
  await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [press] })
  return async () => {
    await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    await session.detach()
  }
}

async function steer(page, direction) {
  if (phone && !isWebKit && direction === 'a') return touchStick(page)
  await page.keyboard.down(direction)
  return () => page.keyboard.up(direction)
}

async function leg(page, cycle, name, key, size, direction) {
  if (size) await page.setViewportSize(size)
  if (phone && (name === 'surf' || name === 'free'))
    await page.locator('button[data-mode=' + name + ']').tap()
  else await page.keyboard.press(key)
  const release = direction && await steer(page, direction)
  const result = await page.evaluate(sample, ms)
  if (release) await release()
  console.log(JSON.stringify({ cycle, name, ...result }))
  assert.ok(result.submits > 0 && result.queue95 > 0, 'No rendered frames recorded in ' + name)
  if (phone || gl) assert.equal(result.tracing, 0, 'Unexpected Kerr tracing in ' + name)
  if (await page.locator('html[data-renderer=WebGPU]').count()) {
    assert.ok(result.queue95 <= 2, 'Excess GPU submissions waiting in ' + name)
  }
  if (direction) assert.ok(result.turn < 0, 'Steering did not reach submitted frames in ' + name)
  assert.deepEqual(errors, [])
  assert.equal(await page.locator('#boot.error').count(), 0)
}

async function exercise(page) {
  await page.addInitScript(install)
  await page.addInitScript(watchFrames)
  page.on('pageerror', e => errors.push(e.message))
  page.on('console', m => {
    if (m.type() === 'error' || /validation error/i.test(m.text())) errors.push(m.text())
  })
  await page.goto(server.resolvedUrls.local[0] + (gl ? '?gl' : ''))
  await page.waitForFunction(() => window.firstDraw || document.querySelector('#boot.error'))
  assert.deepEqual(errors, [])
  const boot = await page.evaluate(() => ({
    renderer: document.documentElement.dataset.renderer, dpr: devicePixelRatio,
    firstSubmission: window.firstDraw,
    bytes: performance.getEntriesByType('resource').reduce((s, r) => s + r.encodedBodySize, 0),
  }))
  console.log(JSON.stringify({ ...boot, isWebKit, phone, ms }))
  if (!isWebKit || gl) assert.equal(boot.renderer, gl ? 'WebGL 2' : 'WebGPU')
  await drive(page)
}

async function drive(page) {
  for (let i = 1; i <= rounds; i++) {
    await leg(page, i, 'orbit', 'r', viewport, 'ArrowRight')
    await leg(page, i, 'surf', '3')
    await leg(page, i, 'free', '2', phone ? landscape : null, 'a')
    await leg(page, i, 'flyby', '4')
  }
}

try {
  browser = isWebKit ? await webkit.launch() :
    await chromium.launch(process.env.CHROME_BIN ? { executablePath: process.env.CHROME_BIN } : { channel:'chrome' })
  await exercise(await browser.newPage({
    viewport, hasTouch:phone, isMobile:phone, deviceScaleFactor:phone ? 3 : retina ? 2 : 1,
  }))
} finally {
  await browser?.close()
  await server.close()
}
