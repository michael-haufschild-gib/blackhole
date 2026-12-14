import type { Flight, Controls } from './flight.ts'
import type { Hud } from './hud.ts'

const axes = new Set([
  'KeyW',
  'KeyA',
  'KeyS',
  'KeyD',
  'KeyQ',
  'KeyE',
  'ShiftLeft',
  'ShiftRight',
  'ArrowLeft',
  'ArrowRight',
  'ArrowUp',
  'ArrowDown',
])

function keyboard(hud: Hud, flight: Flight) {
  const keys = new Set<string>()
  const actions: Record<string, () => void> = {
    Digit1: () => hud.setMode('start'),
    Digit2: () => hud.setMode('free'),
    Digit3: () => hud.setMode('tour'),
    Space: () => hud.togglePause(),
    KeyC: () => hud.cycleCamera(),
    KeyB: () => flight.descent?.turn(),
    KeyF: () => hud.toggleFullscreen(),
    KeyM: () => hud.toggleSound(),
    KeyH: () => hud.setHidden(!hud.hidden),
    KeyR: () => hud.reset(),
  }
  function flightKey(e: KeyboardEvent) {
    if (hud.menuOpen || e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return
    if (e.code === 'Space' && e.target instanceof HTMLButtonElement && e.target.matches(':focus-visible'))
      return
    if (axes.has(e.code)) {
      if (!hud.paused) keys.add(e.code)
      e.preventDefault()
    } else if (actions[e.code]) {
      if (!e.repeat) actions[e.code]()
      e.preventDefault()
    }
  }
  window.addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented) return
    if (e.key === 'Escape') {
      if (!hud.close()) hud.setHidden(false)
    } else if (e.key === '?') {
      if (!e.repeat) hud.toggleHelp()
    } else flightKey(e)
  })
  window.addEventListener('keyup', (e) => keys.delete(e.code))
  return keys
}

// Only the finger that started a press can release it. Capture may also end
// without a pointerup when a system gesture or a native dialog takes over.
function onRelease(element: HTMLElement, release: (e: PointerEvent) => void) {
  element.onpointerup = release
  element.onpointercancel = release
  element.onlostpointercapture = release
}

function holdButton(id: string, enabled: () => boolean) {
  const button = document.getElementById(id)!
  let owner: number | string | undefined
  function reset() {
    if (owner === undefined) return
    owner = undefined
    button.classList.remove('active')
  }
  button.onpointerdown = (e) => {
    if (owner !== undefined || !enabled()) return
    button.setPointerCapture(e.pointerId)
    owner = e.pointerId
    button.classList.add('active')
  }
  onRelease(button, (e) => {
    if (owner === e.pointerId) reset()
  })
  button.onkeydown = (e) => {
    if (e.code !== 'Space' && e.code !== 'Enter') return
    e.preventDefault()
    if (owner !== undefined || e.repeat || !enabled()) return
    owner = e.code
    button.classList.add('active')
  }
  button.onkeyup = (e) => {
    if (owner === e.code) reset()
  }
  button.onblur = () => {
    if (typeof owner === 'string') reset()
  }
  return { held: () => owner !== undefined, reset }
}

function joystick(enabled: () => boolean) {
  const stick = document.getElementById('stick')!
  const knob = stick.querySelector('i')!
  const axis = { x: 0, y: 0 }
  let pointer: number | undefined
  let cx = 0,
    cy = 0
  function reset() {
    if (pointer === undefined) return
    pointer = undefined
    axis.x = axis.y = 0
    knob.style.transform = ''
  }
  function move(e: PointerEvent) {
    if (e.pointerId !== pointer) return
    const x = e.clientX - cx,
      y = e.clientY - cy
    const s = Math.max(28, Math.hypot(x, y))
    axis.x = x / s
    axis.y = -y / s
    knob.style.transform = 'translate(' + axis.x * 23 + 'px,' + -axis.y * 23 + 'px)'
  }
  stick.onpointerdown = (e) => {
    if (pointer !== undefined || !enabled()) return
    // Geometry is stable until the next resize, which cancels the gesture.
    const r = stick.getBoundingClientRect()
    cx = r.left + r.width / 2
    cy = r.top + r.height / 2
    stick.setPointerCapture(e.pointerId)
    pointer = e.pointerId
    move(e)
  }
  stick.onpointermove = move
  onRelease(stick, (e) => {
    if (e.pointerId === pointer) reset()
  })
  return { axis, reset }
}

function gestures(canvas: HTMLCanvasElement, hud: Hud, flight: Flight) {
  const points = new Map<number, [number, number]>()
  let dragging = false,
    scale = 0,
    reveal = false
  function reset() {
    if (!points.size) return
    points.clear()
    canvas.classList.remove('dragging')
  }
  function separation() {
    const [a, b] = points.values()
    return Math.hypot(b[0] - a[0], b[1] - a[1])
  }
  canvas.onpointerdown = (e) => {
    if (hud.close() || (hud.paused && !hud.hidden)) return
    if (!points.size) {
      scale = 1 / Math.max(500, canvas.clientHeight)
      dragging = false
      // Releasing an exterior drag during the fade is not a request
      // to bring the controls back.
      reveal = hud.hidden || !!flight.descent
    } else dragging = true // A pinch can never be a tap to restore the HUD.
    canvas.setPointerCapture(e.pointerId)
    points.set(e.pointerId, [e.clientX, e.clientY])
    canvas.classList.add('dragging')
  }
  canvas.onpointermove = (e) => {
    const p = points.get(e.pointerId)
    if (!p) return
    const dx = e.clientX - p[0],
      dy = e.clientY - p[1]
    // Measure from contact until a drag wins. Tiny movements during
    // a tap must neither steer nor add up to a lost HUD reveal.
    if (!dragging && dx*dx + dy*dy < 36) return
    dragging = true
    const start = points.size === 2 ? separation() : 0
    p[0] = e.clientX
    p[1] = e.clientY
    if (hud.paused) return
    if (start > 5) flight.zoom(Math.log(start / Math.max(5, separation())))
    else if (points.size === 1) {
      if (flight.mode === 'start') flight.drag(dx * scale * 2, dy * scale * 1.16)
      else flight.drag(dx * scale * 1.8, dy * scale * 1.8)
    }
  }
  onRelease(canvas, (e) => {
    if (!points.delete(e.pointerId)) return
    if (!points.size) canvas.classList.remove('dragging')
    if (e.type === 'pointerup' && !dragging && reveal) hud.setHidden(false)
  })
  canvas.onwheel = (e) => {
    e.preventDefault()
    if (hud.paused || hud.menuOpen) return
    const units = e.deltaMode === 1 ? 16 : 1
    flight.zoom(e.deltaY * units * (e.ctrlKey ? 0.012 : 0.0015))
  }
  return reset
}

export function input(canvas: HTMLCanvasElement, hud: Hud, flight: Flight) {
  const keys = keyboard(hud, flight)
  const endGesture = gestures(canvas, hud, flight)
  const enabled = () => !hud.paused && !hud.hidden && !hud.menuOpen && flight.mode === 'free' && !flight.descent
  const stick = joystick(enabled)
  const boost = holdButton('boost', enabled)
  const up = holdButton('ascend', enabled)
  const down = holdButton('descend', enabled)

  function releasePointers() {
    endGesture()
    stick.reset()
    boost.reset()
    up.reset()
    down.reset()
  }
  function release() {
    keys.clear()
    releasePointers()
  }
  hud.onInterrupt = release
  window.addEventListener('resize', releasePointers)
  window.addEventListener('blur', release)
  window.addEventListener('pagehide', release)
  document.addEventListener('visibilitychange', release)

  const axis = (positive: string, negative: string, touch = 0) =>
    Math.max(-1, Math.min(1, Number(keys.has(positive)) - Number(keys.has(negative)) + touch))
  return (): Controls => ({
    thrust: axis('KeyW', 'KeyS', stick.axis.y),
    turn: axis('KeyD', 'KeyA', stick.axis.x),
    rise: axis('KeyE', 'KeyQ', Number(up.held()) - Number(down.held())),
    boost: boost.held() || keys.has('ShiftLeft') || keys.has('ShiftRight'),
    yaw: axis('ArrowRight', 'ArrowLeft'),
    pitch: axis('ArrowDown', 'ArrowUp'),
  })
}
