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
  width: number,
  height: number,
  dpr: number,
  quality: string,
  compact: boolean,
  level: number,
): [number, number] {
  const w = Math.max(1, width)
  const h = Math.max(1, height)
  const cap = limits[quality][Number(compact)]
  const density = Math.max(dpr, minDensity[quality] || 0)
  const scale = quality === 'Auto' ? level : quality === 'Performance' ? 0.85 : 1
  const factor = Math.min(8192 / Math.max(w, h), Math.min(density, Math.sqrt(cap / (w * h))) * scale)
  return [Math.max(2, Math.round(w * factor)), Math.max(2, Math.round(h * factor))]
}

// Observe half-second windows. The expensive path is the first thing to
// give under load and the last to return. Lowering resolution before the
// field settles would obscure whether switching paths was enough.
export class AutoScale {
  private pressure = 0
  private floor: number
  private threshold: number
  private available: boolean
  private tracing: boolean
  private rotating = true
  private spare = 0
  private retry = 30
  private blend = 1
  level = 1

  constructor(compact: boolean, canTrace = false) {
    this.floor = compact ? 0.52 : 0.68
    this.threshold = compact ? 48 : 56
    this.available = !compact && canTrace
    this.tracing = this.available
  }

  lens(quality: string, seconds: number, spin = 1) {
    this.rotating = spin !== 0
    if (!this.available || !this.rotating || quality === 'Performance') return 0
    if (quality !== 'Auto') return 1
    // Ease the two paths together on the display clock. Never meter
    // this from the disk clock, which slows when skimming the plasma.
    const step = Math.min(0.08, 3.5 * seconds)
    this.blend = Math.max(0, Math.min(1, this.blend + (this.tracing ? step : -step)))
    return this.blend
  }

  private reduce() {
    if (!this.tracing || !this.rotating) {
      this.level = Math.max(this.floor, this.level - 0.125)
      this.blend = 0
    }
    this.tracing = false
    this.pressure = 0
  }

  private recover(idle: boolean) {
    if (this.level < 1 && this.pressure >= 14) {
      this.level = Math.min(1, this.level + 0.0625)
      this.pressure = 0
    }
    if (!this.available || this.tracing) {
      if (this.pressure >= 30) this.retry = 30
      return
    }
    // Reaching 60 fps with queued work is not evidence of extra capacity.
    // Back off after each failed return to avoid regular bursts of lag.
    this.spare = idle && this.pressure > 0 && this.level === 1 ? this.spare + 1 : 0
    if (this.spare >= this.retry) {
      this.tracing = true
      // Judge this attempt only on windows rendered with the tracer.
      this.pressure = 0
      this.spare = 0
      this.retry = Math.min(240, 2 * this.retry)
    }
  }

  observe(fps: number, target = 60, idle = false) {
    const relative = (fps * 60) / target
    if (relative < this.threshold) this.pressure = Math.min(0, this.pressure) - 1
    else if (relative >= 58) this.pressure = Math.max(0, this.pressure) + 1
    else this.pressure = 0
    const old = this.level
    if (this.pressure <= -2) this.reduce()
    this.recover(idle)
    return old !== this.level
  }
}
