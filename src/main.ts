import { Flight } from './flight.ts'
import { Soundscape } from './sound.ts'
import { AutoScale, dimensions } from './render/resolution.ts'
import { FramePacer } from './render/pacing.ts'
import { compactDevice, loadAssets, type Renderer } from './renderer.ts'
import { input } from './input.ts'
import { Hud } from './hud.ts'
import './runtime.css'

const canvas = document.querySelector<HTMLCanvasElement>('#space')!
const boot = document.createElement('div')
boot.id = 'boot'
boot.setAttribute('role', 'status')
boot.setAttribute('aria-label', 'Starting simulation')
document.body.append(boot)

let stopped = false
function fail(error: unknown) {
  console.error(error)
  stopped = true
  sound.setPaused(true)
  boot.className = 'error'
  boot.textContent =
    'Graphics unavailable. Enable hardware acceleration and use a browser with WebGPU or WebGL 2.'
  const retry = document.createElement('button')
  retry.textContent = 'Try again'
  retry.onclick = () => location.reload()
  boot.append(retry)
  document.body.append(boot)
}

const flight = new Flight()
const sound = new Soundscape()
const hud = new Hud(
  flight,
  (paused) => sound.setPaused(paused || document.hidden),
  (enabled) => sound.setEnabled(enabled),
  () => flight.reset(),
)
const controls = input(canvas, hud, flight)
const params = new URLSearchParams(location.search)
const lowMotion = matchMedia('(prefers-reduced-motion: reduce)').matches

const compact = compactDevice()
async function renderer() {
  const useGPU = !params.has('gl') && navigator.gpu
  const backend = useGPU ? import('./gpu.ts') : import('./gl.ts')
  const [assets, module] = await Promise.all([loadAssets(compact), backend])
  try {
    if ('createGPU' in module) {
      try {
        return await module.createGPU(canvas, assets, () => fail(new Error('WebGPU device lost')))
      } catch (e) {
        console.warn('WebGPU initialization failed', e)
      }
    }
    const { createGL } = 'createGL' in module ? module : await import('./gl.ts')
    canvas.addEventListener('webglcontextlost', fail)
    return await createGL(canvas, assets)
  } finally {
    assets.sky.close()
    assets.plasma.close()
  }
}

function run(engine: Renderer) {
  document.documentElement.dataset.renderer = engine.name
  const view = params.get('view') || 'tour'
  flight.preset(view, canvas.clientWidth / Math.max(1, canvas.clientHeight))
  if (params.get('hud') === '0') hud.setHidden(true)
  if (lowMotion && !hud.hidden) hud.togglePause()
  let previous = 0,
    start = 0,
    count = 0,
    fps = 0
  const adaptive = new AutoScale(compact, engine.canTrace)
  const pacing = new FramePacer()
  let traceWeight = 0
  let dirty = true,
    first = true
  let currentScale = ''
  const observe = new ResizeObserver(() => {
    dirty = true
  })
  observe.observe(canvas)
  const wake = () => {
    dirty = true
  }
  window.addEventListener('input', wake)
  window.addEventListener('click', wake)
  window.addEventListener('keydown', wake)
  document.addEventListener('visibilitychange', () => {
    previous = start = count = 0
    sound.setPaused(document.hidden || hud.paused)
    dirty = true
  })

  function size() {
    const dpr = window.devicePixelRatio
    const [width, height] = dimensions(
      canvas.clientWidth,
      canvas.clientHeight,
      dpr,
      hud.quality,
      compact,
      adaptive.level,
    )
    if (
      first ||
      canvas.width !== width ||
      canvas.height !== height ||
      currentScale !== hud.quality + ':' + dpr
    ) {
      canvas.width = width
      canvas.height = height
      engine.resize(width, height, hud.quality)
    }
    currentScale = hud.quality + ':' + dpr
  }
  function meter(now: number) {
    if (!start) start = now
    if (now - start < 500) return
    fps = Math.round((count * 1000) / (now - start))
    const target = pacing.target(now - start)
    if (!hud.paused && hud.quality === 'Auto' && adaptive.observe(fps, target, pacing.headroom)) dirty = true
    count = 0
    start = now
    hud.update(engine.name, hud.paused ? 0 : fps, traceWeight > 0)
  }
  function present() {
    if (first || dirty || count % 6 === 0) hud.update(engine.name, hud.paused ? 0 : fps, traceWeight > 0)
    if (first) {
      first = false
      boot.classList.add('done')
      setTimeout(() => {
        if (!stopped) boot.remove()
      }, 500)
    }
    dirty = false
    count++
  }
  function tick(now: number) {
    if (stopped) return
    requestAnimationFrame(tick)
    if (document.hidden) return
    meter(now)
    if (currentScale !== hud.quality + ':' + devicePixelRatio) dirty = true
    if (hud.paused) previous = now
    if (hud.paused && !dirty) return
    if (!pacing.admit(now)) return
    const elapsed = previous ? (now - previous) / 1000 : 0
    previous = now
    if (dirty) size()
    const dt = hud.paused ? 0 : Math.min(0.065, elapsed) * hud.rate
    const movement = controls()
    flight.update(dt, movement)
    sound.update(flight.throttle, flight.boost, Math.min(1, 3 / flight.radius), flight.surf, flight.surge)
    const { frame, ship } = flight.frame(canvas.width / canvas.height, canvas.height, hud.look)
    traceWeight = adaptive.lens(hud.quality, elapsed, hud.spin)
    engine.draw(frame, ship, hud.spin, traceWeight)
    pacing.track(engine.submitted?.())
    present()
  }
  requestAnimationFrame(tick)
}
renderer().then(run).catch(fail)
