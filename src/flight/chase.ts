import type { Flight } from '../flight.ts'
import { basis, clamp, damp, dot, ease, ORBIT_R, scaled, smooth, type Vec } from './geometry.ts'
import { tourFraming, TOUR_DURATION } from './tour.ts'

const { sin, cos } = Math

// The local origin travels with the ship. One mesh radius represents 32 m.
// At the scale of the hole even a kilometre of separation disappears
// if added directly to the float32 world position. Use the same lens
// for both passes, but keep the chase camera in local units.
function standoff(
  f: Flight,
  aspect: number,
  flyby: boolean,
  wide: boolean,
  sweep: number,
  orbit: number,
  lens: number,
) {
  const pullback = 1 + 1.36 * Math.max(0, f.radius / ORBIT_R - 1)
  if (flyby) {
    const portrait = Math.min(1, 0.88 * aspect + 0.115)
    return 1 / (lens * portrait * (0.31 - 0.108 * sweep))
  }
  const chase = ease(ease(102, 254, f.surf), 196, orbit)
  const distance = wide ? 296 : chase
  return distance * pullback
}

export class Chase {
  private shipBuffer = new Float32Array(36)
  private wheelAngle = 0
  private x = 0
  private y = 0
  private pan = 0
  private tilt = 0
  private shot = tourFraming(0)
  private tracking = 0

  steer(dx: number, dy: number) {
    this.pan = clamp(this.pan + dx, -1, 1)
    this.tilt = clamp(this.tilt + dy, -1, 1)
  }

  advance(dt: number, tourTime?: number) {
    // Keep the last composition on takeover. Ease back to the normal
    // chase mount while steering and wheel rotation remain responsive.
    if (tourTime !== undefined) {
      this.shot = tourFraming(tourTime)
      this.tracking = clamp((TOUR_DURATION - tourTime) / 13, 0, 1)
    } else this.tracking = Math.max(0, this.tracking - dt / 5)
    // Keep the ring on the pilot's clock. The orbit slows near the disk,
    // while the ship keeps rolling once every sixteen flight seconds.
    this.wheelAngle = (this.wheelAngle + (dt * Math.PI) / 8) % (2 * Math.PI)
    const catchUp = damp(12, dt)
    this.x = ease(this.x, this.pan, catchUp)
    this.y = ease(this.y, this.tilt, catchUp)
    const decay = Math.exp(-4.8 * dt)
    this.pan *= decay
    this.tilt *= decay
  }

  private shipPosition(
    f: Flight,
    flyby: boolean,
    wide: boolean,
    aspect: number,
    orbit: number,
    size: number,
    elapsed: number,
    sweep: number,
  ) {
    let cx = flyby
      ? ease(-0.38, -Math.min(0.69, 0.832 - size / aspect) - 0.78 * sweep, orbit)
      : 0.014 * sin(f.time * 0.34) - 0.008 * f.surf
    let cy = flyby
      ? ease(-0.22, 0.18 + 0.24 * sweep - 0.026 * sin(0.39 * elapsed), orbit)
      : -ease(0.45, 0.58, smooth(clamp((aspect - 0.7) / 0.3, 0, 1))) +
        0.008 * sin(f.time * 0.95) +
        0.159 * f.surf
    if (!wide && !flyby && orbit > 0) {
      const wideShot = clamp((aspect - 0.94) / 0.38, 0, 1)
      cx += (ease(0.32, -0.43, wideShot) + 0.13 * sin(0.112 * f.time)) * orbit
      cy += (ease(0.139, 0.273, wideShot) + 0.064 * cos(f.time * 0.162)) * orbit
    }
    // The camera trails a turn before its gimbal settles back on the hull.
    if (!flyby) {
      const follow = smooth(this.tracking)
      cx = ease(cx, this.shot.x * Math.min(1, 1.45 * aspect), follow)
      cy = ease(cy, this.shot.y, follow)
      cx -= (0.19 * this.x) / Math.max(0.63, aspect)
      cy += 0.19 * this.y
    }
    // Keep a little buffeting even on the programmed pass.
    const chop = (0.22 + 0.23 * f.surge + 0.66 * f.boost) * f.surf
    cx += chop * (0.025 * sin(1.43 * f.time) + 0.008 * sin(3.57 * f.time))
    cy += chop * (0.024 * cos(1.62 * f.time) + 0.013 * sin(4.4 * f.time))
    return { cx, cy }
  }

  private attitude(f: Flight, flyby: boolean, elapsed: number) {
    const bank = f.roll * 0.64
    const spin = this.wheelAngle + 0.24 + bank
    return flyby
      ? basis(-0.72 + 0.1 * sin(0.27 * elapsed), 0.275 + 0.104 * sin(0.15 * elapsed), spin)
      : basis(
          0.29 +
            smooth(this.tracking) * this.shot.yaw +
            0.64 * this.x +
            0.13 * cos(f.time * 0.33) +
            bank +
            0.12 * f.surf * sin(1.7 * f.time),
          0.34 + 0.53 * this.y + 0.06 * sin(f.time * 0.54) + 0.1 * f.surf * sin(1.26 * f.time),
          spin,
        )
  }

  project(
    f: Flight,
    frame: Float32Array,
    view: ReturnType<typeof basis>,
    pos: Vec,
    orbit: number,
    wide: boolean,
    elapsed: number,
  ) {
    const aspect = frame[7]
    const flyby = f.camera === 'Flyby'
    const sweep = 0.5 - 0.5 * cos(0.17 * elapsed)
    const chase = standoff(f, aspect, flyby, wide, sweep, orbit, frame[11])
    const pull = Math.pow(this.shot.distance / chase, smooth(this.tracking))
    const distance = flyby ? chase : (chase * pull) / Math.pow(Math.max(1, 0.71 / aspect), 0.48)
    const size = 1 / (distance * frame[11])
    frame[32] = 1
    frame[34] = size
    const rotation = this.attitude(f, flyby, elapsed)
    const columns = [rotation.right, rotation.up, scaled(rotation.front, -1)]
    const { cx, cy } = this.shipPosition(f, flyby, wide, aspect, orbit, size, elapsed, sweep)
    const ship = this.shipBuffer
    for (let i = 0; i < 3; i++) {
      const [x, y, z] = columns[i]
      ship.set([x / (frame[11] * aspect) - cx * z, y / frame[11] - cy * z, -1.05 * z, -z], i * 4)
    }
    ship.set([distance * cx, distance * cy, distance * 0.5, distance], 12)
    const sun = scaled(pos, -1 / f.radius)
    const lamp: Vec = [dot(sun, view.right), dot(sun, view.up), -dot(sun, view.front)]
    // Project world +Y into the same local frame as the light source.
    const diskNormal: Vec = [view.right[1], view.up[1], -view.front[1]]
    for (let i = 0; i < 3; i++) {
      ship[28 + i] = dot(columns[i], diskNormal)
      ship[16 + i] = dot(columns[i], lamp)
      ship[20 + i] = distance * columns[i][2]
    }
    const power = clamp(1.24 * Math.sqrt(ORBIT_R / f.radius), 0.6, 2.15)
    ship[19] = frame[18] * power * (1 + 0.1 * f.surge)
    ship[23] = smooth(clamp((distance - 37) / 69, 0, 1)) * orbit * (wide ? 0.62 : 1)
    ship.set([7.6 / f.radius, f.throttle, f.boost, f.surf], 24)
    // The lens response is evaluated at the projected thruster positions
    // so the light streaks follow each pod exactly through banks and rolls.
    for (let i = 0; i < 4; i++) {
      const x = 0.818 * sin((i * Math.PI) / 2),
        y = 0.818 * cos((i * Math.PI) / 2)
      const project = (j: number) => ship[j] * x + ship[j + 4] * y + ship[j + 8] * 0.27 + ship[j + 12]
      const w = project(3)
      frame[24 + i * 2] = 0.5 + (0.5 * project(0)) / w
      frame[25 + i * 2] = 0.5 - (0.5 * project(1)) / w
    }
    // A single unresolved atmosphere surrounds all four drive clusters.
    const u = 0.25 * (frame[24] + frame[26] + frame[28] + frame[30])
    const v = 0.25 * (frame[25] + frame[27] + frame[29] + frame[31])
    ship.set([u, v, 1 / (frame[15] * aspect), 1 / frame[15]], 32)
    return ship
  }
}
