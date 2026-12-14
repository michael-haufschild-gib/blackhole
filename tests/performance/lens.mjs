import assert from 'node:assert/strict'
import { watchFrames } from './telemetry.mjs'

// Drive Auto at a repeatable cadence through the real display loop. The
// actual camera, queue and shader submissions still run on the device.
function slowDisplay(hz = 44) {
  const display = requestAnimationFrame.bind(window)
  let last = null,
    time = 0
  window.requestAnimationFrame = (callback) =>
    display((stamp) => {
      if (stamp !== last) time += 1000 / hz
      last = stamp
      callback(time)
    })
}

function rejectTracer() {
  const create = GPUDevice.prototype.createRenderPipelineAsync
  GPUDevice.prototype.createRenderPipelineAsync = function (desc) {
    if (desc.fragment?.entryPoint === 'spinning') {
      window.tracerRejected = true
      return Promise.reject(Error('Simulated optional shader failure'))
    }
    return create.call(this, desc)
  }
}

async function testPressure(page) {
  await page.waitForFunction(() => window.framesSeen.some((frame) => frame.height < innerHeight))
  const rows = await page.evaluate(() =>
    window.framesSeen.map(({ tracing, spin, height }) => ({ tracing, spin, height })),
  )
  const first = rows.findIndex((row) => row.tracing === 0)
  const resize = rows.findIndex((row) => row.height !== rows[0].height)
  assert.equal(rows[0].tracing, 1)
  assert.ok(
    rows.every((row) => row.spin === Math.fround(0.6)),
    'Spin changed with Auto quality',
  )
  assert.ok(first > 0 && resize > first, 'Resolution dropped before switching to the fast lens')
  assert.ok(
    rows.slice(first).every((row) => row.tracing === 0),
    'Shader kept running after switch',
  )
  for (let i = 1; i <= first; i++) {
    const step = rows[i - 1].tracing - rows[i].tracing
    assert.ok(step >= 0 && step < 0.13, 'Abrupt lens transition')
  }
}

async function testSettings(page) {
  await page.keyboard.press('Space')
  await page.getByRole('button', { name: 'Resume', exact: true }).waitFor()
  await page.locator('#settings-button').click()
  await page.getByRole('button', { name: 'High', exact: true }).click()
  const spin = page.getByRole('slider', { name: 'Black hole spin' })
  const status = page.locator('#renderer')
  const applied = (a, weight) =>
    page.waitForFunction(
      ([a, weight]) => {
        const row = window.framesSeen.at(-1)
        return row.spin === Math.fround(a) && row.tracing === weight
      },
      [a, weight],
    )
  await applied(0.6, 1)
  assert.match(await status.textContent(), /Kerr rays/)
  await spin.press('Home')
  await applied(0, 0)
  assert.match(await status.textContent(), /Zero spin/)
  await spin.press('End')
  await applied(0.999, 1)
  await page.getByRole('button', { name: 'Performance', exact: true }).click()
  await applied(0.999, 0)
  assert.match(await status.textContent(), /Kerr shadow/)
  await page.locator('#reset-settings').click()
  await applied(0.6, 0)
  assert.match(await status.textContent(), /Kerr shadow/)
}

async function exercise(browser, baseURL, reject) {
  const page = await browser.newPage({ baseURL, viewport: { width: 896, height: 560 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text())
  })
  try {
    await page.addInitScript(watchFrames)
    await page.addInitScript(reject ? rejectTracer : slowDisplay)
    await page.goto('/')
    await page.locator('html[data-renderer=WebGPU]').waitFor()
    await page.evaluate(() => {
      window.framesSeen = window.startTrace()
    })
    await page.locator('#boot').waitFor({ state: 'detached' })
    await page.locator('#start').click()
    await page.waitForFunction(() => window.framesSeen.length > 1)
    if (reject) {
      assert.ok(await page.evaluate(() => window.tracerRejected))
      assert.ok(
        await page.evaluate(
          () =>
            window.framesSeen.length > 0 &&
            window.framesSeen.every((row) => row.tracing === 0 && row.spin === Math.fround(0.6)),
        ),
      )
    } else {
      await testPressure(page)
      await testSettings(page)
    }
    assert.deepEqual(errors, [])
  } finally {
    await page.close()
  }
}

// Give the WebGL fallback exactly the same callback cadence in
// both cases. Only a fence can tell these two workloads apart.
async function glCadence() {
  const canvas = document.querySelector('#space')
  const api = WebGL2RenderingContext.prototype
  const wait = api.clientWaitSync
  let busy = false, polls = 0
  api.clientWaitSync = function (sync, flags, timeout) {
    if (timeout !== 0 || flags !== 0) throw Error('The render thread must never wait for the GPU')
    polls++
    return busy ? this.TIMEOUT_EXPIRED : this.ALREADY_SIGNALED
  }
  async function width() {
    for (let i = 0; i < 60; i++) await new Promise(requestAnimationFrame)
    return canvas.width
  }
  try {
    const full = canvas.width
    const capped = await width()
    busy = true
    const loaded = await width()
    return { full, capped, loaded, polls }
  } finally {
    api.clientWaitSync = wait
  }
}

export async function testGLPressure(browser, baseURL) {
  const page = await browser.newPage({ baseURL, viewport: { width: 640, height: 400 } })
  try {
    await page.addInitScript(slowDisplay, 30)
    await page.goto('/?gl&view=start')
    await page.locator('#start-sound').click()
    await page.locator('#start').click()
    const { full, capped, loaded, polls } = await page.evaluate(glCadence)
    assert.equal(full, capped, 'power-saving cap reduced WebGL detail')
    assert.ok(loaded < full, 'sustained GPU pressure ignored at 30 Hz')
    assert.ok(polls > 0 && polls <= 32, 'expected sparse, nonblocking GL probes')
  } finally {
    await page.close()
  }
}

export async function testAdaptiveLens(browser, baseURL) {
  await exercise(browser, baseURL, false)
  await exercise(browser, baseURL, true)
  await testGLPressure(browser, baseURL)
}
