declare module '*.wgsl?glsl' {
  export type Shader = { code: string; textures: [string, number][] }
  export const vs: Shader, fs: Shader, present: Shader
  export const interior: Shader, footprint: Shader, deposit: Shader
  export const volumePass: Shader, evolve: Shader, copyMip: Shader
  export const down: Shader, down8: Shader, up: Shader, finish: Shader
}
