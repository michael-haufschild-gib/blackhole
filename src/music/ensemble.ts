import { seat, type Stage } from './acoustics.ts'
import type { Instruments } from './instruments.ts'
import type { Sustain } from './sustain.ts'
import type { Note, Part } from './notation.ts'

const send: Record<Part, number> = {
  depth: 0.19,
  field: 0.53,
  glow: 0.61,
  pedal: 0.037,
  tide: 0.37,
  pair: 0.57,
  air: 1.22,
  choir: 1.2,
  weight: 0,
  wake: 0.86,
  band: 0.24,
  solo: 0.25,
}

const lowPulse = 218
const cutoff: Partial<Record<Part, number>> = { solo: 1280, band: 1280, tide: lowPulse }

type Seat = ReturnType<typeof seat>
type Lifetime = { begin: number, end: number }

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
      const hz = lowPulse + 267 * level ** 1.62
      seat.tone!.frequency.setTargetAtTime(hz, now, 0.56)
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
      chair.tone!.frequency.setTargetAtTime(1110 + closeness * 2490, now, 0.082)
      chair.ambience.gain.setTargetAtTime(mix, now, 0.076)
    }
  }

  play(note: Note, now: number, delta: number, speed = 1) {
    const begin = now + Math.max(0, delta)
    const offset = Math.max(0, -delta)
    const rate = note.tone === 'vocal' ? 1 : speed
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
