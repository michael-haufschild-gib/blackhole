// Inject a known optical depth at the end of the two-output gas pass.
// Compare a fixed view with and without the instanced strands. With no
// ship in frame, only the strand light can respond to this test column.
function controlColumn(encoder, transmission, enabled) {
  const begin = encoder.beginRenderPass.bind(encoder)
  let column
  encoder.beginRenderPass = (descriptor) => {
    if (column) {
      const clearValue = [0, 0, 0, transmission]
      begin({ colorAttachments: [{ ...column, clearValue, loadOp: 'clear' }] }).end()
    }
    column = descriptor.colorAttachments[1]
    const pass = begin(descriptor)
    const draw = pass.draw.bind(pass)
    pass.draw = (...args) => {
      if (enabled || !(args[1] > 1)) draw(...args)
    }
    return pass
  }
}

function flux(a, b) {
  let sum = 0
  for (let i = 0; i < a.length; i += 4) sum += Math.abs(a[i] - b[i])
  return sum
}

// Keep the scene in linear HDR to isolate the intrinsic light. Display
// exposure and glare can differ between cruising and skimming the disk.
export async function strandCover(gpu, scene, device, flight) {
  const { width: w, height: h } = scene
  const bytesPerRow = Math.ceil((w * 8) / 256) * 256
  const buffer = device.createBuffer({
    size: bytesPerRow * h,
    usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
  })
  const create = device.createCommandEncoder.bind(device)
  const { frame } = flight.frame(w / h, h, [1, 1, 1, 1])
  frame[32] = 0
  async function read(transmission, enabled = true) {
    device.createCommandEncoder = (...args) => {
      const encoder = create(...args)
      controlColumn(encoder, transmission, enabled)
      return encoder
    }
    gpu.draw(frame, null)
    const cmd = create()
    cmd.copyTextureToBuffer({ texture: scene }, { buffer, bytesPerRow }, [w, h])
    device.queue.submit([cmd.finish()])
    await buffer.mapAsync(GPUMapMode.READ)
    const pixels = new Float16Array(buffer.getMappedRange()).slice()
    buffer.unmap()
    return pixels
  }
  const rows = []
  try {
    for (const time of [3.3, 4.4, 6.4]) {
      frame[3] = frame[23] = time
      frame[21] = 1
      const plain = await read(0, false)
      const clear = flux(plain, await read(1))
      const blocked = flux(plain, await read(0))
      frame[21] = 0
      const free = flux(plain, await read(1))
      rows.push({ time, clear, blocked, free })
    }
    return rows
  } finally {
    delete device.createCommandEncoder
    buffer.destroy()
  }
}
