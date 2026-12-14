import { clamp, smooth } from '../flight/geometry.ts'

// Lagrangian shells across one stellar diameter. Share the same spine
// between both graphics backends, independent of the image resolution.
export const sections = 128
export const trackOffset = 28
export const contactOffset = trackOffset + 4 * (sections + 1)
export const remnantOffset = contactOffset + 4
const shearOffset = remnantOffset + 4
export const uniformFloats = shearOffset + 4
export const approach = 14
export const duration = approach + 67

const { sin, cos, sqrt, max } = Math
const start = 6.16
const drift = 0.52
const rim = 2.72
const rate = 2.81 // d atan2(x,z)/dt = 2.81/r^1.5, as in fluid.wgsl
const outer = 20.6
const releaseCore = 26.2
const releaseSpread = 26.1
// A small photosphere about one sixteenth the diameter of the
// apparent shadow. The shader and the shear calculation share this scale.
export const stellarRadius = 0.166
export const altitude = 0.87

// Once entrained, lose r² at a constant rate. Integrate the local
// orbital velocity exactly, including continued motion at the inner rim.
function radius(r: number, t: number) {
  return sqrt(max(rim * rim, r * r - drift * t))
}

function sweep(r: number, t: number) {
  const age = max(0, t - (r * r - rim * rim) / drift)
  return 4 * rate / drift * (sqrt(r) - sqrt(radius(r, t))) + age * rate / (rim * sqrt(rim))
}

// Approach from outside the gas, matching both radius and radial
// speed at the join. Integrate the same angular law during capture.
const join = approach + 11
const captureRadius = radius(start, -approach)
const speed = (outer - captureRadius) / join + drift / (2 * captureRadius)
const slope = speed / (2 * outer)

// If the usual starting point is in frame, extend the incoming orbit
// to the left frustum plane. Use this camera pose only at launch.
function leadTime(f: Float32Array, phase: number, face: number, opening: boolean) {
  const width = f[7] * f[11]
  const x = f[4] + width * f[12]
  const y = f[5] + width * f[13]
  const z = f[6] + width * f[14]
  const offset = f[0] * x + (f[1] - altitude * face) * y + f[2] * z
  const direction = x * sin(phase) + z * cos(phase)
  if (direction > -0.1) return 0
  // Aim at the origin from just above the disk. Lensing moves
  // this image outward by about two Schwarzschild radii in depth.
  // Place its bright edge just outside the *bent* field of view.
  const margin = opening ? -Math.min(1.42, 6 * width * width) : 0.95
  const distance = clamp((offset - margin) / direction, opening ? outer - 2.5 : outer, 200)
  return (sqrt(distance / outer) - 1) / slope
}

function fall(t: number) {
  // Continue with r = outer*(1-slope*t)², matching position, radial
  // velocity and angular velocity at t=0.
  if (t < 0) return outer * (1 - slope * t) ** 2 - radius(start, t - approach)
  const u = clamp(t / join, 0, 1)
  return (outer - captureRadius) * (1 - u) ** 2 * (1 + u)
}

function integrate() {
  const arc = new Float64Array(60 * join + 1)
  for (let i = 1; i < arc.length; i++) {
    const t = (i - 0.5) / 60
    const r = fall(t) + radius(start, t - approach)
    arc[i] = arc[i - 1] + rate / (60 * r * sqrt(r))
  }
  return arc
}

let path: Float64Array | undefined
function arrival(t: number) {
  if (t < 0) return rate * ((1 - slope * t) ** -2 - 1) / (speed * sqrt(outer))
  const arc = path ??= integrate()
  if (t >= join) return arc[arc.length - 1] + sweep(start, t - approach) - sweep(start, join - approach)
  const u = t * 60
  const i = Math.floor(u)
  return arc[i] + (arc[i + 1] - arc[i]) * (u - i)
}

// For q on the leading (+) or trailing (-) side, the time it reaches
// the disk is touchdown - 4q - k q². Inner parcels land first. Invert
// this same map for the two moving shocks. Round off the last half
// second so they approach the center without a singular velocity.
const touchdown = 56
const inner = 30
const outerWing = 18

function writeContacts(out: Float32Array, t: number, distance: number) {
  const until = touchdown - t
  const d = 0.5 * (until + sqrt(until * until + 1.1))
  const leading = (sqrt(4 + inner * d) - 2) / inner
  const trailing = -(sqrt(4 + outerWing * d) + 2) / outerWing
  const flash = Math.exp(-0.44 * (t - 34.6) ** 2)
  const burst = Math.exp(-0.56 * (t - 52.1) ** 2)
  out[contactOffset] = 0.5 * sections * (1 + Math.min(1, leading))
  out[contactOffset + 1] = 0.5 * sections * (1 + max(-1, trailing))
  out[contactOffset + 2] = flash
  out[contactOffset + 3] = burst
  const wake = 0.24 * smooth(clamp((14.2 - distance) / 6.9, 0, 1))
  const cool = 1 - smooth(clamp((t - 56) / 10, 0, 1))
  out[26] = cool * (wake + 0.24 * out[22] + 0.91 * flash + 1.47 * burst)
}

// The film score and offline listening checks follow the same two
// pressure fronts, independent of the slower residual glow at index 26.
export function contactStrength(data: Float32Array) {
  return Math.max(0.73 * data[contactOffset + 2], data[contactOffset + 3])
}

export class Inspiral {
  readonly lead: number
  private phase: number
  private face: number

  constructor(yaw: number, latitude: number, camera?: Float32Array, opening = false) {
    // Start beyond the left limb on the far half of the disk.
    // The launch view sets the bearing, approach distance and face.
    // The disk sets the orbital plane, angular speed and direction.
    this.face = latitude < 0 ? -1 : 1
    const bearing = yaw - 1.77
    this.lead = camera ? leadTime(camera, bearing, this.face, opening) : 0
    this.phase = bearing - arrival(-this.lead)
  }

  write(out: Float32Array, age: number) {
    const t = age - approach
    const center = this.phase + arrival(age)
    const excess = fall(age)
    const distance = radius(start, t) + excess
    // Before release, the near and far sides separate along the
    // radial tidal axis. Continue on their own Keplerian orbits from
    // this wider base. The center follows the same path throughout.
    const pull = smooth(clamp((t - 1) / 14, 0, 1))
    // Tidal shear draws the thin atmosphere far ahead of the body.
    // Most mass stays close to the center until the second passage.
    const width = stellarRadius * (1 + 1.12 * pull)
    const wing = smooth(clamp((t - 2) / 8, 0, 1))
    for (let j = 0; j <= sections; j++) {
      const q = 2 * j / sections - 1
      const tidalRadius = width + (0.88 + 0.094 * q) * q * q * wing
      const initial = start - tidalRadius * q
      const r = radius(initial, t) + excess
      // The tenuous outer layers lose cohesion first. Freed material
      // on the inward face gains phase, the opposite side lags behind.
      const shell = Math.abs(q)
      const free = releaseCore - releaseSpread * shell * (1.52 - 0.52 * shell)
      const k = clamp(t - free + 2, 0, 4)
      const release = t - k * k / 8 - max(0, t - free - 2)
      const angle = center + (sweep(initial, t) - sweep(initial, release)) - (sweep(start, t) - sweep(start, release))
      const fallRate = q < 0 ? outerWing : inner
      const gap = (t - touchdown + q * (4 + q * fallRate)) * 0.34
      // Outer material starts settling long before the core. It
      // arrives along a shallow arc rather than dropping at the rim.
      // The inner arm begins its plunge first. Its contact is
      // almost edge-on while the slower outer arm still hangs above.
      const fall = 1.37 + 5.43 * q * q + 2.14 * smooth(clamp((q + 0.07) / 0.21, 0, 1))
      const settled = smooth(clamp((gap + fall) / (fall + 0.2), 0, 1))
      const i = trackOffset + 4 * j
      out[i] = r * sin(angle)
      out[i + 1] = this.face * altitude * (1 - settled)
      out[i + 2] = r * cos(angle)
      out[i + 3] = gap
    }
    // The envelope comes off one orbit before the dense center
    // ruptures. Track its equivalent radius, shared by all fragments.
    const stripping = smooth(clamp((t - 8) / 26, 0, 1))
    const rupture = smooth(clamp((t - 43) / 10, 0, 1))
    // The visible surface breaks up before the last dense material
    // sinks. The remnant stays emissive as a volume inside the stream.
    const erosion = smooth(clamp((t - 5) / 11, 0, 1))
    out[remnantOffset] = stellarRadius
    out[remnantOffset + 1] = 1 + 0.033 * pull + 0.5 * stripping + 0.9 * rupture
    out[remnantOffset + 2] = 1.21 + 0.66 * rupture + 0.95 * smooth(clamp((t - 50) / 6, 0, 1))
    out[remnantOffset + 3] = erosion
    // Neighboring parcels share this release clock and drift law.
    out[shearOffset] = releaseCore
    out[shearOffset + 1] = releaseSpread
    out[shearOffset + 2] = -1.5 * rate
    out[shearOffset + 3] = drift
    out[20] = t
    out[21] = (1 - 0.22 * stripping) * (1 - smooth(clamp((t - 52) / 5, 0, 1)))
    out[22] = stripping
    out[23] = rupture
    out[24] = distance
    out[25] = center
    out[27] = this.face
    writeContacts(out, t, distance)
  }
}
