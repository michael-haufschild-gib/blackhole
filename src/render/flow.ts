export const fluidSize = [1024, 256] as const

export function gridSize(compact: boolean): readonly [number, number] {
  return compact ? [512, 128] : fluidSize
}

// Limit only the expensive volume integration. Lensing and fine disk
// structure still use the full resolution selected for the scene.
export function volumeSize(w: number, h: number, quality?: string, compact = false): [number, number] {
  const fraction =
    quality === 'Ultra' ? 0.84 : quality === 'High' ? 0.66 : quality === 'Performance' ? 0.38 : 0.61
  const limit = quality === 'Ultra' ? 3.3e6 : quality === 'High' ? 1.95e6 : 1e6
  const scale = Math.min(fraction * (compact ? 0.72 : 1), Math.sqrt(limit / (w * h)))
  // Orbital shear stretches filaments along the disk. Spend more rays
  // across its thickness while keeping the same total pixel budget.
  const stretch = Math.min(1.25, 1 / scale)
  return [Math.max(1, Math.floor(w * scale / stretch)), Math.max(1, Math.floor(h * scale * stretch))]
}

// Keep in sync with SEGMENTS and KNOTS in prominence.wgsl.
export const strandVertices = 2 * (48 + 1)
export const knotsPerStrand = 4

// The center can get within 0.65r of the observer only between
// 0.35r and 1.65r in the disk plane. Cover the full jitter range
// and pad both bounds slightly for shader arithmetic.
const radialBands = Array.from({ length: 16 }, (_, i) => {
  const r = 3.4 * Math.exp(0.085 * i)
  return { inner: 0.347 * 0.9785 * r, outer: 1.653 * 1.0215 * r }
})

export function strandCount(frame: Float32Array, compact: boolean) {
  const radius = Math.hypot(frame[0], frame[1], frame[2])
  const height = Math.abs(frame[1]) / radius
  if (radius >= 16 || height < 0.001 || height >= 0.132) return 0
  const position = Math.hypot(frame[0], frame[2])
  // The last inner bound and the first outer bound straddle 5 Rs.
  // Only one end can be hidden, so a single count describes the draw.
  let bands = 0
  for (const { inner, outer } of radialBands) {
    if (inner <= position && position <= outer) bands++
  }
  return 18 * bands * (compact ? 4 : 8)
}

// Both the strip and its knots fit within 128 vertices. Select
// one such block per count of skipped bands via firstVertex.
export function strandStart(instances: number, compact: boolean) {
  return 128 * (16 - instances / (18 * (compact ? 4 : 8)))
}

// The column can take up to four disk steps at a time. A negative
// interval defers it. Zero seeds it once from the warmed disk.
function columnStep(index: number, last: boolean, reset: boolean, dt: number) {
  if (reset) return last ? 0 : -1
  const batch = (index % 4) + 1
  return last || batch === 4 ? batch * dt : -1
}

// Shared by both renderers. Each substep gets a separate aligned vec4,
// since a queue write cannot change a uniform midway through a submission.
export class FluidClock {
  readonly slots = 18
  readonly stride: number
  readonly data: Float32Array<ArrayBuffer>
  private last = -Infinity

  constructor(alignment: number) {
    this.stride = Math.max(16, alignment)
    this.data = new Float32Array((this.slots * this.stride) / 4)
  }

  update(frame: Float32Array) {
    const now = frame[23]
    const elapsed = now - this.last
    if (elapsed === 0) return 0
    this.last = now
    // Absorb float32 rounding at multiples of 60 Hz without losing
    // elapsed time at 2× speed or when a phone misses a refresh.
    const ticks = Math.max(1, Math.ceil(elapsed * 60 - 0.01))
    const reset = elapsed < 0 || ticks > this.slots
    const count = reset ? 1 + 16 : ticks
    const dt = reset ? 1 / 60 : elapsed / count
    for (let i = 0; i < count; i++) {
      const base = (i * this.stride) / 4
      this.data[base] = now - (count - 1 - i) * dt
      this.data[base + 1] = reset && i === 0 ? 0 : dt
      this.data[base + 2] = reset ? 0 : frame[35]
      this.data[base + 3] = columnStep(i, i === count - 1, reset, dt)
    }
    return count
  }

  advancesColumn(index: number) {
    return this.data[(index * this.stride) / 4 + 3] >= 0
  }
}
