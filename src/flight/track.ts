import { clamp } from './geometry.ts'

type Point = [seconds: number, value: number]

// Solve a quintic Hermite segment using velocity and acceleration
// shared with both neighbours. Distances, log focal length and roll
// can then pass through a key without a kick to the camera.
function segment(a: Point, b: Point, v0: number, v1: number, k0: number, k1: number) {
  const span = b[0] - a[0]
  const d = b[1] - a[1]
  const p = span * v0, q = span * v1
  const r = 0.5 * span * span * k0, s = 0.5 * span * span * k1
  const c = 10*d - 6*p - 4*q - 3*r + s
  const e = -15*d + 8*p + 7*q + 3*r - 2*s
  const f = 6*d - 3*(p+q) - r + s
  return (time: number) => {
    const t = clamp((time - a[0]) / span, 0, 1)
    return a[1] + t * (p + t * (r + t * (c + t * (e + t * f))))
  }
}

export function track(...points: Point[]) {
  const slope = (i: number) => (points[i + 1][1] - points[i][1]) / (points[i + 1][0] - points[i][0])
  const v = [0], k = [0]
  for (let i = 1; i < points.length - 1; i++) {
    const a = slope(i - 1), b = slope(i)
    // Match the slower side at a bend. A hold has zero acceleration
    // at both ends so the path stays still for the entire interval.
    v.push(a*b > 0 ? 2*a*b / (a + b) : 0)
    k.push(a*b === 0 ? 0 : 2*(b - a)/(points[i + 1][0] - points[i - 1][0]))
  }
  v.push(0)
  k.push(0)
  const spans = points.slice(1).map((b, i) => segment(points[i], b, v[i], v[i + 1], k[i], k[i + 1]))
  return (time: number) => {
    if (time <= points[0][0]) return points[0][1]
    for (let i = 0; i < spans.length; i++) {
      if (time < points[i + 1][0]) return spans[i](time)
    }
    return points.at(-1)![1]
  }
}
