import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const lint = fileURLToPath(new URL('../tools/lint.mjs', import.meta.url))

function fixture(t) {
  const cwd = mkdtempSync(join(tmpdir(), 'periapsis-lint-'))
  t.after(() => rmSync(cwd, { recursive: true, force: true }))
  for (const dir of ['src/nested', 'dist', 'node_modules']) mkdirSync(join(cwd, dir), { recursive: true })
  return {
    write: (name, text) => writeFileSync(join(cwd, name), text),
    check: () => spawnSync(process.execPath, [lint], { cwd, encoding: 'utf8' }),
  }
}

function branches(n) {
  return `function flight(x) {\n${'  if (x) x--\n'.repeat(n)}}\n`
}

test('accepts 500 lines, 20 direct files and cognitive complexity 10', (t) => {
  const { write, check } = fixture(t)
  for (let i = 0; i < 20; i++) write(`src/view-${i}.wgsl`, '// shader\r\n'.repeat(500))
  write('src/.DS_Store', '\n'.repeat(501))
  write('unknown.dat', Buffer.from('\0' + '\n'.repeat(501)))
  write('src/nested/flight.ts', branches(10))
  write('src/nested/long.mjs', '// comment\n'.repeat(499) + '// last line')
  for (const file of ['dist/output.js', 'node_modules/generated.js', 'package-lock.json', 'preview.mp4']) {
    write(file, '\n'.repeat(501))
  }
  const { status, stderr } = check()
  assert.equal(status, 0, stderr)
})

test('counts binary assets and lockfiles when enforcing the folder limit', (t) => {
  const { write, check } = fixture(t)
  for (let i = 0; i < 20; i++) {
    write(`src/file-${i}.css`, '')
    write(`src/nested/file-${i}.md`, '')
  }
  write('src/nested/package-lock.json', '\n'.repeat(501))
  write('src/vapor.bin', Buffer.alloc(2048, 10))
  const { status, stderr } = check()
  assert.equal(status, 1)
  assert.match(stderr, /src .*21 files.*20.*max-files-per-folder/)
  assert.match(stderr, /src[/\\]nested .*21 files.*20.*max-files-per-folder/)
  assert.doesNotMatch(stderr, /max-lines/)
})

test('reports all three limits together with paths, actual values and limits', (t) => {
  const { write, check } = fixture(t)
  for (let i = 0; i < 21; i++) write(`src/nested/file-${i}.css`, '')
  write('src/disk.wgsl', '\n'.repeat(500) + '// last line')
  write('src/long.mjs', '// comment\r\n'.repeat(501))
  write('src/flight.ts', branches(11).replace('x)', 'x: number)'))
  write('tests.mjs', branches(11))
  const { status, stderr } = check()
  assert.equal(status, 1)
  assert.match(stderr, /src[/\\]nested .*21 files.*20.*max-files-per-folder/)
  assert.match(stderr, /disk\.wgsl.*501 lines.*500.*max-lines/)
  assert.match(stderr, /long\.mjs\s+501:1.*501.*500.*max-lines/)
  for (const file of ['flight.ts', 'tests.mjs']) {
    assert.match(stderr, new RegExp(`${file}\\s+1:\\d+.*11.*10.*sonarjs/cognitive-complexity`))
  }
})
