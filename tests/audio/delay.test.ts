import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Stage } from '../../src/music/acoustics.ts'
import { Ensemble } from '../../src/music/ensemble.ts'
import { instruments } from '../../src/music/instruments.ts'
import { journey } from '../../src/music/journey.ts'
import { hz, type Note } from '../../src/music/notation.ts'
import { orbit } from '../../src/music/orbit.ts'
import { passage, performanceFor } from '../../src/music/passage.ts'

const { beat, horizon, contact, front } = journey
const free = orbit.movement.notes.filter(n => n.part === 'motion')
const offset = journey.extension * beat
const compact = performanceFor({ cue: offset, elapsed: 0 }).notes.filter(n => n.part === 'motion')
const tour = passage.notes.filter(n => n.part === 'motion')

test('the four gestures have distinct durations and send quieter copies across the field', () => {
  for (const line of [tour, compact, free]) {
    assert.ok(line.length > 200, 'no short voice')
    assert.ok(line.every(n => n.length < 3.4 && n.length > 0.35))
    for (const [tone, low, high] of [['tread', 0.7, 1.3], ['spark', 0.35, 0.65], ['lift', 1.8, 3.4], ['drop', 1.1, 2.1]] as const) {
      const pitches = line.filter(n => n.tone === tone)
      assert.ok(pitches.length && pitches.every(n => n.length >= low && n.length <= high))
    }
    const delays = line.filter(n => n.delay)
    assert.ok(delays.length > line.length / 3, 'no echo rhythm')
    const origins = new Map(line.filter(n => !n.delay).map(n => [address(n, n.at), n]))
    for (const copy of delays) {
      const original = origins.get(address(copy, copy.at - copy.delay!))
      assert.ok(original, 'orphaned echo at ' + copy.at)
      assert.ok(copy.level < original.level * 0.7, 'the tap overtook the note')
      assert.ok(copy.pan * original.pan < 0 || Math.abs(copy.pan) > Math.abs(original.pan))
    }
  }
})

function address(n: Note, at: number) {
  return [n.tone, n.key, at.toFixed(5)].join(':')
}

test('each delayed copy falls silent before its pitch leaves the chord', () => {
  checkPitches(free, orbit.changes)
  const inside = journey.interior.map(c => ({ ...c, time: (c.beat + horizon.exterior) * beat }))
  checkPitches(tour, [...journey.exterior.map(c => ({ ...c, time: c.beat * beat })), ...inside])
  checkPitches(compact, [...journey.compact.map(c => ({ ...c, time: offset + c.beat * beat })), ...inside])
})

function checkPitches(line: Note[], changes: readonly { time: number, chord: readonly number[] }[]) {
  for (const n of line) {
    const first = changes.findLastIndex(c => c.time <= n.at + 1e-7)
    for (let i = first; i < changes.length && changes[i].time < n.at + n.length; i++) {
      assert.ok(changes[i].chord.some(k => (k - n.key) % 12 === 0), 'stale echo at ' + n.at)
    }
  }
}

test('a repeated pitch gives way to different short sounds and finally to silence', () => {
  const count = (start: number, end: number) => tour.filter(n => n.at >= start * beat && n.at < end * beat)
  const first = count(0, 16)
  assert.deepEqual(first.map(n => n.key), [58, 58, 58, 63, 63, 63])
  assert.deepEqual(first.map(n => n.delay), [0, 2.5, 5, 0, 2.5, 5])
  for (const [i, n] of first.entries()) {
    const { at, ...rest } = compact[i]
    assert.ok(Math.abs(at - offset - n.at) < 1e-6)
    assert.deepEqual({ ...rest, at: n.at }, n)
  }
  assert.equal(count(239, 246).length, 0)
  assert.ok(count(496, 528).length > count(0, 32).length)
  assert.ok(new Set(tour.map(n => n.tone)).size >= 3)
  for (const at of [contact, front]) {
    const t = (at + horizon.exterior) * beat
    assert.ok(tour.some(n => !n.delay && Math.abs(n.at - t) < 1e-6), 'no contact at ' + t)
  }
  assert.ok(tour.at(-1)!.at + tour.at(-1)!.length < 477, 'crowding the singer')
})

test('each star has half of a three-beat bar and the echoes tighten before impact', () => {
  for (const score of [tour, compact]) {
    for (let bar = 508; bar < 538; bar += 3) {
      const notes = score.filter(n => n.at >= bar * beat && n.at < (bar + 3) * beat)
      const line = notes.filter(n => !n.delay)
      assert.equal(line.length, 2)
      assert.ok(line[0].pan < 0 && line[1].pan > 0)
      assert.equal(line[0].at, bar * beat)
      assert.equal(line[1].at, (bar + 1.5) * beat)
      const taps = notes.filter(n => n.delay)
      const first = (bar < 526 ? 0.75 : 0.5) * beat
      assert.ok(taps.some(n => n.delay === first))
      if (bar >= 526) assert.ok(taps.some(n => n.delay === beat))
    }
    const last = score.filter(n => n.at >= 538 * beat && n.at < (contact + horizon.exterior) * beat)
    assert.deepEqual(last.map(n => n.tone), ['lift'])
    assert.ok(last[0].at + last[0].length < (contact + horizon.exterior) * beat)
  }
})

// Observe the buffer, pitch and scheduled edge of the real Web Audio
// calls. A slow camera stretches the space between notes, while
// the small sounds themselves still die away at the natural rate.
function studio() {
  const connect = (target: AudioNode) => target
  const level = { value: 0, setValueAtTime() {}, linearRampToValueAtTime() {}, setTargetAtTime() {} }
  const source = () => ({
    connect, buffer: null as AudioBuffer | null, playbackRate: { value: 1 }, starts: [] as number[], end: Infinity,
    start(at: number, offset: number) { this.starts.push(at, offset) },
    stop(at: number) { this.end = at },
  })
  const recorded: ReturnType<typeof source>[] = []
  const ctx = {
    sampleRate: 44100,
    createPeriodicWave() {},
    createOscillator: () => ({ connect, start() {}, stop() {}, setPeriodicWave() {}, frequency: { value: 0 } }),
    createGain: () => ({ context: ctx, gain: level, connect }),
    createBiquadFilter: () => ({ frequency: { value: 0 }, Q: { value: 0 }, connect }),
    createBuffer: (numberOfChannels: number, size: number, sampleRate: number) => {
      const channels = Array.from({ length: numberOfChannels }, () => new Float32Array(size))
      return { numberOfChannels, length: size, sampleRate, getChannelData: (i: number) => channels[i] }
    },
    createBufferSource() {
      const note = source()
      recorded.push(note)
      return note
    },
  } as unknown as BaseAudioContext
  const stage = { ctx, dry: {}, hall: {} } as Stage
  return { recorded, players: new Ensemble(stage, instruments(ctx), 0) }
}

test('the same waveform comes back at the same pitch, including a tap entered mid-decay', () => {
  const { players, recorded } = studio()
  const [dry, tap] = tour
  players.play(dry, 0, 0)
  players.play(tap, 0, tap.at - dry.at)
  players.play(tap, 2, -0.05, 2)
  const [first, second, late] = recorded
  assert.ok(first.buffer)
  assert.equal(first.buffer, second.buffer)
  assert.equal(first.buffer, late.buffer)
  assert.equal(first.playbackRate.value, late.playbackRate.value)
  assert.equal(first.playbackRate.value, second.playbackRate.value)
  assert.equal(second.starts[0], tap.delay)
  assert.equal(late.starts[1], late.playbackRate.value * 0.05)
  assert.equal(late.end, 2 + (tap.length / 2 - 0.05))
})

test('slow motion never extends a tap or reopens it when the score is interrupted', () => {
  const { players, recorded } = studio()
  const tap = tour[1]
  players.play(tap, 0, 0, 0.1)
  assert.equal(recorded[0].end, tap.length)
  players.release(tap.length - 0.02, 0.18)
  assert.equal(recorded[0].end, tap.length, 'the fade tried to extend a finished sound')
})

test('Free Flight lets the pulse recede without leaving a long stretch of unbroken bass', () => {
  const direct = free.filter(n => !n.delay)
  const spaces = direct.slice(1).map((n, i) => n.at - direct[i].at)
  assert.ok(Math.max(...spaces) > 7, 'no space between gestures')
  assert.ok(Math.max(...spaces) < 16 * beat, 'the small sounds disappear for more than four bars')
})

// The second harmonic identifies the signal inside the chord.
function octave(key: number) {
  const { players, recorded } = studio()
  const note = tour.find(n => n.tone === 'drop' && n.key === key && !n.delay)!
  players.play(note, 0, 0)
  const { buffer, playbackRate } = recorded[0]
  assert.ok(buffer)
  const data = buffer.getChannelData(0)
  const step = 2 * Math.PI * hz(key) / (buffer.sampleRate * playbackRate.value)
  function amplitude(partial: number) {
    let x = 0, y = 0
    for (const [i, sample] of data.entries()) {
      x += sample * Math.cos(i * step * partial)
      y += sample * Math.sin(i * step * partial)
    }
    return Math.hypot(x, y)
  }
  return amplitude(2) / amplitude(1)
}

test('the colour of the signal follows the chord without exposing a loud high octave', () => {
  for (const key of [57, 58, 63]) {
    const ratio = octave(key)
    assert.ok(ratio > 0.055 && ratio < 0.145, 'lost the body of the signal or exposed its octave')
  }
})

// Test the actual source samples at every written transposition.
// A sharp pitch sweep or burst of overtones can still sound like
// a picked string even under a relatively slow gain envelope.
function touch(buffer: AudioBuffer, ear: number, ratio: number, key: number) {
  const data = buffer.getChannelData(ear)
  const step = 2 * Math.PI * hz(key) / (buffer.sampleRate * ratio)
  const first = Math.ceil(0.04 * buffer.sampleRate * ratio)
  let power = 0, start = 0, edge = 0, peak = 0
  for (let i = 1; i < data.length - 1; i++) {
    power += data[i] ** 2
    if (i < first) start += data[i] ** 2
    // RMS frequency divided by the written frequency. A sine
    // scores 1, a pure octave scores 2. Allow a diffuse breath.
    edge += (data[i] - data[i-1]) ** 2
    if (Math.abs(data[i]) > Math.abs(data[peak])) peak = i
  }
  return { early: start * data.length / (power * first), brightness: Math.sqrt(edge / power) / step, crest: peak / (buffer.sampleRate * ratio) }
}

test('all four electronic gestures swell in gently without a bright picked onset', () => {
  const { players, recorded } = studio()
  const memory = new Set<AudioBuffer>()
  const voices = new Map([...tour, ...compact, ...free].map(n => [n.tone + n.key, n]))
  for (const [name, note] of voices) {
    players.play(note, 0, 0)
    const { buffer, playbackRate } = recorded.at(-1)!
    assert.ok(buffer)
    memory.add(buffer)
    for (let ear = 0; ear < buffer.numberOfChannels; ear++) {
      const { early, brightness, crest } = touch(buffer, ear, playbackRate.value, note.key)
      assert.ok(early < 0.02, name + ' too abrupt in the first 40 ms (' + early + ')')
      assert.ok(crest > 0.17, name + ' peaked too early')
      assert.ok(brightness < 2.5, name + ' overtone burst (' + brightness + ')')
      if (note.tone === 'lift') assert.ok(crest > note.length * 0.6, 'lost the reversed envelope')
    }
  }
  assert.equal(memory.size, 4)
  const samples = [...memory].reduce((n, b) => n + b.length * b.numberOfChannels, 0)
  assert.ok(samples * 4 < 640 * 1024)
})
