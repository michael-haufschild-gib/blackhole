import { FLIGHT_STEP, REFOCUS } from '../flight/descent.ts'
import { ENCOUNTER, HORIZON } from '../flight/tour.ts'
import type { Scene } from './notation.ts'
import { shortRoute } from './journey.ts'
import { entrance } from './voice.ts'

const stage = HORIZON + REFOCUS

export function position(scene: Scene) {
  return scene.descent === undefined ? scene.tour?.cue : HORIZON + scene.descent
}

type Mark = { screen: number, audio: number, now?: number, cut: number, detached: boolean }

function continuing(last: Mark, screen: number) {
  if (last.now === undefined && Math.abs(screen - last.screen) > 0.5) return false
  // The last exterior update may have stepped just over the horizon.
  return screen >= last.screen || (screen === HORIZON && last.screen < HORIZON + 0.3)
}

// A slow flight can outlast the instrumental score. The open D
// before the song matches the chord 84 bars earlier at the turn.
// Rejoin the singer at the camera's two-second count-in.
function instrumental(cue: number, screen: number) {
  if (cue < stage) return cue
  if (screen > stage - 1) return stage - 1e-6
  return stage - entrance + (cue - stage) % entrance
}

function step(mark: Mark, last: Mark, now: number, rate: number) {
  if (last.now === undefined) return 0
  const elapsed = now - last.now
  // A shader wait holds the picture, then lets it spend the time
  // credit in capped steps. Neither can alter a normal audio tick.
  if (elapsed <= FLIGHT_STEP) return elapsed
  // On a slow display retain the 1× flight cap across the cut.
  const distance = mark.screen - last.screen
  const travel = distance >= ENCOUNTER ? distance - mark.cut : distance
  if (Math.abs(travel - rate * FLIGHT_STEP) < 1e-7) return FLIGHT_STEP
  return elapsed
}

function advance(mark: Mark, last: Mark, now: number, rate: number) {
  const elapsed = last.audio + step(mark, last, now, rate)
  // Do the eighteen-bar edit on the musical pickup, even if the
  // camera has already passed it. A decision that comes after
  // the pickup leaves the sounding phrase intact.
  const edit = mark.cut && last.audio < 2.75 && elapsed >= 2.5 - 1e-7 ? ENCOUNTER : 0
  mark.cut = last.cut + edit
  mark.audio = instrumental(elapsed + edit, mark.screen)
}

// Once the user changes visual speed the score runs on the sample
// clock. Returning to 1× does not seek or change the length of a
// sounding note. A fresh launch and the stage restore picture sync.
export class Playback {
  private last?: Mark

  pause() {
    if (this.last) this.last.now = undefined
  }

  read(scene: Scene, now: number): Scene {
    const screen = position(scene)
    if (!scene.playback || screen === undefined || screen >= stage) {
      this.last = undefined
      return scene
    }
    const cut = shortRoute(scene.tour) ? ENCOUNTER : 0
    const mark = { screen, audio: screen, now, cut, detached: scene.rate !== scene.playback }
    if (this.last && continuing(this.last, screen)) {
      mark.detached ||= this.last.detached
      if (mark.detached) advance(mark, this.last, now, scene.rate)
    }
    this.last = mark
    // Accumulated display steps and the sample clock can differ
    // by one floating point bit at an exact boundary. Quantize the
    // delivered cue only (100 ns), never the running clock.
    const cue = Math.round(mark.audio * 1e7) / 1e7
    const tour = cue < HORIZON ? { cue, elapsed: cue - mark.cut } : undefined
    const descent = cue >= HORIZON ? cue - HORIZON : undefined
    return { ...scene, rate: scene.playback, tour, descent }
  }
}
