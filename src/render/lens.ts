// Dimensionless spin a/M. Moderate spin leaves most of the shadow round.
export const DEFAULT_SPIN = 0.6
const intervals = 128

// Project spherical photon orbits into the locally nonrotating observer's
// sky. R and r here are in mass units M. See James et al. (2015) appendix
// A and Perlick & Tsupko (2022), equations 57 and 58.
function contour(dst: Float32Array, R: number, sinTheta: number, spin: number) {
  const a = Math.abs(spin)
  const a2 = a * a
  const delta = R * R - 2 * R + a2
  const rho2 = R * R + a2 * (1 - sinTheta * sinTheta)
  const A = (R * R + a2) ** 2 - a2 * delta * sinTheta * sinTheta
  const omega = (2 * a * R) / A
  const K = (a2 * (rho2 + 2 * R)) / A
  const scale = rho2 / Math.sqrt(A)
  const lapse = Math.sqrt(delta / A)
  const plus = 2 * (1 + Math.cos((2 / 3) * Math.acos(-a)))
  const minus = 2 * (1 + Math.cos((2 / 3) * Math.acos(a)))
  dst[37] = Math.sign(spin) / Math.max(1e-8, sinTheta)
  // Bin by the horizontal component of the ray's tangent. The two halves
  // are symmetric about the projected equatorial direction. Factoring
  // sin(theta) out of this inversion keeps the polar limit well behaved.
  for (let i = 0; i <= intervals; i++) {
    const u = ((2 * i) / intervals - 1) * sinTheta
    let low = plus,
      high = minus,
      xi = 0,
      G = 0
    for (let j = 0; j < 25; j++) {
      const r = (low + high) * 0.5
      const D = r * r - 2 * r + a2
      xi = (r * r + a2 - (2 * r * D) / (r - 1)) / a
      G = Math.sqrt(
        2 * r * r + (4 * r * D) / ((r - 1) * (r - 1)) + a2 * (2 - sinTheta * sinTheta) - K * xi * xi,
      )
      if (-xi * scale < u * G) low = r
      else high = r
    }
    const angle = Math.asin(Math.min(1, (lapse * G) / (1 - omega * xi)))
    dst[40 + i] = dst[36] - angle
  }
}

// The first nine vec4s remain the flight camera block for all passes.
// Only the scene pass reads the extra observer and angular data.
export class Lens {
  private data = new Float32Array(40 + 4 * Math.ceil((intervals + 1) / 4))
  private radius = 0
  private inclination = 0
  private spin = 0

  get byteLength() {
    return this.data.byteLength
  }

  uniforms(frame: Float32Array, spin: number, weight: number) {
    const dst = this.data
    dst.set(frame)
    const R = 2 * Math.hypot(frame[0], frame[1], frame[2])
    const sinTheta = Math.min(1, (2 * Math.hypot(frame[0], frame[2])) / R)
    const a = Math.abs(spin) < 0.0001 ? 0 : Math.max(-0.999, Math.min(0.999, spin))
    dst[39] = a === 0 ? 0 : weight
    if (this.spin === a && this.radius === R && this.inclination === sinTheta) return dst
    this.spin = a
    this.radius = R
    this.inclination = sinTheta
    dst[36] = Math.asin((3 * Math.sqrt(3 * (1 - 2 / R))) / R)
    dst[38] = a
    if (a === 0) dst.fill(0, 37)
    else contour(dst, R, sinTheta, a)
    return dst
  }
}
