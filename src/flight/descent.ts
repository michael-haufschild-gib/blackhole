import type { Controls } from '../flight.ts'
import { entrance, expression, refrain } from '../music/voice.ts'
import { rightImpact, steps } from '../knuffi/steps.ts'
import { track } from './track.ts'
import { arc, basis, clamp, damp, ease, ramp, type Vec } from './geometry.ts'

// The fall is a one-way camera ride in local coordinates. Negative Z is
// always downstream, even when the observer turns toward the outside.
// The ship recedes for three seconds, followed by three seconds of darkness.
// Switch pipelines inside the interval, leaving time for a slow first draw.
const lastLight = 3
export const CROSSING = lastLight + 0.25
export const FIRST_LIGHT = lastLight + 3
// Signed phase in the exterior camera block. At this value receding()
// in haze.wgsl has extinguished the last drive light on both renderers.
export const FULL_SHADOW = Math.fround(-lastLight / CROSSING)
export const ARRIVAL = entrance + 2
export const REFOCUS = entrance - 2
export const FLIGHT_STEP = 0.065
export const MAX_RATE = 4
export const STAGE_STEP = 0.5
const { sin, cos, PI } = Math

// This track cues changes of scenery. Each world measures travel
// in elapsed seconds. The point appears at six seconds and the two
// wave fronts pass on downbeats. Come back to real time in the last
// three bars so the singer and the opening petals share the same eye.
const destination = 80
export const chapter = track(
  [4, -1], [FIRST_LIGHT, 1], [8, 3], [10.5, 5.12], [13, 5.87], [18.3, 6.69],
  [30, 8.19], [40, 9.7], [52.5, 11.76], [70, 15.2], [85, 19.3], [100, 24.15],
  [110, 27.5], [130, 32.7], [150, 38.3], [160, 41], [175, 44.8], [186.67, 47.79],
  [200, 51.14], [220, 56.5], [233.33, 60.18], [245.83, 63.58], [258.33, 67.1],
  [266, 69], [269, 70.08], [271, 71.42], [273, 73], [274, 74], [entrance, destination], [284, 84],
)

// The light remains on the line of flight. Bank across each wave
// once, straighten on the way out of the gallery and follow the
// bend in the coastline into the climb.
const bank = track(
  [10, 0], [37, -0.094], [64, 0.121], [92, -0.048], [105, 0],
  [119, 0.056], [134, -0.049], [147, 0.086], [160, 0],
)

function projection(aspect: number, t: number) {
  const bend = ramp(4, 9.7, t) - ramp(9.7, 15.2, t) + ramp(15.2, 21.5, t)
  const coast = ramp(23, 30, t) - ramp(39, 45, t)
  const reach = ramp(45, 55, t) - ramp(57, 64, t)
  const aperture = 0.72 + 0.15*bend + 0.022*sin(t*0.45) - 0.28*coast + 0.19*reach
  const open = aperture * Math.max(1, 0.72/aspect)
  const portrait = 0.298 * Math.max(1, 0.83/aspect)
  return ease(open, portrait, ramp(destination-7, destination+0.78, t))
}

// The stage and the actor use the same foot origin. Before arrival the
// destination stays put when the observer looks around. Once there the
// camera can lean around it along a small arc, still looking at the singer.
function stage(f: Float32Array, t: number, pan: number, tilt: number) {
  // Keep a continuous countdown across the full approach. Only the
  // performance repeats, so its lighting never flashes on a bar early.
  const since = t - entrance
  const seconds = since < 0 ? since : since % refrain
  const phase = (2*PI/refrain)*seconds
  const dock = ramp(ARRIVAL, ARRIVAL+1.8, t)
  const yaw = dock*(pan + 0.123*sin(phase*2) + 0.046*sin(phase*5))
  const pitch = 0.089*ramp(-1, 1.84, since) + dock*(tilt + 0.032*cos(phase*3))
  // Finish the dolly with a cubic ease into the orbit. The hand
  // and the wink are readable before the first syllable.
  const glide = clamp(2.38 - since, 0, 18)
  const distance = 7.55 + 0.075*glide**3 + dock*(0.24*sin(phase*3) + 0.062*cos(phase*8))
  const light = ramp(-7.35, -3.46, since)
  f[18] = seconds
  f[19] = light
  f[20] = -distance*sin(yaw)*cos(pitch)
  f[21] = -1.46 - distance*sin(pitch)
  f[22] = -distance*cos(yaw)*cos(pitch)
  f[23] = 0.46 * yaw
  if (light > 0) {
    const { open, width, emphasis, beat } = expression(seconds)
    const { left, right } = steps(seconds)
    f[24] = open
    f[25] = width
    f[26] = emphasis
    f[27] = beat
    f.set(left, 28)
    f[31] = rightImpact(seconds)
    // 32 remains the interior flag for the common exposure pass.
    f.set(right, 33)
  } else {
    // The lake appears before the singer. A previous take must not
    // leave his footprints on the unoccupied stage.
    f.fill(0, 24)
  }
  return { yaw, pitch }
}

export class Descent {
  elapsed = 0
  private shadowClock = 0
  private heading = 0
  private elevation = 0
  private yaw = 0
  private pitch = 0
  private pan = 0
  private tilt = 0
  private data = new Float32Array(36)

  constructor(entry: Vec) {
    this.data.set(entry)
  }

  get afterglow() { return ramp(lastLight, 0, this.elapsed) }
  get emerging() { return chapter(this.elapsed) < 6.4 }
  get arrived() { return this.elapsed >= ARRIVAL }
  get steerable() { return this.elapsed < REFOCUS }
  get behind() { return Math.cos(this.heading) < 0 }

  // Resolve time dilation before the first syllable. Keep the song at
  // its natural tempo without changing the user's exterior time scale.
  rate(speed: number) {
    return ease(speed, 1, ramp(REFOCUS-3, REFOCUS, this.elapsed))
  }

  step(seconds: number, rate: number, ready: boolean) {
    if (!seconds || this.elapsed >= FIRST_LIGHT) {
      return Math.min(seconds, this.steerable ? FLIGHT_STEP : STAGE_STEP) * rate
    }
    // A 4× frame can straddle both last light and the renderer
    // switch. Count only its capped time and wait at the switch.
    if (this.elapsed < lastLight) {
      seconds = Math.min(seconds, FLIGHT_STEP)
      if (this.elapsed + seconds * rate < lastLight) return seconds * rate
    }
    // Linking and the first submission can stall a cold driver. Count
    // that time toward the three dark seconds, catching up in bounded
    // steps. No credit crosses into visible motion or a new flight.
    this.shadowClock = Math.max(this.shadowClock, this.elapsed) + seconds * rate
    const until = ready ? this.shadowClock : Math.min(this.shadowClock, CROSSING)
    return Math.min(FLIGHT_STEP * rate, until - this.elapsed)
  }

  turn() {
    if (!this.steerable) return
    this.heading = this.behind ? 0 : Math.PI
    this.elevation = 0
  }

  drag(dx: number, dy: number) {
    if (this.arrived) {
      this.pan = clamp(this.pan - dx, -0.63, 0.63)
      this.tilt = clamp(this.tilt + dy, -0.12, 0.28)
    } else if (this.steerable) {
      this.heading = arc(this.heading - dx)
      this.elevation = clamp(this.elevation + dy, -1.53, 1.53)
    }
  }

  update(dt: number, c: Controls) {
    this.elapsed += dt
    // A slow display can advance the performance by more than one
    // steering step. Keep the old limit for look input and pan damping.
    if (!this.steerable) dt = Math.min(dt, FLIGHT_STEP)
    this.drag(c.yaw * dt * 1.5, c.pitch * dt * 1.3)
    if (this.arrived) {
      this.pan *= Math.exp(-0.48 * dt)
      this.tilt *= Math.exp(-0.67 * dt)
    } else if (this.steerable) {
      const easing = damp(7, dt)
      this.yaw = arc(this.yaw + arc(this.heading - this.yaw) * easing)
      this.pitch += (this.elevation - this.pitch) * easing
    }
  }

  frame(aspect: number, height: number, look: number[]) {
    const f = this.data
    const elapsed = this.elapsed
    const t = Math.max(1, chapter(elapsed))
    const freedom = ramp(CROSSING, CROSSING+0.46, elapsed) * (1 - ramp(REFOCUS, entrance, elapsed))
    const camera = stage(f, elapsed, this.pan, this.tilt)
    const turn = 0.246*sin(0.33*t-0.68) - 0.093*cos(0.26*t)
    const roll = bank(elapsed) + turn*(ramp(37,46,t)-ramp(65,destination-7,t))
    const axes = basis(this.yaw*freedom + camera.yaw, this.pitch*freedom + camera.pitch, roll)
    f[3] = elapsed
    f[32] = -t // negative chapter position marks an interior exposure
    f.set(axes.right, 4)
    f[7] = aspect
    f.set(axes.up, 8)
    f[11] = projection(aspect, t)
    f.set(axes.front, 12)
    f[15] = height
    f[16] = look[0]
    f[17] = look[1]
    return { frame: f, ship: null }
  }
}
