// Force the compact WebGL renderer to blend into eight-bit targets.
import assert from 'node:assert/strict'

// Emulate a phone that supports WebGL 2 but has no float render targets.
// Texture sampling and all rendering still run through the real GL driver.
export function restrictGL() {
  Object.defineProperty(navigator, 'gpu', { value: undefined })
  const proto = WebGL2RenderingContext.prototype
  const getExtension = proto.getExtension
  window.blockedExtensions = []
  proto.getExtension = function (name) {
    if (/^EXT_color_buffer_(half_)?float$/i.test(name)) {
      window.blockedExtensions.push(name)
      return null
    }
    return getExtension.call(this, name)
  }
}

async function measure() {
  const [{ createGL }, { loadAssets }, { Descent }] = await Promise.all([
    import('/src/gl.ts'), import('/src/renderer.ts'), import('/src/flight/descent.ts'),
  ])
  const canvas = document.createElement('canvas')
  const w = canvas.width = 360, h = canvas.height = 640
  const assets = await loadAssets(true)
  const engine = await createGL(canvas, assets)
  assets.sky.close()
  assets.plasma.close()
  engine.resize(w, h, 'Auto')
  const { checkGLHull } = await import('/tests/optics/occlusion.mjs')
  checkGLHull(canvas, engine)
  await engine.prepare('descent')
  const gl = canvas.getContext('webgl2')
  const draw = gl.drawArraysInstanced.bind(gl)
  let draws = 0
  gl.drawArraysInstanced = (...args) => {
    draws++
    draw(...args)
  }
  const ride = new Descent([0, 0.26, 0.966])
  function expose(clock) {
    const frame = ride.frame(w/h, h, [0.35, 0]).frame
    // Only mote transmission varies this early. Arrival starts at -9.12.
    frame[18] = clock
    engine.descend(frame)
    const pixels = new Uint8Array(4*w*h)
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, pixels)
    return pixels
  }
  const samples = []
  for (const time of [50, 90, 220]) {
    ride.elapsed = time
    const full = expose(-9.8)
    const dim = expose(-9.13)
    let light = 0
    for (let i = 1; i < full.length; i += 4) light += full[i] - dim[i]
    samples.push({ time, light })
  }
  return { blocked: window.blockedExtensions, samples, draws, error: gl.getError() }
}

export async function rgba8(browser, url) {
  const page = await browser.newPage({ baseURL: url })
  try {
    await page.addInitScript(restrictGL)
    await page.route('**/rgba8', route => route.fulfill({
      contentType: 'text/html', body: '<!doctype html><link rel="icon" href="data:,">',
    }))
    await page.goto('/rgba8')
    const { blocked, samples, draws, error } = await page.evaluate(measure)
    console.table(samples)
    assert.deepEqual([...new Set(blocked)], ['EXT_color_buffer_float', 'EXT_color_buffer_half_float'])
    assert.equal(error, 0, 'WebGL error on eight-bit targets')
    assert.equal(draws, 0, 'Separate mote draws clamp bright points before attenuation on RGBA8')
    for (const { time, light } of samples) assert.ok(light > 20, 'lost the motes at ' + time)
  } finally {
    await page.close()
  }
}
