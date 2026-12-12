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
      fragment: { module, entryPoint: 'spinning', targets: [{ format }] },
    })
  } catch (error) {
    console.warn('Kerr tracing unavailable. Using the shadow contour.', error)
  }
  const error = await gpu.popErrorScope()
  if (error) console.warn('Kerr shader rejected. Using the shadow contour.', error.message)
  return error ? undefined : pipeline
}
