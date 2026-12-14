import { ease, integratedRamp, ramp } from '../flight/geometry.ts'

const { sin, cos } = Math
const reach = 15
export const vaultPrefix = 44
const rings = vaultPrefix + 4 * (2 * reach + 1)
export const vaultFloats = rings + 5 * 8

// Let the vault open to the music, but fly at full speed through
// successive galleries. The shutter follows dz/ds, in banks per second.
function path(t: number, seconds: number) {
  const age = seconds - 64
  const braking = Math.max(0, age - 28)
  const travel = age * (1.14 + 0.0108 * age) - 0.95 * integratedRamp(braking, 14)
  const speed = 1.14 + 0.0216 * age - 0.95 * ramp(0, 14, braking)
  const angle = -0.32 + 0.142 * age + 0.27 * sin(0.38 * age)
  const shift = (0.23 - 0.13 * ramp(21.1, 28.1, t)) * sin(0.23 * age - 0.64)
  // Sweep along a wall, cross the opening and rise under a lintel.
  // Vary the heading and elevation independently of the pitch of the banks.
  const lean = 0.87 * ramp(14.5, 16.9, t) * (1 - ramp(24.5, 27.2, t))
  const yaw = 0.386 * age + 0.48 * sin(0.296 * age)
  return {
    t, travel, speed, angle, shift,
    x: ease(0.42 * sin(0.63 * age), 0.91 * cos(yaw), lean),
    y: ease(0.33 * cos(0.35 * age), 0.93 * sin(yaw), lean),
  }
}

// Unit normal, opening and half thickness of each pair of slabs.
// Parallel groups interrupt the spiral. Each ends with a high lintel.
function section(f: Float32Array, i: number, id: number, p: ReturnType<typeof path>) {
  const { travel, t, shift } = p
  const breathing = 0.25 * cos(0.67 * id + 0.079 * travel) + 0.36 * cos(0.21 * id + 0.42 * t)
  // The far end opens first, so reflected light cannot eclipse the
  // beacon when we skim the last inner wall.
  const parting = 5.8 * ramp(22.48, 28.9, t + 0.154 * (id - travel))
  let aperture = 1.62 + breathing
  let a = p.angle
  const group = Math.floor(id / 17)
  const step = id - 17 * group
  if (step >= 4 && step <= 9) {
    aperture = 1.23 + 0.29 * breathing + (step === 9 ? 0 : 0.23 * Math.max(0, step - 5))
    a += 0.88 * group + (step === 9 ? 0.81 : 0.105 * (step - 6) - 0.584)
  } else {
    a += Math.PI * 0.5 * id + shift * (id - travel) + 0.24 * sin(0.37 * id - 0.64 * t)
  }
  f[i] = cos(a)
  f[i + 1] = sin(a)
  f[i + 2] = aperture + parting
  f[i + 3] = 0.312 + 0.084 * sin(2.17 * id)
}

// Unit normal and radius of each ring, then its brightest direction
// in that plane and the color phase. Reflection and sky share them.
function gate(f: Float32Array, time: number) {
  // The orbital planes keep precessing as the lens climbs from the sea.
  const elapsed = f[3] - 150
  const t = time + 0.226 * elapsed + 0.48 * sin(0.19 * elapsed)
  f[42] = t
  for (let j = 0; j < 5; j++) {
    const i = rings + 8 * j
    const a = j * 1.151 + 0.218 * t
    const x = cos(a)
    const y = sin(a)
    const slope = (0.32 + 0.29 * j) * sin(0.22 * t - 0.63 * j + 0.41)
    const z = 1 / Math.sqrt(1 + slope * slope)
    const sun = j * 2.73 + 0.37 * t
    const u = sin(sun)
    const v = z * cos(sun)
    f[i] = x * slope * z
    f[i + 1] = y * slope * z
    f[i + 2] = z
    f[i + 3] = 5.6 + 0.44 * j + 0.14 * j * j
    f[i + 4] = -y * u - x * v
    f[i + 5] = x * u - y * v
    f[i + 6] = slope * v
    f[i + 7] = ramp(-0.78, 0.46, sin(3.75 * j + 0.23 * t))
  }
}

// The 31 gallery banks have parted by t=29.2. During the survey
// their first three slots carry the position and rotations of the
// galaxy. The coast still owns the ring block during the crossfade.
export const galaxyFloats = vaultPrefix + 12

function galaxy(f: Float32Array, t: number) {
  const age = t - 40
  const seconds = f[3]
  const rise = ramp(39, 46.2, t)
  const survey = ramp(39.6, 47, t)
  const dive = ramp(47.8, 56.85, t)
  const scale = 1 - 0.292 * rise + 0.046 * ramp(46.2, 51.31, t)
  // Keep the gate and cloud crossfades on cue. Give the run in from
  // the coast more depth, then accelerate again through the core.
  const launch = 1 + 0.39 * (1 - ramp(40.08, 45.9, t)) + 0.29 * (1 - ramp(48.08, 53.47, t))
  const fall = 5.37 * ramp(52.3, 66.4, t) + 3.61 * ramp(54.1, 63.9, t)
  const distance = 38 * 2 ** (-0.238 * age) * scale * launch - fall
  const bank = ease(0.41 + 0.57 * sin(0.32 * age + 0.31),
    0.081 + 0.203 * sin(0.61 * (t - 57.63)), ramp(50.5, 57.8, t))
  // Show the spiral face on, skim an outer arm and rise above it
  // before dropping into the gap between the two stellar nurseries.
  const skim = ramp(44.27, 48.5, t) - ramp(48.5, 51.6, t)
  const plane = -0.67 - 0.418 * survey + 1.028 * dive + 0.181 * ramp(55.6, 63.7, t) + 0.87 * skim
  const angle = ease(-0.47 + 0.19 * sin(0.47 * age - 1.3), plane, ramp(38.4, 41.9, t))
  const arc = (0.56 + 0.74 * (survey - dive)) * sin(0.443 * age)

  // The galaxy turns in real seconds. Ease off the orbital sweep
  // near the center and thread a half turn between the two suns.
  const approach = seconds - 211
  const exit = seconds - 229
  const turn = ramp(215.8, 224.1, seconds)
  const orbit = 0.023 * (seconds - 219) + 0.044 * (approach - Math.hypot(approach, 4))
    + 0.048 * (exit + Math.hypot(exit, 3.5)) - 0.62 * turn
    + 2.17 * (ramp(171, 214, seconds) - 1)
  const swing = 0.82 * (ramp(177, 191, seconds) - ramp(200, 209, seconds))
  const shoulder = 0.396 * (seconds - 201)
  const sweep = ramp(210, 215.5, seconds) - ramp(215.5, 221.5, seconds)
  const weave = Math.PI * turn
  const x = 0.535 * cos(0.532 * (t - 57.37)) * cos(weave)
  const y = 0.12 * sin(1.09 * (t - 55.1)) - 0.077
  const k = vaultPrefix
  f[k] = ease(arc, x, ramp(51, 55.6, t)) + 0.31 * sweep + swing * sin(shoulder)
  f[k + 1] = ease(0.36 * cos(0.69 * age), y, ramp(49.8, 54.8, t)) + 0.49 * sin(weave) + 0.61 * swing * cos(shoulder)
  f[k + 2] = -distance
  f[k + 3] = ramp(39.6, 42.52, t)
  f[k + 4] = cos(bank)
  f[k + 5] = sin(bank)
  f[k + 6] = cos(angle)
  f[k + 7] = sin(angle)
  f[k + 8] = cos(orbit)
  f[k + 9] = sin(orbit)
  f[k + 10] = 1 + 0.66 * ramp(51.1, 56.9, t)
  f[k + 11] = ramp(50.4, 54.61, t)
}

// Between chamber and performance, the same binding holds four
// crowns. Each signed angular sector has one transform in blade space.
// See Crown and Blade in descent.wgsl for the std140 layout.
const blades = vaultFloats + 4 * 8
export const crystalFloats = blades + (50 + 4 * 2) * 16
export const vaultUploads = [vaultPrefix, galaxyFloats, vaultFloats, crystalFloats]

function approach(f: Float32Array, t: number) {
  // Fly the length of the nave in real seconds. At the apse the last
  // four crowns keep their own spacing and open on the downbeat.
  const seconds = f[3]
  const join = ramp(262, 269, seconds)
  const age = t - 60
  const clock = ease(seconds - 260, age, join)
  // Row 3 follows the galaxy camera. Keep the reflection in step
  // with each rotating shard. The last receding ring still sweeps
  // past after the final four ahead start to spread apart.
  const retreat = 1 - ramp(267.35, 269, seconds)
  const opening = ramp(7.3, 12.7, clock)
  const closing = 1 - ramp(264, 269, seconds)
  f[galaxyFloats] = clock
  f[galaxyFloats + 1] = 0.002 + 0.008 * Math.max(retreat, ramp(8.65, 12.5, clock))
  f[galaxyFloats + 2] = Math.max((1.21 + 0.49 * ramp(260, 264, seconds)) * retreat, opening)
  f[galaxyFloats + 3] = Math.max((1.21 + 0.15 * ramp(260, 262.8, seconds)) * closing, opening)
  const lead = 267.06 - seconds
  const rush = 0.43 * (ramp(258, 263, seconds) - ramp(266, 269, seconds))
  const run = 0.596 * lead + 0.1 * sin(0.51 * lead) + 0.083 * sin(0.96 * lead) + rush
  const first = Math.min(0, Math.floor(2.3 - run) - 3)
  const sway = 0.248 * sin(0.46 * clock) + 0.125 * sin(0.739 * clock - 0.23)
  const plunge = Math.max(0, age - 8.66)
  const dist = 1.77 + 13 * 2 ** (-0.35 * age) - 0.565 * plunge ** 1.26 + 0.72 * ramp(13.1, 16.4, age)
  const wheel = ramp(-1.65, 2.36, age) * (1 - ramp(2.85, 9.58, age))
  const swing = ramp(2.95, 6.52, age)
  const tilt = 0.964 * ramp(-1.23, 1.91, age) * (1 - swing)
    - 0.566 * swing * (1 - ramp(6.52, 9.58, age))
  const fold = ramp(-1.4, 2.62, age) * (1 - ramp(5.1, 9.58, age))
  const aperture = ramp(-1.45, 1.72, age) * (1 - ramp(2.63, 9.95, age))
  const front = dist - 2.32 * wheel
  const gap = 1.58 + 0.51 * wheel
  const anchor = 1.32 * gap
  const depth = front * cos(tilt)
  const offset = front * sin(tilt)
  const travel = 0.17 * (1 - ramp(62, 69.1, t))
  const bearing = tilt - Math.atan2(anchor * sin(tilt), Math.max(0.1, front + anchor * cos(tilt)))
  f[36] = ease(0.094 * sin(0.39 * clock), travel * sin(0.37 * age - 0.59), join)
  f[37] = ease(0.091 * cos(0.61 * clock), travel * cos(0.51 * age), join)
  f[38] = ease(0.59 * sin(0.38 * clock), 0.48 * fold * sin(0.65 * age - 1.9), join)
  f[39] = ease(Math.atan(sway), bearing, join)
  // Keep passing facets inside the sphere of reflected light on
  // both sides. Follow the last cluster once the rear bank clears.
  f[40] = ease(0.52 * sway, offset, join)
  f[41] = first & 3 // next layer in depth order; the crystal eye stays on y = 0
  f[42] = ease(-1.13, -depth - 1.5 * gap, ramp(266.7, 269, seconds))
  const portal = depth + 0.47 * Math.max(0, 269 - seconds) ** 1.33
  return { age: clock, run, first, sway, join, gap, depth: portal, offset, aperture, fold }
}

function crown(f: Float32Array, track: ReturnType<typeof approach>, i: number, base: number) {
  const { age, gap, offset, depth, aperture, run, sway, join } = track
  const id = track.first + ((i - track.first) & 3)
  const q = id + run
  // Space out the farther layers. The center line weaves left and
  // right, but all the open throats meet the eye on the same axis.
  const z = id < 0 ? q * (2.35 + 0.19 * q * q) : depth + gap * i
  const angle = sway + 0.143 * sin(2.07 * id + 0.271 * age)
  const shear = ease(angle, offset / Math.max(1, z), join)
  const flute = 0.34 + 0.205 * sin(0.63 * id + 0.38 * age) + 0.17 * ramp(0.77, 1.99, q)
  const slot = id < 0 ? flute : aperture * (0.18 + 2.06 * Math.abs(i - 1.32))
  const fold = id < 0 ? 0.74 + 0.18 * sin(0.51 * id + 0.34 * age) : track.fold
  const unfurl = id < 0 ? 9.8 - 2.7 * q : age - 1.37 * i
  const scale = id < 0 ? 1.03 + 0.105 * cos(1.72 * id) : 1
  const phase = 0.59 * i + 0.11 * age
  const count = 8 + 3 * i
  const stride = Math.fround(Math.fround(2 * Math.PI) / count)
  const hand = i % 2 === 0 ? 1 : -1
  const shift = Math.fround(Math.fround(1.73) * i + (id < 0 ? 0.68 * sin(2.03 * id) : 0))
  const spin = Math.fround(hand * age * (0.148 + 0.029 * i) + shift + 0.26 * sin(phase))
  // atan2 covers [-π,π]. Rounding can select either endpoint, so
  // retain both and one guard instead of wrapping at the branch cut.
  const first = Math.floor((-Math.PI - spin) / stride)
  const k = vaultFloats + 8 * i
  f[k] = z
  f[k + 1] = shear
  f[k + 2] = spin
  f[k + 3] = stride
  f[k + 4] = Infinity
  f[k + 5] = -Infinity
  // The four slots cycle only in the dark. The last four stay lit,
  // including when seen from behind during the final opening.
  f[k + 6] = (id < 0 ? ramp(-1.53, -1.02, q) : 1) * (1 - ramp(1.72, 2.13, q))
  f[k + 7] = base - first
  const tangent = Math.tan(0.5 * stride)
  return { age, i, tangent, z, shear, slot, phase, count, stride, hand, shift, spin, fold, first, unfurl, scale }
}

// Bound signed slope z / hypot(x,y). Every tip has positive radial x.
// The norm lies between the linear x and the combination of vertex
// norms. Use the former on the side away from zero, even when a blade
// crosses z = 0. A small margin encloses float32 rounding.
function tip(f: Float32Array, k: number, x: number, y: number, z: number) {
  const margin = 0.0001
  const r = Math.sqrt(x * x + y * y) + margin
  const radial = x - margin
  const low = (z - margin) / (z < margin ? radial : r)
  const high = (z + margin) / (z > -margin ? radial : r)
  f[k + 11] = Math.min(f[k + 11], low * Math.abs(low))
  f[k + 15] = Math.max(f[k + 15], high * Math.abs(high))
}

function blade(f: Float32Array, k: number, c: ReturnType<typeof crown>, index: number) {
  const { age, i, tangent, z, shear, slot, phase, count, stride, hand, shift, spin, fold } = c
  const sector = index - Math.floor(index / count) * count
  const seed = Math.fround(shift + Math.fround(stride * sector))
  const wave = sin(2 * seed + age * 0.71)
  const spread = ramp(4.5, 10.7, c.unfurl + 0.77 * wave)
  const tilt = hand * (0.17 + 0.319 * wave - 0.71 * spread)
  const open = 0.054 + spread * (0.68 + 0.17 * wave)
  const length = c.scale * (1.46 - 0.097 * i + 0.114 * cos(4 * seed + 0.51 * age))
  const v = cos(tilt)
  const radius = open + length * v + slot
  const width = (radius - 0.72 * slot) * tangent * (0.9 + 0.072 * wave)
  const depth = 0.336 - 0.035 * i + 0.052 * wave
  const twist = 0.56 * fold * sin(1.3 * phase + 0.933 * age + 0.76 * seed)
  const heading = spin + 2 * Math.PI * sector / count
  const x = cos(heading)
  const y = sin(heading)
  const u = sin(tilt) // u, v pitch the long axis out of the radial plane
  const a = sin(twist) // a, b twist the blade about that axis
  const b = cos(twist)
  // Project onto radial, lateral and axial directions. Shear in
  // the radial plane keeps the tips within their angular sector.
  const axial = v - u * shear * x
  f[k] = v * x / length
  f[k + 1] = v * y / length
  f[k + 2] = (v * shear * x + u) / length
  f[k + 3] = width
  f[k + 4] = (-b * y - a * u * x) / width
  f[k + 5] = (b * x - a * u * y) / width
  f[k + 6] = (a * axial - b * shear * y) / width
  f[k + 7] = seed
  f[k + 8] = (a * y - b * u * x) / depth
  f[k + 9] = (-a * x - b * u * y) / depth
  f[k + 10] = (b * axial + a * shear * y) / depth
  const back = radius * u - z * v
  f[k + 12] = (-radius * v - z * u) / length
  f[k + 13] = back * a / width
  f[k + 14] = back * b / depth

  f[k + 11] = Infinity
  f[k + 15] = -Infinity
  for (let sign = -1; sign <= 1; sign += 2) {
    const l = sign * length, w = sign * width, h = sign * depth
    tip(f, k, radius + l * v, 0, z + l * u)
    tip(f, k, radius - w * a * u, w * b, z + w * a * v)
    tip(f, k, radius - h * b * u, -h * a, z + h * b * v)
  }
  const p = vaultFloats + 8 * i
  f[p + 4] = Math.min(f[p + 4], f[k + 11])
  f[p + 5] = Math.max(f[p + 5], f[k + 15])
}

function crystal(f: Float32Array, time: number) {
  const track = approach(f, time)
  let base = 0
  for (let i = 0; i < 4; i++) {
    const c = crown(f, track, i, base)
    const start = blades + 16 * base
    for (let j = 0; j < c.count; j++) blade(f, start + 16 * j, c, c.first + j)
    // The two wraparound sectors use exactly the same transforms.
    f.copyWithin(start + 16 * c.count, start, start + 32)
    base += c.count + 2
  }
}

// The shader follows up to 16 banks in either direction. Solve their
// common geometry once per frame. The 36 camera floats and the
// direct mote flag always overwrite the shared exterior lens buffer.
export class Vault {
  private data = new Float32Array(crystalFloats)
  private gallery = this.data.subarray(0, vaultFloats)
  private survey = this.data.subarray(0, galaxyFloats)
  private prefix = this.data.subarray(0, vaultPrefix)
  readonly byteLength = this.data.byteLength

  private layout(t: number, cue: number) {
    if (t > 56.5 && cue < -1.8) return this.data
    if (t > 43.01 && t < 64.1) return this.survey
    // Enclose the full chamber and coast crossfades in inward().
    return t >= 13.77 && t <= 43.01 ? this.gallery : this.prefix
  }

  uniforms(frame: Float32Array<ArrayBuffer>, directMotes = false) {
    const t = -frame[32]
    const f = this.layout(t, frame[18])
    f.set(frame)
    // Only the middle of the crossfade needs both sets of geometry.
    // Reset the unused part too, so a seek matches sequential flight.
    f.fill(0, 36, vaultFloats)
    f[43] = Number(directMotes)
    if (f === this.data) crystal(f, t)
    if (t > 34.5 && t < 64.1) galaxy(f, t)
    if (f !== this.gallery) return f
    if (t >= 22.94) gate(f, t)
    if (t > 29.2) return f
    const p = path(t, f[3])
    const base = Math.floor(p.travel + 0.5)
    f[36] = p.travel
    f[37] = p.speed
    f[38] = base
    f[39] = p.angle
    f[40] = p.x
    f[41] = p.y
    for (let k = -reach; k <= reach; k++) section(f, vaultPrefix + 4 * (k + reach), base + k, p)
    return f
  }
}
