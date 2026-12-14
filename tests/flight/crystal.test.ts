import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Descent } from '../../src/flight/descent.ts'
import { Vault, vaultFloats } from '../../src/render/vault.ts'

function ordered(data: Float32Array) {
  const first = data[41]
  assert.ok(Number.isInteger(first) && first >= 0 && first < 4)
  let z = -Infinity
  for (let j = 0; j < 4; j++) {
    const i = vaultFloats + 8 * ((first + j) % 4)
    assert.ok(data[i] > z, 'incorrect glass order at ' + data[3])
    z = data[i]
  }
}

test('fly through successive crowns at speed and reuse only invisible layers', () => {
  const vault = new Vault()
  const d = new Descent([0, 0, 1])
  function pose(t: number) {
    d.elapsed = t
    const data = vault.uniforms(d.frame(1.6, 900, [0.35, 1.7]).frame)
    ordered(data)
    return data.slice(vaultFloats, vaultFloats + 32)
  }
  let previous = pose(222)
  let last = 222
  for (let tick = 1; tick <= 44 * 60; tick++) {
    const t = 222 + tick / 60
    const now = pose(t)
    for (let i = 0; i < 32; i += 8) {
      if (now[i] > previous[i]) {
        assert.ok(Math.max(previous[i + 6], now[i + 6]) < 0.002, 'visible recycling at ' + t)
      }
      if (now[i] <= 0 && previous[i] > 0) {
        assert.equal(now[i + 6], 1)
        assert.ok(60 * (previous[i] - now[i]) > 1, 'slow passage at ' + t)
        last = t
      }
    }
    assert.ok(t - last < 2.2, 'missing crown at ' + t)
    previous = now
  }
})
