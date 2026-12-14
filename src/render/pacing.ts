// WebGL can cheaply poll a single submission on the next frame.
export type Fence = () => (() => boolean) | undefined

// Track completed WebGPU submissions without waiting on the CPU. The next
// animation callback always renders the latest pilot input, even after a
// miss. A backlog would show stale camera angles while the HUD reads 60.
export class FramePacer {
  headroom = false
  private pending = 0
  private previous = 0
  private submitted = 0
  private callbacks = 0
  private frames = 0
  private blocked = 0
  private short = 0
  private capped = 0
  private idle = 0
  private busyChecks = 0
  private check?: () => boolean
  private divisor = 1
  private spacing = 0
  private recovery = 0

  private complete = () => {
    this.pending--
  }

  track(work?: Promise<void>, fence?: Fence) {
    if (work) {
      this.pending++
      work.then(this.complete, this.complete)
    } else if (fence && this.callbacks % 4 === 3 && this.capped * 3 >= this.callbacks * 2) {
      // A steady 30 Hz can also be a saturated GPU. Only sample
      // that ambiguous cadence, at most once every four frames.
      this.check = fence()
    }
  }

  admit(now: number) {
    const gap = now - this.previous
    this.previous = now
    if (this.check) {
      if (this.check()) this.busyChecks++
      this.check = undefined
    }
    this.callbacks++
    if (gap > 0 && gap < 12.7) this.short++
    if (gap > 25 && gap < 42) this.capped++
    if (this.pending === 0) this.idle++
    // Intentional skips aren't GPU stalls. Count time from the actual
    // submission so a missed callback can't start a catch-up burst.
    if (now - this.submitted < this.spacing) return false
    if (this.pending >= 2) {
      this.blocked++
      return false
    }
    this.submitted = now
    this.frames++
    return true
  }

  // On high-refresh panels, prefer an even cadence to alternately
  // delivering two frames and missing one. Keep the half-rate option
  // on 90–120 Hz panels, but avoid slower divisors that block the star.
  private fastDisplay(hz: number) {
    if (hz <= 78 || this.short <= this.callbacks * 0.8) {
      this.divisor = 1
      this.recovery = 0
      return
    }
    const limit = Math.max(2, Math.floor(hz / 56))
    const frames = Math.max(1, this.frames)
    this.divisor = Math.min(limit, this.divisor)
    if (this.blocked > 0.08 * (this.frames + this.blocked)) {
      const required = Math.ceil(this.callbacks / frames)
      this.divisor = Math.min(limit, Math.max(this.divisor + 1, required))
      this.recovery = 0
      return
    }
    // Work spanning N refreshes leaves N-1 busy callbacks per frame.
    // Allow the same 8% timing noise as the original two-refresh case.
    const busy = (this.callbacks - this.idle) / frames
    const faster = 1 + Math.ceil(busy - 0.16)
    this.recovery = faster < this.divisor ? this.recovery + 1 : 0
    if (this.recovery >= 5) {
      this.divisor = faster
      this.recovery = 0
    }
  }

  // Measure callback cadence separately from delivered frames. A battery
  // saver sending regular 33 ms callbacks has no spare refreshes to win.
  target(milliseconds: number) {
    const hz = (1000 * this.callbacks) / milliseconds
    this.fastDisplay(hz)
    this.spacing = this.divisor === 1 ? 0 : ((this.divisor - 0.5) * milliseconds) / this.callbacks
    // At 30 Hz there are three or four polls per half-second. A
    // single slow frame is insufficient evidence of saturation.
    const saving = this.busyChecks < 3 && this.capped > 0.84 * this.callbacks && this.idle > 0.8 * this.callbacks
    this.headroom = this.divisor === 1 && this.blocked === 0 && this.idle > this.callbacks * 0.9
    const target = this.divisor > 1 ? Math.min(60, hz / this.divisor) : saving ? 30 : 60
    this.reset()
    return target
  }

  reset() {
    this.busyChecks = 0
    this.callbacks = this.frames = this.capped = this.short = this.idle = this.blocked = 0
  }
}
