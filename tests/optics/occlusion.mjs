// Hold the material state and camera fixed. Changing the flight control
// must not remove the gas in front of the hull. Look at the actual engine
// and model contributions separately by subtracting the no-ship canvas.
export async function hullCover(gpu, canvas, flight, near, device, sampleHull) {
  const { width: w, height: h } = near
  const bytesPerRow = Math.ceil((w * 8) / 256) * 256
  const buffer = device.createBuffer({
    size: bytesPerRow * h,
    usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
  })
  const ctx = new OffscreenCanvas(canvas.width, canvas.height).getContext('2d', { willReadFrequently: true })
  const { frame, ship } = flight.frame(canvas.width / canvas.height, canvas.height, [1, 1, 0, 0])
  const radius = Math.hypot(frame[0], frame[2])
  // Neither the disk luminosity nor stars are needed to see how the gas
  // attenuates a source. Turning them off preserves the optical depths.
  function pixels(model, engines) {
    frame[32] = Number(engines)
    gpu.draw(frame, model ? ship : null)
    ctx.drawImage(canvas, 0, 0)
    return ctx.getImageData(0, 0, canvas.width, canvas.height).data
  }
  function difference(a, b) {
    let sum = 0
    for (let i = 2; i < a.length; i += 4) sum += Math.abs(a[i] - b[i])
    return sum
  }
  const rows = []
  for (const height of [0.28, 0.027, 0, -0.027]) {
    frame[1] = radius * height
    for (const surf of [0, 1]) {
      frame[21] = ship[27] = surf
      const reference = pixels(false, false)
      const hull = difference(pixels(true, false), reference)
      const engines = difference(pixels(false, true), reference)
      const cmd = device.createCommandEncoder()
      cmd.copyTextureToBuffer({ texture: near }, { buffer, bytesPerRow }, [w, h])
      device.queue.submit([cmd.finish()])
      await buffer.mapAsync(GPUMapMode.READ)
      const { hull: T } = sampleHull(new Float16Array(buffer.getMappedRange()), ship)
      buffer.unmap()
      rows.push({ height, surf, hull, engines, T: +T.toFixed(4) })
    }
  }
  buffer.destroy()
  return rows
}
