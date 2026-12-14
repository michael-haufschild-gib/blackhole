import { CROSSING, Descent } from './flight/descent.ts'
import { accelerate, criticalAngle, escapeLight, LIGHT_SPEED as C, LIMIT, PilotLens } from './flight/free.ts'
import { Chase } from './flight/chase.ts'
import {
  Director, SHADOW_BEARING, SKIM_START, START_INCLINE, START_RADIUS, TOUR_DURATION, spiralLens, tourPath,
} from './flight/tour.ts'
import {
  arc, basis, clamp, damp, dot, ease, offsetBasis, ORBIT_R, ramp, scaled, smooth, zero, type Vec,
} from './flight/geometry.ts'

export type Mode = 'start' | 'free' | 'tour'
export type Camera = 'Chase' | 'Pilot' | 'Wide'
export type Controls = {
  thrust: number
  turn: number
  rise: number
  boost: boolean
  yaw: number
  pitch: number
}

// Shift also types '?' and navigates backwards with Tab.
// It modifies thrust but cannot take over a guided flight alone.
export function isSteering(c: Controls) {
  return !!(c.thrust || c.turn || c.rise || c.yaw || c.pitch)
}

const { sin, cos, hypot } = Math
export const DEFAULT_DOPPLER = 1
const OUTER_ORBIT = 72
type Route = ReturnType<typeof tourPath>

// Quick rise, slower release. A warped clock changes the interval
// between compression events while keeping sound and light in phase.
export function surgeAt(t: number) {
  const phase = arc(0.566 * t + 0.59 * sin(0.218 * t) - 1.36)
  return Math.exp(-(phase * phase) * (phase < 0 ? 6.6 : 1.41))
}

export class Flight {
  onReset?: () => void
  descent: Descent | undefined = undefined
  private inbound = false
  private pilotLens: PilotLens | undefined = undefined
  private heading = 0
  private incline = START_INCLINE
  mode: Mode = 'start'
  private view: Camera = 'Chase'
  get camera() { return this.view }
  set camera(value: Camera) {
    if (this.descent) return
    this.view = value
  }
  time = 0
  radius = START_RADIUS
  speed = 0
  roll = 0
  boost = 0
  throttle = 0
  surf = 0
  private theta = 0
  private elevation = START_INCLINE
  private yaw = 0
  private pitch = START_INCLINE
  private orbitR = START_RADIUS
  private retreat = 0
  private orbitE = START_INCLINE
  private orbitDrag = 0
  private overview = 1
  private orbitPhase = 1
  private mountPhase = 1
  private bankOffset = 0
  private aspect = 16 / 9
  private trackingPhase = 1
  private offset = 0
  private aim = 0
  private velocity = zero()
  private freeSpeed = 1
  private settling = 0
  private frameBuffer = new Float32Array(36)
  private chase = new Chase()
  private director = new Director()
  private orbitRate = 1
  private handoff = 0

  get touring() { return this.mode === 'tour' }

  get inwardSpeed() {
    return this.mode === 'free' ? Math.max(0, -dot(this.velocity, this.position) / (this.radius * C)) : 0
  }

  get tourPosition() { return this.touring && !this.descent ? this.director.position : undefined }

  get tourScore() { return this.touring && !this.descent ? this.director.score : undefined }

  get opening() { return this.touring && this.director.opening }

  get approaching() {
    if (this.radius >= 12) return false
    if (this.touring) return this.boost > 0.22
    return this.inwardSpeed > 0
  }

  get lookYaw() {
    return this.mode === 'free' ? this.yaw - this.heading : 0
  }

  get lookPitch() {
    return this.mode === 'free' ? this.pitch - this.incline : 0
  }

  get position(): Vec {
    const c = cos(this.elevation)
    return [sin(this.theta) * c * this.radius, sin(this.elevation) * this.radius, cos(this.theta) * c * this.radius]
  }

  get surge() { return surgeAt(this.time) }

  reset() {
    const { onReset } = this
    Object.assign(this, new Flight(), { onReset })
    onReset?.()
  }

  // Public modes share their launch and keyboard paths. The two
  // encounter links place the eye at a fixed point in Free Flight.
  preset(name: string, aspect: number) {
    if (name !== 'start' && name !== 'free' && name !== 'tour' && name !== 'star' && name !== 'dive') return false
    this.reset()
    // A hidden or collapsed canvas has no aspect until the first resize.
    if (aspect > 0 && Number.isFinite(aspect)) this.aspect = aspect
    if (name === 'star' || name === 'dive') {
      this.encounter(name === 'dive')
    } else this.select(name)
    return true
  }

  private encounter(dive: boolean) {
    this.mode = 'free'
    this.orbitPhase = this.trackingPhase = this.mountPhase = this.overview = 0
    this.inbound = dive
    this.camera = dive ? 'Chase' : 'Pilot'
    this.radius = dive ? 10.5 : START_RADIUS
    this.pitch = this.aim = this.elevation = this.incline = dive ? 0.26 : 0
    if (!dive) {
      this.pilotLens = new PilotLens(START_RADIUS, this.aspect, false, 17.6 / (START_RADIUS * this.aspect))
    }
  }

  tour() {
    if (this.descent) return
    const { camera, aspect } = this
    this.reset()
    this.view = camera
    this.aspect = aspect
    this.mode = 'tour'
    this.elevation = this.pitch = tourPath(this.director.position).elevation
    this.chase.advance(0, this.director.position)
  }

  private get retreating() {
    return this.handoff > 0 && this.retreat !== 0
  }

  select(mode: Mode) {
    if (this.descent) return
    if (mode === 'tour') return this.tour()
    this.inbound = false
    if (mode === 'free') return this.takeControl()
    this.orbitDrag = 0
    if (this.mode === 'start' && this.orbitR === START_RADIUS && this.orbitE === START_INCLINE) return
    if (this.mode === 'free') this.chase.level(this.lookYaw, this.lookPitch)
    this.retreat = Math.log(this.radius / START_RADIUS)
    this.handoff = Number(this.touring || this.retreat !== 0)
    if (this.handoff) this.releaseMount()
    this.settling = 1
    this.mode = 'start'
    this.orbitR = START_RADIUS
    this.orbitE = START_INCLINE
  }

  private takeControl() {
    if (this.mode !== 'free') {
      this.releaseMount()
      this.handoff = Number(this.touring)
      this.mode = 'free'
      this.velocity = zero()
      this.incline = this.pitch
      this.heading = this.yaw
    }
    this.offset = this.heading
    this.aim = this.incline
  }

  // The tracking mount points at the limb, which can be over a radian
  // from the center. Transfer its real pose to manual controls before
  // releasing it. Hold the lens until actual movement changes the range.
  private releaseMount() {
    const { axes, pos, mount, wide, fov } = this.cameraView(this.aspect)
    this.pilotLens = new PilotLens(this.radius, this.aspect, wide, fov)
    this.mountPhase = this.trackingPhase = 0
    if (!mount) return
    this.elevation = Math.asin(clamp(pos[1] / this.radius, -1, 1))
    this.yaw = Math.atan2(-axes.front[0], -axes.front[2])
    this.pitch = Math.asin(clamp(-axes.front[1], -1, 1))
    const level = basis(this.yaw, this.pitch, 0)
    this.bankOffset = arc(Math.atan2(dot(level.up, axes.right), dot(level.up, axes.up)) - this.roll)
  }

  drag(dx: number, dy: number) {
    if (this.descent) return this.descent.drag(dx, dy)
    if (!dx && !dy) return
    this.inbound = false
    if (this.touring) this.select('free')
    this.chase.steer(dx, dy)
    if (this.mode === 'start') {
      this.orbitDrag -= dx
      this.orbitE = clamp(this.orbitE + dy, -1.52, 1.52)
    } else {
      this.offset -= dx
      this.aim = clamp(this.aim + dy, -1.48, 1.36)
    }
  }

  zoom(delta: number) {
    if (this.descent) return
    if (!delta) return
    if (this.touring) this.select('free')
    const factor = Math.exp(clamp(delta, -0.6, 0.6))
    if (this.mode === 'free') this.freeSpeed = clamp(this.freeSpeed / factor, 0.2, 2)
    else {
      // A manual zoom takes over at the current range, even mid-retreat.
      if (this.retreating) this.orbitR = this.radius
      this.retreat = 0
      this.orbitR = clamp(this.orbitR * factor, LIMIT, OUTER_ORBIT)
    }
  }

  private free(dt: number, c: Controls) {
    // A/D steer the hull. A look offset travels with it but never
    // changes the vector along which the pilot applies thrust.
    const turn = -c.turn * dt * 0.84
    this.heading += turn
    this.yaw += turn
    this.offset += turn
    const { front } = basis(this.heading, this.incline, 0)
    const power = ease(0.51 * this.freeSpeed, 0.985, this.boost)
    const { normal, radius, motion, enter } = accelerate(this.position, this.velocity, front, power, dt, c)
    this.radius = radius
    this.velocity = motion
    this.theta += arc(Math.atan2(normal[0], normal[2]) - this.theta)
    this.elevation = Math.asin(clamp(normal[1], -1, 1))
    if (enter) this.descent = new Descent(normal)
    this.yaw += arc(this.offset - this.yaw) * damp(13, dt)
    this.pitch = ease(this.pitch, this.aim, damp(13, dt))
    this.speed = hypot(...this.velocity) / C
  }

  private steerOrbit(dt: number, c: Controls) {
    this.zoom(-dt * c.thrust * (0.56 + this.boost * 0.5))
    this.orbitE = clamp(this.orbitE + dt * c.rise * 0.53, -1.52, 1.52)
    this.orbitDrag += c.turn * dt * 0.68
  }

  private get shoulder() {
    const radius = criticalAngle(this.radius)
    // Round the join between the fixed bearing and the growing limb
    // so crossing it on the way down doesn't kink the camera motion.
    const arc = radius - 0.067
    const join = Math.max(0, 0.02 - Math.abs(arc - 0.115))
    return Math.max(0.115, arc) + (join * join) / 0.08
  }

  private navigate(dt: number, path?: Route) {
    if (path) {
      this.orbitR = this.radius = path.radius
      this.orbitE = this.elevation = path.elevation
      return
    }
    const stiffness = ease(6.2, 1.2, this.settling)
    const altitude = ease(ease(22, 1.2, this.settling), stiffness * 0.9, this.surf)
    // Scale distance geometrically on the same clock as the lens.
    // Linear travel would cover nearly half a horizon radius in one frame.
    const target = this.retreating ? this.orbitR * Math.exp(this.retreat * smooth(this.handoff)) : this.orbitR
    this.radius = ease(this.radius, target, damp(stiffness, dt))
    this.elevation = ease(this.elevation, this.orbitE, damp(altitude, dt))
  }

  private get angularSpeed() { return (C * this.speed * Math.sqrt(1 - 1 / this.radius)) / this.radius }

  private guided(dt: number, orbitStep: number, path?: Route) {
    this.navigate(dt, path)
    const turn = this.orbitDrag * damp(22, dt)
    this.orbitDrag -= turn
    const circular = Math.sqrt(0.5 / (this.radius - 1))
    const orbit = circular * (1 - 0.9 * this.overview) + (path?.sweep ?? 0)
    const target = ease(orbit, path?.speed ?? circular, this.surf)
    this.speed = ease(this.speed, ease(target, 0.965, this.boost), damp(3, dt))
    this.theta += this.angularSpeed * orbitStep + turn
    const bearing = path ? this.surf * (path.offset - this.shoulder) + path.capture : 0
    const tilt = 0.044 * (1 - this.overview) * (1 - (path?.plunge ?? 0))
    const pitch = this.elevation + (path?.dip ?? 0) + ease(tilt, path?.aim ?? 0, this.surf)
    // Ease into the turn, then shrink the tracking lag to zero before
    // locking on center. The ship can still be orbiting fast.
    const steer = this.settling ? damp(2 * (1 - this.settling) / this.settling, dt) : 1
    this.yaw += arc(this.theta + bearing - this.yaw) * steer
    this.pitch = ease(this.pitch, pitch, steer)
    if (path?.finished) this.descent = new Descent(scaled(this.position, 1 / this.radius))
  }

  private advanceMount(dt: number, path?: Route) {
    this.chase.advance(dt, path ? this.director.position : undefined)
    this.settling = Math.max(0, this.settling - dt / 3)
    this.handoff = Math.max(0, this.handoff - dt / 4)
    // Restore the manual lens and bank gradually without slowing input.
    const travel = dt * (1 - 0.96 * smooth(this.handoff))
    this.bankOffset *= Math.exp(-3.5 * travel)
    if (path) {
      this.overview = path.overview
      // Finish opening the lens as we turn in, before the last
      // spiral. A continued pullback would make the shadow recede.
      this.trackingPhase = 1 - path.align
      this.orbitPhase = path.orbit
      this.mountPhase = this.director.position < 0 ? 1 : Math.max(0, 1 - this.director.position / SKIM_START)
      this.surf = 1 - smooth(path.orbit)
    } else this.settleMount(travel, dt)
    return travel
  }

  private settleMount(travel: number, dt: number) {
    const overview = this.mode === 'start'
    const step = overview ? travel : -travel
    this.orbitPhase = clamp(this.orbitPhase + step, 0, 1)
    this.mountPhase = clamp(this.mountPhase + step, 0, 1)
    this.trackingPhase = clamp(this.trackingPhase + step, 0, 1)
    if (overview) this.overview = ease(this.overview, 1, damp(3, travel))
    // Restore orbital speed while the camera is still pulling back.
    this.surf = ease(this.surf, 0, damp(2.5, overview ? dt : travel))
  }

  private direct(dt: number, steering: boolean, age: number, rate: number) {
    if (!this.touring) return
    if (steering) {
      this.select('free')
      return
    }
    return this.director.advance(dt, age, rate)
  }

  private fall(dive: Descent, dt: number, c: Controls) {
    // Commit to the fall at the last supported radius. The actual gas,
    // ship and orbital camera keep moving until the lens goes dark.
    const step = Math.min(dt, CROSSING - dive.elapsed)
    dive.update(dt, c)
    if (step <= 0) return
    this.time += step * this.orbitRate
    this.chase.advance(step, this.touring ? this.director.position : undefined)
    if (this.touring) {
      const angle = this.angularSpeed * step * this.orbitRate
      this.theta += angle
      this.yaw += angle
      this.chase.align(step, this.position, basis(this.yaw, this.pitch, this.roll))
    }
  }

  update(dt: number, c: Controls, age = Infinity, rate = 1) {
    if (!dt) return
    if (this.descent) return this.fall(this.descent, dt, c)
    const steering = isSteering(c)
    if (steering) this.inbound = false
    if (this.inbound) c = { ...c, thrust: 1, boost: true }
    const path = this.direct(dt, steering, age, rate)
    // Time compression of both the gas and the ship's orbit eases
    // down on low passes. Steering and camera retain their own clock.
    this.orbitRate = path?.rate ?? ease(this.orbitRate, 1 - 0.76 * this.surf, damp(2, dt))
    const orbitStep = dt * this.orbitRate
    this.time += orbitStep
    const mountStep = this.advanceMount(dt, path)
    this.boost = ease(this.boost, path?.plunge ?? Number(c.boost), damp(4, c.boost ? dt : mountStep))
    this.drag(c.yaw * dt * 1.25, c.pitch * dt)
    if (this.mode === 'start') this.steerOrbit(dt, c)
    if (this.mode === 'free') this.free(dt, c)
    else this.guided(dt, orbitStep, path)
    this.throttle = ease(this.throttle, Math.min(1, this.speed * 1.4), damp(4, dt))
    const bank = this.mode === 'free' ? c.turn * 0.12 : 0
    this.roll = this.director.bank(dt, mountStep, bank, path?.bank)
    if (path) this.chase.align(dt, this.position, basis(this.yaw, this.pitch, this.roll))
  }

  private viewAngle(aspect: number, wide: boolean, manual: number, lens: number, tracking: number) {
    if (!this.touring) return ease(manual, lens, tracking)
    if (tracking === 1) return lens
    const end = spiralLens(this.director.position, aspect, wide)
    return end * Math.pow(lens / end, tracking)
  }

  private get shadowLock() {
    if (this.touring || !this.descent) return 0
    return smooth(clamp(this.descent.elapsed / 2.65, 0, 1))
  }

  private aperture(aspect: number, angularRadius: number, orbit: number, pull: number, distant: number, wide: boolean) {
    const portrait = Math.max(1, 0.68 / aspect)
    const range = Math.max(0, 1 - this.radius / ORBIT_R)
    // Only the manual lens keeps a path to the sky at all times.
    const manual = (0.359 + 0.15 * range + 0.085 * this.boost) * portrait +
      escapeLight(angularRadius, aspect, portrait)
    const target = this.touring ? Math.max(0, 1 - this.director.lensRadius(this.radius) / ORBIT_R) : range
    const lens =
      (0.144 + (0.069 + 0.031 * pull) * orbit * (1 - distant) + 0.267 * target ** 1.78 + 0.04 * this.boost) *
      Math.max(1, ease(0.675, 0.792, orbit) / aspect)
    const wideLens = this.touring ? lens * 1.29 : 1.17 * (manual + 0.081 * this.surf * portrait)
    const approach = smooth(clamp((5.72 - this.radius) / 3.6, 0, 1))
    const clearance = 1 + 0.41 * smooth(clamp((1.46 - aspect) / 0.34, 0, 1))
    const aperture = ease(portrait, Math.max(portrait, clearance), approach)
    const far = Math.max(18.7 / (START_RADIUS * aspect), 0.14)
    const overview = (far + (0.29 * range ** 2 + 0.55 * approach) * aperture) * (wide ? 1.18 : 1)
    const survey = this.touring ? this.director.survey(overview, this.radius, aspect, wide) : overview
    const guided = ease(wide ? wideLens : lens, survey, this.touring ? this.director.framing : this.overview)
    const squeeze = wide ? 1 : 1 - 0.079 * this.surf
    const guide = this.touring ? this.director.skimLens(aspect, wide) : 1
    const pilot = this.pilotLens?.project(angularRadius, aspect, wide)
    const unmounted = pilot ?? (wide ? wideLens : manual * squeeze)
    return this.viewAngle(aspect, wide, unmounted, guided * squeeze * guide, smooth(this.trackingPhase))
  }

  private cameraView(aspect: number) {
    // Reversing modes mid-shot resumes at the current composition.
    const orbit = smooth(this.orbitPhase)
    const wide = this.camera === 'Wide'
    // Keep a grazing view of the critical curve as its angular radius
    // grows beyond the field of view. Leave free flight fully manual.
    const angularRadius = criticalAngle(this.radius)
    const near = clamp((angularRadius - 0.28) / 0.42, 0, 1)
    const mount = this.overview === 1 && near === 0 ? 0 : smooth(this.mountPhase)
    const limb = (angularRadius - 0.12 + 0.198 * smooth(near)) * smooth(near)
    const pull = this.touring ? 0.5 : 0.5 - 0.5 * cos(this.time * 0.117)
    // Ease the off-axis chase shot back to the center as the whole
    // disk comes into view.
    const retreat = clamp((this.radius - 23) / 48, 0, 1)
    const distant = smooth(retreat)
    const narrow = clamp((1.42 - aspect) / 0.5, 0, 1)
    let fov = this.aperture(aspect, angularRadius, orbit, pull, distant, wide)
    const pos = this.position
    const roll = this.roll + this.bankOffset
    let axes = basis(this.yaw, this.pitch, roll)
    if (mount > 0 && !wide) {
      // Leave room for the shadow's retrograde side in portrait. The
      // mount stays fixed when a slider or Auto changes the optics.
      const offset = ease(0.046 - 0.007 * pull, -0.023, narrow) * (1 - this.overview)
      const pan = (offset * (1 - distant) * (1 - smooth(near)) + limb) * mount
      const lift = ease(ease(-0.048, -0.073, narrow), -0.032, distant) * mount * (1 - this.overview) + pan * sin(roll)
      axes = offsetBasis(this.yaw, this.pitch, pan * cos(roll), lift, roll)
    } else if (mount > 0) {
      axes = offsetBasis(this.yaw, this.pitch, limb * mount, 0, roll)
    }
    const lock = this.shadowLock
    if (lock > 0) {
      // No automatic steering until the pilot actually commits. Then
      // follow the shortest turn to the same dark patch as the Tour.
      const turn = arc(this.theta + SHADOW_BEARING - this.yaw)
      axes = basis(this.yaw + turn * lock, ease(this.pitch, this.elevation, lock), roll)
      const last = spiralLens(TOUR_DURATION, aspect, wide)
      fov *= Math.pow(Math.min(1, last / fov), lock)
    }
    return { orbit, wide, axes, pos, fov, mount }
  }

  frame(aspect: number, height: number, look: number[], ready = true) {
    const fall = this.descent
    if (fall && ready && fall.elapsed >= CROSSING) return fall.frame(aspect, height, look)
    const fade = fall ? Math.min(1, fall.elapsed / CROSSING) : 0
    this.aspect = aspect
    const { orbit, wide, axes, pos, fov } = this.cameraView(aspect)
    const f = this.frameBuffer
    f.set(pos)
    // The gas keeps its clock at index 23. Negative time marks
    // recession of the hull and its drive lights during the crossing.
    f[3] = fall ? -fade : this.time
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
    f[33] = Math.max(this.speed, this.throttle / 1.4)
    f[34] = 0
    f[35] = this.surge
    const ship = this.camera === 'Pilot' ? null : this.chase.project(this, f, axes, pos, orbit, wide)
    // In Pilot there are no projected drive lights. Use the first
    // light slot for the disk reflection along the cockpit glass.
    if (!ship) f[24] = ramp(3.04, LIMIT, this.radius) * (fall?.afterglow ?? 1)
    return { frame: f, ship }
  }
}
