import { isUtf8 } from 'node:buffer'
import { readdirSync, readFileSync } from 'node:fs'
import { basename, extname, join } from 'node:path'
import { ESLint } from 'eslint'
import config, { ignoredFolders, maxLines, scripts } from '../eslint.config.mjs'

const maxFiles = 20
const binary = /\.(bin|webp|png|jpe?g|mp4|woff2?)$/i
const issues = []

function checkLength(file) {
  // ESLint checks scripts. Apply the same physical-line rule to all other
  // authored text, including shaders, C++, styles, markup and documentation.
  if (basename(file) === 'package-lock.json' || binary.test(file) || scripts.includes(extname(file).slice(1))) return
  const source = readFileSync(file)
  if (!isUtf8(source) || source.includes(0)) return
  const lines = source.toString().split(/\r\n|[\r\n\u2028\u2029]/)
  if (lines.at(-1) === '') lines.pop()
  if (lines.length > maxLines) {
    issues.push(
      `${file}:${maxLines + 1}:1  error  File has ${lines.length} lines (maximum ${maxLines}). Split it by responsibility.  max-lines`,
    )
  }
}

function checkFolder(folder) {
  const entries = readdirSync(folder, { withFileTypes: true })
  const files = entries.filter((entry) => entry.isFile() && entry.name !== '.DS_Store')
  if (files.length > maxFiles) {
    issues.push(
      `${folder}  error  Folder has ${files.length} files (maximum ${maxFiles}). Move related files into subfolders.  max-files-per-folder`,
    )
  }
  for (const file of files) checkLength(join(folder, file.name))
  for (const child of entries) {
    if (child.isDirectory() && !ignoredFolders.includes(child.name)) checkFolder(join(folder, child.name))
  }
}

checkFolder('.')
const eslint = new ESLint({
  overrideConfigFile: true,
  overrideConfig: config,
  errorOnUnmatchedPattern: false,
})
const results = await eslint.lintFiles(['.'])
const report = (await eslint.loadFormatter('stylish')).format(results)
if (report) console.error('JavaScript and TypeScript', report)
if (issues.length) console.error(`File and folder limits (${issues.length})\n${issues.join('\n')}`)
if (issues.length || results.some((r) => r.errorCount > 0)) process.exitCode = 1
