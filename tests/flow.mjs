// node tests/flow.mjs — real WebGPU readback, no scene rendering or screenshots.
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'

const server = await createServer({ server: { host: '127.0.0.1', port: 5201 }, logLevel: 'error' })
let browser
try {
  await server.listen()
  browser = await chromium.launch(
    process.env.CHROME_BIN ? { executablePath: process.env.CHROME_BIN } : { channel: 'chrome' },
  )
  const page = await browser.newPage({ baseURL: server.resolvedUrls.local[0] })
  await page.route('**/flow-test', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: '<!doctype html><link rel="icon" href="data:,"><title>Flow solver</title>',
    }),
  )
  await page.goto('/flow-test')
  const { stats, travel, wraps } = await page.evaluate(async (compact) => {
    const [
      { FluidClock, gridSize },
      { VAPOR_SIZE, COMPACT_VAPOR_SIZE },
      { Flight },
      { default: quad },
      { default: fluid },
      pixels,
    ] = await Promise.all([
      import('/src/render/flow.ts'),
      import('/src/renderer.ts'),
      import('/src/flight.ts'),
      import('/src/quad.wgsl?raw'),
      import('/src/fluid.wgsl?raw'),
      fetch(compact ? '/compact/vapor.bin' : '/vapor.bin').then((r) => r.arrayBuffer()),
    ])
    const n = compact ? COMPACT_VAPOR_SIZE : VAPOR_SIZE
    const fluidSize = gridSize(compact)
    if (pixels.byteLength !== n ** 3 * 4) throw Error('Unexpected vapor volume size')
    const [w, h] = fluidSize
    const adapter = await navigator.gpu?.requestAdapter({ powerPreference: 'high-performance' })
    if (!adapter) throw Error('WebGPU adapter required for solver regression test')
    const device = await adapter.requestDevice()
    device.pushErrorScope('validation')
    const format = 'rgba16float'
    const pipeline = await device.createRenderPipelineAsync({
      layout: 'auto',
      vertex: { module: device.createShaderModule({ code: quad }), entryPoint: 'vs' },
      fragment: {
        module: device.createShaderModule({ code: fluid }),
        entryPoint: 'evolve',
        targets: [{ format }],
      },
    })
    const vapor = device.createTexture({
      dimension: '3d',
      size: [n, n, n],
      format: 'rgba8unorm',
      usage: GPUTextureUsage.COPY_DST | GPUTextureUsage.TEXTURE_BINDING,
    })
    device.queue.writeTexture({ texture: vapor }, pixels, { bytesPerRow: 4 * n, rowsPerImage: n }, [n, n, n])
    const vaporView = vapor.createView()
    const sampler = device.createSampler({
      addressModeU: 'repeat',
      addressModeV: 'repeat',
      addressModeW: 'repeat',
      minFilter: 'linear',
      magFilter: 'linear',
      mipmapFilter: 'linear',
    })
    const fields = [0, 1].map(() =>
      device.createTexture({
        size: fluidSize,
        format,
        usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC,
      }),
    )
    const views = fields.map((field) => field.createView())
    const clock = new FluidClock(device.limits.minUniformBufferOffsetAlignment)
    const uniforms = device.createBuffer({
      size: clock.data.byteLength,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    })
    const groups = views.map((view) =>
      Array.from({ length: clock.slots }, (_, i) =>
        device.createBindGroup({
          layout: pipeline.getBindGroupLayout(0),
          entries: [
            { binding: 0, resource: { buffer: uniforms, offset: i * clock.stride, size: 16 } },
            { binding: 1, resource: view },
            { binding: 4, resource: sampler },
            { binding: 6, resource: vaporView },
          ],
        }),
      ),
    )
    const staging = device.createBuffer({
      size: w * h * 8,
      usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
    })
    const flight = new Flight()
    const frame = new Float32Array(36)
    let current = 0
    async function step(tick, read) {
      flight.time = frame[23] = tick / 60
      frame[35] = flight.surge
      const count = clock.update(frame)
      device.queue.writeBuffer(uniforms, 0, clock.data.buffer, 0, count * clock.stride)
      const cmd = device.createCommandEncoder()
      for (let i = 0; i < count; i++) {
        const pass = cmd.beginRenderPass({
          colorAttachments: [
            {
              view: views[1 - current],
              loadOp: 'clear',
              storeOp: 'store',
              clearValue: [0, 0, 0, 1],
            },
          ],
        })
        pass.setPipeline(pipeline)
        pass.setBindGroup(0, groups[current][i])
        pass.draw(3)
        pass.end()
        current = 1 - current
      }
      if (read)
        cmd.copyTextureToBuffer(
          { texture: fields[current] },
          { buffer: staging, bytesPerRow: w * 8 },
          fluidSize,
        )
      device.queue.submit([cmd.finish()])
      if (!read) {
        if (tick % 120 === 0) await device.queue.onSubmittedWorkDone()
        return
      }
      await staging.mapAsync(GPUMapMode.READ)
      const data = Float32Array.from(new Float16Array(staging.getMappedRange()), (v) => v * 2 - 1)
      staging.unmap()
      return data
    }

    const stats = [],
      travel = [],
      wraps = []
    const labels = ['azimuth velocity', 'radial velocity', 'log density', 'heat']
    function summarizeChannel(t, field, last, c) {
      let sum = 0,
        squares = 0,
        low = Infinity,
        high = -Infinity,
        clips = 0,
        dx = 0,
        seam = 0,
        dt = 0
      for (let i = c; i < field.length; i += 4) {
        const v = field[i]
        if (!Number.isFinite(v)) throw Error(`Non-finite state at ${t}s, index ${i}`)
        low = Math.min(low, v)
        high = Math.max(high, v)
        sum += v
        squares += v * v
        clips += Number(Math.abs(v) >= 1)
        if (last) dt += Math.abs(v - last[i])
        if (i % (4 * w) === c) seam += Math.abs(v - field[i + 4 * (w - 1)])
        else dx += Math.abs(v - field[i - 4])
      }
      const mean = sum / (w * h)
      return {
        t,
        field: labels[c],
        mean,
        sd: Math.sqrt(squares / (w * h) - mean ** 2),
        low,
        high,
        clips,
        dx: dx / ((w - 1) * h),
        seam: seam / h,
        dt: last ? dt / (w * h) : null,
      }
    }

    function summarize(t, field, last) {
      for (let c = 0; c < labels.length; c++) stats.push(summarizeChannel(t, field, last, c))
    }

    // Estimate angular motion for every field without reading velocity uniforms.
    // A short temporal baseline avoids decorrelation from turbulent shear.
    const ticks = 8
    function measure(t, radius, a, b) {
      const row = Math.round((h * Math.log(radius / 2.44)) / 1.89 - 0.5)
      const expected = (2.81 * w) / (2 * Math.PI * radius ** 1.5)
      for (const [c, field] of labels.entries()) {
        // Remove each ring's own mean before circular correlation.
        const center = (data) => {
          const values = new Float32Array(11 * w)
          for (let y = 0; y < 11; y++) {
            const base = 4 * (row + y - 5) * w + c
            let mean = 0
            for (let x = 0; x < w; x++) mean += data[base + 4 * x] / w
            for (let x = 0; x < w; x++) values[y * w + x] = data[base + 4 * x] - mean
          }
          return values
        }
        const A = center(a),
          B = center(b)
        const power = (values) => values.reduce((sum, v) => sum + v * v, 0)
        const norm = Math.sqrt(power(A) * power(B))
        const corr = []
        for (let offset = -12; offset <= 12; offset++) {
          let ab = 0
          for (let y = 0; y < 11 * w; y += w)
            for (let x = 0; x < w; x++) {
              ab += A[y + x] * B[y + ((x + offset + w) % w)]
            }
          corr.push(ab / norm)
        }
        // Parabolic peak interpolation resolves fractional grid-cell shifts.
        const peak = Math.max(...corr),
          i = corr.indexOf(peak)
        const shift = i - 12 + (0.5 * (corr[i - 1] - corr[i + 1])) / (corr[i - 1] + corr[i + 1] - 2 * peak)
        travel.push({ t, radius, field, peak, shift, cellsPerSecond: (60 * shift) / ticks, expected })
      }
    }

    let tick = 0
    async function readAt(target) {
      if (tick > target) throw Error('Readbacks must be ordered')
      while (tick < target) await step(tick++, false)
      return step(tick++, true)
    }

    // The outermost rows inherit the replenishment directly. At either
    // parcel's epoch boundary, look for a jump relative to neighboring ticks.
    async function checkWrap(center) {
      const deltas = []
      let previous
      for (let i = -2; i <= 2; i++) {
        const field = await readAt(center + i)
        if (previous) {
          let sum = 0
          const size = 4 * w * 4
          for (let j = field.length - size; j < field.length; j++) sum += Math.abs(field[j] - previous[j])
          deltas.push(sum / size)
        }
        previous = field
      }
      wraps.push({ t: center / 60, peakRatio: Math.max(...deltas) / Math.min(...deltas) })
    }

    // t=0 includes the production warm-up. t=2 exercises peak compression.
    summarize(0, await readAt(0))
    for (const t of [1, 2, 2.2, 4.4, 8, 30]) {
      const target = Math.round(60 * t)
      if (t === 2.2 || t === 4.4) {
        await checkWrap(target)
        continue
      }
      const past = await readAt(target - ticks)
      const last = await readAt(target - 1)
      const field = await readAt(target)
      summarize(t, field, last)
      for (const radius of [4, 10]) measure(t, radius, past, field)
    }
    const error = await device.popErrorScope()
    device.destroy()
    if (error) throw Error(error.message)
    return { stats, travel, wraps }
  }, process.argv.includes('--phone'))
  const table = (rows) =>
    console.table(
      rows.map((row) =>
        Object.fromEntries(
          Object.entries(row).map(([k, v]) => [k, typeof v === 'number' ? +v.toFixed(5) : v]),
        ),
      ),
    )
  table(stats)
  table(travel.filter((b) => b.field === 'log density' || process.argv.includes('--verbose')))
  table(wraps)
  for (const s of stats) {
    const label = `${s.field} at ${s.t}s`
    assert.ok(s.sd > 0.015 && s.sd < 0.4, `Collapsed or unstable ${label}`)
    assert.ok(s.clips < 256, `Excess clipping in ${label}`)
    assert.ok(s.seam < s.dx * 2.5, `Azimuth wrap discontinuity in ${label}`)
    if (s.t) assert.ok(s.dt > 0 && s.dt < 0.05, `Frozen or discontinuous ${label}`)
  }
  for (const wrap of wraps) assert.ok(wrap.peakRatio < 2, `Discontinuous driver at ${wrap.t}s`)
  for (const band of travel) {
    const label = `${band.field} at ${band.radius} Rs, ${band.t}s`
    assert.ok(band.peak > 0.7, `Lost coherence in ${label}`)
    // Leave room for epicyclic velocities and compression waves.
    assert.ok(
      Math.abs(band.cellsPerSecond / band.expected - 1) < 0.4,
      `Unexpected advection of ${label} (${band.cellsPerSecond} vs ${band.expected} cells/s)`,
    )
  }
} finally {
  await browser?.close()
  await server.close()
}
