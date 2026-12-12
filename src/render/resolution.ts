// Cap the number of shaded pixels before applying adaptive scaling. A
// high-DPR phone can have more physical pixels than a desktop monitor.
const limits: Record<string, [number, number]> = {
  Performance: [1_200_000, 470_000],
  Auto: [1_500_000, 800_000],
  High: [4_200_000, 1_320_000],
  Ultra: [8_400_000, 2_080_000],
}
const minDensity: Record<string, number> = { High: 1.35, Ultra: 2 }

export function dimensions(
  width: number, height: number, dpr: number, quality: string, compact: boolean, level: number,
): [number, number] {
  const w = Math.max(1, width)
  const h = Math.max(1, height)
  const cap = limits[quality][Number(compact)]
  const density = Math.max(dpr, minDensity[quality] || 0)
  const scale = quality === 'Auto' ? level : quality === 'Performance' ? 0.85 : 1
  const factor = Math.min(8192 / Math.max(w,h), Math.min(density, Math.sqrt(cap / (w*h))) * scale)
  return [Math.max(2, Math.round(w * factor)), Math.max(2, Math.round(h * factor))]
}

// One observation every half second. Reduce work after sustained misses.
// A longer recovery window keeps the renderer from reallocating targets
// on every dip. The target follows the measured display cadence.
export class AutoScale {
  private pressure = 0
  private floor: number
  private threshold: number
  level = 1
  constructor(compact: boolean) {
    this.floor = compact ? 0.52 : 0.68
    this.threshold = compact ? 48 : 56
  }
  observe(fps: number, target = 60) {
    const relative = (fps * 60) / target
    if (relative < this.threshold) this.pressure = Math.min(0, this.pressure) - 1
    else if (relative >= 58) this.pressure = Math.max(0, this.pressure) + 1
    else this.pressure = 0
    const old = this.level
    if (this.pressure <= -2) this.level = Math.max(this.floor, this.level - 0.125)
    if (this.pressure >= 14) this.level = Math.min(1, this.level + 0.0625)
    if (old === this.level) return false
    this.pressure = 0
    return true
  }
}
