import { seat, type Stage } from './acoustics.ts'
import type { Instruments } from './instruments.ts'
import type { Sustain } from './sustain.ts'
import type { Note, Part } from './notation.ts'

const send: Record<Part, number> = {
  motion: 0.48,
  depth: 0.13,
  field: 0.58,
  glow: 0.66,
  pedal: 0.025,
  tide: 0.147,
  pair: 0.57,
  air: 1.17,
  // Hear the upper answer mainly through the existing hall.
  choir: 1.64,
  weight: 0,
  wake: 0.42,
  band: 0.17,
  solo: 0.21,
}

const lowPulse = 123
const cutoff: Partial<Record<Part, number>> = { solo: 1280, band: 1280, tide: lowPulse, glow: 440, air: 1760 }

type Seat = ReturnType<typeof seat>
type Lifetime = { begin: number, end: number }

// A delayed tap keeps its natural life in slow motion. At high
// speeds shorten its decay to leave room for the next harmony.
function rateOf(note: Note, speed: number) {
  if (note.tone === 'vocal') return 1
  return note.delay === undefined ? speed : Math.max(1, speed)
}

// Exterior and interior share one room. Keep each movement's players
// on their own faders so an old note can't return after a reset.
export class Ensemble {
  private stage: Stage
  private instruments: Instruments
  private seats = new Map<Part, Seat>()
  private last = new Map<Part, number>()
  private ties = new Map<AudioScheduledSourceNode, Sustain>()
  private sources = new Map<AudioScheduledSourceNode, Lifetime>()
  private pressure: OscillatorNode
  private leaving = false
  private pitch = 0
  private close = -1

  constructor(stage: Stage, instruments: Instruments, now: number) {
    this.stage = stage
    this.instruments = instruments
    this.pressure = instruments.synth('sub', 26)
    this.pressure.connect(this.place('weight').input)
    this.pressure.start(now)
    this.keep(this.pressure, now, Infinity)
  }

  private place(part: Part) {
    let place = this.seats.get(part)
    if (!place) {
      place = seat(this.stage, send[part], cutoff[part])
      if (part === 'pair') place.input.connect(this.stage.echo)
      this.seats.set(part, place)
    }
    return place
  }

  private forget = (e: Event) => {
    const source = e.currentTarget as AudioScheduledSourceNode
    this.ties.delete(source)
    this.sources.delete(source)
    source.disconnect()
    if (this.sources.size) return
    for (const seat of this.seats.values()) {
      seat.input.disconnect()
      seat.tone?.disconnect()
      seat.ambience.disconnect()
    }
    this.seats.clear()
    if (this.leaving) this.stage.close()
  }

  // A quick reset can arrive before the mute fade has played out.
  leaveStage() {
    this.leaving = true
    if (!this.sources.size) this.stage.close()
  }

  private keep(source: AudioScheduledSourceNode, begin: number, end: number) {
    this.sources.set(source, { begin, end })
    source.onended = this.forget
  }

  set(part: Part, level: number, now: number, smooth = 0.16) {
    const last = this.last.get(part)
    if (last !== undefined && Math.abs(level - last) < 0.0003) return
    this.last.set(part, level)
    const seat = this.place(part)
    const target = seat.input.gain
    // Open the low pulse gradually, bringing its upper harmonics
    // forward as the quarter notes give way to eighths.
    if (part === 'tide') {
      const hz = lowPulse + 554 * Math.min(1, level)
      seat.tone!.frequency.setTargetAtTime(hz, now, 0.56)
    }
    if (part === 'glow') {
      const openness = Math.max(0, Math.min(1, level - 0.18))
      seat.tone!.frequency.setTargetAtTime(370 + 1270 * openness ** 2, now, 1.14)
    }
    if (last === undefined && part !== 'weight') target.setValueAtTime(level, now)
    else target.setTargetAtTime(level, now, smooth)
  }

  weight(hz: number, volume: number, now: number) {
    if (Math.abs(this.pitch - hz) > 0.012) {
      this.pressure.frequency.setTargetAtTime(hz, now, 0.174)
      this.pitch = hz
    }
    this.set('weight', volume, now, 0.084)
  }

  distance(closeness: number, now: number) {
    if (Math.abs(closeness - this.close) < 0.001) return
    this.close = closeness
    for (const part of ['solo', 'band'] as const) {
      const chair = this.place(part)
      const mix = send[part] + (1 - closeness) * 0.61
      // Keep the edge of the consonants soft at close range.
      chair.tone!.frequency.setTargetAtTime(1110 + closeness * 1490, now, 0.082)
      chair.ambience.gain.setTargetAtTime(mix, now, 0.076)
    }
  }

  play(note: Note, now: number, delta: number, speed = 1) {
    const begin = now + Math.max(0, delta)
    const offset = Math.max(0, -delta)
    const rate = rateOf(note, speed)
    if (offset >= note.length / rate) return
    const bus = this.place(note.part).input
    const voice = this.instruments.play(note, bus, begin, offset, rate)
    if (!voice) return
    const { source, tie } = voice
    if (tie) this.ties.set(source, tie)
    this.keep(source, begin, tie ? Infinity : begin + note.length / rate - offset)
  }

  shift(seconds: number) {
    for (const tie of this.ties.values()) tie.shift(seconds)
  }

  follow(now: number, time: number, speed: number) {
    for (const [source, tie] of this.ties) {
      const end = tie.follow(now, time, speed)
      if (end === Infinity) continue
      source.stop(end)
      this.sources.get(source)!.end = end
      this.ties.delete(source)
    }
  }

  release(now: number, fade: number, hold = 0) {
    this.ties.clear()
    const end = now + fade
    for (const { input } of this.seats.values()) input.gain.setTargetAtTime(0, now + hold, (fade - hold) / 6)
    // Cancel pending attacks outright. Tails can be shortened again if
    // the user changes scene twice in quick succession, never extended.
    for (const [source, life] of this.sources) {
      const until = life.begin >= now ? now : end
      if (life.end <= until) continue
      source.stop(until)
      life.end = until
    }
  }
}
