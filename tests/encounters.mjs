// Run with npm run test:encounters. Check the fixed, frontal projection,
// exterior suspension and the final reveal on both graphics backends.
import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'
import { ARRIVAL, CROSSING } from '../src/flight/descent.ts'
import { stellarRadius } from '../src/render/inspiral.ts'
import { descent } from './performance/descent.mjs'
import { rgba8 } from './flight/rgba8.mjs'
import { tour } from './flight/tour.mjs'
import { immersion } from './stars/immersion.mjs'
import { horizon } from './performance/horizon.mjs'
import { prewarm } from './performance/prewarm.mjs'
import { retry } from './performance/retry.mjs'
import { encounters } from './performance/encounters.mjs'

const folder = '.test-results/encounters'
await mkdir(folder, { recursive: true })
const server = await createServer({
  server: { host: '127.0.0.1', port: 5244, hmr: false, watch: null }, logLevel: 'error',
})
let browser

async function setup({ gl, w, h, compact }) {
  const [{ Flight }, { altitude }, { loadAssets }, { Descent }, { Tides }, { aim }, backend] = await Promise.all([
    import('/src/flight.ts'), import('/src/render/inspiral.ts'), import('/src/renderer.ts'), import('/src/flight/descent.ts'),
    import('/src/render/tides.ts'), import('/tests/flight/view.ts'), gl ? import('/src/gl.ts') : import('/src/gpu.ts'),
  ])
  const canvas = document.createElement('canvas')
  const sample = document.createElement('canvas')
  canvas.width = sample.width = w
  canvas.height = sample.height = h
  const ctx = sample.getContext('2d', { willReadFrequently: true })
  const assets = await loadAssets(compact)
  const lost = () => { throw Error('Lost WebGPU device') }
  const engine = gl ? await backend.createGL(canvas, assets) : await backend.createGPU(canvas, assets, lost)
  assets.plasma.close()
  assets.sky.close()
  engine.resize(w, h, 'Auto')
  const look = [0.35, 1.7, 1.3, 1.5, 1]
  const still = { thrust: 0, turn: 0, rise: 0, yaw: 0, pitch: 0, boost: false }
  const flight = new Flight()
  const tides = new Tides(compact, true)
  let prior
  // In the frontal view the debris deposits above the plane. The
  // region below the foreground disk should stay clear of bright lines.
  const bottomEdge = 4 * w * (h / 2 + 0.054 * w)
  function lowerFlux(i, data) {
    return Number(i > bottomEdge && data[i + 1] - prior[i + 1] > 42)
  }
  // At the final near-side passage, the wake should spread along
  // the disk. Measure excess light above twice the orbital height
  // separately on both sides to catch a pair of vertical jets.
  function flare(data) {
    if (!prior) return {}
    const upper = [0, 0]
    let along = 0, flux = 0
    for (let i = 0; i < data.length; i += 4) {
      const delta = data[i + 1] - prior[i + 1]
      if (delta < 15) continue
      flux += delta
      const row = i / (4 * w)
      if (row < h / 2 - w * 0.042) upper[Number((i / 4) % w >= w / 2)] += delta
      if (Math.abs(row - h / 2) < w * 0.014) along += delta
    }
    return { jets: Math.min(...upper) / Math.max(1, flux), along: along / Math.max(1, flux), flux }
  }
  function capture(save) {
    ctx.drawImage(canvas, 0, 0)
    const data = ctx.getImageData(0, 0, w, h).data
    let below = 0
    let changed = 0, lit = 0, hot = 0, brightness = 0, peak = 0, x = 0, y = 0
    for (let i = 0; i < data.length; i += 4) {
      const value = Math.max(data[i], data[i + 1], data[i + 2])
      if (value > 30) lit++
      if (value > 185) hot++
      if (prior && Math.abs(prior[i] - data[i]) + Math.abs(prior[i + 2] - data[i + 2]) > 25) {
        changed++
        below += lowerFlux(i, data)
        x += (i / 4) % w
        y += Math.floor(i / (4 * w))
      }
      brightness += value
      peak = Math.max(peak, value)
    }
    const excess = flare(data)
    prior = data
    const center = changed ? [x / (w * changed), y / (h * changed)] : [0, 0]
    const middle = 2 * (h + 1) * w
    const core = Math.max(data[middle], data[middle+1], data[middle+2])
    return { lit, hot, changed, below, peak, core, center, brightness, ...excess, mean: +(brightness / (w * h)).toFixed(1),
      src: save ? sample.toDataURL('image/jpeg', 0.96).split(',')[1] : null }
  }
  function advance(seconds) {
    for (let i = 0; i < Math.round(60 * seconds); i++) flight.update(1 / 60, still)
    return flight.frame(w / h, h, look)
  }
  function exterior(view, t, show, surface, radius) {
    flight.preset(view, w / h)
    for (let i = 0; i < 3; i++) tides.observe(60, true)
    tides.event(advance(1.5).frame, 'Auto')
    const { frame, ship } = advance(t)
    // The close pass follows the simulated orbital altitude.
    if (radius) {
      frame[1] = altitude
      frame[2] = radius
      frame[11] = 0.58
    }
    const event = tides.event(frame, 'Auto')
    if (surface !== undefined) event[0] = surface
    if (show === 'gas') event[21] = 0
    engine.draw(frame, ship, 0.6, 1, show ? event : undefined)
  }
  window.imageAt = ({ view, t, back, show, save, surface, radius }) => {
    if (view === 'dive') {
      const d = new Descent([0, 0.26, 0.966])
      d.elapsed = t
      const { frame } = d.frame(w / h, h, look)
      if (back) aim(frame, Math.PI)
      engine.descend(frame)
    } else {
      exterior(view, t, show, surface, radius)
    }
    return capture(save)
  }
  window.pixels = () => capture(false)
  window.viewSize = { width: w, height: h }
  window.engine = engine
  window.caustic = async t => {
    const { caustic } = await import('/tests/stars/caustic.mjs')
    return caustic(canvas, ctx, exterior, t)
  }
  window.steady = async () => {
    const { steady } = await import('/tests/stars/steady.mjs')
    return steady(engine, canvas, ctx)
  }
  window.filaments = async () => {
    const { filaments, verifyFilaments } = await import('/tests/stars/filaments.mjs')
    verifyFilaments(filaments(engine, canvas, ctx))
  }
  window.streams = async () => {
    const { streams } = await import('/tests/stars/streams.mjs')
    return streams(canvas, ctx, exterior)
  }
  window.entrance = async camera => {
    const { entrance, framing } = await import('/tests/stars/entrance.mjs')
    return { frames: entrance(engine, canvas, ctx, camera), shots: framing(engine, canvas, ctx, camera) }
  }
  window.disruption = async () => {
    const { disruption } = await import('/tests/stars/entrance.mjs')
    return disruption(engine, canvas, ctx)
  }
  window.testPassage = async () => {
    const { inside } = await import('/tests/flight/inside.mjs')
    if (!gl && !compact) {
      const { checkLayers } = await import('/tests/flight/layers.mjs')
      await checkLayers(canvas.getContext('webgpu').getConfiguration().device)
    }
    return inside(canvas, engine, ctx)
  }
  window.testSinger = async () => {
    const { sampling, verifySampling } = await import('/tests/knuffi/sampling.mjs')
    const { water, reflection } = await import('/tests/knuffi/water.mjs')
    const loop = water(canvas, engine, ctx)
    if (loop.error > 0.006 || loop.changed > 60) throw Error('Lake jumped across the loop ' + JSON.stringify(loop))
    const image = reflection(canvas, engine, ctx)
    if (image.body < 20 || image.face < 15) throw Error('Missing lake reflection ' + JSON.stringify(image))
    const result = sampling(canvas, engine)
    verifySampling(result)
    return result
  }
  return typeof engine.prepare === 'function' && typeof engine.descend === 'function'
}

// Measure the same center-line transit as the eye approaches. Compare
// only pixel counts here, keeping every saved shot on the wide camera.
async function closePass(sample) {
  const full = 1024 * 640
  let area = 0
  for (const radius of [20, 15, 12, 10, 8, 6.85]) {
    await sample('star', 22.25, false, false, undefined, radius)
    const close = await sample('star', 22.25, true, false, undefined, radius)
    const disk = Math.PI * (640 * stellarRadius / (1.16 * (radius - 6.12))) ** 2
    assert.ok(close.changed > 0.75 * disk, 'missing the stellar body at ' + radius)
    assert.ok(close.changed > area, 'the star must grow as the camera approaches at ' + radius)
    area = close.changed
  }
  // At this instant the center is at z = 6.12. Its back half still
  // surrounds the eye after the center passes behind the camera.
  for (const radius of [6.22, 6.12, 6.02]) {
    await sample('star', 22.25, false, false, undefined, radius)
    const inside = await sample('star', 22.25, true, false, undefined, radius)
    assert.ok(inside.changed > 0.9 * full, 'lost the photosphere during transit at ' + radius)
  }
  await sample('star', 22.25, false, false, undefined, 5.25)
  const outside = await sample('star', 22.25, true, false, undefined, 5.25)
  assert.ok(outside.changed < area * 0.05, 'the camera must clear the far surface')
}

async function rendering(page, gl, compact = false) {
  await page.route('**/probe', route => route.fulfill({
    contentType: 'text/html', body: '<!doctype html><link rel="icon" href="data:,">',
  }))
  await page.goto('/probe')
  const w = compact ? 432 : 1024
  const h = compact ? 896 : 640
  const available = await page.evaluate(setup, { gl, w, h, compact })
  assert.ok(available, 'encounters should be available to the renderer')
  const sample = async (view, t, show, back = false, surface, radius) => {
    const save = show && surface === undefined && !radius && !!process.env.SHOTS
    const { src, ...stats } = await page.evaluate(input => window.imageAt(input), { view, t, show, back, save, surface, radius })
    const key = [gl ? 'gl' : 'gpu', compact ? 'phone' : 'desk', view, back ? 'rear' : 'front', t].join('-')
    if (src) await writeFile(folder + '/' + key + '.jpg', Buffer.from(src, 'base64'))
    if (process.env.SHOTS) console.log(key, stats)
    return stats
  }
  if (!compact) {
    await page.evaluate(() => window.engine.prepare('star'))
    await opening(page)
    await frontal(sample)
    contrast(await page.evaluate(() => window.disruption()))
    await shedding(page)
    for (const start of [56.05, 71.1]) {
      const { peak, pulses } = await page.evaluate(t => window.caustic(t), start)
      assert.ok(peak < 95 && pulses < 80, 'far-side flash at ' + start + 's ' + JSON.stringify({ peak, pulses }))
    }
    await closePass(sample)
  }
  await page.evaluate(() => window.engine.prepare('descent'))
  await horizon(page)
  const black = await sample('dive', CROSSING, true)
  assert.equal(black.peak, 0, 'the first interior exposure must be black')
  const rear = await sample('dive', CROSSING + 6, true, true)
  assert.ok(rear.lit > 2000 && rear.hot > 10, 'lost the exterior')
  const views = [
    11, 14, 20, 28, 33, 40, 47, 57, 65, 70, 78, 84, 93, 101, 109, 114, 121, 132, 144, 153,
    162, 174, 183, 191, 200, 209, 216, 222, 230, 238, 245, 252, 260, 267, 272, 275,
  ]
  for (const t of views) {
    const view = await sample('dive', t, true)
    const later = await sample('dive', t + 0.3, false)
    assert.ok(view.hot > 20 && later.changed > 80, 'missing light or motion at ' + t)
  }
  await page.evaluate(() => window.testPassage())
  await arrival(sample)
  await page.evaluate(() => window.testSinger())
}

function stripping({ time, face, visible, hot, shadow, blue }) {
  if (time <= 20) {
    assert.ok(shadow < 40, 'opaque shadow under the star at ' + time)
    if (time === 20) assert.ok(visible > 550, 'outer envelope missing during first stripping')
  } else if (time === 26.5) {
    assert.ok(hot > 180, 'the hot interior should show through the broken surface')
    assert.ok(blue > 65, 'lost the exposed core against disk glare, pixels ' + blue)
    assert.ok(shadow < 800, 'dark plume below the first pass')
  } else {
    assert.ok(face > 260, 'lost the star against the bright disk at ' + time)
    assert.ok(visible > 1450, 'no wake above the disk at ' + time)
  }
}

function lensed({ time, arc, lines }) {
  assert.ok(arc > (time < 47 ? 1700 : 800), 'lost the lensed arc at ' + time + 's, pixels ' + arc)
  if (time > 50) assert.ok(lines < 30, 'opaque blue stream at ' + time + 's, pixels ' + lines)
}

function contrast(shots) {
  assert.equal(shots.length, 12, 'missing an encounter pass')
  for (const shot of shots) {
    const { time, crest, detail } = shot
    if (time < 30) {
      stripping(shot)
    } else if (time === 47 || time === 65) {
      assert.ok(crest > 7800, 'the impact stayed on the disk at ' + time)
      assert.ok(detail > 8, 'the spray lost its fine structure at ' + time)
    } else {
      lensed(shot)
    }
  }
}

async function shedding(page) {
  await page.evaluate(() => window.filaments())
  for (const { age, peak, lower } of await page.evaluate(() => window.steady())) {
    assert.ok(peak < (lower ? 10 : 64), 'single-pixel flash in curled filament at ' + age + 's, peak ' + peak)
  }
  const epochs = await page.evaluate(() => window.streams())
  for (const { age, gas, body, span, width } of epochs) {
    const details = JSON.stringify({ age, gas, body, span, width })
    assert.ok(gas > 150 && gas > body * 3, 'the solid body dominates the stream ' + details)
    assert.ok(span >= width, 'detached plasma should span multiple star diameters ' + details)
  }
}

async function opening(page) {
  for (const camera of ['Chase', 'Wide']) {
    const { frames, shots } = await page.evaluate(name => window.entrance(name), camera)
    assert.ok(shots.at(-1)?.age >= 69, 'missed a rupture')
    for (const { age, light, lost, edge } of shots) {
      const at = camera + ' at age ' + age.toFixed(1)
      assert.ok(light > 0, 'no stellar light in ' + at)
      assert.ok(lost < 0.01 && edge < 0.05, 'clipped tidal stream in ' + at)
    }
    assert.equal(frames[0][1], 0, 'the visitor spawned on screen')
    const first = frames.find(row => row[1] > 0)
    assert.ok(first && first[0] <= 2 && first[2] < 2, 'missed a prompt entrance from the left')
    assert.ok(frames.at(-1)[1] > 40 && frames.at(-1)[2] > first[2], 'the visitor must move into view')
  }
}

// The incoming light resolves into the performer without an iris or a cut.
async function arrival(sample) {
  let last
  for (const offset of [-5, -4, -3, -2, -1, -0.05, 0, 0.05, 1, 2]) {
    const t = ARRIVAL + offset
    const scene = await sample('dive', t, true)
    assert.ok(scene.hot > 130 && scene.mean > 8, 'lost the approach at ' + t)
    if (last && offset >= 0 && offset <= 0.05) {
      assert.ok(Math.abs(last.mean - scene.mean) < 10, 'sudden cut at ' + t)
    }
    last = scene
  }
  const still = await sample('dive', ARRIVAL + 2, false)
  assert.equal(still.changed, 0, 'a paused landing should hold its pose')
  const living = await sample('dive', ARRIVAL + 2.35, false)
  assert.ok(living.changed > 0.13 * last.lit, 'scene must continue moving once we arrive')
}

// Subtract identical exposures with and without the star. Keep the entire
// disk in frame with a level, stationary camera, including during breakup.
async function frontal(sample) {
  async function difference(time) {
    await sample('star', time, false)
    return sample('star', time, true)
  }
  const start = await difference(2)
  assert.equal(start.changed, 0, 'star needs to start offscreen at full brightness')
  const entry = await difference(7)
  // A 35.2 Rs field should resolve this star, with the faint corona
  // extending less than one more radius around the photosphere.
  const disk = Math.PI * (1024 * stellarRadius / 35.2) ** 2
  assert.ok(entry.changed > 1.4 * disk && entry.center[0] < 0.1, 'enter at the disk edge, outside the ring')
  assert.ok(entry.changed < 4 * disk, 'visitor must look small in the full disk')
  const short = await sample('star', 7, true, false, 7.05)
  const drift = await sample('star', 7, true, false, 8.5)
  assert.ok(short.changed < 0.11 * disk, 'the surface should not flicker between neighboring frames')
  assert.ok(drift.changed > 0.19 * disk, 'surface must move even with the orbit and disk frozen')
  let x = entry.center[0]
  for (const age of [11, 16, 21, 25, 29]) {
    const event = await difference(age)
    const [u, v] = event.center
    assert.ok(event.changed > 1.46 * disk && u > x, 'prograde transit at ' + age)
    assert.ok(v > 0.43 && v < 0.5, 'stay slightly above the disk at ' + age)
    x = u
  }
  for (const age of [43, 48, 53, 62, 65, 68]) {
    const event = await difference(age)
    assert.ok(event.changed > 4 * disk, 'missing debris on one of the final two passes at ' + age)
    const paused = await sample('star', age, true)
    assert.equal(paused.changed, 0, 'a still frame must not add more heat')
  }
  const core = await difference(22)
  for (const age of [65.8, 66.1, 66.5]) {
    const burst = await difference(age)
    assert.ok(burst.flux > 5 * core.flux, 'the rupture should outshine the original star')
    assert.ok(burst.jets < 0.025, 'unbound vertical plumes at ' + age + 's')
    assert.ok(burst.along > 0.24, 'the impact needs to illuminate the disk')
  }
  for (const age of [69, 70.5, 71.5]) {
    const aligned = await difference(age)
    assert.ok(aligned.changed > 0, 'gas should continue to radiate after rupture')
    assert.ok(aligned.below < 10, 'a strand across the lens must not bridge the shadow')
  }
  assert.equal((await difference(82)).changed, 0, 'all the debris must settle')
}

try {
  await server.listen()
  browser = await chromium.launch(process.env.CHROME_BIN ? { executablePath:process.env.CHROME_BIN } : {channel:'chrome'})
  for (const gl of [false, true]) {
    for (const compact of [false, true]) {
      const page = await browser.newPage({ baseURL: server.resolvedUrls.local[0] })
      const errors = []
      page.on('pageerror', e => errors.push(e.message))
      page.on('console', m => { if (m.type() === 'error' || /validation error/i.test(m.text())) errors.push(m.text()) })
      await rendering(page, gl, compact)
      assert.deepEqual(errors, [])
      console.log(gl ? 'WebGL 2' : 'WebGPU', compact ? 'compact' : 'desktop', 'passed')
      await page.close()
    }
  }
  await rgba8(browser, server.resolvedUrls.local[0])
  for (const gl of [false, true]) await immersion(browser, server.resolvedUrls.local[0], gl)
  for (const gl of [false, true]) await descent(browser, server.resolvedUrls.local[0], gl)
  for (const parallel of [true, false]) await prewarm(browser, server.resolvedUrls.local[0], parallel)
  for (const gl of [false, true]) await retry(browser, server.resolvedUrls.local[0], gl)
  for (const phone of [false, true]) {
    for (const rate of [1, 4]) await tour(browser, server.resolvedUrls.local[0], { phone, rate })
  }
  await tour(browser, server.resolvedUrls.local[0], { replay: true })
  for (const phone of [false, true]) await encounters(browser, server.resolvedUrls.local[0], phone)
} finally {
  await browser?.close()
  await server.close()
}
