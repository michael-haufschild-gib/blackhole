// node tests/distant.mjs [--phone] [--detail]
import { createServer } from 'vite'
import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'

async function distant(compact) {
  const [{ Flight }, { createGPU }, { loadAssets }, { captureVolumes }] = await Promise.all([
    import('/src/flight.ts'), import('/src/gpu.ts'), import('/src/renderer.ts'), import('/tests/surf.mjs'),
  ])
  const canvas = document.createElement('canvas')
  canvas.width = compact ? 448 : 960
  canvas.height = compact ? 800 : 720
  const { opticalMotion } = await import('/tests/optics/shear.mjs')
  const { whiteSky, transmission } = await import('/tests/optics/transfer.mjs')
  const assets = await loadAssets(compact)
  assets.sky.close()
  assets.sky = whiteSky()
  const gpu = await createGPU(canvas, assets, () => { throw Error('WebGPU device lost') })
  const targets = captureVolumes(gpu, canvas)
  const { device, disk } = targets
  const { checkAtlas } = await import('/tests/optics/atlas.mjs')
  await checkAtlas(device, assets.atlas)
  if (!!gpu.canTrace === compact) throw Error('Unexpected Kerr tracing tier')
  if (!compact) {
    const { checkKerr } = await import('/tests/optics/kerr.mjs')
    await checkKerr(device)
  }
  const { width: w, height: h } = disk
  const bytesPerRow = Math.ceil(w * 8 / 256) * 256
  const buffer = device.createBuffer({
    size: bytesPerRow * h, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
  })
  const flight = new Flight()
  flight.camera = 'Pilot'
  const times = [0, 2.3, 5.4, 8.4]
  const views = [0, .04, .092, -.092, .25, -.25, .48, -.48].map(angle => ({ observer: 72, angle }))
  for (const observer of [72, 40, 19.65]) {
    views.push({ observer, angle: .463 }, { observer, angle: -.463 })
  }

  // Hold the 72 Rs reference lens fixed on both test displays. The
  // closer views widen to keep b <= 12 inside the vertical frame.
  const referenceLens = compact ? 0.20365715 : 0.144
  function frameAt({ observer, angle, redshift }, time) {
    flight.time = time
    const { frame } = flight.frame(canvas.width / canvas.height, canvas.height, [1, 1, 1, 1])
    frame[11] = observer < 72 ? Math.tan(Math.asin(12 * redshift / observer)) : referenceLens
    const c = Math.cos(angle), s = Math.sin(angle)
    frame.set([0, observer * s, observer * c])
    frame.set([1, 0, 0], 4)
    frame.set([0, c, -s], 8)
    frame.set([0, -s, -c], 12)
    return frame
  }

  // Independently propagate the Schwarzschild ray to its first equatorial
  // crossing. u = 1/r, u'' = 1.5 u² - u in orbital angle. This form
  // follows the ray continuously through periapsis to the far limb.
  function nodeRadius(observer, b, phi) {
    const step = phi / 48
    let u = 1 / observer
    let du = Math.sqrt(1 / (b * b) - u * u * (1 - u))
    du += .5 * step * u * (1.5 * u - 1)
    for (let i = 0; i < 48; i++) {
      u += step * du
      du += step * u * (1.5 * u - 1)
    }
    return 1 / u
  }

  function sampleRay({ observer, angle, redshift }, x, y) {
    const a = Math.hypot(x, y)
    const b = observer * a / (redshift * Math.sqrt(1 + a * a))
    // At zero inclination, central rays graze all radial bins at once.
    if (!angle) return { b, grazing: Math.abs(y * observer / redshift) < .12 }
    const ty = y * Math.cos(angle) / Math.max(1e-9, a)
    const phi = Math.atan2(Math.abs(Math.sin(angle)), -Math.sign(angle) * ty)
    return { b, r: phi < 1.25 && b > 0 ? nodeRadius(observer, b, phi) : 0 }
  }

  function samples() {
    return { n: 0, T: 0, Y: 0, opaque: 0, lit: 0 }
  }

  function add(bin, T, Y) {
    bin.n++
    bin.T += T
    bin.Y += Y
    if (T < .25) bin.opaque++
    if (Y > .25) bin.lit++
  }

  function classify(bins, { b, r, grazing }, T, Y) {
    if (grazing) return add(bins.shadow, T, Y)
    if (!(r >= 3.3 && r < 13.3)) return
    if (b < 2.35 && r < 11.6) add(bins.shadow, T, Y)
    if (r < 5.4) add(bins.core, T, Y)
    else if (r < 8.4) add(bins.middle, T, Y)
    else if (r < 11.6) add(bins.outer, T, Y)
    else add(bins.taper, T, Y)
  }

  // Include the entire lower arc, even its wings outside the central
  // strip used to estimate thickness. Mirror it when looking from below.
  function sampleArc(data, view, frame) {
    const arc = samples()
    const step = 2 * frame[11] / h
    const dx = 2 * frame[11] * frame[7] / w
    const limit = Math.tan(Math.asin(3.4 * view.redshift / view.observer))
    const ySign = -Math.sign(view.angle)
    const first = Math.floor(w * .5 - limit / dx)
    for (let j = 0; j < Math.ceil(limit / step); j++) {
      const iy = Math.floor(h * .5) - ySign * j - (ySign > 0 && h % 2 === 0 ? 1 : 0)
      const y = (h * .5 - iy - .5) * step
      for (let ix = first; ix < w - first; ix++) {
        const { b, r } = sampleRay(view, (ix + .5 - w * .5) * dx, y)
        const k = iy * bytesPerRow / 2 + ix * 4
        if (b >= 2.5 && b < 3.4 && r >= 3.4 && r < 8.4) {
          add(arc, data[k + 3], .2126 * data[k] + .7152 * data[k + 1] + .0722 * data[k + 2])
        }
      }
    }
    return arc
  }

  function tally(data, view, frame) {
    const { observer, angle, redshift } = view
    const bins = { shadow: samples(), core: samples(), middle: samples(), outer: samples(), taper: samples() }
    const step = 2 * frame[11] / h
    const span = Math.floor(1.25 * redshift / observer / (2 * frame[11] * frame[7] / w))
    const band = samples()
    for (let iy = 0; iy < h; iy++) {
      const y = (h * .5 - iy - .5) * step
      for (let ix = 0; ix < span * 2; ix++) {
        const sx = Math.floor((w - 2 * span) * .5) + ix
        const x = (2 * (sx + .5) / w - 1) * frame[7] * frame[11]
        const k = iy * bytesPerRow / 2 + sx * 4
        const Y = .2126 * data[k] + .7152 * data[k + 1] + .0722 * data[k + 2]
        const T = data[k + 3]
        add(band, T, Y)
        classify(bins, sampleRay(view, x, y), T, Y)
      }
    }
    if (Math.abs(angle) === .463) bins.arc = sampleArc(data, view, frame)
    // Equivalent vertical width in Rs on the observer plane.
    const scale = step * observer / redshift / (span * 2)
    return { bins, opaque: band.opaque * scale, lit: band.lit * scale }
  }

  async function measure({ observer, angle }, time) {
    const view = { observer, angle, redshift: Math.sqrt(1 - 1 / observer) }
    const frame = frameAt(view, time)
    gpu.draw(frame, null)
    const cmd = device.createCommandEncoder()
    cmd.copyTextureToBuffer({ texture: disk }, { buffer, bytesPerRow }, [w, h])
    device.queue.submit([cmd.finish()])
    await buffer.mapAsync(GPUMapMode.READ)
    const data = new Float16Array(buffer.getMappedRange())
    const values = tally(data, view, frame)
    buffer.unmap()
    return { observer, angle, time, ...values }
  }

  // A new time reinitializes the solver with the same warmup on each
  // device. Reuse that state at all inclinations for a matched comparison.
  const rows = []
  for (const time of times) {
    for (const view of views) rows.push(await measure(view, time))
  }
  buffer.destroy()
  const { inflow } = await import('/tests/optics/inflow.mjs')
  const bias = await inflow(gpu, targets, nodeRadius, canvas)
  const motion = opticalMotion(gpu, canvas, frameAt, nodeRadius)
  return { rows, w, h, motion, bias, transfer: await transmission(flight, gpu, targets) }
}

function summary(rows) {
  const fmt = n => +n.toFixed(3)
  const avg = key => fmt(rows.reduce((sum, row) => sum + row[key], 0) / rows.length)
  const result = { Rs: rows[0].observer, angle: rows[0].angle, time: rows.length > 1 ? 'mean' : rows[0].time }
  for (const name of Object.keys(rows[0].bins)) {
    const bins = rows.map(row => row.bins[name])
    const sum = key => bins.reduce((total, bin) => total + bin[key], 0)
    const n = sum('n')
    if (n) {
      result[name + ' T'] = fmt(sum('T') / n)
      result[name + ' Y'] = fmt(sum('Y') / n)
    }
  }
  return { ...result, opaqueRs: avg('opaque'), litRs: avg('lit') }
}

// Guard both opacity and radiance. A cold opaque wall would hide the
// lensed arc but still look like a thin line of hot gas. Outer columns
// shorten at higher inclinations, so they should transmit more light.
function checkBand(v) {
  const a = Math.abs(v.angle)
  if (a === .463) return checkArc(v)
  const at = v.angle + ' radians at 72 Rs'
  assert.ok(v.litRs > .4 && v.opaqueRs > .62, 'Near-side plasma collapsed to a thin line at ' + at)
  if (a === 0) return
  const steep = a > .25
  const grazing = a <= .092
  const maxShadow = steep ? .27 : .05
  const maxOuter = steep ? .62 : grazing ? .045 : .25
  assert.ok(v['shadow T'] < maxShadow, 'Lensed light leaks through near gas at ' + at)
  assert.ok(v['middle Y'] > .45, 'Middle disk lost thermal emission at ' + at)
  assert.ok(v['outer T'] < maxOuter, 'Outer disk became transparent at ' + at)
  assert.ok(v['outer Y'] > (steep ? .3 : .4), 'Outer disk went dark at ' + at)
  if (a >= .25) {
    assert.ok(v['taper T'] > v['outer T'] + .15, 'Outer disk lost its translucent edge at ' + at)
  }
}

function checkArc(v) {
  const at = v.angle + ' radians at ' + v.Rs + ' Rs'
  const limit = v.Rs === 19.65 ? .15 : .08
  assert.ok(v['arc T'] < limit, 'Lower lensed arc leaked through foreground at ' + at + ', T=' + v['arc T'])
  assert.ok(v['outer T'] < .26, 'Outer gas became transparent at ' + at + ', T=' + v['outer T'])
  assert.ok(v['outer Y'] > .25, 'Outer disk went dark at ' + at + ', Y=' + v['outer Y'])
}

// Phase averages alone can hide a temporary hole or one bright flare.
function checkFrame(row) {
  const when = row.angle + ' radians at ' + row.observer + ' Rs and t=' + row.time + 's'
  assert.ok(row.bins.shadow.n > 0, 'No pixels classified inside the shadow at ' + when)
  const a = Math.abs(row.angle)
  if (a === .463) {
    const { arc, outer } = row.bins
    assert.ok(arc.n > 0 && outer.n > 0, 'Missing projected pixels at ' + when)
    assert.ok(arc.T / arc.n < .15, 'Lower lensed arc broke through foreground at ' + when)
    assert.ok(outer.T / outer.n < .34, 'Near outer disk disappeared at ' + when)
  }
  if (a === 0 || a > .25) return
  const { T, Y, n } = row.bins.outer
  assert.ok(T / n < (a <= .092 ? .08 : .30), 'Near outer disk disappeared at ' + when)
  assert.ok(Y / n > .28, 'Near outer disk went dark at ' + when)
}

// Track real orbital motion even on the compact volume grid. Average over
// phases because the 3D surface can present a different radius at each tick.
function checkShear(samples, compact) {
  const rings = Object.values(Object.groupBy(samples, row => row.radius))
  let previous = Infinity
  for (const ring of rings) {
    const { radius, expected } = ring[0]
    const speed = ring.reduce((sum, row) => sum + row.velocity, 0) / ring.length
    const ratio = speed / expected
    const minimum = compact ? 0.75 : 0.8
    const detail = ' at ' + radius + ' Rs (measured ' + speed + ', expected ' + expected + ' rad/s)'
    assert.ok(ring.every(row => row.peak > 0.42), 'No coherent plasma motion' + detail)
    assert.ok(ratio > minimum && ratio < 1.35, 'Incorrect displayed orbital speed' + detail)
    assert.ok(speed < previous, 'No differential rotation' + detail)
    previous = speed
  }
}

const server = await createServer({ server: { host: '127.0.0.1', port: 5224 }, logLevel: 'error' })
let browser
try {
  await server.listen()
  browser = await chromium.launch(
    process.env.CHROME_BIN ? { executablePath: process.env.CHROME_BIN } : { channel: 'chrome' },
  )
  const page = await browser.newPage({ baseURL: server.resolvedUrls.local[0] })
  const errors = []
  page.on('console', msg => { if (msg.type() === 'error' || /validation error/i.test(msg.text())) errors.push(msg.text()) })
  page.on('pageerror', err => errors.push(err.message))
  await page.route('**/distant-test', route => route.fulfill({
    contentType: 'text/html', body: '<!doctype html><link rel="icon" href="data:,">',
  }))
  await page.goto('/distant-test')
  const { rows, w, h, transfer, motion, bias } = await page.evaluate(distant, process.argv.includes('--phone'))
  assert.deepEqual(errors, [])
  console.log('Inner rim', bias)
  assert.ok(Math.abs(bias.stops) < 0.5, 'Observer-aligned inner rim, exposure bias in stops = ' + bias.stops)
  assert.ok(bias.infall > 0.5 && bias.infall > bias.circular + 0.25,
    'Inner disk is not sliding inward with the falling gas')
  assert.ok(bias.back.infall > 0.5 && bias.back.infall > bias.back.circular + 0.25,
    'The far side of the lens lost the inward motion of the gas')
  const groups = Object.values(Object.groupBy(rows, r => r.observer + "/" + r.angle))
  const values = groups.map(summary)
  console.log('Disk integral', w, h, 'Transmission T, linear luminance Y. Opaque T < .25, lit Y > .25.')
  console.log('Shadow b < 2.35. Crossing radii core 3.3–5.4, middle 5.4–8.4, outer 8.4–11.6, taper 11.6–13.3.')
  console.log('Arc b 2.5–3.4 crossing radii 3.4–8.4. Both disk faces at 0.463 radians.')
  if (process.argv.includes('--detail')) console.table(rows.map(r => summary([r])))
  console.table(values)
  console.table(motion)
  checkShear(motion, process.argv.includes('--phone'))
  rows.forEach(checkFrame)
  values.forEach(checkBand)
  console.table(transfer)
  for (const sample of transfer) {
    assert.ok(sample.T < 0.15, 'Unphysical sky leak through the disk at ' + JSON.stringify(sample))
  }
} finally {
  await browser?.close()
  await server.close()
}
