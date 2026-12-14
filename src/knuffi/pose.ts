import { clamp, ease, ramp, smooth, type Vec } from '../flight/geometry.ts'
import { accent, phrasing } from './phrasing.ts'
import { expression as voice, refrain } from '../music/voice.ts'
import { Palette, count, offset, root, hips, head, nose, mouth, teeth, tongue, mic, left, right, type Side } from './joints.ts'
import { sole, steps } from './steps.ts'

const { sin, cos, PI, max } = Math
const unit = (v: number) => clamp(v, 0, 1)

// A plosive opens the jaw in two frames. Spread the weight of that
// accent over 120 ms for the head, cheeks and microphone. Sampling the
// score symmetrically keeps the pose exact on pause, seek and replay.
function pressure(t: number, emphasis: number) {
  let sum = 5 * emphasis
  for (let i = 1; i <= 4; i++) {
    const dt = 0.015 * i
    sum += (5 - i) * (voice(t - dt).emphasis + voice(t + dt).emphasis)
  }
  return sum / 25
}

// Negative song time is an unhurried entrance. From the first downbeat
// on, all motion is periodic over 64 beats, including the little turn.
function choreography(frame: Float32Array) {
  const t = frame[18]
  const beat = 2 * t
  const feet = steps(t)
  const { groove, turn, leap } = feet
  const phase = PI * beat
  const line = sin(phase / 8)
  const theme = sin(phase / 32)
  const swing = sin(phase - 0.21)
  const hop = 0.5 - 0.5 * cos(2 * phase - 0.62)
  const breathe = cos(phase / 4)
  const ready = accent(t, -0.48, 0.47)
  const stress = pressure(t, frame[26])
  const weight = accent(beat, 38.81, 0.31) + accent(beat, 41.16, 0.32)
  const phrase = phrasing(t)
  return { t, beat, feet, groove, turn, leap, phase, line, theme, swing, hop, breathe, ready, stress, weight, phrase }
}
type Dance = ReturnType<typeof choreography>

function sway(p: Palette, d: Dance) {
  const { groove, leap, turn, swing, phase, hop, line, stress, breathe, ready } = d
  const { high, offer, wind, dip } = d.phrase
  const step = groove * (1 - leap) * (1 - 0.39 * high - 0.74 * dip)
  const up = step * hop
  const bob = 0.104 * up + 0.199 * leap - 0.058 * d.weight - 0.045 * ready - 0.064 * dip - 0.031 * wind
  const stretch = 0.012 * breathe + 0.056 * up - 0.037 * d.weight - 0.025 * dip
  const shimmy = step * (0.087 * swing + 0.039 * line)
  const tilt = 0.118 * step * cos(phase - 0.06) + 0.034 * breathe - 0.077 * high + 0.056 * offer
  const swivel = 0.162 * swing * step + 0.074 * line - 0.31 * wind
  p.pose(hips, root, [shimmy, 0.975 + bob, 0.041 * line],
    0.034 * cos(2 * phase) * step + 0.158 * dip, swivel + turn, tilt,
    [1.018 - 0.52 * stretch, 0.968 + stretch, 1.012 - 0.37 * stretch])
  const nod = step * 0.081 * sin(2 * phase - 1.13)
  const pitch = -0.033 + nod - 0.074 * stress - 0.115 * ready + 0.042 * breathe - 0.182 * high + 0.236 * dip
  const roll = -0.067 * cos(phase - 0.91) * step + 0.081 * line + 0.1 * ready + 0.085 * offer
  p.pose(head, hips, [0, 0.858 + 0.024 * sin(2 * phase - 1.32) * step + 0.015 * breathe, 0.044],
    pitch, -0.6 * swivel + 0.087 * d.theme, roll)
}

// Mouth shape and singing strength come directly from the voice, so
// muting, pausing or changing playback speed never starts a second clock.
function sing(p: Palette, frame: Float32Array, d: Dance) {
  const open = frame[24]
  const wide = frame[25]
  const smile = 0.68 + 0.48 * wide + 0.08 * open
  const inhale = 0.19 * d.ready
  const vowel = open + inhale
  p.pose(nose, head, [0, -0.021 + 0.018 * vowel, 0.85], 0.09 * vowel, 0, 0, [1, 1 + 0.18 * d.breathe, 1])
  p.pose(mouth, head, [0, -0.228 - 0.057 * vowel, 0.788], 0, 0, 0,
    [smile, 0.115 + 1.034 * vowel, 0.67 + 0.33 * vowel])
  // Seat the roots behind the muzzle. The tongue follows the lower
  // lip while the incisors remain attached to the upper jaw.
  p.pose(teeth, head, [0, -0.204 + 0.015 * vowel, 0.839 + 0.007 * vowel], -0.35)
  p.pose(tongue, head, [0, -0.235 - 0.151 * vowel, 0.789 + 0.047 * vowel], 0.12 * vowel, 0, 0,
    [0.58 + 0.41 * wide, 0.017 + 0.95 * vowel, 0.68 + 0.32 * vowel])
}

function expression(p: Palette, side: Side, d: Dance) {
  const s = side.sign
  const b = d.beat % 16
  const blink = accent(b, 2.16 + d.theme * 0.36, 0.22) + accent(b, 7.78, 0.165) +
    accent(b, 13.12 + d.theme * 0.45, 0.21) + accent(b, -3.72, 0.22)
  const wink = s < 0 ? accent(d.beat, 21.37, 0.53) + accent(d.beat, -1.91, 0.35) : 0
  // Close the lids as the singer launches into the spin. Flatten each
  // eye in depth as well as height, keeping its profile close to the fur.
  const jump = smooth(clamp((d.leap - 0.19) / 0.47, 0, 1))
  const { dip, high } = d.phrase
  const shut = max(blink, wink, jump, ramp(0.67, 0.97, dip))
  const twitch = accent(b, 5.29 + 0.47 * s, 0.38) + accent(b, -6.1 + s * 0.4, 0.34)
  const ear = 0.55 + 0.082 * d.groove * sin(2 * d.phase - 1.4) + 0.251 * twitch - 0.117 * high + 0.147 * dip
  p.pose(side.ear, head, [s * 0.621, 0.531, -0.039], 0.031 * d.breathe, s * 0.38, -s * ear)
  p.pose(side.eye, head, [s * 0.397, 0.137 - 0.024 * shut, 0.69 - 0.0015 * shut],
    -0.077, s * (0.34 + 0.087 * shut), s * 0.051,
    [1, (1 - 0.96 * shut) * (0.993 + d.stress * 0.08), 1 - 0.765 * shut])
  const lift = d.stress * 0.035 - 0.068 * wink + d.ready * 0.05 + 0.013 * d.line * s + 0.036 * high
  p.pose(side.brow, head, [s * 0.389, 0.43 + lift, 0.56 - 0.68 * lift], -0.45, s * 0.46,
    -0.067 * s + 0.13 * d.theme)
  const puff = 0.032 * d.stress + 0.027 * d.ready
  p.pose(side.cheek, head, [s * (0.512 + 0.47 * puff), -0.2 + 0.019 * shut, 0.459], 0, 0, 0,
    [1 + puff, 1 + 0.59 * puff, 1 + puff])
}

function reach(p: Palette, side: Side, elbow: Vec) {
  p.limb(side.upper, hips, [side.sign * 0.495, 0.189, 0.192], elbow)
  p.limb(side.lower, -1, p.point(hips, elbow), p.point(side.hand, [0, 0, 0]))
}

type Arm = { hand: Vec, elbow: Vec, angles: Vec }
const toHeart: Arm = { hand: [-0.237, 0.047, 0.747], elbow: [-0.714, -0.086, 0.498], angles: [-0.14, 0.61, -0.93] }
const palmUp: Arm = { hand: [-1.15, 0.164, 0.552], elbow: [-0.88, 0.02, 0.377], angles: [-0.64, -0.433, 1.12] }
const overhead: Arm = { hand: [-1.245, 0.89, 0.39], elbow: [-0.936, 0.427, 0.294], angles: [-0.66, -0.48, 0.22] }

function move(arm: Arm, target: Arm, amount: number) {
  if (!amount) return
  for (let i = 0; i < 3; i++) {
    arm.hand[i] = ease(arm.hand[i], target.hand[i], amount)
    arm.elbow[i] = ease(arm.elbow[i], target.elbow[i], amount)
    arm.angles[i] = ease(arm.angles[i], target.angles[i], amount)
  }
}

function gesture(p: Palette, d: Dance, swing: number, pulse: number) {
  const wave = accent(d.t, -1.23, 1.1)
  const cue = accent(d.beat, 3.34, 1.62) + accent(d.beat, 11.64, 1.91)
  const beat = 0.39 + 0.241 * swing + 0.14 * d.theme
  const raise = ease(0.78 * wave, ease(beat, 1, cue), d.groove)
  const point = 0.759 - 0.57 * raise + 0.32 * wave * sin(2 * d.phase)
  // Lift behind the whiskers, then scoop under the cheek on the
  // way to the bib. Interpolate elbow and wrist in the same space.
  const arm: Arm = {
    hand: [-0.882 - 0.381 * raise, 0.019 + 0.719 * raise, 0.57 - 0.155 * raise],
    elbow: [-0.802 - 0.143 * raise, -0.057 + 0.365 * raise, 0.39 - 0.11 * raise],
    angles: [-0.24 - 0.205 * raise + 0.12 * pulse, -0.36, point + 0.24 * swing],
  }
  move(arm, toHeart, d.phrase.heart)
  const arc = 4 * d.phrase.heart * (1 - d.phrase.heart)
  arm.hand[1] -= 0.134 * arc
  arm.hand[2] += 0.102 * arc
  move(arm, palmUp, d.phrase.offer)
  move(arm, overhead, d.phrase.high)
  p.pose(left.hand, hips, arm.hand, ...arm.angles)
  reach(p, left, arm.elbow)
}

function perform(p: Palette, d: Dance) {
  const swing = d.swing * d.groove
  const pulse = sin(2 * d.phase - 0.52) * d.groove
  gesture(p, d, swing, pulse)
  // Keep the grille next to the smile. Grip and microphone share the
  // wrist rotation, even as the singer draws breath or leans in.
  const lift = smooth(unit(1 + d.t / 2.46))
  const grip: Vec = [0.603 + 0.016 * swing, -0.931 + 0.163 * lift + 0.031 * pulse, 0.85 + 0.026 * d.line]
  p.pose(right.hand, head, grip, 0.343 + 0.069 * pulse, -0.084, 0.156 + 0.166 * lift + 0.056 * swing)
  p.pose(mic, right.hand, [-0.041, 0, 0.031])
  const high = d.phrase.high
  reach(p, right, [0.746 + 0.04 * swing, -0.09 + 0.024 * pulse + 0.18 * high, 0.445 + 0.173 * high])
}

function leg(p: Palette, side: Side, center: Vec, turn: number) {
  const lift = center[1] - sole
  p.pose(side.foot, root, center, -2.13 * lift, turn + side.sign * 0.14, -side.sign * lift * 0.193)
  const hip = p.point(hips, [side.sign * 0.258, -0.439, 0.041])
  const heel = p.point(side.foot, [0, 0.086, -0.09])
  p.limb(side.ankle, -1, hip, heel)
}

function solve(p: Palette, frame: Float32Array) {
  const d = choreography(frame)
  p.pose(root, -1, [0, 0, 0], 0, frame[23])
  sway(p, d)
  sing(p, frame, d)
  expression(p, left, d)
  expression(p, right, d)
  perform(p, d)
  leg(p, left, d.feet.left, d.turn)
  leg(p, right, d.feet.right, d.turn)
  p.data[35] = d.phrase.light
  return d.stress
}

// Sample both ends of a 1/120 s exposure with the same solver.
// Evaluate from the clock, so pausing and seeking have no history lag.
export function animate(p: Palette, frame: Float32Array) {
  const next = p.data
  next.set(frame)
  next[18] = (frame[18] + 1 / 120) % refrain
  const { open, width, emphasis } = voice(next[18])
  next[24] = open
  next[25] = width
  next[26] = emphasis
  const after = solve(p, next)
  for (let j = 0; j < count; j++) {
    const i = offset(j)
    next.copyWithin(i + 24, i, i + 12)
  }
  next.set(frame)
  // The feet are already posed. Reuse their last three slots in
  // the actor palette for the whisker pressures and the stage light.
  next[33] = solve(p, frame)
  next[34] = after
  return next
}

// The bound includes both whisker tips and the lifted paw. Cull before
// updating the palette when the pilot turns toward the exterior.
export function inView(frame: Float32Array) {
  if (frame[19] <= 0) return false
  const x = frame[20], y = frame[21] + 1.45, z = frame[22]
  const project = (i: number) => frame[i] * x + frame[i + 1] * y + frame[i + 2] * z
  const range = project(12)
  const radius = 1.93
  if (range < -radius) return false
  const extent = (tan: number) => range * tan + radius * Math.sqrt(1 + tan * tan)
  return Math.abs(project(4)) < extent(frame[7] * frame[11]) && Math.abs(project(8)) < extent(frame[11])
}
