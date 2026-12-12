import { CRITICAL_B } from './geodesics.ts'
import { Chase } from './flight/chase.ts'
import { tourPath } from './flight/tour.ts'
import {
  arc,
  basis,
  clamp,
  damp,
  dot,
  ease,
  ORBIT_R,
  scaled,
  smooth,
  sum,
  zero,
  type Vec,
} from './flight/geometry.ts'

export type Mode = 'orbit' | 'free' | 'surf'
export type Camera = 'Chase' | 'Wide' | 'Pilot' | 'Flyby'
export type Controls = {
  thrust: number
  strafe: number
  rise: number
  boost: boolean
  yaw: number
  pitch: number
}

const { sin, cos, hypot } = Math
export const DEFAULT_DOPPLER = 0.45
const OUTER_ORBIT = 72
const ORBIT_INCLINE = 0.043
const SURF_R = 8.8
const SURF_HEIGHT = 0.236
const C = 4

// Apply a lens offset *in camera space*. Adding it to world yaw would
// shorten its horizontal projection as the observer climbs over the pole.
function offsetBasis(yaw: number, pitch: number, pan: number, lift: number, roll: number) {
  const base = basis(yaw, pitch, 0)
  const local = basis(pan, lift, roll)
  function world([x, y, z]: Vec) {
    return sum(sum(scaled(base.right, x), scaled(base.up, y)), scaled(base.front, -z))
  }
  return { right: world(local.right), up: world(local.up), front: world(local.front) }
}

export class Flight {
  mode: Mode = 'orbit'
  private view: Camera = 'Chase'
  private shotStart = 0
  get camera() {
    return this.view
  }
  set camera(value: Camera) {
    this.tourTime = undefined
    if (this.view !== value) {
      this.shotStart = this.time
      this.lockedAt = undefined
    }
    this.view = value
  }
  time = 0
  radius = ORBIT_R
  speed = Math.sqrt(0.5 / (ORBIT_R - 1))
  roll = -0.19
  boost = 0
  throttle = 0.22
  surf = 0
  private theta = 0
  private elevation = ORBIT_INCLINE
  private yaw = 0
  private pitch = ORBIT_INCLINE + 0.044
  private orbitR = ORBIT_R
  private orbitE = ORBIT_INCLINE
  private orbitDrag = 0
  private lockedAt: number | undefined = undefined
  private orbitPhase = 1
  private mountPhase = 1
  private bankOffset = 0
  private aspect = 16 / 9
  private trackingPhase = 1
  private surfSpeed = 0.48
  private surfHeight = SURF_HEIGHT
  private offset = 0
  private aim = 0
  private velocity = zero()
  private freeSpeed = 1
  private settling = 0
  private angleSpeed = 0
  private frameBuffer = new Float32Array(36)
  private chase = new Chase()
  private tourTime: number | undefined = undefined

  get touring() {
    return this.tourTime !== undefined
  }

  get position(): Vec {
    return scaled(basis(this.theta, this.elevation, 0).front, -this.radius)
  }

  // Quick rise, slower release. A warped clock changes the interval
  // between compression events while keeping sound and light in phase.
  get surge() {
    const t = this.time
    const phase = arc(0.566 * t + 0.59 * sin(0.218 * t) - 1.36)
    return Math.exp(-(phase * phase) * (phase < 0 ? 6.6 : 1.41))
  }

  reset() {
    Object.assign(this, new Flight())
  }

  // Shared by URL entry and recorded flights. Free flight releases the
  // lens immediately, before the first frame establishes the aspect.
  preset(name: string, aspect: number) {
    switch (name) {
      case 'tour':
        this.tour()
        break
      case 'flyby':
        this.flyby()
        break
      case 'grazing':
        this.grazing()
        break
      case 'edge':
        this.edgeOn()
        break
      case 'distant':
        this.distant()
        break
      case 'inclined':
        this.distant(0.463)
        break
      case 'orbit':
        this.reset()
        break
      case 'surf':
      case 'free':
        this.reset()
        this.aspect = aspect
        this.select(name)
        break
      case 'wide':
      case 'pilot':
        this.reset()
        this.camera = name === 'wide' ? 'Wide' : 'Pilot'
        break
      default:
        return false
    }
    return true
  }

  flyby() {
    this.reset()
    this.camera = 'Flyby'
  }

  tour() {
    this.reset()
    this.chase.depart()
    this.tourTime = 0
  }

  private direct(dt: number, c: Controls) {
    if (this.tourTime === undefined) return
    if (c.thrust || c.strafe || c.rise || c.boost || c.yaw || c.pitch) {
      this.tourTime = undefined
      return
    }
    const t = this.tourTime + dt
    const path = tourPath(t, ORBIT_INCLINE)
    this.guide(path.surf ? 'surf' : 'orbit')
    this.orbitR = path.radius
    this.orbitE = path.elevation
    this.surfHeight = path.surf ? path.height : SURF_HEIGHT
    this.offset = path.offset
    this.aim = path.aim
    this.tourTime = path.finished ? undefined : t
  }

  // Look along the orbital flow, high enough to see the pressure fronts
  // pass underneath. Start with a settled manual lens and no thrust.
  grazing() {
    this.reset()
    this.mode = 'free'
    this.orbitPhase = this.trackingPhase = this.mountPhase = 0
    this.roll = this.speed = this.throttle = 0
    this.radius = 7.6
    this.elevation = 0.103
    this.yaw = this.offset = 1.245
    this.pitch = this.aim = 0.052
  }

  edgeOn() {
    this.reset()
    this.elevation = this.orbitE = 0
    this.pitch = 0.044
  }

  distant(incline = 0.092) {
    this.reset()
    this.radius = this.orbitR = OUTER_ORBIT
    this.speed = Math.sqrt(0.5 / (OUTER_ORBIT - 1))
    this.elevation = this.orbitE = incline
    this.pitch = incline + 0.044
  }

  select(mode: Mode) {
    this.tourTime = undefined
    this.guide(mode)
  }

  private guide(mode: Mode) {
    if (mode === this.mode) return
    if (mode === 'free' && this.mountPhase > 0) this.releaseMount()
    this.mode = mode
    this.settling = 1
    this.orbitDrag = 0
    if (mode === 'free') {
      this.velocity = zero()
      this.aim = this.pitch
      this.offset = this.yaw
    } else {
      this.orbitR = mode === 'surf' ? SURF_R : ORBIT_R
      this.orbitE = mode === 'orbit' ? ORBIT_INCLINE : Math.atan2(this.surfHeight, SURF_R)
      this.aim = 0
      this.offset = 0
    }
  }

  // The tracking mount points at the limb, which can be over a radian
  // from the center. Transfer its real pose to manual controls before
  // releasing it. The lens and chase distance still ease independently.
  private releaseMount() {
    const { axes, pos } = this.cameraView(this.aspect)
    this.elevation = Math.asin(clamp(pos[1] / this.radius, -1, 1))
    this.yaw = Math.atan2(-axes.front[0], -axes.front[2])
    this.pitch = Math.asin(clamp(-axes.front[1], -1, 1))
    const level = basis(this.yaw, this.pitch, 0)
    this.bankOffset = arc(Math.atan2(dot(level.up, axes.right), dot(level.up, axes.up)) - this.roll)
    this.mountPhase = 0
  }

  drag(dx: number, dy: number) {
    if (!dx && !dy) return
    this.tourTime = undefined
    this.chase.steer(dx, dy)
    if (this.mode === 'orbit') {
      this.lockedAt ??= this.time
      this.orbitDrag -= dx
      this.orbitE = clamp(this.orbitE + dy, -1.52, 1.52)
    } else {
      this.offset -= dx
      this.aim = clamp(this.aim + dy, -1.48, 1.36)
    }
  }

  zoom(delta: number) {
    if (!delta) return
    this.tourTime = undefined
    const factor = Math.exp(clamp(delta, -0.6, 0.6))
    if (this.mode === 'free') this.freeSpeed = clamp(this.freeSpeed / factor, 0.2, 2)
    else if (this.mode === 'surf') this.orbitR = clamp(this.orbitR * factor, 4.45, 13.2)
    else this.orbitR = clamp(this.orbitR * factor, 2.08, OUTER_ORBIT)
  }

  private free(dt: number, c: Controls) {
    const axes = basis(this.yaw, this.pitch, 0)
    const thrust = sum(scaled(axes.front, c.thrust), scaled(axes.right, c.strafe))
    thrust[1] += c.rise
    const input = Math.min(1, hypot(...thrust))
    const speed = ease(0.51 * this.freeSpeed, 0.985, this.boost)
    const dir = scaled(thrust, (Math.min(0.985, speed) * C) / Math.max(1, hypot(...thrust)))
    const a = damp(input ? 3.2 : 2.8, dt)
    this.velocity = sum(scaled(this.velocity, 1 - a), scaled(dir, a))
    // Inertial assist damps velocity after release. A radial exclusion sphere
    // keeps the observer within the exterior domain of the transfer atlas.
    const pos = sum(this.position, scaled(this.velocity, dt))
    const r = hypot(...pos)
    const unit = scaled(pos, 1 / r)
    this.radius = clamp(r, 2.08, 82)
    if (this.radius !== r) {
      this.velocity = sum(this.velocity, scaled(unit, -dot(this.velocity, unit)))
    }
    this.theta += arc(Math.atan2(pos[0], pos[2]) - this.theta)
    this.elevation = Math.asin(clamp(unit[1], -1, 1))
    this.yaw += arc(this.offset - this.yaw) * damp(13, dt)
    this.pitch = ease(this.pitch, this.aim, damp(13, dt))
    this.speed = hypot(...this.velocity) / C
  }

  private guided(dt: number, c: Controls, orbitStep: number) {
    const surf = this.mode === 'surf'
    if (surf) {
      this.orbitR = clamp(this.orbitR + dt * c.strafe * 2.1, 4.45, 13.2)
      this.surfSpeed = clamp(this.surfSpeed + dt * c.thrust * 0.4, 0.12, 0.8)
      this.surfHeight = clamp(this.surfHeight + dt * c.rise * 0.48, 0.085, 1.7)
      this.orbitE = Math.atan2(this.surfHeight, this.orbitR)
    } else {
      this.zoom(-dt * c.thrust * (0.56 + this.boost * 0.5))
      this.orbitE = clamp(this.orbitE + dt * c.rise * 0.53, -1.52, 1.52)
      this.orbitDrag += c.strafe * dt * 0.68
    }

    const turn = this.orbitDrag * damp(22, dt)
    this.orbitDrag -= turn
    const stiffness = ease(6.2, 1.2, this.settling)
    this.radius = ease(this.radius, this.orbitR, damp(stiffness, dt))
    this.elevation = ease(
      this.elevation,
      this.orbitE,
      damp(surf ? stiffness * 0.9 : ease(22, 1.2, this.settling), dt),
    )
    const targetSpeed = surf ? this.surfSpeed : Math.sqrt(0.5 / (this.radius - 1))
    this.speed = ease(this.speed, ease(targetSpeed, 0.965, this.boost), damp(3, dt))
    this.angleSpeed = (C * this.speed * Math.sqrt(1 - 1 / this.radius)) / this.radius
    this.theta += this.angleSpeed * orbitStep + turn
    const glide = 1 - this.settling * this.settling
    // Keep looking along the approaching limb as its angular radius grows.
    const arcRadius = Math.asin((CRITICAL_B * Math.sqrt(1 - 1 / this.radius)) / this.radius)
    const shoulder = Math.max(0.115, arcRadius - 0.067) - 0.022 * sin(this.time * 0.35)
    const yaw = this.theta + (surf ? -shoulder * glide + this.offset : 0)
    const pitch = this.elevation + (surf ? -0.043 + this.aim + 0.007 * sin(this.time * 0.7) : 0.044)
    // In orbit the eye and view rotate as a single rigid body. Retain
    // easing when initially returning to orbit from an arbitrary heading.
    const steer = !surf && this.settling === 0 ? 1 : damp(ease(14, 1.5, this.settling), dt)
    this.yaw += arc(yaw - this.yaw) * steer
    this.pitch = ease(this.pitch, pitch, steer)
  }

  update(dt: number, c: Controls) {
    if (!dt) return
    this.direct(dt, c)
    // Keep controls in real time. Reduce the time compression of both
    // the Keplerian flow and the ship's orbit as the camera descends.
    const orbitStep = dt * (1 - 0.76 * this.surf)
    this.time += orbitStep
    this.chase.advance(dt)
    this.settling = Math.max(0, this.settling - dt * 0.5)
    this.orbitPhase = clamp(this.orbitPhase + (this.mode === 'orbit' ? dt : -dt), 0, 1)
    this.mountPhase = clamp(this.mountPhase + (this.mode === 'orbit' ? dt : -dt), 0, 1)
    this.bankOffset *= Math.exp(-3.5 * dt)
    this.trackingPhase = clamp(this.trackingPhase + (this.mode === 'free' ? -dt : dt), 0, 1)
    this.boost = ease(this.boost, Number(c.boost), damp(4, dt))
    this.surf = ease(this.surf, Number(this.mode === 'surf'), damp(2.5, dt))
    this.drag(c.yaw * dt * 1.25, c.pitch * dt)
    if (this.mode === 'free') this.free(dt, c)
    else this.guided(dt, c, orbitStep)
    this.throttle = ease(this.throttle, Math.min(1, this.speed * 1.4), damp(4, dt))
    const tilt =
      this.mode === 'orbit' ? -0.19 : this.mode === 'surf' ? -0.155 + 0.043 * sin(this.time * 0.58) : 0
    const bank = this.mode === 'orbit' ? 0 : c.strafe * 0.12
    this.roll = ease(this.roll, tilt + bank, damp(4, dt))
  }

  private cameraView(aspect: number) {
    // Ease the lens, camera angles and ship placement together over one
    // second. Reversing modes mid-shot resumes at the current composition.
    const orbit = smooth(this.orbitPhase)
    const mount = smooth(this.mountPhase)
    const wide = this.camera === 'Wide'
    const portrait = Math.max(1, 0.68 / aspect)
    const range = Math.max(0, 1 - this.radius / ORBIT_R)
    // Keep a grazing view of the critical curve as its angular radius
    // grows beyond the field of view. Leave free flight fully manual.
    const angularRadius = Math.asin((CRITICAL_B * Math.sqrt(1 - 1 / this.radius)) / this.radius)
    const near = clamp((angularRadius - 0.28) / 0.42, 0, 1)
    const limb = (angularRadius - 0.12 + 0.198 * smooth(near)) * smooth(near)
    const pull = 0.5 - 0.5 * cos((this.lockedAt ?? this.time) * 0.117)
    // Ease the off-axis chase shot back to the center as the whole
    // disk comes into view. The framing stays fixed during a drag.
    const retreat = clamp((this.radius - 23) / 48, 0, 1)
    const distant = smooth(retreat)
    const narrow = clamp((1.42 - aspect) / 0.5, 0, 1)
    // Keep the focal length coupled to the actual approach, even while
    // transitioning from orbit. Wide and free flight retain their own lenses.
    // On approach widen the manual lens so some escaping rays stay
    // in the corners. Leave heading entirely under the pilot's control.
    const approach = smooth(clamp((5.72 - this.radius) / 3.6, 0, 1))
    const clearance = 1 + 0.41 * smooth(clamp((1.46 - aspect) / 0.34, 0, 1))
    const aperture = ease(portrait, Math.max(portrait, clearance), approach)
    const manual = (0.359 + 0.15 * range + 0.49 * approach + 0.085 * this.boost) * aperture
    const lens =
      (0.144 + (0.069 + 0.031 * pull) * orbit * (1 - distant) + 0.267 * range ** 1.78 + 0.04 * this.boost) *
      Math.max(1, ease(0.675, 0.792, orbit) / aspect)
    const tracking = smooth(this.trackingPhase)
    let fov = wide ? 1.17 * (manual + 0.081 * this.surf * portrait) : ease(manual, lens, tracking)
    if (!wide) fov *= 1 - 0.079 * this.surf
    let pos = this.position
    const roll = this.roll + this.bankOffset
    let axes = basis(this.yaw, this.pitch, roll)
    if (mount > 0 && (this.camera === 'Chase' || this.camera === 'Pilot')) {
      // Leave room for the shadow's retrograde side in portrait. The
      // mount stays fixed when a slider or Auto changes the optics.
      const offset = ease(0.046 - 0.007 * pull, -0.023, narrow)
      const pan = (offset * (1 - distant) * (1 - smooth(near)) + limb) * mount
      const lift = ease(ease(-0.048, -0.073, narrow), -0.032, distant) * mount + pan * sin(roll)
      axes = offsetBasis(this.yaw, this.pitch, pan * cos(roll), lift, roll)
    }
    if (wide && limb > 0 && mount > 0) {
      axes = offsetBasis(this.yaw, this.pitch, limb * mount, 0, roll)
    }
    if (this.camera === 'Flyby') {
      // A long lens at a shallow angle tracks the junction of the direct
      // and lensed images. Sweep through the field without moving the HUD.
      const elapsed = (this.lockedAt ?? this.time) - this.shotStart
      const drift = sin(0.14 * elapsed)
      const swing = 0.5 - 0.5 * cos(0.17 * elapsed)
      const tilt = roll + mount * (-0.119 + 0.055 * drift)
      const separation = Math.min(aspect * 0.99, 0.91) - 0.344 * swing + 0.02 * drift
      const lift = 0.208 - 0.042 * cos(0.15 * elapsed)
      const lens = (0.12 + 0.02 * swing + range * 0.16) * Math.max(1, 1.04 / aspect)
      fov = ease(fov * 0.65, lens, orbit)
      const pitch = this.elevation * 0.365
      pos = scaled(basis(this.theta, ease(this.elevation, pitch, mount), 0).front, -this.radius)
      const dx = 2 * lens * (cos(tilt) * separation - sin(tilt) * lift)
      const dy = 2 * lens * (sin(tilt) * separation + cos(tilt) * lift)
      axes = offsetBasis(
        this.yaw,
        ease(this.pitch, pitch, mount),
        (Math.atan(dx) + 0.53 * limb) * mount,
        Math.atan(dy) * mount,
        tilt,
      )
    }
    return { orbit, wide, axes, pos, fov }
  }

  frame(aspect: number, height: number, look: number[]) {
    this.aspect = aspect
    const { orbit, wide, axes, pos, fov } = this.cameraView(aspect)
    const f = this.frameBuffer
    f.set(pos)
    f[3] = this.time
    f.set(axes.right, 4)
    f[7] = aspect
    f.set(axes.up, 8)
    f[11] = fov
    f.set(axes.front, 12)
    f[15] = height
    const [exposure, bloom, light, stars, doppler = DEFAULT_DOPPLER] = look
    f.set([exposure, bloom, light, stars], 16)
    f.set([this.boost, this.surf, doppler, this.time], 20)
    f[32] = 0
    f[33] = Number(this.camera === 'Flyby')
    f[34] = 0
    f[35] = this.surge
    const elapsed = this.time - this.shotStart
    const ship = this.camera === 'Pilot' ? null : this.chase.project(this, f, axes, pos, orbit, wide, elapsed)
    return { frame: f, ship }
  }
}
