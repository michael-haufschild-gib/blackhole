import { ENCOUNTER } from '../flight/tour.ts'
import { timing } from './timing.ts'
import { fade, turn, type Note, type Part } from './notation.ts'
import { dyad } from './dyads.ts'
import { contour } from './strokes.ts'

// Two bars in quarters. The short figures belong to the
// supporting voices. Their rests let the sustained pitches
// come through as the pace increases.
type Hit = [beat: number, length: number, weight?: number]
type Pattern = readonly Hit[]
type Chair = 'left' | 'right' | 'foot' | 'pedal' | 'lift' | 'reply' | 'air'
type Figure = Partial<Record<Chair, Pattern>>

function play(line: Pattern | undefined, beat: number, short: boolean) {
  if (!line) return 0
  let level = 0
  for (const [at, span, weight = 1] of line) {
    const elapsed = (beat - at + 8) % 8
    if (elapsed > span) continue
    const front = short ? Math.min(0.185, span * 0.247) : Math.min(0.68, span * 0.32)
    const back = short ? Math.min(0.55, span * 0.46) : Math.min(0.93, span * 0.41)
    level += weight * fade(elapsed, 0, front) * fade(span - elapsed, 0, back)
  }
  return level
}

// Let the early echo finish before introducing a steady pulse.
// The same grouping moves to the lower octave as we bank.
const question: Pattern = [[0, 1.16], [1.5, 1.08, 0.81], [3, 0.79, 0.88]]
const answer: Pattern = [[4, 1.32, 0.91], [5.5, 1.16, 0.76], [7, 0.92, 0.94]]
const call: Figure = {}
const threads: Figure = {
  lift: [[1.24, 5.61, 0.82]], air: [[3.52, 4.67, 0.75]],
  pedal: [[0, 5.42, 0.73]],
}
const crossing: Figure = {
  left: [...question, ...answer],
  right: [[1.48, 1.7, 0.62], [4.03, 1.66, 0.64], [6.63, 1.24, 0.58]],
  pedal: [[0, 1.83, 0.75], [4, 1.79, 0.81]],
  air: [[1.48, 1.2, 0.68], [5.5, 1.18]],
  lift: [[4, 2.41, 0.69]],
}

// The bank. A quiet second heartbeat in the same register,
// first every four beats, then closer. Let the upper notes lean
// across the bar and die before the next bass change.
const bank: Figure = {
  left: [[0.09, 1.23, 0.71], [2.11, 1.03, 0.58], [4.13, 1.58, 0.88]],
  right: [[1.13, 2.83, 0.64], [4.76, 2.21, 0.69]],
  foot: [...question, [4, 1.06], [5.1, 0.71, 0.52], [6, 0.96, 0.91], [7.02, 0.75, 0.47]],
  lift: [[1.19, 5.04, 0.84]],
  pedal: [[0, 2.31], [4, 2.49]], air: [[1.8, 1.37], [5.78, 2.11]],
}

// Let the room carry a single long crescendo through black.
// The first light brings back motion in a different metre.
const dark: Figure = {
  air: [[6.11, 7.83, 0.79]], pedal: [[6.78, 7.9, 0.96]],
}
const distant: Figure = {
  pedal: [[0.21, 4.02, 0.93], [4.03, 2.89, 0.5]],
  air: [[1.21, 3.24, 0.74], [5.38, 2.6, 0.71]],
}
const currents: Figure = {
  left: [[0, 0.9], [4/3, 0.98, 0.78], [8/3, 0.99], [4, 0.91], [16/3, 0.98, 0.74], [20/3, 0.98]],
  right: [...question, [16/3, 2.41, 0.77]],
  foot: [[0, 1.44], [2, 1.37, 0.82], [4, 1.43], [6, 1.34, 0.89]],
  lift: [[1.86, 4.32]], reply: [[4.93, 3.08, 0.78]],
  air: [[2.45, 1.39], [5.87, 1.91]], pedal: [[0, 2.03], [4, 1.91]],
}

// Carry the three-beat echo into the low octave. One broad
// pulse, then four to a bar, then an eighth-note pickup on
// alternate beats. The full eighths arrive with the first wall.
const steps: Figure = {
  foot: [[2, 0.88], [3.5, 0.68, 0.68], [5, 0.9, 0.8], [6, 1.29, 0.49]],
}
const march: Figure = {
  foot: Array.from({ length: 8 }, (_, i) => [i, 0.7, i % 2 ? 0.61 : 0.89]),
  left: [[0, 1.3, 0.77], [3, 1.15, 0.64], [6, 1.65, 0.72]],
}
const running: Figure = {
  ...march, foot: [
    [0, 0.77], [1, 0.41, 0.64], [1.5, 0.42, 0.78], [2, 0.79, 0.67], [3, 0.77, 0.91],
    [4, 0.74], [5, 0.42, 0.68], [5.5, 0.42, 0.84], [6, 0.78, 0.73], [7, 0.41, 0.82], [7.5, 0.4, 0.64],
  ],
  right: [[0.5, 0.88, 0.73], [3.5, 0.83, 0.81], [6.5, 0.85, 0.81]],
  pedal: [[0, 3.81, 0.71], [5, 1.91, 0.88]],
}

// Water. Remove both of the low steps. The response that used
// to occupy a whole bar now travels across the field in one beat.
const reflection: Figure = {
  left: [[0, 0.72], [2, 0.66, 0.78], [4, 0.74], [6, 0.72, 0.81]],
  right: [[0.5, 0.68], [2.5, 0.71], [4.5, 0.62], [6.5, 0.74]],
  lift: [[0.79, 3.31]], reply: [[4.32, 3.35]],
  air: [[1.64, 1.32], [5.62, 1.71]], pedal: [[0, 3.02], [4, 2.34, 0.78]],
  foot: [[0, 0.79], [2, 0.8, 0.73], [4, 0.78], [6, 0.81, 0.77]],
}

// Galaxy. Four quarters against three. Hold the common notes
// of the suspended chord above this. Let the upper swells arrive
// a little behind the change, then fall away before the next one.
const thirds: Pattern = [
  [0, 0.91], [4/3, 0.96, 0.68], [8/3, 0.89, 0.84],
  [4, 1.03], [16/3, 0.92, 0.78], [20/3, 0.93, 0.73],
]
const waves: Figure = {
  foot: thirds,
  left: [[0, 1.61, 0.84], [3, 1.33, 0.74], [6, 1.58, 0.95]],
  right: [[1.61, 1.48], [4.7, 1.29], [7.69, 1.48, 0.75]],
  air: [[0, 3.7], [4, 2.12, 0.69]],
}

const spiral: Figure = {
  left: [...thirds.slice(0, 3), ...answer], air: thirds,
  right: [[0.69, 1.82, 0.7], [3.32, 1.48, 0.82], [6.07, 1.83, 0.73]],
  foot: [[0, 0.83], [1, 0.78, 0.61], [2, 0.81, 0.86], [3, 0.79, 0.69],
    [4, 0.86], [5, 0.67, 0.57], [6, 0.79, 0.73], [7, 0.74, 0.67]],
  lift: [[0.6, 4.04]], reply: [[4.18, 3.94]],
  pedal: [[0, 1.43], [4, 1.49]],
}

// The stars. A quarter and two eighths. The last bar gives up
// the quarter as well. The two notes above it pull close, then
// stretch apart to reveal the third in the middle of the chord.
const stars: Figure = {
  foot: [[0, 0.73], [1, 0.47, 0.78], [1.5, 0.47, 0.62],
    [2, 0.84], [3, 0.49, 0.76], [3.5, 0.47, 0.61],
    [4, 0.86], [5, 0.49, 0.78], [5.5, 0.47, 0.61],
    [6, 0.49, 0.88], [6.5, 0.45, 0.65], [7, 0.47, 0.79], [7.5, 0.46, 0.57]],
  right: thirds,
  left: [[0, 0.88], [1.5, 0.59, 0.67], [3, 0.69, 0.73], [4, 0.83], [6, 0.71, 0.83]],
  lift: [[0.53, 3.78, 0.91]], reply: [[3.81, 3.89, 0.78]],
  air: [[1.07, 1.41], [3.34, 1.12, 0.71], [6.14, 1.18, 0.81]],
  pedal: [[0, 1.25], [2, 0.89, 0.71], [4, 1.16], [6, 0.87, 0.69]],
}

// The merger. One low note, expanding to sixteen uneven strokes.
// A rub of three against the two survives in the octave. Hold
// the dyad over that, carrying it across the changing bass.
// By now the original grouping lives in the accents alone.
const accents = [1, 0.72, 0.76, 0.97, 0.74, 0.72, 0.95, 0.68, 1, 0.69, 0.77, 0.97, 0.71, 0.74, 0.99, 0.71]
const eighths: Pattern = accents.map((weight, i) => [0.008 + i / 2, 0.37 + 0.043 * weight, weight])
const together: Figure = {
  foot: eighths,
  right: [[0.49, 1.21, 0.64], [2.04, 1.12, 0.69], [3.48, 1.28, 0.89], [5, 1.3, 0.74], [6.54, 1.26, 0.53]],
  left: [[0, 0.56], [1.5, 0.54, 0.67], [3, 0.54, 0.78], [4, 0.63], [5.5, 0.53, 0.66], [7, 0.56, 0.82]],
  lift: [[0.61, 3.89, 0.74]], reply: [[3.71, 4.14, 0.68]],
  air: [[0, 1.07, 0.67], [2, 0.87, 0.51], [4, 0.99, 0.68], [6, 0.9, 0.53]],
  pedal: [[0, 0.62], [2, 0.64, 0.78], [4, 0.72], [6, 0.56, 0.86]],
}

// Leave just one stroke on the last C before the arch.
const pickup: Figure = { foot: [[2, 0.83, 0.73]] }
const gallery: Figure = {
  ...running,
  foot: eighths.map(([at, length, strength = 1]) => [at, length, strength ** 1.47]),
  left: [...question, ...answer],
  right: [[0.52, 0.91], [2.01, 0.95], [3.45, 0.56], [4.51, 0.96], [6.03, 1.21], [7.5, 0.51]],
  lift: [[0.47, 2.79, 0.88], [4, 3.74]],
  air: [[0.18, 2.45, 0.82], [3.49, 2.33], [6.33, 1.48]],
  pedal: [[0, 3.12], [4, 3.39]],
}

// Bring the pickup back in the reflection. At the distant
// galaxy the two long calls sound over quarters. Give the
// next eight bars to the inner rhythm, then the bass takes it.
const eclipse: Figure = { ...spiral, foot: running.foot }
const revolve: Figure = { ...spiral, foot: stars.foot, right: thirds }
const whirl: Figure = { ...gallery, left: thirds, right: together.right }

type Change = [beat: number, figure: Figure]
const tour: Change[] = [
  [0, call], [60, threads], [88, crossing], [160, bank], [228, dark],
  [248, currents], [288, steps], [296, march], [304, running], [319, gallery],
  [321.87, pickup], [323.22, gallery], [335, reflection],
  [383, waves], [404, spiral], [411, eclipse], [423, spiral],
  [451, revolve], [468, whirl], [483, spiral], [495, stars], [535, together],
]
const free: Change[] = [
  [0, call], [64, threads], [120, crossing], [184, distant], [256, call],
  [328, currents], [400, bank], [448, reflection], [512, distant], [568, threads],
  [616, crossing], [664, spiral], [712, stars], [744, together], [776, call], [824, dark],
]

function chair(part: Part, pan: number): Chair {
  switch (part) {
    case 'glow': return pan < 0 ? 'left' : 'right'
    case 'tide': return 'foot'
    case 'choir': return pan > 0 ? 'lift' : 'reply'
    case 'air': return 'air'
    default: return 'pedal'
  }
}

function position(beat: number, plan: Change[]) {
  let i = 0
  while (i + 1 < plan.length && beat >= plan[i+1][0]) i++
  return i
}

// Leave the chair empty if it has no notes in this phrase.
export function freePart(part: Part, pan: number, beat: number) {
  const [, figure] = free[position(beat, free)]
  return held(part) || Boolean(figure[chair(part, pan)])
}

function line(note: Note, beat: number, plan: Change[]) {
  const role = chair(note.part, note.pan)
  const short = note.part === 'tide'
  const i = position(beat, plan)
  const [at, figure] = plan[i]
  const here = play(figure[role], beat, short)
  if (!i || beat >= at + 0.76) return here
  const before = play(plan[i-1][1][role], beat, short)
  return before + (here - before) * fade(beat, at, at + 0.76)
}

function held(part: Part) {
  return part === 'depth' || part === 'pair' || part === 'field'
}

// Give each long note one downward arc. The other voices
// can enter and fade around a steady, legato middle line.
function volume(age: number, pan: number, part: Part) {
  if (part === 'depth') {
    const rest = fade(age, 1, 19)
    return pan ? 0.77 - 0.19 * rest : 0.95 - 0.17 * rest
  }
  if (part === 'field') return 0.85 - 0.09 * fade(age, 2, 14)
  if (pan < 0) return 0.62 - 0.13 * fade(age, 1, 11)
  return 0.77 - 0.17 * fade(age, 3, 17)
}

// With the common D still sounding, let it through between
// swells of the lower lines. The high C above the water does
// the same over four steps before it rises into D.
function upper(beat: number, level: number, key: number) {
  if (key === 62 && beat >= 112 && beat < 236) {
    const weight = fade(beat, 112, 120) * fade(236 - beat, 0, 6)
    const reply = fade(beat, 168, 184) * fade(216 - beat, 0, 12)
    return level + weight * (0.16 + 0.26 * reply)
  }
  if (beat >= 274 && beat < 302) {
    const weight = fade(beat, 274, 278) * fade(302 - beat, 0, 6)
    const voice = 1.37 - 0.19 * fade(beat, 279, 297)
    return level + (voice - level) * weight
  }
  if (beat >= 308 && beat < 331) return level + 0.94 - 0.42 * fade(beat, 311, 330)
  if (beat >= 331 && beat < 352) return level + (0.52 + 0.16 * fade(beat, 331, 332)) * fade(352 - beat, 0, 3)
  if (beat >= 384 && beat < 404) return 1.98 - 0.98 * fade(beat, 388, 404)
  return level
}

function shape(note: Note, beat: number, free: boolean) {
  const age = beat - note.at / timing.beat
  const body = volume(age, note.pan, note.part)
  if (note.part !== 'pair') return body
  // Leave the opening fifth and its two echoes exposed. Put
  // D flat between D and C in the foreground over the held F.
  if ((note.at === 0 || (!free && note.at === ENCOUNTER)) && age < 12) return body * (0.18 + 0.82 * fade(age, 5, 12))
  const level = free || note.pan > 0 ? body : upper(beat, body, note.key)
  if (!note.suspended) return level
  const carry = fade(age - note.length / timing.beat, -3.7, -0.87)
  return level + (2.11 - level) * carry
}

// In the approach to the square arches the inner two notes
// of the chord exchange eighths under one long held C. Carry
// the uneven accents across the bar. Only the top stays legato.
const first = [1, 0.64, 0.79, 0.9, 0.66, 0.89, 0.77, 0.68]
const second = [0.67, 0.92, 0.56, 0.83, 0.93, 0.6, 0.9, 0.74]

function interlock(note: Note, beat: number, level: number) {
  const low = note.part === 'field'
  if (!low && (note.part !== 'pair' || note.pan < 0)) return level
  const weight = fade(beat, 291, 307) * fade(355 - beat, 0, 6)
  const active = fade(beat, 292, 304) * (1 - fade(beat, 317, 322)) + fade(beat, 323, 325)
  const time = beat - (low ? 0 : 0.5)
  const i = Math.floor(time)
  const f = time - i
  const pattern = low ? first : second
  const hit = fade(f, 0, 0.21) * fade(0.79 - f, 0, 0.59)
  const reply = low ? 1.17 : 1.26
  const figure = 0.38 + active * (reply * hit * pattern[i % 8] - 0.16)
  // Let F and A sing together for the last D minor seventh.
  const tie = fade(beat, 318, 319.6) * fade(322 - beat, 0, 1.4)
  const played = figure + ((low ? 0.72 : 1.09) - figure) * tie
  return level + weight * (played - level)
}

// The wave reflected in the lake leaves the high answer
// exposed. At the last reflection bring back the major third,
// then lower it again before the open sixth.
function shore(note: Note, beat: number, level: number) {
  if (note.part !== 'pair') return level
  const rest = fade(beat, 355, 357) * fade(373 - beat, 0, 4)
  const third = fade(beat, 372, 376) * fade(384 - beat, 0, 2)
  const echo = fade(beat, 407, 410) * fade(422 - beat, 0, 4)
  return level * (1 - 0.74 * rest + (note.pan > 0 ? 0.67 * third - 0.55 * echo : -0.48 * third))
}

const spin: Pattern = [[0, 1.18], [1.5, 0.97, 0.86], [3, 0.93, 0.67], [4, 1.21, 0.93], [5.5, 0.96, 0.81], [7, 0.9, 0.69]]
const opposite: Pattern = [[0.64, 1.36], [2.33, 1.6, 0.83], [4.62, 1.37, 0.91], [6.35, 1.46, 0.78]]

// In the galaxy the higher voice spins around a held G sharp.
// The two figures draw closer as the galaxy turns edge on,
// finally sharing the same attacks over the last C sharp.
function turnPair(note: Note, beat: number, level: number) {
  const high = note.pan < 0
  const fourth = fade(beat, 438, 445) * fade(455 - beat, 0, 4)
  const accent = high ? 0.78 * fourth : -0.21 * fade(beat, 436, 437) * fade(488 - beat, 0, 2)
  const low = play(spin, beat, false)
  const other = play(opposite, beat, false)
  const meeting = fade(beat, 466, 482)
  const pulse = high ? 0.25 + 2.16 * (other + meeting * (low - other)) : 0.32 + 0.97 * low
  const weight = fade(beat, 452, 457) * fade(488 - beat, 0, 2)
  return (level + accent) * (1 - weight) + weight * pulse
}

function galaxy(note: Note, beat: number, level: number) {
  if (note.part === 'pair') {
    const space = fade(beat, 426, 428) * fade(442 - beat, 0, 5)
    return (1 - 0.85 * space) * turnPair(note, beat, level)
  }
  if (note.part !== 'field') return level
  const up = fade(beat, 436, 452) * fade(488 - beat, 0, 6)
  const roll = play(beat < 468 ? thirds : spin, beat, false)
  return level + (0.29 + 1.16 * roll - level) * up
}

// F, E, D over A, G, F. At the third statement the upper
// line moves twice as quickly as at first light. Clear the
// middle for the short answers from opposite sides. The
// leading note stays on its own until the stars touch.
function binary(note: Note, beat: number, level: number) {
  const upper = note.part === 'pair' && note.pan < 0
  if (upper) {
    const fall = fade(beat, 488, 495) * fade(516 - beat, 0, 11)
    const approach = fade(beat, 519, 536)
    return level + 1.48 * fall + 0.75 * approach
  }
  const close = fade(beat, 505, 511) * fade(541 - beat, 0, 2)
  const offset = (beat - 505 - (note.part === 'pair' ? 1.5 : 0)) % 3
  const reply = fade(offset, 0, 0.47) * fade(1.42 - offset, 0, 0.96)
  const strength = note.part === 'pair' ? 0.82 : 0.65
  return level * (1 + (strength * reply - 0.56) * close)
}

function arc(note: Note, beat: number, free: boolean) {
  const body = shape(note, beat, free)
  if (free) return body
  const sung = dyad(note, beat, body)
  if (note.key === 65 && beat >= 560) return sung
  const level = 0.76 * body + 0.24 * sung
  if (beat < 291 || beat >= 541) return level
  if (beat < 355) return interlock(note, beat, level)
  if (beat < 426) return shore(note, beat, level)
  if (beat < 488) return galaxy(note, beat, level)
  return binary(note, beat, level)
}

export function phrase(note: Note, seconds: number, freeFlight = false) {
  if (note.tone === 'bloom' && !note.legato) {
    const age = (seconds - note.at) / note.length
    return 1 - 0.67 * fade(age, 0.32, 1)
  }
  if (note.delay !== undefined) return contour(note.tone, (seconds - note.at) / note.length)
  const beat = seconds / timing.beat
  if (held(note.part)) return arc(note, beat, freeFlight)
  if (note.part === 'wake') return 0.78 + 0.2 * Math.sin(turn * beat / 13)
  const shaped = line(note, beat, freeFlight ? free : tour)
  if (note.part === 'pedal') return 0.34 + 0.66 * shaped
  if (note.part === 'air' && !freeFlight && beat >= 224 && beat < 248) return 0.53 + 0.47 * shaped
  return shaped
}
