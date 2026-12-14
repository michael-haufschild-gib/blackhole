import { CRITICAL_B } from '../geodesics.ts'
import type { Controls } from '../flight.ts'
import { clamp, damp, dot, scaled, sum, type Vec } from './geometry.ts'

export const LIGHT_SPEED = 4
export const LIMIT = 2.08
export const criticalAngle = (r: number) => Math.asin((CRITICAL_B * Math.sqrt(1 - 1 / r)) / r)
const limitAngle = criticalAngle(LIMIT)
const cone = Math.tan(limitAngle)

const clearance = (aspect: number) => Math.tan(limitAngle + 0.13) / Math.hypot(1, aspect)

// Reserve at least 0.12 rad of escaping light in a corner, even when
// looking straight inward. Widen with the projected radius of the
// capture cone so the view never pulls away from the approaching limb.
export function escapeLight(angle: number, aspect: number, portrait: number) {
  const extra = Math.max(0, clearance(aspect) - 0.49 * portrait)
  const width = Math.max(0, Math.tan(angle) - 0.26)
  return extra * width / (cone - 0.26)
}

function scale(aspect: number, wide: boolean, distance: number) {
  const far = clamp((distance - 18) / 24, 0, 1)
  const aspectScale = Math.max(1, 0.68 / aspect) * (1 - far) + Math.max(0.36, 1 / aspect) * far
  return aspectScale * (wide ? 1.18 : 1)
}

// Keep the focal length picked up at the handoff. Changing lenses on a
// timer or with boost makes the black hole shrink on forward thrust.
// Open only with proximity, always more slowly than the shadow grows.
export class PilotLens {
  private angle: number
  private aperture: number
  private radius: number

  constructor(radius: number, aspect: number, wide: boolean, fov: number) {
    this.radius = radius
    this.angle = Math.tan(criticalAngle(radius))
    this.aperture = fov / scale(aspect, wide, radius)
  }

  project(angle: number, aspect: number, wide: boolean) {
    const start = this.aperture * scale(aspect, wide, this.radius)
    const width = Math.tan(angle)
    if (width < this.angle) {
      const far = Math.min(start, 0.36 * scale(aspect, wide, 0))
      return far + (start - far) * width / this.angle
    }
    const horizon = clearance(aspect) * (wide ? 1.18 : 1)
    const slope = (horizon - start) / Math.max(1e-6, cone - this.angle)
    return start + (width - this.angle) * clamp(slope, 0, 0.92 * start / this.angle)
  }
}

// Intersect the actual step with the inner sphere. At grazing incidence
// both endpoints can be outside it, especially with boost on a slow
// display. Release or reverse before crossing to stay on the exterior.
function crossing(eye: Vec, delta: Vec, thrust: Vec, forward: number) {
  if (forward <= 0 || dot(eye, thrust) >= 0) return
  const inward = -dot(eye, delta)
  if (inward <= 0) return
  const clearance = Math.max(0, dot(eye, eye) - LIMIT * LIMIT)
  const discriminant = inward * inward - dot(delta, delta) * clearance
  if (discriminant < 0) return
  const fraction = clearance / (inward + Math.sqrt(discriminant))
  if (fraction <= 1) return scaled(sum(eye, scaled(delta, fraction)), 1 / LIMIT)
}

export function accelerate(
  eye: Vec, velocity: Vec, front: Vec, power: number, dt: number, c: Controls,
) {
  const thrust = scaled(front, c.thrust)
  thrust[1] += c.rise
  const input = Math.hypot(...thrust)
  const speed = Math.min(0.985, power) * LIGHT_SPEED
  const reversing = dot(velocity, thrust) < 0
  const a = damp(reversing ? 18 : input ? 3.2 : 2.8, dt)
  const travel = sum(scaled(velocity, 1 - a), scaled(thrust, a * speed / Math.max(1, input)))
  const delta = scaled(travel, dt)
  const entry = crossing(eye, delta, thrust, c.thrust)
  if (entry) return { normal: entry, radius: LIMIT, motion: travel, enter: true }
  const point = sum(eye, delta)
  const r = Math.hypot(...point)
  const normal = scaled(point, 1 / r)
  const radius = clamp(r, LIMIT, 82)
  const radial = dot(travel, normal)
  const motion = radius === r ? travel : sum(travel, scaled(normal, -radial))
  return { normal, radius, motion, enter: false }
}
