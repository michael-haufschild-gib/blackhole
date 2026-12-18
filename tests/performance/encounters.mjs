// Advance only the app's animation timestamps. Playback, pause, input,
// WebGPU submissions, WebGL calls and the Web Audio clock are real.
import assert from 'node:assert/strict'
import { watchFrames } from './telemetry.mjs'
import { vaultUploads } from '../../src/render/vault.ts'
import { ARRIVAL, CROSSING, FLIGHT_STEP, REFOCUS } from '../../src/flight/descent.ts'
import { uniformFloats } from '../../src/render/inspiral.ts'
import { count, offset } from '../../src/knuffi/joints.ts'

function instrument({ starSize, poseSize, arrival, vaultUploads }) {
  const next = window.requestAnimationFrame.bind(window)
  let now = 0, last = -1
  window.step = 1000 / 60
  window.requestAnimationFrame = fn => next(stamp => {
    if (last !== stamp) now += window.step
    last = stamp
    fn(now)
  })
  window.counter = { exterior: 0, interior: 0, stars: 0, poses: 0 }
  function observe(data) {
    if (!(data instanceof Float32Array)) return
    const count = window.counter
    if (data.length === poseSize) {
      count.poses++
      count.cue = data[18]
    } else if (data.length === starSize) {
      count.stars++
      count.star = data[0]
    } else if (data.length === 172) {
      count.exterior++
    } else if (vaultUploads.includes(data.length) && data[32] < 0) {
      count.interior++
      count.delta = data[3] - count.elapsed
      count.elapsed = data[3]
      count.heading = data[14]
      count.jaw = data[24]
      count.pan = data[20]
      if (data[3] > arrival) {
        count.singing ||= data[24] > 0.53
        count.breathing ||= data[24] < 0.2
      }
    }
  }
  function watch(api, method) {
    const original = api[method]
    api[method] = function (buffer, offset, data, ...rest) {
      observe(data)
      return original.call(this, buffer, offset, data, ...rest)
    }
  }
  if (window.GPUQueue) watch(GPUQueue.prototype, 'writeBuffer')
  watch(WebGL2RenderingContext.prototype, 'bufferSubData')
}

async function checkStar(page) {
  const button = page.getByRole('button', { name: 'Respawn star' })
  await button.waitFor()
  await page.waitForFunction(() => window.counter.star > 1)
  await page.keyboard.press('Space')
  await button.click()
  await page.getByText('Star queued for resume').waitFor()
  await page.keyboard.press('Space')
  await page.waitForFunction(() => window.counter.star < 0.5)
  await page.waitForFunction(() => window.counter.star > 0.75)
  await button.click()
  await page.waitForFunction(() => window.counter.star < 0.5)
  await page.keyboard.press('r')
  await page.keyboard.press('2')
  await page.keyboard.down('w')
}

// Sample computed HUD styles at the handoff itself. Canvas readbacks
// alone cannot detect the overlay lifting off a bright lens.
async function handoff(page, phone) {
  if (!phone) {
    await page.mouse.move(480, 300)
    await page.mouse.down()
  }
  await page.evaluate(step => {
    const camera = document.querySelector('#camera')
    camera.focus()
    const watch = new MutationObserver(() => {
      watch.disconnect()
      const shade = getComputedStyle(document.querySelector('#hud'), '::before')
      window.handoff = {
        shade: +shade.opacity,
        fading: parseFloat(shade.transitionDuration) > 0,
        footer: +getComputedStyle(document.querySelector('.bottom')).opacity,
        actions: +getComputedStyle(document.querySelector('#fall-controls')).opacity,
        focus: document.activeElement.id,
        inert: !!camera.closest('[inert]'),
        drag: document.querySelector('#space').classList.contains('dragging'),
      }
    })
    watch.observe(document.body, { attributes: true, attributeFilter: ['data-descent'] })
    window.step = step
  }, FLIGHT_STEP * 1000)
  await page.waitForFunction(() => window.handoff)
  if (!phone) await page.mouse.up()
  const state = await page.evaluate(() => window.handoff)
  assert.equal(state.fading, !phone)
  assert.equal(state.actions, 0, 'descent buttons flashed over the fading mode selector')
  assert.ok(state.inert && !state.drag, 'release exterior steering on entry')
  const motion = phone ? 0 : 1
  assert.ok(Math.abs(motion - state.shade) < 0.1 && Math.abs(motion - state.footer) < 0.1)
  await darkness(page, phone)
  assert.equal(state.focus, 'space')
}

// Keep the last exterior focus and park the cursor on an action. Both
// can outlive the fade. A first tap must reveal controls safely, even
// when it lands exactly where the reset button would be.
async function darkness(page, phone) {
  const box = await page.locator('#restart').boundingBox()
  const x = box.x + box.width / 2, y = box.y + box.height / 2
  if (!phone) await page.mouse.move(x, y)
  await page.waitForFunction(t => window.counter.elapsed > t, CROSSING + 0.12)
  const dark = await page.evaluate(([x, y]) => ({
    opacity: +getComputedStyle(document.querySelector('#hud')).opacity,
    hit: document.elementFromPoint(x, y)?.id,
    elapsed: window.counter.elapsed,
  }), [x, y])
  assert.ok(dark.elapsed < 6)
  assert.equal(dark.opacity, 0, 'old focus or hover kept the HUD lit')
  assert.equal(dark.hit, 'space', 'invisible controls intercepted the first tap')
  if (phone) await page.touchscreen.tap(x, y)
  else await page.keyboard.press('Tab')
  await page.waitForFunction(() => +getComputedStyle(document.querySelector('#hud')).opacity === 1)
  assert.ok(await page.locator('body[data-descent] #restart').isVisible())
  assert.equal(await page.locator('#turn, [aria-keyshortcuts="B"]').count(), 0)
  await page.waitForFunction(() => getComputedStyle(document.querySelector('#fall-controls')).opacity === '1')
  if (!phone) assert.equal(await page.locator('#hud button:focus-visible').count(), 1)
}

async function inside(page) {
  const count = () => page.evaluate(() => window.counter)
  await page.waitForFunction(t => window.counter.elapsed > t, CROSSING + 0.15)
  await page.waitForSelector('body[data-descent="inside"]')
  const entry = await count()
  assert.ok(entry.exterior > 0)
  assert.ok(entry.heading < -0.99)
  await page.keyboard.up('w')
  await page.keyboard.press('b')
  await page.waitForFunction(t => window.counter.elapsed > t + 1, entry.elapsed)
  assert.ok((await count()).heading < -0.99, 'B turned the camera')
  const { width, height } = page.viewportSize()
  await page.mouse.move(width / 4, height / 2)
  await page.mouse.down()
  await page.mouse.move(width * 0.75, height / 3)
  await page.mouse.up()
  await page.keyboard.down('ArrowRight')
  await page.keyboard.down('s')
  for (const key of ['1', '3', '4', '5', 'c']) await page.keyboard.press(key)
  await page.waitForFunction(t => window.counter.elapsed > t + 1, (await count()).elapsed)
  await page.keyboard.up('ArrowRight')
  await page.keyboard.up('s')
  assert.ok((await count()).heading < -0.99, 'steering changed the guided view')
  assert.equal((await count()).exterior, entry.exterior, 'outside rendering resumed during the fall')
  await page.locator('#pause').click()
  await page.waitForTimeout(100)
  const frozen = (await count()).elapsed
  const speed = page.locator('#playback-speed')
  await speed.click()
  assert.equal(await speed.innerText(), '2×')
  await page.waitForTimeout(120)
  assert.equal((await count()).elapsed, frozen)
  await page.locator('#pause').click()
  for (const rate of [2, 4, 1]) {
    if (rate !== 2) await speed.click()
    await page.waitForFunction(step => Math.abs(window.counter.delta - step) < 0.00004, rate * FLIGHT_STEP)
  }
  // Each rendered frame advances one flight step. Allow 15 fps on slow GPUs.
  const refocused = REFOCUS + 0.4
  const timeout = Math.ceil(1000 * refocused / (15 * FLIGHT_STEP))
  await page.waitForFunction(t => window.counter.elapsed > t, refocused, { timeout })
  assert.ok(await speed.isHidden())
  await page.waitForSelector('body[data-descent="arrival"]')
  assert.equal(await page.locator('#hud').evaluate(hud => getComputedStyle(hud, '::before').opacity), '0')
  const landed = await count()
  assert.ok(landed.elapsed >= ARRIVAL)
  assert.ok(await speed.isHidden())
  assert.equal(landed.exterior, entry.exterior)
}

async function performanceAtCenter(page, phone) {
  const count = () => page.evaluate(() => window.counter)
  await page.evaluate(watchFrames)
  const before = await page.evaluate(() => {
    window.stageFrames = window.startTrace()
    return window.counter
  })
  await page.waitForFunction(() => window.counter.singing && window.counter.breathing)
  await page.waitForFunction(t => window.counter.elapsed > t + 2, before.elapsed)
  assert.equal(await page.locator('video, audio').count(), 0)
  assert.equal(await page.locator('#space').evaluate(canvas => getComputedStyle(canvas).opacity), '1')
  await page.locator('#sound').click()
  const action = phone ? 'Mute sound' : 'Enable sound'
  await page.getByRole('button', { name: action }).waitFor()
  await page.locator('#pause').click()
  await page.waitForTimeout(60)
  const still = await count()
  assert.equal(still.exterior, before.exterior, 'resumed exterior during song')
  assert.ok(still.interior > before.interior + 24, 'lost the stage after arrival')
  assert.equal(still.poses - before.poses, still.interior - before.interior, 'missing actor draw')
  assert.notEqual(still.cue, before.cue, 'singer must stay in the live scene')
  const submitted = await page.evaluate(() => window.stageFrames.at(-1)?.elapsed)
  assert.equal(submitted, still.elapsed, 'sustain lost the camera clock during the song')
  await page.waitForTimeout(180)
  assert.deepEqual(await count(), still, 'the song and pose must pause together')
  await page.locator('#pause').click()
  await page.waitForFunction(t => window.counter.elapsed > t + 0.3, still.elapsed)
  await page.keyboard.down('ArrowRight')
  await page.waitForFunction(t => window.counter.elapsed > t + 1, (await count()).elapsed)
  await page.keyboard.up('ArrowRight')
  assert.ok(Math.abs((await count()).pan) < 1.4, 'steered the stage camera outside its orbit')
  if (phone) await page.locator('#restart').click()
  else await page.keyboard.press('r')
  await page.waitForSelector('body:not([data-descent])')
  assert.ok(await page.locator('#camera').evaluate(button => !button.closest('[inert]')))
  assert.ok(await page.locator('#playback-speed').isVisible())
  await page.getByRole('button', { name: 'Start', exact: true }).waitFor()
  await page.waitForFunction(n => window.counter.exterior > n, still.exterior)
}

export async function encounters(browser, baseURL, phone) {
  const page = await browser.newPage({
    baseURL, hasTouch: phone, isMobile: phone, reducedMotion: phone ? 'reduce' : 'no-preference',
    viewport: phone ? { width: 390, height: 844 } : { width: 960, height: 600 },
  })
  const errors = [], downloads = []
  page.on('request', r => downloads.push(new URL(r.url()).pathname))
  page.on('pageerror', e => errors.push(e.message))
  page.on('console', m => {
    if (m.type() === 'error' || /validation error/i.test(m.text())) errors.push(m.text())
  })
  await page.addInitScript(instrument, {
    starSize: uniformFloats, poseSize: offset(count), arrival: ARRIVAL, vaultUploads,
  })
  try {
    await page.goto(phone ? '/?view=dive&gl' : '/?view=star')
    await page.locator('#boot').waitFor({ state: 'detached' })
    if (phone) await page.locator('#start-sound').tap()
    await page.locator('#start').click()
    assert.equal(await page.locator('#respawn').isHidden(), phone)
    assert.ok(!downloads.some(s => s.includes('/encore/')), 'downloaded the ending on startup')
    if (!phone) await checkStar(page)
    await handoff(page, phone)
    await inside(page)
    await performanceAtCenter(page, phone)
    assert.ok(!downloads.some(path => /\.(mp4|webm|mp3|ogg|wav|m4a|aac)$/.test(path)), 'downloaded media')
    if (phone) assert.ok(!downloads.some(s => s.includes('/tides.wgsl')), 'mobile loaded stellar shaders')
    assert.deepEqual(errors, [])
    console.log(phone ? 'Touch flight' : 'Keyboard flight', 'controls, suspension and live performance passed')
  } finally {
    await page.close()
  }
}
