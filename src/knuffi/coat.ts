import { clamp, dot, smooth, zero, type Vec } from '../flight/geometry.ts'
import { material, unit, type Mesh, type Model, type Surface } from './geometry.ts'
import { head, left, right } from './joints.ts'

const { abs, sin, cos, sqrt } = Math
const spiral = Math.PI * (3 - sqrt(5))
const fade = (x: number) => smooth(clamp(x, 0, 1))

export const cream: Vec = [1, 0.86, 0.684]
export const honey: Vec = [0.84, 0.204, 0.033]
const orange: Vec = [0.595, 0.117, 0.013]
const gold: Vec = [0.99, 0.368, 0.066]
const blush: Vec = [1, 0.223, 0.176]

function dye(a: Vec, b: Vec, t: number, shade = 1, out = zero()): Vec {
  out[0] = (a[0] + t * (b[0] - a[0])) * shade
  out[1] = (a[1] + t * (b[1] - a[1])) * shade
  out[2] = (a[2] + t * (b[2] - a[2])) * shade
  return out
}

export function bib(x: number, y: number, z: number, out = zero()) {
  const white = fade((z - 0.48 - 0.18 * y + 0.038 * sin(7 * x + 6 * y)) / 0.14)
  return dye(orange, cream, white, 0.82 + 0.18 * fade((0.64 - y) * 3.3), out)
}

export function face(x: number, y: number, z: number, out = zero()) {
  const a = abs(x)
  const mask = fade((0.19 - y - 0.5 * a + 0.087 * sin(7.6 * a)) / 0.106)
  const blaze = fade((0.146 - 0.069 * y + 0.018 * cos(13 * y) - a) / 0.056)
  const front = fade((z - 0.18) * 2)
  const eye = Math.exp(-19 * ((a - 0.495) ** 2 + (y - 0.191) ** 2))
  const chin = Math.exp(-12 * a ** 2 - 27 * (y + 0.325) ** 2)
  const shade = (1 - front * (0.51 * eye + 0.39 * chin)) * (0.75 + 0.25 * fade((y + 0.661) * 3))
  const ginger = dye(orange, gold, clamp(0.55 - 0.46 * a + 0.28 * y, 0, 1), 1, out)
  return dye(ginger, cream, Math.max(mask, blaze) * fade((z - 0.05) / 0.221), shade, out)
}

export function cheek(side: number) {
  return (x: number, y: number, z: number, out = zero()) => {
    const spot = 5.7 * (x - 0.16 * side) ** 2 + 19 * (y - 0.155) ** 2
    const edge = fade(1.38 - spot) * fade((z - 0.5) * 4)
    const shade = 0.73 + 0.27 * fade((z + side * x * 0.75) * 1.44)
    return dye(cream, blush, 0.91 * edge, shade, out)
  }
}

export function muzzle(sign: number) {
  return (x: number, y: number) => {
    const shade = Math.exp(-3 * (x + 0.64 * sign) ** 2 - 5 * (y - 0.51) ** 2)
    return dye([0.86, 0.51, 0.313], cream, 0.79 + 0.207 * y, 1 - 0.56 * shade)
  }
}

// These marks are baked into the vertex colors once, so grooves in
// the pads and the shading inside the ears cost no extra draw calls.
export function lining(_x: number, y: number, z: number) {
  const hollow = fade((z - 0.748) * 4.26) * (0.77 + 0.25 * y)
  return dye([1, 0.331, 0.249], [0.404, 0.033, 0.04], hollow, 0.65 + 0.35 * fade(z * 2.05))
}

export function digit(axis: number) {
  return (x: number, y: number, z: number) => {
    const fold = fade((abs(axis ? y : x) - 0.44) * 2.6)
    return dye([0.88, 0.158, 0.129], [1, 0.36, 0.298], fade(z), 1 - 0.51 * fold)
  }
}

export function snout(x: number, y: number, z: number) {
  const nostril = Math.exp(-21 * (abs(x) - 0.51) ** 2 - 26 * (y + 0.161) ** 2) * fade(z * 2)
  return dye([0.486, 0.029, 0.052], [0.906, 0.167, 0.123], 0.51 + 0.48 * y, 1 - 0.75 * nostril)
}

export function tongueColor(x: number, y: number) {
  const groove = Math.exp(-44 * x * x) * fade((y + 0.67) * 1.55)
  return dye([1, 0.124, 0.157], [0.62, 0.023, 0.065], 0.42 + 0.4 * y, 1 - 0.41 * groove)
}

export function enamel(x: number, y: number) {
  const root = fade(y + 0.084) + 0.51 * fade((abs(x) - 0.64) * 2.8)
  return dye([1, 0.964, 0.867], [0.554, 0.305, 0.188], Math.min(root, 1))
}

function trim(joint: number, p: Vec) {
  if (joint === left.lower || joint === right.lower) return 1 - 0.69 * fade((p[1] - 0.11) * 3)
  if (joint === left.ear || joint === right.ear) return 1 - 0.68 * fade((p[2] - 0.057) * 19)
  if (joint !== head || p[2] < 0.43) return 1
  const eye = ((abs(p[0]) - 0.402) / 0.177) ** 2 + ((p[1] - 0.132) / 0.199) ** 2
  const lip = (p[0] / 0.249) ** 2 + ((p[1] + 0.211) / 0.24) ** 2
  return 0.18 + 0.82 * fade((Math.min(eye, lip) - 0.6) * 1.44)
}

function shift(p: Vec, v: Vec, amount: number, out: Vec) {
  out[0] = p[0] + amount * v[0]
  out[1] = p[1] + amount * v[1]
  out[2] = p[2] + amount * v[2]
}

function tilt(p: Vec, v: Vec, amount: number, out: Vec) {
  shift(p, v, amount, out)
  unit(out[0], out[1], out[2], out)
}

// Every tapered lock now holds its width in projection. Half as many
// strands suffice for the same coat density and triangle budget.
export function groom(model: Model, joint: number, surface: Surface, amount: number, length: number) {
  const count = Math.round(amount * (model.compact ? 0.18 : 0.5))
  const spread = model.compact ? 1.31 : 1
  let seed = 796103 + joint * 1949 + amount
  const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296)
  const grain = zero(), tangent = zero(), direction = zero(), tip = zero(), tipNormal = zero()

  function tuft(i: number, mesh: Mesh) {
    // Jitter a Fibonacci sphere to distribute the tufts up to the poles.
    const y = 2 * (i + 0.1 + 0.8 * random()) / count - 1
    const r = sqrt(1 - y * y)
    const theta = i * spiral + (random() - 0.5) * 0.102
    const x = r * cos(theta), z = r * sin(theta)
    const { p, n, rgb } = surface(x, y, z)
    const curl = sin(16 * x + 3 * z + sin(14 * y)) + sin(21 * z - 11 * y)
    grain[0] = 0.36 * x + 0.066 * curl + 0.22 * (random() - 0.5)
    grain[1] = -0.65 + 0.31 * random() + 0.11 * curl
    grain[2] = -0.38 + 0.3 * random()
    shift(grain, n, -dot(grain, n), tangent)
    tilt(tangent, n, 0.44 + 0.51 * random(), direction)
    const width = spread * (0.0042 + 0.0053 * random())
    shift(p, direction, length * (0.41 + 0.96 * random()) * trim(joint, p), tip)
    const gain = 0.684 + 0.574 * random() + 0.074 * curl
    tilt(n, tangent, 0.29, tipNormal)
    const a = mesh.hair(joint, material.lock, p, n, rgb, direction, width, 0.76 * gain)
    const b = mesh.hair(joint, material.lock, tip, tipNormal, rgb, direction, 0.075 * width, 1.47 * gain)
    mesh.connect(a, b)
  }

  for (let start = 0; start < count; start += 640) {
    const end = Math.min(count, start + 640)
    model.add(4 * (end - start), 2 * (end - start), mesh => {
      for (let i = start; i < end; i++) tuft(i, mesh)
    }, 1)
  }
}
