import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Vault } from '../../src/render/vault.ts'
import { Descent } from '../../src/flight/descent.ts'
import { Palette, left, right } from '../../src/knuffi/joints.ts'
import { animate } from '../../src/knuffi/pose.ts'
import { entrance, refrain } from '../../src/music/voice.ts'

const look = [0.35, 1.7]
function camera(song: number) {
  const ride = new Descent([0, 0.25, 0.9682])
  ride.elapsed = entrance + song
  return ride.frame(1.6, 640, look).frame
}

test('shadows follow both feet through a kick and a complete airborne turn', () => {
  const rig = new Palette()
  for (let i = 0; i <= 60 * refrain; i++) {
    const frame = camera(i / 60)
    animate(rig, frame)
    const a = Math.cos(frame[23]), b = Math.sin(frame[23])
    for (const [k, joint] of [[28, left.foot], [33, right.foot]]) {
      const [x, y, z] = rig.point(joint, [0, 0, 0])
      const gap = Math.hypot(a * x - b * z - frame[k], y - frame[k + 1], a * z + b * x - frame[k + 2])
      assert.ok(gap < 1e-5, 'detached shadow at ' + i/60)
    }
  }
})

test('no splash in midair, both feet land together after the spin', () => {
  for (const t of [20.05, 20.22, 20.49]) {
    const frame = camera(t)
    assert.ok(frame[31] >= 1, 'right foot emitted a wave while airborne at ' + t)
  }
  assert.equal(camera(20.5)[31], 0)
  assert.equal(camera(20.625)[31], 0.125)
  assert.equal(camera(21)[31], 0)
  assert.equal(camera(refrain)[31], 0)
})

test('the two-foot landing sends one wave across the lake and the lighting follows the same take', () => {
  const rig = new Palette(), vault = new Vault()
  function read(seconds: number) {
    const frame = camera(seconds)
    const light = animate(rig, frame)[35]
    const stage = vault.uniforms(frame)
    assert.equal(light, stage[37], 'rim and halo out of sync at ' + seconds)
    return stage.slice(36, 43)
  }
  const quieter = read(8.12)
  const held = read(17.45)
  assert.ok(quieter[0] < 0 && held[0] > 0.1)
  assert.equal(read(20.495)[5], 0)
  const start = read(20.625)
  assert.ok(start[4] > 0 && start[4] < 1 && start[5] > 0.8)
  const across = read(21.65)
  assert.ok(across[4] > 3 && across[5] > 0 && across[5] < start[5])
  assert.equal(read(23)[5], 0)
  assert.deepEqual(read(20.625 + refrain), start)
  assert.deepEqual(read(-0.6), new Float32Array(7))
  assert.deepEqual(read(17.45), held)
})
