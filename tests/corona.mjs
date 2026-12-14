// node tests/corona.mjs — direct GPU readback of the 3D gas, without the scene.
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'

const server = await createServer({ server: { host: '127.0.0.1', port: 5202 }, logLevel: 'error' })
let browser
try {
  await server.listen()
  browser = await chromium.launch(
    process.env.CHROME_BIN ? { executablePath: process.env.CHROME_BIN } : { channel: 'chrome' },
  )
  const page = await browser.newPage({ baseURL: server.resolvedUrls.local[0] })
  await page.route('**/corona-test', (r) =>
    r.fulfill({ contentType: 'text/html', body: '<!doctype html><link rel="icon" href="data:,">' }),
  )
  await page.goto('/corona-test')
  const { stats, travel, plumes, sheets } = await page.evaluate(async (compact) => {
    const [
      { FluidClock, gridSize },
      { createCorona, layerSize },
      { VAPOR_SIZE, COMPACT_VAPOR_SIZE },
      { Flight },
      { default: quad },
      { default: fluid },
      pixels,
    ] = await Promise.all([
      import('/src/render/flow.ts'),
      import('/src/render/corona.ts'),
      import('/src/renderer.ts'),
      import('/src/flight.ts'),
      import('/src/quad.wgsl?raw'),
      import('/src/fluid.wgsl?raw'),
      fetch(compact ? '/compact/vapor.bin' : '/vapor.bin').then((r) => r.arrayBuffer()),
    ])
    const n = compact ? COMPACT_VAPOR_SIZE : VAPOR_SIZE
    const fluidSize = gridSize(compact)
    const coronaSize = layerSize(compact)
    const adapter = await navigator.gpu?.requestAdapter({ powerPreference: 'high-performance' })
    if (!adapter) throw Error('WebGPU adapter required for corona readback')
    const gpu = await adapter.requestDevice()
    gpu.pushErrorScope('validation')
    const tex = gpu.createTexture({
      size: [n, n, n],
      dimension: '3d',
      format: 'rgba8unorm',
      usage: GPUTextureUsage.COPY_DST | GPUTextureUsage.TEXTURE_BINDING,
    })
    gpu.queue.writeTexture({ texture: tex }, pixels, { bytesPerRow: 4 * n, rowsPerImage: n }, [n, n, n])
    const noise = tex.createView()
    const repeat = gpu.createSampler({
      addressModeU: 'repeat',
      addressModeV: 'repeat',
      addressModeW: 'repeat',
      minFilter: 'linear',
      magFilter: 'linear',
      mipmapFilter: 'linear',
    })
    const fields = [0, 1].map(() =>
      gpu
        .createTexture({
          size: fluidSize,
          format: 'rgba16float',
          usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.RENDER_ATTACHMENT,
        })
        .createView(),
    )
    // Enable test data uploads only for this fixture's two state textures.
    const allocate = gpu.createTexture.bind(gpu)
    gpu.createTexture = (desc) => allocate({ ...desc, usage: desc.usage | GPUTextureUsage.COPY_DST })
    const clock = new FluidClock(gpu.limits.minUniformBufferOffsetAlignment)
    const uniforms = gpu.createBuffer({
      size: clock.data.byteLength,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    })
    const corona = await createCorona(gpu, repeat, noise, fields, clock, uniforms, compact)
    delete gpu.createTexture
    const pipeline = await gpu.createRenderPipelineAsync({
      layout: 'auto',
      vertex: { module: gpu.createShaderModule({ code: quad }), entryPoint: 'vs' },
      fragment: {
        module: gpu.createShaderModule({ code: fluid }),
        entryPoint: 'evolve',
        targets: [{ format: 'rgba16float' }],
      },
    })
    const groups = fields.map((field) =>
      Array.from({ length: clock.slots }, (_, i) =>
        gpu.createBindGroup({
          layout: pipeline.getBindGroupLayout(0),
          entries: [
            { binding: 0, resource: { buffer: uniforms, offset: i * clock.stride, size: 16 } },
            { binding: 1, resource: field },
            { binding: 4, resource: repeat },
            { binding: 6, resource: noise },
          ],
        }),
      ),
    )
    const [w, h, layers] = coronaSize
    const count = w * h * layers
    const staging = gpu.createBuffer({
      size: 8 * count,
      usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
    })
    const frame = new Float32Array(36)
    const flight = new Flight()
    let disk = 0
    async function step(tick, read) {
      flight.time = frame[23] = tick / 60
      frame[35] = flight.surge
      const steps = clock.update(frame)
      const cmd = gpu.createCommandEncoder()
      if (steps) gpu.queue.writeBuffer(uniforms, 0, clock.data.buffer, 0, steps * clock.stride)
      for (let i = 0; i < steps; i++) {
        const pass = cmd.beginRenderPass({
          colorAttachments: [{ view: fields[1 - disk], loadOp: 'clear', storeOp: 'store' }],
        })
        pass.setPipeline(pipeline)
        pass.setBindGroup(0, groups[disk][i])
        pass.draw(3)
        pass.end()
        disk = 1 - disk
        corona.advance(cmd, disk, i)
      }
      const selected = corona.current
      if (read) {
        cmd.copyTextureToBuffer(
          { texture: corona.textures[selected] },
          { buffer: staging, bytesPerRow: 8 * w, rowsPerImage: h },
          coronaSize,
        )
      }
      gpu.queue.submit([cmd.finish()])
      if (!read) return
      await staging.mapAsync(GPUMapMode.READ)
      const values = new Float32Array(new Float16Array(staging.getMappedRange()))
      staging.unmap()
      return values
    }

    const stats = [],
      travel = [],
      plumes = []
    const channels = ['density', 'heat', 'vertical', 'toroidal field']
    function inspectChannel(tick, data, c, field) {
      let sum = 0,
        squares = 0,
        seam = 0,
        dx = 0,
        dz = 0,
        max = 0
      for (let i = c; i < data.length; i += 4) {
        const v = data[i]
        if (!Number.isFinite(v)) throw Error('Nonfinite ' + field + ' at ' + tick)
        sum += v
        squares += v * v
        max = Math.max(max, Math.abs(v))
        if (i % (4 * w) === c) seam += Math.abs(v - data[i + 4 * (w - 1)])
        else dx += Math.abs(v - data[i - 4])
        if (i >= 4 * w * h) dz += Math.abs(v - data[i - 4 * w * h])
      }
      const mean = sum / count
      return {
        tick,
        field,
        mean,
        sd: Math.sqrt(squares / count - mean * mean),
        max,
        seam: seam / (h * layers),
        dx: dx / ((w - 1) * h * layers),
        dz: dz / ((layers - 1) * h * w),
      }
    }

    function inspect(tick, data) {
      for (const [c, field] of channels.entries()) stats.push(inspectChannel(tick, data, c, field))
    }

    // Locate the azimuthal translation that best matches two density
    // snapshots, separately at inner and outer radii and across all heights.
    function track(tick, a, b, r) {
      const row = Math.floor((h * Math.log(r / 2.44)) / 1.89)
      const expected = ((8 / 60) * 2.81 * w) / (2 * Math.PI * r ** 1.5)
      const scores = []
      for (let offset = -8; offset <= 8; offset++) {
        let ab = 0,
          aa = 0,
          bb = 0
        for (let z = 0; z < layers; z++)
          for (let y = row - 2; y <= row + 2; y++) {
            const start = 4 * w * (h * z + y)
            for (let x = 0; x < w; x++) {
              const p = a[start + 4 * x],
                q = b[start + 4 * ((x + w + offset) % w)]
              ab += p * q
              aa += p * p
              bb += q * q
            }
          }
        scores.push(ab / Math.sqrt(aa * bb))
      }
      const peak = Math.max(...scores),
        i = scores.indexOf(peak)
      const cells =
        i - 8 + (0.5 * (scores[i - 1] - scores[i + 1])) / (scores[i - 1] + scores[i + 1] - 2 * peak)
      travel.push({ tick, r, cells, expected, peak })
    }

    // Follow hot gas near the disk for a quarter second. Regress the heat
    // one layer farther from the plane against the original hot cells, then
    // compare with staying at the same height. Both follow orbital motion.
    const lag = 16
    function measurePlumeRow(totals, a, b, sign, row, shift) {
      const layer = 4 * w * h * sign
      for (let x = 0; x < w; x++) {
        const i = 4 * (row + x) + 1
        if (a[i] < -0.16) {
          totals.sinking += sign * a[i + 1]
          totals.cold++
        }
        if (a[i] < 0.16) continue
        totals.rising += sign * a[i + 1]
        totals.hot++
        const j = 4 * (row + ((x + shift) % w)) + 1
        totals.power += a[i] ** 2
        totals.same += a[i] * b[j]
        totals.outward += a[i] * b[j + layer]
      }
    }

    function trackPlumes(a, b, sign, replenished) {
      const totals = { hot: 0, cold: 0, rising: 0, sinking: 0, power: 0, same: 0, outward: 0 }
      for (let y = 0; y < h; y++) {
        const r = 2.44 * Math.exp((1.89 * (y + 0.5)) / h)
        if (r < 7.3 || r > 10.3) continue
        const shift = Math.round(((lag / 60) * 2.81 * w) / (2 * Math.PI * r ** 1.5))
        for (let z = 0; z < layers; z++) {
          const altitude = sign * ((z + 0.5) / layers - 0.5) * 0.24
          if (altitude < 0 || altitude > 0.05) continue
          measurePlumeRow(totals, a, b, sign, w * (y + h * z), shift)
        }
      }
      const { hot, cold, rising, sinking, power, same, outward } = totals
      plumes.push({
        sign, replenished, rising: rising / hot, sinking: sinking / cold,
        same: same / power, outward: outward / power,
      })
    }

    let tick = 0
    async function readAt(target) {
      while (tick < target) await step(tick++, false)
      return step(tick++, true)
    }

    async function observe(target) {
      const beforeRise = target === 120 ? await readAt(target - lag) : null
      const earlier = await readAt(target - 8)
      const snapshot = await readAt(target)
      inspect(target, snapshot)
      for (const radius of [4, 10]) track(target, earlier, snapshot, radius)
      if (beforeRise) for (const sign of [-1, 1]) trackPlumes(beforeRise, snapshot, sign, true)
    }

    const initial = await readAt(0)
    inspect(0, initial)
    for (const target of [20, 60, 120, 264, 480]) await observe(target)
    // Slow displays combine multiple disk substeps into one 3D update.
    for (let tick = 484; tick < 600; tick += 4) await step(tick, false)
    const coarse = await step(600, true)
    inspect(600, coarse)
    const paused = await step(600, true)
    if (coarse.some((v, i) => v !== paused[i])) throw Error('Gas advanced while paused')
    async function fastForward() {
      const fast = await step(608, true)
      for (const r of [4, 10]) track(608, coarse, fast, r)
      for (let t = 616; t < 720; t += 8) await step(t, false)
      inspect(720, await step(720, true))
    }
    await fastForward()
    const reset = await step(0, true)
    if (initial.some((v, i) => v !== reset[i])) throw Error('Warm restart was not deterministic')

    // Remove the 3D eddy source so a moving noise field alone cannot pass
    // the persistence check. The disk and the evolved gas keep advancing.
    gpu.queue.writeTexture(
      { texture: tex }, new Uint8Array(pixels.byteLength).fill(128),
      { bytesPerRow: 4 * n, rowsPerImage: n }, [n, n, n],
    )
    for (let tick = 1; tick < lag; tick++) await step(tick, false)
    const residual = await step(lag, true)
    for (const sign of [-1, 1]) trackPlumes(reset, residual, sign, false)

    // Hold orbital forcing and the disk fixed. Four layers cover both
    // central cells and their neighbors. Pad the backtrace horizontally.
    async function sheet(lower, upper) {
      const state = new Float16Array(16 * 4 * 4 * 4)
      for (let i = 3; i < state.length; i += 4) state[i] = i < state.length / 2 ? lower : upper
      const cmd = gpu.createCommandEncoder()
      const prior = corona.current
      gpu.queue.writeTexture(
        { texture: corona.textures[prior], origin: [0, h / 2 - 2, layers / 2 - 2] },
        state, { bytesPerRow: 128, rowsPerImage: 4 }, [16, 4, 4],
      )
      clock.data[3] = 1 / 60
      gpu.queue.writeBuffer(uniforms, 0, clock.data.buffer, 0, 16)
      corona.advance(cmd, disk, 0)
      const next = corona.current
      cmd.copyTextureToBuffer(
        { texture: corona.textures[next], origin: [8, h / 2, layers / 2 - 1] },
        { buffer: staging, bytesPerRow: 256, rowsPerImage: 1 }, [1, 1, 2],
      )
      gpu.queue.submit([cmd.finish()])
      await staging.mapAsync(GPUMapMode.READ, 0, 512)
      const values = new Float16Array(staging.getMappedRange(0, 512))
      const pair = [0, 128].map((i) => ({ field: values[i + 3], heat: values[i + 1] }))
      staging.unmap()
      return pair
    }
    const sheets = [await sheet(0, 0), await sheet(0.5, 0.5), await sheet(0.5, -0.5)]
    const error = await gpu.popErrorScope()
    gpu.destroy()
    if (error) throw Error(error.message)
    return { stats, travel, plumes, sheets }
  }, process.argv.includes('--phone'))
  for (const table of [stats, travel, plumes])
    console.table(
      table.map((row) =>
        Object.fromEntries(
          Object.entries(row).map(([k, v]) => [k, typeof v === 'number' ? +v.toFixed(5) : v]),
        ),
      ),
    )
  // With a unit jump across one face the resistive rate is 2.4,
  // and half the squared jump contributes heat on each side.
  const decay = 0.5 * (1 - 4.2 / 60)
  const diffusion = 2.4 / 60
  const heating = 0.5 * diffusion * 3.1
  const [zero, uniform, reversal] = sheets
  for (const [i, sign] of [1, -1].entries()) {
    const field = uniform[i].field - zero[i].field
    const residual = sign * (reversal[i].field - zero[i].field)
    assert.ok(Math.abs(field - decay) < 0.001, 'Uniform field lost its 60 Hz relaxation rate')
    assert.ok(Math.abs(field - residual - diffusion) < 0.001, 'Reversal failed to diffuse on both sides')
    assert.ok(Math.abs(uniform[i].heat - zero[i].heat) < 0.001, 'Uniform field created resistive heat')
    assert.ok(Math.abs(reversal[i].heat - zero[i].heat - heating) < 0.001, 'Missing current sheet heating')
  }
  for (const s of stats) {
    assert.ok(s.sd > 0.002 && s.dz > 0.001, 'Collapsed or flat field')
    assert.ok(s.seam < s.dx * 2.5, 'Azimuth seam')
    if (s.field === 'density' || s.field === 'heat') {
      assert.ok(Math.abs(s.mean) < 0.05 && s.sd > 0.17 && s.sd < 0.22, 'Gas perturbation range')
    }
  }
  for (const { tick, r, peak, cells, expected } of travel) {
    assert.ok(peak > 0.8 && Math.abs(cells / expected - 1) < 0.2,
      `Lost differential rotation at tick ${tick}, ${r} Rs: ${cells} cells, expected ${expected}`)
  }
  for (const { sign, replenished, rising, sinking, same, outward } of plumes) {
    const face = sign > 0 ? 'upper' : 'lower'
    assert.ok(rising > 0.012 && sinking < -0.012, `Lost buoyancy on ${face} face`)
    assert.ok(outward > same + 0.02, `Hot gas stopped rising on ${face} face`)
    assert.ok(outward > (replenished ? 0.6 : 0.18), `Short-lived clouds on ${face} face`)
  }
} finally {
  await browser?.close()
  await server.close()
}
