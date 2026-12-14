// node tests/audio/render.mjs orbit star entry arrival song --out=.test-results/listen
// npm run listen -- tour compact --out=.test-results/music
// Add --seconds=12 --start=18 --rate=44100 --webkit to change the fixture.
import { mkdir, open as openFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { chromium, firefox, webkit } from 'playwright-core'
import { entrance } from '../../src/music/voice.ts'
import { tours } from './fixtures.mjs'
import { createServer } from 'vite'

export async function withBrowser(run, options = process.argv.slice(2)) {
  const server = await createServer({
    server: { host: '127.0.0.1', port: 5375, hmr: false, watch: null },
    logLevel: 'error',
  })
  let browser
  try {
    await server.listen()
    browser = await open(options)
    const page = await browser.newPage()
    const errors = []
    page.on('console', m => { if (m.type() === 'error') errors.push(m.text()) })
    page.on('pageerror', error => errors.push(error.message))
    await page.route('**/mix', route => route.fulfill({
      contentType: 'text/html',
      body: '<!doctype html><link rel="icon" href="data:,"><button>Start</button>',
    }))
    await page.goto(server.resolvedUrls.local[0] + 'mix')
    const result = await run(page)
    if (errors.length) throw new Error(errors.join('\n'))
    return result
  } finally {
    await browser?.close()
    await server.close()
  }
}

function open(options) {
  if (options.includes('--webkit')) return webkit.launch()
  if (options.includes('--firefox')) return firefox.launch()
  return chromium.launch(process.env.CHROME_BIN ? { executablePath: process.env.CHROME_BIN } : { channel: 'chrome' })
}

async function prepare({ fixture, seconds, start, rate }) {
  const [{ Score }, { scene }, { measure }] = await Promise.all([
    import('/src/music/score.ts'), import('/tests/audio/fixtures.mjs'), import('/tests/audio/measure.mjs'),
  ])
  const ctx = new OfflineAudioContext(2, Math.ceil(seconds * rate), rate)
  const before = performance.now()
  const score = new Score(ctx)
  const graph = performance.now()
  const costs = []
  function schedule(at, to) {
    for (let i = at * 30; i < to * 30; i++) {
      const now = i / 30
      const frame = scene(fixture, start + now)
      const begin = performance.now()
      score.update(frame, now)
      costs.push(performance.now() - begin)
    }
  }
  // Render on the same continuous audio graph as playback. Keep only
  // a few seconds of pending automation. Stop just before each new
  // batch so rounding to a render quantum cannot delay its first note.
  const block = typeof ctx.suspend === 'function' ? 8 : seconds
  let flight, planning = 0
  for (let at = 0; at < seconds; at += block) {
    const plan = performance.now()
    const next = at + block
    schedule(at, Math.min(seconds, next))
    const pause = next < seconds ? ctx.suspend(next - 256 / rate) : null
    planning += performance.now() - plan
    if (at) await ctx.resume()
    else flight = ctx.startRendering()
    if (pause) await pause
  }
  const buffer = await flight
  const end = performance.now()
  window.recording = buffer
  costs.sort((a, b) => a - b)
  const ms = n => +n.toFixed(3)
  return {
    fixture, seconds, start, rate, graph: ms(graph-before), planning: ms(planning),
    p99: ms(costs[Math.floor(costs.length * 0.99)]), slowest: ms(costs.at(-1)),
    render: ms(end-graph-planning), signal: measure(buffer),
  }
}

async function pcm({ from, count }) {
  const buffer = window.recording
  const data = new Int16Array(2 * count)
  for (let i = 0; i < 2; i++) {
    const samples = buffer.getChannelData(i)
    for (let j = 0; j < count; j++) data[2*j+i] = Math.round(32767 * samples[from+j])
  }
  const file = new FileReader()
  const done = new Promise((resolve, reject) => {
    file.onload = () => resolve(file.result.split(',')[1])
    file.onerror = () => reject(file.error)
  })
  file.readAsDataURL(new Blob([data]))
  return done
}

function wav(bytes, rate) {
  const head = Buffer.alloc(44)
  head.write('RIFF')
  head.writeUInt32LE(36 + bytes, 4)
  head.write('WAVEfmt ', 8)
  head.writeUInt32LE(16, 16)
  head.writeUInt16LE(1, 20)
  head.writeUInt16LE(2, 22)
  head.writeUInt32LE(rate, 24)
  head.writeUInt32LE(rate * 4, 28)
  head.writeUInt16LE(4, 32)
  head.writeUInt16LE(16, 34)
  head.write('data', 36)
  head.writeUInt32LE(bytes, 40)
  return head
}

// Transfer the full arrangement in small pieces. A twelve-minute WAV
// would otherwise need a single protocol string of over 180 megabytes.
async function save(page, path, frames, rate) {
  const wave = await openFile(path, 'w')
  try {
    await wave.writeFile(wav(4 * frames, rate))
    for (let from = 0; from < frames; from += 12 * rate) {
      const count = Math.min(frames - from, 12 * rate)
      const bytes = await page.evaluate(pcm, { from, count })
      await wave.writeFile(Buffer.from(bytes, 'base64'))
    }
  } finally {
    await wave.close()
  }
}

const lengths = { arrangement: 720, orbit: 38, surf: 22, star: 84, entry: entrance + 15, arrival: 16, dive: entrance + 12, song: 34, stress: 24 }

export async function mix(page, fixture, options = {}) {
  const { seconds = tours[fixture]?.seconds ?? lengths[fixture] ?? 20, rate = 48000, start = 0, out } = options
  const result = await page.evaluate(prepare, { fixture, seconds, rate, start })
  if (out) {
    await mkdir(out, { recursive: true })
    await save(page, join(out, fixture + '.wav'), Math.ceil(seconds * rate), rate)
  }
  return result
}

if (import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const args = process.argv.slice(2)
  const option = key => args.find(s => s.startsWith('--' + key + '='))?.split('=')[1]
  const scenes = args.filter(s => !s.startsWith('--'))
  const options = { out: option('out'), rate: +option('rate') || 48000, start: +option('start') || 0 }
  if (option('seconds')) options.seconds = +option('seconds')
  await withBrowser(async page => {
    for (const name of scenes.length ? scenes : ['orbit', 'star', 'entry', 'song']) {
      console.log(JSON.stringify(await mix(page, name, options)))
    }
  })
}
