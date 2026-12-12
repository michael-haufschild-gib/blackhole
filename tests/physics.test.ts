import { test } from 'node:test'
import assert from 'node:assert/strict'
import { makeAtlas, OBSERVER_ROW as row, LUT_SIZE as n, CRITICAL_B } from '../src/geodesics.ts'

const a = makeAtlas()
function lookup(x: number, y: number) {
  const x0 = Math.floor(x),
    y0 = Math.floor(y)
  const f = x - x0,
    g = y - y0
  const r = (k: number) => a[k * n + x0] * (1 - f) + a[k * n + Math.ceil(x)] * f
  return r(y0) * (1 - g) + r(Math.ceil(y)) * g
}
function orbit(e: number, phi: number) {
  return lookup(((n - 1) * e) / (1 + e), (phi * (1 + e) * (row - 1)) / 4)
}
function turn(e: number) {
  return (
    Math.PI / 2 +
    e +
    ((15 * Math.PI) / 32) * e * e +
    lookup((n - 1) * Math.pow(1 - e * CRITICAL_B, 0.25), n - 1)
  )
}
test('each interpolated ray passes through its observer', () => {
  for (const r of [2.1, 3, 4.5, 8, 14, 36, 80]) {
    for (const alpha of [0.0001, 0.003, 0.08, 0.15, 0.28, 0.91, 1.25, 1.55, 1.565, Math.PI / 2]) {
      const e = Math.sqrt(1 - 1 / r) / (r * Math.sin(alpha))
      const phi = lookup(((2 * alpha) / Math.PI) * (n - 1), row + (2 / r) * (n - 2 - row)) / (1 + e)
      const err = orbit(e, phi) - 1 / r
      assert.ok(Math.abs(err) < 0.0001, `r=${r} alpha=${alpha} error=${err}`)
    }
  }
})
test('turning points conserve impact parameter', () => {
  for (const r of [2.8, 3, 4, 5, 10, 16, 32, 100]) {
    const e = Math.sqrt(1 - 1 / r) / r
    assert.ok(Math.abs(orbit(e, turn(e)) - 1 / r) < 0.00001)
  }
})
test('weak deflection limit and strong-field winding', () => {
  const e = 0.0001
  assert.ok(Math.abs((2 * turn(e) - Math.PI) / e - 2) < 0.002)
  assert.ok(turn((1 - 1e-6) / CRITICAL_B) > Math.PI * 2)
  assert.ok(a.every(Number.isFinite))
})

test('outbound azimuth increases continuously to the tangent', () => {
  for (const j of [row + 24, row + 57, row + 89, n - 2]) {
    const u = (j - row) / (2 * (n - 2 - row))
    let prev = 0
    for (let i = 1; i < n; i++) {
      const angle = (Math.PI * 0.5 * i) / (n - 1)
      const phi = a[j * n + i] / (1 + (u * Math.sqrt(1 - u)) / Math.sin(angle))
      assert.ok(phi > prev)
      prev = phi
    }
  }
})

test('all orbit samples match direct velocity Verlet at Float32 precision', () => {
  const step = 4 / (row - 1)
  for (let i = 0; i < n; i++) {
    let u = 0
    let v = i / (n - 1)
    const k = (1 - v) ** 2
    for (let j = 0; j < row; j++) {
      const expected = Math.fround(u)
      const actual = a[j * n + i]
      if (!Object.is(actual, expected)) assert.fail(`orbit [${i}, ${j}] expected ${expected}, got ${actual}`)
      v += 0.5 * step * k * u * (1.5 * u - 1)
      u = Math.min(1, u + step * v)
      v += 0.5 * step * k * u * (1.5 * u - 1)
    }
  }
})

// Integrate each ray directly, without the series or any shared coefficients.
function directObserver(s: number, p: number) {
  const c2 = 1 - s * s
  const w = s / Math.sqrt(1 - p)
  let sum = 0
  for (let m = 1; m <= 64; m++) {
    const x = m / 64
    const t = x * x
    const t2 = t * t
    const weight = m === 64 ? 1 : m % 2 ? 4 : 2
    sum += (weight * 4 * x * t) / Math.sqrt(c2 + w * w * t2 * (2 - 3 * p + t2 * (3 * p - 1 - p * t2)))
  }
  return Math.fround(((p + w) * sum) / (3 * 64))
}

test('all observer angles match direct Simpson quadrature at Float32 precision', () => {
  for (let i = 0; i < n; i++) {
    const s = Math.sin(((i / (n - 1)) * Math.PI) / 2)
    for (let j = row; j < n - 1; j++) {
      const expected = directObserver(s, (0.5 * (j - row)) / (n - 2 - row))
      const actual = a[j * n + i]
      if (!Object.is(actual, expected)) assert.fail(`observer [${i}, ${j}] expected ${expected}, got ${actual}`)
    }
  }
})
