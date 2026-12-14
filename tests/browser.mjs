// Uses local Chrome via playwright-core. Run with npm run test:browser.
import { frameStats, testStart } from './performance/start.mjs'
import { testHandheld } from './handheld.mjs'
import { testAdaptiveLens } from './performance/lens.mjs'
import { createServer } from 'vite'
import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'

const modes = ['Start', 'Free Flight', 'Tour']
const cameras = ['Chase', 'Pilot', 'Wide']

async function selected(page, mode, camera) {
  await page.locator('.modes [aria-pressed=true]').filter({ hasText: mode }).waitFor()
  assert.deepEqual(await page.locator('.modes [aria-pressed=true]').allTextContents(), [mode])
  assert.deepEqual(await page.locator('#cameras [aria-pressed=true]').allTextContents(), [camera])
  assert.equal(await page.locator('#camera').getAttribute('aria-label'), camera)
}

async function cameraMenu(page) {
  await page.locator('#camera').focus()
  await page.keyboard.press('Enter')
  await page.locator('#cameras:modal').waitFor()
  assert.equal(await page.locator('#cameras :focus').textContent(), 'Chase')
  for (const key of ['1', '2', 'c']) await page.keyboard.press(key)
  await selected(page, 'Tour', 'Chase')
  await page.keyboard.press('Tab')
  await page.keyboard.press('Enter')
  await page.locator('#camera:focus[aria-expanded=false]').waitFor()
  await selected(page, 'Tour', 'Pilot')
  await page.keyboard.press('Enter')
  assert.equal(await page.locator('#cameras :focus').textContent(), 'Pilot')
  await page.keyboard.press('Escape')
  await page.locator('#camera:focus[aria-expanded=false]').waitFor()
}

async function navigation(page) {
  const options = page.locator('.modes button')
  assert.deepEqual(await options.allTextContents(), modes)
  assert.deepEqual(await options.evaluateAll(items => items.map(b => b.getAttribute('aria-keyshortcuts'))), ['1', '2', '3'])
  assert.deepEqual(await page.locator('#cameras button').allTextContents(), cameras)
  assert.equal(await page.locator('[aria-keyshortcuts="4"], [aria-keyshortcuts="5"]').count(), 0)
  await selected(page, 'Tour', 'Chase')
  for (const camera of ['Pilot', 'Wide', 'Chase']) {
    await page.keyboard.press('c')
    await selected(page, 'Tour', camera)
  }
  await cameraMenu(page)
  await page.keyboard.down('Shift')
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  await page.keyboard.press('Slash')
  await page.keyboard.up('Shift')
  await page.locator('#controls:modal').waitFor()
  assert.equal(await page.locator('#mode-name').textContent(), 'Tour')
  await page.keyboard.press('Escape')
  for (const [index, mode] of modes.entries()) {
    await page.keyboard.press(String(index + 1))
    await selected(page, mode, 'Pilot')
    for (const key of ['4', '5']) {
      await page.keyboard.press(key)
      await selected(page, mode, 'Pilot')
    }
    await page.keyboard.press('?')
    await page.locator('#controls:modal').waitFor()
    assert.equal(await page.locator('#mode-name').textContent(), mode)
    assert.doesNotMatch(await page.locator('#controls').innerText(), /disk surf|flyby|grand tour/i)
    assert.equal(await page.locator('#tour-controls').isVisible(), mode === 'Tour')
    await page.keyboard.press('Escape')
  }
  await page.keyboard.press('r')
  await selected(page, 'Start', 'Chase')
}

async function speedControl(page) {
  const button = page.locator('#pause + #playback-speed')
  const slider = page.getByRole('slider', { name: 'Time scale', includeHidden: true })
  assert.equal(await button.count(), 1, 'missing animation speed beside pause')
  assert.ok(await button.locator('svg').isVisible())
  for (const rate of [1, 2, 4]) {
    assert.equal(await button.innerText(), rate + '×')
    assert.equal(await slider.inputValue(), String(rate))
    const next = rate === 4 ? 1 : rate * 2
    assert.match(await button.getAttribute('aria-label'), new RegExp('speed.*' + rate + '×.*' + next + '×', 'i'))
    if (rate === 2) await button.press('Enter')
    else await button.click()
  }
  assert.equal(await button.innerText(), '1×')
  assert.ok(await page.getByRole('button', { name: 'Resume', exact: true }).isVisible())
  await page.locator('#settings-button').click()
  await slider.press('ArrowRight')
  assert.equal(await button.innerText(), '1.1×')
  await page.keyboard.press('Escape')
  await button.click()
  assert.equal(await slider.inputValue(), '2')
  await page.locator('#settings-button').click()
  await slider.press('End')
  assert.equal(await button.innerText(), '4×')
  await page.locator('#reset-settings').click()
  assert.equal(await button.innerText(), '1×')
  await page.keyboard.press('Escape')
  await selected(page, 'Tour', 'Chase')
}

async function pauseAndResume(page) {
  await page.keyboard.press('Space')
  await page.getByRole('button', { name: 'Resume', exact: true }).waitFor()
  await speedControl(page)
  await page.keyboard.press('c')
  await selected(page, 'Tour', 'Pilot')
  const still = await page.evaluate(frameStats, true)
  await page.waitForTimeout(300)
  assert.deepEqual(await page.evaluate(frameStats, true), still, 'paused view is stable')
  await page.keyboard.press('Space')
  await page.keyboard.press('h')
  assert.ok(await page.locator('#hud').evaluate(node => node.inert))
  await page.setViewportSize({ width: 2000, height: 800 })
  await page.keyboard.press('h')
  assert.equal(await page.locator('#hud').evaluate(node => node.inert), false)
  await page.mouse.wheel(0, 75)
  await selected(page, 'Free Flight', 'Pilot')
}

const vite = await createServer({ server: { host: '127.0.0.1', port: 5199 }, logLevel: 'error' })
await vite.listen()
const errors = []
let browser
try {
  browser = await chromium.launch(
    process.env.CHROME_BIN ? { executablePath: process.env.CHROME_BIN } : { channel: 'chrome' },
  )
  const baseURL = vite.resolvedUrls.local[0]
  const page = await browser.newPage({ baseURL, viewport: { width: 1440, height: 900 } })
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error' || /validation|WebGPU initialization failed/i.test(m.text()))
      errors.push(m.location().url + ' ' + m.text())
  })
  async function open(url, renderer) {
    await page.goto(url)
    await page.waitForSelector('html[data-renderer]')
    await page.waitForSelector('#boot', { state: 'detached', timeout: 10000 })
    assert.equal(await page.locator('html').getAttribute('data-renderer'), renderer)
    if (url === '/' || url === '/?view=tour') {
      const guide = await page.locator('#guide').innerText()
      assert.doesNotMatch(guide, /guided tour|steer/i)
      assert.match(guide, /WASD\s+to take over/)
      assert.equal(await page.locator('#desktop-tip kbd').innerText(), 'WASD')
      assert.equal(await page.locator('#radius').textContent(), '48.0')
    }
    await page.locator('#start').click()
  }
  async function waitForRadius(max) {
    await page.waitForFunction((max) => Number(document.querySelector('#radius').textContent) <= max, max)
  }
  await open('/', 'WebGPU')
  await navigation(page)
  await open('/?view=start', 'WebGPU')
  await selected(page, 'Start', 'Chase')
  const fps = await page.evaluate(async () => {
    const start = performance.now()
    let n = 0
    while (performance.now() - start < 1600) {
      await new Promise(requestAnimationFrame)
      n++
    }
    return Math.round((n * 1000) / (performance.now() - start))
  })
  console.log('Chrome at 1440×900, Start frames/s', fps)
  await page.mouse.move(350, 400)
  await page.mouse.down()
  // Drive through the same nearly horizontal viewing angle as a real
  // mouse drag. Check the stable shadow mathematically in flight.test.ts.
  await page.mouse.move(710, 329, { steps: 18 })
  await page.mouse.up()
  await page.waitForTimeout(320)
  await page.mouse.wheel(0, 600)
  await page.waitForFunction(() => Number(document.querySelector('#radius').textContent) > 52)
  await page.keyboard.press('r')
  await page.locator('#radius').filter({ hasText: '48.0' }).waitFor()
  for (const distance of [29, 17, 8.9]) {
    await page.mouse.wheel(0, -600)
    await waitForRadius(distance)
  }
  await page.locator('[data-mode="free"][aria-pressed]').click()
  await selected(page, 'Free Flight', 'Chase')
  await page.keyboard.down('w')
  await waitForRadius(7.4)
  await page.keyboard.up('w')
  await page.mouse.move(400, 200)
  await page.mouse.down()
  await page.mouse.move(570, 315, { steps: 6 })
  await page.mouse.up()
  await page.keyboard.press('3')
  await selected(page, 'Tour', 'Chase')
  await pauseAndResume(page)
  await open('/?view=tour', 'WebGPU')
  await selected(page, 'Tour', 'Chase')
  await page.keyboard.down('w')
  await selected(page, 'Free Flight', 'Chase')
  await page.keyboard.up('w')
  await page.keyboard.press('r')
  await page.setViewportSize({ width: 390, height: 844 })
  await page.waitForTimeout(500)
  await page.locator('#help').click()
  await page.locator('#controls[open]').waitFor()
  await page.keyboard.press('Escape')
  await page.locator('#settings-button').click()
  await page.locator('#quality button').last().click()
  await page.locator('#renderer').filter({ hasText: 'WebGPU' }).waitFor()
  const defaults = { Exposure: 35, Bloom: 170, 'Disk light': 130, Stars: 150, 'Doppler color': 100 }
  async function checkDefaults() {
    for (const [name, percent] of Object.entries(defaults)) {
      const slider = page.getByRole('slider', { name, exact: true })
      assert.equal(await slider.inputValue(), String(percent / 100), name)
      assert.equal(await slider.getAttribute('aria-valuetext'), percent + '%', name)
    }
  }
  const spin = page.getByRole('slider', { name: 'Black hole spin' })
  assert.equal(await spin.inputValue(), '0.6')
  await checkDefaults()
  await spin.press('Home')
  assert.equal(await spin.inputValue(), '0')
  await spin.press('End')
  assert.equal(await spin.inputValue(), '0.999')
  for (const name of Object.keys(defaults)) {
    const slider = page.getByRole('slider', { name, exact: true })
    await slider.press('Home')
    assert.equal(await slider.inputValue(), name === 'Exposure' ? '0.25' : '0', name)
  }
  const doppler = page.getByRole('slider', { name: 'Doppler color' })
  await doppler.press('End')
  assert.equal(await doppler.inputValue(), '1')
  await doppler.press('ArrowLeft')
  assert.equal(await doppler.inputValue(), '0.95')
  await page.locator('#reset-settings').click()
  assert.equal(await spin.inputValue(), '0.6')
  await checkDefaults()
  await page.keyboard.press('Escape')
  await page.setViewportSize({ width: 1024, height: 768 })
  await open('/?gl', 'WebGL 2')
  await selected(page, 'Tour', 'Chase')

  // Isolate material motion by pinning every other uniform, including
  // camera, exposure, bloom, grain and light sources.
  await page.route('**/material-test', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: '<!doctype html><link rel="icon" href="data:,"><title>Material test</title>',
    }),
  )
  await page.goto('/material-test')
  const result = await page.evaluate(async () => {
    const [{ fixedPose }, { loadAssets }, { createGPU }, { testSurf, resizeWithVolume }] = await Promise.all([
      import('/tests/optics/poses.mjs'),
      import('/src/renderer.ts'),
      import('/src/gpu.ts'),
      import('/tests/surf.mjs'),
    ])
    const assets = await loadAssets()
    const image = document.createElement('canvas')
    const scratch = document.createElement('canvas')
    const w = 960,
      h = 540
    image.width = scratch.width = w
    image.height = scratch.height = h
    const draw = scratch.getContext('2d', { willReadFrequently: true })
    const gpu = await createGPU(image, assets, () => {
      throw Error('Lost WebGPU device')
    })
    const readVolume = resizeWithVolume(gpu, image)
    const data = fixedPose('tilted', 0, w, h)
    const capture = (clock, frame = data) => {
      frame[23] = clock
      gpu.draw(frame, null)
      draw.drawImage(image, 0, 0)
      return draw.getImageData(0, 0, w, h).data
    }
    function difference(a, b) {
      let changed = 0,
        sum = 0,
        peak = 0
      for (let i = 0; i < a.length; i += 4) {
        const d = Math.abs(a[i] - b[i])
        if (d > 5) changed++
        sum += d
        peak = Math.max(d, peak)
      }
      return { changed, mean: sum / (w * h), peak }
    }
    const a = capture(1)
    const same = difference(a, capture(1))
    for (let i = 1; i < 18; i++) {
      data[23] = 1 + i / 30
      gpu.draw(data, null)
    }
    const moving = difference(a, capture(1.6))
    const boundary = difference(capture(5.19999), capture(5.20001))
    // Exactly edge-on. Measure the projected thickness perpendicular to
    // the disk, halfway across the shadow, away from the photon ring.
    data.set([0, 0, 19.65], 0)
    data.set([1, 0, 0], 4)
    data.set([0, 1, 0], 8)
    data.set([0, 0, -1], 12)
    const edge = capture(2)
    let band = 0
    for (let y = h / 2 - 65; y < h / 2 + 65; y++) {
      let sum = 0
      for (let x = w / 2 - 28; x < w / 2 + 28; x++) sum += edge[4 * (x + w * y)]
      if (sum / 56 > 105) band++
    }
    // Compare the same gas parcels at the same time. A screen-space
    // gradient would fail when we turn the camera upside down.
    function colorShift() {
      const strength = data[22]
      data[22] = 0
      const neutral = capture(2)
      data[22] = strength
      const colored = capture(2)
      const changes = [0, 0]
      const counts = [0, 0]
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const i = 4 * (x + w * y)
          if (neutral[i] < 90 || neutral[i] > 246) continue
          const side = Number(x >= w / 2)
          changes[side] += colored[i + 2] - neutral[i + 2] - (colored[i] - neutral[i])
          counts[side]++
        }
      }
      return changes.map((d, i) => d / counts[i])
    }
    const shift = colorShift()
    data[4] = data[9] = -1
    const rolled = colorShift()

    // Aim a stationary pilot camera down through the outer gas. Only
    // advance the material clock. Check both overlapping advection cycles
    // at their resets, where an unblended field would jump.
    data.set([0, 0.38, 9.2], 0)
    data.set([1, 0, 0], 4)
    data.set([0, 0, -1], 8)
    data.set([0, -1, 0], 12)
    const outer = [3.35, 4.2, 6.7, 7, 8.4, 14].map((t) => {
      const start = capture(t - 0.10001)
      for (let j = 1; j < 6; j++) {
        data[23] = t - 0.10001 + j / 60
        gpu.draw(data, null)
      }
      const before = capture(t - 0.00001)
      const after = capture(t + 0.00001)
      return { t, travel: difference(start, before).mean, reset: difference(before, after).mean }
    })
    const lowPass = await testSurf(w, h, capture, readVolume)
    return { same, moving, boundary, band, shift, rolled, outer, lowPass }
  })
  console.log('Fixed camera, pixel differences', result)
  assert.equal(result.same.changed, 0)
  assert.ok(result.moving.changed > 2000)
  assert.ok(result.boundary.mean < result.moving.mean * 0.1)
  assert.ok(result.band >= 14, 'edge-on plasma has visible thickness')
  assert.ok(result.shift[0] > 1 && result.shift[1] < -1, 'approaching gas blueshifts, receding gas reddens')
  assert.ok(result.rolled[0] < -1 && result.rolled[1] > 1, 'color shift tracks the gas through a roll')
  for (const { t, travel, reset } of result.outer) {
    assert.ok(travel > 1, `Outer gas moves with a fixed camera at ${t}s`)
    assert.ok(reset < travel * 0.1, `Outer gas stays continuous across ${t}s`)
  }
  assert.ok(result.lowPass.contrastRatio > 0.53, 'Low pass lost detail along the flow')
  assert.ok(result.lowPass.parallax > 7, 'Foreground lost depth under camera translation')
  assert.ok(result.lowPass.maxTransmission < 0.01, 'Midplane leaked the lower lensed arc')
  assert.deepEqual(errors, [])
  await page.close()
  await testStart(browser, baseURL)
  await testHandheld(browser, baseURL)
  await testAdaptiveLens(browser, baseURL)
} finally {
  await browser?.close()
  await vite.close()
}
