import assert from 'node:assert/strict'
import { test } from 'node:test'
import { arc, dot, scaled, sum, type Vec } from '../../src/flight/geometry.ts'
import { Descent } from '../../src/flight/descent.ts'
import { Vault, crystalFloats, galaxyFloats, vaultFloats, vaultPrefix } from '../../src/render/vault.ts'

const rings = 36 + 8 + 31 * 4

test('gallery, coast, galaxy and crowns extend the camera block for their full crossfades', () => {
  const vault = new Vault()
  // Revisit the first fade after the performance and after the bank
  // indices have rolled. No geometry can leak across resets or seeks.
  function visit(time: number) {
    const fall = new Descent([0, 0.26, 0.966])
    fall.elapsed = time
    const { frame } = fall.frame(1.6, 900, [0.35, 1.7])
    const camera = frame.slice()
    const packed = vault.uniforms(frame)
    assert.deepEqual(packed.subarray(0, 36), camera)
    assert.deepEqual(frame, camera)
    return packed
  }
  const first = visit(66).slice()
  assert.equal(vaultFloats, rings + 5 * 8)
  for (const time of [66, 90, 111, 115, 121, 157, 165]) {
    const packed = visit(time)
    assert.equal(packed.length, vaultFloats)
    assert.equal(packed.byteLength, 4 * vaultFloats)
  }
  const crystal = visit(236).slice()
  for (const time of [220.01, 252, 274.87, 278.19]) {
    const packed = visit(time)
    assert.equal(packed.length, crystalFloats)
    assert.equal(packed.byteLength, vault.byteLength)
  }
  const survey = visit(174)
  assert.equal(visit(220), survey)
  assert.equal(survey.length, galaxyFloats)
  const prefix = visit(55)
  for (const time of [278.21, 281, 55]) {
    const packed = visit(time)
    assert.equal(packed, prefix)
    assert.equal(packed.length, vaultPrefix)
    assert.deepEqual(packed.subarray(36), new Float32Array(8))
  }
  assert.deepEqual(visit(66), first)
  assert.deepEqual(visit(236), crystal)
})

test('the mote path is explicit in every short or extended camera upload', () => {
  const vault = new Vault()
  const fall = new Descent([0, 0.26, 0.966])
  for (const time of [4, 50, 90, 111, 153, 220, 227, 275, 281, 90, 50]) {
    fall.elapsed = time
    const { frame } = fall.frame(1.6, 900, [0.35, 1.7])
    const camera = frame.slice()
    const instanced = vault.uniforms(frame)
    const saved = instanced.slice()
    assert.equal(saved[43], 0)
    const direct = vault.uniforms(frame, true)
    assert.equal(direct[43], 1)
    saved[43] = 1
    assert.deepEqual(direct, saved)
    saved[43] = 0
    assert.deepEqual(vault.uniforms(frame), saved)
    assert.deepEqual(frame, camera)
  }
})

function compareBanks(a: Float32Array, b: Float32Array) {
  // Sections have world indices. Crossing the midpoint between two
  // sections shifts the sliding window, never the geometry itself.
  const shift = 4 * (b[38] - a[38])
  assert.ok(shift === 0 || shift === 4)
  const speed = (b[36] - a[36]) * 60
  assert.ok(speed > 1 && speed < 2, 'lost forward motion at ' + b[3])
  assert.ok(Math.abs(speed - b[37]) < 0.003, 'shutter speed at ' + b[3])
  for (let i = 44; i + shift < rings; i++) {
    // Normals turn at up to 1.2 rad/s on the most distant banks.
    const limit = i % 4 < 2 ? 1.2 / 60 : 0.013
    assert.ok(Math.abs(a[i+shift] - b[i]) < limit, 'jump in gallery at ' + b[3])
  }
}

function clearance(data: Float32Array) {
  const offset = Math.abs(data[36] - data[38])
  assert.ok(offset <= 0.5)
  for (let i = 44; i < rings; i += 4) {
    assert.ok(Math.abs(Math.hypot(data[i], data[i+1]) - 1) < 1e-6)
    assert.ok(data[i+3] > 0 && data[i+3] < 0.5)
  }
  const j = 44 + 15 * 4
  if (offset > data[j+3]) return Infinity
  const eye = data[j] * data[40] + data[j+1] * data[41]
  return data[j+2] - Math.abs(eye)
}

test('the observer sweeps close to a return but always clears the aperture', () => {
  const vault = new Vault()
  const fall = new Descent([0, 0.26, 0.966])
  let previous: Float32Array | undefined
  let nearest = Infinity, crossed = 0
  for (let k = 62 * 60; k <= 116 * 60; k++) {
    fall.elapsed = k / 60
    const { frame } = fall.frame(1.6, 900, [0.35, 1.7])
    const data = vault.uniforms(frame)
    if (data.length !== vaultFloats) continue
    if (previous) {
      compareBanks(previous, data)
      crossed += data[38] - previous[38]
    }
    nearest = Math.min(nearest, clearance(data))
    previous = data.slice()
  }
  assert.ok(crossed >= 65, 'gallery too short for the flight')
  assert.ok(nearest > 0.18 && nearest < 0.29, 'nearest return at ' + nearest)
})

function compareOrbits(a: Float32Array, b: Float32Array) {
  const dt = b[42] - a[42]
  assert.ok(dt > 0 && dt < 0.011, 'orbit clock at ' + b[3])
  for (let i = rings; i < vaultFloats; i++) {
    assert.ok(Math.abs(a[i] - b[i]) < 0.01, 'orbit jump at ' + b[3])
  }
}

test('the five precessing orbits stay in plane through the water and sky transitions', () => {
  const vault = new Vault()
  const fall = new Descent([0, 0.26, 0.966])
  let previous: Float32Array | undefined
  for (let k = 97 * 60; k <= 167 * 60; k++) {
    fall.elapsed = k / 60
    const { frame } = fall.frame(1.6, 900, [0.35, 1.7])
    const data = vault.uniforms(frame)
    if (previous) compareOrbits(previous, data)
    for (let i = rings; i < vaultFloats; i += 8) {
      const [x,y,z,r,u,v,w,h] = data.subarray(i, i+8)
      assert.ok(Math.abs(Math.hypot(x,y,z) - 1) < 1e-6)
      assert.ok(Math.abs(Math.hypot(u,v,w) - 1) < 1e-6)
      assert.ok(Math.abs(x*u + y*v + z*w) < 1e-6)
      assert.ok(h >= 0 && h <= 1)
      // The shader culls light outside a 15.02 radius shell.
      assert.ok(r > 0 && r + 5.4 < 15.02)
    }
    previous = data.slice()
  }
})

test('the galaxy camera continues along its path through both transitions', () => {
  const vault = new Vault()
  const fall = new Descent([0, 0.26, 0.966])
  let previous: Float32Array | undefined
  const lengths = new Set<number>()
  for (let k = 135 * 60; k <= 248 * 60; k++) {
    fall.elapsed = k / 60
    const { frame } = fall.frame(1.6, 900, [0.35, 1.7])
    const data = vault.uniforms(frame)
    const t = -data[32]
    if (t <= 34.5 || t >= 64.1) continue
    lengths.add(data.length)
    const path = data.slice(vaultPrefix, galaxyFloats)
    for (const j of [4, 6, 8]) {
      assert.ok(Math.abs(Math.hypot(path[j], path[j+1]) - 1) < 1e-6)
    }
    if (previous) {
      assert.ok(path[2] > previous[2], 'reversed at ' + t)
      for (let j = 0; j < path.length; j++) {
        const step = 0.006 + 0.002 * Math.abs(path[j])
        assert.ok(Math.abs(path[j] - previous[j]) < step, 'jump in field ' + j + ' at ' + t)
      }
    }
    previous = path
  }
  assert.deepEqual([...lengths], [vaultFloats, galaxyFloats, crystalFloats])
})

function cross([x, y, z]: Vec, [u, v, w]: Vec): Vec {
  return [y*w-z*v, z*u-x*w, x*v-y*u]
}

// Invert the uploaded transform, independently of the choreography.
// Every tip must survive both cone tests and the angular lookup.
function checkTips(data: Float32Array, crown: number, k: number, heading: number) {
  const row = (i: number): Vec => [data[k+i], data[k+i+1], data[k+i+2]]
  const a = row(0), b = row(4), c = row(8)
  const u = cross(b, c), v = cross(c, a), w = cross(a, b)
  const det = dot(a, u)
  assert.ok(det > 0)
  const center = sum(sum(scaled(u, -data[k+12]), scaled(v, -data[k+13])), scaled(w, -data[k+14]))
  const low = data[k+11], high = data[k+15]
  assert.ok(data[crown+4] <= low && high <= data[crown+5])
  for (const axis of [u, v, w]) for (const side of [-1, 1]) {
    const [x, y, z] = sum(center, scaled(axis, side))
    const radial = x + data[crown+1] * z
    const slope = z * Math.abs(z) / (radial*radial + y*y)
    assert.ok(slope >= low && slope <= high, 'clipped tip at ' + data[3])
    const angle = arc(Math.atan2(y, radial) - heading)
    assert.ok(Math.abs(angle) < 0.5 * data[crown+3], 'escaped sector at ' + data[3])
  }
}

function checkCrown(data: Float32Array, i: number, base: number) {
  const k = vaultFloats + 8*i
  const count = 8 + 3*i
  const spin = data[k+2], stride = data[k+3], offset = data[k+7]
  const blade = vaultFloats + 32 + 16*base
  const guard = blade + 16*count
  // Both possible signs of zero have to select a valid blade.
  for (const angle of [-Math.PI, Math.PI]) {
    const index = offset + Math.round((angle - spin) / stride)
    assert.ok(index >= base && index < base + count + 2)
  }
  assert.deepEqual(data.subarray(guard, guard+32), data.subarray(blade, blade+32))
  for (let j = 0; j < count; j++) {
    checkTips(data, k, blade + 16*j, spin + (base+j-offset)*stride)
  }
  return base + count + 2
}

test('both halves of the opening stay inside the acceleration bounds as the eye passes', () => {
  const fall = new Descent([0, 0.26, 0.966])
  const vault = new Vault()
  for (let k = 1; k < 582; k++) {
    fall.elapsed = 220 + k/10
    const { frame } = fall.frame(1.6, 900, [0.35, 1.7])
    const data = vault.uniforms(frame)
    assert.ok(data.every(Number.isFinite))
    let base = 0
    for (let i = 0; i < 4; i++) base = checkCrown(data, i, base)
    assert.equal(vaultFloats + 32 + 16*base, data.length)
  }
})
