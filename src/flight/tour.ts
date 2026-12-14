import { clamp, ease, integratedRamp, ramp, smooth } from './geometry.ts'
import { LIMIT } from './free.ts'
import { track } from './track.ts'

export const TOUR_LEAD_IN = 22
export const TOUR_DURATION = 118
export const ENCOUNTER = 60
export const HORIZON = TOUR_LEAD_IN + ENCOUNTER + TOUR_DURATION
export const SKIM_START = 15
export const SKIM_END = 54
export const INNER_RIM = 42
export const START_RADIUS = 48
export const START_INCLINE = 0.047

// Easing the speed at both ends keeps the encounter exactly eighteen bars long.
function watch(seconds: number) {
  const rise = 1.5, release = 9, rate = 0.94
  const end = ENCOUNTER / rate + 0.5 * (rise + release)
  if (seconds >= end) return ENCOUNTER
  return rate * (integratedRamp(seconds, rise) - integratedRamp(seconds - end + release, release))
}

export class Director {
  elapsed = 0
  position = -TOUR_LEAD_IN
  private start = Infinity

  get opening() { return this.elapsed < 2.5 }

  // Both routes share a pickup bar. Skip the optional eighteen
  // bars only when the opening ends without an admitted star.
  get score() {
    const cue = this.opening || this.start < Infinity ? this.elapsed : this.elapsed + ENCOUNTER
    return { elapsed: this.elapsed, cue }
  }

  // Begin the change of focal length while the camera is still
  // facing the whole disk. A late switch rushes the hull close-up,
  // especially in portrait or with the wider lens.
  get framing() { return 1 - ramp(-14, 1, this.position) }

  // Both tracks approach the same close-up. Use the lens of the shot
  // we are joining, including when the vessel takes the direct route.
  lensRadius(r: number) { return this.position < 0 ? alongside(this.position) : r }

  // Leave room across the disk for the outer arm and above it for
  // the magnified rear image. Ease the margin away as we meet the
  // hull. Round the join over 1.6 Rs to keep zoom speed continuous.
  survey(aperture: number, r: number, aspect: number, wide: boolean) {
    const extent = Math.max(3.74 + 0.247*r, aspect*(2.34 + 0.137*r)) * (wide ? 1.12 : 1)
    const delta = extent - r*aspect*aperture
    const pad = Math.max(0, delta) + 0.4 * Math.max(0, 1 - Math.abs(delta)/1.6) ** 2
    const reveal = 0.021 * ramp(47.2, 43.5, r) * ramp(28, 41, r)
    return aperture * (1 + reveal) + this.framing * ramp(44, 26, r) * pad / (r*aspect)
  }

  advance(dt: number, age: number) {
    // The first update can still carry the previous flight's star.
    if (this.elapsed > 0 && this.opening && Number.isFinite(age)) this.start = Math.min(this.start, this.elapsed)
    this.elapsed += dt
    const spent = watch(this.elapsed - this.start)
    // Snap the endpoint within a nanosecond. Thousands of 1/30 s
    // steps can otherwise leave the last pose one display frame late.
    const t = this.elapsed - spent - TOUR_LEAD_IN
    this.position = t >= TOUR_DURATION - 1e-9 ? TOUR_DURATION : t
    return tourPath(this.position, spent)
  }
}

// The direct path and the path alongside the star share position,
// velocity and acceleration by the time the camera meets the ship.
const surface = 10.65
const radius = track(
  [-25, 50.92], [-TOUR_LEAD_IN, START_RADIUS], [-16, 40.5], [-10, 27.5], [-6, 17.4],
  [-3.6, 12.7], [-1.6, 10.84], [0, surface], [5, 10.1], [10, 9.39], [SKIM_START, 8.8],
  [23, 7.93], [33, 6.16], [INNER_RIM, 4.85], [SKIM_END, 4.45],
  [68, 4.04], [82, 3.66], [98, 3.21], [108, 2.91], [113, 2.68], [115.5, 2.506], [TOUR_DURATION, LIMIT],
)
const alongside = track(
  [-TOUR_LEAD_IN, 11.55], [-16, 11.21], [-10, 11.03], [-4, 10.92],
  [-1.6, 10.84], [0, surface], [5, 10.1],
)
const approach = track(
  [-3, -0.07], [0, 0], [4, 0.098], [8, 0.205], [13, 0.405], [17, 0.603], [21, 0.682],
  [30, 0.756], [41, 0.875], [50, 0.955], [59, 1],
)
const elevation = track(
  [-TOUR_LEAD_IN, 0.147], [-14, 0.189], [-8, 0.207], [-5, 0.19], [0, 0.115], [5, 0.042],
  [SKIM_END, 0.043], [73, 0.137], [98, 0.173], [TOUR_DURATION, 0.231],
)
const height = track(
  [-1, 1.43], [3.2, 0.48], [7, 0.262], [15, 0.192], [26, 0.46], [36, 0.152],
  [46, 0.169], [SKIM_END, 0.26], [72, 0.55],
)
const pan = track(
  [4, 0], [15, -0.042], [27, -0.063], [42, -0.062], [54, -0.055], [69, 0],
)
const lift = track(
  [4, -0.043], [16, -0.017], [26, -0.026], [42, -0.146], [56, -0.161], [69, 0],
)
const bank = track(
  [-5.5, 0], [1, -0.136], [8, -0.12], [17, -0.18], [29, -0.28], [42, -0.391], [55, -0.187],
  [70, -0.148], [91, -0.425], [103, -0.31], [TOUR_DURATION, 0],
)
const dip = track([67, 0], [88, 0.082], [108, 0.182], [113, 0.24], [TOUR_DURATION, 0])
const speed = track(
  [0, 0.28], [8, 0.39], [19, 0.51], [42, 0.69], [SKIM_END, 0.68], [78, 0.64],
)

export function tourPath(t: number, encounter = 0) {
  const progress = approach(encounter)
  const r = t < 0 ? ease(radius(t), alongside(t), progress) : radius(t)
  // Let the shearing surface crest the bright inner disk on its first
  // approach, then climb above the crest to see the gas land.
  const sightline = -0.024 * progress * (1 - ramp(22, 58, encounter)) * (1 - ramp(-14, -4, t))
  const follow = ramp(-1.7, 4.8, t) - ramp(56, 77, t)
  const skim = clamp((t + 5) / (SKIM_START + 5), 0, 1)
  const arc = clamp((t - SKIM_END) / 29, 0, 1)
  const plunge = ramp(SKIM_END, 113, t)
  return {
    orbit: 1 - skim + arc,
    rate: 1 - 0.76 * smooth(skim) - 0.042 * plunge,
    overview: 1 - ramp(-8, 1, t),
    capture: smooth(arc) * bearing(t),
    dip: dip(t),
    align: clamp((t - 51) / 31, 0, 1),
    plunge,
    radius: r,
    elevation: ease(elevation(t) + sightline, Math.atan2(height(t), r), follow),
    speed: speed(t),
    sweep: 0.185 * ramp(19, 46, r),
    offset: pan(t),
    aim: lift(t),
    bank: bank(t),
    finished: t >= TOUR_DURATION,
  }
}

// Cross the rotating shadow to the east of the inward radial. At
// the last orbital radius this keeps the optical axis well inside
// the contour for the full range of spins, including the polar view.
export const SHADOW_BEARING = -0.29
const bearing = track(
  [SKIM_END, -0.62], [75, -0.396], [94, -0.42], [110, -0.36], [TOUR_DURATION, SHADOW_BEARING],
)
const aperture = track(
  [66, 0.818], [76, 0.837], [91, 0.92], [104, 1.005],
  [109, 0.995], [113, 0.872], [116, 0.699], [TOUR_DURATION, 0.617],
)

// Work in diagonal field of view. A contained horizontal frame isn't
// sufficient in portrait, where light can escape at the very top.
export function spiralLens(t: number, aspect: number, wide: boolean) {
  const width = wide ? 1.142 - 0.102 * ramp(90, TOUR_DURATION, t) : 1
  // An ultrawide diagonal runs close to the equator. Keep both
  // edges inside the dimmest part of the rotating shadow on entry.
  const diagonal = Math.hypot(1, aspect)
  const span = Math.max(diagonal, 1.13 * aspect)
  return aperture(t) * width / ease(diagonal, span, ramp(91, 114, t))
}

// Travel in log distance so the rotating pods move through the shot
// at a steady apparent rate even when the camera comes in very close.
function dolly(...keys: [number, number][]) {
  const log = track(...keys.map(([t, d]) => [t, Math.log(d)] as [number, number]))
  return (t: number) => Math.exp(log(t))
}

const range = dolly(
  [-TOUR_LEAD_IN, 286], [-16, 232], [-10, 100], [-5, 35], [0, 16.0], [5.5, 40], [11, 151],
  [16, 238], [27, 190], [42, 156], [58, 106], [79, 55], [92, 38], [104, 21], [111, 28], [115, 49], [TOUR_DURATION, 79],
)
const across = track(
  [-TOUR_LEAD_IN, -0.58], [-12, -0.53], [0, -0.46], [7, -0.265], [15, -0.14],
  [26, -0.09], [42, -0.12], [54, -0.07], [79, 0.13], [100, 0.03], [TOUR_DURATION, 0],
)
const vertical = track(
  [-TOUR_LEAD_IN, -0.49], [-13, -0.36], [0, 0.17], [9, -0.19], [15, -0.31],
  [42, -0.36], [58, -0.265], [89, -0.389], [TOUR_DURATION, 0],
)
const heading = track(
  [-TOUR_LEAD_IN, -0.07], [-14, -0.17], [0, -0.91], [11, 0.17], [25, 0.09],
  [42, -0.29], [72, -0.49], [100, 0.14], [TOUR_DURATION, -0.21],
)

export function tourFraming(t: number) {
  return { x: across(t), y: vertical(t), distance: range(t), yaw: heading(t) }
}
