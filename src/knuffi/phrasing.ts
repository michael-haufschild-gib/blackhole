import { clamp, ease, ramp, smooth } from '../flight/geometry.ts'
import { bars } from '../music/voice.ts'
import { landing } from './steps.ts'

const { max } = Math
export function accent(t: number, mark: number, radius: number) {
  return smooth(clamp(1 - ((t - mark) / radius) ** 2, 0, 1))
}

// Lead each sustained vowel with the shoulder. The paw arrives as the
// vowel opens, holds through the note and trails its release.
function hold(bar: number, index: number) {
  const [offset, , , length] = bars[bar][index]
  const start = 2 * bar + offset
  return (t: number) => ramp(start - 0.35, start + 0.28 * length, t)
    - ramp(start + 0.72 * length, start + length + 0.31, t)
}

const low = hold(4, 0), answer = hold(4, 2), hum = hold(7, 4)
const climb = hold(8, 2), reply = hold(9, 0), release = hold(10, 3)
const returnCall = hold(12, 2), finale = hold(15, 0), bow = hold(15, 2)

export function phrasing(t: number) {
  // Wind the shoulders against the turn. Pull the paw in to spin,
  // then sweep it out to balance the two-footed landing.
  const wind = accent(t, 19.32, 0.46)
  const tuck = ramp(18.88, 19.35, t) - ramp(20.05, 20.48, t)
  const land = ramp(20.12, 20.53, t) - ramp(20.7, 21.18, t)
  const dip = bow(t)
  const heart = max(low(t), hum(t), tuck, dip)
  const offer = max(answer(t), reply(t), ease(land, 1, release(t)))
  const high = max(climb(t), returnCall(t), finale(t))
  const first = ramp(0, 0.33, t) - ramp(0.43, 0.98, t)
  const flight = accent(t, landing - 0.5, 0.56)
  const call = 0.73 * first + high + 0.67 * offer
  const light = call + 0.59 * flight - 0.26 * heart
  const reach = 0.171 * call - 0.108 * heart - 0.052 * flight
  const tilt = 0.43 * (high - offer) + 0.69 * flight
  return { heart, offer, high, wind, dip, light, reach, tilt }
}

// The singer drives his own lens. Keep this clock identical to the
// paws, including the held breath and the two-footed landing. Read
// everything from song time so seeking and pausing need no history.
export function stageLight(f: Float32Array) {
  const t = f[18]
  const { light, reach, tilt } = phrasing(t)
  f[36] = reach
  f[37] = light
  f[39] = tilt
  // A single wave follows the airborne turn. Outside the wave,
  // leave the reserved crystal and mote slots untouched.
  const age = t - landing
  if (age <= 0 || age >= 2.18) return
  f[40] = 0.29 + 2.88 * age
  f[41] = ramp(0, 0.097, age) - ramp(0.4, 2.18, age)
}
