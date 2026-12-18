import { basis } from '../../src/flight/geometry.ts'

// Probe the renderer outside the guided field of view, keeping the tour's bank.
export function aim(frame: Float32Array, yaw: number, pitch = 0) {
  const axes = basis(yaw, pitch, Math.atan2(frame[5], frame[4]))
  frame.set(axes.right, 4)
  frame.set(axes.up, 8)
  frame.set(axes.front, 12)
}
