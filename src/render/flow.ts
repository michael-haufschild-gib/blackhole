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

// Keep in sync with SEGMENTS and KNOTS in prominence.wgsl. Skip when
// distance or height has faded it to zero in prominence.wgsl.
export const strandVertices = 2 * (48 + 1)
export const knotsPerStrand = 4
export function strandCount(frame: Float32Array, compact: boolean) {
  const radius = Math.hypot(frame[0], frame[1], frame[2])
  const height = Math.abs(frame[1]) / radius
  if (radius >= 16 || height < 0.001 || height >= 0.132) return 0
  return 18 * 16 * (compact ? 4 : 8)
}

// Shared by both renderers. Each substep gets a separate aligned vec4,
// since a queue write cannot change a uniform midway through a submission.
export class FluidClock {
  readonly slots = 1 + 16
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
    const reset = elapsed < 0 || elapsed > 0.3
    // Ignore tiny timestamp rounding at 60 Hz. Limit catch-up work even
    // when a fast simulation clock advances several frames at once.
    const count = reset ? this.slots : Math.max(1, Math.min(4, Math.ceil(elapsed * 60 - 0.01)))
    const dt = reset ? 1 / 60 : Math.min(1 / 60, elapsed / count)
    for (let i = 0; i < count; i++) {
      const base = (i * this.stride) / 4
      this.data[base] = now - (count - 1 - i) * dt
      this.data[base + 1] = reset && i === 0 ? 0 : dt
      this.data[base + 2] = reset ? 0 : frame[35]
    }
    return count
  }
}
