// node tests/stars/immersion.mjs. Numerical optical coverage only. No
// images leave the page. Subtract the same exposure with the bodies
// removed to keep both the sky and the thin tidal streams in the control.
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'

async function coverage(gl) {
  const [{ basis, scaled, sum }, { Inspiral, remnantOffset, trackOffset, uniformFloats }, { loadAssets }, backend] = await Promise.all([
    import('/src/flight/geometry.ts'), import('/src/render/inspiral.ts'), import('/src/renderer.ts'),
    gl ? import('/src/gl.ts') : import('/src/gpu.ts'),
  ])
  const canvas = document.createElement('canvas')
  const buffer = document.createElement('canvas')
  const ctx = buffer.getContext('2d', { willReadFrequently: true })
  const assets = await loadAssets(false)
  const lost = () => { throw Error('Lost WebGPU device during immersion test') }
  const engine = gl ? await backend.createGL(canvas, assets) : await backend.createGPU(canvas, assets, lost)
  assets.sky.close()
  assets.plasma.close()
  const orbit = new Inspiral(0, 0)
  const frame = new Float32Array(36)
  const data = new Float32Array(uniformFloats)
  const point = j => Array.from(data.subarray(trackOffset + 4 * j, trackOffset + 4 * j + 3))
  const unit = p => scaled(p, 1 / Math.hypot(...p))
  const camera = n => basis(Math.atan2(n[0], n[2]), Math.asin(n[1]), 0)

  function draw(radius) {
    data[21] = radius
    engine.draw(frame, null, 0.6, 0, data)
    ctx.drawImage(canvas, 0, 0)
    return ctx.getImageData(0, 0, canvas.width, canvas.height).data
  }

  function sample(eye, n) {
    const { right, up, front } = camera(n)
    frame.set(eye)
    frame.set(right, 4)
    frame.set(up, 8)
    frame.set(front, 12)
    data.set(frame.subarray(0, 16), 4)
    data[7] = 0
    const radius = data[21]
    const control = draw(0)
    const star = draw(radius)
    let count = 0
    for (let i = 0; i < star.length; i += 4) {
      const rgb = (k) => Math.abs(star[i + k] - control[i + k])
      if (Math.max(rgb(0), rgb(1), rgb(2)) > 28) count++
    }
    return +(4 * count / star.length).toFixed(3)
  }

  // The first shock exposes one dense core. The second separates
  // the two remnant clouds. Approach the outer end of each.
  function transit(j) {
    const role = Math.sign(j - 64)
    const age = role ? 66.65 : 48.6
    orbit.write(data, age)
    frame[3] = frame[23] = age + 1.5
    data[0] = age
    data[3] = 1
    const axis = unit(scaled(sum(point(j + 5), scaled(point(j - 5), -1)), role || -1))
    const { up, right } = camera(axis)
    const stretch = data[remnantOffset + (role ? 2 : 1)]
    const radius = data[remnantOffset] * data[21] * Math.cbrt(role ? 0.5 - 0.075 * role : 1)
    const center = point(j)
    const tip = scaled(axis, radius * stretch)
    const pole = d => sample(sum(center, scaled(tip, d)), axis)
    // At an oblique point on the ellipsoid, look straight into the
    // surface along its normal. Every camera ray should enter the star.
    function oblique(side) {
      const offset = sum(scaled(tip, 0.96), scaled(side, 0.28 * radius / Math.sqrt(stretch)))
      const normal = unit(sum(scaled(axis, 0.96 / stretch), scaled(side, 0.28 * Math.sqrt(stretch))))
      return sample(sum(center, scaled(offset, 1.005)), normal)
    }
    return {
      j, w: canvas.width, approach: pole(1.6), cap: pole(1.005), crossing: pole(0.995),
      slant: oblique(up), diagonal: oblique(unit(sum(up, right))),
      inside: pole(0.8), center: pole(0), through: pole(-0.5),
      exit: sample(sum(center, scaled(tip, 1.18)), scaled(axis, -1)),
    }
  }

  const rows = []
  for (const [w, h] of [[224, 128], [128, 224]]) {
    frame[7] = w / h
    frame[11] = 0.78 * Math.max(1, 0.68 * h / w)
    frame[15] = h
    frame.set([0.35, 0, 1.3, 1.5, 0, 0, 1], 16)
    canvas.width = buffer.width = w
    canvas.height = buffer.height = h
    engine.resize(w, h, 'Auto')
    await engine.prepare('star')
    for (const j of [64, 57, 70]) rows.push(transit(j))
  }
  return rows
}

export async function immersion(browser, url, gl) {
  const page = await browser.newPage({ baseURL: url })
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  page.on('console', m => { if (m.type() === 'error' || /validation error/i.test(m.text())) errors.push(m.text()) })
  await page.route('**/immersion', route => route.fulfill({
    contentType: 'text/html', body: '<!doctype html><link rel="icon" href="data:,">',
  }))
  await page.goto('/immersion')
  const rows = await page.evaluate(coverage, gl)
  await page.close()
  console.log(gl ? 'WebGL 2' : 'WebGPU')
  console.table(rows)
  assert.deepEqual(errors, [])
  for (const row of rows) {
    const key = ' for section ' + row.j + ' at width ' + row.w
    assert.ok(row.approach > 0.01 && row.approach < 0.72, 'missing or oversized approach' + key)
    for (const phase of ['cap', 'crossing', 'slant', 'diagonal', 'inside', 'center', 'through']) {
      assert.ok(row[phase] > 0.9, 'lost the photosphere at ' + phase + key)
    }
    assert.ok(row.exit < 0.02, 'still immersed after clearing the surface' + key)
  }
}

if (import.meta.main) {
  const server = await createServer({
    server: { host: '127.0.0.1', port: 5273, hmr: false, watch: null }, logLevel: 'error',
  })
  let browser
  const failures = []
  try {
    await server.listen()
    browser = await chromium.launch(process.env.CHROME_BIN ? { executablePath: process.env.CHROME_BIN } : { channel: 'chrome' })
    for (const gl of [false, true]) {
      await immersion(browser, server.resolvedUrls.local[0], gl).catch(e => failures.push(e))
    }
    if (failures.length) throw new AggregateError(failures, 'Immersion failed')
  } finally {
    await browser?.close()
    await server.close()
  }
}
