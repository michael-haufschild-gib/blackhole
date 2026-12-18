import assert from 'node:assert/strict'
import { vaultUploads } from '../../src/render/vault.ts'
import { CROSSING, FULL_SHADOW } from '../../src/flight/descent.ts'

// Hold one real shader request. Reject the last pipeline, after the
// interior has been built, and count the actual camera submissions.
function monitor({ gl, failures, vaultUploads, synchronous }) {
  const status = window.passage = {
    attempts: [], exterior: 0, crossings: 0, interior: 0, progress: -1, hidden: 0,
  }
  const next = window.requestAnimationFrame.bind(window)
  let now = 0, last = -1
  window.step = failures === 2 ? 16 : 65
  window.requestAnimationFrame = fn => next(stamp => {
    if (last !== stamp) now += window.step
    last = stamp
    fn(now)
  })
  function compile() {
    status.attempts.push(status.progress)
    return status.attempts.length > failures
  }
  function lens(data) {
    const progress = -data[3]
    if (data[3] > 0 || Object.is(data[3], 0)) {
      status.exterior++
      status.progress = -1
      return
    }
    if (data[32] < 0 || progress < status.progress || progress > 1) throw Error('Invalid crossing')
    if (progress > 0 && progress > status.progress && data[23] <= status.disk) throw Error('Frozen disk')
    status.crossings++
    status.progress = progress
    status.disk = data[23]
  }
  function observe(data) {
    if (!(data instanceof Float32Array)) return
    if (data.length === 172) {
      lens(data)
    } else if (vaultUploads.includes(data.length) && data[32] < 0) {
      status.interior++
      status.first ??= data[3]
      status.elapsed = data[3]
      status.aspect = data[7]
      status.front = data[14]
    }
    if (document.hidden) status.hidden++
  }
  function watch(api, method) {
    const original = api[method]
    api[method] = function (buffer, offset, data, ...rest) {
      observe(data)
      return original.call(this, buffer, offset, data, ...rest)
    }
  }
  if (gl) {
    const api = WebGL2RenderingContext.prototype
    const { getProgramParameter, getExtension } = api
    if (synchronous) {
      api.getExtension = function (name) {
        return name === 'KHR_parallel_shader_compile' ? null : getExtension.call(this, name)
      }
    }
    api.getProgramParameter = function (program, flag) {
      if (flag === this.LINK_STATUS) {
        const shaders = this.getAttachedShaders(program)
        const singer = shaders.some(s => this.getShaderSource(s)?.includes('struct Singer'))
        if (singer && !compile()) return false
      }
      return getProgramParameter.call(this, program, flag)
    }
    watch(api, 'bufferSubData')
  } else {
    const api = GPUDevice.prototype
    const { createRenderPipelineAsync } = api
    api.createRenderPipelineAsync = function (info) {
      if (info.label === 'Mr Knuffi' && !compile()) return Promise.reject(Error('Injected singer failure'))
      return createRenderPipelineAsync.call(this, info)
    }
    watch(GPUQueue.prototype, 'writeBuffer')
  }
}

const count = page => page.evaluate(() => window.passage)

async function dark(page) {
  await page.waitForFunction(() => window.passage.progress === 1)
  const frame = await count(page)
  await page.waitForFunction(n => window.passage.crossings > n + 2, frame.crossings)
  const held = await count(page)
  assert.equal(held.progress, 1, 'left black before the passage was ready')
  assert.equal(held.interior, 0, 'drew an unprepared interior')
  assert.equal(held.exterior, frame.exterior, 'restarted the disk at the horizon')
}

async function fly(page) {
  await page.keyboard.press('2')
  await page.keyboard.down('Shift')
  await page.keyboard.down('w')
  await page.waitForFunction(() => window.passage.progress > 0)
  await page.keyboard.up('w')
  await page.keyboard.up('Shift')
}

async function paused(page, release) {
  await dark(page)
  await page.locator('#hud-notice').filter({ hasText: /loading.*passage/i }).waitFor({ timeout: 3000 })
  await page.locator('#pause').click()
  await page.keyboard.press('b')
  const before = await count(page)
  const { width, height } = page.viewportSize()
  await page.setViewportSize({ width: height, height: width })
  await page.waitForFunction(n => window.passage.crossings > n, before.crossings)
  release()
  await page.waitForFunction(() => window.passage.interior > 0, null, { timeout: 4000 })
  const still = await count(page)
  assert.equal(still.elapsed, CROSSING, 'the clock advanced under pause')
  assert.ok(Math.abs(still.aspect - height / width) < 0.01, 'lost the pending rotation')
  await page.locator('#pause').click()
  await page.waitForFunction(t => window.passage.elapsed > t, CROSSING + 1)
  const resumed = await count(page)
  assert.ok(resumed.front < -0.99, 'queued a turn during the paused crossing')
  assert.equal(resumed.exterior, before.exterior)
}

async function hide(page, hidden) {
  await page.evaluate(value => {
    Object.defineProperty(document, 'hidden', { value, configurable: true })
    document.dispatchEvent(new Event('visibilitychange'))
  }, hidden)
}

async function stale(page, release) {
  await dark(page)
  const before = await count(page)
  await page.keyboard.press('Escape')
  await page.locator('#restart').click()
  await page.waitForFunction(n => window.passage.exterior > n, before.exterior)
  await fly(page)
  await dark(page)
  await hide(page, true)
  const rejected = page.waitForEvent('console', msg => msg.text().includes('Descent unavailable'))
  release()
  await rejected
  assert.equal((await count(page)).hidden, 0)
  const silent = await page.locator('#hud-notice').isHidden()
  await hide(page, false)
  await page.waitForFunction(() => window.passage.interior > 2 || !document.body.dataset.descent)
  const recovered = await count(page)
  assert.ok(recovered.interior > 2, 'older flight failure reset the newer crossing')
  assert.ok(silent, 'consumed flight notice in a hidden tab')
  assert.deepEqual(recovered.attempts, [1, 1], 'one fresh attempt for this flight')
  assert.ok(recovered.first <= CROSSING + 0.066)
}

// A failed prewarm must leave the pilot in control. If a second attempt
// on entry also fails, return to Start and rearm the next approach.
async function rejected(page, release) {
  await page.waitForFunction(() => window.passage.exterior > 8)
  await page.evaluate(() => { window.step = 0 })
  const failed = page.waitForEvent('console', msg => msg.text().includes('Descent unavailable'))
  release()
  await failed
  const before = await count(page)
  await page.waitForFunction(n => window.passage.exterior > n + 2, before.exterior)
  assert.deepEqual((await count(page)).attempts, [-1], 'retried every frame during prewarm')
  await page.evaluate(() => { window.step = 65 })
  await page.locator('#hud-notice').filter({ hasText: /passage.*reset/i }).waitFor()
  await page.waitForSelector('body[data-mode="start"]:not([data-descent])')
  assert.equal((await count(page)).attempts.length, 2)
  await fly(page)
  await page.waitForFunction(() => window.passage.interior > 2)
  const after = await count(page)
  assert.equal(after.attempts.length, 3)
  assert.equal(after.attempts[2], -1, 'did not prewarm on the next powered approach')
  assert.ok(after.first <= CROSSING + 0.066)
}

// Without parallel linking a driver can block the whole display.
async function blocking(page, release) {
  await page.waitForFunction(() => window.passage.exterior > 8)
  release()
  await page.waitForFunction(() => window.passage.interior > 2)
  const { attempts, first } = await count(page)
  assert.equal(attempts.length, 1)
  assert.ok(attempts[0] >= -FULL_SHADOW, 'blocking link interrupted visible motion')
  assert.ok(first <= CROSSING + 0.066)
}

async function exercise(browser, baseURL, gl, failures, check) {
  const page = await browser.newPage({
    baseURL, hasTouch: gl, isMobile: gl, reducedMotion: 'no-preference',
    viewport: gl ? { width: 390, height: 844 } : { width: 800, height: 500 },
  })
  const errors = [], requests = []
  page.setDefaultTimeout(10000)
  page.on('request', r => requests.push(new URL(r.url()).pathname))
  page.on('pageerror', error => errors.push(error.message))
  page.on('console', msg => {
    if (msg.type() === 'error' || /validation error|invalid_operation/i.test(msg.text())) errors.push(msg.text())
  })
  let release
  const gate = new Promise(resolve => { release = resolve })
  await page.route('**/src/shaders/descent.wgsl*', async route => {
    await gate
    await route.continue()
  })
  await page.addInitScript(monitor, { gl, failures, vaultUploads, synchronous: check === blocking })
  try {
    await page.goto(gl ? '/?view=dive&gl' : '/?view=dive')
    await page.locator('#start-sound').click()
    assert.ok(!requests.some(s => s.endsWith('/descent.wgsl')), 'passage loaded before launch')
    await page.locator('#start').click()
    await check(page, release)
    assert.equal(requests.filter(s => s.endsWith('/descent.wgsl')).length, 1)
    if (gl) assert.ok(!requests.some(s => s.endsWith('/tides.wgsl')), 'mobile loaded stellar shaders')
    assert.deepEqual(errors, [])
  } finally {
    release()
    await page.close()
  }
}

export async function descent(browser, baseURL, gl) {
  if (gl) await exercise(browser, baseURL, gl, 0, blocking)
  await exercise(browser, baseURL, gl, 0, paused)
  await exercise(browser, baseURL, gl, 1, stale)
  await exercise(browser, baseURL, gl, 2, rejected)
  console.log(gl ? 'WebGL' : 'WebGPU', 'passage pause, rotation, stale completion and recovery passed')
}
