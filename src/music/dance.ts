import { Movement, type Note, staff } from './notation.ts'
import { accent, bars, refrain } from './voice.ts'

// A soft, breathing synth chord under each sung bar. Only the singer
// has a melodic line. The last chord of the passage is its first.
type Harmony = [root: number, fifth: number, ...upper: number[]]
const chords: Harmony[] = [
  // Double the held D in the call. Leave space for the long C# in
  // the answer by moving the two top voices up to E and F#.
  [38, 45, 54, 57, 62, 64], [35, 42, 54, 57, 59, 62],
  [31, 38, 55, 59, 62, 66], [33, 40, 55, 57, 61, 64],
  [38, 45, 54, 57, 64, 66], [30, 37, 52, 57, 61, 66],
  [40, 47, 55, 59, 62, 66], [33, 40, 55, 57, 61, 64],
  [35, 42, 54, 57, 59, 62], [31, 38, 55, 59, 62, 66],
  [38, 45, 54, 57, 62, 64], [33, 40, 55, 57, 61, 64],
  [38, 45, 54, 57, 61, 64], [35, 42, 54, 57, 59, 62],
  [31, 38, 55, 59, 62, 66], [38, 45, 54, 57, 59, 64],
]
function accompaniment(notes: Note[], bar: number) {
  const body = staff(notes, 'band', 'swell')
  const field = staff(notes, 'band', 'pad')
  const high = staff(notes, 'band', 'pulse')
  const [root, fifth, inner, middle, lower, upper] = chords[bar]
  const at = 2 * bar
  body(at, root, 2.74, 0.163)
  body(at, fifth, 2.76, 0.091, 0.17)
  field(at, inner, 2.88, 0.073, -0.55)
  field(at, middle, 2.86, 0.064, 0.56)
  high(at, lower, 2.91, 0.066, 0.37)
  high(at, upper, 2.86, 0.048, -0.45)
}

function build() {
  const notes: Note[] = []
  const solo = staff(notes, 'solo', 'vocal')
  for (const [index, bar] of bars.entries()) {
    for (const [at, pitch, word, duration] of bar) {
      solo(2 * index + at, pitch, duration, 0.239 * accent(at), 0, word)
    }
    accompaniment(notes, index)
  }
  return new Movement(notes, refrain)
}

export const dance = build()
