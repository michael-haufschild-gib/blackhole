type V3 = [number, number, number]
type V2 = [number, number]

const dark: V3 = [0, 0, 0]
const graphite: V3 = [0.028, 0.034, 0.039]
const steel: V3 = [0.145, 0.156, 0.175]
const ceramic: V3 = [0.74, 0.71, 0.64]
const alloy: V3 = [0.45, 0.46, 0.45]
const copper: V3 = [0.63, 0.22, 0.055]
const glass: V3 = [0.013, 0.032, 0.04]
const cabin: V3 = [0.31, 0.128, 0.04]
const ion: V3 = [0.45, 3.75, 11.5]

/** One static, indexed draw. The wheel lies in XY, flight points down -Z. */
export function buildShip() {
  const vertices: number[] = []
  const indices: number[] = []
  let cos = 1,
    sin = 0

  // Split vertices at hard edges. Facets on the chamfers pick up the disk's light.
  function face(points: V3[], paint: V3, light: V3) {
    const [a, b, c] = points
    const u = b[0] - a[0],
      v = b[1] - a[1],
      w = b[2] - a[2]
    const x = c[0] - a[0],
      y = c[1] - a[1],
      z = c[2] - a[2]
    const nx = v * z - w * y,
      ny = w * x - u * z,
      nz = u * y - v * x
    const length = Math.hypot(nx, ny, nz)
    const start = vertices.length / 12
    for (const [px, py, pz] of points) {
      vertices.push(
        cos * px - sin * py,
        sin * px + cos * py,
        pz,
        (cos * nx - sin * ny) / length,
        (sin * nx + cos * ny) / length,
        nz / length,
        ...paint,
        ...light,
      )
    }
    for (let i = 2; i < points.length; i++) indices.push(start, start + i - 1, start + i)
  }

  function loft(sections: V3[][], paint: V3, light = dark) {
    for (let s = 1; s < sections.length; s++) {
      const a = sections[s - 1],
        b = sections[s]
      for (let i = 0; i < a.length; i++) {
        const j = (i + 1) % a.length
        face([a[i], a[j], b[j], b[i]], paint, light)
      }
    }
    face(sections[0].reverse(), paint, light)
    face(sections[sections.length - 1], paint, light)
  }

  function box([x, y, z]: V3, [width, height, depth]: V3, paint: V3, cut = 0, bevel = 0, light = dark) {
    const d = depth / 2
    function section(h: number, inset = 0): V3[] {
      const l = x - width / 2 + inset,
        r = x + width / 2 - inset
      const b = y - height / 2 + inset,
        t = y + height / 2 - inset
      const k = cut - inset * 0.6
      if (!cut)
        return [
          [l, b, h],
          [r, b, h],
          [r, t, h],
          [l, t, h],
        ]
      return [
        [l + k, b, h],
        [r - k, b, h],
        [r, b + k, h],
        [r, t - k, h],
        [r - k, t, h],
        [l + k, t, h],
        [l, t - k, h],
        [l, b + k, h],
      ]
    }
    loft(
      bevel
        ? [section(z - d, bevel), section(z - d + bevel), section(z + d - bevel), section(z + d, bevel)]
        : [section(z - d), section(z + d)],
      paint,
      light,
    )
  }

  function drum([x, y, z]: V3, r: number, depth: number, paint: V3, light = dark) {
    const circle = (h: number): V3[] =>
      Array.from({ length: 12 }, (_, i) => {
        const a = (Math.PI * (i + 0.5)) / 6
        return [x + r * Math.cos(a), y + r * Math.sin(a), h]
      })
    loft([circle(z - depth / 2), circle(z + depth / 2)], paint, light)
  }

  function spar([x, y]: V2, [u, v]: V2, z: number, thickness: number, paint: V3) {
    const half = 0.5 * thickness,
      scale = half / Math.hypot(u - x, v - y)
    const dx = (v - y) * scale,
      dy = (x - u) * scale
    const ends = (h: number): V3[] => [
      [x + dx, y + dy, h],
      [u + dx, v + dy, h],
      [u - dx, v - dy, h],
      [x - dx, y - dy, h],
    ]
    loft([ends(z - half), ends(z + half)], paint)
  }

  function thruster(x: number, y: number) {
    drum([x, y, 0.238], 0.043, 0.039, graphite)
    drum([x, y, 0.255], 0.036, 0.018, steel)
    drum([x, y, 0.264], 0.025, 0.012, glass, ion)
  }

  function pressureTunnel() {
    // Exposed pressure tunnels, expansion joints and paired coolant feeds.
    spar([0, 0.815], [-0.4075, 0.706], -0.037, 0.107, graphite)
    spar([-0.176, 0.697], [-0.212, 0.832], -0.037, 0.027, steel)
    spar([-0.207, 0.689], [-0.243, 0.824], -0.037, 0.018, alloy)
    spar([0, 0.77], [-0.385, 0.667], 0.044, 0.028, alloy)
    spar([0, 0.864], [-0.432, 0.748], 0.044, 0.023, copper)
    spar([-0.151, 0.728], [-0.261, 0.793], 0.066, 0.015, steel)
  }

  function thermalShield(casing: number) {
    // Recessed ribs in the thermal shielding read as thin slivers at
    // grazing incidence. The pressure shells beneath have a darker finish.
    for (const sign of [-1, 1]) {
      for (const z of [-0.096, -0.012, 0.072]) {
        box([sign * casing, 0.817, z], [0.024, 0.178, 0.063], ceramic)
      }
      box([sign * casing, 0.785, 0.106], [0.025, 0.051, 0.024], steel)
    }
  }

  function engineModule(slot: number) {
    thermalShield(0.167)
    // The three nozzle faces share a plane at z=0.27. Their centroid
    // rotates with the wheel about the local axis at radius 0.818.
    box([0, 0.817, 0], [0.338, 0.278, 0.359], alloy, 0.042, 0.019)
    box([0, 0.817, -0.021], [0.348, 0.288, 0.045], graphite, 0.067)
    box([0, 0.818, 0.176], [0.301, 0.236, 0.052], graphite, 0.041)
    box([0, 0.818, 0.207], [0.216, 0.224, 0.043], steel, 0.035, 0.009)
    drum([0, 0.818, 0.228], 0.102, 0.017, glass)
    thruster(0, 0.758)
    for (const side of [-1, 1]) {
      thruster(side * 0.052, 0.848)
      box([side * 0.129, 0.818, 0.202], [0.043, 0.18, 0.054], ceramic, 0.012)
      box([side * 0.129, 0.876, 0.23], [0.039, 0.043, 0.009], copper)
      box([side * 0.129, 0.794, 0.231], [0.022, 0.091, 0.015], graphite)
      box([side * 0.082, 0.955, 0.021], [0.041, 0.019, 0.23], ceramic)
    }
    box([0, 0.959, 0.048], [0.111, 0.031, 0.244], steel)
    box([0, 0.975, 0.048], [0.071, 0.014, 0.128], graphite)
    const lamp: V3 = slot === 3 ? [0.73, 0.021, 0.008] : slot === 9 ? [0.025, 0.4, 0.21] : cabin
    box([0, 0.955, 0.18], [0.035, 0.019, 0.034], glass, 0, 0, lamp)
  }

  function crewModule(side: -1 | 1, h: number, panel: V3, trim: V3) {
    // Alternating radiator and habitat modules. Leave real gaps between plates.
    thermalShield(0.153)
    box([0, 0.815, 0], [0.308, 0.261, 2 * h], steel, 0.033, 0.016)
    box([0, 0.815, -0.046], [0.315, 0.268, 0.031], graphite, 0.055)
    box([0, 0.816, h], [0.272, 0.225, 0.044], graphite, 0.037)
    box([0, 0.909, h + 0.01], [0.26, 0.09, 0.08], ceramic, 0.021, 0.012)
    box([side * 0.069, 0.776, h + 0.022], [0.116, 0.149, 0.079], panel, 0.018, 0.011)
    box([side * 0.069, 0.763, h + 0.061], [0.097, 0.037, 0.01], trim)
    for (let j = 0; j < 3; j++) {
      box([-side * 0.07, 0.733 + 0.044 * j, h + 0.029], [0.096, 0.019, 0.046], alloy)
    }
    box([0, 0.91, h + 0.05], [0.169, 0.034, 0.012], glass)
    for (let j = 0; j < 3; j++) {
      box([side * (0.059 - 0.045 * j), 0.91, h + 0.057], [0.027, 0.011, 0.007], glass, 0, 0, cabin)
    }
    box([0, 0.943, -0.016], [0.185, 0.027, 0.216], graphite)
    for (let j = 0; j < 4; j++) {
      box([0, 0.957, 0.074 - 0.061 * j], [0.191, 0.014, 0.044], j === 3 ? copper : ceramic)
    }
    for (const sign of [-1, 1]) {
      box([sign * 0.11, 0.949, -0.016], [0.021, 0.027, 0.217], alloy)
      box([sign * 0.105, 0.699, 0], [0.045, 0.039, 0.16], graphite, 0.008)
    }
  }

  function spoke() {
    spar([0, 0.07], [0, 0.705], -0.093, 0.044, steel)
    for (const sign of [-1, 1]) spar([0, 0.376], [sign * 0.086, 0.706], -0.094, 0.021, alloy)
    box([0, 0.638, -0.09], [0.127, 0.098, 0.098], graphite, 0.024)
    box([0, 0.639, -0.042], [0.106, 0.044, 0.026], copper)
  }

  function shuttle() {
    // Axial shuttle. Taper the nose and sweep the wings aft of the spokes.
    drum([0, 0, -0.094], 0.21, 0.125, graphite)
    const section = (w: number, h: number, z: number): V3[] => [
      [-w, -h, z],
      [w, -h, z],
      [w, h * 0.35, z],
      [w - 0.38 * h, h, z],
      [0.38 * h - w, h, z],
      [-w, h * 0.35, z],
    ]
    loft(
      [
        section(0.048, 0.046, -0.53),
        section(0.137, 0.13, -0.188),
        section(0.117, 0.128, 0.155),
        section(0.068, 0.076, 0.318),
      ],
      ceramic,
    )
    box([0, 0.114, -0.055], [0.144, 0.073, 0.257], glass, 0.024, 0.014)
    box([0, 0.124, 0.129], [0.094, 0.056, 0.143], alloy, 0.021)
    loft([section(0.095, 0.037, -0.265), section(0.424, 0.038, 0.146), section(0.413, 0.02, 0.206)], alloy)
    for (const side of [-1, 1]) {
      spar([side * 0.368, -0.013], [side * 0.453, 0.135], 0.154, 0.05, graphite)
      spar([side * 0.434, 0.102], [side * 0.453, 0.135], 0.154, 0.056, copper)
      const x = side * 0.161
      box([x, 0, 0.112], [0.199, 0.207, 0.37], ceramic, 0.055, 0.027)
      box([x, 0, 0.142], [0.207, 0.215, 0.033], steel, 0.058)
      box([x, 0.1, 0.205], [0.057, 0.033, 0.116], graphite)
      drum([x, 0, 0.299], 0.102, 0.089, graphite)
      drum([x, 0, 0.339], 0.086, 0.067, steel)
      drum([x, 0, 0.371], 0.071, 0.021, glass)
      drum([x, 0, 0.382], 0.056, 0.009, glass, [0.14, 1.5, 4.8])
      drum([x, 0, 0.39], 0.032, 0.009, glass, [2.5, 5, 7])
    }
  }

  for (let i = 0; i < 12; i++) {
    const a = (i * Math.PI) / 6
    cos = Math.cos(a)
    sin = Math.sin(a)
    pressureTunnel()
    if (i % 3 === 0) {
      engineModule(i)
    } else if (i % 2) {
      crewModule(1, 0.16, alloy, graphite)
    } else {
      crewModule(-1, 0.144, ceramic, copper)
      spoke()
    }
  }

  sin = 0
  cos = 1
  shuttle()
  return { vertices: new Float32Array(vertices), indices: new Uint32Array(indices) }
}
