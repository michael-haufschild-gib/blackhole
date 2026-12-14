import { test } from 'node:test'
import assert from 'node:assert/strict'
import { AutoScale, dimensions } from '../src/render/resolution.ts'
import { FramePacer } from '../src/render/pacing.ts'
import { FluidClock, strandCount, strandStart, strandVertices, volumeSize } from '../src/render/flow.ts'

test('gas covers the full flight interval at high warp and on slow displays', () => {
  const clock = new FluidClock(256)
  const frame = new Float32Array(36)
  const stride = clock.stride / 4
  const count = clock.update(frame)
  assert.equal(count, 17, 'one seed plus sixteen warm-up steps')
  assert.equal(clock.data[1], 0)
  for (let i = 0; i < count; i++) assert.equal(clock.advancesColumn(i), i === count - 1)
  const initial = clock.data.slice(0, count * stride)
  for (const dt of [1 / 120, 1 / 60, 2 / 30, 0.13, 8 / 60, 0.25, 0.3]) {
    const start = frame[23]
    frame[23] += dt
    const steps = clock.update(frame)
    let time = start
    let column = start
    for (let i = 0; i < steps; i++) {
      const delta = clock.data[i * stride + 1]
      assert.ok(delta > 0 && delta < 0.0169, 'unstable or spurious reset step')
      time += delta
      if (clock.advancesColumn(i)) {
        const dt3d = clock.data[i * stride + 3]
        assert.ok(dt3d > 0 && dt3d <= 4 * 0.0169)
        column += dt3d
        assert.ok(Math.abs(time - column) < 1e-6)
      }
      assert.ok(Math.abs(clock.data[i * stride] - time) < 1e-6, 'disk skipped part of the frame')
    }
    assert.ok(Math.abs(time - frame[23]) < 1e-6)
    assert.ok(Math.abs(column - frame[23]) < 1e-6)
    assert.equal(clock.update(frame), 0)
  }
  frame[23] = 0
  assert.equal(clock.update(frame), count)
  assert.deepEqual(clock.data.slice(0, count * stride), initial)
})

test('local plasma detail follows both disk faces and skips distant or hidden draws', () => {
  const frame = new Float32Array([0, 0.236, 8.8])
  const desktop = strandCount(frame, false)
  const compact = strandCount(frame, true)
  assert.ok(compact > 0 && compact < desktop, 'compact mode retains fewer strands')
  frame[1] = -0.236
  assert.equal(strandCount(frame, false), desktop)
  for (const [height, radius] of [
    [0, 8.8],
    [1.7, 8.8],
    [0.5, 19.65],
  ]) {
    frame.set([0, height, radius])
    assert.equal(strandCount(frame, false), 0, `unexpected local draw at y=${height}, z=${radius}`)
  }
})

test('radial culling keeps complete groups of 18 sectors at either end of the disk', () => {
  assert.ok(strandVertices + 4 <= 128, 'vertex slots for consecutive band counts overlap')
  for (const [r, bands] of [[1.08, 0], [2, 7], [5, 16], [8.8, 10], [10.58, 8], [14.9, 4]]) {
    const frame = new Float32Array([0.6 * r, -0.021 * r, -0.8 * r])
    for (const compact of [false, true]) {
      const count = strandCount(frame, compact)
      assert.equal(count, 18 * bands * (compact ? 4 : 8))
      assert.equal(strandStart(count, compact), 128 * (16 - bands))
    }
  }
})

test('both jitter extremes survive around the radial visibility limits', () => {
  function visible(r: number, angle: number) {
    const frame = new Float32Array([r * Math.sin(angle), 0.021 * r, r * Math.cos(angle)])
    return strandCount(frame, false) / (18 * 8)
  }
  for (let i = 0; i < 16; i++) {
    const r = 3.4 * Math.exp(0.085 * i)
    const inside = (1 - 0.65) * r * (1 - 0.0215)
    const outside = (1 + 0.65) * r * (1 + 0.0215)
    for (const angle of [0, Math.PI / 4, -2.31]) {
      assert.ok(visible(inside, angle) >= i + 1)
      if (outside < 16) assert.ok(visible(outside, angle) >= 16 - i)
    }
  }
})

test('resolve disk thickness without enlarging the integral', () => {
  for (const [w, h] of [
    [1440, 900],
    [585, 1266],
    [3440, 1440],
    [8192, 4320],
  ]) {
    for (const compact of [false, true]) {
      for (const [quality, limit] of [
        ['Performance', 1e6],
        ['Auto', 1e6],
        ['High', 1.95e6],
        ['Ultra', 3.3e6],
      ] as const) {
        const [x, y] = volumeSize(w, h, quality, compact)
        assert.ok(x * y <= limit && x <= w && y <= h)
        assert.ok(y / h > x / w && y / h <= (1.6 * x) / w, 'Unexpected gas sampling ratio')
      }
    }
  }
})

test('phone rendering fits bounded pixel budgets independently of DPR or rotation', () => {
  for (const [w, h] of [
    [390, 844],
    [844, 390],
    [430, 932],
    [1024, 1366],
  ]) {
    const modes = ['Performance', 'Auto', 'High', 'Ultra'].map((quality) =>
      dimensions(w, h, 3, quality, true, 1),
    )
    const areas = modes.map(([x, y]) => x * y)
    assert.ok(areas[1] <= 810_000)
    assert.ok(areas[3] <= 2_100_000)
    assert.deepEqual(
      areas,
      areas.toSorted((a, b) => a - b),
    )
    for (const [x, y] of modes) assert.ok(Math.abs((x * h) / (y * w) - 1) < 0.005)
  }
})

test('Auto backs off under sustained pressure, avoids rapid oscillation and recovers', () => {
  const auto = new AutoScale(true)
  for (let i = 0; i < 50; i++) auto.observe(i % 2 ? 35 : 60)
  assert.equal(auto.level, 1)
  for (let i = 0; i < 25; i++) auto.observe(22)
  const [w, h] = dimensions(390, 844, 3, 'Auto', true, auto.level)
  assert.ok(w >= 280 && w <= 390 && h >= 600)
  const low = auto.level
  for (let i = 0; i < 25; i++) auto.observe(50)
  assert.equal(auto.level, low)
  for (let i = 0; i < 200; i++) auto.observe(60)
  assert.equal(auto.level, 1)
})

test('desktop native Auto retains 1440×900 and can shed excess retina work', () => {
  assert.deepEqual(dimensions(1440, 900, 1, 'Auto', false, 1), [1440, 900])
  const auto = new AutoScale(false)
  for (let i = 0; i < 50; i++) auto.observe(25)
  const [x, y] = dimensions(2560, 1600, 2, 'Auto', false, auto.level)
  assert.ok(x * y < 1.3e6)
  assert.deepEqual(dimensions(0, 0, 2, 'Auto', false, 1), [2, 2])
  assert.equal(dimensions(1e6, 1, 4, 'Ultra', false, 1)[0], 8192)
})

test('Retina Auto drops unsustainable 51 FPS and leaves slower quality modes alone', () => {
  const auto = new AutoScale(false)
  const size = (mode: string) => dimensions(1440, 900, 2, mode, false, auto.level)
  const high = size('High')
  const [w, h] = size('Auto')
  assert.ok(w * h <= 1_600_000, 'avoid queuing five frames at full Retina resolution')
  auto.observe(51)
  auto.observe(51)
  assert.ok(auto.level < 1, 'repeated 33ms frames count as load')
  assert.deepEqual(size('High'), high)
})

test('a display capped at 30 Hz holds full resolution while a GPU delivering half rate sheds load', () => {
  for (const compact of [true, false]) {
    const capped = new AutoScale(compact)
    const busy = new AutoScale(compact)
    for (let i = 0; i < 8; i++) {
      capped.observe(30, 30)
      busy.observe(30, 60)
    }
    assert.equal(capped.level, 1, '30 Hz power saving mistaken for GPU pressure')
    assert.ok(busy.level < 0.84)
    for (let i = 0; i < 200; i++) busy.observe(30, 30)
    assert.equal(busy.level, 1, 'failed to recover at a 30 Hz refresh lock')
  }
})

test('GL distinguishes an idle 30 Hz display from queued work at the same cadence', () => {
  function sample(hz: number, load: number) {
    const pace = new FramePacer()
    const scale = new AutoScale(false)
    let issued = 0, polled = 0
    const fence = () => {
      assert.equal(issued++, polled, 'must retire each fence before another is issued')
      return () => polled++ % 4 < load
    }
    for (let i = 0; i < 6; i++) {
      for (let frame = 0; frame < hz/2; frame++) {
        const t = i*500 + frame*1000/hz
        assert.ok(pace.admit(t))
        pace.track(undefined, fence)
      }
      scale.observe(hz, pace.target(500))
    }
    return { level: scale.level, issued, polled }
  }
  const pressure = sample(30, 4)
  assert.ok(pressure.level < 0.85, 'busy GL queue mistaken for a power-saving cap')
  assert.ok(pressure.issued <= 24, 'sampling GL too frequently')
  assert.ok(pressure.polled >= pressure.issued-1)
  assert.equal(sample(30, 0).level, 1)
  assert.equal(sample(30, 1).level, 1, 'one delayed fence should not lower resolution')
  for (const hz of [60, 90, 120]) assert.equal(sample(hz, 4).issued, 0, 'probed an unambiguous cadence')
})

test('busy GPU never has more than two outstanding submissions and a lost device releases the slot', async () => {
  const pace = new FramePacer()
  const first = Promise.withResolvers<void>()
  const second = Promise.withResolvers<void>()
  assert.ok(pace.admit(0))
  pace.track(first.promise)
  assert.ok(pace.admit(17))
  pace.track(second.promise)
  assert.equal(pace.admit(33), false)
  first.resolve()
  await first.promise
  assert.ok(pace.admit(50))
  pace.track(new Promise(() => {}))
  second.reject(Error('device lost'))
  await Promise.resolve()
  assert.equal(pace.admit(67), true)
})

async function display(pace: FramePacer, hz: number, workload: number, second: number, skip = 0) {
  const admissions: number[] = []
  const jobs = []
  for (let frame = 1; frame <= hz; frame++) {
    if (frame === skip) continue
    const now = (second + frame / hz) * 1000
    while (jobs[0]?.end <= now) jobs.shift()?.resolve()
    await Promise.resolve()
    if (!pace.admit(now)) continue
    admissions.push(frame)
    const { promise, resolve } = Promise.withResolvers<void>()
    jobs.push({ end: Math.max(now, jobs.at(-1)?.end ?? 0) + workload, resolve })
    pace.track(promise)
  }
  for (const job of jobs) job.resolve()
  const intervals = admissions.slice(1).map((frame, i) => frame - admissions[i])
  return { delivered: admissions.length, target: pace.target(1000), intervals }
}

test('a fast display stays native when possible and runs evenly when GPU-bound', async () => {
  for (const hz of [30, 60, 90, 120]) {
    const pace = new FramePacer()
    const fast = await display(pace, hz, 6, 0)
    assert.equal(fast.delivered, hz)
    assert.equal(fast.target, Math.min(60, hz))
    if (hz <= 60) continue
    const busy = await display(pace, hz, 14, 1)
    assert.ok(busy.delivered < hz)
    assert.equal(busy.target, hz / 2)
    const steady = await display(pace, hz, 14, 2)
    assert.equal(steady.delivered, hz / 2)
    for (let i = 0; i < 5; i++) await display(pace, hz, 6, i + 3)
    assert.equal((await display(pace, hz, 6, 8)).delivered, hz)
  }
})

test('fast panels use the shortest sustainable whole number of refreshes', async () => {
  for (const [hz, work, refreshes] of [
    [165, 4, 1], [165, 7, 2], [165, 12, 2], [180, 12, 3], [200, 9, 2],
    [240, 4, 1], [240, 7, 2], [240, 10, 3], [240, 15, 4],
  ]) {
    const pace = new FramePacer()
    await display(pace, hz, work, 0)
    await display(pace, hz, work, 1)
    const { delivered, intervals, target } = await display(pace, hz, work, 2)
    const label = hz + ' Hz at ' + work + ' ms'
    assert.equal(target, 60, label)
    assert.ok(Math.abs(delivered - hz / refreshes) <= 0.5, label)
    assert.ok(intervals.every(gap => gap === refreshes), label)
    assert.equal(pace.headroom, refreshes === 1, label)
  }
})

test('a missed callback does not cost a second refresh or cause a catch-up burst', async () => {
  const pace = new FramePacer()
  await display(pace, 165, 10, 0)
  for (let i = 1; i <= 6; i++) {
    const { delivered, intervals } = await display(pace, 165, 10, i, 23 + i)
    assert.ok(delivered >= 81)
    assert.ok(intervals.every(gap => gap === 2 || gap === 3))
    assert.ok(intervals.filter(gap => gap === 3).length <= 1)
  }
})

test('recovery can reach a faster divisor before native refresh is sustainable', async () => {
  const pace = new FramePacer()
  await display(pace, 240, 15, 0)
  assert.equal((await display(pace, 240, 15, 1)).delivered, 60)
  for (let i = 2; i < 7; i++) await display(pace, 240, 7, i)
  assert.equal((await display(pace, 240, 7, 7)).delivered, 120)
  for (let i = 8; i < 13; i++) await display(pace, 240, 4, i)
  assert.equal((await display(pace, 240, 4, 13)).delivered, 240)
})

test('pacing alone never cuts a capable 165 Hz panel to 55 FPS', async () => {
  const pace = new FramePacer()
  await display(pace, 165, 15, 0)
  const { delivered, target } = await display(pace, 165, 15, 1)
  assert.ok(delivered >= 60)
  assert.equal(target, 60)
  assert.equal(pace.headroom, false)
})

test('Auto retires Kerr tracing before cutting pixels, with a smooth, conservative recovery', () => {
  const desktop = new AutoScale(false, true)
  const lens = (quality = 'Auto') => desktop.lens(quality, 1 / 60)
  assert.equal(lens(), 1)
  desktop.observe(45)
  assert.equal(lens(), 1, 'one poor observation should not change the lens')
  desktop.observe(43)
  assert.equal(desktop.level, 1, 'deactivate tracing before reducing resolution')
  const fading = Array.from({ length: 30 }, () => lens())
  assert.ok(fading[0] > 0.7 && fading[0] < 1)
  assert.ok(fading.every((w, i) => i === 0 || (w <= fading[i - 1] && fading[i - 1] - w < 0.14)))
  assert.equal(fading.at(-1), 0)
  desktop.observe(42)
  desktop.observe(40)
  assert.ok(desktop.level < 1)
  for (let i = 0; i < 100; i++) desktop.observe(60, 60, false)
  assert.equal(desktop.level, 1)
  assert.equal(lens(), 0, 'barely hitting target must not keep restarting the tracer')
  for (let i = 0; i < 12; i++) desktop.observe(60, 60, true)
  assert.equal(lens(), 0, 'wait for spare capacity')
  for (let i = 0; i < 96; i++) {
    desktop.observe(60, 60, true)
    lens()
  }
  assert.equal(lens(), 1)
  assert.equal(lens('Performance'), 0)
  assert.equal(lens('High'), 1)
  assert.equal(lens('Ultra'), 1)
})

test('phones, fallback GPUs, and Performance never spend a frame on Kerr ray integration', () => {
  for (const [compact, available] of [
    [true, true],
    [false, false],
    [true, false],
  ]) {
    const scale = new AutoScale(compact, available)
    for (let step = 0; step < 150; step++) {
      scale.observe(60, 60, true)
      for (const mode of ['Auto', 'Performance', 'High', 'Ultra']) assert.equal(scale.lens(mode, 1 / 30), 0)
    }
    scale.observe(30)
    scale.observe(30)
    assert.ok(scale.level < 1, 'no unused trace tier in front of dynamic resolution')
  }
})

test('a round shadow skips the unused adaptive tier and does not re-enable tracing under load', () => {
  const auto = new AutoScale(false, true)
  assert.equal(auto.lens('Auto', 1 / 60, 0), 0)
  auto.observe(43)
  auto.observe(42)
  assert.ok(auto.level < 1, 'a disabled shader cannot free any more time')
  assert.equal(auto.lens('Auto', 1 / 60, 0.6), 0, 'keep the cheaper tier at reduced resolution')
  assert.equal(auto.lens('Ultra', 1 / 60, 0), 0)
})

test('tracing cannot churn on a GPU only fast enough for the fallback', () => {
  const auto = new AutoScale(false, true)
  let retries = 0
  let tracedWindows = 2
  for (let i = 0; i < 240; i++) {
    // During the first window the GPU only shades part of each frame with the expensive lens.
    auto.observe(tracedWindows >= 2 ? 44 : 60, 60, tracedWindows === 0)
    const active = Array.from({ length: 30 }, () => auto.lens('Auto', 1 / 60)).at(-1) === 1
    if (active && !tracedWindows) retries++
    tracedWindows = active ? tracedWindows + 1 : 0
  }
  assert.ok(retries > 0 && retries <= 3, 'space out repeated failed retries, got ' + retries)
  assert.equal(auto.level, 1)
})
