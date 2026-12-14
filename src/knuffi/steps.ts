import { clamp, smooth, type Vec } from '../flight/geometry.ts'

const { sin, cos, PI, max } = Math

export const sole = 0.105
export const landing = 41 / 2

// On beat 40 the singer is turning in midair. The right foot has
// no contact until it lands with the left half a second later.
export function rightImpact(seconds: number) {
  if (seconds < 0) return 1
  if (seconds >= 20 && seconds < 21) return seconds < landing ? 1 : seconds - landing
  return seconds % 1
}

// Keep the same foot contacts for the stage shadows and the rig. Working
// in beats lets us change tempo without changing the shape of a step.
export function steps(seconds: number) {
  const beat = seconds * 2
  const groove = smooth(clamp(1 + seconds / 0.84, 0, 1))
  const time = clamp(seconds - (landing - 1), 0, 1)
  const leap = 4 * time * (1 - time)
  const turn = 2 * PI * smooth(clamp((time - 0.07) / 0.86, 0, 1))
  const lift = sin(PI * beat) * groove
  const bar = beat % 16
  const kick = smooth(clamp(1 - (bar - 6.5) ** 2, 0, 1)) + smooth(clamp(1 - (bar - 13.5) ** 2, 0, 1))

  function foot(side: number): Vec {
    const pick = max(0, -side * lift) ** 2 * (1 - leap)
    const x = side * (0.29 + 0.092 * pick * kick + 0.057 * leap)
    const y = sole + pick * (0.12 + 0.192 * kick) + 0.268 * leap
    const z = 0.14 + pick * (0.098 + 0.255 * kick) - 0.085 * leap
    return [x * cos(turn) + z * sin(turn), y, z * cos(turn) - x * sin(turn)]
  }

  return { left: foot(-1), right: foot(1), turn, leap, groove }
}
