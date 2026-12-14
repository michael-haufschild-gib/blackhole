// The scene emits the surviving fraction of light from behind the disk.
// Keep alpha clear for the subsequent ship composite.
export const transmission: GPUBlendState = {
  color: { srcFactor: 'one', dstFactor: 'src-alpha' },
  alpha: { srcFactor: 'zero', dstFactor: 'zero' },
}

// The base path has already compiled. Keep a failure in the optional
// tracer local to this pipeline so Auto still gets hardware rendering.
export async function tracer(
  gpu: GPUDevice,
  quad: GPUShaderModule,
  layout: GPUBindGroupLayout,
  common: string,
  format: GPUTextureFormat,
) {
  gpu.pushErrorScope('validation')
  let pipeline: GPURenderPipeline | undefined
  try {
    const { default: solver } = await import('../shaders/kerr.wgsl?raw')
    const module = gpu.createShaderModule({ label: 'Kerr geodesics', code: common + '\n' + solver })
    pipeline = await gpu.createRenderPipelineAsync({
      label: 'Geodesics fs (Kerr)',
      layout: gpu.createPipelineLayout({ bindGroupLayouts: [layout] }),
      vertex: { module: quad, entryPoint: 'vs' },
      fragment: { module, entryPoint: 'spinning', targets: [{ format, blend: transmission }] },
    })
  } catch (error) {
    console.warn('Kerr tracing unavailable. Using the shadow contour.', error)
  }
  const error = await gpu.popErrorScope()
  if (error) console.warn('Kerr shader rejected. Using the shadow contour.', error.message)
  return error ? undefined : pipeline
}
