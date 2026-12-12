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
  const { hullCover } = await import('/tests/optics/occlusion.mjs')
  const cover = await hullCover(gpu, canvas, flight, near, device, sampleHull)
  const { strandCover } = await import('/tests/optics/strands.mjs')
  const layers = await strandCover(gpu, scene, device, flight)
  const { continuity } = await import('/tests/optics/continuity.mjs')
  const { curtains } = await import('/tests/optics/curtain.mjs')
  return { rows: results, cover, layers, shifted: continuity(gpu, canvas), sheets: curtains(gpu, canvas) }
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
  const { rows, cover, layers, shifted, sheets } = await page.evaluate(passage, process.argv.includes('--phone'))
  assert.deepEqual(errors, [])
  checkCover(cover)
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
