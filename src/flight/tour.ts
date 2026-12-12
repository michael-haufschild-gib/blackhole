import { clamp, ease, ORBIT_R, smooth } from './geometry.ts'

export const TOUR_DURATION = 144

// Cubic Hermite tracks with a shared velocity at each waypoint. The
// harmonic mean keeps the camera moving through a waypoint, but stops it
// at a reversal so e.g. the descent cannot overshoot into the midplane.
function track(...points: [seconds: number, value: number][]) {
  const slope = (i: number) => (points[i + 1][1] - points[i][1]) / (points[i + 1][0] - points[i][0])
  const tangents = points.map((_, i) => {
    if (!i || i === points.length - 1) return 0
    const a = slope(i - 1), b = slope(i)
    return a * b > 0 ? (2 * a * b) / (a + b) : 0
  })
  return (t: number) => {
    let i = 0
    while (i < points.length - 2 && t > points[i + 1][0]) i++
    const [start, a] = points[i]
    const [end, b] = points[i + 1]
    const span = end - start
    const u = clamp((t - start) / span, 0, 1)
    const v = 1 - u
    return ease(a, b, u * u * (1 + 2 * v)) + span * u * v * (v * tangents[i] - u * tangents[i + 1])
  }
}

// The camera climbs above the disk, runs alongside the gas, turns back
// toward the inner rim, then crosses below the disk beyond the dense gas.
// Distance is measured in Schwarzschild radii. Angles are in radians.
const radius = track(
  [2, ORBIT_R], [15, 32], [24, 20], [30, 12.2], [39, 8.6], [51, 7.45],
  [60, 9.1], [76, 4.85], [84, 5.6], [100, 11.4], [118, 26], [139, ORBIT_R],
)
const elevation = track([3, 0], [15, 0.54], [24, 0.16], [31, 0], [108, 0], [121, -0.48], [140, 0])
const height = track(
  [24, 0.62], [33, 0.36], [41, 0.213], [53, 0.78], [62, 0.224], [68, 0.32],
  [75, 0.164], [83, 0.71], [91, 0.28], [100, 0.42], [108, 0.77],
)
const pan = track(
  [35, 0], [41, -0.057], [54, -1.15], [60, -0.96], [71, 0], [76, -0.07],
  [88, 0.632], [93, 0.535], [105, 0],
)
const lift = track(
  [36, 0], [43, 0.023], [54, 0.061], [61, 0.012], [70, -0.023], [77, -0.042],
  [83, 0.076], [92, 0.018], [103, 0],
)
const bank = track(
  [2, -0.19], [17, 0.095], [30, -0.265], [40, -0.14], [52, 0.125], [64, -0.206],
  [74, -0.39], [88, 0.31], [104, -0.058], [117, -0.31], [129, 0.04], [140, -0.19],
)
// Speed relative to the local rest frame, in units of c. Let the ship
// build speed into the closest pass and coast out on the opposite side.
const speed = track(
  [22, 0.48], [31, 0.35], [44, 0.57], [55, 0.39], [64, 0.54],
  [76, 0.71], [89, 0.51], [98, 0.39], [108, 0.48],
)

// Run the mount, clock, orbital speed and look direction through the same
// two long transitions. The mode label can switch without changing a ray.
export function tourPath(t: number, inclination: number) {
  const orbit = 1 - clamp((t - 22) / 16, 0, 1) + clamp((t - 92) / 16, 0, 1)
  const r = radius(t)
  const above = inclination + elevation(t)
  const follow = clamp((t - 25) / 6, 0, 1) - clamp((t - 101) / 7, 0, 1)
  return {
    orbit,
    radius: r,
    elevation: ease(above, Math.atan2(height(t), r), smooth(follow)),
    speed: speed(t),
    offset: pan(t),
    aim: lift(t),
    bank: bank(t),
    finished: t >= TOUR_DURATION,
  }
}

// Local chase camera. Travel in log distance so a close pass reveals the
// rotating pods at a steady apparent rate. A change of course leads the
// flight path, rather than snapping the ship to the next tracking point.
function dolly(...keys: [seconds: number, hullRadii: number][]) {
  const range = track(...keys.map(([t, distance]) => [t, Math.log(distance)] as [number, number]))
  return (t: number) => Math.exp(range(t))
}

const distance = dolly(
  [0, 15], [7, 152], [13, 334], [24, 161], [36, 230], [45, 167],
  [57, 29], [61, 33], [72, 220], [79, 153], [89, 67], [104, 217],
  [117, 306], [129, 23], [141, 196],
)
const across = track(
  [0, -0.53], [9, -0.24], [19, 0.34], [29, 0.17], [41, -0.14], [53, 0.36],
  [57, 0.26], [67, -0.32], [75, -0.12], [86, 0.34], [98, -0.19],
  [108, -0.39], [121, 0.36], [129, 0.06], [140, -0.44],
)
const vertical = track(
  [0, 0.23], [11, -0.255], [19, -0.075], [31, -0.36], [41, -0.28],
  [50, 0.05], [56, 0.23], [66, -0.23], [76, -0.36], [84, 0.11],
  [93, -0.22], [104, -0.34], [116, 0.13], [128, -0.17], [139, -0.31],
)
const heading = track(
  [0, -0.96], [9, 0.17], [22, -0.25], [36, 0.16], [52, 0.48], [58, -0.89],
  [69, -0.29], [82, 0.45], [95, -0.5], [112, 0.03], [126, 0.62], [132, -0.88], [141, 0],
)

export function tourFraming(t: number) {
  return { x: across(t), y: vertical(t), distance: distance(t), yaw: heading(t) }
}
