import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ARRIVAL, CROSSING, Descent, FIRST_LIGHT, FLIGHT_STEP, REFOCUS } from '../../src/flight/descent.ts'
import { entrance, expression, refrain } from '../../src/music/voice.ts'

const look = [0.35, 1.7]
const still = { thrust: 0, turn: 0, rise: 0, yaw: 0, pitch: 0, boost: false }
const inward = () => new Descent([0, 0.257, 0.966])
test('cold driver stalls count toward darkness without skipping first light', () => {
  const dive = inward()
  dive.update(3, still)
  let wall = 3
  function tick(seconds: number, ready: boolean) {
    wall += seconds
    const dt = dive.step(seconds, 1, ready)
    assert.ok(dt >= 0 && dt <= FLIGHT_STEP)
    dive.update(dt, still)
  }
  tick(0.533, false)
  for (let i = 0; i < 12; i++) tick(1 / 120, false)
  assert.equal(dive.elapsed, CROSSING, 'entering an unprepared interior')
  tick(0, true)
  assert.equal(dive.elapsed, CROSSING, 'advanced while paused')
  tick(0.483, true)
  while (dive.elapsed < FIRST_LIGHT && wall < 8) tick(1 / 120, true)
  assert.ok(Math.abs(wall - FIRST_LIGHT) < 0.01, 'extra time in shadow')
  assert.ok(dive.elapsed < FIRST_LIGHT + 0.01)
  assert.equal(dive.step(0.533, 1, true), FLIGHT_STEP, 'fast-forwarded visible motion')
})

function project(f: Float32Array, x: number, y: number, z: number) {
  const p = [f[20]+x, f[21]+y, f[22]+z]
  const along = (i: number) => p[0]*f[i] + p[1]*f[i+1] + p[2]*f[i+2]
  const depth = along(12)
  return [along(4)/(depth*f[7]*f[11]), along(8)/(depth*f[11]), depth]
}

test('the passage stays steerable until the final bar, without replaying the approach', () => {
  const d = inward()
  // Eighty-four bars at the flight tempo of 72 bpm lead into the song.
  assert.equal(entrance, 84 * 4 * 60 / 72)
  for (let t = 0; t < REFOCUS; t += 0.25) {
    d.elapsed = t
    const { frame } = d.frame(1.6, 900, look)
    assert.equal(frame[18], t - entrance)
    if (t < entrance - 8) assert.equal(frame[19], 0, 'premature actor at ' + t)
    assert.ok(d.steerable && !d.arrived)
    if (t < REFOCUS - 3) assert.equal(d.rate(0.5), 0.5)
  }
})

test('the camera spends whole phrases in each space and never reverses into one', () => {
  const dive = inward()
  function position(time: number) {
    dive.elapsed = time
    return -dive.frame(1.6, 900, look).frame[32]
  }
  for (const time of [0, 3, 4, 5.999, FIRST_LIGHT]) assert.equal(position(time), 1)
  position(12)
  assert.ok(dive.emerging)
  position(23)
  assert.ok(!dive.emerging)
  let old = position(FIRST_LIGHT), rate = 1
  const changes = [9.7, 15.2, 26, 41, 57, 71]
  const times = []
  for (let i = 1; i < (entrance - FIRST_LIGHT - 3) * 60; i++) {
    const time = FIRST_LIGHT + i / 60
    const next = position(time)
    const speed = (next - old) * 60
    assert.ok(speed > 0.09 && speed < 1.17, 'rush or stall at ' + time)
    assert.ok(Math.abs(speed - rate) < 0.022, 'discontinuity at ' + time)
    if (next >= changes[times.length]) times.push(time)
    rate = speed
    old = next
  }
  assert.equal(times.length, changes.length)
  for (let i = 0; i < times.length; i++) {
    const duration = times[i] - (times[i-1] ?? FIRST_LIGHT)
    assert.ok(duration >= 26, 'rushed space at ' + times[i])
  }
  assert.equal(position(entrance), 80)
})

test('the singer occupies one place in the world as we turn and approach', () => {
  const front = inward(), back = inward()
  back.turn()
  const approach = 6
  for (let i = 0; i < ARRIVAL - approach; i++) for (const d of [front, back]) d.update(1, still)
  const a = front.frame(1.6, 800, look).frame
  const b = back.frame(1.6, 800, look).frame
  assert.deepEqual(a.slice(20, 23), b.slice(20, 23))
  assert.ok(project(a, 0, 1.46, 0)[2] > 10)
  assert.ok(project(b, 0, 1.46, 0)[2] < 0)
  let distance = Infinity
  for (let i = 0; i < approach * 60; i++) {
    front.update(1 / 60, still)
    const f = front.frame(1.6, 800, look).frame
    const now = project(f, 0, 1.46, 0)[2]
    assert.ok(now < distance && now > 6)
    distance = now
  }
})

test('the camera refocuses one bar before the voice and lands one bar after it', () => {
  const d = inward()
  const cue = () => d.frame(1.6, 900, look).frame[18]
  d.update(REFOCUS - 0.25, still)
  assert.ok(d.steerable)
  d.update(0.25, still)
  assert.ok(!d.steerable)
  assert.equal(cue(), -2)
  d.update(entrance - REFOCUS, still)
  assert.equal(cue(), 0)
  d.update(1.75, still)
  assert.ok(!d.arrived)
  d.update(0.25, still)
  assert.ok(d.arrived)
  assert.equal(d.elapsed, ARRIVAL)
  assert.equal(cue(), 2)
})

test('the live performance continues on a shared clock after the fly-in, and holds on pause', () => {
  const d = inward()
  d.update(ARRIVAL, still)
  const image = () => d.frame(1.6, 900, look).frame.slice()
  assert.ok(d.arrived)
  let highest = 0
  for (let i = 0; i < 60 * refrain + 60; i++) {
    const t = ARRIVAL + i/60
    const f = image()
    const { open, width, emphasis, beat } = expression(t - entrance)
    assert.equal(f[3], Math.fround(t))
    for (const [idx, value] of [open,width,emphasis,beat].entries()) assert.ok(Math.abs(f[24+idx] - value) < 1e-5)
    highest = Math.max(highest, f[24])
    d.update(1/60, still)
  }
  assert.ok(highest > 0.95, 'the jaw must move')
  const pose = image()
  d.update(0, { ...still, pitch: 1 })
  assert.deepEqual(image(), pose)
})

test('leaning around Mr Knuffi reveals parallax without escaping or losing him', () => {
  for (const aspect of [0.46, 1, 1.6, 2.37]) {
    const d = inward()
    d.update(ARRIVAL + 1, still)
    const render = () => d.frame(aspect, 900, look).frame.slice()
    const start = render()
    d.drag(1.2, 0.33)
    for (let i = 0; i < 200; i++) {
      d.update(1 / 60, { ...still, thrust: -1 })
      const f = render()
      const [x, y, z] = project(f, 0, 1.46, 0)
      assert.ok(Math.abs(x) < 0.12 && Math.abs(y) < 0.12 && z < 8.6)
      const peak = project(f, 0, 2.98, 0.06)
      const toe = project(f, 0, -0.04, 0.52)
      assert.ok(peak[1] < 0.94 && toe[1] > -0.93)
      assert.ok(peak[1]-toe[1] >= Math.min(0.62, aspect*1.2))
    }
    assert.ok(Math.abs(render()[20] - start[20]) > 0.4)
    assert.ok(d.arrived && !d.steerable)
    assert.equal(d.rate(0.1), 1)
    assert.equal(d.rate(2), 1)
  }
})
