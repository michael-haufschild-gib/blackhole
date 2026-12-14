// node tests/stars/wake.mjs. Read the live disk with the camera fixed.
// Two sequences advance the same warmed fluid. Only one receives material.
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'

async function measure(gl) {
  const [{ Flight }, { loadAssets }, { contactOffset, trackOffset }, { Tides }, { fluidSize }, backend] = await Promise.all([
    import('/src/flight.ts'), import('/src/renderer.ts'), import('/src/render/inspiral.ts'), import('/src/render/tides.ts'),
    import('/src/render/flow.ts'), gl ? import('/src/gl.ts') : import('/src/gpu.ts'),
  ])
  const [w, h] = fluidSize
  const canvas = document.createElement('canvas')
  canvas.width = 256
  canvas.height = 160

  function gpuProbe() {
    const fields = new WeakMap()
    let device, current
    const original = GPUDevice.prototype.createTexture
    GPUDevice.prototype.createTexture = function (spec) {
      if (spec.size[0] !== w || spec.size[1] !== h || spec.format !== 'rgba16float') return original.call(this, spec)
      device = this
      const texture = original.call(this, { ...spec, usage: spec.usage | GPUTextureUsage.COPY_SRC })
      const view = texture.createView.bind(texture)
      texture.createView = (...args) => {
        const result = view(...args)
        fields.set(result, texture)
        return result
      }
      return texture
    }
    const pass = GPUCommandEncoder.prototype.beginRenderPass
    GPUCommandEncoder.prototype.beginRenderPass = function (desc) {
      current = fields.get(desc.colorAttachments[0]?.view) ?? current
      return pass.call(this, desc)
    }
    return async () => {
      const usage = GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST
      const buffer = device.createBuffer({ size: w * h * 8, usage })
      const encoder = device.createCommandEncoder()
      encoder.copyTextureToBuffer({ texture: current }, { buffer, bytesPerRow: w * 8 }, [w, h])
      device.queue.submit([encoder.finish()])
      await buffer.mapAsync(GPUMapMode.READ)
      const result = new Float16Array(buffer.getMappedRange()).slice()
      buffer.unmap()
      buffer.destroy()
      return result
    }
  }

  function glProbe() {
    const api = WebGL2RenderingContext.prototype
    const original = api.viewport
    let target, context
    api.viewport = function (x, y, width, height) {
      if (width === w && height === h) {
        context = this
        target = this.getParameter(this.DRAW_FRAMEBUFFER_BINDING)
      }
      return original.call(this, x, y, width, height)
    }
    return () => {
      const g = context
      const old = g.getParameter(g.READ_FRAMEBUFFER_BINDING)
      g.bindFramebuffer(g.READ_FRAMEBUFFER, target)
      const result = new Float32Array(w * h * 4)
      g.readPixels(0, 0, w, h, g.RGBA, g.FLOAT, result)
      g.bindFramebuffer(g.READ_FRAMEBUFFER, old)
      const error = g.getError()
      if (error) throw Error('WebGL readback failed ' + error)
      return result
    }
  }

  const read = gl ? glProbe() : gpuProbe()
  const assets = await loadAssets(false)
  const lost = () => { throw Error('WebGPU device lost') }
  const engine = gl ? await backend.createGL(canvas, assets) : await backend.createGPU(canvas, assets, lost)
  assets.sky.close()
  assets.plasma.close()
  engine.resize(canvas.width, canvas.height, 'Auto')
  await engine.prepare('star')

  async function passage(time, draw) {
    const flight = new Flight()
    flight.preset('star', 1.6)
    const tides = new Tides(false, true)
    for (let i = 0; i < 3; i++) tides.observe(60, true)
    const { frame } = flight.frame(1.6, 160, [0.35, 1.7, 1.3, 1.5, 1])
    frame[23] = 1.5
    tides.event(frame, 'Auto')
    let parcels, hot
    for (let step = -12; step <= 12; step++) {
      frame[3] = frame[23] = 1.5 + time + step / 60
      const data = tides.event(frame, 'Auto')
      // Reset the solver before the first impulse. Keep advancing
      // after the last one to distinguish real advection from a decal.
      engine.draw(frame, null, 0.6, 0, draw && step > -12 && step <= 0 ? data : undefined)
      if (step === 0) {
        hot = await read()
        parcels = data.slice()
      }
    }
    return { parcels, hot, advected: await read() }
  }

  // Compare temperatures within the moving contact patch and again in
  // the same gas after 12 unforced substeps of differential rotation.
  function patch(a, b, age, offset) {
    const index = b.parcels[contactOffset + offset]
    const i = trackOffset + 4 * Math.min(127, Math.floor(index))
    const sample = c => b.parcels[i+c] + (index % 1) * (b.parcels[i+c+4] - b.parcels[i+c])
    const r = Math.hypot(sample(0), sample(2))
    const phi = Math.atan2(sample(0), sample(2))
    const front = phi + 0.2 * 2.81 / r ** 1.5
    function heat(before, after, azimuth) {
      let energy = 0, weight = 0
      for (let y = 0; y < h; y++) {
        const dr = 2.44 * Math.exp(1.89 * (y + 0.5) / h) - r
        if (Math.abs(dr) > 0.43) continue
        for (let x = 0; x < w; x++) {
          const angle = (x + 0.5) / w * 2 * Math.PI - azimuth
          const distance = dr * dr + 2 * r * r * (1 - Math.cos(angle))
          if (distance > 0.43 ** 2) continue
          const idx = 4 * (y * w + x) + 3
          const k = Math.exp(-12 * distance)
          energy += k * (after[idx] - before[idx])
          weight += k
        }
      }
      return energy / weight
    }
    return {
      age, wing: offset ? 'outward' : 'inward', r, phi,
      impulse: heat(a.hot, b.hot, phi),
      wake: heat(a.advected, b.advected, front),
      upstream: heat(a.advected, b.advected, phi - (front - phi)),
    }
  }

  // The intact star crosses the azimuth seam just above the disk.
  // The projected light reaches farther than the narrow material wake,
  // and should heat both sides of the seam without warming the far side.
  async function light(age) {
    const cold = await passage(age, false)
    const warm = await passage(age, true)
    const r = warm.parcels[24], phi = warm.parcels[25]
    function side(offset) {
      const x = Math.floor(w * (phi + offset/r) / (2 * Math.PI) + w) % w
      const y = Math.floor(h * Math.log(r / 2.44) / 1.89)
      const i = 4 * (y * w + x) + 3
      return warm.hot[i] - cold.hot[i]
    }
    return [side(-0.7), side(0.7), side(Math.PI * r)]
  }

  const rows = []
  for (const age of [48.6, 66.1]) {
    const a = await passage(age, false)
    const b = await passage(age, true)
    rows.push(patch(a, b, age, 0))
    if (age > 60) rows.push(patch(a, b, age, 1))
  }
  return { rows, outside: await light(7), seam: await light(22.25) }
}

const server = await createServer({ server: { host: '127.0.0.1', port: 5269 }, logLevel: 'error' })
let browser
try {
  await server.listen()
  browser = await chromium.launch(process.env.CHROME_BIN ? { executablePath: process.env.CHROME_BIN } : { channel: 'chrome' })
  for (const gl of [false, true]) {
    const page = await browser.newPage({ baseURL: server.resolvedUrls.local[0] })
    const errors = []
    page.on('pageerror', e => errors.push(e.message))
    page.on('console', m => { if (m.type() === 'error' || /validation error/i.test(m.text())) errors.push(m.text()) })
    await page.route('**/wake', route => route.fulfill({ contentType:'text/html', body:'<!doctype html><link rel="icon" href="data:,">' }))
    await page.goto('/wake')
    const { rows, outside, seam } = await page.evaluate(measure, gl)
    console.log(gl ? 'WebGL 2' : 'WebGPU')
    console.table(rows)
    assert.deepEqual(errors, [])
    console.log({ outside, seam })
    assert.deepEqual(outside, [0, 0, 0])
    assert.ok(seam[0] > 0.015 && seam[1] > 0.015, 'light should warm both sides of the seam')
    assert.equal(seam[2], 0, 'light should be local')
    for (const row of rows) {
      const label = row.wing + ' at ' + row.age + 's'
      assert.ok(row.impulse > 0.008, 'missing local disk heating on ' + label)
      assert.ok(row.wake > 0.003, 'lost the wake on ' + label)
      assert.ok(row.wake > row.upstream, 'heat is not carried downstream on ' + label)
    }
    await page.close()
  }
} finally {
  await browser?.close()
  await server.close()
}
