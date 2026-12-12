import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Lens, DEFAULT_SPIN } from '../src/render/lens.ts'

const { abs, sin, cos, sqrt, PI } = Math

function observer(r: number, inclination: number) {
  const frame = new Float32Array(36)
  frame.set([0, (r * cos(inclination)) / 2, (r * sin(inclination)) / 2])
  return frame
}

test('zero spin restores the round atlas, while the pole stays symmetric and the sign reverses', () => {
  const lens = new Lens()
  const frame = observer(39.3, PI / 2)
  const shape = lens.uniforms(frame, DEFAULT_SPIN, 1).slice()
  assert.ok(shape[40] > 0 && shape[168] < 0)
  const reversed = lens.uniforms(frame, -DEFAULT_SPIN, 0)
  assert.deepEqual(shape.slice(40), reversed.slice(40))
  assert.equal(shape[37], -reversed[37])
  const axis = lens.uniforms(observer(10, 0), 0.999, 1)
  const samples = axis.slice(40, 169)
  assert.ok(Math.max(...samples) - Math.min(...samples) < 1e-7)
  const off = lens.uniforms(frame, 0, 1)
  assert.deepEqual(off.slice(0, 36), frame)
  assert.ok(off.slice(37).every((x) => x === 0))
})

test('equatorial shadow endpoints match analytic impact parameters at infinity', () => {
  const lens = new Lens()
  for (const a of [0.01, 0.2, 0.6, 0.95, 0.999]) {
    const R = 4e6
    const map = lens.uniforms(observer(R, PI / 2), a, 1)
    for (const sign of [-1, 1]) {
      const r = 2 + 2 * cos((2 / 3) * Math.acos(sign * a))
      const xi = (sign * (r * r * (r - 3) + a * a * (r + 1))) / (a * (r - 1))
      const approx = R * sin(map[36] - map[40 + 64 * (1 + sign)])
      assert.ok(abs(approx - xi) < 0.00004, `a=${a}, expected ${xi}, got ${approx}`)
    }
  }
})

// Reconstruct the two constants of motion from each observed direction
// independently. The Kerr radial potential and its slope both vanish on
// a spherical photon orbit. See Perlick & Tsupko (2022), eqs. 57-58.
function checkDirection(a: number, R: number, i: number, s: number, alpha: number) {
  const D = R * R - 2 * R + a * a,
    S = R * R + a * a * cos(i) ** 2,
    A = (R * R + a * a) ** 2 - a * a * D * sin(i) ** 2
  const lapse = sqrt((S * D) / A),
    omega = (2 * a * R) / A,
    leverArm = sin(i) * sqrt(A / S)
  const pphi = -sin(alpha) * s * leverArm
  const theta = sqrt(S) * sin(alpha) * sqrt(1 - s * s)
  const energy = lapse + omega * pphi
  const xi = pphi / energy,
    q = (theta / energy) ** 2 + cos(i) ** 2 * ((xi / sin(i)) ** 2 - a * a)
  let lo = 2 + 2 * cos((2 / 3) * Math.acos(-a)),
    hi = 2 + 2 * cos((2 / 3) * Math.acos(a))
  for (let j = 0; j < 48; j++) {
    const r = (lo + hi) / 2
    if ((r * r * (3 - r) - a * a * (r + 1)) / (a * (r - 1)) > xi) lo = r
    else hi = r
  }
  const r = (lo + hi) / 2
  const expected = (r * r * r * (4 * a * a - r * (r - 3) ** 2)) / (a * a * (r - 1) ** 2)
  assert.ok(
    abs(q - expected) < 0.00035,
    `Q at spin ${a}, R ${R}, i ${i}, direction ${s}, got ${q}, expected ${expected}`,
  )
}

test('the capture cone tracks all inclinations from the inner safety boundary to max zoom', () => {
  const lens = new Lens()
  for (const a of [0.1, 0.6, 0.95, 0.999]) {
    for (const inc of [0.0001, 0.4, 1, 1.3, PI / 2]) {
      for (const R of [4.16, 9, 15, 39.3, 144]) {
        const u = lens.uniforms(observer(R, inc), a, 0.5)
        for (let i = 0; i <= 128; i++) checkDirection(a, R, inc, i / 64 - 1, u[36] - u[40 + i])
      }
    }
  }
})
