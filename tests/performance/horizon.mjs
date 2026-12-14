import assert from 'node:assert/strict'

// Some drivers specialize the program on the first draw for each
// blend state. Ensure none of these first uses land on visible motion.
function observePipelines() {
  if (window.engine.name !== 'WebGL 2') return
  const api = WebGL2RenderingContext.prototype
  const original = new Map()
  const modes = new Map()
  let count = 0
  function observe(gl) {
    const program = gl.getParameter(gl.CURRENT_PROGRAM)
    const blend = gl.isEnabled(gl.BLEND)
      ? [gl.BLEND_SRC_RGB, gl.BLEND_DST_RGB, gl.BLEND_SRC_ALPHA, gl.BLEND_DST_ALPHA].map(i => gl.getParameter(i)).join()
      : 'opaque'
    if (!modes.has(program)) modes.set(program, new Set())
    const known = modes.get(program)
    if (!known.has(blend)) count++
    known.add(blend)
  }
  for (const method of ['drawArrays', 'drawArraysInstanced', 'drawElements']) {
    const fn = api[method]
    original.set(method, fn)
    api[method] = function (...args) {
      observe(this)
      return fn.apply(this, args)
    }
  }
  window.checkDraws = () => {
    const early = count
    for (const t of [7, 18, 280]) window.imageAt({ view: 'dive', t })
    for (const [method, fn] of original) api[method] = fn
    if (count !== early) throw Error((count - early) + ' GL pipelines first used after the reveal')
  }
}

// Drive the actual camera through the handoff. Pilot keeps the ship
// out of the motion measurement. Only aggregate pixel counts leave here.
async function crossing(tour) {
  const { Flight } = await import('/src/flight.ts')
  const { CROSSING } = await import('/src/flight/descent.ts')
  const { engine, pixels, viewSize: { width, height } } = window
  const aspect = width / height
  const f = new Flight()
  f.preset(tour ? 'tour' : 'dive', aspect)
  f.camera = 'Pilot'
  const still = { thrust: 0, turn: 0, rise: 0, yaw: 0, pitch: 0, boost: false }
  const look = [0.35, 1.7, 1.3, 1.5, 1]
  for (let i = 0; i < 145 * 60 && !f.descent; i++) f.update(1 / 60, still)
  if (!f.descent) throw Error('Missed the crossing')

  // At zero fade the renderer must give the same image as a regular
  // exterior exposure at this exact pose and disk time.
  const reference = f.frame(aspect, height, look).frame.slice()
  reference[3] = reference[23]
  engine.draw(reference, null, 0.6, 1)
  const before = pixels()
  let clock = -Infinity
  function render(t) {
    f.update(t - f.descent.elapsed, still)
    const { frame, ship } = f.frame(aspect, height, look)
    if (t < CROSSING) {
      if (frame[32] < 0 || !Object.is(frame[3], Math.fround(-t / CROSSING))) throw Error('Bad fade at ' + t)
      if (!(frame[23] > clock)) throw Error('Frozen disk at ' + t)
      clock = frame[23]
      engine.draw(frame, ship, 0.6, 1)
    } else {
      if (frame[32] >= 0 || frame[3] !== Math.fround(t)) throw Error('Bad interior clock at ' + t)
      engine.descend(frame)
    }
    const result = pixels()
    // Isolate the sky from the reflection on the pilot's glass.
    if (t >= 2.125 && t < 3) {
      frame[24] = 0
      engine.draw(frame, null, 0.6, 1)
      result.sky = pixels().peak
    }
    return result
  }
  if (tour) return [0, 0.5, 1.5, 2.75, 3, 5.9, 6, 6.15].map(render)
  const duration = CROSSING - 0.25
  const steps = Array.from({ length: 25 }, (_, i) => duration * i / 24)
  const fade = steps.map(render)
  // At the last exterior pose the sky must be completely dark,
  // even if we render with the ordinary, positive exterior clock.
  const raw = f.frame(aspect, height, look).frame.slice()
  raw[3] = raw[23]
  engine.draw(raw, null, 0.6, 1)
  const shadow = pixels()
  // Keep one useful warm-up draw. A black image alone cannot tell
  // whether we are still running the entire scene and bloom pyramid.
  const gpu = engine.name === 'WebGPU'
  const api = gpu ? GPURenderPassEncoder.prototype : WebGL2RenderingContext.prototype
  const method = gpu ? 'draw' : 'drawArrays'
  const draw = api[method]
  let calls = 0, dark
  try {
    api[method] = function (...args) {
      calls++
      return draw.apply(this, args)
    }
    dark = [CROSSING - 0.125, CROSSING, CROSSING + 0.125, 4, 5, 5.9, 6].map(t => {
      calls = 0
      return { ...render(t), calls }
    })
  } finally {
    api[method] = draw
  }
  window.checkDraws?.()
  const light = [6.15, 6.85, 8.1, 10.5].map(render)
  const flight = Array.from({ length: 12 }, (_, i) => render(10.625 + i / 8))
  return { before, shadow, fade, dark, light, flight, area: width * height }
}

// Re-expose the sky with the ship absent and the brightest settings.
// This distinguishes a turn into the shadow from a fade over the ring.
async function shadowProbe() {
  const { Flight } = await import('/src/flight.ts')
  const { TOUR_DURATION, TOUR_LEAD_IN } = await import('/src/flight/tour.ts')
  const { engine, pixels, viewSize: { width, height } } = window
  const aspect = width / height
  const f = new Flight()
  const controls = { thrust: 0, turn: 0, rise: 0, yaw: 0, pitch: 0, boost: false }
  const look = [0.35, 1.7, 1.3, 1.5, 1]
  function check(mode, ratio = aspect) {
    const sky = f.frame(ratio, height, [2.5, 3, 3, 3, 1]).frame.slice()
    sky[3] = sky[23]
    sky[24] = sky[32] = sky[34] = 0
    for (const spin of [0, 0.6, 0.999]) {
      engine.draw(sky, null, spin, 1)
      const { peak } = pixels()
      if (peak !== 0) throw Error('Light visible in ' + mode + ' at ' + ratio + ' and spin ' + spin + ', peak ' + peak)
    }
  }
  f.preset('tour', aspect)
  f.camera = 'Wide'
  const last = []
  for (let i = 0; i < 60 * (TOUR_DURATION + TOUR_LEAD_IN + 1) && !f.descent; i++) {
    f.update(1 / 60, controls)
    if (f.radius > 2.38 || i % 6 !== 0) continue
    const sky = f.frame(aspect, height, look).frame
    sky[24] = sky[32] = sky[34] = 0
    engine.draw(sky, null, 0.6, 1)
    last.push(pixels().brightness / (width * height))
  }
  if (!f.descent) throw Error('Missed the Tour crossing')
  check('Tour')
  // A diagonal field that works at 16:10 can expose a faint part of
  // the equatorial arc at high spin on an ultrawide monitor.
  check('Tour', 32 / 9)
  // Track the last resolvable lights between half a second and a
  // second and a half after the sky falls away. A source crossing a
  // single pixel must not flash its whole bloom on and off.
  const light = []
  f.update(0.5, controls)
  for (let i = 0; i <= 60; i++) {
    const { frame, ship } = f.frame(aspect, height, look)
    engine.draw(frame, ship, 0.6, 1)
    light.push(pixels().brightness)
    f.update(1 / 60, controls)
  }
  f.preset('dive', aspect)
  f.camera = 'Wide'
  f.drag(Math.PI, -0.45)
  controls.thrust = 1
  for (let i = 0; i < 600 && !f.descent; i++) f.update(1 / 60, controls)
  if (!f.descent) throw Error('Missed the oblique crossing')
  f.update(2.75, controls)
  check('Free Flight')
  check('Free Flight', 32 / 9)
  return { light, last }
}

function moving(frames) {
  for (const frame of frames) {
    assert.ok(frame.lit > 500 && frame.mean > 1, 'lost light during motion')
    assert.ok(frame.changed > 120, 'motion stalled')
  }
}

function emergence([first, point, narrow, wide], area) {
  assert.ok(first.peak < 45, 'hard onset after black')
  assert.ok(point.core > 25 && point.lit < 0.006 * area && point.mean < 1, 'expected a tiny central light')
  assert.ok(narrow.lit > point.lit && narrow.lit < 0.08 * area, 'point opened too soon')
  assert.ok(wide.lit > narrow.lit, 'point did not expand')
}

function checkBlackout(fade, dark) {
  for (const frame of fade.slice(17)) assert.equal(frame.sky ?? frame.peak, 0, 'ring still in view')
  const reflection = fade.slice(17, 24)
  assert.ok(reflection[0].peak < 25 && reflection.at(-2).brightness > 0, 'missing final Pilot reflection')
  for (let i = 1; i < reflection.length; i++) {
    assert.ok(reflection[i].brightness < reflection[i-1].brightness, 'reflection did not dim')
  }
  for (const frame of [fade[24], ...dark]) assert.equal(frame.peak, 0, 'light leaked into black')
  assert.equal(dark[0].calls, 0, 'exterior still rendering after last light')
  assert.ok(dark[1].calls > 0, 'interior needs a warm frame before the reveal')
  assert.ok(dark.slice(2).every(frame => !frame.calls), 'shading the scene during black')
}

export async function horizon(page) {
  await page.evaluate(observePipelines)
  const { light: levels, last } = await page.evaluate(shadowProbe)
  // The final fractions of a display level should disappear gradually,
  // without stepping the entire unlit field down a count at once.
  assert.ok(last[0] > 1 && last.at(-1) === 0, 'missing approach to darkness')
  for (let i = 1; i < last.length; i++) {
    const drop = last[i - 1] - last[i]
    assert.ok(drop >= -0.01 && drop < 0.42, 'stepped black level ' + last.slice(i - 1, i + 1))
  }
  assert.ok(levels[0] > 30000 && levels.at(-1) > 1000 && levels[0] > 4 * levels.at(-1),
    'ship lights failed to recede into the dark')
  const flutter = levels.slice(1, -1).map((value, i) => {
    const mid = 0.5 * (levels[i] + levels[i + 2])
    return Math.abs(value - mid) / mid
  }).sort((a, b) => b - a)
  assert.ok(flutter[2] < 0.06 && flutter[0] < 0.115, 'flicker in the last light ' + flutter.slice(0, 3))
  const { before, shadow, fade, dark, light, flight, area } = await page.evaluate(crossing)
  assert.ok(before.hot > 100, 'no escaping rays to test')
  assert.equal(shadow.peak, 0, 'escaped light still behind the transition')
  assert.equal(fade[0].changed, 0, 'jump between flight and crossing')
  assert.ok(fade[6].hot < before.hot, 'shadow has to grow as we move inward')
  const early = fade.slice(1, 8)
  moving(early)
  // A frozen exposure can lose light everywhere, but cannot brighten
  // pixels as the moving ring sweeps past them.
  assert.ok(early.filter(f => f.flux > 1800).length >= 6, 'faded a frozen ring')
  assert.ok(before.mean > fade[6].mean && fade[6].mean > fade[12].mean, 'shadow did not fill the screen')
  assert.ok(fade[6].peak > 185, 'last escaping rays dimmed before leaving the frame')
  checkBlackout(fade, dark)
  emergence(light, area)
  moving(flight)
  assert.ok(flight.at(-1).lit > light[2].lit, 'light never opened up')

  checkPilot(await page.evaluate(crossing, true))
}

function checkPilot(pilot) {
  assert.equal(pilot[0].changed, 0, 'Pilot cut at crossing')
  assert.ok(pilot[0].peak > 20 && pilot[0].peak < 75, 'Pilot lost the dim reflection')
  assert.ok(pilot[3].brightness > 0 && pilot[3].sky === 0, 'Pilot lost light early or still saw the rim')
  for (let i = 1; i < 4; i++) assert.ok(pilot[i].brightness < pilot[i-1].brightness)
  for (const shot of pilot.slice(4, 7)) assert.equal(shot.peak, 0, 'Pilot blackout')
  assert.ok(pilot[7].peak > 0 && pilot[7].peak < 45, 'Pilot missed first light')
}
