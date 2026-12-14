// Measure actual GPU completion, independent of display refresh and Auto's dynamic resolution.
// PROFILE_ROOT may point to a reference checkout with its dependencies installed.
// By default, time continuous 12-frame batches including Flight updates with the historical unit look.
// npm run bench -- --approach [--profile] [--gl] [--phone]
// Replay identical moving windows at the HUD defaults. CPU time covers renderer submission only.
// Filter with VIEWS=start,impact,closing,shear,slide,entry,flare,crest,gas,surge,flow,rim,sweep,bend,plunge,turn. W, H, QUALITY and ROUNDS still apply.
// Both routes use Chase. Phone and Performance skip the stellar opening.
// VIEWS=impact requires the stellar route. Stellar omits the stream and its disk heating together.
// Rows report the first timed frame in seconds since launch (elapsedSec),
// since Tour pullback (tourSec), and on the slower material clock (diskSec).
// npm run bench -- --descent [--profile] [--gl] [--phone]
// VIEWS names come from recordDescent. insideSec starts at horizon crossing.
// WebGPU --profile omits one stage per replay, limited to stages drawn or dispatched in timed frames.
// Deltas include downstream effects.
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
const profiling = !gl && process.argv.includes('--profile')
const mobile = process.argv.includes('--phone')
const approach = process.argv.includes('--approach')
const descent = process.argv.includes('--descent')
if (approach && descent) throw Error('Choose --approach or --descent')
const replay = approach || descent
const rounds = Number(process.env.ROUNDS || 9)
const defaults = descent ? 'currents,gallery,gate,spiral,nursery,binary,merger,front,fall,focus,opening,reveal,song' :
  approach ? 'start,closing,crest,gas,flow,rim,bend,turn' : 'start,edge,wide,low'
const cases = (process.env.VIEWS || defaults).split(',')
const errors = []
let browser

async function setup({ w, h, gl, quality, replay, descent }) {
  const [{ Flight, DEFAULT_DOPPLER }, { loadAssets }, backend, tour] = await Promise.all([
    import('/src/flight.ts'), import('/src/renderer.ts'), gl ? import('/src/gl.ts') : import('/src/gpu.ts'),
    import('/src/flight/tour.ts'),
  ])
  const { TOUR_LEAD_IN, SKIM_START } = tour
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
  const look = replay ? [0.35, 1.7, 1.3, 1.5, DEFAULT_DOPPLER] : [1, 1, 1, 1]
  function draw() {
    flight.update(1 / 60, move)
    const { frame, ship } = flight.frame(w / h, h, look)
    renderer.draw(frame, ship)
  }
  window.batch = async (count, timing, next = draw) => {
    const stages = profile?.beginBatch?.(timing)
    const begin = performance.now()
    for (let i=0; i<count; i++) next()
    const cpu = (performance.now() - begin) / count
    await drain()
    const ms = (performance.now() - begin) / count
    return { cpu, ms, stages: stages && [...stages] }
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
  const info = { renderer: renderer.name, w, h, quality, assetMs: loaded - start, setupMs: ready - loaded,
    firstFrameMs: performance.now()-ready, textureMiB: profile?.memory() }
  if (descent) {
    await renderer.prepare('descent')
    window.capture = { renderer, look, w, h }
    Object.assign(info, { suite: 'descent', compact: assets.compact, textureMiB: profile?.memory() })
  } else if (replay) {
    const tracing = !!renderer.canTrace && quality !== 'Performance'
    window.capture = { renderer, flight, tour, move, look, tracing, quality, w, h }
    Object.assign(info, { suite: 'approach', look, tracing, compact: assets.compact })
  }
  return info
}

// Run the real director at 1x with a repeatable 60 Hz admission decision.
// Keep the trial outside timing. A frame owns its camera, hull and optional
// encounter data because Flight and Tides reuse their uniform arrays.
async function record({ view, route, warm, count }) {
  const { renderer, flight, tour, move, look, tracing, quality, w, h } = window.capture
  const { Tides } = await import('/src/render/tides.ts')
  const { ENCOUNTER, TOUR_LEAD_IN, SKIM_START, INNER_RIM, TOUR_DURATION } = tour
  const marks = {
    start: undefined, impact: undefined, closing: -3, shear: 0, slide: 1.5, entry: 2.5, flare: 3.25,
    crest: 4, gas: SKIM_START, surge: 21.5, flow: 34, rim: INNER_RIM,
    sweep: 54, bend: 74, plunge: 94, turn: TOUR_DURATION - 8,
  }
  if (!Object.hasOwn(marks, view)) throw Error('Unknown approach view: ' + view)
  const control = view === 'start'
  const tides = route === 'star' ? new Tides(false) : undefined
  const tourSec = marks[view]
  const mode = control ? 'start' : 'tour'
  flight.preset(mode, w / h)
  if (tides) {
    await renderer.prepare('star')
    tides.prepare()
  }
  const frames = []
  let meter = 30
  function offset(tick) {
    if (control) return tick - 4 * 60
    // The offscreen lead varies with aspect. Center the timed window on the core flash at age 66.1.
    if (view === 'impact') return Math.round((tides.age - 66) * 60)
    return tick - Math.round((TOUR_LEAD_IN + tourSec + (tides ? ENCOUNTER : 0)) * 60)
  }
  function advance(tick) {
    // Warming resets the meter. Start a new half-second window one tick later.
    if (tides && tick === meter) {
      tides.observe(60, true, flight.opening)
      meter += 30
    }
    if (tick) flight.update(tick / 60 - (tick - 1) / 60, move, tides?.age)
    const { frame, ship } = flight.frame(w / h, h, look)
    const tide = tides?.event(frame, quality, flight, tracing)
    if (tides?.warming(tide)) meter = tick + 31
    const delta = offset(tick)
    if (!frames.length && delta !== -warm) return
    // On ultrawide shots, impact can fall after the material clock has slowed.
    if (delta < 0 && frames.length === warm) frames.shift()
    frames.push({ frame: frame.slice(), ship: ship.slice(), tide: tide?.slice(),
      position: flight.tourPosition, elapsedSec: tick / 60 })
  }
  for (let tick = 0; tick < tour.HORIZON * 60 && frames.length < warm + count; tick++) advance(tick)
  if (frames.length !== warm + count) throw Error('Missed ' + view)
  function describe({ frame, position, tide, elapsedSec }) {
    if (flight.mode !== mode || flight.camera !== 'Chase' || flight.descent) throw Error('Missed ' + view)
    if (tourSec !== undefined && Math.round(position * 60) !== tourSec * 60) throw Error('Missed ' + route + ' route')
    if (view === 'impact' && !(tide?.[26] > 1)) throw Error('Missed stellar impact')
    const diskRate = (frames.at(-1).frame[23] - frame[23]) * 60 / (count - 1)
    return { route, mode, camera: flight.camera, elapsedSec, tourSec,
      diskSec: frame[23], diskRate, radius: Math.hypot(frame[0], frame[1], frame[2]),
      altitude: frame[1], speed: frame[33], drawsStar: !!tide }
  }

  // Each replay rewinds the material clock. FluidClock seeds both solvers
  // through its normal seek path. Drain the same complete warm-up before
  // each timed batch, including omissions. Use sustain --tour for full
  // gas history, live frame pacing and adaptive quality.
  window.replay = async stage => {
    let cursor = 0
    function next() {
      const { frame, ship, tide } = frames[cursor++]
      renderer.draw(frame, ship, undefined, undefined, tide)
    }
    await window.batch(warm, false, next)
    return window.batch(count, stage, next)
  }
  return describe(frames[warm])
}

// Both routes now share the same frame clock. Keep the real descent
// camera and projection. Vault transforms, skinning and submission
// are included in the timed render. Building the camera track is not.
async function recordDescent({ view, warm, count }) {
  const { renderer, look, w, h } = window.capture
  const { Descent } = await import('/src/flight/descent.ts')
  const at = {
    spark: 10, currents: 23, wave: 40, silk: 53, gallery: 83, coast: 121, gate: 148,
    spiral: 198, nursery: 218, wake: 229, binary: 237, merger: 250.75,
    front: 255, fall: 260.5, focus: 265, opening: 271, reveal: 275, song: 284, leap: 300,
  }
  if (!Object.hasOwn(at, view)) throw Error('Unknown descent view: ' + view)
  const descent = new Descent([0, 0.26, 0.966])
  const frames = []
  for (let i = -warm; i < count; i++) {
    descent.elapsed = at[view] + i / 60
    frames.push(descent.frame(w / h, h, look).frame.slice())
  }
  const first = frames[warm]
  if (first[32] >= -1 || first[3] !== at[view]) throw Error('Missed ' + view)
  window.replay = async stage => {
    let cursor = 0
    const draw = () => renderer.descend(frames[cursor++])
    await window.batch(warm, false, draw)
    return window.batch(count, stage, draw)
  }
  return { insideSec: first[3], chapter: -first[32], actor: first[19] > 0 }
}

const quantile = (a, q) => a.toSorted((a,b) => a-b)[Math.ceil(a.length * q) - 1]
const digits = v => Number(v.toFixed(3))

const warm = 16, count = 12
async function measure(page, view, route) {
  const position = () => page.evaluate(view => window.stage(view), view)
  const pose = replay ? await page.evaluate(descent ? recordDescent : record, { view, route, warm, count }) : await position()
  async function series(stage) {
    if (!replay) {
      if (stage) await position()
      await page.evaluate(n => window.batch(n, false), warm)
    }
    const samples = []
    for (let i=0; i<rounds; i++) {
      const result = replay ? await page.evaluate(stage => window.replay(stage), stage) :
        await page.evaluate(([n, stage]) => window.batch(n, stage), [count, stage])
      samples.push(result)
    }
    return samples
  }
  const samples = await series(false)
  const times = samples.map(s => s.ms)
  const parts = {}
  if (profiling) {
    const stages = new Set(samples.flatMap(s => s.stages))
    for (const stage of stages) {
      const partial = await series(stage)
      parts[stage] = digits(quantile(times,0.5) - quantile(partial.map(s => s.ms),0.5))
    }
  }
  return { view, ...pose, p50ms: digits(quantile(times, 0.5)), p95ms: digits(quantile(times, 0.95)),
    cpuMs: digits(quantile(samples.map(x => x.cpu), 0.5)), omitDeltaMs: parts }
}

function routes(view, info) {
  if (!approach) return [undefined]
  if (view === 'start') return ['control']
  const star = !info.compact && info.quality !== 'Performance'
  if (view === 'impact') {
    if (!star) throw Error('impact requires the stellar opening. Omit --phone and use QUALITY=Auto.')
    return ['star']
  }
  return star ? ['direct', 'star'] : ['direct']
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
  if (!gl) await page.evaluate(installProfile, profiling)
  const info = await page.evaluate(setup, {
    w: Number(process.env.W || (mobile ? 585 : 1440)), h: Number(process.env.H || (mobile ? 1266 : 900)),
    quality: process.env.QUALITY || 'Auto', gl, replay, descent,
  })
  if (replay) Object.assign(info, { replayHz: 60, warmupFrames: warm, timedFrames: count, cpuScope: 'renderer' })
  console.log(JSON.stringify(info))
  for (const view of cases) {
    for (const route of routes(view, info)) console.log(JSON.stringify(await measure(page, view, route)))
  }
  if (errors.length) throw Error(errors.join('\n'))
} finally {
  await browser?.close()
  await server.close()
}
