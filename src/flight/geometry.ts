export type Vec = [number, number, number]

const { sin, cos } = Math
export const ORBIT_R = 19.65
export const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v))
export const ease = (a: number, b: number, t: number) => a + (b - a) * t
export const arc = (x: number) => Math.atan2(sin(x), cos(x))
export const damp = (k: number, dt: number) => 1 - Math.exp(-k * dt)
export const smooth = (t: number) => t * t * (3 - 2 * t)
export const ramp = (a: number, b: number, t: number) => smooth(clamp((t - a) / (b - a), 0, 1))
export const scaled = (a: Vec, n: number): Vec => [a[0] * n, a[1] * n, a[2] * n]
export const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
export const sum = (a: Vec, b: Vec): Vec => [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
export const zero = (): Vec => [0, 0, 0]

// Join two limits with a quadratic over the given width on either
// side of their intersection. Both slopes match at the endpoints.
export function smoothMax(a: number, b: number, width: number) {
  const overlap = Math.max(0, 1 - Math.abs(a - b) / width)
  return Math.max(a, b) + 0.25 * width * overlap * overlap
}

// Integral of a smoothstep from zero to one over a given duration.
// Beyond the ramp, travel continues at unit speed.
export function integratedRamp(t: number, duration: number) {
  if (t >= duration) return t - 0.5 * duration
  const u = Math.max(0, t / duration)
  return duration * u*u*u * (1 - 0.5*u)
}

export function basis(yaw: number, pitch: number, roll: number) {
  const horizontal: Vec = [cos(yaw), 0, -sin(yaw)]
  const up: Vec = [-sin(yaw) * sin(pitch), cos(pitch), -cos(yaw) * sin(pitch)]
  return {
    front: [-sin(yaw) * cos(pitch), -sin(pitch), -cos(yaw) * cos(pitch)] as Vec,
    right: sum(scaled(horizontal, cos(roll)), scaled(up, sin(roll))),
    up: sum(scaled(horizontal, -sin(roll)), scaled(up, cos(roll))),
  }
}

// Apply a lens offset *in camera space*. Adding it to world yaw would
// shorten its horizontal projection as the observer climbs over the pole.
export function offsetBasis(yaw: number, pitch: number, pan: number, lift: number, roll: number) {
  const base = basis(yaw, pitch, 0)
  const local = basis(pan, lift, roll)
  function world([x, y, z]: Vec) {
    return sum(sum(scaled(base.right, x), scaled(base.up, y)), scaled(base.front, -z))
  }
  return { right: world(local.right), up: world(local.up), front: world(local.front) }
}
