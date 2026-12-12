// Exercise the built application, including actual Auto resolution changes.
// Each leg is timed with requestAnimationFrame. This measures browser pacing,
// not GPU throughput. Run npm run build first. Set LEG_SECONDS for long runs.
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
function watchQueue() {
  if (!window.GPUQueue) return
  let pending = 0
  const submit = GPUQueue.prototype.submit
  window.latencies = []
  window.submissions = []
  GPUQueue.prototype.submit = function (commands) {
    const time = performance.now()
    window.submissions.push(time)
    submit.call(this, commands)
    const frames = ++pending
    this.onSubmittedWorkDone().then(() => {
      window.latencies.push({ frames, ms: performance.now() - time })
      pending--
    })
  }
}

async function sample(duration) {
  if (window.latencies) window.latencies.length = window.submissions.length = 0
  const canvas = document.querySelector('#space')
  const times = []
  const sizes = []
  const start = await new Promise(requestAnimationFrame)
  let last = start
  while (last - start < duration) {
    const now = await new Promise(requestAnimationFrame)
    times.push(now - last)
    const size = canvas.width + '×' + canvas.height
    if (sizes.at(-1)?.size !== size) sizes.push({ size, at: Math.round(now - start) })
    last = now
  }
  times.sort((a, b) => a - b)
  const q = p => +times[Math.ceil(times.length * p) - 1].toFixed(2)
  const latencies = window.latencies || []
  const p95 = field => latencies.map(s => s[field]).sort((a,b) => a-b)[Math.ceil(latencies.length*0.95)-1]
  const submits = window.submissions || []
  const gaps = submits.slice(1).map((v,i) => v-submits[i]).sort((a,b) => a-b)
  return {
    submits: submits.length,
    gap95: Math.round(gaps[Math.ceil(gaps.length*0.95)-1]),
    gap99: Math.round(gaps[Math.ceil(gaps.length*0.99)-1]),
    queue95: p95('frames'), latency95: Math.round(p95('ms')),
    over20: times.filter(t => t > 20).length,
    frames: times.length,
    fps: +(times.length * 1000 / (last - start)).toFixed(2),
    median: q(0.5), p95: q(0.95), p99: q(0.99), worst: q(1),
    over50: times.filter(t => t > 50.5).length,
    sizes,
  }
}

async function leg(page, cycle, name, key, size) {
  if (size) await page.setViewportSize(size)
  await page.keyboard.press(key)
  const result = await page.evaluate(sample, ms)
  console.log(JSON.stringify({ cycle, name, ...result }))
  assert.deepEqual(errors, [])
  assert.ok(result.frames > 0 && !await page.locator('#boot.error').count())
}

async function exercise(page) {
  await page.addInitScript(install)
  if (retina) await page.addInitScript(watchQueue)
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

async function steer(page, direction, ...args) {
  if (retina) await page.keyboard.down(direction)
  await leg(page, ...args)
  if (retina) await page.keyboard.up(direction)
}

async function drive(page) {
  for (let i = 1; i <= rounds; i++) {
    await steer(page, 'ArrowRight', i, 'orbit', 'r', viewport)
    await leg(page, i, 'surf', '3')
    await steer(page, 'a', i, 'free', '2', phone ? landscape : null)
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
