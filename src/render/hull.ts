// Allocate a few crop sizes instead of re-creating textures on every
// frame of a dolly move. Allow for perspective at the front of the
// wheel, including the close pass on ultrawide displays.
export function hullSide(width: number, height: number, diameter: number) {
  const span = diameter <= 0.05 ? 0.062 : diameter <= 0.18 ? 0.22 : diameter <= 0.41 ? 0.45 : 0.68
  return Math.min(width, height, Math.ceil(height * span) + 2)
}

// Both renderers store row zero at the top of intermediate textures.
// Keep fractional motion within a pixel-aligned crop and retain Z/W.
export function projectHull(data: Float32Array, projection: Float32Array, w: number, h: number, side: number) {
  const cx = data[12] / data[15], cy = data[13] / data[15]
  const x = Math.max(0, Math.min(w - side, Math.round(((1 + cx) * w - side) / 2)))
  const y = Math.max(0, Math.min(h - side, Math.round(((1 - cy) * h - side) / 2)))
  projection.set(data)
  for (let i = 0; i < 16; i += 4) {
    projection[i] = (w * data[i] + (w - 2 * x - side) * data[i + 3]) / side
    projection[i + 1] = (h * data[i + 1] + (2 * y + side - h) * data[i + 3]) / side
  }
  // Convert reflection directions from the cropped projection.
  projection[31] = side
  return { x, y }
}
