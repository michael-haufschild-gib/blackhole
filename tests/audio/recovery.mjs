// node tests/audio/recovery.mjs [--webkit]
// Exercise the real Start, HUD, visibility handlers and Web Audio graph.
// Only the renderer is replaced so the test runs without a GPU.
import assert from 'node:assert/strict'
import { withBrowser } from './render.mjs'

function observe() {
  const Native = window.AudioContext
  const probe = window.audio = { contexts: 0, attempts: 0, next: 'allow' }
  window.AudioContext = class extends Native {
    constructor(...args) {
      super(...args)
      probe.contexts++
      probe.context = this
      this.voices = 0
    }
    createOscillator() {
      this.voices++
      return super.createOscillator()
    }
    get state() {
      return this.interrupted ? 'interrupted' : super.state
    }
    resume() {
      probe.attempts++
      const action = probe.next
      probe.next = 'allow'
      if (action === 'deny') return Promise.reject(new Error('Resume denied'))
      if (action === 'wait') return Promise.resolve()
      if (action === 'pending') return new Promise((resolve, reject) => {
        probe.late = { resolve, reject }
      })
      this.interrupted = false
      return super.resume()
    }
  }
  probe.interrupt = blocked => {
    probe.context.interrupted = blocked
    probe.context.dispatchEvent(new Event('statechange'))
  }
  probe.hidden = hidden => {
    Object.defineProperty(document, 'hidden', { configurable: true, value: hidden })
    document.dispatchEvent(new Event('visibilitychange'))
  }
}

async function app(page) {
  const module = body => route => route.fulfill({ contentType: 'application/javascript', body })
  await page.route('**/src/renderer.ts*', module(`
    export const compactDevice = () => true
    export const loadAssets = () => ({ sky: { close() {} }, plasma: { close() {} } })
  `))
  await page.route('**/src/gl.ts*', module(`
    export const createGL = () => ({ name: 'Audio test', resize() {}, draw() {}, async prepare() {} })
  `))
  await page.addInitScript(observe)
  await page.goto(new URL('/?gl&view=start', page.url()).href)
  await page.locator('#start').click()
}

const label = page => page.locator('#sound').getAttribute('aria-label')
const state = (page, expected) => page.waitForFunction(s => window.audio.context?.state === s, expected, { timeout: 7000 })
// The browser may report "running" before the resume promise resolves.
const playing = (page, before = 0) => page.waitForFunction(n =>
  window.audio.context?.state === 'running' && window.audio.context.voices > n, before)

async function rejectedResume(page) {
  await playing(page)
  await page.locator('#pause').click()
  await state(page, 'suspended')
  await page.evaluate(() => { window.audio.next = 'deny' })
  await page.locator('#pause').click()
  await state(page, 'closed')
  assert.equal(await label(page), 'Enable sound', 'blocked resume left the HUD claiming that sound is on')
  const notice = page.locator('#hud-notice')
  assert.ok(await notice.isVisible())
  assert.match(await notice.textContent(), /retry/i)
  await page.keyboard.press('m')
  await playing(page)
  assert.equal(await label(page), 'Mute sound')
  assert.equal(await page.evaluate(() => window.audio.contexts), 2)
}

async function interrupted(page) {
  const attempts = () => page.evaluate(() => window.audio.attempts)
  const n = await attempts()
  const voices = () => page.evaluate(() => window.audio.context.voices)
  const active = await voices()
  await page.evaluate(() => window.audio.interrupt(true))
  await playing(page, active)
  assert.equal(await attempts(), n + 1, 'external interruption needs one recovery attempt')
  const resumed = await voices()
  await page.evaluate(() => {
    window.audio.next = 'wait'
    window.audio.interrupt(true)
  })
  await state(page, 'interrupted')
  await page.evaluate(() => window.audio.interrupt(false))
  await playing(page, resumed)
  assert.equal(await attempts(), n + 2, 'wait for a state change without a retry loop')
  assert.equal(await page.evaluate(() => window.audio.contexts), 2)
}

async function visibility(page) {
  const hidden = value => page.evaluate(h => window.audio.hidden(h), value)
  await hidden(true)
  await state(page, 'suspended')
  await hidden(false)
  await playing(page)
  await page.locator('#pause').click()
  await state(page, 'suspended')
  const n = await page.evaluate(() => window.audio.attempts)
  await hidden(true)
  await hidden(false)
  assert.equal(await page.evaluate(() => window.audio.attempts), n, 'tab return must respect manual pause')
  await page.locator('#pause').click()
  await playing(page)
}

async function pending(page) {
  await page.evaluate(() => window.audio.hidden(true))
  await state(page, 'suspended')
  await page.evaluate(() => {
    window.audio.next = 'pending'
    window.audio.late = undefined
    window.audio.hidden(false)
  })
  await page.waitForFunction(() => !!window.audio.late)
}

async function lateFailure(page) {
  await pending(page)
  await page.keyboard.press('m')
  await page.keyboard.press('m')
  await playing(page)
  await page.evaluate(() => window.audio.late.reject(new Error('Obsolete resume')))
  assert.equal(await label(page), 'Mute sound', 'stale interruption changed the current choice')
  assert.equal(await page.evaluate(() => window.audio.contexts), 2)
}

async function timedOut(page) {
  await pending(page)
  await state(page, 'closed')
  assert.equal(await label(page), 'Enable sound', 'pending resume cannot leave the HUD stuck')
  await page.locator('#sound').click()
  await playing(page)
  await page.evaluate(() => window.audio.late.resolve())
  assert.equal(await label(page), 'Mute sound')
  assert.equal(await page.evaluate(() => window.audio.contexts), 3)
}

export async function recovery(page) {
  await app(page)
  await rejectedResume(page)
  await interrupted(page)
  await visibility(page)
  await lateFailure(page)
  await timedOut(page)
  console.log('Audio recovery passed')
}

if (import.meta.main) await withBrowser(recovery)
