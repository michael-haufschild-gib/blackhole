import assert from 'node:assert/strict'
import { uniformFloats } from '../../src/render/inspiral.ts'

// Hold the stellar link for two animation frames. Without the parallel
// extension, model a synchronous link. A driver can also specialize
// the pipeline at the first draw even after a parallel link.
function clock({ parallel, uniformFloats }) {
  const p = WebGL2RenderingContext.prototype
  const { drawArraysInstanced, getExtension, linkProgram, getProgramParameter, getShaderParameter, bufferSubData } = p
  const trace = window.launch = { frames: 0, early: 0, polls: 0, starts: 0, uploads: 0 }
  const next = requestAnimationFrame.bind(window)
  let last, stamp = 0, stall = 0
  window.requestAnimationFrame = callback => next(t => {
    if (last !== t) {
      trace.frames++
      stamp += (trace.slow ? 25 : 1000/60) + stall
      stall = 0
      last = t
    }
    callback(stamp)
  })

  const status = 0x91b1
  const pending = new Map()
  p.getExtension = function (name) {
    if (name === 'KHR_parallel_shader_compile') return parallel ? { COMPLETION_STATUS_KHR: status } : null
    return getExtension.call(this, name)
  }
  p.drawArraysInstanced = function (...args) {
    if (args[1] >= 258 && args[2] === 4) trace.firstDraw ??= trace.frames
    return drawArraysInstanced.apply(this, args)
  }
  p.linkProgram = function (program) {
    const attached = this.getAttachedShaders(program)
    if (attached.some(s => this.getShaderSource(s)?.includes('struct Encounter'))) {
      pending.set(program, trace.frames)
      trace.starts++
    }
    linkProgram.call(this, program)
  }
  p.getShaderParameter = function (shader, flag) {
    if (flag === this.COMPILE_STATUS && this.getShaderSource(shader)?.includes('struct Encounter')) trace.early++
    return getShaderParameter.call(this, shader, flag)
  }
  p.getProgramParameter = function (program, flag) {
    if (flag === status) {
      if (!pending.has(program)) return true
      trace.polls++
      return trace.frames >= pending.get(program) + 2
    }
    if (flag === this.LINK_STATUS && pending.has(program)) {
      if (parallel && trace.frames < pending.get(program) + 2) trace.early++
      if (!parallel) stall = 220
    }
    return getProgramParameter.call(this, program, flag)
  }
  p.bufferSubData = function (buffer, offset, data, ...rest) {
    if (data.length === uniformFloats) {
      // Some drivers block immediately. Others take three
      // more submissions before the display waits for the GPU.
      if (trace.uploads === (parallel ? 3 : 0)) stall = 175
      if (data[3] === 0 && data[20] > 0) trace.samples = (trace.samples || 0) + 1
      trace.first ??= trace.frames
      trace.latest = trace.frames
      trace.uploads++
      trace.age = data[0]
    }
    return bufferSubData.call(this, buffer, offset, data, ...rest)
  }
}

export async function prewarm(browser, baseURL, parallel) {
  const page = await browser.newPage({ baseURL, viewport: { width: 640, height: 400 } })
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  try {
    await page.addInitScript(clock, { parallel, uniformFloats })
    await page.goto('/?gl')
    await page.locator('#boot').waitFor({ state: 'detached' })
    await page.waitForFunction(() => window.launch.firstDraw != null, null, { timeout: 5000 })
    const preview = await page.evaluate(() => window.launch)
    assert.equal(preview.starts, 2, 'link the optional star while the opening is still')
    assert.equal(preview.uploads, 0, 'no live encounter before Start')
    await page.locator('#start-sound').click()
    await page.locator('#start').click()
    await page.waitForFunction(() => window.launch.frames > window.launch.first + 96, null, { timeout: 7000 })
    const trial = await page.evaluate(() => window.launch)
    console.log('Stellar link', parallel ? 'parallel' : 'fallback', trial)
    assert.equal(trial.starts, 2)
    if (parallel) assert.ok(trial.polls > 1 && trial.early === 0, 'wait for link completion before checking status')
    assert.ok(trial.samples >= 30, 'a full window of invisible plasma must precede the visitor')
    assert.ok(trial.age > 0.65, 'first-use pipeline stall blocked the star')
    await page.evaluate(() => { window.launch.slow = true })
    await page.waitForFunction(from => window.launch.frames > from + 65, trial.frames)
    const slow = await page.evaluate(() => window.launch)
    assert.ok(slow.latest >= slow.frames - 2 && slow.age > trial.age + 1,
      'frame pressure must not retire a visible star')
    assert.deepEqual(errors, [])
  } finally {
    await page.close()
  }
}
