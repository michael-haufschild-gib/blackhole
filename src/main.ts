import { Flight, isSteering } from './flight.ts'
import { Effect } from './render/effect.ts'
import { Tides } from './render/tides.ts'
import { CROSSING, FLIGHT_STEP, FULL_SHADOW } from './flight/descent.ts'
import { Soundscape } from './sound.ts'
import { AutoScale, dimensions } from './render/resolution.ts'
import { FramePacer } from './render/pacing.ts'
import { compactDevice, loadAssets, type Renderer } from './renderer.ts'
import { input } from './input.ts'
import { Hud } from './hud.ts'
import './runtime.css'

let canvas = document.querySelector<HTMLCanvasElement>('#space')!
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
  document.querySelector<HTMLDialogElement>('dialog:modal')?.close()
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
const sound = new Soundscape(() => hud.soundUnavailable())
function pause(paused: boolean) {
  sound.setPaused(paused || document.hidden)
}

const hud = new Hud(flight, pause, enabled => sound.setEnabled(enabled), () => flight.reset())
const params = new URLSearchParams(location.search)

const compact = compactDevice()
async function renderer() {
  const useGPU = !params.has('gl') && navigator.gpu
  const backend = useGPU ? import('./gpu.ts').catch(error => {
    console.warn('WebGPU module unavailable', error)
    return import('./gl.ts')
  }) : import('./gl.ts')
  const [assets, module] = await Promise.all([loadAssets(compact), backend])
  try {
    if ('createGPU' in module) {
      try {
        return await module.createGPU(canvas, assets, () => fail(new Error('WebGPU device lost')))
      } catch (e) {
        console.warn('WebGPU initialization failed', e)
        // A failed configure() still locks this surface to WebGPU.
        // Replace it before binding controls and the resize observer.
        const replacement = canvas.cloneNode(false) as HTMLCanvasElement
        canvas.replaceWith(replacement)
        canvas = replacement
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
  if (!flight.preset(view, canvas.clientWidth / canvas.clientHeight)) flight.tour()
  if (params.get('hud') === '0') hud.setHidden(true)
  let controls: ReturnType<typeof input>
  let previous = 0,
    start = 0,
    count = 0,
    fps = 0
  const adaptive = new AutoScale(compact, engine.canTrace)
  const tides = new Tides(compact, view === 'star')
  // A request can outlive its flight while the optional shaders load.
  flight.onReset = () => tides.reset()
  const pacing = new FramePacer()
  function resetMeter() {
    start = count = 0
    pacing.reset()
  }
  const star = new Effect(async () => {
    await engine.prepare('star')
    // Measure the full stellar workload before the first light.
    tides.prepare()
    resetMeter()
  }, error => {
    console.warn('Star unavailable', error)
    if (!flight.descent) hud.notice('Star unavailable. Press ★ to retry.')
  })
  let requestedBy: Flight['descent']
  let permitLink: (() => void) | undefined
  const passage = new Effect(() => {
    requestedBy = flight.descent
    // A late success can complete a pending resize even while paused.
    // Handle failures on a visible frame, never in a hidden tab.
    const shadow = new Promise<void>(resolve => { permitLink = resolve })
    return engine.prepare('descent', shadow).finally(wake)
  }, error => console.warn('Descent unavailable', error))
  const interior = new AutoScale(compact)
  let inside = false
  let waitingSince: number | undefined
  if (!compact) hud.enableStar(() => {
    if (hud.quality === 'Performance') return 'Star disabled in Performance mode'
    if (flight.touring && !flight.opening && !tides.ready) return 'Star unavailable until frame rate recovers'
    const retry = star.retry()
    // On Tour the camera and score need the full encounter again.
    // Retiring just the star would send the director straight to the disk.
    if (flight.touring) hud.setMode('tour')
    else tides.respawn()
    if (hud.paused) return 'Star queued for resume'
    if (!tides.ready && flight.time > 2) return 'Star queued until frame rate recovers'
    if (retry) return 'Loading star…'
  })
  let traceWeight = 0
  let dirty = true,
    first = true
  let currentScale = ''
  let paused = hud.paused
  const observe = new ResizeObserver(() => {
    dirty = true
    if (!controls && !stopped) preview()
  })
  observe.observe(canvas)
  const wake = () => {
    dirty = true
  }
  window.addEventListener('input', wake)
  window.addEventListener('click', wake)
  window.addEventListener('keydown', wake)
  document.addEventListener('visibilitychange', () => {
    previous = 0
    resetMeter()
    pause(hud.paused)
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
      inside ? interior.level : adaptive.level,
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
    if (!start) {
      start = now
      count = 0
    }
    if (now - start < 500) return
    fps = Math.round((count * 1000) / (now - start))
    const target = pacing.target(now - start)
    if (!hud.paused && !flight.descent) adapt(target)
    if (!hud.paused && inside && hud.quality === 'Auto' && interior.observe(fps, target)) dirty = true
    count = 0
    start = now
    hud.update(engine.name, hud.paused ? 0 : fps, traceWeight > 0)
  }
  function adapt(target: number) {
    const auto = hud.quality === 'Auto'
    const full = !auto || (adaptive.level === 1 && (!engine.canTrace || !hud.spin || traceWeight === 1))
    tides.observe(fps, full, flight.opening)
    if (tides.ready && hud.quality !== 'Performance' && tides.canPrepare(flight.radius)) star.prepare()
    if (auto && adaptive.observe(fps, target, pacing.headroom)) dirty = true
  }
  function preparePassage() {
    const dive = flight.descent
    if (!dive) {
      if (flight.approaching) passage.prepare()
      return
    }
    // A failed prewarm, or a result from a previous flight, gets one
    // fresh attempt on entry. Only this flight's own failure can end it.
    if (passage.retry() && requestedBy === dive) {
      flight.reset()
      hud.setMode('start')
      hud.notice('Could not load the passage. Flight reset.')
      dirty = true
      return
    }
    passage.prepare()
  }
  function waiting() {
    const now = performance.now()
    waitingSince ??= now
    if (now - waitingSince >= 1000) {
      hud.notice('Loading passage…')
      waitingSince = Infinity
    }
  }
  function simulate(dt: number, rate: number) {
    // Keep turns, thrust and the tracking camera on short physics
    // steps even at 4×. Only submit the resulting pose to the GPU.
    const steering = controls()
    const steps = flight.descent ? 1 : Math.ceil(rate)
    for (let i = 0; i < steps; i++) {
      flight.update(dt / steps, steering, tides.age, rate)
      if (flight.descent) break
    }
  }

  function advance(dt: number, rate: number) {
    simulate(dt, rate)
    preparePassage()
    const crossed = !!flight.descent && flight.descent.elapsed >= CROSSING
    if (crossed && !passage.ready) waiting()
    else waitingSince = undefined
    const entered = crossed && passage.ready
    if (entered !== inside) dirty = true
    inside = entered
    if (dirty) size()
  }

  function encounter(frame: Float32Array, elapsed: number, rate: number) {
    if (inside) return
    traceWeight = adaptive.lens(hud.quality, elapsed, hud.spin)
    if (star.ready) return tides.event(frame, hud.quality, flight, traceWeight > 0, rate)
  }

  function render(elapsed: number, rate: number) {
    const { frame, ship } = flight.frame(canvas.width / canvas.height, canvas.height, hud.look, passage.ready)
    const tide = encounter(frame, elapsed, rate)
    sound.update({
      throttle: flight.throttle, boost: flight.boost, proximity: Math.min(1, 3 / flight.radius),
      surf: flight.surf, surge: flight.surge, starAge: tides.age, shock: tides.shock,
      tour: flight.tourScore, descent: flight.descent?.elapsed,
      // A glance into the sky changes the voicing. Only radial motion
      // toward the hole can bring in the crossing chord.
      heading: inside ? -frame[14] : -(frame[0]*frame[12] + frame[1]*frame[13] + frame[2]*frame[14]) / flight.radius,
      altitude: inside ? 0 : frame[1] / flight.radius,
      inbound: inside ? 0 : flight.inwardSpeed,
      rate, playback: 1,
    })
    if (inside) {
      engine.descend(frame)
    } else {
      engine.draw(frame, ship, hud.spin, traceWeight, tide)
      if (permitLink && frame[3] <= FULL_SHADOW) {
        permitLink()
        permitLink = undefined
      }
    }
    // Exclude driver warmup, then measure a full half-second of
    // invisible plasma with the same clock as the rest of Auto.
    if (tides.warming(tide)) resetMeter()
    pacing.track(engine.submitted?.(), hud.quality === 'Auto' ? engine.fence : undefined)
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
  // The score is created after Start, on the user's gesture. Hold the
  // opening frame until it can play, unless they mute or take control.
  let priming = false
  function preparingSound() {
    const hold = sound.preparing && flight.touring && flight.time === 0 && !isSteering(controls())
    if (priming !== hold) {
      priming = hold
      hud.preparingSound(hold)
      previous = 0
      resetMeter()
    }
    return hold
  }
  function active(now: number) {
    if (document.hidden) return false
    if (preparingSound()) {
      if (dirty) preview()
      return false
    }
    if (paused !== hud.paused) {
      paused = hud.paused
      previous = 0
      resetMeter()
    }
    meter(now)
    if (currentScale !== hud.quality + ':' + devicePixelRatio) dirty = true
    if (hud.paused) previous = now
    return (dirty || !hud.paused) && pacing.admit(now)
  }
  function tick(now: number) {
    if (stopped) return
    requestAnimationFrame(tick)
    if (!active(now)) return
    const elapsed = previous ? (now - previous) / 1000 : 0
    previous = now
    const dive = flight.descent
    const rate = dive?.rate(hud.rate) ?? hud.rate
    const step = dive ? dive.step(elapsed, rate, passage.ready) : Math.min(FLIGHT_STEP, elapsed) * rate
    advance(hud.paused ? 0 : step, rate)
    render(elapsed, rate)
    present()
  }
  // Draw one still. No flight clock, adaptive sampling, keyboard handlers
  // or background animation while the instructions are on screen.
  function preview() {
    size()
    render(0, hud.rate)
    present()
  }
  preview()
  // Link while the opening shot is still. Tides still admits the
  // visitor only after a healthy window of actual flight.
  if (engine.warmStar && flight.opening) star.prepare()
  hud.welcome(view === 'dive', () => {
    controls = input(canvas, hud, flight)
    count = 0
    requestAnimationFrame(tick)
  })
}
renderer().then(run).catch(fail)
