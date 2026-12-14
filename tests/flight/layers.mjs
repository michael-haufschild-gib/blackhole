import interior from '../../src/shaders/descent.wgsl?raw'

// Replace the turbulent gas with two known filters. The nearer one
// passes a quarter of the light. Look off-center to isolate the walls,
// then measure how much of the central star arrives through the front.
const probe = `
fn filters(n:vec3f,age:f32,seed:f32,tint:vec3f,px:f32,texels:f32) -> vec4f {
  return select(vec4f(0.5,0.0,0.0,0.75),vec4f(0.0,0.0,0.4,0.25),n.z>0.0);
}
fn sampleRay(x:f32, z:f32) -> vec4f {
  return nursery(vec3f(x,0.0,z),vec3f(0.0,0.0,1.0),vec3f(1.0),vec3f(0.0),0.17,0.0,0.0,128.0);
}
@group(0) @binding(10) var<storage,read_write> result:vec4f;
@compute @workgroup_size(1) fn depth() {
  let walls = sampleRay(0.5,-3.0);
  let before = sampleRay(0.0,-3.0);
  let after = sampleRay(0.0,-0.9);
  result = vec4f(walls.r,before.g/after.g,walls.ba);
}`

export async function checkLayers(device) {
  const code = interior.replace('= ionFront(', '= filters(') + probe
  const pipeline = await device.createComputePipelineAsync({
    layout: 'auto',
    compute: { module: device.createShaderModule({ code }), entryPoint: 'depth' },
  })
  const size = 16
  const buffer = device.createBuffer({ size, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC })
  const read = device.createBuffer({ size, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST })
  try {
    const group = device.createBindGroup({
      layout: pipeline.getBindGroupLayout(0),
      entries: [{ binding: 10, resource: { buffer } }],
    })
    const encoder = device.createCommandEncoder()
    const pass = encoder.beginComputePass()
    pass.setPipeline(pipeline)
    pass.setBindGroup(0, group)
    pass.dispatchWorkgroups(1)
    pass.end()
    encoder.copyBufferToBuffer(buffer, 0, read, 0, size)
    device.queue.submit([encoder.finish()])
    await read.mapAsync(GPUMapMode.READ)
    const values = new Float32Array(read.getMappedRange())
    const expected = [0.5, 0.25, 0.1, 0.8125]
    if (!expected.every((value, i) => Math.abs(value - values[i]) < 1e-5)) {
      throw Error('Cavity light out of depth order ' + values)
    }
  } finally {
    buffer.destroy()
    read.destroy()
  }
}
