import { suspension } from './harmony.ts'
import { accents } from './accents.ts'
import { journey, shortRoute, type Cue } from './journey.ts'
import { Movement, staff, type Note, type Part, type Scene, type Tone } from './notation.ts'

const { beat, exterior, interior, horizon, compact, extension } = journey

type Span = [from: number, until: number]
type Voice = [
  part: Part, tone: Tone, index: number, octave: number,
  level: number, pan: number, attack: number, ...appearances: Span[],
]

// Every entry has an exit. The five opening chairs are one bass,
// its fifth, a middle third and two very soft answering voices.
// They reach F4 in three sixths and at the crest. No high A4.
const gas = 88
const voices: Voice[] = [
  ['depth', 'swell', 0, 0, 0.122, 0, 0.27, [0, 160], [228, 260], [284, 290], [336, 384], [572, 580]],
  ['depth', 'swell', 1, 0, 0.076, 0.15, 0.77, [0, 284], [336, 356], [372, 404], [436, 452], [468, 480], [568, 576]],
  ['field', 'pad', 2, 0, 0.1, -0.46, 0.38, [0, 580]],
  ['pair', 'pulse', 3, 0, 0.092, 0.55, 0.53, [0, 452], [488, 580]],
  ['pair', 'aura', 3, 0, 0.132, 0.55, 0.58, [452, 488]],
  ['pair', 'pulse', 4, 0, 0.049, -0.42, 0.69, [0, 384], [404, 436.75], [488, 496], [520, 572]],

  // The sixths over the lake take the colour of the high
  // reply in the arches. Give this line the same seat.
  ['pair', 'bloom', 4, 0, 0.049, -0.42, 0.79, [384, 404], [436.75, 488], [496, 520]],

  // An octave response at the gas, then the lower, more urgent
  // answer in the bank. Both stop well before the long turn.
  ['glow', 'halo', 0, 1, 0.103, -0.69, 0.29, [gas, 224], [260, 284], [296, 322], [324, 356], [376, 396], [444, 452], [468, 484], [496, 508], [517, 535], [541, 572]],
  ['glow', 'halo', 1, 1, 0.074, 0.69, 0.35, [128, 224], [272, 284], [304, 318], [324, 352], [384, 404], [452, 468], [476, 492], [502, 535], [548, 564]],
  ['tide', 'tide', 0, 0, 0.209, 0.05, 0.078, [160, 228], [260, 284], [290, 336], [384, 572]],

  // The bottom octave comes and goes. Reserve the broad answering
  // pair for the middle of the chord, never the exposed high D.
  ['pedal', 'sub', 0, -1, 0.084, 0, 0.33, [gas, 168], [206, 254], [324, 352], [404, 420], [440, 468], [476, 488], [496, 572]],
  ['choir', 'aura', 2, 0, 0.056, 0.77, 0.44, [60, 72], [112, 128], [178, 218], [258, 276], [344, 348], [352, 356], [460, 468], [484, 488], [511, 517], [526, 529], [541, 558], [560, 570]],
  ['choir', 'aura', 3, 0, 0.051, -0.76, 0.51, [276, 284], [556, 560], [564, 572]],
  ['air', 'glass', 0, 1, 0.084, 0.63, 0.51, [gas, 112], [160, 206], [224, 284], [324, 342], [364, 384], [400, 420], [444, 460], [468, 476], [500, 514], [523, 538], [541, 572]],
  ['wake', 'veil', 4, -1, 0.039, -0.52, 0.41, [236, 572]],
]

// Write each common tone once, even across the scene boundary.
// The short route enters on the same first four bars, then makes
// its own way to the bank. The scheduled time is always the cue.
const opening = [0.66, 2.72, 0.61, 1.84, 3.87]

function entrance(changes: Cue[], from: number) {
  // Give the calls and echoes two exchanges before the octave
  // and low pedal enter. The short route reaches the gas early.
  return Math.max(from, changes[from === gas ? 2 : 0].beat)
}

function write(notes: Note[], changes: Cue[], line: Voice, [from, until]: Span) {
  const [part, tone, index, octave, level, pan, rise] = line
  const start = changes[0].beat
  from = entrance(changes, from)
  let first = from
  for (const [i, cue] of changes.entries()) {
    const next = changes[i+1]
    const hold = suspension(cue.chord, next?.chord, index)
    const end = Math.min(until, (next?.beat ?? until) + hold)
    // A suspension may already have covered this beat. In
    // particular the outgoing player may have reached the rest.
    if (end <= first) continue
    const pitch = cue.chord[index]
    if (end < until && next?.chord[index] === pitch) continue
    // Let the fifth and the upper answer emerge out of the first
    // third. The last two-beat changes still need room to speak.
    const pickup = first === start ? opening[index] : rise
    const attack = pitch === 65 ? 0.3 : Math.min(pickup, 0.39 * (end - first) * beat)
    notes.push({
      part, tone, at: first * beat, key: pitch + 12 * octave, level, pan, word: '',
      length: (end - first) * beat, suspended: hold > 0, legato: { attack, release: 0 },
    })
    first = end
  }
}

// Same rising fourth as the opening. Give the second pitch
// to the far side of the room at the first arch. The notes
// already underneath it move from C major to B flat add nine.
function gallery(notes: Note[]) {
  const play = staff(notes, 'choir', 'bloom')
  function call(start: number, key: number, level: number, pan: number) {
    play(start * beat, key, 2.41, level, pan)
    play((start + 3) * beat, key, 2.14, 0.57 * level, -pan)
    play((start + 6) * beat, key, 1.57, 0.35 * level, pan)
  }
  call(316, 60, 0.055, -0.54)
  call(324, 65, 0.089, 0.43)
}

function build(route: readonly Cue[], offset: number) {
  const changes = [
    ...route.map(c => ({ ...c, beat: c.beat + offset })),
    ...interior.slice(1).map(c => ({ ...c, beat: c.beat + horizon.exterior })),
  ]
  const notes: Note[] = []
  for (const line of voices) {
    const [, , , , , , , ...appearances] = line
    for (const span of appearances) write(notes, changes, line, span)
  }
  gallery(notes)
  accents(notes, changes, beat)
  return new Movement(notes)
}

export const passage = build(exterior, 0)
const shorter = build(compact, extension)

export function performanceFor(tour: Scene['tour']) {
  return shortRoute(tour) ? shorter : passage
}
