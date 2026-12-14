import type { Vec } from '../flight/geometry.ts'
import { hips, head, nose, mic, mouth, teeth, tongue, left, right, type Side } from './joints.ts'
import { Model, material as m, type Color } from './geometry.ts'
import { bib, cheek, cream, digit, enamel, face, groom, honey, lining, muzzle, snout, tongueColor } from './coat.ts'

const center: Vec = [0, 0, 0]
const rose: Vec = [0.977, 0.291, 0.243]
const berry: Vec = [0.76, 0.119, 0.091]
const chestnut: Vec = [0.128, 0.029, 0.014]
const gloss: Vec = [1, 0.967, 0.856]

function coat(model: Model, joint: number, origin: Vec, size: Vec, paint: Color,
  detail: number, locks: number, length: number, slope = 0) {
  const skin = model.oval(joint, m.coat, origin, size, paint, detail, { slope })
  groom(model, joint, skin, locks, length)
}

function features(model: Model, part: Side) {
  const { sign, ear, eye, brow } = part
  coat(model, ear, center, [0.235, 0.279, 0.129], honey, 34, 1060, 0.039)
  model.oval(ear, m.velvet, [0, 0, 0.106], [0.181, 0.222, 0.166], lining, 36, { dimple: 0.62 })
  model.oval(eye, m.eye, center, [0.165, 0.192, 0.101], [0.024, 0.007, 0.016], 44)
  model.oval(eye, m.eye, [0, 0.008, 0.035], [0.147, 0.164, 0.081], [0.002, 0.001, 0.003], 36)
  model.oval(eye, m.glint, [-0.045, 0.081, 0.098], [0.039, 0.043, 0.019], gloss, 20)
  model.oval(eye, m.glint, [0.057, 0.022, 0.109], [0.015, 0.017, 0.011], gloss, 14)
  model.curve(brow, m.brow, chestnut, 0.021,
    [-0.11 * sign, -0.032, 0], [0, 0.047, 0.017], [0.112 * sign, -0.038, 0])
  coat(model, part.cheek, center, [0.397, 0.304, 0.289], cheek(sign), 44, 2480, 0.045, 0.07)
  for (let i = 0; i < 3; i++) {
    const h = (1.2 - i) * 0.085
    model.curve(part.cheek, m.whisker, cream, 0.0063,
      [0.066 * sign, 0.017 + 0.23 * h, 0.279],
      [0.334 * sign, 0.019 + 0.85 * h, 0.347],
      [(0.662 - 0.024 * i) * sign, -0.032 + 1.96 * h, 0.291])
  }
  coat(model, head, [sign * 0.119, -0.108, 0.746], [0.172, 0.119, 0.116], muzzle(sign), 28, 610, 0.026)
}

function smile(model: Model) {
  model.oval(mouth, m.mouth, center, [0.164, 0.14, 0.071], [0.119, 0.008, 0.021], 40, { slope: -0.16 })
  model.oval(tongue, m.satin, center, [0.103, 0.055, 0.034], tongueColor, 26)
  for (const sign of [-1, 1]) {
    model.oval(teeth, m.ivory, [sign * 0.042, 0, 0], [0.04, 0.047, 0.024], enamel, 20,
      { tilt: 0.077 * sign, power: 0.71 })
  }
  model.oval(nose, m.satin, center, [0.097, 0.059, 0.065], snout, 32, { slope: -0.264 })
  model.oval(nose, m.glint, [-0.026, 0.023, 0.059], [0.016, 0.008, 0.004], [0.48, 0.198, 0.169], 12)
}

function limbs(model: Model, { foot, ankle, upper, lower }: Side) {
  // Stretch radii along the joint axis so the elbow, heel and wrist
  // remain inside the sleeve throughout the contact cycle.
  coat(model, ankle, center, [0.167, 0.732, 0.155], cream, 22, 330, 0.028)
  coat(model, upper, center, [0.153, 0.843, 0.147], honey, 22, 530, 0.031, 0.038)
  // The wrist pivot sits at +0.5 along the forearm. End the sleeve
  // just inside the palm as the hand stretches toward the microphone.
  coat(model, lower, [0, -0.153, 0], [0.133, 0.606, 0.135], honey, 22, 450, 0.029, 0.157)
  coat(model, foot, [0, 0.094, -0.112], [0.216, 0.169, 0.183], cream, 24, 510, 0.039)
  model.oval(foot, m.velvet, center, [0.18, 0.105, 0.206], rose, 22)
  for (const s of [-1, 0, 1]) {
    model.oval(foot, m.velvet, [s * 0.105, -0.018, s ? 0.162 : 0.181],
      [0.076, 0.084, 0.119], digit(0), 16)
  }
}

function paws(model: Model) {
  model.oval(left.hand, m.velvet, center, [0.132, 0.14, 0.116], rose, 24)
  model.oval(left.hand, m.velvet, [0, -0.021, 0.096], [0.071, 0.066, 0.028], berry, 18)
  model.oval(left.hand, m.velvet, [0.109, 0.013, 0.026], [0.053, 0.082, 0.064], rose, 16, { tilt: -0.68 })
  model.oval(right.hand, m.velvet, [0.027, 0, -0.036], [0.104, 0.124, 0.098], rose, 24)
  model.oval(right.hand, m.velvet, [-0.103, 0.034, -0.024], [0.047, 0.081, 0.063], rose, 16, { tilt: -0.46 })
  for (const j of [-1, 0, 1]) {
    model.oval(left.hand, m.velvet, [j * 0.071, j ? 0.108 : 0.128, 0.047],
      [0.054, 0.103, 0.061], digit(0), 18, { tilt: -0.232 * j })
    model.oval(right.hand, m.velvet, [0.007, j * 0.068, 0.069],
      [0.103, 0.044, 0.059], digit(1), 18, { tilt: 0.073 })
  }
}

function microphone(model: Model) {
  const gold: Vec = [0.812, 0.366, 0.064]
  const nickel: Vec = [0.454, 0.467, 0.575]
  const stem: Vec = [0.014, 0.009, 0.027]
  model.collar(mic, 0.04, 0.51, 0.044, 0.06, stem)
  model.oval(mic, m.metal, [0, -0.213, 0], [0.044, 0.011, 0.044], stem, 16)
  model.collar(mic, -0.193, 0.025, 0.051, 0.051, nickel)
  model.collar(mic, 0.23, 0.016, 0.064, 0.066, gold)
  model.collar(mic, 0.257, 0.016, 0.065, 0.067, nickel)
  model.collar(mic, 0.305, 0.078, 0.069, 0.102, gold)
  model.oval(mic, m.grille, [0, 0.463, 0], [0.148, 0.157, 0.148], nickel, 44)
}

export function buildSinger(compact: boolean) {
  const model = new Model(compact)
  coat(model, hips, [0, -0.057, 0], [0.697, 0.819, 0.614], bib, 64, 12500, 0.067, 0.146)
  coat(model, hips, [0, -0.43, -0.57], [0.112, 0.121, 0.118], cream, 19, 214, 0.031)
  coat(model, head, [0, 0.012, 0], [0.914, 0.789, 0.781], face, 84, 19760, 0.056, 0.156)
  for (const part of [left, right]) {
    features(model, part)
    limbs(model, part)
  }
  paws(model)
  smile(model)
  microphone(model)
  return model.finish()
}
