// The map draped on the terrain, as pure functions tested under Node.
//
// The ground is a mesh of points every `step` metres, at heights sampled bilinearly from the
// terrain file's grid; each square of it is split into two triangles along the diagonal
// from its south-west to its north-east corner. `heightAt` gives the height of that surface
// at any point, so that whatever is placed with it lies exactly on the drawn ground. Where the
// ground is shaped for streets on a slope (shape.js), some squares hold finer ones.
// Flat layers are cut along the squares and diagonals; standing things are lifted.
// Coordinates: x east and y north in metres from the origin of the files' coordinate
// system; the meshes use three.js's (x, up, -y). The terrain file's grid starts at its
// `first_point` (i0, j0), at i0 * cell_m, j0 * cell_m, and the ground mesh starts there too,
// so its points lie at whole multiples of the step from that corner.

import { lengthOf, listOf } from './lists.js'
import { weld } from './weld.js'
import { Grow, Kept } from './grow.js'
import { edgeStates, mitersInto, newMiters, segmentStyle } from './segments.js'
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
    // finer squares: { parts, at, h }, how many of them one of the mesh is cut into each way, by its square where its
    // points begin in `h`, or -1, and their heights, (parts + 1)^2 for each, south row first (shape.js)
    this.fine = null
    this.before = null // { points, heights } of the grid that the streets have changed under decks (shape.js `evenHumps`)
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

  /** The ground with only every `by`-th of its points each way, and no finer squares. */
  coarser (by) {
    const [nx, ny] = [this.nx, this.ny].map(n => Math.floor((n - 1) / by) + 1)
    const h = new Float32Array(nx * ny)
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) h[j * nx + i] = this.node(i * by, j * by)
    return Ground.of({ ...this, step: by * this.step, nx, ny, h, fine: null })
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
    const { h, nx, ny } = this
    if (nx < 2 || ny < 2) return h[0] || 0
    // as `square` gives it, without a list for every point
    const gx = (x - this.x0) / this.step
    const gy = (y - this.y0) / this.step
    const i = Math.max(0, Math.min(nx - 2, Math.floor(gx)))
    const j = Math.max(0, Math.min(ny - 2, Math.floor(gy)))
    const fx = gx - i
    const fy = gy - j
    if (this.fine) {
      const from = this.fine.at[j * (nx - 1) + i]
      if (from >= 0) return this.finely(from, fx, fy)
    }
    const n = j * nx + i
    const h00 = h[n]
    const h11 = h[n + nx + 1]
    if (fx >= fy) return h00 + fx * (h[n + 1] - h00) + fy * (h11 - h[n + 1])
    return h00 + fx * (h11 - h[n + nx]) + fy * (h[n + nx] - h00)
  }

  // The same in a square that holds finer ones, whose points begin at `from`.
  finely (from, fx, fy) {
    const { parts, h } = this.fine
    const i = Math.max(0, Math.min(parts - 1, Math.floor(fx * parts)))
    const j = Math.max(0, Math.min(parts - 1, Math.floor(fy * parts)))
    const u = fx * parts - i
    const v = fy * parts - j
    const n = from + j * (parts + 1) + i
    const h00 = h[n]
    const h11 = h[n + parts + 2]
    if (u >= v) return h00 + u * (h[n + 1] - h00) + v * (h11 - h[n + 1])
    return h00 + u * (h11 - h[n + parts + 1]) + v * (h[n + parts + 1] - h00)
  }

  /** visit (x, y, height) for every point of the mesh inside a rectangle, those of its finer squares too. */
  points (west, south, east, north, visit) {
    const { x0, y0, nx, ny, step, h, fine } = this
    const i1 = Math.min(nx - 1, Math.floor((east - x0) / step))
    const j1 = Math.min(ny - 1, Math.floor((north - y0) / step))
    for (let j = Math.max(0, Math.ceil((south - y0) / step)); j <= j1; j++) for (let i = Math.max(0, Math.ceil((west - x0) / step)); i <= i1; i++) visit(x0 + i * step, y0 + j * step, h[j * nx + i])
    if (!fine) return
    const { parts } = fine
    for (let j = Math.max(0, Math.floor((south - y0) / step)); j <= Math.min(ny - 2, j1); j++) {
      for (let i = Math.max(0, Math.floor((west - x0) / step)); i <= Math.min(nx - 2, i1); i++) {
        const from = fine.at[j * (nx - 1) + i]
        if (from < 0) continue
        for (let v = 0; v <= parts; v++) {
          for (let u = 0; u <= parts; u++) {
            const x = x0 + (i + u / parts) * step
            const y = y0 + (j + v / parts) * step
            if (x >= west && x <= east && y >= south && y <= north) visit(x, y, fine.h[from + v * (parts + 1) + u])
          }
        }
      }
    }
  }

  /** How far a line of sight goes until it meets the ground mesh: from `eye` along `ray`, a
   * vector of length 1, both as (x, y, height). Null where it meets none, and from below. */
  distanceAlong (eye, ray) {
    const { x0, y0, nx, ny, step } = this
    // the part of the line that lies over the mesh
    let from = 0
    let to = Infinity
    for (const [at, by, low, high] of [[eye[0], ray[0], x0, x0 + (nx - 1) * step], [eye[1], ray[1], y0, y0 + (ny - 1) * step]]) {
      if (by === 0 && (at < low || at > high)) return null
      if (by === 0) continue
      from = Math.max(from, Math.min((low - at) / by, (high - at) / by))
      to = Math.min(to, Math.max((low - at) / by, (high - at) / by))
    }
    const over = d => eye[2] + d * ray[2] - this.heightAt(eye[0] + d * ray[0], eye[1] + d * ray[1])
    if (over(from) <= 0) return from > 0 && from < to ? from : null // from outside, the side of the map
    for (let d = from; d < to;) {
      let next = Math.min(to, d + Math.max(step, d / 200))
      if (over(next) > 0) {
        d = next
        continue
      }
      for (let k = 0; k < 12; k++) {
        const middle = (d + next) / 2
        if (over(middle) > 0) d = middle
        else next = middle
      }
      return next
    }
    return null
  }

  /** The height of the terrain file's surface at a point: bilinear in its grid, clamped
   * at its edges. Level roads take this height, not the drawn ground's. */
  surfaceAt (x, y) {
    // `low`: what is left out of every height, so that they fit into half the room (prepare.js `packInts`)
    // `squares`: of a grid cut to where it is read (`cutGrid`) where its squares begin
    const { heights, low = 0, pointsX, pointsY, squares = null, wide = 0 } = this.grid
    const gx = Math.max(0, Math.min((x - this.x0) / this.cell, pointsX - 1))
    const gy = Math.max(0, Math.min((y - this.y0) / this.cell, pointsY - 1))
    const i0 = Math.max(0, Math.min(Math.floor(gx), pointsX - 2))
    const j0 = Math.max(0, Math.min(Math.floor(gy), pointsY - 2))
    const i1 = Math.min(i0 + 1, pointsX - 1)
    const j1 = Math.min(j0 + 1, pointsY - 1)
    const fx = gx - i0
    const fy = gy - j0
    const { unit } = this
    let sw = j0 * pointsX + i0
    let se = j0 * pointsX + i1
    let nw = j1 * pointsX + i0
    let ne = j1 * pointsX + i1
    if (squares) {
      sw = placeIn(squares, wide, i0, j0)
      se = placeIn(squares, wide, i1, j0)
      nw = placeIn(squares, wide, i0, j1)
      ne = placeIn(squares, wide, i1, j1)
    }
    const south = (heights[sw] + low) * unit * (1 - fx) + (heights[se] + low) * unit * fx
    const north = (heights[nw] + low) * unit * (1 - fx) + (heights[ne] + low) * unit * fx
    return south * (1 - fy) + north * fy
  }

  /** The same for a deck that ends above the ground: with the humps and pits the streets do not have (shape.js `evenHumps`), so
   * that it stands where it did. */
  anchorAt (x, y) {
    const { before, unit } = this
    if (!before?.points.length) return this.surfaceAt(x, y)
    const { heights, low = 0, pointsX, pointsY, squares = null, wide = 0 } = this.grid
    const gx = Math.max(0, Math.min((x - this.x0) / this.cell, pointsX - 1))
    const gy = Math.max(0, Math.min((y - this.y0) / this.cell, pointsY - 1))
    const i0 = Math.max(0, Math.min(Math.floor(gx), pointsX - 2))
    const j0 = Math.max(0, Math.min(Math.floor(gy), pointsY - 2))
    const i1 = Math.min(i0 + 1, pointsX - 1)
    const j1 = Math.min(j0 + 1, pointsY - 1)
    const [a, b, c, d] = [[i0, j0], [i1, j0], [i0, j1], [i1, j1]].map(([i, j]) => found(before.points, j * pointsX + i))
    if (a < 0 && b < 0 && c < 0 && d < 0) return this.surfaceAt(x, y)
    const at = (n, i, j) => (n < 0 ? heights[squares ? placeIn(squares, wide, i, j) : j * pointsX + i] + low : before.heights[n]) * unit
    const fx = gx - i0
    const fy = gy - j0
    const south = at(a, i0, j0) * (1 - fx) + at(b, i1, j0) * fx
    const north = at(c, i0, j1) * (1 - fx) + at(d, i1, j1) * fx
    return south * (1 - fy) + north * fy
  }

  /**
   * The ground height at an anchor beyond a cut, given in the file's units less the scene
   * origin: bilinear in the four grid points the terrain holds for its cell (the cell its
   * point falls in, from its whole units), the rule of `surfaceAt`; the drawn file's surface
   * there when the terrain holds no points for it; null when no terrain is baked where it
   * lies (its four sources -1), so that it counts as no anchor.
   */
  anchorHeight (x, y, unit) {
    const per = Math.round(this.cell / unit)
    // (in whole millimetres, for a line that was moved to the middle of its street no longer lies on whole units)
    const mm = unit * 1000
    const ax = Math.round(x * mm) / mm + Math.round(this.origin[0] / unit)
    const ay = Math.round(y * mm) / mm + Math.round(this.origin[1] / unit)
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

  /** The shade of a node of the mesh (`shadeAt` there), worked out when it is first asked for: few are. */
  nodeShade (i, j) {
    const { shades } = this
    const n = j * this.nx + i
    const known = shades[n]
    return known === known ? known : (shades[n] = this.shadeAt(this.x0 + i * this.step, this.y0 + j * this.step))
  }

  /** Where those of the nodes stand that are known, NaN for the others. */
  startShades () {
    // every step of a thread makes a Ground of its own over the same heights
    if (!this.plain) this.shades = SHADES.get(this.h) ?? null
    if (this.shades) return
    this.shades = new Float64Array(this.nx * this.ny).fill(NaN)
    if (!this.plain) SHADES.set(this.h, this.shades)
  }

  /** The drawn ground's shade at a point: its nodes' shades interpolated over the mesh
   * triangle holding the point, as the GPU interpolates the ground's colours. Affine within
   * a triangle, so a flat layer cut along the triangles takes the same shade at a point
   * however its own triangles were laid. */
  meshShadeAt (x, y) {
    if (!this.shades) this.startShades()
    const { nx, ny } = this
    if (nx < 2 || ny < 2) return (nx && ny && this.nodeShade(0, 0)) || 1
    const gx = (x - this.x0) / this.step
    const gy = (y - this.y0) / this.step
    const i = Math.max(0, Math.min(nx - 2, Math.floor(gx)))
    const j = Math.max(0, Math.min(ny - 2, Math.floor(gy)))
    const fx = gx - i
    const fy = gy - j
    const s00 = this.nodeShade(i, j)
    const s11 = this.nodeShade(i + 1, j + 1)
    if (fx >= fy) {
      const s10 = this.nodeShade(i + 1, j)
      return s00 + fx * (s10 - s00) + fy * (s11 - s10)
    }
    const s01 = this.nodeShade(i, j + 1)
    return s00 + fx * (s11 - s01) + fy * (s01 - s00)
  }

  /** The ground mesh: { positions, colours, index, triangles }, coloured `colour`
   * (r, g, b, 0 to 255) times the shade; with `range` ({ i0, i1, j0, j1 }, node indices,
   * both ends included) only those nodes, each where the whole mesh has it, so that two
   * meshes of neighbouring ranges share their border nodes bit for bit; the points of the finer
   * squares come after the nodes; with `kinds` `colour` is a kind (paints.js), and the shade
   * stands beside it. */
  mesh (colour = GROUND_COLOUR, range = null, kinds = false) {
    const { i0, i1, j0, j1 } = range || { i0: 0, i1: this.nx - 1, j0: 0, j1: this.ny - 1 }
    const nx = i1 - i0 + 1
    const ny = j1 - j0 + 1
    const { parts, at, h } = this.fine ?? { parts: 0 }
    const fineAt = (i, j) => (parts ? at[(j0 + j) * (this.nx - 1) + i0 + i] : -1)
    let cut = 0
    if (parts) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) if (fineAt(i, j) >= 0) cut++
    const points = nx * ny + cut * (parts + 1) ** 2
    const positions = new Float32Array(points * 3)
    const colours = new Uint8Array(points * 3)
    const paint = (k, shade) => {
      if (kinds) {
        colours[k] = colour[0]
        colours[k + 1] = shadeByte(shade)
      } else for (let c = 0; c < 3; c++) colours[k + c] = Math.min(255, Math.round(colour[c] * shade))
    }
    for (let j = 0; j < ny; j++) {
      for (let i = 0; i < nx; i++) {
        const k = 3 * (j * nx + i)
        const x = this.x0 + (i0 + i) * this.step
        const y = this.y0 + (j0 + j) * this.step
        positions[k] = x
        positions[k + 1] = this.node(i0 + i, j0 + j)
        positions[k + 2] = -y
        paint(k, this.shadeAt(x, y))
      }
    }
    const index = new Uint32Array(((nx - 1) * (ny - 1) + cut * (parts * parts - 1)) * 6)
    let n = 0
    // the square whose south-west corner is the point a, with `row` points to a row
    const square = (a, row) => {
      index[n++] = a
      index[n++] = a + 1
      index[n++] = a + row + 1
      index[n++] = a
      index[n++] = a + row + 1
      index[n++] = a + row
    }
    let next = nx * ny
    for (let j = 0; j < ny - 1; j++) {
      for (let i = 0; i < nx - 1; i++) {
        const from = fineAt(i, j)
        if (from < 0) {
          square(j * nx + i, nx)
          continue
        }
        for (let v = 0; v <= parts; v++) {
          for (let u = 0; u <= parts; u++) {
            const k = 3 * (next + v * (parts + 1) + u)
            const x = this.x0 + (i0 + i + u / parts) * this.step
            const y = this.y0 + (j0 + j + v / parts) * this.step
            positions[k] = x
            positions[k + 1] = h[from + v * (parts + 1) + u]
            positions[k + 2] = -y
            // as the layers on it take theirs
            paint(k, this.meshShadeAt(x, y))
          }
        }
        for (let v = 0; v < parts; v++) for (let u = 0; u < parts; u++) square(next + v * (parts + 1) + u, parts + 1)
        next += (parts + 1) ** 2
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
  // each tile's sources by its own numbers: only whether a point's terrain is baked (-1 not)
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
export const SUN = (() => {
  const v = [-0.5, -0.35, 1.0]
  const length = Math.hypot(...v)
  return v.map(c => c / length)
})()
export const SHADE_GAIN = 1.2
/** The least and the most a slope is shaded by. */
export const SHADE_MIN = 0.45
export const SHADE_MAX = 1.2
const SHADES = new WeakMap() // heights of a ground -> the shades of its nodes
const shadeByte = shade => Math.round((shade - SHADE_MIN) / (SHADE_MAX - SHADE_MIN) * 255)
export const GROUND_COLOUR = [0xe9, 0xe6, 0xdf]

// Roads and rail on the ground with terrain: drawn level across at the terrain file's
// surface height under their centre line (starting values).
export const LEVEL = {
  spacing: 5, // m, at most between the places along an edge where the ground is looked at
  bend: 0.1, // m, how far the surface or the drawn ground may leave an edge's straight line
  margin: 0.3, // m, added to the drawn ground's rise over a road for its pull
  face: 0.5, // m, the least gap between a road's edge and the drawn ground that gets a face
  lean: 0.08, // m, the least step at a corner of a mouth that is closed; no multiple of the unit of the heights, at which a last bit would decide
  leanFor: 15, // m, for every metre of it, until the street has its own height again
  steep: 5, // m, the least of that: a shorter street keeps its own height
  pathFace: 3, // m, the same for paths, stairs and tracks in the natural and the model look: nobody builds a wall beside them
  // the same for a map drawn light, whose ground is coarser and where a metre is few pixels; the ground goes on
  // under a road, so that no face leaves a hole
  lightBend: 0.5, // m
  lightFace: 1.5, // m, of a road over the ground
  lightCut: 3, // m, of one under it, which is drawn over the ground all the same
  farBend: 1, // m, and
  farFace: 2, // m, for the level that is drawn from afar
  faceShade: 0.8 // cut and fill faces: the ground's colour darkened by this factor
}
export const FACE_COLOUR = GROUND_COLOUR.map(c => Math.round(c * LEVEL.faceShade))

// The places every `spacing` metres at most along an edge, and which of them become points
// of the line: as few as keep both the surface and the drawn ground within `bend` of the
// straight line between two neighbouring ones. Decided from the edge alone, so every
// stretch along the same edge gets the same points. One edge after another is laid out in
// the same lists: x and y, the surface's and the drawn ground's height, and what is kept.
const EDGE = { x: null, y: null, s: null, g: null, kept: null, stack: null, room: 0 }
function edgePoints (x0, y0, x1, y1, ground) {
  const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / LEVEL.spacing - 1e-9))
  if (EDGE.room <= n) {
    const room = EDGE.room = Math.max(64, 2 * n)
    for (const key of ['x', 'y', 's', 'g']) EDGE[key] = new Float64Array(room)
    EDGE.kept = new Uint8Array(room)
    EDGE.stack = new Int32Array(2 * room)
  }
  const { x: xs, y: ys, s, g, kept, stack } = EDGE
  for (let k = 0; k <= n; k++) {
    const x = xs[k] = k === n ? x1 : x0 + k / n * (x1 - x0)
    const y = ys[k] = k === n ? y1 : y0 + k / n * (y1 - y0)
    s[k] = ground.surfaceAt(x, y)
    g[k] = ground.heightAt(x, y)
    kept[k] = 0
  }
  kept[n] = 1
  const bend = ground.bend ?? LEVEL.bend
  let top = 0
  if (n > 1) {
    stack[top++] = 0
    stack[top++] = n
  }
  while (top) {
    const b = stack[--top]
    const a = stack[--top]
    let worst = bend
    let at = 0
    const ds = s[b] - s[a]
    const dg = g[b] - g[a]
    for (let k = a + 1; k < b; k++) {
      const u = (k - a) / (b - a)
      const off = Math.max(Math.abs(s[k] - s[a] - u * ds), Math.abs(g[k] - g[a] - u * dg))
      // one of two as far off, by what the last bits say, is no farther: heights and places are in round numbers, and so is no such difference
      if (off > worst + 1.37e-5) { worst = off; at = k }
    }
    if (at) {
      kept[at] = 1
      stack[top++] = a
      stack[top++] = at
      stack[top++] = at
      stack[top++] = b
    }
  }
  return n
}

/**
 * A road's centre line made level across on the terrain: { xs, ys, hs, pulls, vertexAt }.
 * The line's points (x, y in metres) with points added on the edges where the ground
 * bends; hs, the terrain file's surface height at every point; pulls, how far in metres
 * the point is moved toward the camera: the most the drawn ground rises above the level
 * road across its section (left edge, centre, right edge at `half` metres) there and as far
 * as the neighbouring points, plus the margin; vertexAt, the index of every input point. `rests`: for the
 * first and the last end null or { at, whole }: `at`, the place [x, y] whose surface height it takes, or
 * null: where a road is cut at the edge of another, it lies as high as that one does; `sides`, the places of its
 * left and its right corner, null for the same: where the other climbs, each corner lies as high as that does there, and the
 * road, but for the first `hold` metres that lie under the other, comes to lie level across within some metres; its points then have the heights `left` and `right` too; `whole`: the
 * piece beside it gets no points, so that its edges run straight from its corners; `corners`: where these lie, if farther out than square to the line. `turns`: the miters
 * (segments.js `mitersInto`), until the next line is laid.
 */
export function levelLine (xs, ys, ground, half, rests = null) {
  const px = [xs[0]]
  const py = [ys[0]]
  const hs = [ground.surfaceAt(xs[0], ys[0])]
  const gs = [ground.heightAt(xs[0], ys[0])] // the drawn ground's height at every point
  const vertexAt = [0]
  // the places that became no points, x, y, their fraction of the piece between two points
  // and the drawn ground's height there; per piece, where its own end
  PLACES.length = 0
  const ends = []
  for (let i = 0; i < xs.length - 1; i++) {
    const n = edgePoints(xs[i], ys[i], xs[i + 1], ys[i + 1], ground)
    if ((i === 0 && rests?.[0]?.whole) || (i === xs.length - 2 && rests?.[1]?.whole)) EDGE.kept.fill(0, 0, n)
    let from = 0
    for (let k = 1; k <= n; k++) {
      if (!EDGE.kept[k]) continue
      px.push(EDGE.x[k])
      py.push(EDGE.y[k])
      hs.push(EDGE.s[k])
      gs.push(EDGE.g[k])
      for (let m = from + 1; m < k; m++) {
        PLACES.push2(EDGE.x[m], EDGE.y[m])
        PLACES.push2((m - from) / (k - from), EDGE.g[m])
      }
      ends.push(PLACES.length)
      from = k
    }
    vertexAt.push(px.length - 1)
  }
  if (rests?.[0]?.at) hs[0] = ground.surfaceAt(...rests[0].at)
  if (rests?.[1]?.at) hs[hs.length - 1] = ground.surfaceAt(...rests[1].at)
  const turns = mitersInto(TURNS, px, py)
  // how far the drawn ground, `g` high at the point itself, rises above a height `h`
  const over = (x, y, g, h, ox, oy) => Math.max(0, ground.heightAt(x + ox, y + oy) - h, g - h, ground.heightAt(x - ox, y - oy) - h)
  const count = px.length
  const rise = new Array(count)
  for (let i = 0; i < count; i++) rise[i] = over(px[i], py[i], gs[i], hs[i], turns.x[i] * half, turns.y[i] * half)
  // the corners of an end that goes round a turn lie farther out
  if (rests) for (const end of [0, 1]) for (const [x, y] of rests[end]?.corners ?? []) rise[end * (count - 1)] = Math.max(rise[end * (count - 1)], ground.heightAt(x, y) - hs[end * (count - 1)])
  // of a piece: the most at its ends and between them
  const places = PLACES.list
  const pulls = []
  let before = 0
  for (let i = 0, k = 0; i < count; i++) {
    let along = 0
    if (i < count - 1) {
      const length = Math.hypot(px[i + 1] - px[i], py[i + 1] - py[i]) || 1
      const ox = (py[i + 1] - py[i]) / length * half
      const oy = (px[i] - px[i + 1]) / length * half
      along = Math.max(rise[i], rise[i + 1])
      for (; k < ends[i]; k += 4) along = Math.max(along, over(places[k], places[k + 1], places[k + 3], hs[i] + places[k + 2] * (hs[i + 1] - hs[i]), ox, oy))
    }
    pulls.push(Math.max(rise[i], before, along) + LEVEL.margin)
    before = along
  }
  const line = { xs: px, ys: py, hs, pulls, vertexAt, turns, left: undefined, right: undefined }
  if (rests) {
    for (let end = 0; end < 2; end++) {
      const sides = rests[end]?.sides
      if (sides) leanTo(line, end, ground.surfaceAt(sides[0][0], sides[0][1]), ground.surfaceAt(sides[1][0], sides[1][1]), rests[end].hold ?? 0)
    }
  }
  return line
}

// The two corners of an end lie as high as what it meets, `onLeft` and `onRight`, and so does the way that lies under that, `hold` metres, which has a
// cross-section where it comes out; from there on it goes over to its own height, level across. Where that would be steep only
// the end itself leans, or nothing.
function leanTo (line, end, onLeft, onRight, hold) {
  const { xs, ys, hs, pulls } = line
  const n = xs.length
  const step = end ? -1 : 1
  const at = end ? n - 1 : 0
  // most lie there already
  if (!(hold > 0) && Math.max(Math.abs(onLeft - hs[at]), Math.abs(onRight - hs[at])) < LEVEL.lean) return
  let long = 0
  for (let i = at; i + step >= 0 && i + step < n; i += step) long += Math.hypot(xs[i + step] - xs[i], ys[i + step] - ys[i])
  if (hold > 0.45 * long) return leanTo(line, end, onLeft, onRight, 0)
  // its own height where it comes out
  let i = at
  let s = 0
  let edge = Math.hypot(xs[i + step] - xs[i], ys[i + step] - ys[i])
  while (hold > 0 && s + edge < hold) {
    s += edge
    i += step
    edge = Math.hypot(xs[i + step] - xs[i], ys[i + step] - ys[i])
  }
  const t = hold > 0 ? (hold - s) / (edge || 1) : 0
  const own = hs[i] + (t ? t * (hs[i + step] - hs[i]) : 0)
  const most = Math.max(Math.abs(onLeft - own), Math.abs(onRight - own))
  if (most < LEVEL.lean) return
  if (LEVEL.steep * most > 0.45 * long - hold) {
    if (hold > 0) leanTo(line, end, onLeft, onRight, 0)
    return
  }
  if (hold - s > 0.5 && s + edge - hold > 0.5) {
    const k = end ? i : i + 1 // the number of the new point
    const x = xs[i] + t * (xs[i + step] - xs[i])
    const y = ys[i] + t * (ys[i + step] - ys[i])
    const pull = Math.max(pulls[i], pulls[i + step])
    for (const [list, value] of [[xs, x], [ys, y], [hs, own], [pulls, pull], ...(line.left ? [[line.left, own], [line.right, own]] : [])]) list.splice(k, 0, value)
    line.vertexAt = line.vertexAt.map(v => (v >= k ? v + 1 : v))
    line.turns = null
  }
  line.left ??= hs.slice()
  line.right ??= hs.slice()
  const reach = Math.min(LEVEL.leanFor * most, 0.45 * long - hold)
  for (let i = end ? xs.length - 1 : 0, s = 0; i >= 0 && i < xs.length && s < hold + reach; i += step) {
    const share = Math.min(1, (hold + reach - s) / reach)
    line.left[i] += share * (onLeft - hs[i])
    line.right[i] += share * (onRight - hs[i])
    pulls[i] += share * Math.max(Math.abs(onLeft - hs[i]), Math.abs(onRight - hs[i]))
    if (xs[i + step] !== undefined) s += Math.hypot(xs[i + step] - xs[i], ys[i + step] - ys[i])
  }
}
const TURNS = newMiters()
const PLACES = new Grow(Float64Array, 1024)

// Clip a polygon, `n` points x, y one after the other in `from`, to the half plane
// a·x + b·y + c >= 0, into `to`; returns how many points it has left.
function clip (from, n, to, a, b, c) {
  if (!n) return 0
  let out = 0
  let px = from[0]
  let py = from[1]
  let dp = a * px + b * py + c
  for (let k = 0; k < n; k++) {
    const next = k + 1 < n ? 2 * k + 2 : 0
    const qx = from[next]
    const qy = from[next + 1]
    const dq = a * qx + b * qy + c
    if (dp >= 0) {
      to[out++] = px
      to[out++] = py
    }
    if ((dp >= 0) !== (dq >= 0)) {
      const t = dp / (dp - dq)
      to[out++] = px + t * (qx - px)
      to[out++] = py + t * (qy - py)
    }
    px = qx
    py = qy
    dp = dq
  }
  return out / 2
}

// Twice the area of a polygon as `clip` takes it, with its sign.
function area2 (polygon, n) {
  let s = 0
  for (let k = 0; k < n; k++) {
    const next = k + 1 < n ? 2 * k + 2 : 0
    s += polygon[2 * k] * polygon[next + 1] - polygon[next] * polygon[2 * k + 1]
  }
  return s
}

/**
 * A flat layer's triangles cut along the ground's squares and diagonals, every vertex on
 * the ground's surface. packed: { positions (x, up, -y), colours, index, cls? }. Returns
 * the same shape; each output triangle keeps its input triangle's colour (of its first
 * vertex) and class, and the triangles stay in their input order, but that a ground triangle
 * covered by several of one colour in turn is one. Without `shaded` the
 * colours are left as they are, for a material that lights the ground itself; 'kinds': they are
 * kinds (paints.js), beside which the shade is put. `from` and
 * `to`: only those of its triangles, to be joined with the others (segments.js `joinPacked`).
 */
export function cutToGround (packed, ground, shaded = true, from = 0, to = packed.index.length / 3) {
  const positions = new Grow(Float32Array, 1024)
  const colours = new Grow(Uint8Array, 1024)
  const index = new Grow(Uint32Array, 1024)
  const cls = new Grow(Uint16Array)
  const s = ground.step
  const { x0, y0, nx, ny } = ground
  const lastI = nx - 2
  const lastJ = ny - 2
  const { parts, at } = ground.fine ?? { parts: 1, at: null }
  const fine = s / parts
  let klass = 0
  let red = 0
  let green = 0
  let blue = 0
  const vertex = (x, y) => {
    positions.push3(x, ground.heightAt(x, y), -y)
    // flat layers are drawn unlit: the slope's shade is baked into their colour, the
    // drawn ground's own at the point, so that it does not depend on how the layer's
    // triangles were laid (a polygon in pieces is shaded as the whole polygon)
    const shade = shaded ? ground.meshShadeAt(x, y) : 1
    if (shaded === 'kinds') {
      colours.push3(red, shadeByte(shade), blue)
      return positions.length / 3 - 1
    }
    colours.push3(Math.min(255, Math.round(red * shade)), Math.min(255, Math.round(green * shade)), Math.min(255, Math.round(blue * shade)))
    return positions.length / 3 - 1
  }
  // The triangles of one colour and class one after another: a ground triangle that they cover
  // together is drawn whole, however the layer's own triangles divide it. They are cut twice,
  // first to know how much of every ground triangle they cover and then to be written: the
  // pieces of a whole forest take more memory than cutting them again takes time.
  const covered = new Kept() // ground triangle -> how much of it is covered; DRAWN: drawn whole
  const DRAWN = -1
  const nodes = new Kept(-1) // node of the ground -> its vertex
  // node (u, v) of the finer ones of a square, or with `from` below 0 of the mesh itself
  const node = (i, j, from, u, v) => {
    const n = nodes.at(from < 0 ? (j + v) * nx + i + u : nx * ny + from + v * (parts + 1) + u)
    if (nodes.values[n] < 0) nodes.values[n] = from < 0 ? vertex(x0 + (i + u) * s, y0 + (j + v) * s) : vertex(x0 + (i + u / parts) * s, y0 + (j + v / parts) * s)
    return nodes.values[n]
  }
  // the pieces of a triangle one after another: the piece itself and a spare
  let piece = new Float64Array(64)
  let spare = new Float64Array(64)
  const corners = new Float64Array(6)
  const half = new Float64Array(64)
  const parted = new Float64Array(64)
  const parting = new Float64Array(64)
  const cut = (n, a, b, c) => {
    n = clip(piece, n, spare, a, b, c)
    const kept = spare
    spare = piece
    piece = kept
    return n
  }
  const cutTriangle = (t, write) => {
    for (let k = 0; k < 3; k++) {
      const v = packed.index[3 * t + k]
      corners[2 * k] = packed.positions[3 * v]
      corners[2 * k + 1] = -packed.positions[3 * v + 2]
    }
    const xLow = Math.min(corners[0], corners[2], corners[4])
    const xHigh = Math.max(corners[0], corners[2], corners[4])
    const yLow = Math.min(corners[1], corners[3], corners[5])
    const yHigh = Math.max(corners[1], corners[3], corners[5])
    const i0 = Math.max(0, Math.min(lastI, Math.floor((xLow - x0) / s)))
    const i1 = Math.max(0, Math.min(lastI, Math.floor((xHigh - x0) / s)))
    const j0 = Math.max(0, Math.min(lastJ, Math.floor((yLow - y0) / s)))
    const j1 = Math.max(0, Math.min(lastJ, Math.floor((yHigh - y0) / s)))
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        let n = 3
        for (let k = 0; k < 6; k++) piece[k] = corners[k]
        // the square's sides; at the mesh's edges the side is left open, so nothing is lost. A side that the
        // whole triangle lies within cuts nothing, and most triangles lie in one square
        const west = x0 + i * s
        const south = y0 + j * s
        if (i > 0 && !(xLow - west >= 0)) n = cut(n, 1, 0, -west)
        if (i < lastI && !(-xHigh + (west + s) >= 0)) n = cut(n, -1, 0, west + s)
        if (j > 0 && !(yLow - south >= 0)) n = cut(n, 0, 1, -south)
        if (j < lastJ && !(-yHigh + (south + s) >= 0)) n = cut(n, 0, -1, south + s)
        if (n < 3) continue
        const from = at ? at[j * (nx - 1) + i] : -1
        if (from < 0) {
          inSquare(n, piece, i, j, -1, 0, 0, west, south, 2 * (j * nx + i), s * s, write)
          continue
        }
        // the finer squares of this one that the piece meets, each cut out of it
        let low = Infinity
        let high = -Infinity
        let left = Infinity
        let right = -Infinity
        for (let k = 0; k < n; k++) {
          left = Math.min(left, piece[2 * k])
          right = Math.max(right, piece[2 * k])
          low = Math.min(low, piece[2 * k + 1])
          high = Math.max(high, piece[2 * k + 1])
        }
        const within = v => Math.max(0, Math.min(parts - 1, Math.floor(v / fine)))
        const u0 = within(left - west)
        const u1 = within(right - west)
        const v0 = within(low - south)
        const v1 = within(high - south)
        for (let v = v0; v <= v1; v++) {
          for (let u = u0; u <= u1; u++) {
            let m = n
            const w = west + u * fine
            const o = south + v * fine
            let part = piece
            let other = parted
            const cutPart = (a, b, c) => {
              m = clip(part, m, other, a, b, c)
              ;[part, other] = [other, part === piece ? parting : part]
            }
            if (u > u0) cutPart(1, 0, -w)
            if (u < u1) cutPart(-1, 0, w + fine)
            if (v > v0) cutPart(0, 1, -o)
            if (v < v1) cutPart(0, -1, o + fine)
            if (m < 3) continue
            // counted after the squares of the mesh
            inSquare(m, part, i, j, from, u, v, w, o, 2 * (nx * ny + from + v * (parts + 1) + u), fine * fine, write)
          }
        }
      }
    }
  }
  // What a piece covers of the two ground triangles of a square, which its diagonal x - west = y - south parts. `key`: the number
  // of the first of them, `whole`: twice the area of one.
  const inSquare = (n, piece, i, j, from, u, v, west, south, key, whole, write) => {
    for (let sign = 1; sign >= -1; sign -= 2) {
      const m = clip(piece, n, half, sign, -sign, sign * (south - west))
      const area = m < 3 ? 0 : Math.abs(area2(half, m))
      if (area < 1e-9) continue
      const place = covered.at(key + (sign < 0 ? 1 : 0))
      if (write) writePiece(i, j, from, u, v, sign, m, place, whole)
      else covered.values[place] += area
    }
  }
  const writePiece = (i, j, from, u, v, sign, m, place, whole) => {
    const much = covered.values[place]
    if (much === DRAWN) return
    if (Math.abs(much - whole) <= 1e-7 * whole) {
      covered.values[place] = DRAWN
      const a = node(i, j, from, u, v)
      const b = sign < 0 ? node(i, j, from, u + 1, v + 1) : node(i, j, from, u + 1, v)
      index.push3(a, b, sign < 0 ? node(i, j, from, u, v + 1) : node(i, j, from, u + 1, v + 1))
      cls.push(klass)
      return
    }
    const base = positions.length / 3
    for (let k = 0; k < m; k++) vertex(half[2 * k], half[2 * k + 1])
    for (let k = 1; k < m - 1; k++) {
      index.push3(base, base + k, base + k + 1)
      cls.push(klass)
    }
  }
  const kindOf = t => (packed.cls ? packed.cls[t] : 0)
  for (let t = from; t < to;) {
    const first = 3 * packed.index[3 * t]
    red = packed.colours[first]
    green = packed.colours[first + 1]
    blue = packed.colours[first + 2]
    klass = kindOf(t)
    let end = t
    for (; end < to && kindOf(end) === klass; end++) {
      const own = 3 * packed.index[3 * end]
      if (packed.colours[own] !== red || packed.colours[own + 1] !== green || packed.colours[own + 2] !== blue) break
      cutTriangle(end, false)
    }
    for (; t < end; t++) cutTriangle(t, true)
    covered.clear()
    nodes.clear()
  }
  const triangles = index.length / 3
  return weld({ positions: positions.take(), colours: colours.take(), index: index.take(), cls: cls.take(), triangles })
}

// The place of a number in a sorted list, or -1.
function found (list, k) {
  let low = 0
  let high = list.length
  while (low < high) {
    const middle = (low + high) >> 1
    if (list[middle] < k) low = middle + 1
    else high = middle
  }
  return list[low] === k ? low : -1
}

// Where a point of such a grid lies in its heights.
function placeIn (squares, wide, i, j) {
  const at = squares[Math.floor(j / SQUARE) * wide + Math.floor(i / SQUARE)]
  if (at < 0) throw new Error(`the terrain at ${i}, ${j} was not given to this part of the roads`)
  return at + j % SQUARE * SQUARE + i % SQUARE
}
// A grid cut to where it is read holds squares of so many points each way (a power of two).
const SQUARE = 32
const REACH = SQUARE / 2 + 3
/** The part of a ground's grid that the lines of a road or rail layer are laid by, as a grid for
 * `Ground.of`: the squares of it under its lines and under the anchors its file holds beyond its cut
 * ends, one after another in `heights`, and in `squares` where each begins, -1 for one that is left out. */
export function cutGrid (ground, layer, unit) {
  const { heights, low = 0, pointsX, pointsY } = ground.grid
  const wide = Math.ceil(pointsX / SQUARE)
  const squares = new Int32Array(wide * Math.ceil(pointsY / SQUARE)).fill(-1)
  let count = 0
  const scale = unit / ground.cell
  const left = ground.x0 / ground.cell
  const top = ground.y0 / ground.cell
  const place = (v, points) => Math.floor(Math.max(0, Math.min(v, points - 1)) / SQUARE)
  // while a place lies between these, the squares around it are those marked last
  let x0 = Infinity
  let x1 = -Infinity
  let y0 = Infinity
  let y1 = -Infinity
  // The squares around a place, as far as half a square and some points: of an edge no longer than a square
  // every point lies as near to one of its ends.
  const see = (x, y) => {
    const gx = x * scale - left
    const gy = y * scale - top
    if (gx >= x0 && gx < x1 && gy >= y0 && gy < y1) return
    const i0 = place(gx - REACH, pointsX)
    const i1 = place(gx + REACH, pointsX)
    const j0 = place(gy - REACH, pointsY)
    const j1 = place(gy + REACH, pointsY)
    x0 = Math.max(i0 * SQUARE + REACH, i1 * SQUARE - REACH)
    x1 = Math.min(i0 * SQUARE + SQUARE + REACH, i1 * SQUARE + SQUARE - REACH)
    y0 = Math.max(j0 * SQUARE + REACH, j1 * SQUARE - REACH)
    y1 = Math.min(j0 * SQUARE + SQUARE + REACH, j1 * SQUARE + SQUARE - REACH)
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) if (squares[j * wide + i] < 0) squares[j * wide + i] = SQUARE * SQUARE * count++
  }
  const long = SQUARE / scale
  const { x, y, roles, vertexOffsets } = layer
  for (let v = 0; v < x.length; v++) see(x[v], y[v])
  for (let p = 0; p < roles.length; p++) {
    const a = vertexOffsets[p]
    const b = vertexOffsets[p + 1] - 1
    for (let v = a; v < b; v++) {
      const dx = x[v + 1] - x[v]
      const dy = y[v + 1] - y[v]
      if (dx < long && dx > -long && dy < long && dy > -long) continue
      const pieces = Math.ceil(Math.max(Math.abs(dx), Math.abs(dy)) / long)
      for (let k = 1; k < pieces; k++) see(x[v] + dx * k / pieces, y[v] + dy * k / pieces)
    }
    if (layer.anchorStart?.[p]) see(x[a] + layer.anchorStart[p][1], y[a] + layer.anchorStart[p][2])
    if (layer.anchorEnd?.[p]) see(x[b] + layer.anchorEnd[p][1], y[b] + layer.anchorEnd[p][2])
  }
  const out = new heights.constructor(SQUARE * SQUARE * count)
  squares.forEach((at, s) => {
    if (at < 0) return
    const i0 = s % wide * SQUARE
    const j0 = Math.floor(s / wide) * SQUARE
    const i1 = Math.min(i0 + SQUARE, pointsX)
    const j1 = Math.min(j0 + SQUARE, pointsY)
    // number by number: a view of each row would be an object for 32 of them
    for (let j = j0; j < j1; j++) for (let i = i0, from = j * pointsX + i0, to = at + (j - j0) * SQUARE; i < i1; i++) out[to++] = heights[from++]
  })
  return { heights: out, low, squares, wide }
}

/** Every vertex lifted by the ground's height under it (walls standing on the ground). */
export function liftToGround (packed, ground) {
  const positions = new Float32Array(packed.positions)
  for (let v = 0; v < positions.length; v += 3) {
    positions[v + 1] += ground.heightAt(positions[v], -positions[v + 2])
  }
  return { ...packed, positions }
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

const FOOT_OVER_M = 0.1 // so high over the land lies a deck beside its foot at least, if the file has it that high
const STOREYS_M = 15 // m, ways of a bridge whose own grounds lie farther apart are two storeys of it
/**
 * The bases (m) of the vertices of walks that lie on the deck of a road, and of the ways of a bridge that go by its longest
 * (`rides` of road-room.js), whose ground is that one's, and of the decks that have one ground (`decks`: vertex -> metres,
 * deck-ground.js): { vertices, bases }, the vertices in their order. By itself a walk would stand on its own two ends, and
 * off its bridge where the banks are not level.
 */
export function carriedBases (layer, unit, ground, decks = new Map()) {
  let known = { ...layer, carried: decks }
  let roads = new Map()
  const baseAt = (f, before, on) => {
    if (!roads.has(f)) roads.set(f, segmentBases(known, f, unit, ground))
    const base = roads.get(f)
    const v = before - layer.vertexOffsets[layer.partOffsets[f]]
    return on ? base[v] + on * (base[v + 1] - base[v]) : base[v]
  }
  // first the ways that ride another way of their bridge, on which the walks then ride
  const isWalk = f => segmentStyle(layer.kind[f], layer.columns.class?.[f]).light
  const owners = [...(layer.rides ?? [])]
  const carried = new Map(decks)
  let f = 0
  const ownerOf = vertex => {
    while (layer.vertexOffsets[layer.partOffsets[f + 1]] <= vertex) f++
    return f
  }
  const walks = owners.map(([vertex]) => isWalk(ownerOf(vertex)))
  f = 0
  owners.forEach(([vertex, ride], k) => {
    if (walks[k] || decks.has(vertex)) return
    const own = baseAt(ownerOf(vertex), vertex, 0)
    const other = baseAt(...ride)
    // farther apart they are two storeys of a bridge
    carried.set(vertex, Math.abs(own - other) > STOREYS_M ? own : other)
  })
  if (carried.size) [known, roads] = [{ ...layer, carried }, new Map()]
  const all = new Map(carried)
  owners.forEach(([vertex, ride], k) => {
    // a walk goes with its road, also where both have one ground with others
    if (walks[k] && (!decks.has(vertex) || decks.has(ride[1]))) all.set(vertex, baseAt(...ride))
  })
  const vertices = Uint32Array.from(all.keys()).sort()
  return { vertices, bases: Float64Array.from(vertices, v => all.get(v)) }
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
 * (`surfaceAt`), the one level roads take. `held`: vertices of the feature whose base is known, vertex ->
 * metres, because they lie on another line off the ground (joints.js); they are anchors too, and so are those
 * of `layer.carried` (`carriedBases`). From its foot on a line stays on the ground up to where that falls away.
 */
export function segmentBases (layer, f, unit, ground, held = null) {
  const v0 = layer.vertexOffsets[layer.partOffsets[f]]
  const n = layer.vertexOffsets[layer.partOffsets[f + 1]] - v0
  // a walk on the deck of a road stands on the ground the road stands on there
  if (layer.carried?.size && layer.columns.zs && lengthOf(layer.columns.zs, f)) {
    const own = new Map()
    for (let v = 0; v < n; v++) if (layer.carried.has(v0 + v)) own.set(v, layer.carried.get(v0 + v))
    if (own.size) held = held ? new Map([...own, ...held]) : own
  }
  const zs = layer.columns.zs ? listOf(layer.columns.zs, f) : null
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
    // where a way on the ground ends or begins it lies at the height of that, else above it at what the terrain has
    const lies = e => e >= a && e < b - 1 && !tunnel(e) && (flat || (Number(zs[e]) === 0 && Number(zs[e + 1]) === 0))
    const groundOf = v => (lies(v - 1) || lies(v) ? ground.surfaceAt : ground.anchorAt ?? ground.surfaceAt).call(ground, layer.x[v0 + v] * unit, layer.y[v0 + v] * unit)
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
    for (const k of rule) anchors.push({ at: along[k], h: held?.get(a + k) ?? groundOf(a + k), v: a + k })
    if (held) for (const [v, h] of held) if (v >= a && v < b && !rule.includes(v - a)) anchors.push({ at: along[v - a], h, v })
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
    // What rises from the ground does not dip into it before that falls away: where the way to the next anchor leads down a
    // bank, the street would end in the land on top of it.
    if (flat) continue
    for (const [from, dir] of [[a, 1], [b - 1, -1]]) {
      let on = false
      for (let v = from; v >= a && v < b; v += dir) {
        const z = Number(zs[v]) / 10
        if (z === 0) { on = true; continue }
        if (!on) continue
        const least = ground.surfaceAt(layer.x[v0 + v] * unit, layer.y[v0 + v] * unit) + Math.min(z, FOOT_OVER_M) - z
        on = z > 0 && !tunnel(Math.min(v, v - dir)) && !held?.has(v) && least > out[v] + 0.05
        if (on) out[v] = least
      }
    }
  }
  return out
}
