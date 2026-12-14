import assert from 'node:assert/strict'
import { ARRIVAL, CROSSING, FULL_SHADOW } from '../../src/flight/descent.ts'
import { LIMIT } from '../../src/flight/free.ts'
import { TOUR_DURATION, TOUR_LEAD_IN } from '../../src/flight/tour.ts'
import { uniformFloats } from '../../src/render/inspiral.ts'
import { count, offset } from '../../src/knuffi/joints.ts'

// Exercise the real launch, scheduler, controls and route at 60 Hz.
// Sample graphics calls at landmarks to avoid drawing minutes of
// redundant frames. Report submission counts, not a synthetic frame rate.
function instrument({ phone, starSize, poseSize, limit, arrival, replay, rate }) {
  const pending = []
  const frames = {}
  const log = { frames, requests: [], orbit: 0, stars: 0, poses: [], samples: 0 }
  let clock = 0, previous, bearing = 0, phase = 0

  // Count uploads at the backend, including actual mouth motion at the
  // destination. A director cue alone doesn't prove the performer ran.
  const api = phone ? WebGL2RenderingContext.prototype : GPUQueue.prototype
  const key = phone ? 'bufferSubData' : 'writeBuffer'
  const upload = api[key]
  api[key] = function (buffer, byteOffset, data, ...rest) {
    if (data instanceof Float32Array) {
      if (data.length === starSize) log.stars++
      if (data.length === poseSize && data[3] >= arrival) log.poses.push(data[24])
    }
    return upload.call(this, buffer, byteOffset, data, ...rest)
  }

  if (!phone) {
    const original = GPUDevice.prototype.createShaderModule
    GPUDevice.prototype.createShaderModule = function (options) {
      if (options.label === 'Descent') log.world = log.progress ?? -1
      return original.call(this, options)
    }
  }

  function star(tide) {
    if (tide[3] === 0 && tide[20] > 0) return 'rehearsal'
    log.launch ??= clock / rate
    if (tide[0] < log.age) throw Error('Second encounter during the uninterrupted Tour')
    log.age = tide[0]
    log.impact ||= tide[23] > 0.94 && tide[26] > 1
    log.settled ||= tide[21] === 0 && tide[20] > 65
    return 'star' + Math.floor(tide[20] / 6)
  }

  function exterior(f, tide) {
    if (phase || !f.every(Number.isFinite)) throw Error('Invalid or resumed exterior')
    const radius = Math.hypot(f[0], f[1], f[2])
    log.start ??= radius
    const theta = Math.atan2(f[0], f[2])
    const turn = theta - bearing
    // Count only the final uninterrupted inward spiral.
    if (radius > previous + 0.00001) throw Error('Retreated during the plunge')
    if (log.warm) log.orbit += Math.atan2(Math.sin(turn), Math.cos(turn))
    previous = radius
    bearing = theta
    if (tide) return star(tide)
    if (log.warm) return 'inward' + Math.floor(radius)
    if (f[21] > 0.95 && radius < 5) return 'inner'
    if (f[21] > 0.99 && Math.abs(f[1]) < 0.3) return 'low'
    return 'approach' + Math.floor(clock / 24)
  }

  function crossing(f) {
    const progress = -f[3]
    if (phase === 2 || progress <= log.progress || progress > 1) throw Error('Reversed or stalled crossing')
    if (!phase && !Object.is(f[3], -0)) throw Error('Skipped the start of the fade')
    if (!f.every(Number.isFinite) || f[32] < 0 || f[23] <= log.disk) throw Error('Lost the moving disk')
    phase = 1
    log.entry ??= clock
    log.progress = progress
    log.disk = f[23]
    return progress > 0.98 ? 'threshold' : 'cross' + Math.floor(progress * 6)
  }

  function interior(f) {
    if (!phase || !f.every(Number.isFinite)) throw Error('Invalid or skipped crossing')
    phase = 2
    log.inside ??= clock
    log.first ??= f[3]
    log.elapsed = f[3]
    return f[3] >= arrival ? 'song' + Math.floor(8 * f[3]) : 'fall' + Math.floor(f[3] / 4)
  }

  window.observeTour = (engine, canvas) => {
    // Keep the last few drive pixels. Downsampling a portrait phone
    // to a landscape thumbnail can miss the whole ship at the boundary.
    const probe = new OffscreenCanvas(1, 1)
    const ctx = probe.getContext('2d', { willReadFrequently: true })
    let submission
    function render(label, draw, force = false) {
      if (!force && frames[label]) return
      draw()
      submission = engine.submitted?.()
      if (submission) pending.push(submission)
      const { width, height } = canvas
      if (probe.width !== width) probe.width = width
      if (probe.height !== height) probe.height = height
      ctx.drawImage(canvas, 0, 0)
      const pixels = ctx.getImageData(0, 0, width, height).data
      let sum = 0, peak = 0, lit = 0
      for (let i = 0; i < pixels.length; i += 4) {
        const bright = Math.max(pixels[i], pixels[i + 1], pixels[i + 2])
        if (bright > 30) lit++
        sum += bright
        peak = Math.max(peak, bright)
      }
      frames[label] = { sum, peak, lit }
      log.samples++
    }
    return {
      ...engine,
      prepare(effect, shadow) {
        log.requests.push(effect)
        if (effect === 'descent') log.warm = { clock, radius: previous }
        const ready = engine.prepare(effect, shadow)
        // World translation waits for a black submission. Let the
        // synthetic clock reach that frame before draining the work.
        if (effect === 'descent' && shadow) void shadow.then(() => pending.push(ready))
        else pending.push(ready)
        return ready
      },
      draw(f, ship, spin, weight, tide) {
        if (clock < 0) {
          if (tide) log.watched = tide[0]
          return
        }
        if (clock === 0 && replay && Math.hypot(f[0], f[1], f[2]) < 47.9) {
          throw Error('Star replay lost the wide opening')
        }
        const label = f[3] < 0 || Object.is(f[3], -0) ? crossing(f) : exterior(f, tide)
        const edge = !phase && previous < limit + 0.005
        render(edge ? 'edge' : label, () => engine.draw(f, ship, spin, weight, tide), edge)
      },
      descend(f) {
        render(interior(f), () => engine.descend(f))
      },
      submitted() {
        const work = submission
        submission = undefined
        return work
      },
    }
  }

  const lead = replay ? 30 * 60 : 0
  window.playTour = async seconds => {
    const native = window.requestAnimationFrame
    let next
    window.requestAnimationFrame = fn => { next = fn; return 1 }
    try {
      document.querySelector('#start').click()
      for (let speed = 1; speed < rate; speed *= 2) document.querySelector('#playback-speed').click()
      if (replay) {
        document.querySelector('#camera').click()
        document.querySelector('[data-camera="Wide"]').click()
      }
      for (let tick = 0; tick < 60 * seconds + lead; tick++) {
        // Exterior landmarks are in simulation seconds. Admission
        // uses real seconds so graphics work still has to pass rehearsal.
        clock = (tick - lead) * rate / 60
        if (clock === 0 && replay) {
          document.querySelector('#respawn').click()
          log.camera = document.querySelector('#camera').getAttribute('aria-label')
        }
        const callback = next
        next = undefined
        if (!callback) throw Error('Stopped at ' + clock)
        callback((tick + 1) * 1000 / 60)
        // Allow real compile jobs and submitted frames to finish before
        // stepping the virtual clock. Late jobs are covered by descent.mjs.
        // WebGL has no submission promise, but the effect's readiness
        // callback still needs its normal microtask turn between frames.
        await Promise.all(pending.splice(0))
        if (log.elapsed >= arrival + 2.5) break
      }
      return { ...log, radius: previous, ...document.body.dataset }
    } finally {
      window.requestAnimationFrame = native
    }
  }
}

function opening(log, phone) {
  assert.ok(Math.abs(log.start - 48) < 0.01 && log.frames.approach0.peak > 100)
  assert.deepEqual(log.requests, phone ? ['descent'] : ['star', 'descent'])
  const extra = log.entry - TOUR_LEAD_IN - TOUR_DURATION
  if (phone) {
    assert.equal(log.stars, 0)
    assert.ok(Math.abs(extra) < 0.05, 'Opening waited for a disabled visitor')
  } else {
    assert.ok(log.launch < 2 && log.stars > 10 && log.impact && log.settled, 'Incomplete disruption')
    assert.ok(extra > 55 && extra < 67, 'Lost the slow push while the star was visible')
  }
}

function passage({ edge, cross0, cross2, cross4, threshold, fall0, fall1, fall2 }) {
  assert.ok(edge.lit > 10 && Math.abs(cross0.lit / edge.lit - 1) < 0.05, 'cut at the start of the crossing')
  assert.ok(edge.peak > 180 && cross0.peak > 180, 'lost the ship against the shadow')
  assert.ok(cross0.sum > cross2.sum && cross2.sum > cross4.sum && cross4.sum > 0, 'lost the gradual fade')
  assert.equal(threshold.peak, 0, 'last exterior frame must be black')
  assert.equal(fall0.peak, 0, 'first interior frame must be black')
  assert.equal(fall1.peak, 0, 'black did not hold')
  assert.ok(fall2.sum > 0, 'light never returned')
}

function verify(log, phone, rate) {
  const { frames, warm, entry } = log
  assert.equal(log.mode, 'tour')
  assert.equal(log.descent, 'arrival')
  opening(log, phone)
  if (!phone) assert.ok(log.world >= -FULL_SHADOW, 'world compilation interrupted the approach')
  assert.ok(frames.low.peak > 100 && frames.inner.peak > 100)
  assert.ok(warm.radius > 3.5 && warm.radius < 4.55 && entry - warm.clock > 10, 'Late or premature prewarm')
  assert.ok(log.orbit > 2 * Math.PI && Math.abs(log.radius - LIMIT) < 0.005, 'Lost the spiral')
  passage(frames)
  const tolerance = Math.max(0.02, rate / 60)
  assert.ok(Math.abs(log.inside - entry - CROSSING) < tolerance, 'clock stalled at the horizon')
  assert.ok(log.first >= CROSSING && log.first < CROSSING + tolerance && frames.fall3.peak > 80)
  assert.ok(log.poses.length >= 20 && Math.max(...log.poses) > 0.5 && Math.min(...log.poses) < 0.2,
    'Missing live performance after arrival')
}

export async function tour(browser, baseURL, { phone = false, replay = false, rate = 1 } = {}) {
  const page = await browser.newPage({
    baseURL, hasTouch: phone, isMobile: phone,
    viewport: phone ? { width: 360, height: 640 } : { width: 640, height: 400 },
  })
  const errors = [], shaders = []
  page.on('request', request => {
    const path = new URL(request.url()).pathname
    if (/\/(tides|singer)\.wgsl$/.test(path)) shaders.push(path)
  })
  page.on('pageerror', e => errors.push(e.message))
  page.on('console', m => {
    if (m.type() === 'error' || /validation error|invalid_operation/i.test(m.text())) errors.push(m.text())
  })
  const module = phone ? '/src/gl.ts' : '/src/gpu.ts'
  const create = phone ? 'createGL' : 'createGPU'
  try {
    await page.addInitScript(instrument, { phone, starSize: uniformFloats, poseSize: offset(count),
      limit: LIMIT, arrival: ARRIVAL, replay, rate })
    await page.route('**' + module, route => route.fulfill({
      contentType: 'text/javascript',
      body: `import { ${create} as open } from '${module}?real'
        export async function ${create}(canvas, assets, lost) {
          return window.observeTour(await open(canvas, assets, lost), canvas)
        }`,
    }))
    await page.goto(phone ? '/?gl' : '/')
    await page.locator('#boot').waitFor({ state: 'detached' })
    assert.equal(await page.locator('html').getAttribute('data-renderer'), phone ? 'WebGL 2' : 'WebGPU')
    assert.deepEqual(shaders, [], 'Optional shader downloaded before launch')
    await page.locator('#start-sound').click()
    const log = await page.evaluate(seconds => window.playTour(seconds), TOUR_LEAD_IN + TOUR_DURATION + ARRIVAL + 95)
    assert.deepEqual(errors, [])
    assert.equal(shaders.some(path => path.endsWith('/tides.wgsl')), !phone)
    if (replay) {
      assert.ok(log.watched > 25, 'did not interrupt a star in flight')
      assert.equal(log.camera, 'Wide')
    }
    verify(log, phone, rate)
    console.log(phone ? 'Compact' : 'Desktop', 'unsteered Tour', {
      rate, sampled: log.samples, uploads: log.stars, prewarm: log.warm.clock, entry: log.entry, poses: log.poses.length,
    })
  } finally {
    await page.close()
  }
}
