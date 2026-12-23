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
import { anchorPoints } from './terrain.js'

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
    this.origin = origin
    // the four grid points of each anchor beyond a cut that the terrain holds, by cell
    this.anchors = anchorPoints(terrain.header)
    this.grid = { heights: terrain.heights, pointsX: terrain.pointsX, pointsY: terrain.pointsY }
    // a grid merged from the terrain tiles of a set: the tiles it was built from
    this.tiles = terrain.tiles || null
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

  /** The ground from what another one holds (`{ ...ground }`), as it comes out of a worker. */
  static of (held) {
    return Object.assign(Object.create(Ground.prototype), held)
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
   * The ground height at an anchor beyond a cut, given in the file's units less the scene
   * origin: bilinear in the four grid points the terrain holds for its cell (the cell its
   * point falls in, from its whole units), the rule of `surfaceAt`; the drawn file's surface
   * there when the terrain holds no points for it; null when no terrain is baked where it
   * lies (its four sources −1), so that it counts as no anchor.
   */
  anchorHeight (x, y, unit) {
    const per = Math.round(this.cell / unit)
    const ax = x + Math.round(this.origin[0] / unit)
    const ay = y + Math.round(this.origin[1] / unit)
    const i = Math.floor(ax / per)
    const j = Math.floor(ay / per)
    const points = this.anchors.get(`${i},${j}`)
    if (points === null) return null
    if (!points) return this.surfaceAt(x * unit, y * unit)
    const fx = (ax - i * per) / per
    const fy = (ay - j * per) / per
    const south = points[0] * (1 - fx) + points[1] * fx
    const north = points[2] * (1 - fx) + points[3] * fx
    return south * (1 - fy) + north * fy
  }

  /**
   * How bright the ground is at a point, as a factor on a colour: 1 on level ground,
   * darker on slopes that face away from the sun, lighter on those that face it. The
   * sun is the scene's directional light (from the south-west, high); the slope is taken
   * over one step of the mesh on each side.
   */
  shadeAt (x, y) {
    // a look that lights the ground itself takes the colours without a shade
    if (this.plain) return 1
    const d = this.step
    const dzdx = (this.heightAt(x + d, y) - this.heightAt(x - d, y)) / (2 * d)
    const dzdy = (this.heightAt(x, y + d) - this.heightAt(x, y - d)) / (2 * d)
    const length = Math.hypot(dzdx, dzdy, 1)
    const facing = (-dzdx * SUN[0] - dzdy * SUN[1] + SUN[2]) / length
    return Math.min(SHADE_MAX, Math.max(SHADE_MIN, 1 + SHADE_GAIN * (facing - SUN[2])))
  }

  /** The shade of every node of the mesh (`shadeAt` at the node), computed once. */
  nodeShades () {
    if (!this.shades) {
      this.shades = new Float64Array(this.nx * this.ny)
      for (let j = 0; j < this.ny; j++) {
        for (let i = 0; i < this.nx; i++) this.shades[j * this.nx + i] = this.shadeAt(this.x0 + i * this.step, this.y0 + j * this.step)
      }
    }
    return this.shades
  }

  /** The drawn ground's shade at a point: its nodes' shades interpolated over the mesh
   * triangle holding the point, as the GPU interpolates the ground's colours. Affine within
   * a triangle, so a flat layer cut along the triangles takes the same shade at a point
   * however its own triangles were laid. */
  meshShadeAt (x, y) {
    const s = this.nodeShades()
    if (this.nx < 2 || this.ny < 2) return s[0] || 1
    const [i, j, fx, fy] = this.square(x, y)
    const at = (a, b) => s[b * this.nx + a]
    const s00 = at(i, j)
    const s10 = at(i + 1, j)
    const s11 = at(i + 1, j + 1)
    const s01 = at(i, j + 1)
    if (fx >= fy) return s00 + fx * (s10 - s00) + fy * (s11 - s10)
    return s00 + fx * (s11 - s01) + fy * (s01 - s00)
  }

  /** The ground mesh: { positions, colours, index, triangles }, coloured `colour`
   * (r, g, b, 0 to 255) times the shade; with `range` ({ i0, i1, j0, j1 }, node indices,
   * both ends included) only those nodes, each where the whole mesh has it, so that two
   * meshes of neighbouring ranges share their border nodes bit for bit. */
  mesh (colour = GROUND_COLOUR, range = null) {
    const { i0, i1, j0, j1 } = range || { i0: 0, i1: this.nx - 1, j0: 0, j1: this.ny - 1 }
    const nx = i1 - i0 + 1
    const ny = j1 - j0 + 1
    const positions = new Float32Array(nx * ny * 3)
    const colours = new Uint8Array(nx * ny * 3)
    for (let j = 0; j < ny; j++) {
      for (let i = 0; i < nx; i++) {
        const k = 3 * (j * nx + i)
        const x = this.x0 + (i0 + i) * this.step
        const y = this.y0 + (j0 + j) * this.step
        positions[k] = x
        positions[k + 1] = this.node(i0 + i, j0 + j)
        positions[k + 2] = -y
        const shade = this.shadeAt(x, y)
        for (let c = 0; c < 3; c++) colours[k + c] = Math.min(255, Math.round(colour[c] * shade))
      }
    }
    const index = new Uint32Array((nx - 1) * (ny - 1) * 6)
    let n = 0
    for (let j = 0; j < ny - 1; j++) {
      for (let i = 0; i < nx - 1; i++) {
        const a = j * nx + i
        const b = a + 1
        const c = a + nx + 1
        const d = a + nx
        index.set([a, b, c, a, c, d], n)
        n += 6
      }
    }
    return { positions, colours, index, triangles: n / 3 }
  }

  /** The node ranges of the terrain tiles a merged grid was built from
   * (`mergeTerrainTiles`), one per tile: the ground drawn as one mesh per tile. */
  tileRanges () {
    if (!this.tiles) return null
    const per = Math.round(this.step / this.cell)
    return this.tiles.map(t => ({
      i: t.i,
      j: t.j,
      i0: t.x0 / per,
      i1: (t.x0 + t.k) / per,
      j0: t.y0 / per,
      j1: (t.y0 + t.k) / per
    }))
  }
}

// ------------------------------------------------------------------ terrain tiles of a set

/**
 * The terrain tiles of a set loaded around the camera as one grid: [{ i, j, terrain }] of
 * one tile edge `sizeM` and one spacing, each the closed square of its tile. Returns what
 * `Ground` takes ({ header: { cell_m, height_unit_m, first_point }, heights, sources,
 * pointsX, pointsY }) over the smallest rectangle of whole tiles holding them, and per tile
 * its first point as an index into that grid (`tiles`). A point of the rectangle that no
 * loaded tile holds takes the point of the nearest loaded tile nearest to it, so that the
 * ground beyond the loaded tiles continues their edges.
 */
export function mergeTerrainTiles (tiles, sizeM) {
  if (!tiles.length) throw new Error('no terrain tile to merge')
  const first = tiles[0].terrain.header
  const cell = first.cell_m
  const unit = first.height_unit_m
  const k = Math.round(sizeM / cell)
  const is = tiles.map(t => t.i)
  const js = tiles.map(t => t.j)
  const i0 = Math.min(...is); const i1 = Math.max(...is)
  const j0 = Math.min(...js); const j1 = Math.max(...js)
  const pointsX = (i1 - i0 + 1) * k + 1
  const pointsY = (j1 - j0 + 1) * k + 1
  const heights = new Int32Array(pointsX * pointsY)
  const sources = new Uint8Array(pointsX * pointsY)
  const held = new Uint8Array(pointsX * pointsY)
  const byTile = new Map(tiles.map(t => [`${t.i},${t.j}`, t]))
  for (const t of tiles) {
    const { terrain } = t
    if (terrain.header.cell_m !== cell || terrain.header.height_unit_m !== unit) throw new Error(`terrain tile (${t.i}, ${t.j}): another spacing or height unit than its neighbours`)
    const x0 = (t.i - i0) * k
    const y0 = (t.j - j0) * k
    for (let y = 0; y <= k; y++) {
      for (let x = 0; x <= k; x++) {
        const at = (y0 + y) * pointsX + x0 + x
        heights[at] = terrain.heights[y * terrain.pointsX + x]
        sources[at] = terrain.sources[y * terrain.pointsX + x]
        held[at] = 1
      }
    }
  }
  // tiles of the rectangle not loaded: from the nearest loaded tile, clamped into it
  for (let tj = j0; tj <= j1; tj++) {
    for (let ti = i0; ti <= i1; ti++) {
      if (byTile.has(`${ti},${tj}`)) continue
      let best = null
      let bestD = Infinity
      for (const t of tiles) {
        const d = (t.i - ti) ** 2 + (t.j - tj) ** 2
        if (d < bestD || (d === bestD && (t.j < best.j || (t.j === best.j && t.i < best.i)))) { best = t; bestD = d }
      }
      const x0 = (ti - i0) * k
      const y0 = (tj - j0) * k
      const bx0 = (best.i - i0) * k
      const by0 = (best.j - j0) * k
      for (let y = 0; y <= k; y++) {
        for (let x = 0; x <= k; x++) {
          const at = (y0 + y) * pointsX + x0 + x
          if (held[at]) continue
          const cx = Math.min(Math.max(x0 + x, bx0), bx0 + k)
          const cy = Math.min(Math.max(y0 + y, by0), by0 + k)
          heights[at] = heights[cy * pointsX + cx]
          sources[at] = 0
        }
      }
    }
  }
  // the anchor points every tile holds, in the order of the tiles
  const anchorCells = tiles.flatMap(t => t.terrain.header.anchor_cells || [])
  const anchorHeights = tiles.flatMap(t => t.terrain.header.anchor_heights || [])
  // each tile's sources by its own numbers: only whether a point's terrain is baked (−1 not)
  // is read from them
  const anchorSources = tiles.flatMap(t => t.terrain.header.anchor_sources || [])
  return {
    header: { cell_m: cell, height_unit_m: unit, first_point: [i0 * k, j0 * k], anchor_cells: anchorCells, anchor_heights: anchorHeights, anchor_sources: anchorSources },
    heights,
    sources,
    pointsX,
    pointsY,
    tiles: tiles.map(t => ({ i: t.i, j: t.j, x0: (t.i - i0) * k, y0: (t.j - j0) * k, k }))
  }
}

/** The first shared border of two loaded terrain tiles where they disagree in height or
 * source key, as a message naming both tiles and the point, or null. */
export function terrainBorderProblem (tiles) {
  const byTile = new Map(tiles.map(t => [`${t.i},${t.j}`, t]))
  const keys = terrain => [''].concat(terrain.header.sources.map(s => s.key))
  for (const a of tiles) {
    for (const [di, dj] of [[1, 0], [0, 1]]) {
      const b = byTile.get(`${a.i + di},${a.j + dj}`)
      if (!b) continue
      const ta = a.terrain; const tb = b.terrain
      const ka = keys(ta); const kb = keys(tb)
      const n = di ? ta.pointsY : ta.pointsX
      for (let p = 0; p < n; p++) {
        const atA = di ? p * ta.pointsX + ta.pointsX - 1 : (ta.pointsY - 1) * ta.pointsX + p
        const atB = di ? p * tb.pointsX : p
        if (ta.heights[atA] !== tb.heights[atB] || ka[ta.sources[atA]] !== kb[tb.sources[atB]]) {
          return `terrain tiles (${a.i}, ${a.j}) and (${b.i}, ${b.j}) disagree on their shared border at point ${p}`
        }
      }
    }
  }
  return null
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
  spacing: 5, // m, at most between the places along an edge where the ground is looked at
  bend: 0.1, // m, how far the surface or the drawn ground may leave an edge's straight line
  margin: 0.3, // m, added to the drawn ground's rise over a road for its pull
  face: 0.2, // m, the least gap between a road's edge and the drawn ground that gets a face
  lightBend: 0.3, // m, and
  lightFace: 0.8, // m, the same two for a map drawn light, whose ground is coarser
  faceShade: 0.8 // cut and fill faces: the ground's colour darkened by this factor
}
export const FACE_COLOUR = GROUND_COLOUR.map(c => Math.round(c * LEVEL.faceShade))

// The places every `spacing` metres at most along an edge, and which of them become points
// of the line: as few as keep both the surface and the drawn ground within `bend` of the
// straight line between two neighbouring ones. Decided from the edge alone, so every
// stretch along the same edge gets the same points.
function edgePoints (x0, y0, x1, y1, ground) {
  const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / LEVEL.spacing - 1e-9))
  const xs = new Float64Array(n + 1)
  const ys = new Float64Array(n + 1)
  for (let k = 0; k <= n; k++) {
    xs[k] = k === n ? x1 : x0 + k / n * (x1 - x0)
    ys[k] = k === n ? y1 : y0 + k / n * (y1 - y0)
  }
  const kept = [n]
  if (n > 1) {
    const s = xs.map((x, k) => ground.surfaceAt(x, ys[k]))
    const g = xs.map((x, k) => ground.heightAt(x, ys[k]))
    const stack = [[0, n]]
    while (stack.length) {
      const [a, b] = stack.pop()
      let worst = ground.bend ?? LEVEL.bend
      let at = 0
      for (let k = a + 1; k < b; k++) {
        const u = (k - a) / (b - a)
        const off = Math.max(Math.abs(s[k] - s[a] - u * (s[b] - s[a])), Math.abs(g[k] - g[a] - u * (g[b] - g[a])))
        if (off > worst) { worst = off; at = k }
      }
      if (at) {
        kept.push(at)
        stack.push([a, at], [at, b])
      }
    }
    kept.sort((a, b) => a - b)
  }
  return { xs, ys, kept }
}

/**
 * A road's centre line made level across on the terrain: { xs, ys, hs, pulls, vertexAt }.
 * The line's points (x, y in metres) with points added on the edges where the ground
 * bends; hs, the terrain file's surface height at every point; pulls, how far in metres
 * the point is moved toward the camera: the most the drawn ground rises above the level
 * road across its section (left edge, centre, right edge at `half` metres) there and as far
 * as the neighbouring points, plus the margin; vertexAt, the index of every input point.
 */
export function levelLine (xs, ys, ground, half) {
  const px = [xs[0]]
  const py = [ys[0]]
  const vertexAt = [0]
  const between = [] // per piece between two points: the places in it that got none
  for (let i = 0; i < xs.length - 1; i++) {
    const { xs: ex, ys: ey, kept } = edgePoints(xs[i], ys[i], xs[i + 1], ys[i + 1], ground)
    let from = 0
    for (const k of kept) {
      px.push(ex[k])
      py.push(ey[k])
      const places = []
      for (let m = from + 1; m < k; m++) places.push([ex[m], ey[m], (m - from) / (k - from)])
      between.push(places)
      from = k
    }
    vertexAt.push(px.length - 1)
  }
  const hs = px.map((x, i) => ground.surfaceAt(x, py[i]))
  const m = miters(px, py)
  const over = (x, y, h, ox, oy) => Math.max(0, ground.heightAt(x + ox, y + oy) - h, ground.heightAt(x, y) - h, ground.heightAt(x - ox, y - oy) - h)
  const rise = px.map((x, i) => over(x, py[i], hs[i], m[i].x * m[i].scale * half, m[i].y * m[i].scale * half))
  // of a piece: the most at its ends and between them
  const along = between.map((places, i) => {
    const length = Math.hypot(px[i + 1] - px[i], py[i + 1] - py[i]) || 1
    const ox = (py[i + 1] - py[i]) / length * half
    const oy = (px[i] - px[i + 1]) / length * half
    let most = Math.max(rise[i], rise[i + 1])
    for (const [x, y, t] of places) most = Math.max(most, over(x, y, hs[i] + t * (hs[i + 1] - hs[i]), ox, oy))
    return most
  })
  const pulls = rise.map((r, i) => Math.max(r, i > 0 ? along[i - 1] : 0, i < along.length ? along[i] : 0) + LEVEL.margin)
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
 * vertex) and class, and the triangles stay in their input order. Without `shaded` the
 * colours are left as they are, for a material that lights the ground itself. `from` and
 * `to`: only those of its triangles, to be joined with the others (segments.js `joinPacked`).
 */
export function cutToGround (packed, ground, shaded = true, from = 0, to = packed.index.length / 3) {
  const positions = []
  const colours = []
  const index = []
  const cls = []
  const s = ground.step
  const x0 = ground.x0
  const y0 = ground.y0
  const lastI = ground.nx - 2
  const lastJ = ground.ny - 2
  for (let t = from; t < to; t++) {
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
            // flat layers are drawn unlit: the slope's shade is baked into their colour, the
            // drawn ground's own at the point, so that it does not depend on how the layer's
            // triangles were laid (a polygon in pieces is shaded as the whole polygon)
            const shade = shaded ? ground.meshShadeAt(x, y) : 1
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
 * The vertices of one part of a road or rail line that the anchor rule of the city file
 * format names, as indices from the part's first vertex: a vertex at height 0, a tunnel
 * mouth (a vertex between an edge in a tunnel span and one outside it), and the part's first
 * or last vertex when the edge at it lies outside a tunnel span. `height(v)` is vertex v's
 * height in the file, `tunnel(e)` whether the edge from vertex e to e + 1 lies in a tunnel
 * span, `open(v)` whether an end is no anchor (a cut end off the ground).
 */
function ruleAnchors (count, height, tunnel, open = () => false) {
  const found = []
  for (let v = 0; v < count; v++) {
    const before = v > 0 && tunnel(v - 1)
    const after = v < count - 1 && tunnel(v)
    const mouth = v > 0 && v < count - 1 && before !== after
    const end = (v === 0 || v === count - 1) && !before && !after && !open(v)
    if (height(v) === 0 || mouth || end) found.push(v)
  }
  return found
}

/**
 * The ground anchors of one part of a whole road or rail line, as indices from its first
 * vertex: the vertices `ruleAnchors` names, or its first and last vertex when it names none.
 * The bake finds the same anchors.
 */
export function groundAnchors (count, height, tunnel) {
  const found = ruleAnchors(count, height, tunnel)
  if (found.length) return found
  return count > 1 ? [0, count - 1] : [0]
}

/**
 * The base of every vertex of a road or rail feature (m), over all its parts. Anchors lie on
 * the ground: vertices at height 0 in the file, tunnel mouths (a vertex between a tunnel
 * edge and an edge that is not one, where the line enters a hill at ground level), and a
 * part's first and last vertex unless they lie inside a tunnel (the bake cuts lines at the
 * map's box, and a line cut inside a tunnel ends on the hill above it), so that features
 * meeting there agree. A run of vertices between two anchors takes the anchors' heights
 * interpolated by length along the line; vertices beyond the outermost anchors take that
 * anchor's height. A part without any anchor is anchored at both ends. A cut end off the
 * ground is no anchor: the anchor its file holds beyond it is (`anchorStart`, `anchorEnd`, its
 * distance in centimetres), and a row whose line has no ground anchor (`anchorless`) is
 * anchored at its own ends. An anchor's height is the terrain file's surface height
 * (`surfaceAt`), the one level roads take.
 */
export function segmentBases (layer, f, unit, ground) {
  const v0 = layer.vertexOffsets[layer.partOffsets[f]]
  const n = layer.vertexOffsets[layer.partOffsets[f + 1]] - v0
  const zs = layer.columns.zs ? layer.columns.zs[f] : null
  const flat = !zs || zs.length !== n
  const edges = edgeStates(layer, f)
  const anchorless = Boolean(layer.anchorless && layer.anchorless[f])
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
    // a cut end off the ground is no anchor: the line goes on beyond it
    const cutStart = !flat && layer.cutStart && layer.cutStart[p] && Number(zs[a]) !== 0
    const cutEnd = !flat && layer.cutEnd && layer.cutEnd[p] && Number(zs[b - 1]) !== 0
    const groundOf = v => ground.surfaceAt(layer.x[v0 + v] * unit, layer.y[v0 + v] * unit)
    // anchors as { at: metres along the part, h: ground height }
    const anchors = []
    // the stored anchor beyond the start, at its distance (centimetres) before the cut point
    const beforeStart = cutStart && layer.anchorStart ? layer.anchorStart[p] : null
    if (beforeStart && beforeStart[0] >= 0) {
      const h = ground.anchorHeight(layer.x[v0 + a] + beforeStart[1], layer.y[v0 + a] + beforeStart[2], unit)
      // an anchor where no terrain is baked counts as no anchor beyond
      if (h !== null) anchors.push({ at: -beforeStart[0] / 100, h })
    }
    const height = k => flat ? 0 : Number(zs[a + k])
    const open = k => (k === 0 && cutStart) || (k === b - 1 - a && cutEnd)
    const rule = ruleAnchors(b - a, height, k => tunnel(a + k), open)
    for (const k of rule) anchors.push({ at: along[k], h: groundOf(a + k), v: a + k })
    // a row whose line has no ground anchor: its own ends (no cut) are its anchors
    if (anchorless && !rule.length) {
      const own = []
      if (!(layer.cutStart && layer.cutStart[p])) own.push(0)
      if (!(layer.cutEnd && layer.cutEnd[p]) && b - 1 > a) own.push(b - 1 - a)
      for (const k of own) anchors.push({ at: along[k], h: groundOf(a + k), v: a + k })
    }
    const beyondEnd = cutEnd && layer.anchorEnd ? layer.anchorEnd[p] : null
    if (beyondEnd && beyondEnd[0] >= 0) {
      const h = ground.anchorHeight(layer.x[v0 + b - 1] + beyondEnd[1], layer.y[v0 + b - 1] + beyondEnd[2], unit)
      if (h !== null) anchors.push({ at: along[b - 1 - a] + beyondEnd[0] / 100, h })
    }
    anchors.sort((p, q) => p.at - q.at)
    if (!anchors.length) {
      for (const v of (b - 1 > a ? [a, b - 1] : [a])) anchors.push({ at: along[v - a], h: groundOf(v), v })
    }
    // the terrain file's surface, the height the level roads take, so that decks meet them;
    // beyond the outermost anchors the base holds their height
    for (let v = a; v < b; v++) {
      const s = along[v - a]
      let k = 0
      while (k < anchors.length && anchors[k].at <= s) k++
      if (k === 0) out[v] = anchors[0].h
      else if (k === anchors.length) out[v] = anchors[anchors.length - 1].h
      else {
        const from = anchors[k - 1]
        const to = anchors[k]
        if (from.v === v) out[v] = from.h
        else {
          const length = to.at - from.at
          const t = length > 0 ? (s - from.at) / length : 0
          out[v] = from.h + t * (to.h - from.h)
        }
      }
    }
  }
  return out
}
