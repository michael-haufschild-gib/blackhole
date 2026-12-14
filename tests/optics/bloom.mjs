import { vs } from '../../src/quad.wgsl?glsl'
import { down, down8 } from '../../src/post.wgsl?glsl'
import { programs } from '../../src/render/programs.ts'

// The four filtered taps on HDR targets should integrate the same
// kernel as the nine taps on the eight-bit path. Compare a single
// reduction before quantization can accumulate down the pyramid.
export async function compareBloom() {
  const canvas = document.createElement('canvas')
  const gl = canvas.getContext('webgl2', { antialias: false, premultipliedAlpha: false })
  const [paired, reference] = await programs(gl, [vs, down], [vs, down8])
  gl.disable(gl.DITHER)
  gl.activeTexture(gl.TEXTURE1)
  const target = gl.TEXTURE_2D
  gl.bindTexture(target, gl.createTexture())
  gl.texParameteri(target, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
  gl.texParameteri(target, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
  gl.texParameteri(target, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
  function reduce(program) {
    const { width, height } = canvas
    const result = new Uint8Array(width * height * 4)
    gl.useProgram(program)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
    gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, result)
    return result
  }

  let peak = 0
  for (const [w, h] of [[72, 50], [69, 36], [36, 69], [63, 37], [1, 9], [2, 1]]) {
    canvas.width = Math.max(1, w >> 1)
    canvas.height = Math.max(1, h >> 1)
    gl.viewport(0, 0, canvas.width, canvas.height)
    const pixels = Uint8Array.from({ length: w * h * 4 }, (_, i) => (i * i + 31 * i) & 255)
    gl.texImage2D(target, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, pixels)
    const a = reduce(reference), b = reduce(paired)
    if (Math.max(...a) < 64 || gl.getError()) throw Error('Could not read the bloom surface')
    for (let i = 0; i < a.length; i++) peak = Math.max(peak, Math.abs(a[i] - b[i]))
  }
  return peak
}
