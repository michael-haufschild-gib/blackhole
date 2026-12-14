// An optional pipeline can be requested every frame. Compile it once,
// keep failed attempts quiet, and allow a deliberate retry from the HUD.
export class Effect {
  private state: 'idle' | 'loading' | 'ready' | 'failed' = 'idle'

  constructor(private load: () => Promise<void>, private report: (error: unknown) => void) {}

  get ready() { return this.state === 'ready' }

  retry() {
    if (this.state !== 'failed') return false
    this.state = 'idle'
    return true
  }

  prepare() {
    if (this.state !== 'idle') return
    this.state = 'loading'
    void this.load().then(() => {
      this.state = 'ready'
    }, error => {
      this.state = 'failed'
      this.report(error)
    })
  }
}
