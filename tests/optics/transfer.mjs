// A uniform backlight exposes errors in the final transfer between the
// low-resolution column and its analytic continuation. Zero disk light
// leaves the opacity intact. No test branch is needed in the shaders.
export function whiteSky() {
  const c = new OffscreenCanvas(512, 256)
  const ctx = c.getContext('2d')
  ctx.fillStyle = 'white'
  ctx.fillRect(0, 0, 512, 256)
  return c.transferToImageBitmap()
}

export async function centerLight(device, texture) {
  const width = 64, height = 32
  const bytesPerRow = width * 8
  const origin = [Math.floor((texture.width - width) / 2), Math.floor((texture.height - height) / 2)]
  const buffer = device.createBuffer({
    size: bytesPerRow * height, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
  })
  const cmd = device.createCommandEncoder()
  cmd.copyTextureToBuffer({ texture, origin }, { buffer, bytesPerRow }, [width, height])
  device.queue.submit([cmd.finish()])
  await buffer.mapAsync(GPUMapMode.READ)
  const pixels = new Float16Array(buffer.getMappedRange())
  let sum = 0
  for (let i = 1; i < pixels.length; i += 4) sum += pixels[i]
  buffer.destroy()
  return sum / (width * height)
}

export async function transmission(flight, gpu, { device, scene }) {
  function render(r, angle, aim) {
    const { frame } = flight.frame(scene.width / scene.height, scene.height, [1, 0, 0, 1])
    frame.set([0, r * Math.sin(angle), r * Math.cos(angle)])
    frame.set([1, 0, 0], 4)
    frame.set([0, Math.cos(aim), -Math.sin(aim), 0.035], 8)
    frame.set([0, -Math.sin(aim), -Math.cos(aim)], 12)
    gpu.draw(frame, null)
    return centerLight(device, scene)
  }
  const clear = await render(40, 0, -2.3)
  if (!(clear > 0.05)) throw Error('Missing sky backlight')
  const rows = []
  async function measure(observer, angle, aim) {
    const T = await render(observer, angle, aim) / clear
    rows.push({ observer, angle, T: +T.toFixed(4) })
  }
  // Approximately b = 6.4, with first equatorial radius in the bright body.
  for (const a of [0.86, 0.98, 1.04, -0.86, -0.98, -1.04]) {
    await measure(40, a, a + Math.sign(a) * Math.asin(6.4 * Math.sqrt(1 - 1 / 40) / 40))
  }
  // Escaping in the equatorial plane from inside the central clearing.
  for (const r of [2.08, 2.34, 2.36, 2.55]) {
    for (const a of [-0.008, 0, 0.008]) await measure(r, a, Math.PI)
  }
  return rows
}
