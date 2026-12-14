import assert from 'node:assert/strict'
import { test } from 'node:test'
import { dance } from '../../src/music/dance.ts'
import { hz } from '../../src/music/notation.ts'
import { singer } from '../../src/music/singer.ts'

// Record the same mono PCM as the browser, including the moving vocal tract.
const memory = {
  createBuffer(channels: number, length: number, sampleRate: number) {
    assert.equal(channels, 1)
    const samples = new Float32Array(length)
    return { sampleRate, length, getChannelData: (_channel: number) => samples }
  },
} as BaseAudioContext

// Compare two copies of the vowel separated by a candidate period. Center
// the comparison on the voiced middle, leaving the consonant and tail free.
function similarity(samples: Float32Array, lag: number) {
  const from = Math.round(samples.length * 0.35 - lag / 2)
  const to = Math.round(samples.length * 0.7 - lag / 2)
  let matched = 0, total = 0
  for (let i = from; i < to; i++) {
    const a = samples[i], b = samples[i + lag]
    matched += 2 * a * b
    total += a * a + b * b
  }
  return matched / total
}

function fundamental(voice: AudioBuffer) {
  const samples = voice.getChannelData(0)
  // Search without a target pitch. Take the first strong peak to avoid
  // counting two or three full cycles as a single period.
  const lo = Math.floor(voice.sampleRate / 650)
  const hi = Math.ceil(voice.sampleRate / 100)
  const scores = Array.from({ length: hi - lo + 1 }, (_, i) => similarity(samples, lo + i))
  const threshold = Math.max(0.7, 0.93 * Math.max(...scores))
  const peak = scores.findIndex((b, i) => b >= threshold && b > scores[i - 1] && b >= scores[i + 1])
  assert.ok(peak > 0, 'no clear vocal fundamental')
  // Sub-sample interpolation matters at the top of the singer's range.
  const a = scores[peak - 1], b = scores[peak], c = scores[peak + 1]
  return voice.sampleRate / (lo + peak + 0.5 * (a - c) / (a - 2 * b + c))
}

const line = dance.notes.filter(note => note.part === 'solo')

test('every sung vowel settles on the written pitch, including the quick syllables', () => {
  const sing = singer(memory)
  const misses = []
  assert.ok(line.length)
  for (const { at, key, word, length } of line) {
    const actual = fundamental(sing(key, word, length))
    const cents = 1200 * Math.log2(actual / hz(key - 12))
    // A quarter semitone leaves room for vibrato and moving resonances.
    if (!Number.isFinite(cents) || Math.abs(cents) > 25) misses.push(`${word} at ${at}s (${Math.round(cents)} cents)`)
  }
  assert.equal(misses.length, 0, `${misses.length}/${line.length} out of tune including ${misses.slice(0, 4).join(', ')}`)
})

test('the soft backing leaves space around held vowels', () => {
  const band = dance.notes.filter(note => note.part === 'band')
  for (const note of line.filter(n => n.length >= 0.3)) {
    const middle = note.at + note.length / 2
    // Ignore passing tones and the soft edges of the chord crossfade.
    const exposed = band.filter(n => middle > n.at + 0.5 && middle < n.at + n.length - 0.5)
    const close = exposed.find(n => Math.abs(n.key - (note.key - 12)) === 1)
    assert.ok(!close, `semitone against sustained ${note.word} at ${note.at}s`)
  }
})
