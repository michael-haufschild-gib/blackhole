import { FLIGHT_STEP, MAX_RATE } from '../flight/descent.ts'
import { basis, clamp, scaled, smooth } from '../flight/geometry.ts'
import { contactStrength, duration, Inspiral, sections, uniformFloats } from './inspiral.ts'

export const streamVertices = 2 * (sections + 1)

// Light and wake below the core, one footprint per material sample.
// Each gets its periodic image on the other edge of the disk texture.
export const heatInstances = 2 * (sections + 3)

// Each sheet covers all 129 spine stations with a triangle strip.
// The four vertices following the two photosphere quads draw one
// parcel of expanding gas. Steer clear of both until there's a wake.
export const vaporStart = streamVertices + 8
// Draw the same streams and cells on the far side of the scene
// before composing the disk, so the integrated gas can obscure them.
export const rearStart = vaporStart + 4
export const streamCount = (data: Float32Array) => data[20] > 4 ? 28 : 0
export function vaporCount(data: Float32Array) {
  if (data[26] <= 0.001) return 0
  return data[20] > 8 ? 672 : 96
}

// Keep drawing the connecting neck while its two lobes separate.
export function coreCount(data: Float32Array) {
  if (data[21] <= 0) return 0
  return data[20] > 46 ? 3 : 1
}

const warmFrames = 5
const trialRadius = 11
type Route = { touring: boolean; opening: boolean }

// Run the breakup at its close Tour framing before admitting an orbit.
// Zero visibility and zero transfer time keep the sky and disk unchanged.
// No clock or trajectory is shared with the eventual visitor.
class Rehearsal {
  readonly data = new Float32Array(uniformFloats)
  frames = 0
  private passed = false
  private quality = ''
  private hull = 0
  private tracing = false
  private rate = 1

  constructor() {
    // Aim at the disk even if a manual request arrives while looking
    // away. The real camera still draws the rest of the scene.
    const view = basis(0, 0.18, 0)
    this.data.set(scaled(view.front, -trialRadius), 4)
    this.data.set(view.right, 8)
    this.data.set(view.up, 12)
    this.data.set(view.front, 16)
    new Inspiral(0, 0).write(this.data, 57)
  }

  reset() {
    this.frames = 0
    this.passed = false
  }

  sample(f: Float32Array, quality: string, tracing: boolean, rate: number) {
    const aspect = f[7], height = f[15], hull = f[32]
    const resized = this.data[11] !== aspect || this.data[19] !== height
    if (resized || this.quality !== quality || this.hull !== hull || this.tracing !== tracing || this.rate !== rate) {
      this.reset()
    }
    if (this.passed) return
    this.quality = quality
    this.hull = hull
    this.tracing = tracing
    this.rate = rate
    this.frames++
    this.data[11] = aspect
    this.data[15] = Math.max(1.9, 6.8 / aspect) / trialRadius
    this.data[19] = height
    return this.data
  }

  observe(healthy: boolean) {
    // The first few submissions can still specialize a cold pipeline.
    this.passed = this.frames > warmFrames && healthy
    this.frames = 0
  }
}

export class Tides {
  private trial?: Rehearsal
  private enabled: boolean
  private first: number
  private due: number
  private requested = false
  private previous = -1
  private launched = -Infinity
  private start = -Infinity
  private stop = Infinity
  private windows = 0
  private threshold = 3
  private orbit?: Inspiral
  private data = new Float32Array(uniformFloats)

  constructor(compact: boolean, preview = false) {
    this.enabled = !compact
    this.first = preview ? 1.5 : 4.25
    this.due = this.first
  }

  // The renderer calls this when both pipelines are available.
  prepare() { this.trial = new Rehearsal() }

  warming(frame?: Float32Array) {
    return this.trial && frame === this.trial.data && this.trial.frames <= warmFrames
  }

  get ready() { return this.enabled && this.windows >= this.threshold }

  canPrepare(radius: number) {
    return this.requested || radius >= 17
  }

  get age() {
    return this.previous < this.stop ? this.previous - this.start : Infinity
  }

  get shock() {
    if (this.age >= duration) return 0
    return contactStrength(this.data) * this.data[3]
  }

  // Measure admission only. Once an orbit is underway the camera,
  // music and disk all follow it through the final impact.
  observe(fps: number, full: boolean, opening = false) {
    if (!this.enabled) return
    const healthy = fps >= 56 && full
    this.trial?.observe(healthy)
    if (healthy) {
      // Start testing after a healthy half second on Tour. Never
      // shorten the recovery window after a slowdown.
      if (opening && this.threshold === 3) this.threshold = 1
      this.windows++
    } else {
      if (this.ready) this.threshold = 30
      this.windows = 0
    }
  }

  reset() {
    this.trial?.reset()
    this.requested = false
    this.orbit = undefined
    this.previous = -1
    this.start = -Infinity
    this.stop = Infinity
    this.due = this.first
  }

  respawn() {
    if (!this.enabled) return false
    this.stop = Math.min(this.stop, this.previous)
    this.requested = true
    this.due = this.previous + (this.previous - this.start < duration ? 0.3 : 0)
    return true
  }

  private eligible(f: Float32Array, route?: Route) {
    if (route?.touring && !route.opening) return false
    if (route?.opening && this.start === -Infinity && !this.requested) this.due = 0
    if (f[23] < this.due || !this.ready) return false
    // Only automatic entries require a wide view. Once in flight,
    // the visitor stays on its trajectory at every camera distance.
    if (this.requested) return true
    const radius = Math.hypot(f[0], f[1], f[2])
    const aim = -(f[0] * f[12] + f[1] * f[13] + f[2] * f[14]) / radius
    return this.canPrepare(radius) && aim >= 0.94 && f[21] <= 0.05
  }

  private launch(f: Float32Array, opening = false) {
    const radius = Math.hypot(f[0], f[1], f[2])
    this.requested = false
    this.stop = Infinity
    this.data[1] = Math.atan2(f[0], f[2])
    this.data[2] = Math.asin(clamp(f[1] / radius, -1, 1))
    this.orbit = new Inspiral(this.data[1], this.data[2], f, opening)
    // Mark when the standard approach begins. Wider fields of view
    // can see the preceding arc too, with the same uninterrupted clock.
    this.launched = f[23]
    this.start = this.launched + this.orbit.lead
    this.due = this.start + duration + 62 + 23 * Math.sin(0.37 * this.start)
  }

  event(f: Float32Array, quality: string, route?: Route, tracing = false, rate = 1) {
    if (!this.enabled) return
    const now = f[23]
    if (now < this.previous) this.reset()
    const dt = Math.min(FLIGHT_STEP * MAX_RATE, Math.max(0, now - this.previous))
    this.previous = now
    // A quality change can veto the next visit, never this one.
    if (quality !== 'Performance' && this.eligible(f, route)) {
      const test = this.trial?.sample(f, quality, tracing, rate)
      if (test) return test
      this.launch(f, route?.opening)
    }
    this.trial?.reset()
    const t = now - this.start
    const fade = clamp((this.stop - now) / 0.28 + 1, 0, 1)
    if (t >= duration || fade === 0) return
    const elapsed = now - this.launched
    this.data[0] = elapsed
    this.data[3] = smooth(clamp((elapsed - 0.12) / 1.1, 0, 1)) * smooth(fade)
    this.data.set(f.subarray(0, 16), 4)
    this.data[7] = dt
    this.orbit?.write(this.data, t)
    return this.data
  }
}
