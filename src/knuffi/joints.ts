import type { Vec } from '../flight/geometry.ts'

export const root = 0, hips = 1, head = 2, nose = 3, mouth = 4, teeth = 5, tongue = 6, mic = 7
function side(sign: number, first: number) {
  return {
    sign,
    ear: first,
    brow: first + 1,
    eye: first + 2,
    cheek: first + 3,
    upper: first + 4,
    lower: first + 5,
    hand: first + 6,
    ankle: first + 7,
    foot: first + 8,
  }
}

export const left = side(-1, 8), right = side(1, 17)
export type Side = typeof left
export const count = right.foot + 1
export const offset = (joint: number) => 36 + 36 * joint
const unit: Vec = [1, 1, 1]

// The GPU deforms the static mesh in a single draw. Each joint owns
// three position rows, three normal rows and the next pose. Compute
// the cofactors once per pose, even for a nonuniformly scaled parent.
export class Palette {
  data = new Float32Array(offset(count))

  point(index: number, [x, y, z]: Vec): Vec {
    const row = offset(index)
    const m = this.data
    return [
      m[row] * x + m[row + 1] * y + m[row + 2] * z + m[row + 3],
      m[row + 4] * x + m[row + 5] * y + m[row + 6] * z + m[row + 7],
      m[row + 8] * x + m[row + 9] * y + m[row + 10] * z + m[row + 11],
    ]
  }

  private place(joint: number, parent: number, pivot: Vec, x: Vec, y: Vec, z: Vec) {
    const m = this.data
    const to = offset(joint), from = offset(parent)
    for (let r = 0; r < 3; r++) {
      const i = to + 4 * r
      const k = from + 4 * r
      if (parent < 0) {
        m[i] = x[r]
        m[i + 1] = y[r]
        m[i + 2] = z[r]
        m[i + 3] = pivot[r]
      } else {
        const a = m[k], b = m[k + 1], c = m[k + 2]
        m[i] = a * x[0] + b * x[1] + c * x[2]
        m[i + 1] = a * y[0] + b * y[1] + c * y[2]
        m[i + 2] = a * z[0] + b * z[1] + c * z[2]
        m[i + 3] = a * pivot[0] + b * pivot[1] + c * pivot[2] + m[k + 3]
      }
    }
    // All scale factors are positive, so normalizing the transformed
    // normal in the vertex shader also divides out the determinant.
    for (let r = 0; r < 3; r++) {
      const i = to + 12 + r * 4
      const j = to + 4 * ((r + 1) % 3)
      const k = to + 4 * ((r + 2) % 3)
      m[i] = m[j + 1] * m[k + 2] - m[j + 2] * m[k + 1]
      m[i + 1] = m[j + 2] * m[k] - m[j] * m[k + 2]
      m[i + 2] = m[j] * m[k + 1] - m[j + 1] * m[k]
    }
  }

  pose(joint: number, parent: number, pivot: Vec, pitch = 0, yaw = 0, roll = 0, scale = unit) {
    const sx = Math.sin(pitch), cx = Math.cos(pitch)
    const sy = Math.sin(yaw), cy = Math.cos(yaw)
    const sz = Math.sin(roll), cz = Math.cos(roll)
    const [a, b, c] = scale
    this.place(joint, parent, pivot,
      [a * (cy * cz + sy * sx * sz), a * cx * sz, a * (cy * sx * sz - sy * cz)],
      [b * (sy * sx * cz - cy * sz), b * cx * cz, b * (sy * sz + cy * sx * cz)],
      [c * sy * cx, -c * sx, c * cy * cx],
    )
  }

  // A limb points along local +Y. Its ends are attached to two moving
  // pivots, so it can never separate from a dancing hand or planted foot.
  limb(joint: number, parent: number, start: Vec, end: Vec) {
    const x = end[0] - start[0], y = end[1] - start[1], z = end[2] - start[2]
    const xy = Math.hypot(x, y)
    const length = Math.hypot(x, y, z)
    const a = xy ? y / xy : 1, b = xy ? -x / xy : 0
    this.place(joint, parent,
      [start[0] + 0.5 * x, start[1] + 0.5 * y, start[2] + 0.5 * z],
      [a, b, 0], [x, y, z], [b * z / length, -a * z / length, xy / length],
    )
  }
}
