import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Flight, type Mode } from '../src/flight.ts'
import { input } from '../src/input.ts'
import type { Hud } from '../src/hud.ts'

// Replay interruptions at exact points between pointer events, independently
// of when the next animation frame arrives. Browser tests exercise real capture.
class Surface extends EventTarget {
  style = {}
  captures = new Set<number>()
  classList = { add() {}, remove() {} }
  clientHeight = 680
  getBoundingClientRect() {
    return { left: 0, top: 0, width: 78, height: 78 }
  }
  setPointerCapture(id: number) {
    this.captures.add(id)
  }
  hasPointerCapture(id: number) {
    return this.captures.has(id)
  }
  querySelector() {
    return new Surface()
  }
  send(type: string, data: object = {}) {
    const event = Object.assign(new Event(type), data)
    this.dispatchEvent(event)
    Reflect.get(this, 'on' + type)?.call(this, event)
  }
  pointer(type: string, pointerId: number, clientX = 39, clientY = 39) {
    this.send('pointer' + type, { pointerId, clientX, clientY })
    if ((type === 'up' || type === 'cancel') && this.captures.delete(pointerId)) {
      this.send('lostpointercapture', { pointerId })
    }
  }
}

function cockpit() {
  const stick = new Surface()
  const boost = new Surface()
  const canvas = new Surface()
  const viewport = new Surface()
  const getElementById = (id: string) => ({ stick, boost })[id] ?? new Surface()
  Object.assign(globalThis, {
    window: viewport,
    document: Object.assign(new Surface(), { getElementById }),
    HTMLInputElement: class {},
    HTMLSelectElement: class {},
    HTMLButtonElement: class {},
  })
  const flight = new Flight()
  const hud = {
    paused: false, hidden: false, menuOpen: false,
    close: () => false,
    setMode(mode: Mode) { flight.select(mode) },
    reset() { flight.reset() },
    setHidden(hidden: boolean) { this.hidden = hidden },
  }
  const controls = input(canvas as unknown as HTMLCanvasElement, hud as Hud, flight)
  return { flight, hud, controls, stick, boost, canvas, viewport }
}

test('1–3 select flight modes, 4 and 5 are unbound, reset restores the opening camera', () => {
  const { viewport, flight, hud } = cockpit()
  const key = (code: string) => viewport.send('keydown', { code })
  flight.camera = 'Wide'
  for (const [code, mode] of [['Digit3', 'tour'], ['Digit2', 'free'], ['Digit1', 'start']]) {
    key(code)
    assert.equal(flight.mode, mode)
    key('Digit4')
    key('Digit5')
    assert.equal(flight.mode, mode)
    assert.equal(flight.camera, 'Wide')
  }
  hud.menuOpen = true
  key('Digit3')
  assert.equal(flight.mode, 'start', 'a modal owns the keyboard')
  hud.menuOpen = false
  key('Digit3')
  key('KeyR')
  assert.equal(flight.mode, 'start')
  assert.equal(flight.camera, 'Chase')
  assert.equal(flight.radius, 48)
})

test('the hidden flight pad stays inactive until a gesture takes over from Tour', () => {
  const { flight, stick, boost, controls, canvas } = cockpit()
  flight.select('tour')
  stick.pointer('down', 1, 39, 4)
  boost.pointer('down', 2)
  assert.equal(controls().thrust, 0)
  assert.equal(controls().boost, false)
  canvas.pointer('down', 3)
  canvas.pointer('move', 3, 100, 120)
  assert.equal(flight.mode, 'free')
  stick.pointer('down', 4, 39, 4)
  assert.equal(controls().thrust, 1)
})

test('Shift used for help or reverse tab does not take over until there is a flight input', () => {
  const { viewport, flight, controls } = cockpit()
  flight.tour()
  viewport.send('keydown', { code: 'ShiftLeft' })
  for (let i = 0; i < 45; i++) flight.update(1/60, controls())
  assert.equal(flight.mode, 'tour')
  viewport.send('keydown', { code: 'KeyW' })
  flight.update(1/60, controls())
  assert.equal(flight.mode, 'free')
  assert.ok(flight.boost > 0)
})

test('a tap with finger jitter reveals the HUD without steering out of a tour or dive', () => {
  for (const view of ['tour', 'dive']) {
    const { flight, hud, canvas, controls } = cockpit()
    flight.preset(view, 1.6)
    hud.hidden = true
    canvas.pointer('down', 1)
    for (const x of [40, 41, 38, 40, 39, 41]) canvas.pointer('move', 1, x, 38)
    canvas.pointer('up', 1, 41, 38)
    assert.equal(hud.hidden, false)
    for (let i = 0; i < 300; i++) flight.update(1/60, controls())
    if (view === 'tour') assert.equal(flight.mode, 'tour')
    else assert.ok(flight.descent)
  }
})

test('short drag deltas add up to a real takeover without restoring hidden UI', () => {
  const { flight, hud, canvas } = cockpit()
  flight.tour()
  hud.hidden = true
  canvas.pointer('down', 1)
  for (let i = 1; i < 10; i++) canvas.pointer('move', 1, 39 + i, 39)
  canvas.pointer('up', 1, 48, 39)
  assert.equal(hud.hidden, true)
  assert.equal(flight.mode, 'free')
})

test('wheel, thrust and steering take over a tour in the same camera', () => {
  for (const code of ['wheel', 'KeyW', 'KeyA', 'KeyQ', 'ArrowLeft']) {
    const { canvas, controls, flight, viewport } = cockpit()
    flight.select('tour')
    flight.camera = 'Pilot'
    assert.equal(flight.touring, true)
    if (code === 'wheel') canvas.send(code, { deltaY: 80 })
    else viewport.send('keydown', { code })
    flight.update(1 / 60, controls())
    assert.equal(flight.mode, 'free', code)
    assert.equal(flight.camera, 'Pilot')
  }
})

test('paused drag, pinch and wheel cannot queue a viewpoint change on resume', () => {
  const { canvas, flight, hud, controls } = cockpit()
  const reference = new Flight()
  hud.paused = true
  canvas.pointer('down', 1, 100, 100)
  canvas.pointer('move', 1, 140, 250)
  canvas.pointer('down', 2, 120, 100)
  canvas.pointer('move', 2, 120, 350)
  canvas.send('wheel', { deltaY: 120, preventDefault() {} })
  hud.paused = false
  flight.update(1 / 30, controls())
  reference.update(1 / 30, controls())
  assert.deepEqual(flight.position, reference.position)
})

test('one finger owns the stick until it releases or the gesture is cancelled', () => {
  const { flight, stick, controls, viewport } = cockpit()
  flight.select('free')
  stick.pointer('down', 1, 39, 4)
  stick.pointer('down', 2, 39, 74)
  stick.pointer('up', 2)
  assert.equal(controls().thrust, 1)
  viewport.send('keydown', { code: 'KeyW' })
  assert.equal(controls().thrust, 1, 'keyboard and stick share the normal thrust range')
  viewport.send('keyup', { code: 'KeyW' })
  stick.pointer('cancel', 1)
  assert.equal(controls().thrust, 0)
})

test('backgrounding a page releases keys, boost and even a still-captured stick', () => {
  const { flight, stick, boost, controls, viewport } = cockpit()
  flight.select('free')
  viewport.send('keydown', { code: 'KeyQ' })
  stick.pointer('down', 1, 39, 4)
  boost.pointer('down', 2)
  assert.equal(controls().thrust, 1)
  assert.equal(controls().boost, true)
  assert.equal(controls().rise, -1)
  viewport.send('pagehide')
  stick.pointer('move', 1, 39, 72)
  assert.deepEqual(controls(), { thrust: 0, turn: 0, rise: 0, boost: false, yaw: 0, pitch: 0 })
})

test('a rotation cancels an in-flight drag before coordinates can jump', () => {
  const { flight, canvas, controls, viewport } = cockpit()
  const reference = new Flight()
  canvas.pointer('down', 1)
  viewport.send('resize')
  canvas.pointer('move', 1, 110, 180)
  flight.update(1 / 30, controls())
  reference.update(1 / 30, controls())
  assert.deepEqual(flight.position, reference.position)
})

test('only a single tap restores the hidden HUD, including during pause', () => {
  const { hud, canvas } = cockpit()
  hud.hidden = true
  canvas.pointer('down', 1, 39, 4)
  canvas.pointer('down', 2, 39, 74)
  canvas.pointer('move', 1, 39, 3)
  canvas.pointer('up', 2)
  canvas.pointer('up', 1)
  assert.equal(hud.hidden, true)
  hud.paused = true
  canvas.pointer('down', 3)
  canvas.pointer('up', 3)
  assert.equal(hud.hidden, false)
})

function travel(key: string, initial: Mode, aspect: number, boosted: boolean) {
  const { viewport, flight, controls } = cockpit()
  flight.preset(initial, aspect)
  const direction = key === 'KeyW' ? 1 : -1
  const measure = () => {
    const { frame } = flight.frame(aspect, 860, [1, 1, 1, 1])
    const r = flight.radius
    const angle = Math.asin(2.598076 * Math.sqrt(1 - 1/r) / r)
    return { size: Math.tan(angle) / frame[11], radius: r }
  }
  let before = measure()
  viewport.send('keydown', { code: key })
  if (boosted) viewport.send('keydown', { code: 'ShiftLeft' })
  for (let i = 0; i < 4 * 60; i++) {
    flight.update(1/60, controls())
    const after = measure()
    const at = key + ' from ' + initial + ', step ' + i + ' aspect ' + aspect
    assert.ok((before.radius - after.radius) * direction > 0, 'wrong travel direction ' + at)
    assert.ok((after.size - before.size) * direction > 0, 'reversed image motion ' + at)
    before = after
  }
}

test('W flies forward and S backward in both world and screen space from the first step', () => {
  for (const key of ['KeyW', 'KeyS']) {
    for (const mode of ['tour', 'free'] as const) {
      for (const aspect of [0.46, 1, 1.6, 2.4]) {
        for (const boost of [false, true]) travel(key, mode, aspect, boost)
      }
    }
  }
})

test('A and D turn in place and set the direction of forward flight', () => {
  for (const code of ['KeyA', 'KeyD']) {
    const { flight, controls, viewport } = cockpit()
    flight.select('free')
    const side = code === 'KeyD' ? 1 : -1
    const start = flight.position
    viewport.send('keydown', { code })
    for (let i = 0; i < 60; i++) flight.update(1/60, controls())
    assert.ok(Math.hypot(...flight.position.map((v, i) => v - start[i])) < 1e-6)
    const { frame } = flight.frame(1.6, 900, [1, 1, 1, 1])
    assert.ok(frame[12] * side > 0.5)
    viewport.send('keyup', { code })
    viewport.send('keydown', { code: 'KeyW' })
    for (let i = 0; i < 90; i++) flight.update(1/60, controls())
    assert.ok(flight.position[0] * side > 1)
  }
})

test('mouse drag and arrow keys look independently of thrust, 2 faces forward again', () => {
  for (const type of ['mouse', 'keyboard']) {
    const { flight, controls, viewport, canvas } = cockpit()
    flight.select('free')
    const frame = () => flight.frame(1.6, 900, [1, 1, 1, 1]).frame
    if (type === 'mouse') {
      canvas.pointer('down', 2, 200, 200)
      canvas.pointer('move', 2, 355, 60)
      canvas.pointer('up', 2)
    } else {
      viewport.send('keydown', { code: 'ArrowRight' })
      viewport.send('keydown', { code: 'ArrowUp' })
    }
    viewport.send('keydown', { code: 'KeyW' })
    for (let i = 0; i < 50; i++) flight.update(1/60, controls())
    assert.ok(Math.abs(flight.position[0]) < 1e-6, type + ' changed heading')
    assert.ok(flight.radius < 47)
    assert.ok(frame()[12] > 0.32 && frame()[13] > 0.3, type + ' did not turn camera')
    viewport.send('keyup', { code: 'ArrowRight' })
    viewport.send('keyup', { code: 'ArrowUp' })
    viewport.send('keydown', { code: 'Digit2' })
    for (let i = 0; i < 60; i++) flight.update(1/60, controls())
    assert.ok(Math.abs(frame()[12]) < 0.001 && frame()[14] < -0.99)
  }
})
