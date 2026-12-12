// Unit of length = Schwarzschild radius. See docs in README.md for the
// change of variables. The same atlas serves every pixel at every altitude.
export const CRITICAL_B = 1.5 * Math.sqrt(3)
export const LUT_SIZE = 1024
export const OBSERVER_ROW = 768

// Simpson’s rule with the turning-point singularity canceled algebraically.
function apsisAngle(e: number) {
  let l = 0,
    h = 2 / 3
  for (let j = 0; j < 48; j++) {
    const u = (l + h) * 0.5
    if (u * u * (1 - u) > e * e) h = u
    else l = u
  }
  let sum = 0
  const n = 256
  for (let j = 0; j <= n; j++) {
    const t2 = (j / n) ** 2
    const weight = j === 0 || j === n ? 1 : j % 2 ? 4 : 2
    sum += (weight * 2) / Math.sqrt(2 - 3 * l + t2 * (3 * l - 1 - t2 * l))
  }
  return sum / (3 * n)
}

// Velocity Verlet for u = 1/r as a function of scaled azimuth.
function fillOrbits(atlas: Float32Array) {
  const step = 4 / (OBSERVER_ROW - 1)
  const u = new Float64Array(LUT_SIZE)
  const velocity = new Float64Array(LUT_SIZE)
  const kick = new Float64Array(LUT_SIZE)
  for (let i = 0; i < LUT_SIZE; i++) {
    const x = i / (LUT_SIZE - 1)
    velocity[i] = x
    kick[i] = 0.5 * step * (1 - x) ** 2
  }
  // u starts at zero. Keep velocity at half steps and apply both adjacent
  // kicks in sequence, preserving double-precision rounding before storage.
  for (let pixel = LUT_SIZE; pixel < OBSERVER_ROW * LUT_SIZE; pixel++) {
    const i = pixel % LUT_SIZE
    const next = Math.min(1, u[i] + step * velocity[i])
    const impulse = kick[i] * next * (1.5 * next - 1)
    velocity[i] = velocity[i] + impulse + impulse
    u[i] = next
    atlas[pixel] = next
  }
}

// Azimuth from infinity to a static observer on the incoming branch.
// Use u/u_observer = 1−y⁴ to resolve the boundary near tangent rays.
const samples = 64
const observerRows = LUT_SIZE - OBSERVER_ROW - 1
const order = 16
const roundingGuard = 1e-11
const warpA = 2 + Math.SQRT1_2
const warpC = 2 - Math.SQRT1_2

function simpsonWeight(m: number, y: number) {
  return (m === samples ? 1 : m % 2 ? 4 : 2) * 4 * y * (y * y)
}

function directAngle(p: number, s: number) {
  const c2 = 1 - s * s
  const w = s / Math.sqrt(1 - p)
  let sum = 0
  for (let m = 1; m <= samples; m++) {
    const y = m / samples
    const t2 = (y * y) ** 2
    sum += simpsonWeight(m, y) / Math.sqrt(c2 + w * w * t2 * (2 - 3 * p + t2 * (3 * p - 1 - p * t2)))
  }
  return ((p + w) * sum) / (3 * samples)
}

// Build the Simpson sum once per incidence angle. With p = 1/r, each
// denominator is √((A−Bp)/(1−p)), where 1 ≤ B/A ≤ 3/2. Substituting
// p=(1+x)/(warpA+warpC·x) maps p∈[0,1/2] to x∈[-1,1] and bounds
// |q| ≤ 3−2√2. Sum the series for (1−qx)^(-1/2) across all samples.
function observerSeries(s: number, series: Float64Array) {
  const s2 = s * s
  series.fill(0)
  for (let m = 1; m <= samples; m++) {
    const y = m / samples
    const t2 = (y * y) ** 2
    const A = 1 - s2 + s2 * t2 * (2 - t2)
    const B = 1 - s2 + s2 * t2 * (3 - 3 * t2 + t2 * t2)
    const q = (B - warpC * A) / (warpA * A - B)
    let term = simpsonWeight(m, y) / Math.sqrt(warpA * A - B)
    for (let k = 0; k <= order; k++) {
      series[k] += term
      term *= q
    }
  }
  let binomial = 1
  for (let k = 1; k <= order; k++) {
    binomial *= (k - 0.5) / k
    series[k] *= binomial
  }
}

// Group four powers at a time to shorten the multiply-add dependency chain.
function evaluate(series: Float64Array, x: number) {
  let sum = series[order]
  const x2 = x * x
  for (let k = order - 4; k >= 0; k -= 4) {
    const low = series[k] + x * series[k + 1]
    const high = series[k + 2] + x * series[k + 3]
    sum = low + x2 * (high + x2 * sum)
  }
  return sum
}

function fillObservers(atlas: Float32Array) {
  const series = new Float64Array(order + 1)
  const xs = new Float64Array(observerRows)
  const shift = new Float64Array(observerRows)
  const scale = new Float64Array(observerRows)
  for (let j = 0; j < observerRows; j++) {
    const p = (0.5 * j) / (observerRows - 1)
    xs[j] = (warpA * p - 1) / (1 - warpC * p)
    shift[j] = p * Math.sqrt(1 - p)
    scale[j] = Math.sqrt(warpA + warpC * xs[j]) / (3 * samples)
  }
  for (let i = 0; i < LUT_SIZE; i++) {
    const s = Math.sin(((i / (LUT_SIZE - 1)) * Math.PI) / 2)
    observerSeries(s, series)
    for (let j = 0; j < observerRows; j++) {
      let value = (shift[j] + s) * scale[j] * evaluate(series, xs[j])
      // A ≥ y⁴ bounds the weighted prefactor by 6. The omitted tail is
      // ≤ 6·|q|^17/(1−|q|) < 1e−12. Allow extra room for arithmetic error
      // and integrate directly if the interval crosses a Float32 midpoint.
      if (Math.fround(value - roundingGuard) !== Math.fround(value + roundingGuard)) {
        value = directAngle((0.5 * j) / (observerRows - 1), s)
      }
      atlas[(OBSERVER_ROW + j) * LUT_SIZE + i] = value
    }
  }
}

export function makeAtlas() {
  const atlas = new Float32Array(LUT_SIZE * LUT_SIZE)
  fillOrbits(atlas)
  fillObservers(atlas)
  // Resolve the logarithmic winding close to the critical impact.
  for (let i = 0; i < LUT_SIZE; i++) {
    const x = i / (LUT_SIZE - 1)
    const e = (1 - Math.max(1e-12, x ** 4)) / CRITICAL_B
    atlas[(LUT_SIZE - 1) * LUT_SIZE + i] = apsisAngle(e) - Math.PI / 2 - e - ((15 * Math.PI) / 32) * e * e
  }
  return atlas
}
