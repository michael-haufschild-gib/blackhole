import {
  ArrowDown,
  ArrowUp,
  Camera as CameraIcon,
  Check,
  ChevronsUp,
  ChevronUp,
  createElement,
  EyeOff,
  Keyboard,
  Maximize,
  Minimize,
  Navigation2,
  Orbit,
  Pause,
  Play,
  RotateCcw,
  SlidersHorizontal,
  Volume2,
  VolumeX,
  Waves,
  X,
  type IconNode,
} from 'lucide'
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

const bindings = {
  orbit: ['Orbit', 'Zoom', 'Approach / retreat', 'Orbit left / right'],
  free: ['Free flight', 'Thrust power', 'Forward / reverse', 'Strafe left / right'],
  surf: ['Disk surf', 'Orbit radius', 'Faster / slower', 'Move inward / outward'],
}

const touchControls = {
  orbit: 'Drag to orbit and pinch to zoom. Free flight and Disk surf add a stick and altitude controls.',
  free: 'Drag to aim and pinch to adjust thrust. Use the stick to fly, the arrows to change altitude and the double chevron to boost.',
  surf: 'Drag to look around and pinch to change radius. Move the stick up or down for speed and left or right for radius. Hold an arrow to change clearance or the double chevron to boost.',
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
    onReset: () => void,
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

    const modeIcons = { orbit: Orbit, free: Navigation2, surf: Waves }
    this.modes.forEach((button) => {
      const mode = button.dataset.mode as Mode
      button.prepend(icon(modeIcons[mode]))
      button.onclick = () => this.setMode(mode)
    })
    byId('hide').append(icon(EyeOff))
    byId('hide').onclick = () => this.setHidden(true)
    const camera = byId('camera')
    camera.prepend(icon(CameraIcon))
    camera.append(icon(ChevronUp))
    camera.onclick = () => {
      this.open(this.cameras)
      camera.setAttribute('aria-expanded', 'true')
    }
    this.cameras.onclose = () => camera.setAttribute('aria-expanded', String(this.cameras.open))
    byId('tour').append(icon(Check))
    byId('tour').onclick = () => {
      this.toggleTour()
      this.cameras.close()
    }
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
    byId('reset-view').onclick = () => {
      this.close()
      onReset()
      this.syncFlight()
    }
    byId('hud').hidden = false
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
    document.body.classList.toggle('hud-hidden', hidden)
    byId('hud').inert = hidden
  }

  toggleHelp() {
    if (this.controls.open) return this.controls.close()
    this.close()
    const [mode, zoom, thrust, strafe] = bindings[this.flight.mode]
    write(byId('mode-name'), mode)
    write(byId('touch-controls'), touchControls[this.flight.mode])
    write(byId('zoom-label'), zoom)
    write(byId('thrust-label'), thrust)
    write(byId('strafe-label'), strafe)
    this.open(this.controls)
  }

  togglePause() {
    this.paused = !this.paused
    if (this.paused) this.onInterrupt?.()
    byId('flight-pad').hidden = this.paused || this.flight.touring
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
      if (this.sound !== desired) return
      this.sound = false
      iconButton('sound', VolumeX, 'Enable sound', 'M')
      this.notice('Audio unavailable')
    }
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

  toggleTour() {
    this.onInterrupt?.()
    if (this.flight.touring) this.flight.select(this.flight.mode)
    else this.flight.tour()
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

  private get cameraLabel() {
    return this.flight.touring ? 'Grand tour' : this.flight.camera + ' cam'
  }

  private syncFlight() {
    const { mode, camera, touring } = this.flight
    document.body.dataset.mode = mode
    byId('flight-pad').hidden = this.paused || touring
    this.modes.forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.mode === mode)))
    this.views.forEach((button) =>
      button.setAttribute('aria-pressed', String(!touring && button.dataset.camera === camera)),
    )
    byId('tour').setAttribute('aria-pressed', String(touring))
    write(byId('camera').querySelector('span')!, this.cameraLabel)
    byId('camera').setAttribute('aria-label', this.cameraLabel)
  }

  private notice(message: string) {
    const toast = byId('hud-notice')
    toast.textContent = message
    toast.hidden = false
    window.clearTimeout(this.noticeTimer)
    this.noticeTimer = window.setTimeout(() => {
      toast.hidden = true
    }, 2400)
  }

  update(backend: string, fps: number, tracing: boolean) {
    const { speed, radius, mode } = this.flight
    write(byId('speed'), speed.toFixed(2))
    write(byId('radius'), radius.toFixed(1))
    if (this.settings.open) {
      const optics = this.spin === 0 ? 'Zero spin' : tracing ? 'Kerr rays' : 'Kerr shadow'
      write(byId('renderer'), backend + '  ·  ' + optics + '  ·  ' + Math.round(fps) + ' FPS')
    }
    if (
      document.body.dataset.mode !== mode ||
      byId('camera').getAttribute('aria-label') !== this.cameraLabel
    ) {
      this.syncFlight()
    }
  }
}
