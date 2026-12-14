import { buildSinger } from './actor.ts'
import { bristleOffset, stride } from './geometry.ts'
import { Palette } from './joints.ts'
import { animate, inView } from './pose.ts'
import type { Pair } from '../render/programs.ts'
import { vs, fs } from './singer.wgsl?glsl'

export const shaders: Pair = [vs, fs]

export async function createSinger(
  gl: WebGL2RenderingContext,
  compact: boolean,
  singer: WebGLProgram,
  fallback: boolean,
) {
  const mesh = await buildSinger(compact)
  const count = mesh.indices.length
  const first = mesh.solidIndices
  const vao = gl.createVertexArray()
  gl.bindVertexArray(vao)
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
  gl.bufferData(gl.ARRAY_BUFFER, mesh.vertices, gl.STATIC_DRAW)
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer())
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, mesh.indices, gl.STATIC_DRAW)
  for (let i = 0; i < 3; i++) {
    gl.vertexAttribPointer(i, i === 2 ? 3 : 4, gl.FLOAT, false, stride * 4, 16 * i)
    gl.enableVertexAttribArray(i)
  }
  gl.vertexAttribPointer(3, 4, gl.BYTE, true, stride * 4, bristleOffset)
  gl.enableVertexAttribArray(3)
  gl.bindVertexArray(null)
  gl.bindBuffer(gl.ARRAY_BUFFER, null)

  // Binding zero belongs to the camera and the subsequent post pass.
  // Using slot one for the palette leaves that binding intact on reset.
  const pose = new Palette()
  const palette = gl.createBuffer()
  const binding = gl.getParameter(gl.UNIFORM_BUFFER_BINDING)
  gl.bindBuffer(gl.UNIFORM_BUFFER, palette)
  gl.bufferData(gl.UNIFORM_BUFFER, pose.data.byteLength, gl.DYNAMIC_DRAW)
  gl.bindBufferBase(gl.UNIFORM_BUFFER, 1, palette)
  gl.bindBuffer(gl.UNIFORM_BUFFER, binding)
  const blocks = gl.getProgramParameter(singer, gl.ACTIVE_UNIFORM_BLOCKS)
  for (let i = 0; i < blocks; i++) gl.uniformBlockBinding(singer, i, 1)

  return {
    draw(data: Float32Array<ArrayBuffer>, warm = false) {
      if (!warm && !inView(data)) return
      const values = animate(pose, data)
      values[32] = Number(fallback)
      gl.bindBuffer(gl.COPY_WRITE_BUFFER, palette)
      gl.bufferSubData(gl.COPY_WRITE_BUFFER, 0, values)
      gl.bindBuffer(gl.COPY_WRITE_BUFFER, null)
      gl.useProgram(singer)
      gl.enable(gl.DEPTH_TEST)
      gl.clear(gl.DEPTH_BUFFER_BIT)
      gl.bindVertexArray(vao)
      gl.enable(gl.BLEND)
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
      gl.drawElements(gl.TRIANGLES, warm ? 3 : first, gl.UNSIGNED_INT, 0)
      if (!warm) {
        gl.depthMask(false)
        gl.drawElements(gl.TRIANGLES, count - first, gl.UNSIGNED_INT, first * 4)
        gl.depthMask(true)
      }
      gl.disable(gl.BLEND)
      gl.bindVertexArray(null)
      gl.disable(gl.DEPTH_TEST)
    },
  }
}
