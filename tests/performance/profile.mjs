// Only installed on the benchmark page. Metal timestamps overlap across
// passes. Measure sensitivity by omitting draws for one stage at a time.
// Wall-time differences include downstream effects and are not additive.
function installProfile() {
  const textures = new Map()
  let device
  let skip = ''
  const adapter = GPUAdapter.prototype
  const request = adapter.requestDevice
  adapter.requestDevice = async function (descriptor = {}) {
    device = await request.call(this, descriptor)
    return device
  }
  const bytes = { rgba16float: 8, r8unorm: 1, rg8unorm: 2, r16float: 2 }
  const create = GPUDevice.prototype.createTexture
  GPUDevice.prototype.createTexture = function (desc) {
    const t = create.call(this, desc)
    let size = 0
    for (let mip = 0; mip < t.mipLevelCount; mip++) {
      size += Math.max(1, t.width >> mip) * Math.max(1, t.height >> mip) *
        Math.max(1, t.depthOrArrayLayers >> mip)
    }
    textures.set(t, size * (bytes[t.format] || 4) * t.sampleCount)
    return t
  }
  const destroy = GPUTexture.prototype.destroy
  GPUTexture.prototype.destroy = function () {
    textures.delete(this)
    return destroy.call(this)
  }

  function probe(proto, draws) {
    const select = proto.setPipeline
    let label
    proto.setPipeline = function (pipeline) {
      label = pipeline.label
      select.call(this, pipeline)
    }
    for (const method of draws) {
      const draw = proto[method]
      proto[method] = function (...args) {
        if (!skip || !label.startsWith(skip)) draw.apply(this, args)
      }
    }
  }
  probe(GPURenderPassEncoder.prototype, ['draw', 'drawIndexed'])
  probe(GPUComputePassEncoder.prototype, ['dispatchWorkgroups'])
  window.profiler = {
    async drain() { await device.queue.onSubmittedWorkDone() },
    omit(stage) { skip = stage },
    memory() { return [...textures.values()].reduce((x, y) => x + y, 0) / 1048576 },
  }
}
export { installProfile }
