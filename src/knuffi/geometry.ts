import { zero, type Vec } from '../flight/geometry.ts'

// Position + joint, normal + material, RGB and four signed bytes for
// a solid profile or strand direction and radius. Render solids first,
// then test strands against their depth without occluding other fibers.
export const stride = 12
export const bristleOffset = (stride - 1) * 4
export const material = {
  coat: 0,
  lock: 1,
  velvet: 2,
  mouth: 3,
  eye: 4,
  glint: 5,
  satin: 6,
  ivory: 7,
  whisker: 8,
  metal: 9,
  grille: 10,
  brow: 11,
}

export class Mesh {
  vertices: Float32Array<ArrayBuffer>
  indices: Uint32Array<ArrayBuffer>
  private bristles: Int8Array<ArrayBuffer>
  cursor = 0
  faces = 0
  solidIndices = 0

  constructor(points: number, triangles: number) {
    this.vertices = new Float32Array(stride * points)
    this.bristles = new Int8Array(this.vertices.buffer)
    this.indices = new Uint32Array(3 * triangles)
  }

  vertex(joint: number, surface: number, p: Vec, n: Vec, rgb: Vec, gain = 1) {
    const v = this.vertices
    const i = this.cursor++ * stride
    v[i] = p[0]
    v[i + 1] = p[1]
    v[i + 2] = p[2]
    v[i + 3] = joint
    v[i + 4] = n[0]
    v[i + 5] = n[1]
    v[i + 6] = n[2]
    v[i + 7] = surface
    v[i + 8] = rgb[0] * gain
    v[i + 9] = rgb[1] * gain
    v[i + 10] = rgb[2] * gain
  }

  // Inset solids reuse the three direction bytes for edge coverage.
  // A zero radius identifies a solid.
  profile(x: number, y: number, z: number, radius = 0) {
    const i = (this.cursor - 1) * stride * 4 + bristleOffset
    this.bristles[i] = Math.round(127 * x)
    this.bristles[i + 1] = Math.round(127 * y)
    this.bristles[i + 2] = Math.round(127 * z)
    this.bristles[i + 3] = radius
  }

  // Bind both edges to the same point on the animated spine. The
  // vertex shader adds the physical radius plus a subpixel margin.
  hair(joint: number, kind: number, p: Vec, n: Vec, rgb: Vec, v: Vec, radius: number, gain = 1) {
    const first = this.cursor
    const size = Math.max(2, Math.min(126, Math.round(10000 * radius)))
    for (let side = -1; side <= 1; side += 2) {
      this.vertex(joint, kind, p, n, rgb, gain)
      this.profile(v[0], v[1], v[2], side * size)
    }
    return first
  }

  connect(a: number, b: number) {
    this.triangle(a, a + 1, b)
    this.triangle(b, a + 1, b + 1)
  }

  triangle(a: number, b: number, c: number) {
    const i = this.faces++ * 3
    this.indices[i] = a
    this.indices[i + 1] = b
    this.indices[i + 2] = c
  }
}

const { sin, cos, PI } = Math
const turn = 2 * PI
export function unit(x: number, y: number, z: number, out = zero()): Vec {
  const inv = 1 / Math.sqrt(x * x + y * y + z * z)
  out[0] = x * inv
  out[1] = y * inv
  out[2] = z * inv
  return out
}

export type Color = Vec | ((x: number, y: number, z: number, out: Vec) => Vec)
export type Profile = { slope?: number; power?: number; tilt?: number; dimple?: number }
type Patch = { p: Vec; n: Vec; rgb: Vec }
// One patch per surface. Pack its values into the mesh before sampling again.
export type Surface = (x: number, y: number, z: number) => Patch

// The coat and the skin use the exact same parametric surface. Tapered
// ellipsoids let his cheeks and belly carry more volume at the bottom.
// The power profile rounds the corners of the two front teeth.
export function form(center: Vec, radius: Vec, color: Color, profile: Profile): Surface {
  const { slope = 0, power = 1, tilt = 0, dimple = 0 } = profile
  const [a, b, c] = radius
  const s = sin(tilt), r = cos(tilt)
  const round = (v: number, k: number) => Math.sign(v) * Math.abs(v) ** k
  const p = zero(), n = zero()
  const patch = { p, n, rgb: typeof color === 'function' ? zero() : color }
  return (x, y, z) => {
    if (typeof color === 'function') patch.rgb = color(x, y, z, patch.rgb)
    const wx = power === 1 ? x : round(x, power)
    const wy = power === 1 ? y : round(y, power)
    const wz = power === 1 ? z : round(z, power)
    const radial = 1 - slope * y
    // The velvet lining folds back inside each ear. Its depth profile
    // q - d*q^5 reverses the normal's slope smoothly across the lip.
    const q = wz * radial
    const fold = dimple * Math.max(q, 0) ** 4
    const gradient = 1 - 5 * fold
    const nx = (power === 1 ? x : round(x, 2 - power)) / a
    const ny = (power === 1 ? y + slope * (1 - 2 * y * y) : round(y, 2 - power)) / b
    const nz = (power === 1 ? z : round(z, 2 - power)) / c
    p[0] = center[0] + a * wx * radial * r - b * wy * s
    p[1] = center[1] + a * wx * radial * s + b * wy * r
    p[2] = center[2] + c * q * (1 - fold)
    unit(gradient * (nx * r - ny * s), gradient * (nx * s + ny * r), nz, n)
    return patch
  }
}

type Job = (mesh: Mesh) => void
type Ring = (u: number, v: number, mesh: Mesh) => void

function stitch(mesh: Mesh, a: number, b: number, prev: number, next: number) {
  const segments = Math.max(prev, next)
  for (let j = 0; j < segments; j++) {
    const l = a + (j % prev), m = b + (j % next)
    const v = a + (j + 1) % prev, w = b + (j + 1) % next
    if (prev > 1) mesh.triangle(l, m, v)
    if (next > 1) mesh.triangle(m, w, v)
  }
}

export class Model {
  readonly compact: boolean
  // Lay down skin and accessories before any partially covered strands.
  private layers: Job[][] = [[], [], []]
  private points = 0
  private faces = 0
  private solids = 0

  constructor(compact: boolean) {
    this.compact = compact
  }

  add(points: number, faces: number, job: Job, layer = 0) {
    this.points += points
    this.faces += faces
    if (layer === 0) this.solids += faces
    this.layers[layer].push(job)
  }

  private segments(n: number) {
    return this.compact ? Math.max(8, Math.round(0.68 * n)) : n
  }

  // Collapse the two poles of a closed shape to single vertices so
  // neighboring faces meet and there are no degenerate triangles.
  private rows(n: number, m: number, pole: boolean, ring: Ring) {
    const points = pole ? n * (m - 1) + 2 : n * (m + 1)
    this.add(points, n * (m - Number(pole)) * 2, mesh => {
      let previous = 0
      for (let k = 0; k <= m; k++) {
        const width = pole && (k === 0 || k === m) ? 1 : n
        const start = mesh.cursor
        for (let j = 0; j < width; j++) ring(turn * j / width, k / m, mesh)
        if (k) stitch(mesh, start - previous, start, previous, width)
        previous = width
      }
    })
  }

  oval(joint: number, kind: number, center: Vec, radius: Vec, color: Color, detail: number, shape: Profile = {}) {
    const sample = form(center, radius, color, shape)
    const n = this.segments(detail)
    // Ellipsoid radii in quarter units fit all facial features.
    const inset = kind === material.eye || kind === material.mouth || kind === material.glint
    this.rows(n, Math.round(0.675 * n), true, (u, v, mesh) => {
      const y = sin(PI * (v - 0.5))
      const r = Math.sqrt(1 - y * y)
      const { p, n, rgb } = sample(r * cos(u), y, r * sin(u))
      mesh.vertex(joint, kind, p, n, rgb)
      if (inset) mesh.profile(4 * radius[0], 4 * radius[1], 4 * radius[2])
    })
    return sample
  }

  collar(joint: number, y: number, height: number, lower: number, upper: number, color: Vec) {
    this.rows(this.segments(32), 1, false, (u, v, mesh) => {
      const radius = lower + v * (upper - lower)
      const point: Vec = [radius * cos(u), y + height * (v - 0.5), radius * sin(u)]
      mesh.vertex(joint, material.metal, point, unit(cos(u), (lower - upper) / height, sin(u)), color)
    })
  }

  curve(joint: number, kind: number, color: Vec, width: number, a: Vec, b: Vec, c: Vec) {
    const point = (i: number, t: number, k: number) => k * k * a[i] + 2 * k * t * b[i] + t * t * c[i]
    const speed = (i: number, t: number, k: number) => k * (b[i] - a[i]) + t * (c[i] - b[i])
    if (kind === material.whisker) {
      const count = this.compact ? 9 : 16
      this.add(2 * (count + 1), 2 * count, mesh => {
        for (let i = 0; i <= count; i++) {
          const t = i / count, k = 1 - t
          const tangent = unit(speed(0, t, k), speed(1, t, k), speed(2, t, k))
          const p: Vec = [point(0, t, k), point(1, t, k), point(2, t, k)]
          const radius = width * (1 - 0.66 * t) * (1 - 0.91 * t ** 9)
          const edge = mesh.hair(joint, kind, p, unit(...p), color, tangent, radius)
          if (i) mesh.connect(edge - 2, edge)
        }
      }, 2)
      return
    }
    this.rows(6, this.compact ? 9 : 16, false, (u, t, mesh) => {
      const k = 1 - t
      const [x, y, z] = unit(speed(0, t, k), speed(1, t, k), speed(2, t, k))
      const [dx, dy] = unit(y, -x, 0)
      const n: Vec = [dx * cos(u) - z * dy * sin(u), dy * cos(u) + z * dx * sin(u), (x * dy - y * dx) * sin(u)]
      const radius = width * (0.38 + 0.62 * sin(PI * t))
      const p: Vec = [point(0, t, k) + radius * n[0], point(1, t, k) + radius * n[1], point(2, t, k) + radius * n[2]]
      mesh.vertex(joint, kind, p, n, color)
      // Store the brow tangent with length proportional to its radius.
      mesh.profile(x * radius * 32, y * radius * 32, z * radius * 32)
    })
  }

  // Build in small batches while the observer is still in the tunnel.
  // Budget by the clock, not by the speed of the CPU creating the mesh.
  async finish() {
    const mesh = new Mesh(this.points, this.faces)
    mesh.solidIndices = this.solids * 3
    let start = performance.now()
    for (const emit of this.layers.flat()) {
      emit(mesh)
      if (performance.now() - start > 1.5) {
        await new Promise<void>(resolve => setTimeout(resolve, 0))
        start = performance.now()
      }
    }
    return mesh
  }
}
