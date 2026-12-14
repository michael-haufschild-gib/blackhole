import type { Assets } from '../renderer.ts'

// A 3D mip level averages eight neighboring voxels, including their alpha.
// Build once during pipeline compilation, with no per-slice render passes.
function volumeMip(source: Uint8Array, side: number) {
  const row = 4 * side,
    slice = row * side
  const result = new Uint8Array(source.length / 8)
  let i = 0
  for (let z = 0; z < side; z += 2) {
    for (let y = 0; y < side; y += 2) {
      for (let x = 0; x < side; x += 2) {
        const first = z * slice + y * row + 4 * x
        for (let channel = 0; channel < 4; channel++) {
          const a = first + channel,
            b = a + row,
            c = a + slice,
            d = c + row
          const sum =
            source[a] +
            source[a + 4] +
            source[b] +
            source[b + 4] +
            source[c] +
            source[c + 4] +
            source[d] +
            source[d + 4]
          result[i++] = (sum + 4) >> 3
        }
      }
    }
  }
  return result
}

export function createVapor(gpu: GPUDevice, assets: Assets) {
  const nVapor = assets.vaporSize
  const vapor = gpu.createTexture({
    dimension: '3d',
    format: 'rgba8unorm',
    size: [nVapor, nVapor, nVapor],
    mipLevelCount: 1 + Math.log2(nVapor),
    usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
  })
  let voxels = assets.vapor
  for (let mipLevel = 0; mipLevel < vapor.mipLevelCount; mipLevel++) {
    const n = nVapor >> mipLevel
    gpu.queue.writeTexture({ texture: vapor, mipLevel }, voxels, { bytesPerRow: n * 4, rowsPerImage: n }, [
      n,
      n,
      n,
    ])
    if (n > 1) voxels = volumeMip(voxels, n)
  }
  return vapor.createView()
}
