// npm run test:passage [-- --phone]
import { createServer } from 'vite'
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'

async function passage(compact) {
  const [{ Flight }, { createGPU }, { loadAssets }, { captureVolumes }] = await Promise.all([
    import('/src/flight.ts'), import('/src/gpu.ts'), import('/src/renderer.ts'), import('/tests/surf.mjs'),
  ])
  const canvas = document.createElement('canvas')
  canvas.width = compact ? 256 : 400
  canvas.height = compact ? 400 : 256
  const gpu = await createGPU(canvas, await loadAssets(compact), () => { throw Error('WebGPU device lost') })
  const { device, near, disk, scene } = captureVolumes(gpu, canvas)
  const targets = [near, disk]
  const { width: w, height: h } = disk
  const bytesPerRow = Math.ceil(w * 8 / 256) * 256
  const bytes = bytesPerRow * h
  const stride = bytesPerRow / 2

  // Use the actual chase projection for all twelve pods and the central shuttle.
  function sampleHull(pixels, ship) {
    let transmission = 0, light = 0
    for (let i = 0; i <= 12; i++) {
      const radius = i === 12 ? 0 : 0.818
      const x = radius * Math.sin(i * Math.PI / 6)
      const y = radius * Math.cos(i * Math.PI / 6)
      const project = j => x * ship[j] + y * ship[j + 4] + 0.2 * ship[j + 8] + ship[j + 12]
      const sx = Math.floor(0.5 * w * (1 + project(0) / project(3)))
      const sy = Math.floor(0.5 * h * (1 - project(1) / project(3)))
      const offset = stride * sy + 4 * sx
      transmission += pixels[offset + 3]
      light += pixels[offset]
    }
    return { hull: transmission / 13, light: light / 13 }
  }

  function upper(pixels, lo, hi) {
    let sum = 0, count = 0
    for (let y = 0; y < h * 0.25; y++) {
      for (let x = Math.floor(lo * w); x < hi * w; x++) {
        sum += pixels[stride * y + 4 * x + 3]
        count++
      }
    }
    return sum / count
  }

  // Keep the solver running through the approach, then measure every
  // frame for twelve seconds. Batch six pairs of copies per GPU readback.
  const frames = 6
  const buffer = device.createBuffer({
    size: 2 * frames * bytes, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
  })
  const flight = new Flight()
  flight.select('surf')
  const idle = { thrust: 0, strafe: 0, rise: 0, boost: false, yaw: 0, pitch: 0 }
  function advance() {
    flight.update(1 / 24, idle)
    const { frame, ship } = flight.frame(canvas.width / canvas.height, canvas.height, [1, 1, 1, 1])
    gpu.draw(frame, ship)
    return ship
  }
  for (let i = 0; i < 96; i++) advance()
  const results = []
  for (let batch = 0; batch < 48; batch++) {
    const ships = []
    for (let i = 0; i < frames; i++) {
      ships.push(advance().slice())
      const cmd = device.createCommandEncoder()
      targets.forEach((texture, j) => {
        const offset = (2 * i + j) * bytes
        cmd.copyTextureToBuffer({ texture }, { buffer, bytesPerRow, offset }, [w, h])
      })
      device.queue.submit([cmd.finish()])
    }
    await buffer.mapAsync(GPUMapMode.READ)
    const mapped = buffer.getMappedRange()
    ships.forEach((ship, i) => {
      const near = new Float16Array(mapped, 2 * i * bytes, bytes / 2)
      const disk = new Float16Array(mapped, (2 * i + 1) * bytes, bytes / 2)
      results.push({
        ...sampleHull(near, ship),
        left: upper(near, 0, 0.25), right: upper(near, 0.75, 1),
        above: upper(near, 0, 1), sky: upper(disk, 0, 1),
      })
    })
    buffer.unmap()
  }
  buffer.destroy()
  const { strandCover } = await import('/tests/optics/strands.mjs')
  const layers = await strandCover(gpu, scene, device, flight)
  const { hullCover, pullback } = await import('/tests/optics/occlusion.mjs')
  const { cover, deck } = await hullCover(gpu, canvas, flight, near, device, sampleHull)
  // Read scene alpha before the steering probes resize and release it.
  const departure = await pullback(flight, gpu, scene, device)
  const { continuity } = await import('/tests/optics/continuity.mjs')
  const { curtains } = await import('/tests/optics/curtain.mjs')
  const { flicker } = await import('/tests/optics/flicker.mjs')
  const { lookaround } = await import('/tests/optics/lookaround.mjs')
  const { sky } = await import('/tests/optics/sky.mjs')
  const { limb } = await import('/tests/optics/limb.mjs')
  const { checkProjection } = await import('/tests/optics/projection.mjs')
  if (!compact) {
    const { checkTransition } = await import('/tests/optics/kerr.mjs')
    checkTransition(gpu, canvas)
  }
  return {
    rows: results, cover, deck, layers, shifted: continuity(gpu, canvas), sheets: curtains(gpu, canvas),
    motion: flicker(gpu, canvas),
    down: lookaround(gpu, canvas),
    projection: await checkProjection(device, compact),
    sky: sky(gpu, canvas),
    limb: limb(gpu, canvas),
    pullback: departure,
  }
}

function analyze(rows) {
  const table = []
  for (let i = 0; i < rows.length; i += 6) {
    const slice = rows.slice(i, i + 6)
    const average = key => +(slice.reduce((total, row) => total + row[key], 0) / slice.length).toFixed(3)
    table.push({
      time: 4 + i / 24, hull: average('hull'), lowest: +Math.min(...slice.map(r => r.hull)).toFixed(3),
      light: average('light'), left: average('left'), right: average('right'), above: average('above'), sky: average('sky'),
    })
  }
  console.log('Transmission from camera to ship, upper corners and upper quarter.')
  console.log('Sky includes distant plasma. Light measures foreground red radiance over the hull.')
  console.table(table)
  // Hysteresis separates genuine clearing and re-entry from small
  // variations while passing through one turbulent volume.
  let covered = false, crossings = 0
  for (const row of table) {
    if (row.hull < 0.65) covered = true
    if (covered && row.hull > 0.9) {
      crossings++
      covered = false
    }
  }
  const min = key => Math.min(...rows.map(row => row[key]))
  const clear = rows.filter(row => row.hull > 0.9).length / rows.length
  console.log({ crossings, clear, hull: min('hull'), left: min('left'), right: min('right'), above: min('above') })
  assert.ok(crossings >= 2, 'Expect multiple plasma crossings followed by clear views of the hull')
  assert.ok(clear > 0.3, 'Nearby gas obscures the ship too often')
  assert.ok(rows.every(row => row.sky <= row.above + 0.001), 'Nearer gas must pass at least as much light')
  assert.ok(table.some(row => row.hull < 0.65 && row.light > 0.1), 'Missing sustained hot foreground gas')
  assert.ok(table.some(row => row.above < 0.8), 'No foreground eruption above the flight path')
  assert.ok(table.some(row => row.left - row.right > 0.15), 'Missing gas sweeping in from the right')
  assert.ok(table.some(row => row.right - row.left > 0.15), 'Missing gas passing on the left')
}

function checkCover(cover) {
  console.table(cover)
  for (let i = 0; i < cover.length; i += 2) {
    const free = cover[i], surf = cover[i + 1]
    assert.ok(Math.abs(free.T - surf.T) < 0.01, 'Flight mode changed local gas density at h/r=' + free.height)
  }
  const clear = cover[0], dark = cover.find(row => row.surf === 0 && row.height === 0)
  assert.ok(clear.T > 0.95 && dark.T < 0.25, 'Missing near-side absorption in Free flight')
  for (const source of ['hull', 'engines']) {
    assert.ok(clear[source] > 0, 'Missing reference ' + source)
    assert.ok(dark[source] < clear[source] * 0.6, source + ' shines through optically thick gas')
  }
}

const server = await createServer({ server: { host: '127.0.0.1', port: 5222 }, logLevel: 'error' })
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
  await page.route('**/passage-test', route => route.fulfill({
    contentType: 'text/html', body: '<!doctype html><link rel="icon" href="data:,">',
  }))
  await page.goto('/passage-test')
  const result = await page.evaluate(passage, process.argv.includes('--phone'))
  const { rows, cover, deck, layers, shifted, sheets, motion, down, projection } = result
  assert.deepEqual(errors, [])
  console.table(result.sky)
  assert.ok(result.sky.every(row => row.points >= 12 && row.streaks <= row.points * 0.1),
    'Unresolved stars smeared or vanished along the lensed limb')
  console.table(result.limb)
  for (const row of result.limb) {
    const where = ' on the ' + row.pose + ' arc at t=' + row.time
    assert.ok(row.half < 2.8 && row.spikes < 0.023, 'Unresolved lines shimmer during a half-pixel pan' + where)
    assert.ok(row.light > 93 && row.light < 223 && row.detail + row.across > 9, 'Missing lensed hot gas' + where)
  }
  checkCover(cover)
  for (const {tick, span, expected} of result.pullback) {
    assert.ok(Math.abs(span-expected) <= 2 + 0.12*expected,
      `Hull clipped at tour frame ${tick}, expected ${expected} px, got ${span} px`)
  }
  console.table(projection)
  for (const {time, yaw, total, ratio} of projection) {
    assert.ok(total > 1 && ratio < 0.0001, `Plasma strip folded over at yaw ${yaw}°, t=${time}. Inverted fraction ${ratio}`)
  }
  console.table(deck)
  // A submerged, outward vertical ray crosses roughly half a scale
  // height of dense material. Horizontal rays (checkCover) stay in it.
  for (const row of deck) {
    assert.ok(row.side ? row.T > 0.7 : row.T < 0.6, 'Incorrect optical depth looking down at t=' + row.time + ', side=' + row.side)
  }
  analyze(rows)
  console.table(layers)
  assert.ok(layers.some(row => row.clear > 1), 'Missing coronal strand emission')
  assert.ok(layers.every(row => row.blocked === 0), 'Foreground gas failed to hide distant coronal strands')
  // Overlapping triangle strips add in half precision. Different tile
  // execution orders can round a few pixels differently between draws.
  assert.ok(layers.every(row => Math.abs(row.free - row.clear) <= 0.00005 * row.clear),
    'Mode switch changed emission in a fixed gas column')
  console.table(sheets)
  const average = sheets.reduce((s, row) => s + row.alignment, 0) / sheets.length
  assert.ok(average < 0.18, 'Vertical sheets visible along the orbital flow at 7.6 Rs, correlation=' + average)
  assert.ok(sheets.every(row => row.contrast > 16), 'Missing small-scale contrast in the outer disk')
  assert.ok(sheets.every(row => row.error < 0.25), 'Plasma shimmers during pan along the disk at 7.6 Rs')
  console.table(motion)
  for (const fps of [60, 30]) {
    const frames = motion.filter(row => row.fps === fps)
    const flashes = frames.reduce((sum, row) => sum + row.flashes, 0) / frames.length
    assert.ok(flashes < (fps === 60 ? 0.023 : 0.055), 'Bright pixel flicker along the disk at ' + fps + ' FPS, fraction=' + flashes)
    assert.ok(frames.every(row => row.detail > 19 && row.motion > 5), 'Grazing view lost animated fine structure')
  }
  console.table(down)
  const spikes = key => down.reduce((sum, row) => sum + row[key], 0) / down.length
  assert.ok(spikes('fast') < 0.055 && spikes('slow') < 0.13, 'Rapid flashing on steep turns in Surf')
  for (const row of down) {
    const angle = ' in Surf looking ' + row.pitch + '° down at yaw ' + row.yaw + '°, t=' + row.time
    assert.ok(row.mean > 54 && row.mean < 200 && row.light > 0.012, 'Disk lost its hot interior' + angle)
    assert.ok(row.sigma > 22 && row.detail > 7 && row.across > 7, 'Missing fine plasma structure' + angle)
    assert.ok(row.error < 0.25, 'Plasma shimmers during pan' + angle)
    assert.ok(row.motion > 10 && row.residual < 0.56, 'Gas failed to move with its local orbit' + angle)
  }
  console.table(shifted)
  for (const row of shifted) {
    const at = ' in ' + (row.surf ? 'Surf' : 'Free at 2.72 Rs') + ', t=' + row.time + ' seconds'
    assert.ok(row.error < 0.25, 'Plasma shimmers during one-pixel pan' + at + ', error=' + row.error)
    assert.ok(row.detail > 6 && row.across > 9, 'Filtered away local plasma texture' + at)
  }
} finally {
  await browser?.close()
  await server.close()
}
