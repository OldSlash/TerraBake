// The transverse Mercator of a city file's `system` (EPSG method 9807 on WGS84, Krüger's
// fourth-order series, the formulas of the bake's `citybake.projection`), forward and
// inverse, on JavaScript's own Math functions. The viewer uses the forward one to turn a
// camera target given in degrees (`?cam=`, the named views) into the map's metres, and the
// inverse one to turn the camera's target back into degrees for the bake panel's "New area
// here". Neither converts a vertex of a file; a last-bit difference from the bake moves a
// camera or a point by nanometres. Pure functions, tested under Node.

const A = 6378137
const INV_F = 298.257223563
const DEGREE = Math.PI / 180
const Q_ITERATIONS = 8

function checkSystem (system) {
  if (!system || system.projection !== 'transverse-mercator' || system.ellipsoid !== 'WGS84') {
    throw new Error('the file names no transverse Mercator on WGS84 in its system')
  }
}

/** A function (x, y in metres east and north of the system's natural origin) -> [lon, lat]
 * in degrees: the inverse of `forwardOf`, by the inverse series of the bake's projection. */
export function inverseOf (system) {
  checkSystem(system)
  const f = 1 / INV_F
  const e = Math.sqrt(f * (2 - f))
  const n = f / (2 - f)
  const n2 = n * n
  const n3 = n2 * n
  const n4 = n3 * n
  const B = (A / (1 + n)) * (1 + n2 / 4 + n4 / 64)
  const h = [
    n / 2 - (2 / 3) * n2 + (37 / 96) * n3 - (1 / 360) * n4,
    (1 / 48) * n2 + (1 / 15) * n3 - (437 / 1440) * n4,
    (17 / 480) * n3 - (37 / 840) * n4,
    (4397 / 161280) * n4
  ]
  const k0 = system.scale_factor
  const lon0 = system.longitude_of_origin
  const M0 = B * xiOf(system.latitude_of_origin * DEGREE, e, n)
  return (x, y) => {
    const eta1 = x / (B * k0)
    const xi1 = (y + k0 * M0) / (B * k0)
    let xi0 = xi1
    let eta0 = eta1
    for (let k = 1; k <= 4; k++) {
      xi0 -= h[k - 1] * Math.sin(2 * k * xi1) * Math.cosh(2 * k * eta1)
      eta0 -= h[k - 1] * Math.cos(2 * k * xi1) * Math.sinh(2 * k * eta1)
    }
    const beta = Math.asin(Math.sin(xi0) / Math.cosh(eta0))
    const q1 = Math.asinh(Math.tan(beta))
    let q2 = q1
    for (let k = 0; k < Q_ITERATIONS; k++) q2 = q1 + e * Math.atanh(e * Math.tanh(q2))
    const phi = Math.atan(Math.sinh(q2))
    const dlon = Math.asin(Math.tanh(eta0) / Math.cos(beta))
    return [lon0 + dlon / DEGREE, phi / DEGREE]
  }
}

// xi of the forward series on the central meridian, for the origin's meridian distance M0
function xiOf (phi, e, n) {
  const n2 = n * n
  const n3 = n2 * n
  const n4 = n3 * n
  const h = [
    n / 2 - (2 / 3) * n2 + (5 / 16) * n3 + (41 / 180) * n4,
    (13 / 48) * n2 - (3 / 5) * n3 + (557 / 1440) * n4,
    (61 / 240) * n3 - (103 / 140) * n4,
    (49561 / 161280) * n4
  ]
  const b = Math.atan(Math.sinh(Math.asinh(Math.tan(phi)) - e * Math.atanh(e * Math.sin(phi))))
  const xi0 = Math.asin(Math.sin(b))
  let xi = xi0
  for (let k = 1; k <= 4; k++) xi += h[k - 1] * Math.sin(2 * k * xi0)
  return xi
}

/** A function (lon, lat in degrees) -> [x, y] in metres east and north of the system's
 * natural origin, for a `system` object of a city or terrain file header. */
export function forwardOf (system) {
  checkSystem(system)
  const f = 1 / INV_F
  const e = Math.sqrt(f * (2 - f))
  const n = f / (2 - f)
  const n2 = n * n
  const n3 = n2 * n
  const n4 = n3 * n
  const B = (A / (1 + n)) * (1 + n2 / 4 + n4 / 64)
  const h = [
    n / 2 - (2 / 3) * n2 + (5 / 16) * n3 + (41 / 180) * n4,
    (13 / 48) * n2 - (3 / 5) * n3 + (557 / 1440) * n4,
    (61 / 240) * n3 - (103 / 140) * n4,
    (49561 / 161280) * n4
  ]
  const k0 = system.scale_factor
  const lon0 = system.longitude_of_origin * DEGREE
  const beta = phi => Math.atan(Math.sinh(Math.asinh(Math.tan(phi)) - e * Math.atanh(e * Math.sin(phi))))
  const xiEta = (phi, dlon) => {
    const b = beta(phi)
    const eta0 = Math.atanh(Math.cos(b) * Math.sin(dlon))
    const xi0 = Math.asin(Math.sin(b) * Math.cosh(eta0))
    let xi = xi0
    let eta = eta0
    for (let k = 1; k <= 4; k++) {
      xi += h[k - 1] * Math.sin(2 * k * xi0) * Math.cosh(2 * k * eta0)
      eta += h[k - 1] * Math.cos(2 * k * xi0) * Math.sinh(2 * k * eta0)
    }
    return [xi, eta]
  }
  const [xiOrigin] = xiEta(system.latitude_of_origin * DEGREE, 0)
  const M0 = B * xiOrigin
  return (lon, lat) => {
    const [xi, eta] = xiEta(lat * DEGREE, lon * DEGREE - lon0)
    return [k0 * B * eta, k0 * (B * xi - M0)]
  }
}
