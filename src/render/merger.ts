import { timing } from '../music/timing.ts'
import { basis, offsetBasis, ramp, scaled, smoothMax } from '../flight/geometry.ts'
import { track } from '../flight/track.ts'

const { sin, cos, PI } = Math
const collision = timing.contact * timing.beat
const crossing = timing.front * timing.beat

// Approach in log distance. Ease out of the galaxy's oblique view
// and stay high enough to see both stars through conjunction. Only
// turn with the flow after contact, as the blast overtakes the eye.
const range = track(
  [218, 6.41], [226, 4.4], [231.5, 2.39], [237, 1.39], [244, 0.96],
  [collision, 0.67], [crossing, -0.11], [261, -1.22], [266.67, -2.82],
  [271, -4.91], [274, -6.61],
)
const altitude = track(
  [221, 0.264], [228.5, 0.87], [235, 1.18], [244, 1.29], [collision, 1.09],
  [254.8, 0.41], [257.5, -0.16], [261.3, -0.942], [265, -0.5], [271, 0.16],
)
const azimuth = track(
  [219, -1.7], [228, -1.07], [237, -0.42], [245, -0.24], [collision, 0.04],
  [crossing, 1.43], [261, 3.58], [266.67, 5.73], [271, 6.54],
)
const roll = track(
  [220, 0.04], [229, 0.25], [237, -0.145], [245, 0.12], [collision, 0.26],
  [257, -0.56], [263, 0.36], [268, 0.17], [272, 0],
)

// The cube of the orbital radius decays linearly. Integrate the
// Kepler rate (r^−3/2) to get phase at any instant, including past
// points along the escaping gas. Taper the last revolution to a
// common center, then let the wind carry the angular momentum away.
function orbit(time: number) {
  const clock = 0.81 - Math.min(time, 0)
  const root = Math.sqrt(clock)
  const radius = 0.39 * Math.cbrt(clock) * (1 - ramp(-1.33, 0, time))
  const phase = 0.5*PI - 9.6 * (root - 0.9)
  return { phase, radius, rate: 4.8 / root }
}

// Reuse the gallery buffer beyond the last galaxy transform and the
// opening's shutter. Each basis is built once, including the framing
// offsets which must rotate with the camera when the viewer turns.
export function merger(f: Float32Array, start: number) {
  const age = f[3]
  const distance = 2 ** range(age)
  const yaw = azimuth(age), pitch = altitude(age)
  const time = age - collision
  const approach = 1 - ramp(228, collision, age)
  const pan = 0.053 * approach
  const dip = -0.028 * approach
  const view = offsetBasis(yaw, pitch, pan, dip, roll(age))
  const pair = orbit(time)
  f.set(scaled(basis(yaw, pitch, 0).front, -distance), start)
  f[start + 3] = distance
  f.set(view.right, start + 4)
  f[start + 7] = time
  f.set(view.up, start + 8)
  // Gas turns with both stars inside their common envelope. A
  // launch radius that collapsed with the pair would overtake
  // the outbound wind and make its spiral reverse at contact.
  f[start + 11] = smoothMax(pair.radius, 0.5, 0.24)
  f.set(view.front, start + 12)
  f[start + 15] = pair.rate
  f[start + 16] = pair.radius * sin(pair.phase)
  f[start + 17] = pair.radius * cos(pair.phase)
  f[start + 18] = pair.radius
  f[start + 19] = 0.059 + 0.029 * ramp(232, collision, age)
}
