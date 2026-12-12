import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Flight } from '../src/flight.ts'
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
  const hud = {
    paused: false, hidden: false, menuOpen: false,
    close: () => false,
    setHidden(hidden: boolean) { this.hidden = hidden },
  } as Hud
  const flight = new Flight()
  const controls = input(canvas as unknown as HTMLCanvasElement, hud, flight)
  return { flight, hud, controls, stick, boost, canvas, viewport }
}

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
  flight.select('surf')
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
  flight.select('surf')
  viewport.send('keydown', { code: 'KeyQ' })
  stick.pointer('down', 1, 39, 4)
  boost.pointer('down', 2)
  assert.equal(controls().thrust, 1)
  assert.equal(controls().boost, true)
  assert.equal(controls().rise, -1)
  viewport.send('pagehide')
  stick.pointer('move', 1, 39, 72)
  assert.deepEqual(controls(), { thrust: 0, strafe: 0, rise: 0, boost: false, yaw: 0, pitch: 0 })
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
