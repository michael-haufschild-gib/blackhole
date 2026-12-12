import { readFile } from 'node:fs/promises'
import { resolve, dirname } from 'node:path'
import { translate } from 'naga-wasm'

// Translate only at build time. Both renderers share WGSL, and browsers
// without WebGPU fetch GLSL without downloading the compiler.
export default {
  base: './',
  plugins: [
    {
      name: 'wgsl-to-glsl',
      enforce: 'pre',
      async load(id) {
        if (!/\.wgsl\?(glsl|raw)$/.test(id)) return
        const file = id.split('?')[0]
        const text = await readFile(file, 'utf8')
        const source = await assemble(text, file, this)
        if (id.endsWith('?raw')) return 'export default ' + JSON.stringify(source)
        const compile = (stage, entryPoint, adjustCoordinateSpace = true) => {
          const { code, reflection } = translate({
            from: 'wgsl',
            to: 'glsl',
            source,
            writeOptions: { version: '300 es', stage, entryPoint, flags: { adjustCoordinateSpace } },
          })
          const textures = Object.entries(reflection.textures).map(([name, value]) => [
            name,
            value.texture.binding,
          ])
          return JSON.stringify({ code, textures })
        }
        const exports = []
        for (const [, stage, entry] of source.matchAll(/@(vertex|fragment)\s+fn\s+(\w+)/g)) {
          exports.push(`export const ${entry} = ${compile(stage, entry)}`)
        }
        // Keep row zero at the top of intermediate textures. Present with +Y up.
        if (file.endsWith('/quad.wgsl'))
          exports.push(`export const present = ${compile('vertex', 'vs', false)}`)
        return exports.join('\n')
      },
    },
  ],
}

// Expand local fragments before either backend sees them. Watch each
// fragment so a shader edit invalidates both modules in development.
async function assemble(text, file, plugin) {
  const lines = text.split('\n')
  for (const [index, line] of lines.entries()) {
    const include = line.match(/^\s*\/\/ #include "([^"]+)"/)
    if (!include) continue
    const fragment = resolve(dirname(file), include[1])
    plugin.addWatchFile(fragment)
    lines[index] = await readFile(fragment, 'utf8')
  }
  return lines.join('\n')
}
