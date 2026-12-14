import assert from 'node:assert/strict'
import { test } from 'node:test'
import { arc, dot, scaled, sum, type Vec } from '../../src/flight/geometry.ts'
import { Descent } from '../../src/flight/descent.ts'
import { Vault, crystalFloats, galaxyFloats, mergerFloats, vaultFloats, vaultPrefix } from '../../src/render/vault.ts'

const rings = 36 + 8 + 31 * 4

test('gallery, coast, galaxy, merger and opening extend the camera block for their full crossfades', () => {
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
  const stars = visit(236).slice()
  for (const time of [224.01, 236, 244, 252, 263]) {
    const packed = visit(time)
    assert.equal(packed.length, mergerFloats)
    assert.ok(packed.byteLength < vault.byteLength)
  }
  const crystal = visit(268).slice()
  for (const time of [263.01, 266, 268.7, 274.87, 278.19]) {
    const packed = visit(time)
    assert.equal(packed.length, crystalFloats)
    assert.equal(packed.byteLength, vault.byteLength)
  }
  const survey = visit(174)
  assert.equal(visit(224), survey)
  assert.equal(survey.length, galaxyFloats)
  const prefix = visit(55)
  for (const time of [278.21, 281, 55]) {
    const packed = visit(time)
    assert.equal(packed, prefix)
    assert.equal(packed.length, vaultPrefix)
    assert.deepEqual(packed.subarray(36), new Float32Array(8))
  }
  assert.deepEqual(visit(66), first)
  assert.deepEqual(visit(268), crystal)
  assert.deepEqual(visit(236), stars)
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
  for (let k = 135 * 60; k <= 237 * 60; k++) {
    fall.elapsed = k / 60
    const { frame } = fall.frame(1.6, 900, [0.35, 1.7])
    const data = vault.uniforms(frame)
    const t = -data[32]
    if (t <= 34.5 || data[3] >= 237) continue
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
  assert.deepEqual([...lengths], [vaultFloats, galaxyFloats, mergerFloats])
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
    const radial = x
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
  for (let k = 1; k < 912; k++) {
    fall.elapsed = 263 + k/60
    const { frame } = fall.frame(1.6, 900, [0.35, 1.7])
    const data = vault.uniforms(frame)
    assert.ok(data.every(Number.isFinite))
    let base = 0
    for (let i = 0; i < 4; i++) base = checkCrown(data, i, base)
    assert.equal(vaultFloats + 32 + 16*base, data.length)
  }
})

// Transform both the local position and a point fixed relative to
// that eye. Their difference isolates the rotational part of the shutter.
function throughGalaxy(d: Float32Array, p: Vec): Vec {
  const [x,y,z,,u,v,a,b,c,s] = d.subarray(vaultPrefix, vaultPrefix + 10)
  const i = p[0] + x, j = p[1] + y, k = p[2] + z
  const right = i*u - j*v, up = i*v + j*u
  const back = up*b + k*a
  return [right*c - back*s, up*a - k*b, right*s + back*c]
}

test('the shutter follows the projected star field as the orbit turns and accelerates', () => {
  const vault = new Vault()
  const camera = new Descent([0, 0.26, 0.966])
  function view(seconds: number) {
    camera.elapsed = seconds
    return vault.uniforms(camera.frame(1.6, 900, [0.35, 1.7]).frame)
  }
  for (const t of [201, 209, 217.8, 220, 222, 227.5, 231.875, 232.375]) {
    const now = view(t).slice(), next = view(t + 1/60)
    const delta = Array.from(now.slice(36, 39)) as Vec
    const spin = Array.from(now.slice(40, 43)) as Vec
    for (const p of [[0.4,0.8,1.2], [3,1,-2], [-1,-0.9,3]] as Vec[]) {
      const n = cross(spin, throughGalaxy(now, p))
      const estimate = sum(throughGalaxy(now, sum(p, delta)), n)
      const expected = throughGalaxy(next, p)
      const error = sum(estimate, scaled(expected, -1))
      assert.ok(Math.sqrt(dot(error, error)) < 0.0001, 'incorrect exposure at ' + t)
    }
  }
})
