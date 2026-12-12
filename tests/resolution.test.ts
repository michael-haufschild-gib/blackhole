import { test } from 'node:test'
import assert from 'node:assert/strict'
import { AutoScale, dimensions } from '../src/render/resolution.ts'
import { strandCount, volumeSize } from '../src/render/flow.ts'

test('local plasma detail follows both disk faces and skips distant or hidden draws', () => {
  const frame = new Float32Array([0, 0.236, 8.8])
  const desktop = strandCount(frame, false)
  const compact = strandCount(frame, true)
  assert.ok(compact > 0 && compact < desktop, 'compact mode retains fewer strands')
  frame[1] = -0.236
  assert.equal(strandCount(frame, false), desktop)
  for (const [height, radius] of [[0, 8.8], [1.7, 8.8], [0.5, 19.65]]) {
    frame.set([0, height, radius])
    assert.equal(strandCount(frame, false), 0, `unexpected local draw at y=${height}, z=${radius}`)
  }
})

test('resolve disk thickness without enlarging the integral', () => {
  for (const [w, h] of [[1440, 900], [585, 1266], [3440, 1440], [8192, 4320]]) {
    for (const compact of [false, true]) {
      for (const [quality, limit] of [['Performance', 1e6], ['Auto', 1e6], ['High', 1.95e6], ['Ultra', 3.3e6]] as const) {
        const [x, y] = volumeSize(w, h, quality, compact)
        assert.ok(x * y <= limit && x <= w && y <= h)
        assert.ok(y / h > x / w && y / h <= 1.6 * x / w, 'Unexpected gas sampling ratio')
      }
    }
  }
})

test('phone rendering fits bounded pixel budgets independently of DPR or rotation', () => {
  for (const [w, h] of [[390, 844], [844, 390], [430, 932], [1024, 1366]]) {
    const modes = ['Performance','Auto','High','Ultra'].map(quality =>
      dimensions(w, h, 3, quality, true, 1))
    const areas = modes.map(([x, y]) => x * y)
    assert.ok(areas[1] <= 810_000)
    assert.ok(areas[3] <= 2_100_000)
    assert.deepEqual(areas, areas.toSorted((a, b) => a-b))
    for (const [x, y] of modes) assert.ok(Math.abs((x*h)/(y*w)-1) < 0.005)
  }
})

test('Auto backs off under sustained pressure, avoids rapid oscillation and recovers', () => {
  const auto = new AutoScale(true)
  for (let i = 0; i < 50; i++) auto.observe(i % 2 ? 35 : 60)
  assert.equal(auto.level, 1)
  for (let i = 0; i < 25; i++) auto.observe(22)
  const [w,h] = dimensions(390, 844, 3, 'Auto', true, auto.level)
  assert.ok(w >= 280 && w <= 390 && h >= 600)
  const low = auto.level
  for (let i = 0; i < 25; i++) auto.observe(50)
  assert.equal(auto.level, low)
  for (let i = 0; i < 200; i++) auto.observe(60)
  assert.equal(auto.level, 1)
})

test('desktop native Auto retains 1440×900 and can shed excess retina work', () => {
  assert.deepEqual(dimensions(1440, 900, 1, 'Auto', false, 1), [1440,900])
  const auto = new AutoScale(false)
  for (let i = 0; i < 50; i++) auto.observe(25)
  const [x,y] = dimensions(2560, 1600, 2, 'Auto', false, auto.level)
  assert.ok(x*y < 1.3e6)
  assert.deepEqual(dimensions(0, 0, 2, 'Auto', false, 1), [2,2])
  assert.equal(dimensions(1e6, 1, 4, 'Ultra', false, 1)[0],8192)
})

test('Retina Auto drops unsustainable 51 FPS and leaves slower quality modes alone', () => {
  const auto = new AutoScale(false)
  const size = (mode: string) => dimensions(1440, 900, 2, mode, false, auto.level)
  const high = size('High')
  const [w,h] = size('Auto')
  assert.ok(w*h <= 1_600_000, 'avoid queuing five frames at full Retina resolution')
  auto.observe(51)
  auto.observe(51)
  assert.ok(auto.level < 1, 'repeated 33ms frames count as load')
  assert.deepEqual(size('High'),high)
})
