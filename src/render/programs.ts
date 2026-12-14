import type { Shader } from '../quad.wgsl?glsl'

export type Pair = [Shader, Shader]

// Submit the entire batch before asking the driver for results. Even
// COMPILE_STATUS on a single shader can block several animation frames.
async function ready(gl: WebGL2RenderingContext, batch: WebGLProgram[], ext: KHR_parallel_shader_compile) {
  const done = (p: WebGLProgram) => gl.getProgramParameter(p, ext.COMPLETION_STATUS_KHR)
  while (!batch.every(done)) {
    if (gl.isContextLost()) throw new Error('WebGL context lost during compilation')
    await new Promise(resolve => setTimeout(resolve, 4))
  }
}

function validate(gl: WebGL2RenderingContext, program: WebGLProgram) {
  if (gl.getProgramParameter(program, gl.LINK_STATUS)) return
  const errors = (gl.getAttachedShaders(program) ?? []).map(s => gl.getShaderInfoLog(s))
  errors.push(gl.getProgramInfoLog(program))
  throw new Error(errors.filter(Boolean).join('\n') || 'GLSL linking failed')
}

function bind(gl: WebGL2RenderingContext, program: WebGLProgram, [vertex, fragment]: Pair) {
  // All camera blocks use binding zero. Set samplers only after
  // every link has succeeded, so a failed batch never goes live.
  if (!vertex.textures.length && !fragment.textures.length) return
  gl.useProgram(program)
  for (const [name, unit] of [...vertex.textures, ...fragment.textures]) {
    gl.uniform1i(gl.getUniformLocation(program, name), unit)
  }
}

export async function programs(gl: WebGL2RenderingContext, ...pairs: Pair[]) {
  const ext = gl.getExtension('KHR_parallel_shader_compile')
  const batch: WebGLProgram[] = []
  const shaders = new Map<Shader, WebGLShader>()
  function compile(type: number, source: Shader) {
    const prior = shaders.get(source)
    if (prior) return prior
    const shader = gl.createShader(type)!
    shaders.set(source, shader)
    gl.shaderSource(shader, source.code)
    gl.compileShader(shader)
    return shader
  }
  try {
    for (const [vertex, fragment] of pairs) {
      const program = gl.createProgram()!
      batch.push(program)
      gl.attachShader(program, compile(gl.VERTEX_SHADER, vertex))
      gl.attachShader(program, compile(gl.FRAGMENT_SHADER, fragment))
      gl.linkProgram(program)
    }
    if (ext) await ready(gl, batch, ext)
    for (const program of batch) validate(gl, program)
    batch.forEach((program, i) => bind(gl, program, pairs[i]))
    return batch
  } catch (error) {
    for (const program of batch) gl.deleteProgram(program)
    throw error
  } finally {
    for (const shader of shaders.values()) gl.deleteShader(shader)
  }
}
