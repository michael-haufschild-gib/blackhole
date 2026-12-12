import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Flight } from '../src/flight.ts'

const idle = { thrust: 0, strafe: 0, rise: 0, boost: false, yaw: 0, pitch: 0 }
const look = [1, 1, 1, 1]

test('grazing shot starts level in Free flight and stays at 7.6 Rs until steered', () => {
  const f = new Flight()
  f.flyby()
  f.grazing()
  const frame = () => f.frame(716 / 764, 764, look).frame.slice()
  const start = frame()
  assert.equal(f.mode, 'free')
  assert.equal(f.camera, 'Chase')
  assert.equal(f.speed, 0)
  assert.equal(f.radius, 7.6)
  assert.ok(start[1] > 0.75 && start[1] < 0.83)
  assert.ok(start[12] < -0.92 && Math.abs(start[13] + 0.052) < 0.005)
  for (let i = 0; i < 180; i++) f.update(1 / 60, idle)
  const later = frame()
  assert.deepEqual(start.slice(0, 3), later.slice(0, 3))
  assert.deepEqual(start.slice(4, 16), later.slice(4, 16))
  f.update(0.1, { ...idle, thrust: 1, pitch: -1 })
  assert.notEqual(frame()[13], later[13])
  assert.ok(f.speed > 0)
})
