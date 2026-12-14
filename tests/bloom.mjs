// node tests/bloom.mjs [--gl] — pair renders of the same disk state with and without
// bloom. Keep both camera transforms fixed while advancing the fluid normally.
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'

const server = await createServer({
  server: { host: '127.0.0.1', port: 5203, hmr: false },
  logLevel: 'error',
})
let browser
try {
  await server.listen()
  browser = await chromium.launch(
    process.env.CHROME_BIN ? { executablePath: process.env.CHROME_BIN } : { channel: 'chrome' },
  )
  const page = await browser.newPage({ baseURL: server.resolvedUrls.local[0] })
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('console', (entry) => {
    if (entry.type() === 'error' || /validation error/i.test(entry.text())) errors.push(entry.text())
  })
  await page.route('**/bloom-test', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: '<!doctype html><link rel="icon" href="data:,"><title>Bloom stability</title>',
    }),
  )
  await page.goto('/bloom-test')
  if (process.argv.includes('--gl')) {
    const bloom = await page.evaluate(async () => (await import('/tests/optics/bloom.mjs')).compareBloom())
    console.log('Bloom expansion', bloom)
    assert.ok(bloom.peak <= 1, 'Bloom kernels differ by ' + bloom.peak + ' display levels')
    assert.ok(bloom.core > 12 && bloom.wing > 2, 'Lost nearby scatter')
    assert.ok(bloom.rebound <= 1, 'Secondary peak in the bloom kernel')
    const optics = await page.evaluate(async () => (await import('/tests/optics/bloom.mjs')).lensExposure())
    console.log('Isolated lens energy', optics)
    assert.equal(optics.dark, 0)
    assert.equal(optics.steps[0], 0)
    assert.ok(optics.steps[3] > 96 && optics.steps[3] < 117, 'Uncalibrated middle gray')
    for (let i = 1; i < optics.steps.length; i++) {
      assert.ok(optics.steps[i] > optics.steps[i - 1], 'Lost HDR step ' + i)
    }
    for (const [name, levels] of Object.entries({ glass: optics.glass, drives: optics.drives })) {
      for (let i = 1; i < levels.length; i++) {
        assert.ok(levels[i] > 1.08 * levels[i - 1], `${name} ignores exposure at step ${i}`)
      }
    }
  }
  const { samples, direct } = await page.evaluate(async (gl) => {
    const [{ Flight }, { loadAssets }, { fixedPose }] = await Promise.all([
      import('/src/flight.ts'),
      import('/src/renderer.ts'),
      import('/tests/optics/poses.mjs'),
    ])
    const assets = await loadAssets()
    const w = 640,
      h = 360
    const canvas = document.createElement('canvas')
    const scratch = document.createElement('canvas')
    canvas.width = scratch.width = w
    canvas.height = scratch.height = h
    const draw = scratch.getContext('2d', { willReadFrequently: true })
    const renderer = gl
      ? await (await import('/src/gl.ts')).createGL(canvas, assets)
      : await (
          await import('/src/gpu.ts')
        ).createGPU(canvas, assets, () => {
          throw Error('Lost WebGPU device')
        })
    assets.sky.close()
    assets.plasma.close()
    renderer.resize(w, h)
    if (gl) (await import('/tests/optics/occlusion.mjs')).checkGLHull(canvas, renderer)
    const flight = new Flight()
    const tilted = fixedPose('tilted', 0, w, h)
    const edge = fixedPose('level', 0, w, h)

    // Average display-referred Rec.709 luma in 8-bit units. Subtraction
    // measures only visible glare after tone mapping, including clipping.
    function luma(frame, bloom) {
      frame[17] = bloom
      renderer.draw(frame, null)
      draw.drawImage(canvas, 0, 0)
      const rgba = draw.getImageData(0, 0, w, h).data
      let sum = 0
      for (let i = 0; i < rgba.length; i += 4)
        sum += 0.2126 * rgba[i] + 0.7152 * rgba[i + 1] + 0.0722 * rgba[i + 2]
      return sum / (w * h)
    }
    const samples = { tilted: [], edge: [] }
    const direct = []
    function samplePair(view, frame, t, checkSurge) {
      const on = luma(frame, 1)
      const off = luma(frame, 0)
      samples[view].push({ t, surge: frame[35], on, off, halo: on - off })
      frame[17] = 1
      if (!checkSurge) return
      // With the fluid clock held constant, a surge should not change
      // lens gain or flash the entire disk independently of the solver.
      frame[35] = 0
      const quiet = luma(frame, 1)
      frame[35] = 1
      direct.push({ view, delta: Math.abs(luma(frame, 1) - quiet) })
    }

    // Four 60 Hz solver ticks per draw, both fixed viewpoints share a field.
    for (let i = 0; i <= 30 * 15; i++) {
      const t = i / 15
      flight.time = t
      for (const frame of [tilted, edge]) {
        frame[3] = frame[23] = t
        frame[35] = flight.surge
      }
      if (i % 4) {
        renderer.draw(tilted, null)
        continue
      }
      samplePair('tilted', tilted, t, i === 32)
      samplePair('edge', edge, t, i === 32)
      await new Promise(requestAnimationFrame)
    }
    return { samples, direct }
  }, process.argv.includes('--gl'))
  const mean = (values) => values.reduce((sum, x) => sum + x, 0) / values.length
  const center = (values) => {
    const average = mean(values)
    return values.map((x) => x - average)
  }
  const dot = (a, b) => a.reduce((sum, x, i) => sum + x * b[i], 0)
  const summary = []
  for (const [view, rows] of Object.entries(samples)) {
    const event = center(rows.map((r) => r.surge))
    for (const key of ['on', 'off', 'halo']) {
      const values = rows.map((r) => r[key])
      const diff = center(values)
      const deltas = values.slice(1).map((x, i) => Math.abs(x - values[i]))
      const jump = Math.max(...deltas)
      const jumpAt = rows[deltas.indexOf(jump) + 1].t
      const p95Jump = deltas.sort((a, b) => a - b)[Math.floor(0.95 * deltas.length)]
      const sorted = [...values].sort((a, b) => a - b)
      const pick = (q) => sorted[Math.floor(q * (sorted.length - 1))]
      const corr = dot(diff, event) / Math.sqrt(dot(diff, diff) * dot(event, event))
      summary.push({
        view,
        key,
        mean: mean(values),
        min: pick(0),
        max: pick(1),
        jump,
        jumpAt,
        p95Jump,
        corr,
        sd: Math.sqrt(dot(diff, diff) / diff.length),
        range: pick(0.95) - pick(0.05),
        peak: mean(rows.filter((r) => r.surge > 0.8).map((r) => r[key])),
        quiet: mean(rows.filter((r) => r.surge < 0.05).map((r) => r[key])),
      })
    }
  }
  console.table(
    summary.map((row) =>
      Object.fromEntries(Object.entries(row).map(([k, v]) => [k, typeof v === 'number' ? +v.toFixed(3) : v])),
    ),
  )
  assert.deepEqual(errors, [])
  for (const { view, delta } of direct) {
    assert.ok(delta < 0.5, `Frozen ${view} changed by ${delta} levels under surge`)
  }
  for (const row of summary) {
    const label = `${row.view} ${row.key}`
    assert.ok(row.mean > 1, `Missing ${label} signal`)
    // Allow an individual bright filament to pass the camera, but catch
    // repeated steps in the global signal or a return of periodic pumping.
    assert.ok(row.p95Jump < (row.key === 'halo' ? 3 : 6), `Repeated ${label} luma jumps`)
    assert.ok(Math.abs(row.peak - row.quiet) < (row.key === 'halo' ? 4 : 9), `Pulsing ${label}`)
  }
} finally {
  await browser?.close()
  await server.close()
}
