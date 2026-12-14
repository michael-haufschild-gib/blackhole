import { FLIGHT_STEP, REFOCUS, STAGE_STEP } from '../flight/descent.ts'
import { ENCOUNTER, HORIZON } from '../flight/tour.ts'
import { clamp } from '../flight/geometry.ts'
import { freshStage, prepare, stage, warmUp, type Stage } from './acoustics.ts'
import { dance } from './dance.ts'
import { flightMix, passageMix } from './dynamics.ts'
import { Ensemble } from './ensemble.ts'
import { instruments, type Instruments } from './instruments.ts'
import { orbit } from './orbit.ts'
import { performanceFor } from './passage.ts'
import { Playback, position } from './playback.ts'
import { entrance } from './voice.ts'
import type { Movement, Scene } from './notation.ts'

const curtain = HORIZON + entrance
const stageLead = STAGE_STEP + 0.02

// Cover the next capped flight step even on a very slow display.
// At the stage, cover the longest frame in real time.
function ahead(scene: Scene, pace: number) {
  if (scene.descent !== undefined && scene.descent >= REFOCUS) return stageLead
  return Math.max(0.215, FLIGHT_STEP / pace + 0.02)
}

// Onset and release live on the sample clock, even when graphics miss a
// frame. Free flight is autonomous. A directed scene supplies the
// current passage on the music clock, in seconds at written tempo.
function queue(players: Ensemble, score: Movement, from: number, to: number, time: number, speed: number, now: number) {
  // Skip entire missed cycles after a hidden tab or a long frame.
  const first = Math.max(from, time - score.longest)
  score.between(first, to, (note, at) => players.play(note, now, (at - time) / speed, speed))
}

export class Score {
  private clock = new Playback()
  private stage: Stage
  private instruments: Instruments
  private players?: Ensemble
  private retired?: Ensemble
  private silent = true
  private directed = false
  private origin = 0
  private next = 0
  private previous = -Infinity
  private lastTime = 0
  private playback = 1
  private pace = 1

  static async open(ctx: BaseAudioContext) {
    const bank = instruments(ctx)
    await prepare(bank.warm(dance.notes, stageLead))
    return new Score(ctx, await warmUp(ctx), bank)
  }

  constructor(ctx: BaseAudioContext, hall?: ConvolverNode, bank = instruments(ctx)) {
    this.stage = stage(ctx, hall)
    this.instruments = bank
  }

  quiet(now = this.stage.ctx.currentTime) {
    if (this.silent) return
    this.clock.pause()
    this.stage.master.gain.setTargetAtTime(0, now, 0.023)
    this.retired?.release(now, 0.044)
    this.players?.release(now, 0.18)
    this.silent = true
  }

  private tempo(time: number | undefined, speed: number, now: number) {
    const delta = now - this.previous
    if (time === undefined || time >= HORIZON + REFOCUS) this.pace = 1
    else if (this.silent || !this.directed || time <= this.lastTime) this.pace = 1
    else {
      // The flight step is capped. Follow sustained frame loss so
      // held chords reach the next change. Smooth isolated misses.
      const ratio = (time - this.lastTime) / (speed * delta)
      const pace = delta > FLIGHT_STEP ? clamp(ratio, FLIGHT_STEP / STAGE_STEP, 1) : 1
      this.pace += 0.25 * (pace - this.pace)
    }
    return speed * this.pace
  }

  private retime(position: number, rate: number, now: number) {
    if (!this.directed) return false
    // A slow frame can advance less than the audio clock. Preserve
    // ties through both display slowdowns and the written accelerando.
    const delta = now - this.previous
    const advance = (position - this.lastTime) / rate
    // A stalled display can take the full stage step while the audio
    // clock runs much further. Only seek for a rewind or an actual
    // skip past the scheduled line. Singing it again doubles a vowel.
    if (this.lastTime >= HORIZON + REFOCUS) return advance < 0 || advance > Math.max(stageLead, delta + 0.19)
    const minimum = Math.min(delta, FLIGHT_STEP)
    const ratio = rate / this.playback
    return advance < 0 || advance < minimum - 0.19 || advance > delta + 0.19 || ratio < 0.76 || ratio > 1.32
  }

  // The optional encounter takes eighteen bars. Both edits share the
  // first four bars. No fresh attack is needed during the cut.
  private pickup(scene: Scene) {
    const tour = scene.tour
    if (!tour || tour.elapsed >= 4 || this.lastTime >= 3) return
    if (Math.abs(tour.cue - tour.elapsed - ENCOUNTER) > 1e-7) return
    this.lastTime += ENCOUNTER
    this.next += ENCOUNTER
    this.players?.shift(ENCOUNTER)
  }

  // A pause freezes the room. If the camera moved to another passage
  // while muted, only the new passage should sound when it wakes.
  private resume(directed: boolean, position: number) {
    if (!this.players) return
    if (directed === this.directed && (!directed || Math.abs(position - this.lastTime) < 0.5)) return
    this.players.leaveStage()
    this.stage = freshStage(this.stage)
    this.players = this.retired = undefined
  }

  private start(directed: boolean, position: number, rate: number, now: number) {
    if (this.silent) this.resume(directed, position)
    const crossing = directed && !this.directed && position >= HORIZON && position < HORIZON + 0.25
    // Blend a manual entry out of the free-flight score. A guided
    // flight keeps every oscillator running across this boundary.
    const interrupted = directed && this.directed && position > this.lastTime + 0.5
    const fade = crossing ? Math.min(6, 4.2 / rate) : interrupted ? 1.48 : 0.31
    this.retired?.release(now, 0.044)
    this.players?.release(now, this.silent ? 0.044 : fade, crossing && !this.silent ? 0.16 * fade : 0)
    this.retired = this.players
    this.players = new Ensemble(this.stage, this.instruments, now)
    this.directed = directed
    this.next = 0
    return this.players
  }

  private hold(cue: number | undefined, now: number) {
    if (now - this.previous < 0.028) return true
    if (cue !== this.lastTime) return false
    // Keep the chord in place while the first interior frame loads.
    this.players!.follow(now, cue, 0)
    this.previous = now
    return true
  }

  private sing(players: Ensemble, time: number, end: number, now: number) {
    if (time < HORIZON + REFOCUS) return
    // The song runs in real time. Anchor it to the sample clock so a
    // late callback cannot push one vowel into its neighbour. Follow
    // clock drift by at most 2 ms per frame. A capped step establishes
    // a new downbeat for the notes we haven't scheduled yet.
    const observed = now - time
    const first = !this.next || this.lastTime < HORIZON + REFOCUS
    if (first || time - this.lastTime >= STAGE_STEP - 1e-7) this.origin = observed
    else this.origin += clamp(observed - this.origin, -0.002, 0.002)
    queue(players, dance, this.next - curtain, end - curtain, now - this.origin - curtain, 1, now)
  }

  // OfflineAudioContext can prepare the identical automation in advance
  // by supplying the timestamp of each frame before startRendering().
  update(frame: Scene, now = this.stage.ctx.currentTime) {
    const scene = this.clock.read(frame, now)
    const cue = position(scene)
    const directed = cue !== undefined
    const change = !this.players || directed !== this.directed
    if (!this.silent && !change && this.hold(cue, now)) return
    if (change) this.origin = now
    else if (!this.silent) this.pickup(scene)
    const time = cue ?? now - this.origin
    const rate = directed && time < HORIZON + REFOCUS ? clamp(scene.rate, 0.1, 2) : 1
    const speed = this.tempo(cue, rate, now)
    // Carry exactly the same boundary into the next half-open window,
    // including when shifting it into the singer’s local time.
    const end = time + ahead(scene, this.pace) * speed
    const renew = change || this.silent || this.retime(time, rate, now)
    const players = renew ? this.start(directed, time, rate, now) : this.players!
    if (this.silent) {
      this.stage.master.gain.setTargetAtTime(1, now, 0.102)
      this.silent = false
    }
    if (directed) {
      passageMix(players, scene, time, now)
      queue(players, performanceFor(scene.tour), this.next, end, time, speed, now)
      players.follow(now, time, speed)
      this.sing(players, time, end, now)
    } else {
      flightMix(players, scene, time, now)
      queue(players, orbit.movement, this.next, end, time, 1, now)
    }
    this.previous = now
    // Compare neighboring frames. The automatic return to real time
    // can span a tenfold change without a single large step.
    this.playback = rate
    this.lastTime = time
    this.next = Math.max(this.next, end)
  }
}
