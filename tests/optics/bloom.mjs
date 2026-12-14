import { present, vs } from '../../src/quad.wgsl?glsl'
import { down, down8, finish, up } from '../../src/post.wgsl?glsl'
import { programs } from '../../src/render/programs.ts'

// The four filtered taps on HDR targets should integrate the same
// kernel as the nine taps on the eight-bit path. Compare a single
// reduction before quantization can accumulate down the pyramid.
export async function compareBloom() {
  const canvas = document.createElement('canvas')
  const gl = canvas.getContext('webgl2', { antialias: false, premultipliedAlpha: false })
  const [paired, reference, expand] = await programs(gl, [vs, down], [vs, down8], [vs, up])
  gl.disable(gl.DITHER)
  gl.activeTexture(gl.TEXTURE1)
  const target = gl.TEXTURE_2D
  gl.bindTexture(target, gl.createTexture())
  gl.texParameteri(target, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
  gl.texParameteri(target, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
  gl.texParameteri(target, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
  function draw(program) {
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
    const a = draw(reference), b = draw(paired)
    if (Math.max(...a) < 64 || gl.getError()) throw Error('Could not read the bloom surface')
    for (let i = 0; i < a.length; i++) peak = Math.max(peak, Math.abs(a[i] - b[i]))
  }
  return { peak, ...falloff(gl, expand, draw) }
}

// Expansion of one small emitter must fall away from the center.
// Dark troughs with brighter neighbors appear as duplicate stars.
function falloff(gl, expand, draw) {
  const texels = new Uint8Array(9 * 9 * 4)
  texels[4 * 40] = 255
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 9, 9, 0, gl.RGBA, gl.UNSIGNED_BYTE, texels)
  gl.canvas.width = gl.canvas.height = 18
  gl.viewport(0, 0, 18, 18)
  const field = draw(expand)
  if (gl.getError()) throw Error('Could not sample bloom expansion')
  const at = (x, y) => field[4 * ((9 + y) * 18 + 9 + x)]
  let rebound = 0
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      rebound = Math.max(rebound, Math.max(at(x + 1, y), at(x, y + 1)) - at(x, y))
    }
  }
  return { rebound, core: at(0, 0), wing: at(1, 1) }
}

// Isolate the two optical sources that the lens adds in the final pass.
// Hold material, bloom texture and gas black, with a clear sightline.
export async function lensExposure() {
  const canvas = document.createElement('canvas')
  const w = (canvas.width = 384)
  const h = (canvas.height = 240)
  const gl = canvas.getContext('webgl2', { antialias: false })
  const [program] = await programs(gl, [present, finish])
  gl.useProgram(program)
  gl.disable(gl.DITHER)
  const target = gl.TEXTURE_2D
  for (const unit of [1, 2, 3]) {
    gl.activeTexture(gl.TEXTURE0 + unit)
    gl.bindTexture(target, gl.createTexture())
    gl.texParameteri(target, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
    const texel = new Uint8Array([0, 0, 0, unit === 3 ? 255 : 0])
    gl.texImage2D(target, 0, gl.RGBA8, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, texel)
  }
  const frame = new Float32Array(36)
  frame[2] = 2
  frame[7] = w / h
  frame[11] = 0.33
  frame[15] = h
  frame[17] = 1.7
  gl.bindBufferBase(gl.UNIFORM_BUFFER, 0, gl.createBuffer())
  const result = new Uint8Array(w * h * 4)
  function signal(exposure) {
    frame[16] = exposure
    gl.bufferData(gl.UNIFORM_BUFFER, frame, gl.DYNAMIC_DRAW)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, result)
    if (gl.getError()) throw Error('Could not sample lens')
    let energy = 0
    for (let i = 0; i < result.length; i += 4) energy += result[i] + result[i + 1] + result[i + 2]
    return energy
  }

  const levels = [0.25, 0.35, 1, 2.5]
  const dark = signal(1)
  frame[24] = 1
  const glass = levels.map(signal)
  frame.set([0.5, 0.46, 0.525, 0.5, 0.5, 0.54, 0.475, 0.5, 1, 0, 0.1], 24)
  const drives = levels.map(signal)

  // A linear HDR step chart in the center of the frame, with
  // scattering off, checks the toe and shoulder of the print curve.
  frame.fill(0, 24)
  frame[32] = -1
  frame[17] = 0
  gl.activeTexture(gl.TEXTURE1)
  const chart = [0, 0.001, 0.01, 0.18, 1, 4, 10, 15, 100]
  const steps = chart.map(level => {
    const light = new Float32Array([level, level, level, 0])
    gl.texImage2D(target, 0, gl.RGBA16F, 1, 1, 0, gl.RGBA, gl.FLOAT, light)
    signal(1/1.47)
    return result[2 * (w + h * w)]
  })
  return { dark, glass, drives, steps }
}
