import assert from 'node:assert/strict'
import { test } from 'node:test'
import { journey } from '../../src/music/journey.ts'
import { Descent } from '../../src/flight/descent.ts'
import { Vault, mergerStart } from '../../src/render/vault.ts'
import { dot, type Vec } from '../../src/flight/geometry.ts'

function scene() {
  const vault = new Vault()
  const d = new Descent([0, 0.26, 0.966])
  return (seconds: number) => {
    d.elapsed = seconds
    const { frame } = d.frame(0.46, 900, [0.35, 1.7])
    const data = vault.uniforms(frame)
    const row = (n: number) => mergerStart + 4*n
    const vec = (n: number) => Array.from(data.subarray(row(n), row(n)+3)) as Vec
    const [x,z,arm] = vec(4)
    return {
      eye: vec(0), right: vec(1), up: vec(2), front: vec(3),
      distance: data[row(0)+3], launch: data[row(2)+3], speed: data[row(3)+3],
      age: data[row(1)+3], radius: data[row(4)+3], x, z, arm,
    }
  }
}

type View = ReturnType<ReturnType<typeof scene>>

function checkSight(v: View, t: number) {
  const { eye, right, up, front, distance } = v
  for (const axis of [right, up, front]) assert.ok(Math.abs(dot(axis, axis)-1) < 2e-6)
  assert.ok(Math.abs(dot(right, up))+Math.abs(dot(right, front))+Math.abs(dot(front, up)) < 2e-6)
  assert.ok(Math.abs(Math.hypot(...eye) / distance - 1) < 2e-6, 'lost focus at ' + t)
  const image = (sign: number) => {
    const q: Vec = [sign*v.x-eye[0], -eye[1], sign*v.z-eye[2]]
    const depth = dot(q,front)
    assert.ok(depth > 1.6*v.radius, 'passed through the star at ' + t)
    return [dot(q,right)/depth, dot(q,up)/depth]
  }
  const [x, y] = image(1), [a, b] = image(-1)
  return Math.hypot(x-a, y-b)
}

test('the eye descends continuously from two orbiting stars to one source', () => {
  const sample = scene()
  let old = sample(224.1), separation = 0
  for (let i = 224*60+7; i < 271*60; i++) {
    const t = i / 60
    const v = sample(t)
    assert.ok(v.distance < old.distance && v.distance > 0.99*old.distance, 'range at ' + t)
    assert.ok(dot(v.front, old.front) > 0.9998, 'camera skipped at ' + t)
    if (v.age < 0) {
      assert.ok(Math.abs(Math.hypot(v.x,v.z)-v.arm) < 1e-6)
      const angle = Math.atan2(v.x*old.z-v.z*old.x, v.x*old.x+v.z*old.z)
      assert.ok(angle > 0 && v.arm < old.arm, 'binary stalled at ' + t)
      assert.ok(Math.abs(angle*60 - v.speed) < 0.03, 'wrong shutter rate at ' + t)
      assert.ok(v.launch >= v.arm && (old.launch-v.launch)*60 < 0.3, 'wind overtaken at ' + t)
      separation = Math.max(separation, checkSight(v, t))
    } else assert.equal(v.arm, 0, 'pair came back at ' + t)
    old = v
  }
  assert.ok(separation > 0.62)
  assert.ok(old.distance < 0.04)
})

test('contact and the expanding front land on the change of harmony', () => {
  const sample = scene()
  const [contact, passage] = [journey.contact, journey.front].map(beat => journey.interior.find(cue => cue.beat === beat))
  assert.ok(contact && contact.name === 'Dm' && passage && passage.name === 'Gm7')
  const seconds = contact.beat * journey.beat
  const t = sample(seconds), front = sample(passage.beat * journey.beat)
  assert.ok(Math.abs(t.age) < 0.00001 && t.arm < 0.00001)
  assert.ok(sample(seconds-1).arm > 4*t.radius)
  assert.ok(Math.abs(front.age - 7*journey.beat) < 0.0001 && front.distance < 0.61*t.distance)
})

// Measure the visible orbit through the moving camera. A faster
// physical orbit still looks stalled if the camera overtakes it.
function separation(v: View, camera: Float32Array) {
  function point(sign: number) {
    const p: Vec = [sign*v.x-v.eye[0], -v.eye[1], sign*v.z-v.eye[2]]
    const u = dot(p, v.right), y = dot(p, v.up), depth = dot(p, v.front)
    const along = (i: number) => u*camera[i] + y*camera[i+1] - depth*camera[i+2]
    const distance = along(12)
    return [along(4)/distance, along(8)/distance]
  }
  const [x, y] = point(1), [a, b] = point(-1)
  return Math.atan2(y-b, x-a)
}

for (const aspect of [1.6, 390 / 844]) {
  test('five orbits speed up without reversing at aspect ' + aspect.toFixed(2), () => {
    const camera = new Descent([0, 0.26, 0.966])
    const sample = scene()
    const start = 230
    let angular = 0, last = start, previous = 0, duration = Infinity, laps = 0
    for (let tick = start * 60; tick < (journey.contact * journey.beat - 0.5)*60; tick++) {
      const t = tick / 60
      const v = sample(t)
      camera.elapsed = t
      const angle = separation(v, camera.frame(aspect, 900, [0.35, 1.7]).frame)
      if (t > start) {
        const step = Math.atan2(Math.sin(angle-previous), Math.cos(angle-previous))
        assert.ok(step > 0.004, 'camera overtook the pair at ' + t)
        angular += step
      }
      previous = angle
      if (angular < 2*Math.PI) continue
      assert.ok(t - last < duration, 'orbit slowed near ' + t)
      angular -= 2*Math.PI
      duration = t - last
      last = t
      laps++
    }
    assert.equal(laps, 5, 'complete orbits before contact')
    assert.ok(duration < 2.55, 'no final spin up, last orbit took ' + duration)
  })
}
