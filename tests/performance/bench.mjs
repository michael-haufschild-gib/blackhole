// Measure actual GPU completion, independent of display refresh and Auto's dynamic resolution.
// PROFILE_ROOT may point to a reference checkout with its dependencies installed.
import { chromium } from 'playwright-core'
import { createServer } from 'vite'
import { resolve } from 'node:path'
import { installProfile } from './profile.mjs'

const root = resolve(process.env.PROFILE_ROOT || '.')
const server = await createServer({
  root,
  server: { host: '127.0.0.1', port: 5205, hmr: false, watch: null },
  logLevel: 'error',
})
const gl = process.argv.includes('--gl')
const mobile = process.argv.includes('--phone')
const rounds = Number(process.env.ROUNDS || 9)
const cases = (process.env.VIEWS || 'start,edge,wide,low').split(',')
const errors = []
let browser

async function setup({ w, h, gl, quality }) {
  const [{ Flight }, { loadAssets }, backend, { TOUR_LEAD_IN, SKIM_START }] = await Promise.all([
    import('/src/flight.ts'), import('/src/renderer.ts'), gl ? import('/src/gl.ts') : import('/src/gpu.ts'),
    import('/src/flight/tour.ts'),
  ])
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const start = performance.now()
  const assets = await loadAssets()
  const loaded = performance.now()
  function lost() { throw Error('Device lost') }
  const renderer = gl ? await backend.createGL(canvas, assets) : await backend.createGPU(canvas, assets, lost)
  assets.sky.close()
  assets.plasma.close()
  renderer.resize(w, h, quality)
  const ready = performance.now()
  const profile = gl ? null : window.profiler
  const context = gl && canvas.getContext('webgl2')
  const pixel = new Uint8Array(4)
  async function drain() {
    if (context) context.readPixels(0, 0, 1, 1, context.RGBA, context.UNSIGNED_BYTE, pixel)
    else await profile.drain()
  }
  const flight = new Flight()
  const move = { thrust:0, turn:0, rise:0, yaw:0, pitch:0, boost:false }
  const look = [1, 1, 1, 1]
  function draw() {
    flight.update(1 / 60, move)
    const { frame, ship } = flight.frame(w / h, h, look)
    renderer.draw(frame, ship)
  }
  window.batch = async (count, timing) => {
    profile?.omit(timing)
    const begin = performance.now()
    for (let i=0; i<count; i++) draw()
    const cpu = (performance.now() - begin) / count
    await drain()
    const ms = (performance.now() - begin) / count
    return { cpu, ms }
  }
  // The level Pilot shot benchmarks the lens without a star event.
  // The low pass samples real moving gas and the Tour's chase camera.
  const shots = {
    start: { preset: 'start' },
    edge: { preset: 'star', camera: 'Pilot' },
    wide: { preset: 'start', camera: 'Wide' },
    pilot: { preset: 'start', camera: 'Pilot' },
    low: { preset: 'tour', time: TOUR_LEAD_IN + SKIM_START + 2 },
    tour: { preset: 'tour', time: TOUR_LEAD_IN + 5 },
    free: { preset: 'free' },
  }
  function verify(view, shot) {
    if (shot.preset !== 'star' && flight.mode !== shot.preset) throw Error(view + ' measured as ' + flight.mode)
    if (flight.camera !== (shot.camera ?? 'Chase')) throw Error(view + ' measured with ' + flight.camera)
    if (shot.preset === 'tour' && !flight.touring) throw Error('Tour benchmark has no active director')
    const skimming = flight.radius < 9 && Math.abs(flight.position[1]) < 0.3 && flight.surf > 0.99
    if (view === 'low' && !skimming) throw Error('Missed the low pass over the disk')
  }
  window.stage = view => {
    const shot = shots[view]
    if (!shot || !flight.preset(shot.preset, w / h)) throw Error('Unknown benchmark view: ' + view)
    if (shot.camera) flight.camera = shot.camera
    for (let i = 0; i < 60 * (shot.time ?? 4); i++) flight.update(1 / 60, move)
    verify(view, shot)
    return { mode: flight.mode, camera: flight.camera, radius: flight.radius }
  }
  draw()
  await drain()
  return { renderer: renderer.name, w, h, quality, assetMs: loaded - start, setupMs: ready - loaded,
    firstFrameMs: performance.now()-ready, textureMiB: profile?.memory() }
}

const quantile = (a, q) => a.toSorted((a,b) => a-b)[Math.ceil(a.length * q) - 1]
const digits = v => Number(v.toFixed(3))
async function measure(page, view) {
  const pose = await page.evaluate(view => window.stage(view), view)
  await page.evaluate(() => window.batch(16, false))
  const samples = []
  for (let i=0; i<rounds; i++) samples.push(await page.evaluate(() => window.batch(12, false)))
  const times = samples.map(s => s.ms)
  const parts = {}
  if (!gl && process.argv.includes('--profile')) {
    for (const stage of ['Geodesics fs','Geodesics volumePass','Vertical gas','Disk advection','Lens','Ship']) {
      await page.evaluate(view => window.stage(view), view)
      await page.evaluate(() => window.batch(16, false))
      const partial = []
      for (let i=0; i<rounds; i++) {
        partial.push((await page.evaluate(stage => window.batch(12, stage), stage)).ms)
      }
      parts[stage] = digits(quantile(times,0.5) - quantile(partial,0.5))
    }
  }
  return { view, ...pose, p50ms: digits(quantile(times, 0.5)), p95ms: digits(quantile(times, 0.95)),
    cpuMs: digits(quantile(samples.map(x => x.cpu), 0.5)), omitDeltaMs: parts }
}

try {
  await server.listen()
  browser = await chromium.launch(process.env.CHROME_BIN ? { executablePath:process.env.CHROME_BIN } : {channel:'chrome'})
  const page = await browser.newPage({ isMobile: mobile, hasTouch: mobile, deviceScaleFactor: mobile ? 3 : 1,
    viewport: mobile ? {width:390, height:844} : {width:1440, height:900} })
  page.on('requestfailed', req => console.error(req.url(), req.failure()))
  page.on('response', res => { if (!res.ok()) console.error(res.status(), res.url()) })
  page.on('pageerror', e => errors.push(e.message))
  page.on('console', m => {
    if (m.type() === 'error' || /validation error/i.test(m.text())) errors.push(m.text())
  })
  await page.route('**/bench', route => route.fulfill({
    contentType:'text/html',body:'<!doctype html><meta name="viewport" content="width=device-width"><link rel="icon" href="data:,">',
  }))
  await page.goto(server.resolvedUrls.local[0]+'bench')
  if (!gl) await page.evaluate(installProfile)
  const info = await page.evaluate(setup, {
    w: Number(process.env.W || (mobile ? 585 : 1440)), h: Number(process.env.H || (mobile ? 1266 : 900)),
    quality: process.env.QUALITY || 'Auto', gl,
  })
  console.log(JSON.stringify(info))
  for (const view of cases) console.log(JSON.stringify(await measure(page, view)))
  if (errors.length) throw Error(errors.join('\n'))
} finally {
  await browser?.close()
  await server.close()
}
