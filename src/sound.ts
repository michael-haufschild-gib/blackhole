import type { Scene } from './music/notation.ts'
import type { Score } from './music/score.ts'

// One Web Audio clock. Construct and resume during the gesture, before
// asking Vite for the score or making any instruments.
export class Soundscape {
  private context?: AudioContext
  private loading?: Promise<Score>
  private playing?: Score
  private enabled = false
  private paused = false
  private revision = 0
  private sleep?: number
  private pending?: { cancel(): void, changed(): void }

  constructor(private unavailable?: () => void) {}

  get preparing() { return this.pending !== undefined }

  async setEnabled(enabled: boolean) {
    this.enabled = enabled
    if (enabled) await this.wake()
    else this.hold()
  }

  setPaused(paused: boolean) {
    if (this.paused === paused) return
    this.paused = paused
    if (!this.enabled) return
    if (paused) this.hold()
    else this.restore()
  }

  update(scene: Scene) {
    this.playing?.update(scene)
  }

  private restore() {
    void this.wake().catch(() => this.unavailable?.())
  }

  // An OS interruption can stop the clock even on a visible page.
  // Try once. A denied or stalled resume returns control to the HUD.
  private changed(ctx: AudioContext) {
    if (ctx !== this.context) return
    if (this.pending) return this.pending.changed()
    if (!this.enabled || this.paused) {
      if (ctx.state === 'running' && this.sleep === undefined) this.hold()
      return
    }
    if (ctx.state === 'running') return
    if (ctx.state !== 'closed') {
      this.silence()
      return this.restore()
    }
    this.enabled = false
    this.discard()
    this.unavailable?.()
  }

  private discard(ctx = this.context) {
    if (!ctx || this.context !== ctx) return
    ctx.onstatechange = null
    window.clearTimeout(this.sleep)
    this.context = this.loading = this.playing = undefined
    if (ctx.state !== 'closed') void ctx.close().catch(() => {})
  }

  private async load(ctx: AudioContext) {
    try {
      const { Score } = await import('./music/score.ts')
      return await Score.open(ctx)
    } catch (error) {
      // A mute, pause or newer gesture can supersede a failed load.
      // Do not keep a rejected promise for the next activation.
      this.discard(ctx)
      throw error
    }
  }

  private begin() {
    this.pending?.cancel()
    this.pending = undefined
    window.clearTimeout(this.sleep)
    this.sleep = undefined
    return ++this.revision
  }

  // Some browsers leave resume() pending until another user gesture.
  // Others settle it before the clock actually leaves interruption.
  private async activate(ctx: AudioContext) {
    const unlocked = ctx.resume()
    const prepared = this.loading ??= this.load(ctx)
    const ready = Promise.all([prepared, unlocked])
    let timer: number | undefined
    try {
      return await new Promise<Score | undefined>((resolve, reject) => {
        let score: Score | undefined
        const changed = () => {
          if (ctx.state === 'closed') reject(new Error('Audio context closed'))
          if (score && ctx.state === 'running') resolve(score)
        }
        // A mute cancels the unlock immediately. Let the shared graph
        // finish or be discarded before a waiting caller can retry.
        const cancel = () => { void prepared.then(() => resolve(undefined), reject) }
        this.pending = { changed, cancel }
        timer = window.setTimeout(() => reject(new Error('Audio activation timed out')), 4000)
        ready.then(([loaded]) => {
          score = loaded
          changed()
        }, reject)
      })
    } finally {
      window.clearTimeout(timer)
    }
  }

  private async wake() {
    const stamp = this.begin()
    try {
      if (this.context?.state === 'closed') this.discard()
      const ctx = this.context ??= new AudioContext()
      ctx.onstatechange = () => this.changed(ctx)
      const score = await this.activate(ctx)
      if (stamp !== this.revision) return
      this.pending = undefined
      if (this.paused) this.hold()
      else this.playing = score
    } catch (error) {
      if (stamp !== this.revision) return
      this.pending = undefined
      this.enabled = false
      this.discard()
      throw error
    }
  }

  private silence() {
    this.playing?.quiet()
    this.playing = undefined
  }

  private hold() {
    const stamp = this.begin()
    const ctx = this.context
    if (!ctx) return
    this.silence()
    // Finish the click-free fade before suspending. A rapid unmute
    // must not be undone by an older suspend request.
    this.sleep = window.setTimeout(() => {
      if (stamp !== this.revision) return
      this.sleep = undefined
      void ctx.suspend().catch(() => {
        if (stamp === this.revision) this.discard(ctx)
      })
    }, 196)
  }
}
