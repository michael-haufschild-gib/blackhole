import assert from 'node:assert/strict'

// The first compilation of the optional heating pass fails. A retry must
// rebuild both parts, not reuse a half-initialized stellar renderer.
function failOnce({ gl, late }) {
  window.wakes = 0
  window.visits = 0
  if (gl) {
    const p = WebGL2RenderingContext.prototype
    const { getProgramParameter, drawArraysInstanced } = p
    p.getProgramParameter = function (program, flag) {
      if (flag === this.LINK_STATUS) {
        const shaders = this.getAttachedShaders(program)
        const star = shaders.some(s => this.getShaderSource(s)?.includes('struct Encounter'))
        if (star && ++window.wakes === 2) return false
      }
      return getProgramParameter.call(this, program, flag)
    }
    p.drawArraysInstanced = function (...args) {
      if (args[1] >= 258 && args[2] === 4) window.visits++
      return drawArraysInstanced.apply(this, args)
    }
  } else {
    const api = GPUDevice.prototype
    const { createRenderPipelineAsync } = api
    api.createRenderPipelineAsync = function (info) {
      if (info.label === 'Stellar heating' && ++window.wakes === 1 && !late) {
        return Promise.reject(Error('Injected failure'))
      }
      return createRenderPipelineAsync.call(this, info)
    }
    const { createBindGroup } = api
    api.createBindGroup = function (info) {
      if (late && window.wakes === 1 && info.entries.some(item => item.binding === 8)) {
        throw Error('Injected stellar resize failure')
      }
      return createBindGroup.call(this, info)
    }
    const { draw } = GPURenderPassEncoder.prototype
    GPURenderPassEncoder.prototype.draw = function (...args) {
      if (args[0] === 4 && args[2] >= 258) window.visits++
      return draw.apply(this, args)
    }
  }
}

async function attempt(browser, baseURL, gl, late) {
  const page = await browser.newPage({ baseURL, viewport: { width: 800, height: 500 }, reducedMotion: 'no-preference' })
  const errors = []
  page.on('pageerror', err => errors.push(err.message))
  page.on('console', msg => {
    if (msg.type() === 'error' || /validation error|invalid_operation/i.test(msg.text())) errors.push(msg.text())
  })
  try {
    await page.addInitScript(failOnce, { gl, late })
    await page.goto(gl ? '/?gl' : '/?view=star')
    const notice = page.locator('#hud-notice')
    const failed = gl ? 2 : 1
    if (gl) {
      await page.waitForFunction(n => window.wakes === n, failed)
      assert.ok(await notice.evaluate(node => node.hidden), 'do not expire the retry notice behind the guide')
    }
    await page.locator('#start').click()
    await page.waitForFunction(n => window.wakes === n, failed, { timeout: 10000 })
    await notice.filter({ hasText: /star.*retry/i }).waitFor({ timeout: 3000 })
    assert.equal(await page.evaluate(() => window.visits), 0)
    await page.locator('#respawn').click()
    await page.waitForFunction(() => window.visits > 4, null, { timeout: 6000 })
    assert.equal(await page.evaluate(() => window.wakes), 2 * failed)
    assert.deepEqual(errors, [])
    console.log(gl ? 'WebGL' : 'WebGPU', 'recovered the star after', late ? 'resize failure' : 'pipeline failure')
  } finally {
    await page.close()
  }
}

export async function retry(browser, baseURL, gl) {
  await attempt(browser, baseURL, gl, false)
  if (!gl) await attempt(browser, baseURL, gl, true)
}
