import { ramp } from '../flight/geometry.ts'

export type Scene = {
  throttle: number
  boost: number
  proximity: number
  surf: number
  surge: number
  starAge: number
  shock: number
  tour?: { elapsed: number, cue: number }
  descent?: number
  heading: number
  // Sine of elevation and radial speed towards the hole in units of c.
  altitude?: number
  inbound?: number
  rate: number
  // Live transport fixes the written tempo. Offline callers may
  // omit this to conduct a passage with the picture clock.
  playback?: 1
}

export const turn = 2 * Math.PI
export const hz = (key: number) => 440 * 2 ** ((key - 69) / 12)
export const fade = (x: number, from: number, to: number) => ramp(from, to, x)
export const swell = (x: number, at: number, spread: number) => Math.exp(-(((x - at) / spread) ** 2))

// Each section has one continuous fader. The only soloist is the
// singing singularity, after the entire instrumental descent.
export type Part = 'depth' | 'field' | 'glow' | 'pair' | 'air' | 'choir' | 'pedal' | 'tide' | 'weight' | 'wake' | 'band' | 'solo' | 'motion'
export type Tone = 'sub' | 'swell' | 'pad' | 'halo' | 'pulse' | 'choir' | 'aura' | 'glass' | 'tide' | 'veil' | 'bloom' | 'vocal'

export type Timbre = 'drop' | 'tread' | 'lift' | 'spark'

type Mark = {
  at: number
  key: number
  length: number
  level: number
  pan: number
  word: string
  suspended?: boolean
  legato?: { attack: number, release: number }
}

export type Voice = Mark & { part: Part, tone: Tone, delay?: undefined }
export type Stroke = Mark & { part: 'motion', tone: Timbre, delay: number }
export type Note = Voice | Stroke

export function staff(notes: Note[], part: Part, tone: Tone) {
  return (at: number, key: number, length: number, level: number, pan = 0, word = '') => {
    const note: Voice = { part, tone, at, key, length, level, pan, word }
    notes.push(note)
    return note
  }
}

function firstNote(notes: Note[], at: number, offset: number) {
  let lo = 0, hi = notes.length
  while (lo < hi) {
    const middle = (lo + hi) >>> 1
    if (offset + notes[middle].at < at) lo = middle + 1
    else hi = middle
  }
  return lo
}

type Play = (note: Note, at: number) => void

// Half-open time intervals let the transport schedule ahead without
// duplicating the downbeat at a wrap. A seek skips entire past cycles.
export class Movement {
  readonly notes: Note[]
  readonly repeat: number
  readonly longest: number

  constructor(notes: Note[], repeat = Infinity) {
    this.notes = notes.sort((a, b) => a.at - b.at)
    this.repeat = repeat
    this.longest = notes.reduce((span, note) => Math.max(span, note.length), 0)
  }

  between(start: number, end: number, play: Play) {
    const first = Math.max(0, start)
    let offset = first - (first % this.repeat)
    while (offset < end) {
      // Compare both bounds in absolute time. Subtracting the cycle
      // offset can round an exact downbeat just past its own start.
      const begin = firstNote(this.notes, first, offset)
      for (let i = begin; i < this.notes.length; i++) {
        const note = this.notes[i]
        const at = offset + note.at
        if (at >= end) break
        play(note, at)
      }
      offset += this.repeat
    }
  }
}
