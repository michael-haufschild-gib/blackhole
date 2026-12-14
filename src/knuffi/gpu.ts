import { buildSinger } from './actor.ts'
import { bristleOffset, stride } from './geometry.ts'
import { Palette } from './joints.ts'
import { animate, inView } from './pose.ts'
import code from './singer.wgsl?raw'

const depthFormat = 'depth24plus'

function material(gpu: GPUDevice) {
  const module = gpu.createShaderModule({ code, label: 'Mr Knuffi' })
  const over: GPUBlendComponent = { operation: 'add', srcFactor: 'one', dstFactor: 'one-minus-src-alpha' }
  const visibility = GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT
  const palette = gpu.createBindGroupLayout({ entries: [{ binding: 0, visibility, buffer: {} }] })
  const layout = gpu.createPipelineLayout({ bindGroupLayouts: [palette] })
  const compile = (hair: boolean) => gpu.createRenderPipelineAsync({
    layout,
    label: hair ? 'Fur and whiskers' : 'Mr Knuffi',
    vertex: {
      module,
      entryPoint: 'vs',
      buffers: [{
        arrayStride: 4 * stride,
        attributes: [
          { shaderLocation: 0, format: 'float32x4', offset: 0 },
          { shaderLocation: 1, format: 'float32x4', offset: 16 },
          { shaderLocation: 2, format: 'float32x3', offset: 32 },
          { shaderLocation: 3, format: 'snorm8x4', offset: bristleOffset },
        ],
      }],
    },
    fragment: {
      module, entryPoint: 'fs',
      targets: [{ format: 'rgba16float', blend: { color: over, alpha: over } }],
    },
    depthStencil: { format: depthFormat, depthWriteEnabled: !hair, depthCompare: 'less' },
  })
  return Promise.all([compile(false), compile(true)])
}

export async function createSinger(gpu: GPUDevice, compact: boolean) {
  const [[pipeline, hair], mesh] = await Promise.all([material(gpu), buildSinger(compact)])
  const count = mesh.indices.length
  const first = mesh.solidIndices
  const pose = new Palette()
  const palette = gpu.createBuffer({
    size: pose.data.byteLength, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  })
  const group = gpu.createBindGroup({
    layout: pipeline.getBindGroupLayout(0), entries: [{ binding: 0, resource: { buffer: palette } }],
  })
  const vertices = gpu.createBuffer({
    size: mesh.vertices.byteLength, usage: GPUBufferUsage.VERTEX, mappedAtCreation: true,
  })
  new Uint8Array(vertices.getMappedRange()).set(new Uint8Array(mesh.vertices.buffer))
  vertices.unmap()
  const indices = gpu.createBuffer({
    size: mesh.indices.byteLength, usage: GPUBufferUsage.INDEX, mappedAtCreation: true,
  })
  new Uint32Array(indices.getMappedRange()).set(mesh.indices)
  indices.unmap()

  let depth: GPUTexture | undefined
  let view: GPUTextureView
  return {
    draw(encoder: GPUCommandEncoder, scene: GPUTextureView, data: Float32Array<ArrayBuffer>, w: number, h: number) {
      if (!inView(data)) return
      if (!depth || depth.width !== w || depth.height !== h) {
        depth?.destroy()
        depth = gpu.createTexture({
          size: [w, h], format: depthFormat, usage: GPUTextureUsage.RENDER_ATTACHMENT,
        })
        view = depth.createView()
      }
      gpu.queue.writeBuffer(palette, 0, animate(pose, data))
      const pass = encoder.beginRenderPass({
        colorAttachments: [{ view: scene, loadOp: 'load', storeOp: 'store' }],
        depthStencilAttachment: {
          view, depthLoadOp: 'clear', depthClearValue: 1, depthStoreOp: 'discard',
        },
      })
      pass.setPipeline(pipeline)
      pass.setBindGroup(0, group)
      pass.setVertexBuffer(0, vertices)
      pass.setIndexBuffer(indices, 'uint32')
      pass.drawIndexed(first)
      pass.setPipeline(hair)
      pass.drawIndexed(count - first, 1, first)
      pass.end()
    },
  }
}
