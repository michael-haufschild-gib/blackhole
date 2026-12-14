import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Inspiral, contactOffset, duration, remnantOffset, sections, stellarRadius, trackOffset, uniformFloats } from '../../src/render/inspiral.ts'
import { coreCount, Tides } from '../../src/render/tides.ts'

function point(spine: Float32Array, index: number) {
  const base = Math.min(sections - 1, Math.floor(index))
  const weight = index - base
  const start = trackOffset + base * 4
  return Array.from({ length: 4 }, (_, c) => spine[start+c] * (1-weight) + spine[start+c+4] * weight)
}

function separation(spine: Float32Array, a: number, b: number) {
  const p = point(spine, a), q = point(spine, b)
  return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2])
}

function checkLanding(state: Float32Array, a: number, b: number, t: number) {
  if (t > 70) return
  assert.ok(Math.abs(point(state, a)[3]) < 0.22, 'leading arm source misses the gas')
  if (t >= 56) assert.ok(Math.abs(point(state, b)[3]) < 0.22, 'trailing arm source misses the gas')
}

test('a small star sheds a narrow stream and loses its opaque skin before rupture', () => {
  const orbit = new Inspiral(0, 0)
  const state = new Float32Array(uniformFloats)
  orbit.write(state, 16)
  const radius = state[remnantOffset]
  assert.ok(radius > 0.1 && radius < 0.2, 'the stellar radius cannot rival the shadow')
  assert.ok(separation(state, 0, 128) < 3 * radius, 'unstripped diameter')
  assert.equal(state[remnantOffset + 3], 0)
  orbit.write(state, 46)
  assert.ok(state[remnantOffset + 3] > 0.66)
  orbit.write(state, 61)
  assert.equal(state[remnantOffset + 3], 1, 'clean silhouette survived the first pass')
})

test('both moving stream contacts track the actual gas crossings and converge on the core', () => {
  for (const latitude of [-0.8, 0, 0.8]) {
    const orbit = new Inspiral(1.19, latitude)
    const state = new Float32Array(uniformFloats)
    let inner = sections, outer = 0
    for (let tick = 36 * 60; tick <= duration * 60; tick++) {
      const t = tick / 60
      orbit.write(state, t)
      const a = state[contactOffset], b = state[contactOffset+1]
      assert.ok(a <= inner && b >= outer && b <= 64 && a >= 64, 'a crossing reversed or moved to the wrong arm')
      assert.ok(inner - a < 0.4 && b - outer < 0.4, 'a collision teleported within a frame')
      checkLanding(state, a, b, t)
      inner = a
      outer = b
    }
    assert.ok(inner < 66 && outer > 48)
  }
})

// Compare the shader's two source indices to the actual GPU input
// from each earlier time. Include the turn where the last contact
// eases to a stop, after the dense core has entered the disk.
function depositedSection(state: Float32Array, arm: number, age: number) {
  const until = age - state[trackOffset + 4*64 + 3] / 0.34
  const d = 0.5 * (until + Math.sqrt(until * until + 1.1))
  const k = arm > 0 ? 30 : 18
  const q = (arm * Math.sqrt(4 + k*d) - 2) / k
  return 64 * (1 + Math.min(1, Math.max(-1, q)))
}

test('ejected gas follows the material that launched it even after the impact stalls', () => {
  const orbit = new Inspiral(0, 0)
  const state = new Float32Array(uniformFloats)
  const prior = state.slice()
  for (const t of [35, 48.6, 51, 62, 64, 66.1, 68, 69.5, 70, 71.5, 74]) {
    orbit.write(state, t)
    for (const arm of [1, -1]) {
      const contact = contactOffset + Number(arm < 0)
      for (const age of [0.2, 0.8, 1.6, 3.5]) {
        orbit.write(prior, t - age)
        const index = depositedSection(state, arm, age)
        assert.ok(Math.abs(index - prior[contact]) < 0.00001, 'ejecta crossed between material sections')
      }
    }
  }
})

test('the star survives stripping, then its pair of remnants are pulled apart and sink into the gas', () => {
  const orbit = new Inspiral(0, 0)
  const state = new Float32Array(uniformFloats)
  orbit.write(state, 48.6)
  assert.equal(coreCount(state), 1)
  assert.ok(state[21] > 0.65)
  const front = state[contactOffset]
  assert.ok(separation(state, 64, front) > 2, 'the leading tail should already hit away from the core')
  assert.ok(point(state, front)[1] < 0.16)
  orbit.write(state, 62)
  const before = separation(state, 57, 70)
  orbit.write(state, 66.1)
  assert.equal(coreCount(state), 3, 'two dense clumps must emerge before their bridge is gone')
  const after = separation(state, 57, 70)
  assert.ok(after > 7 * stellarRadius && after > 1.2 * before)
  const drop = point(state, 57)[1] - point(state, 70)[1]
  assert.ok(drop > 1.6 * stellarRadius, 'the leading fragment should be descending well ahead of the other')
  orbit.write(state, 71.5)
  assert.equal(coreCount(state), 0)
  for (const j of [57, 64, 70]) assert.ok(point(state, j)[1] < 0.05)
  assert.ok(state[26] > 0, 'the disk continues to shine briefly after contact')
  orbit.write(state, duration)
  assert.equal(state[26], 0)
})

function landing(orbit: Inspiral, face: number, j: number) {
  const state = new Float32Array(uniformFloats)
  let settled = Infinity, previous = Infinity
  for (let tick = 56 * 60; tick <= 72 * 60; tick++) {
    orbit.write(state, tick / 60)
    const height = face * point(state, j)[1]
    assert.ok(height >= 0 && height <= previous, 'material reversed its plunge')
    if (height < stellarRadius && previous >= stellarRadius) settled = tick / 60
    previous = height
  }
  assert.equal(previous, 0)
  return settled
}

test('the inward limb is entrained first, with progressive settling on either face of the disk', () => {
  for (const face of [-1, 1]) {
    const orbit = new Inspiral(2.09, face * 0.18)
    const [inner, core, outer] = [70, 64, 57].map(j => landing(orbit, face, j))
    assert.ok(inner < core - 1.75 && outer > core, 'the debris fell as one solid object')
  }
})

test('audible peaks track stripping and rupture at every frame cadence and fall silent at retirement', () => {
  for (const hz of [30, 60, 120]) {
    const t = new Tides(false, true)
    for (let i = 0; i < 3; i++) t.observe(60, true)
    const frame = new Float32Array(36)
    frame[2] = 48
    frame[4] = frame[9] = 1
    frame[7] = 1.6
    frame[11] = 17.6 / (48 * 1.6)
    frame[14] = -1
    const peaks = [{ value: 0, time: 0 }, { value: 0, time: 0 }]
    for (let tick = 0; tick < duration * hz; tick++) {
      const age = tick / hz
      frame[23] = 1.5 + age
      const event = t.event(frame, 'Auto')!
      const peak = peaks[Number(age >= 57)]
      if (t.shock > peak.value) Object.assign(peak, { value: t.shock, time: age })
      assert.ok(t.shock >= 0 && t.shock <= 1)
      assert.ok(t.shock <= event[3])
    }
    assert.ok(Math.abs(peaks[0].time - 48.6) < 1 / hz)
    assert.ok(Math.abs(peaks[1].time - 66.1) < 1 / hz)
    assert.ok(peaks[0].value > 0.5 && peaks[0].value < peaks[1].value && peaks[1].value > 0.95)
    t.observe(40, true)
    assert.equal(t.shock, 0)
  }
})

test('the outer layers separate while the photosphere is still round', () => {
  const orbit = new Inspiral(0, 0)
  const state = new Float32Array(uniformFloats)
  for (let t = 15; t < 46; t += 0.25) {
    orbit.write(state, t)
    const opaque = 1 - state[remnantOffset + 3]
    const stretch = state[remnantOffset + 1]
    if (opaque > 0.25) assert.ok(stretch < 1.13, 'a solid, stretched body at ' + t)
    if (t >= 29) {
      assert.ok(opaque < 0.16, 'clean outline survived the onset of stripping')
      assert.ok(separation(state, 12, 116) > 7 * stellarRadius, 'too little detached material')
    }
  }
})
