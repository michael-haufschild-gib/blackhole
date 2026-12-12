// Track completed WebGPU submissions without waiting on the CPU. The next
// animation callback always renders the latest pilot input, even after a
// miss. A backlog would show stale camera angles while the HUD reads 60.
export class FramePacer {
  headroom = false
  private pending = 0
  private previous = 0
  private submitted = 0
  private callbacks = 0
  private blocked = 0
  private short = 0
  private capped = 0
  private idle = 0
  private halfRate = false
  private recovery = 0

  private complete = () => {
    this.pending--
  }

  track(work?: Promise<void>) {
    if (!work) return
    this.pending++
    work.then(this.complete, this.complete)
  }

  admit(now: number) {
    const gap = now - this.previous
    this.previous = now
    this.callbacks++
    if (gap > 0 && gap < 12.7) this.short++
    if (gap > 25 && gap < 42) this.capped++
    if (this.pending === 0) this.idle++
    if (this.pending >= 2) {
      this.blocked++
      return false
    }
    if (this.halfRate && now - this.submitted < 13) return false
    this.submitted = now
    return true
  }

  // On high-refresh panels, prefer an even cadence to alternately
  // delivering two frames and missing one. Resume native refresh when
  // the GPU regularly finishes within a single refresh again.
  private fastDisplay(available: boolean) {
    if (!available) {
      this.halfRate = false
      this.recovery = 0
    } else if (this.blocked > 0.08 * this.callbacks) {
      this.halfRate = true
      this.recovery = 0
    } else if (this.halfRate) {
      this.recovery = this.idle > this.callbacks * 0.92 ? this.recovery + 1 : 0
      if (this.recovery >= 5) this.halfRate = false
    }
  }

  // Measure callback cadence separately from delivered frames. A battery
  // saver sending regular 33 ms callbacks has no spare refreshes to win.
  target(milliseconds: number) {
    const hz = (1000 * this.callbacks) / milliseconds
    this.fastDisplay(hz > 78 && this.short > this.callbacks * 0.8)
    const saving = this.capped > 0.84 * this.callbacks && this.idle > 0.8 * this.callbacks
    this.headroom = !this.halfRate && this.blocked === 0 && this.idle > this.callbacks * 0.9
    const target = this.halfRate ? Math.min(60, hz * 0.5) : saving ? 30 : 60
    this.callbacks = this.capped = this.short = this.idle = this.blocked = 0
    return target
  }
}
