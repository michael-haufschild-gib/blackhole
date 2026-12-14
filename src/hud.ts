import {
  ArrowDown,
  ArrowRight,
  ArrowLeftRight,
  ArrowUp,
  Camera as CameraIcon,
  Check,
  ChevronsUp,
  ChevronUp,
  createElement,
  EyeOff,
  Joystick,
  Keyboard,
  Maximize,
  Mouse,
  Move,
  MoveDiagonal,
  Minimize,
  Navigation2,
  Orbit,
  Pause,
  Play,
  Pointer,
  RotateCcw,
  Route,
  SlidersHorizontal,
  Star,
  Volume2,
  VolumeX,
  X,
  type IconNode,
} from 'lucide'
import type { Descent } from './flight/descent.ts'
import { DEFAULT_SPIN } from './render/lens.ts'
import { DEFAULT_DOPPLER, type Camera, type Flight, type Mode } from './flight.ts'

type Quality = 'Auto' | 'Performance' | 'High' | 'Ultra'

const byId = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T
const icon = (shape: IconNode) => createElement(shape, { 'aria-hidden': 'true', 'stroke-width': 1.65 })

function iconButton(id: string, shape: IconNode, action: string, shortcut: string) {
  const button = byId(id)
  button.setAttribute('aria-label', action)
  button.title = action + ' (' + shortcut + ')'
  button.replaceChildren(icon(shape))
}

function write(element: Element, text: string) {
  if (element.textContent !== text) element.textContent = text
}

const modeNames = { start: 'Start', free: 'Free Flight', tour: 'Tour' }

const bindings = {
  start: {
    steer: 'Rotate view', zoom: 'Zoom', thrust: 'Approach / retreat',
    turn: 'Rotate left / right', rise: 'Lower / raise view', boost: 'Move faster',
  },
  free: {
    steer: 'Look around', zoom: 'Thrust power', thrust: 'Forward / reverse',
    turn: 'Turn left / right', rise: 'Descend / ascend', boost: 'Boost',
  },
}

const touchControls = {
  start: 'Drag to rotate the view and pinch to zoom.',
  free: 'Drag to look around. Push the stick up or down to fly, left or right to turn. Pinch to adjust thrust.',
  tour: 'Drag or pinch to take over. The flight stick appears in Free Flight.',
}

// Dragging during the automatic approach cancels it. Once inside,
// looking around replaces steering and the flight menu is unavailable.
const afterEntry = [Move, 'Drag after entry'] as const
const launchGuide = {
  start: [[Move, 'Drag to rotate'], [Mouse, 'Scroll to zoom'], [MoveDiagonal, 'Pinch to zoom']],
  free: [[Move, 'Drag to look'], ['WASD', 'Fly and turn'], [Joystick, 'Stick to fly']],
  tour: [[Route, 'Guided tour'], [Move, 'Steer to take over'], [Move, 'Drag to take over']],
  dive: [[Orbit, 'Auto dive'], afterEntry, afterEntry],
} as const

function tip(id: string, [symbol, label]: readonly [IconNode | string, string]) {
  const marker = typeof symbol === 'string' ? document.createElement('kbd') : icon(symbol)
  if (typeof symbol === 'string') marker.textContent = symbol
  byId(id).replaceChildren(marker, ' ' + label)
}

const sliders = [
  ['Time scale', 0.1, 2, 0.1],
  ['Exposure', 0.25, 2.5, 0.05],
  ['Bloom', 0, 3, 0.05],
  ['Disk light', 0, 3, 0.05],
  ['Stars', 0, 3, 0.05],
  ['Doppler color', 0, 1, 0.05],
  ['Black hole spin', 0, 0.999, 0.001],
] as const

function sliderValue(label: string, n: number) {
  if (label === 'Time scale') return n.toFixed(1) + '×'
  if (label === 'Black hole spin') return n.toFixed(3)
  return Math.round(n * 100) + '%'
}

export class Hud {
  paused = false
  hidden = false
  quality: Quality = 'Auto'
  rate = 1
  look = [0.35, 1.7, 1.3, 1.5, DEFAULT_DOPPLER, DEFAULT_SPIN]
  get spin() {
    return this.look[5]
  }
  onInterrupt?: () => void

  private sound = false
  private revealed = false
  private noticeTimer?: number
  private settings = byId<HTMLDialogElement>('settings')
  private controls = byId<HTMLDialogElement>('controls')
  private cameras = byId<HTMLDialogElement>('cameras')
  private modes = document.querySelectorAll<HTMLButtonElement>('.modes button')
  private qualities = document.querySelectorAll<HTMLButtonElement>('#quality button')
  private views = this.cameras.querySelectorAll<HTMLButtonElement>('button[data-camera]')

  constructor(
    private flight: Flight,
    private onPause: (paused: boolean) => void,
    private onSound: (enabled: boolean) => Promise<void>,
    private onReset: () => void,
  ) {
    // Keep Space bound to flight after a pointer click. Tab navigation still
    // focuses each button and enables normal keyboard activation.
    byId('hud').onmousedown = (event) => {
      if (event.button === 0) {
        if (document.activeElement instanceof HTMLButtonElement) document.activeElement.blur()
        event.preventDefault()
      }
    }
    iconButton('sound', VolumeX, 'Enable sound', 'M')
    iconButton('pause', Pause, 'Pause', 'Space')
    byId('sound').onclick = () => this.toggleSound()
    byId('pause').onclick = () => this.togglePause()
    byId('settings-button').append(icon(SlidersHorizontal))
    byId('settings-button').onclick = () => this.open(this.settings)
    byId('fullscreen').hidden = byId('fullscreen-key').hidden = !document.fullscreenEnabled
    const syncFullscreen = () => {
      const active = document.fullscreenElement
      iconButton('fullscreen', active ? Minimize : Maximize, active ? 'Exit fullscreen' : 'Fullscreen', 'F')
    }
    syncFullscreen()
    document.addEventListener('fullscreenchange', syncFullscreen)
    byId('fullscreen').onclick = () => this.toggleFullscreen()
    byId('help').prepend(icon(Keyboard))
    byId('help').onclick = () => this.toggleHelp()
    byId('ascend').append(icon(ArrowUp))
    byId('descend').append(icon(ArrowDown))
    byId('boost').append(icon(ChevronsUp))

    const modeIcons = { start: Orbit, free: Navigation2, tour: Route }
    this.modes.forEach((button) => {
      const mode = button.dataset.mode as Mode
      button.prepend(icon(modeIcons[mode]))
      button.onclick = () => this.setMode(mode)
    })
    byId('turn').prepend(icon(ArrowLeftRight))
    byId('turn').onclick = () => this.flight.descent?.turn()
    byId('restart').append(icon(RotateCcw))
    byId('restart').onclick = () => this.reset()
    byId('hide').append(icon(EyeOff))
    byId('hide').onclick = () => this.setHidden(true)
    const camera = byId('camera')
    camera.prepend(icon(CameraIcon))
    camera.append(icon(ChevronUp))
    camera.onclick = () => {
      this.open(this.cameras)
      this.cameras.querySelector<HTMLButtonElement>('[aria-pressed=true]')?.focus()
      camera.setAttribute('aria-expanded', 'true')
    }
    this.cameras.onclose = () => camera.setAttribute('aria-expanded', String(this.cameras.open))
    this.views.forEach((button) => {
      button.append(icon(Check))
      button.onclick = () => {
        this.flight.camera = button.dataset.camera as Camera
        this.syncFlight()
        this.cameras.close()
      }
    })
    this.syncFlight()

    for (const panel of [this.controls, this.settings]) {
      const close = panel.querySelector<HTMLButtonElement>('header button')!
      close.append(icon(X))
      close.onclick = () => panel.close()
    }
    for (const panel of [this.controls, this.settings, this.cameras]) {
      panel.onclick = (event) => {
        if (event.target !== panel) return
        const { left, right, top, bottom } = panel.getBoundingClientRect()
        if (event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom) {
          panel.close()
        }
      }
    }

    this.qualities.forEach((button) => {
      button.onclick = () => this.setQuality(button.textContent as Quality)
    })
    const resetSliders = sliders.map(([label, min, max, step], index) => {
      const row = document.createElement('label')
      const slider = document.createElement('input')
      const value = document.createElement('span')
      const initial = index === 0 ? this.rate : this.look[index - 1]
      Object.assign(slider, { type: 'range', min, max, step, value: initial })
      slider.setAttribute('aria-label', label)
      value.setAttribute('aria-hidden', 'true')
      const change = () => {
        const n = slider.valueAsNumber
        if (index === 0) this.rate = n
        else this.look[index - 1] = n
        slider.style.setProperty('--position', ((n - min) / (max - min)) * 100 + '%')
        value.textContent = sliderValue(label, n)
        slider.setAttribute('aria-valuetext', value.textContent)
      }
      slider.oninput = change
      change()
      row.append(label, slider, value)
      byId('sliders').append(row)
      return () => {
        slider.value = String(initial)
        change()
      }
    })
    byId('reset-settings').onclick = () => {
      this.setQuality('Auto')
      resetSliders.forEach((reset) => reset())
    }
    byId('reset-view').prepend(icon(RotateCcw))
    byId('reset-view').onclick = () => this.reset()
  }

  welcome(dive: boolean, start: () => void) {
    const panel = byId<HTMLDialogElement>('launch')
    const preference = byId('start-sound')
    const button = byId('start')
    let enabled = true
    const [motion, desktop, touch] = launchGuide[dive ? 'dive' : this.flight.mode]
    const hiddenStick = this.hidden && !dive && this.flight.mode === 'free'
    tip('motion-tip', motion)
    tip('desktop-tip', desktop)
    tip('touch-tip', hiddenStick ? [Pointer, 'Tap to show controls'] : touch)
    tip('shortcut-tip', dive ? ['B', 'Look back'] : ['?', 'Controls'])
    button.append(icon(ArrowRight))
    preference.prepend(icon(Volume2))
    preference.onclick = () => {
      enabled = !enabled
      preference.setAttribute('aria-pressed', String(enabled))
      preference.firstElementChild!.replaceWith(icon(enabled ? Volume2 : VolumeX))
      write(preference.querySelector('span')!, enabled ? 'Sound on' : 'Sound off')
    }
    panel.oncancel = event => event.preventDefault()
    button.onclick = () => {
      // AudioContext.resume() must run while the click still has user activation.
      if (enabled) void this.toggleSound()
      panel.close()
      byId('hud').hidden = false
      start()
    }
    panel.showModal()
  }

  enableStar(request: () => string | undefined) {
    const star = byId('respawn')
    star.hidden = false
    star.append(icon(Star))
    star.onclick = () => {
      const message = request()
      if (message) this.notice(message)
      else if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
        star.animate([{ color: '#ffb669', transform: 'scale(1.25)' }, {}], { duration: 640 })
      }
    }
  }

  get menuOpen() {
    return this.settings.open || this.controls.open || this.cameras.open
  }

  private open(panel: HTMLDialogElement) {
    this.onInterrupt?.()
    panel.showModal()
  }

  close() {
    if (!this.menuOpen) return false
    this.settings.close()
    this.controls.close()
    this.cameras.close()
    return true
  }

  setHidden(hidden: boolean) {
    if (hidden) {
      this.onInterrupt?.()
      this.close()
    }
    this.hidden = hidden
    this.revealed = !!this.flight.descent && !hidden
    document.body.classList.toggle('hud-hidden', hidden)
    byId('hud').inert = hidden
    this.syncPad()
  }

  toggleHelp() {
    if (this.flight.descent) return
    if (this.controls.open) return this.controls.close()
    this.close()
    const { mode } = this.flight
    const profile = mode === 'start' ? 'start' : 'free'
    write(byId('mode-name'), modeNames[mode])
    byId('tour-controls').hidden = mode !== 'tour'
    byId('entry-controls').hidden = mode !== 'free'
    write(byId('touch-controls'), touchControls[mode])
    for (const [action, label] of Object.entries(bindings[profile])) write(byId(action + '-label'), label)
    this.open(this.controls)
  }

  togglePause() {
    this.paused = !this.paused
    if (this.paused) this.onInterrupt?.()
    this.syncPad()
    iconButton('pause', this.paused ? Play : Pause, this.paused ? 'Resume' : 'Pause', 'Space')
    this.onPause(this.paused)
  }

  async toggleSound() {
    this.sound = !this.sound
    const desired = this.sound
    iconButton('sound', desired ? Volume2 : VolumeX, desired ? 'Mute sound' : 'Enable sound', 'M')
    try {
      await this.onSound(desired)
    } catch {
      if (this.sound === desired) this.soundUnavailable()
    }
  }

  soundUnavailable() {
    if (!this.sound) return
    this.sound = false
    iconButton('sound', VolumeX, 'Enable sound', 'M')
    this.notice('Audio unavailable. Tap the speaker or press M to retry.')
  }

  async toggleFullscreen() {
    try {
      if (document.fullscreenElement) await document.exitFullscreen()
      else await document.documentElement.requestFullscreen()
    } catch {
      this.notice('Fullscreen unavailable')
    }
  }

  cycleCamera() {
    const current = Array.from(this.views).findIndex((view) => view.dataset.camera === this.flight.camera)
    this.flight.camera = this.views[(current + 1) % this.views.length].dataset.camera as Camera
    this.syncFlight()
  }

  reset() {
    this.onInterrupt?.()
    this.close()
    this.onReset()
    this.syncFlight()
  }

  setMode(mode: Mode) {
    this.onInterrupt?.()
    this.flight.select(mode)
    this.syncFlight()
  }

  private setQuality(quality: Quality) {
    this.quality = quality
    this.qualities.forEach((button) =>
      button.setAttribute('aria-pressed', String(button.textContent === quality)),
    )
  }

  private syncPad() {
    byId('flight-pad').hidden = this.paused || this.hidden || this.flight.mode !== 'free'
  }

  private handoff(inside: boolean) {
    const exterior = '.bottom, #settings-button, #help, #flight-pad'
    // Park existing focus on the scene during the fade. A fresh Tab
    // reaches sound, pause and the two descent actions in order.
    if (document.activeElement?.closest(inside ? '#hud' : '#fall-controls')) {
      byId(inside ? 'space' : 'pause').focus({ preventScroll: true })
    }
    this.revealed = false
    document.querySelectorAll<HTMLElement>(exterior).forEach(item => { item.inert = inside })
  }

  private syncFlight() {
    const { mode, camera } = this.flight
    document.body.dataset.mode = mode
    const replay = byId('respawn')
    const label = mode === 'tour' ? 'Replay star and restart Tour' : 'Respawn star'
    replay.title = label
    replay.setAttribute('aria-label', label)
    this.syncPad()
    this.modes.forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.mode === mode)))
    this.views.forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.camera === camera)))
    write(byId('camera').querySelector('span')!, camera)
    byId('camera').setAttribute('aria-label', camera)
  }

  notice(message: string) {
    // Optional work can fail behind the launch dialog.
    const panel = byId<HTMLDialogElement>('launch')
    if (panel.open) {
      panel.addEventListener('close', () => this.notice(message), { once: true })
      return
    }
    const toast = byId('hud-notice')
    toast.textContent = message
    toast.hidden = false
    window.clearTimeout(this.noticeTimer)
    this.noticeTimer = window.setTimeout(() => {
      toast.hidden = true
    }, 2400)
  }

  private phase(dive: Descent) {
    // Let the point fill the frame before showing the controls.
    if (dive.emerging && !this.revealed && !this.paused && byId('hud-notice').hidden) {
      return 'crossing'
    }
    return dive.arrived ? 'arrival' : 'inside'
  }

  private syncDescent() {
    const dive = this.flight.descent
    const body = document.body
    if (!dive) {
      if (body.dataset.descent) {
        this.handoff(false)
        delete body.dataset.descent
        byId('space').setAttribute('aria-label', 'Black hole flight simulation')
        byId('space').setAttribute('aria-description', 'Press ? for flight controls.')
      }
      return false
    }
    if (!body.dataset.descent) {
      this.close()
      // Keep an active look gesture. The descent ignores thrust and
      // reset clears the held flight controls before returning outside.
      this.handoff(true)
      this.syncFlight()
    }
    const phase = this.phase(dive)
    if (body.dataset.descent !== phase) {
      body.dataset.descent = phase
      const description = dive.arrived ? 'Mr Knuffi, the singing singularity' : 'Falling toward the singularity'
      byId('space').setAttribute('aria-label', description)
      byId('space').setAttribute('aria-description', 'Press R to reset flight.')
    }
    byId('turn').hidden = !dive.steerable
    const action = dive.behind ? 'Look ahead' : 'Look back'
    write(byId('turn').querySelector('span')!, action)
    byId('turn').title = action + ' (B)'
    return true
  }

  update(backend: string, fps: number, tracing: boolean) {
    if (this.syncDescent()) return
    const { speed, radius, mode } = this.flight
    write(byId('speed'), speed.toFixed(2))
    write(byId('radius'), radius.toFixed(1))
    if (this.settings.open) {
      const optics = this.spin === 0 ? 'Zero spin' : tracing ? 'Kerr rays' : 'Kerr shadow'
      write(byId('renderer'), backend + '  ·  ' + optics + '  ·  ' + Math.round(fps) + ' FPS')
    }
    if (
      document.body.dataset.mode !== mode ||
      byId('camera').getAttribute('aria-label') !== this.flight.camera
    ) {
      this.syncFlight()
    }
  }
}
