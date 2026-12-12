import { CRITICAL_B } from './geodesics.ts'

export type Mode = 'orbit' | 'free' | 'surf'
export type Camera = 'Chase' | 'Wide' | 'Pilot' | 'Flyby'
export type Vec = [number, number, number]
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
const ORBIT_R = 19.65
const OUTER_ORBIT = 72
const ORBIT_INCLINE = 0.092
const SURF_R = 8.8
const C = 4
const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v))
const ease = (a: number, b: number, t: number) => a + (b - a) * t
const arc = (x: number) => Math.atan2(sin(x), cos(x))
const damp = (k: number, dt: number) => 1 - Math.exp(-k * dt)
const smooth = (t: number) => t * t * (3 - 2 * t)
const scaled = (a: Vec, n: number): Vec => [a[0] * n, a[1] * n, a[2] * n]
const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const sum = (a: Vec, b: Vec): Vec => [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
const zero = (): Vec => [0, 0, 0]

function basis(yaw: number, pitch: number, roll: number) {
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
  private surfHeight = 0.236
  private offset = 0
  private aim = 0
  private velocity = zero()
  private freeSpeed = 1
  private settling = 0
  private angleSpeed = 0
  private frameBuffer = new Float32Array(36)
  private shipBuffer = new Float32Array(32)
  private shipSize = 0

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

  flyby() {
    this.reset()
    this.camera = 'Flyby'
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

  distant(incline = ORBIT_INCLINE) {
    this.reset()
    this.radius = this.orbitR = OUTER_ORBIT
    this.speed = Math.sqrt(0.5 / (OUTER_ORBIT - 1))
    this.elevation = this.orbitE = incline
    this.pitch = incline + 0.044
  }

  select(mode: Mode) {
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
    const arcRadius = Math.asin(CRITICAL_B * Math.sqrt(1 - 1 / this.radius) / this.radius)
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
    // Keep controls in real time. Reduce the time compression of both
    // the Keplerian flow and the ship's orbit as the camera descends.
    const orbitStep = dt * (1 - 0.76 * this.surf)
    this.time += orbitStep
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
    const narrow = clamp((1.17 - aspect) / 0.42, 0, 1)
    // Keep the focal length coupled to the actual approach, even while
    // transitioning from orbit. Wide and free flight retain their own lenses.
    const manual = (0.359 + 0.15 * range + 0.085 * this.boost) * portrait
    const lens = (0.144 + 0.047 * pull * orbit * (1 - distant) + 0.267 * range ** 1.78 + 0.04 * this.boost)
      * Math.max(1, 0.675 / aspect)
    const tracking = smooth(this.trackingPhase)
    let fov = wide ? 1.17 * (manual + 0.081 * this.surf * portrait) : ease(manual, lens, tracking)
    if (!wide) fov *= 1 - 0.079 * this.surf
    let pos = this.position
    const roll = this.roll + this.bankOffset
    let axes = basis(this.yaw, this.pitch, roll)
    if (mount > 0 && (this.camera === 'Chase' || this.camera === 'Pilot')) {
      const offset = ease(0.14 - 0.09 * pull, -0.117, narrow)
      const pan = (offset * (1 - distant) * (1 - smooth(near)) + limb) * mount
      const bank = ease(roll, 0.095, narrow * mount)
      const lift = (-0.032 + 0.035 * narrow * (1 - distant)) * mount + pan * sin(bank)
      axes = offsetBasis(this.yaw, this.pitch, pan * cos(bank), lift, bank)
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
    const model = this.camera === 'Pilot' ? null : this.shipTransform(axes, aspect, pos, wide, orbit)
    f[32] = model ? 1 : 0
    f[33] = this.camera === 'Flyby' ? 1 : 0
    f[34] = model ? this.shipSize : 0
    f[35] = this.surge
    if (model) {
      // The lens response is evaluated at the projected thruster positions
      // so the light streaks follow each pod exactly through banks and rolls.
      for (let i = 0; i < 4; i++) {
        const x = 0.818 * sin((i * Math.PI) / 2),
          y = 0.818 * cos((i * Math.PI) / 2)
        const project = (j: number) => model[j] * x + model[j + 4] * y + model[j + 8] * 0.27 + model[j + 12]
        const w = project(3)
        f[24 + i * 2] = 0.5 + (0.5 * project(0)) / w
        f[25 + i * 2] = 0.5 - (0.5 * project(1)) / w
      }
    }
    return { frame: f, ship: model }
  }

  private shipPosition(
    flyby: boolean, wide: boolean, aspect: number, orbit: number,
    size: number, elapsed: number, sweep: number,
  ) {
    let cx = flyby
      ? ease(-0.38, -Math.min(0.69, 1.0 - ((0.48 * size) / aspect) * 2) - 0.78 * sweep, orbit)
      : 0.014 * sin(this.time * 0.34) - 0.008 * this.surf
    let cy = flyby
      ? ease(-0.22, 0.18 + 0.24 * sweep - 0.026 * sin(0.39 * elapsed), orbit)
      : -ease(0.45, 0.58, smooth(clamp((aspect - 0.7) / 0.3, 0, 1)))
        + 0.008 * sin(this.time * 0.95) + 0.159 * this.surf
    if (!wide && !flyby && orbit > 0) {
      const wideShot = clamp((aspect - 0.94) / 0.38, 0, 1)
      cx += (ease(0.32, -0.43, wideShot) + 0.13 * sin(0.112 * this.time)) * orbit
      cy += (ease(0.34, 0.275, wideShot) + 0.064 * cos(this.time * 0.162)) * orbit
    }
    // Let the ship drift within the chase frame, with stronger buffeting
    // in the gas. This never alters the optical axis or the lens.
    const chop = (0.22 + 0.23 * this.surge + 0.66 * this.boost) * this.surf
    cx += chop * (0.025 * sin(1.43 * this.time) + 0.008 * sin(3.57 * this.time))
    cy += chop * (0.024 * cos(1.62 * this.time) + 0.013 * sin(4.4 * this.time))
    return { cx, cy }
  }

  private attitude(flyby: boolean, elapsed: number) {
    const bank = this.roll * 0.64
    const spin = 0.24 + 0.072 * sin(this.time * 0.44) + bank
    return flyby
      ? basis(-0.391 - 0.19 * sin(0.27 * elapsed), 0.18 + 0.17 * sin(0.15 * elapsed), 0.31 + elapsed * 0.088)
      : basis(
          0.29 + 0.13 * cos(this.time * 0.33) + bank + 0.12 * this.surf * sin(1.7 * this.time),
          0.34 + 0.06 * sin(this.time * 0.54) + 0.1 * this.surf * sin(1.26 * this.time),
          spin + this.time * 0.087 + this.surf * 0.08 * sin(0.83 * this.time),
        )
  }

  private projectedSize(flyby: boolean, wide: boolean, sweep: number, orbit: number, aspect: number) {
    const chase = ease(0.075 - 0.044 * this.surf, 0.044, orbit)
    return (
      (flyby ? 0.333 - 0.114 * sweep : wide ? 0.031 - 0.012 * this.surf : chase) *
      Math.min(1, (flyby ? 0.88 : 1.22) * aspect + 0.115)
    )
  }

  private shipTransform(
    view: ReturnType<typeof basis>,
    aspect: number,
    pos: Vec,
    wide: boolean,
    orbit: number,
  ) {
    // Render the chase craft in a local reference frame to avoid losing
    // detail when the ratio of the world and vehicle scales is very large.
    const flyby = this.camera === 'Flyby'
    const elapsed = this.time - this.shotStart
    const sweep = 0.5 - 0.5 * cos(0.17 * elapsed)
    const size = this.projectedSize(flyby, wide, sweep, orbit, aspect)
    this.shipSize = size
    const rotation = this.attitude(flyby, elapsed)
    const columns = [rotation.right, rotation.up, scaled(rotation.front, -1)]
    const distance = 9
    const { cx, cy } = this.shipPosition(flyby, wide, aspect, orbit, size, elapsed, sweep)
    const ship = this.shipBuffer
    for (let i = 0; i < 3; i++) {
      const [x, y, z] = columns[i]
      ship.set([(distance * x * size) / aspect - cx * z, distance * y * size - cy * z, -1.05 * z, -z], i * 4)
    }
    ship.set([distance * cx, distance * cy, distance * 0.5, distance], 12)
    const sun = scaled(pos, -1 / this.radius)
    const lamp: Vec = flyby
      ? [0.914, 0.1, -0.393]
      : [dot(sun, view.right), dot(sun, view.up), -dot(sun, view.front)]
    // Project world +Y into the same local frame as the light source.
    const diskNormal: Vec = [view.right[1], view.up[1], -view.front[1]]
    for (let i = 0; i < 3; i++) {
      ship[28 + i] = dot(columns[i], diskNormal)
      ship[16 + i] = dot(columns[i], lamp)
      ship[20 + i] = distance * columns[i][2]
    }
    ship[19] =
      (flyby ? 1.65 : clamp(1.24 * Math.sqrt(ORBIT_R / this.radius), 0.6, 2.15)) * (1 + 0.1 * this.surge)
    ship[23] = flyby ? 0 : orbit * (wide ? 0.62 : 1)
    ship.set([this.time, this.throttle, this.boost, this.surf], 24)
    return ship
  }
}
