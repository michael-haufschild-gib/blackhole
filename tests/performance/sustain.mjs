// Exercise the built application, including actual Auto resolution changes.
// Separate submitted frames, GPU completion and display callbacks.
// Run npm run build first. Use --tour for the full flight or set LEG_SECONDS for manual legs.
// --tour --speed=4 uses the HUD and returns to real time for the song.
import { FIRST_LIGHT } from '../../src/flight/descent.ts'
import { HORIZON } from '../../src/flight/tour.ts'
import { entrance, refrain } from '../../src/music/voice.ts'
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
const guided = options.includes('--tour')
const speed = Number(options.find(arg => arg.startsWith('--speed='))?.slice(8) ?? 1)
if (![1, 2, 4].includes(speed) || (!guided && speed !== 1)) throw Error('Use --tour with --speed=1, 2 or 4')
const journey = { firstLight: FIRST_LIGHT, arrival: entrance, end: entrance + refrain }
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
// modes and use the actual touch stick for the mobile turn.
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

async function enter(page, name, key) {
  if (phone && (name === 'tour' || name === 'free')) {
    await page.locator('button[data-mode=' + name + ']').tap()
    return
  }
  await page.keyboard.press(key)
  if (name !== 'wide') return
  // Retain a close gas-heavy pass independently of the tour's clock.
  await page.keyboard.press('c')
  await page.keyboard.press('c')
  assert.equal(await page.locator('#camera').getAttribute('aria-label'), 'Wide')
  await page.keyboard.down('w')
  try {
    await page.waitForFunction(() => Number(document.querySelector('#radius').textContent) < 9)
  } finally {
    await page.keyboard.up('w')
  }
}

function steering(direction, result) {
  const seconds = ms / 1000
  if (direction === 'ArrowRight') {
    assert.ok(result.orbit < -0.5 * seconds, 'Right look did not orbit in Start')
  } else if (direction === 'a') {
    // A and left stick rotate the pilot in place.
    assert.ok(result.yaw > 0.4 * seconds, 'Left turn did not reach submitted Free Flight frames')
    assert.ok(Math.abs(result.orbit) < 0.01, 'Turning at rest also moved the ship')
  }
}

async function leg(page, cycle, name, key, size, direction) {
  if (size) await page.setViewportSize(size)
  await enter(page, name, key)
  const release = direction && await steer(page, direction)
  const result = await page.evaluate(sample, { limit: ms })
  if (release) await release()
  await verify(page, cycle, name, result)
  steering(direction, result)
}

async function verify(page, cycle, name, result) {
  console.log(JSON.stringify({ cycle, name, ...result }))
  assert.ok(result.submits > 0 && result.queue95 > 0, 'No rendered frames recorded in ' + name)
  if (phone || gl) assert.equal(result.tracing, 0, 'Unexpected Kerr tracing in ' + name)
  if (await page.locator('html[data-renderer=WebGPU]').count()) {
    assert.ok(result.queue95 <= 2, 'Excess GPU submissions waiting in ' + name)
  }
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
  console.log(JSON.stringify({ ...boot, isWebKit, phone, ms: guided ? undefined : ms }))
  if (!isWebKit || gl) assert.equal(boot.renderer, gl ? 'WebGL 2' : 'WebGPU')
  // Exercise native activation on each input path, including the
  // keyboard on headless WebKit with a scaled external display.
  if (phone) await page.locator('#start').tap()
  else if (isWebKit) await page.locator('#start').press('Enter')
  else await page.locator('#start').click()
  if (guided) await fullTour(page)
  else await drive(page)
}

// Wait for the actual performance clock. Auto can shorten the opening,
// and a slow display can stretch the trip beyond the written duration.
async function fullTour(page) {
  const button = page.locator('#playback-speed')
  for (let at = 1; at < speed; at *= 2) {
    if (phone) await button.tap()
    else await button.press('Enter')
  }
  assert.equal(await button.innerText(), speed + '×')
  const limit = 2000 * (HORIZON + journey.end)
  const result = await page.evaluate(sample, { limit, journey })
  await verify(page, 1, 'tour', { speed, ...result })
  assert.ok(result.elapsed >= journey.end, 'Tour stopped before the end of the refrain')
  assert.equal(await page.locator('body').getAttribute('data-descent'), 'arrival')
  assert.equal(await page.locator('#sound').getAttribute('aria-label'), 'Mute sound')
}

async function drive(page) {
  for (let i = 1; i <= rounds; i++) {
    await leg(page, i, 'start', 'r', viewport, 'ArrowRight')
    await leg(page, i, 'tour', '3')
    await leg(page, i, 'free', '2', phone ? landscape : null, 'a')
    await leg(page, i, 'wide', 'r')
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
