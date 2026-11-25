// The map draped on the terrain, as pure functions tested under Node.
//
// The ground is a mesh of points every `step` metres, at heights sampled bilinearly from the
// terrain file's grid; each square of it is split into two triangles along the diagonal
// from its south-west to its north-east corner. `heightAt` gives the height of that surface
// at any point, so that whatever is placed with it lies exactly on the drawn ground.
// Flat layers are cut along the squares and diagonals; standing things are lifted.
// Coordinates: x east and y north in metres from the origin of the files' coordinate
// system; the meshes use three.js's (x, up, -y). The terrain file's grid starts at its
// `first_point` (i0, j0), at i0 * cell_m, j0 * cell_m, and the ground mesh starts there too,
// so its points lie at whole multiples of the step from that corner.

import { edgeStates, miters } from './segments.js'

export class Ground {
  /**
   * terrain: what readTerrain returns (heights in units, south row first).
   * step: the distance between the ground's points in metres.
   * origin: the scene origin in metres from the system's origin, taken off the ground's
   * points and added to every point asked for, so that the map lies on its ground
   * whatever the scene origin.
   */
  constructor (terrain, step, origin = [0, 0]) {
    const cell = terrain.header.cell_m
    const unit = terrain.header.height_unit_m
    this.step = step
    this.cell = cell
    this.unit = unit
    const [i0, j0] = terrain.header.first_point
    this.x0 = i0 * cell - origin[0]
    this.y0 = j0 * cell - origin[1]
    this.grid = { heights: terrain.heights, pointsX: terrain.pointsX, pointsY: terrain.pointsY }
    const extentX = (terrain.pointsX - 1) * cell
    const extentY = (terrain.pointsY - 1) * cell
    this.nx = Math.ceil(extentX / step - 1e-9) + 1
    this.ny = Math.ceil(extentY / step - 1e-9) + 1
    this.h = new Float32Array(this.nx * this.ny)
    const at = (i, j) => terrain.heights[j * terrain.pointsX + i] * unit
    for (let j = 0; j < this.ny; j++) {
      for (let i = 0; i < this.nx; i++) {
        // bilinear in the file's grid, clamped at its edges
        const gx = Math.min(i * step / cell, terrain.pointsX - 1)
        const gy = Math.min(j * step / cell, terrain.pointsY - 1)
        const i0 = Math.min(Math.floor(gx), terrain.pointsX - 2 < 0 ? 0 : terrain.pointsX - 2)
        const j0 = Math.min(Math.floor(gy), terrain.pointsY - 2 < 0 ? 0 : terrain.pointsY - 2)
        const i1 = Math.min(i0 + 1, terrain.pointsX - 1)
        const j1 = Math.min(j0 + 1, terrain.pointsY - 1)
        const fx = gx - i0
        const fy = gy - j0
        const south = at(i0, j0) * (1 - fx) + at(i1, j0) * fx
        const north = at(i0, j1) * (1 - fx) + at(i1, j1) * fx
        this.h[j * this.nx + i] = south * (1 - fy) + north * fy
      }
    }
  }

  node (i, j) {
    return this.h[j * this.nx + i]
  }

  /** The square (i, j) holding a point, clamped to the mesh, and the point's fractions in
   * it (not clamped beyond the mesh's edges, so that the edge planes extend outward). */
  square (x, y) {
    const gx = (x - this.x0) / this.step
    const gy = (y - this.y0) / this.step
    const i = Math.max(0, Math.min(this.nx - 2, Math.floor(gx)))
    const j = Math.max(0, Math.min(this.ny - 2, Math.floor(gy)))
    return [i, j, gx - i, gy - j]
  }

  /** The height of the ground mesh's surface at a point. */
  heightAt (x, y) {
    if (this.nx < 2 || this.ny < 2) return this.h[0] || 0
    const [i, j, fx, fy] = this.square(x, y)
    const h00 = this.node(i, j)
    const h10 = this.node(i + 1, j)
    const h11 = this.node(i + 1, j + 1)
    const h01 = this.node(i, j + 1)
    if (fx >= fy) return h00 + fx * (h10 - h00) + fy * (h11 - h10)
    return h00 + fx * (h11 - h01) + fy * (h01 - h00)
  }

  /** The height of the terrain file's surface at a point: bilinear in its grid, clamped
   * at its edges. Level roads take this height, not the drawn ground's. */
  surfaceAt (x, y) {
    const { heights, pointsX, pointsY } = this.grid
    const gx = Math.max(0, Math.min((x - this.x0) / this.cell, pointsX - 1))
    const gy = Math.max(0, Math.min((y - this.y0) / this.cell, pointsY - 1))
    const i0 = Math.max(0, Math.min(Math.floor(gx), pointsX - 2))
    const j0 = Math.max(0, Math.min(Math.floor(gy), pointsY - 2))
    const i1 = Math.min(i0 + 1, pointsX - 1)
    const j1 = Math.min(j0 + 1, pointsY - 1)
    const fx = gx - i0
    const fy = gy - j0
    const at = (i, j) => heights[j * pointsX + i] * this.unit
    const south = at(i0, j0) * (1 - fx) + at(i1, j0) * fx
    const north = at(i0, j1) * (1 - fx) + at(i1, j1) * fx
    return south * (1 - fy) + north * fy
  }

  /**
   * How bright the ground is at a point, as a factor on a colour: 1 on level ground,
   * darker on slopes that face away from the sun, lighter on those that face it. The
   * sun is the scene's directional light (from the south-west, high); the slope is taken
   * over one step of the mesh on each side.
   */
  shadeAt (x, y) {
    const d = this.step
    const dzdx = (this.heightAt(x + d, y) - this.heightAt(x - d, y)) / (2 * d)
    const dzdy = (this.heightAt(x, y + d) - this.heightAt(x, y - d)) / (2 * d)
    const length = Math.hypot(dzdx, dzdy, 1)
    const facing = (-dzdx * SUN[0] - dzdy * SUN[1] + SUN[2]) / length
    return Math.min(SHADE_MAX, Math.max(SHADE_MIN, 1 + SHADE_GAIN * (facing - SUN[2])))
  }

  /** The ground mesh: { positions, colours, index, triangles }, coloured `colour`
   * (r, g, b, 0 to 255) times the shade. */
  mesh (colour = GROUND_COLOUR) {
    const positions = new Float32Array(this.nx * this.ny * 3)
    const colours = new Uint8Array(this.nx * this.ny * 3)
    for (let j = 0; j < this.ny; j++) {
      for (let i = 0; i < this.nx; i++) {
        const k = 3 * (j * this.nx + i)
        const x = this.x0 + i * this.step
        const y = this.y0 + j * this.step
        positions[k] = x
        positions[k + 1] = this.node(i, j)
        positions[k + 2] = -y
        const shade = this.shadeAt(x, y)
        for (let c = 0; c < 3; c++) colours[k + c] = Math.min(255, Math.round(colour[c] * shade))
      }
    }
    const index = new Uint32Array((this.nx - 1) * (this.ny - 1) * 6)
    let n = 0
    for (let j = 0; j < this.ny - 1; j++) {
      for (let i = 0; i < this.nx - 1; i++) {
        const a = j * this.nx + i
        const b = a + 1
        const c = a + this.nx + 1
        const d = a + this.nx
        index.set([a, b, c, a, c, d], n)
        n += 6
      }
    }
    return { positions, colours, index, triangles: n / 3 }
  }
}

// The scene's sun, as main.js places it (three.js (-0.5, 1.0, 0.35): west, up, south),
// normalised, in (east, north, up); and how strongly slopes are shaded.
const SUN = (() => {
  const v = [-0.5, -0.35, 1.0]
  const length = Math.hypot(...v)
  return v.map(c => c / length)
})()
const SHADE_GAIN = 1.2
const SHADE_MIN = 0.45
const SHADE_MAX = 1.2
export const GROUND_COLOUR = [0xe9, 0xe6, 0xdf]

// Roads and rail on the ground with terrain: drawn level across at the terrain file's
// surface height under their centre line (starting values).
export const LEVEL = {
  spacing: 5, // m, at most between the points added on an edge where the ground bends
  bend: 0.1, // m, how far the surface or the drawn ground may leave an edge's straight line
  margin: 0.3, // m, added to the drawn ground's rise over a road for its pull
  face: 0.2, // m, the least gap between a road's edge and the drawn ground that gets a face
  faceShade: 0.8 // cut and fill faces: the ground's colour darkened by this factor
}
export const FACE_COLOUR = GROUND_COLOUR.map(c => Math.round(c * LEVEL.faceShade))

// The pieces an edge is cut into: as many as `spacing` needs when the surface or the drawn
// ground at any of those points leaves the straight line between the edge's ends by more
// than `bend`, else one. Decided from the edge alone, so every stretch along the same
// edge gets the same points.
function edgePieces (x0, y0, x1, y1, ground) {
  const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / LEVEL.spacing - 1e-9))
  if (n === 1) return 1
  const s0 = ground.surfaceAt(x0, y0)
  const s1 = ground.surfaceAt(x1, y1)
  const g0 = ground.heightAt(x0, y0)
  const g1 = ground.heightAt(x1, y1)
  for (let k = 1; k < n; k++) {
    const t = k / n
    const x = x0 + t * (x1 - x0)
    const y = y0 + t * (y1 - y0)
    if (Math.abs(ground.surfaceAt(x, y) - (s0 + t * (s1 - s0))) > LEVEL.bend) return n
    if (Math.abs(ground.heightAt(x, y) - (g0 + t * (g1 - g0))) > LEVEL.bend) return n
  }
  return 1
}

/**
 * A road's centre line made level across on the terrain: { xs, ys, hs, pulls, vertexAt }.
 * The line's points (x, y in metres) with points added on the edges where the ground
 * bends; hs, the terrain file's surface height at every point; pulls, how far in metres
 * the point is moved toward the camera: the most the drawn ground rises above the level
 * road across its section (left edge, centre, right edge at `half` metres) and the
 * neighbouring sections, plus the margin; vertexAt, the index of every input point.
 */
export function levelLine (xs, ys, ground, half) {
  const px = [xs[0]]
  const py = [ys[0]]
  const vertexAt = [0]
  for (let i = 0; i < xs.length - 1; i++) {
    const n = edgePieces(xs[i], ys[i], xs[i + 1], ys[i + 1], ground)
    for (let k = 1; k <= n; k++) {
      px.push(k === n ? xs[i + 1] : xs[i] + k / n * (xs[i + 1] - xs[i]))
      py.push(k === n ? ys[i + 1] : ys[i] + k / n * (ys[i + 1] - ys[i]))
    }
    vertexAt.push(px.length - 1)
  }
  const hs = px.map((x, i) => ground.surfaceAt(x, py[i]))
  const m = miters(px, py)
  const rise = px.map((x, i) => {
    const ox = m[i].x * m[i].scale * half
    const oy = m[i].y * m[i].scale * half
    const y = py[i]
    return Math.max(0, ground.heightAt(x + ox, y + oy) - hs[i], ground.heightAt(x, y) - hs[i], ground.heightAt(x - ox, y - oy) - hs[i])
  })
  const pulls = rise.map((r, i) => Math.max(r, i > 0 ? rise[i - 1] : 0, i + 1 < rise.length ? rise[i + 1] : 0) + LEVEL.margin)
  return { xs: px, ys: py, hs, pulls, vertexAt }
}

// Clip a polygon [[x, y], ...] to the half plane a·x + b·y + c >= 0.
function clip (polygon, a, b, c) {
  const out = []
  for (let k = 0; k < polygon.length; k++) {
    const p = polygon[k]
    const q = polygon[(k + 1) % polygon.length]
    const dp = a * p[0] + b * p[1] + c
    const dq = a * q[0] + b * q[1] + c
    if (dp >= 0) out.push(p)
    if ((dp >= 0) !== (dq >= 0)) {
      const t = dp / (dp - dq)
      out.push([p[0] + t * (q[0] - p[0]), p[1] + t * (q[1] - p[1])])
    }
  }
  return out
}

function area2 (polygon) {
  let s = 0
  for (let k = 0; k < polygon.length; k++) {
    const p = polygon[k]
    const q = polygon[(k + 1) % polygon.length]
    s += p[0] * q[1] - q[0] * p[1]
  }
  return s
}

/**
 * A flat layer's triangles cut along the ground's squares and diagonals, every vertex on
 * the ground's surface. packed: { positions (x, up, -y), colours, index, cls? }. Returns
 * the same shape; each output triangle keeps its input triangle's colour (of its first
 * vertex) and class, and the triangles stay in their input order.
 */
export function cutToGround (packed, ground) {
  const positions = []
  const colours = []
  const index = []
  const cls = []
  const s = ground.step
  const x0 = ground.x0
  const y0 = ground.y0
  const lastI = ground.nx - 2
  const lastJ = ground.ny - 2
  const triangles = packed.index.length / 3
  for (let t = 0; t < triangles; t++) {
    const ia = packed.index[3 * t]
    const corners = [0, 1, 2].map(k => {
      const v = packed.index[3 * t + k]
      return [packed.positions[3 * v], -packed.positions[3 * v + 2]]
    })
    const colour = [packed.colours[3 * ia], packed.colours[3 * ia + 1], packed.colours[3 * ia + 2]]
    const klass = packed.cls ? packed.cls[t] : 0
    const xs = corners.map(p => p[0])
    const ys = corners.map(p => p[1])
    const i0 = Math.max(0, Math.min(lastI, Math.floor((Math.min(...xs) - x0) / s)))
    const i1 = Math.max(0, Math.min(lastI, Math.floor((Math.max(...xs) - x0) / s)))
    const j0 = Math.max(0, Math.min(lastJ, Math.floor((Math.min(...ys) - y0) / s)))
    const j1 = Math.max(0, Math.min(lastJ, Math.floor((Math.max(...ys) - y0) / s)))
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        let piece = corners
        // the square's sides; at the mesh's edges the side is left open, so nothing is lost
        const west = x0 + i * s
        const south = y0 + j * s
        if (i > 0) piece = clip(piece, 1, 0, -west)
        if (i < lastI) piece = clip(piece, -1, 0, west + s)
        if (j > 0 && piece.length) piece = clip(piece, 0, 1, -south)
        if (j < lastJ && piece.length) piece = clip(piece, 0, -1, south + s)
        if (piece.length < 3) continue
        // the diagonal x - west = y - south splits the square into its two ground triangles
        for (const sign of [1, -1]) {
          const half = clip(piece, sign, -sign, sign * (south - west))
          if (half.length < 3 || Math.abs(area2(half)) < 1e-9) continue
          const base = positions.length / 3
          for (const [x, y] of half) {
            positions.push(x, ground.heightAt(x, y), -y)
            // flat layers are drawn unlit: the slope's shade is baked into their colour
            const shade = ground.shadeAt(x, y)
            colours.push(Math.min(255, Math.round(colour[0] * shade)), Math.min(255, Math.round(colour[1] * shade)), Math.min(255, Math.round(colour[2] * shade)))
          }
          for (let k = 1; k < half.length - 1; k++) {
            index.push(base, base + k, base + k + 1)
            cls.push(klass)
          }
        }
      }
    }
  }
  return {
    positions: new Float32Array(positions),
    colours: new Uint8Array(colours),
    index: new Uint32Array(index),
    cls: new Uint16Array(cls),
    triangles: index.length / 3
  }
}

/** Every vertex lifted by the ground's height under it (walls standing on the ground). */
export function liftToGround (packed, ground) {
  const positions = new Float32Array(packed.positions)
  for (let v = 0; v < positions.length; v += 3) {
    positions[v + 1] += ground.heightAt(positions[v], -positions[v + 2])
  }
  return { ...packed, positions }
}

/** Per feature of a building layer, the lowest ground height under its vertices (m). */
export function buildingBases (layer, unit, ground) {
  const out = new Float64Array(layer.featureCount)
  for (let f = 0; f < layer.featureCount; f++) {
    let low = Infinity
    for (let v = layer.vertexOffsets[layer.partOffsets[f]]; v < layer.vertexOffsets[layer.partOffsets[f + 1]]; v++) {
      low = Math.min(low, ground.heightAt(layer.x[v] * unit, layer.y[v] * unit))
    }
    out[f] = Number.isFinite(low) ? low : 0
  }
  return out
}

/**
 * The base of every vertex of a road or rail feature (m), over all its parts. Anchors lie on
 * the ground: vertices at height 0 in the file, tunnel mouths (a vertex between a tunnel
 * edge and an edge that is not one, where the line enters a hill at ground level), and a
 * part's first and last vertex unless they lie inside a tunnel (the bake cuts lines at the
 * map's box, and a line cut inside a tunnel ends on the hill above it), so that features
 * meeting there agree. A run of vertices between two anchors takes the anchors' heights
 * interpolated by length along the line; vertices beyond the outermost anchors take that
 * anchor's height. A part without any anchor is anchored at both ends. An anchor's height
 * is the terrain file's surface height (`surfaceAt`), the one level roads take.
 */
export function segmentBases (layer, f, unit, ground) {
  const v0 = layer.vertexOffsets[layer.partOffsets[f]]
  const n = layer.vertexOffsets[layer.partOffsets[f + 1]] - v0
  const zs = layer.columns.zs ? layer.columns.zs[f] : null
  const flat = !zs || zs.length !== n
  const edges = edgeStates(layer, f)
  const out = new Float64Array(n)
  for (let p = layer.partOffsets[f]; p < layer.partOffsets[f + 1]; p++) {
    const a = layer.vertexOffsets[p] - v0
    const b = layer.vertexOffsets[p + 1] - v0
    const along = [0]
    for (let v = a + 1; v < b; v++) {
      const dx = (layer.x[v0 + v] - layer.x[v0 + v - 1]) * unit
      const dy = (layer.y[v0 + v] - layer.y[v0 + v - 1]) * unit
      along.push(along[along.length - 1] + Math.hypot(dx, dy))
    }
    // edge e (vertex e to e + 1) of this part lies in a tunnel
    const tunnel = e => e >= a && e < b - 1 && Boolean(edges[e] && edges[e].tunnel)
    let anchors = []
    for (let v = a; v < b; v++) {
      const before = v > a && tunnel(v - 1)
      const after = v < b - 1 && tunnel(v)
      const mouth = v > a && v < b - 1 && before !== after
      const end = (v === a || v === b - 1) && !before && !after
      if (flat || Number(zs[v]) === 0 || mouth || end) anchors.push(v)
    }
    if (!anchors.length) anchors = b - 1 > a ? [a, b - 1] : [a]
    // the terrain file's surface, the height the level roads take, so that decks meet them
    const groundOf = v => ground.surfaceAt(layer.x[v0 + v] * unit, layer.y[v0 + v] * unit)
    for (let v = a; v < anchors[0]; v++) out[v] = groundOf(anchors[0])
    const lastAnchor = anchors[anchors.length - 1]
    for (let v = lastAnchor + 1; v < b; v++) out[v] = groundOf(lastAnchor)
    for (let k = 0; k < anchors.length; k++) {
      const from = anchors[k]
      out[from] = groundOf(from)
      if (k + 1 === anchors.length) break
      const to = anchors[k + 1]
      const h0 = groundOf(from)
      const h1 = groundOf(to)
      const length = along[to - a] - along[from - a]
      for (let v = from + 1; v < to; v++) {
        const t = length > 0 ? (along[v - a] - along[from - a]) / length : 0
        out[v] = h0 + t * (h1 - h0)
      }
    }
  }
  return out
}
