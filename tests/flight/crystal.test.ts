import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Descent } from '../../src/flight/descent.ts'
import { Vault, crystalFloats, vaultFloats } from '../../src/render/vault.ts'

function crossing(previous: Float32Array, now: Float32Array, passes: number[], t: number) {
  for (let i = 0; i < 32; i += 8) {
    if (i) assert.ok(now[i] > now[i - 8], 'incorrect glass order at ' + t)
    assert.ok(now[i] < previous[i], 'recycled petals at ' + t)
    if (now[i] <= 0 && previous[i] > 0) {
      assert.ok(60 * (previous[i] - now[i]) > 0.67, 'slow passage at ' + t)
      passes.push(t)
    }
  }
}

test('a single crystalline opening passes the camera from front to back', () => {
  const vault = new Vault()
  const d = new Descent([0, 0, 1])
  const passes: number[] = []
  let previous: Float32Array | undefined
  for (let tick = 220 * 60; tick < 280 * 60; tick++) {
    const t = tick / 60
    d.elapsed = t
    const data = vault.uniforms(d.frame(1.6, 900, [0.35, 1.7]).frame)
    if (t <= 263 || t >= 278.21) {
      assert.ok(data.length < crystalFloats, 'a passage of blades before or after the opening at ' + t)
      continue
    }
    if (data.length !== crystalFloats) continue
    const now = data.slice(vaultFloats, vaultFloats + 32)
    if (previous) crossing(previous, now, passes, t)
    previous = now
  }
  assert.equal(passes.length, 4)
  assert.ok(passes[0] > 271 && passes[3] < 277)
  for (let i = 1; i < 4; i++) assert.ok(passes[i] - passes[i - 1] < 2)
})
