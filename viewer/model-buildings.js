// The buildings of the "model" look (?style=model) as blocks a model maker cuts: every wall
// carries the coordinates its row of openings is cut by, every roof its distance from the
// edges its parapet stands on. No shape is added: the vertices lie where the outline and the
// heights put them. Pure functions over the reader's arrays, tested under Node.

import { ShapeUtils, Vector2 } from './vendor/three/three.module.js'
import { polygonsOf } from './mesh.js'
import { mix32 } from './green.js'

/**
 * How the walls of a kind of building are cut, in metres and shares: the width of a bay, the
 * height of a storey and of the ground floor, the share of the bay an opening takes, from
 * where to where it reaches in its storey, and the share it takes on the ground floor.
 */
export const CUTS = [
  { name: 'blank', bay: 0, storey: 4, ground: 4, wide: 0, from: 0, to: 0, shop: 0 },
  { name: 'house', bay: 3.4, storey: 2.9, ground: 3, wide: 0.36, from: 0.32, to: 0.78, shop: 0.42 },
  { name: 'flats', bay: 3.6, storey: 3, ground: 3.6, wide: 0.56, from: 0.24, to: 0.78, shop: 0.66 },
  { name: 'ribbon', bay: 4.2, storey: 3.7, ground: 5, wide: 0.86, from: 0.34, to: 0.82, shop: 0.8 },
  { name: 'frame', bay: 5, storey: 4, ground: 5.6, wide: 0.74, from: 0.2, to: 0.84, shop: 0.82 },
  { name: 'civic', bay: 4.6, storey: 4.4, ground: 5, wide: 0.4, from: 0.2, to: 0.84, shop: 0.46 },
  { name: 'hall', bay: 7.5, storey: 6, ground: 5, wide: 0.74, from: 0.56, to: 0.84, shop: 0.5 },
  // the towers take a larger scale, some storeys to an opening
  { name: 'piers', bay: 4.4, storey: 14.4, ground: 8, wide: 0.56, from: 0.05, to: 0.93, shop: 0.7 },
  { name: 'bands', bay: 11, storey: 6, ground: 8, wide: 0.93, from: 0.3, to: 0.84, shop: 0.86 },
  { name: 'grid', bay: 6.4, storey: 7.6, ground: 8, wide: 0.7, from: 0.16, to: 0.86, shop: 0.8 }
]
const CUT = Object.fromEntries(CUTS.map((c, i) => [c.name, i]))

/** The cut of a building by the use the data gives it, or by its height and size. */
export function cutOf (kind, height, area, seed) {
  if (height < 2.6 || area < 14 || kind === 8 || kind === 5) return CUT.blank
  if (height > 45) return [CUT.piers, CUT.bands, CUT.grid, CUT.frame][seed & 3]
  if (kind === 3 || kind === 6 || kind === 7) return CUT.hall
  if (kind === 4) return CUT.civic
  if (kind === 2 || height > 26 || area > 900) return height < 9 && area > 1500 ? CUT.hall : [CUT.ribbon, CUT.frame, CUT.flats, CUT.civic][seed & 3]
  if (height < 11 && area < 260) return CUT.house
  return [CUT.flats, CUT.flats, CUT.house, CUT.frame][seed & 3]
}

// Steps of the numbers kept per vertex: of a bay, and of a metre on a roof.
export const BAY_STEPS = 32
export const EDGE_STEPS = 16
const FAR = 65535
// What a roof is given besides its parapet; from 16, so that a roof is told from a wall.
export const ROOF = { plain: 16, low: 17, panels: 18, plant: 19, seams: 20 }
// A bend of less than this goes on in the same wall (the cosine).
const STRAIGHT = Math.cos(25 * Math.PI / 180)

/** The bay coordinate at each vertex of a ring of points and at its end: whole at every
 * corner, so that a row of openings always sits evenly between two of them. Returns the
 * vertex to begin at (a corner) and the values from there, one more than the points. */
export function ringBays (ring, bay) {
  const n = ring.length
  const x = new Float64Array(n)
  const y = new Float64Array(n)
  const long = new Float64Array(n)
  for (let i = 0; i < n; i++) {
    const a = ring[i]
    const b = ring[i + 1 < n ? i + 1 : 0]
    x[i] = b.x - a.x
    y[i] = b.y - a.y
    long[i] = Math.hypot(x[i], y[i])
  }
  const corner = i => {
    const a = (i + n - 1) % n
    const b = i % n
    return !(x[a] * x[b] + y[a] * y[b] > STRAIGHT * long[a] * long[b])
  }
  let from = 0
  while (from < n && !corner(from)) from++
  from %= n
  if (!bay) return { from, at: new Array(n + 1).fill(0) }
  const at = [0]
  for (let i = 0; i < n;) {
    let end = i
    let length = 0
    do length += long[(from + end++) % n]; while (end < n && !corner(from + end))
    const start = at[i]
    const count = Math.round(length / bay)
    let run = 0
    for (; i < end; i++) {
      run += long[(from + i) % n]
      at.push(i + 1 === end ? start + count : start + count * run / length)
    }
  }
  return { from, at }
}

/**
 * Geometry arrays for the given features of a building layer. `unit` is metres per file
 * unit; `bases`, with terrain, the height each feature stands at; `paint` (feature ->
 * { wall, roof, kind, area }) its colours. Returns { positions, colours, rises, index,
 * triangles }. Four colour bytes: the fourth holds, on a wall, its cut; on a roof, what it
 * carries and, in the upper three bits, its height (1.6 m times the square). Four numbers `rises`:
 * on a wall the height above the base and below the roof in decimetres, the bay coordinate
 * and a number of the building's own; on a roof the distances from the edges around.
 */
export function modelBuildings (layer, features, unit, bases, paint) {
  // room for the most that these outlines can take: two corners per point of a wall and one more
  // pair, three per triangle of a roof
  let points = 0
  let parts = 0
  for (const f of features) {
    const [a, b] = [layer.partOffsets[f], layer.partOffsets[f + 1]]
    parts += b - a
    points += layer.vertexOffsets[b] - layer.vertexOffsets[a]
  }
  const room = 5 * points + 8 * parts
  const positions = new Float32Array(3 * room)
  const colours = new Uint8Array(4 * room)
  const rises = new Uint16Array(4 * room)
  const index = new Uint32Array(9 * points + 6 * parts)
  let next = 0
  let used = 0
  const vertex = (x, y, z, c, code, a, b, d, e) => {
    const p = 3 * next
    const q = 4 * next
    positions[p] = x
    positions[p + 1] = y
    positions[p + 2] = z
    colours[q] = c[0]
    colours[q + 1] = c[1]
    colours[q + 2] = c[2]
    colours[q + 3] = code
    rises[q] = a
    rises[q + 1] = b
    rises[q + 2] = d
    rises[q + 3] = e
    return next++
  }
  const face = (a, b, c) => {
    index[used] = a
    index[used + 1] = b
    index[used + 2] = c
    used += 3
  }
  for (const f of features) {
    // with terrain, a building stands at its base: the lowest ground under its vertices
    const base = bases ? bases[f] : 0
    const height = layer.columns.height_dm ? layer.columns.height_dm[f] / 10 : 10
    const above = layer.columns.min_height_dm ? Math.min(layer.columns.min_height_dm[f] / 10, height) : 0
    const { wall, roof, seed, kind, area, narrow } = paint(f)
    const cut = narrow ? CUT.blank : cutOf(kind, height, area, seed)
    const high = Math.min(7, Math.ceil(Math.sqrt(height / 1.6))) << 5
    const dm = v => Math.round(v * 10)
    for (const polygon of polygonsOf(layer, f)) {
      const shape = []
      for (const part of [polygon.outer, ...polygon.holes]) {
        const ring = []
        for (let v = layer.vertexOffsets[part]; v < layer.vertexOffsets[part + 1]; v++) ring.push(new Vector2(layer.x[v] * unit, layer.y[v] * unit))
        const n = ring.length
        const { from, at } = ringBays(ring, CUTS[cut].bay)
        // the ring closes on its first vertices again where no openings are counted along it
        const last = at[n] ? n + 1 : n
        const first = next
        for (let i = 0; i < last; i++) {
          const p = ring[(from + i) % n]
          const bay = Math.min(FAR, Math.round(at[i] * BAY_STEPS))
          vertex(p.x, base + above, -p.y, wall, cut, dm(above), dm(height - above), bay, seed & FAR)
          vertex(p.x, base + height, -p.y, wall, cut, dm(height), 0, bay, seed & FAR)
        }
        for (let i = 0; i < n; i++) {
          const b0 = first + 2 * i
          const b1 = first + 2 * ((i + 1) % last)
          face(b0, b1, b1 + 1)
          face(b0, b1 + 1, b0 + 1)
        }
        shape.push(ring)
      }
      roofOf(shape, vertex, face, base + height, roof, high, { height, area, seed, narrow })
    }
  }
  return {
    positions: positions.slice(0, 3 * next),
    colours: colours.slice(0, 4 * next),
    rises: rises.slice(0, 4 * next),
    index: index.slice(0, used),
    triangles: used / 3
  }
}

// The roof of one polygon: the distances of every corner of its triangles from the edges
// that bound them there, so that a point inside knows how far it is from the parapet.
function roofOf (shape, vertex, face, top, paint, high, { height, area, seed, narrow }) {
  const points = shape.flat()
  const before = []
  const after = []
  let start = 0
  for (const ring of shape) {
    ring.forEach((_, i) => {
      before.push(start + (i + ring.length - 1) % ring.length)
      after.push(start + (i + 1) % ring.length)
    })
    start += ring.length
  }
  const long = points.map((p, i) => Math.hypot(points[after[i]].x - p.x, points[after[i]].y - p.y))
  // the metres of point p to the left of the edge that starts at point a
  const away = (a, p) => {
    const from = points[a]
    const to = points[after[a]]
    return long[a] ? ((to.x - from.x) * (p.y - from.y) - (to.y - from.y) * (p.x - from.x)) / long[a] : 0
  }
  const steps = metres => Math.max(0, Math.min(FAR - 1, Math.round(metres * EDGE_STEPS)))
  const convex = i => away(before[i], points[after[i]]) > 0
  const large = area > 320 && !narrow
  if (points.length === 4 && points.every((_, i) => convex(i))) {
    const code = narrow || height < 2.6 ? ROOF.plain : large ? ((seed >>> 4 & 3) && height > 9 ? ROOF.plant : ROOF.panels) : ROOF.low
    const a = points.map(p => vertex(p.x, top, -p.y, paint, high | code, steps(away(0, p)), steps(away(1, p)), steps(away(2, p)), steps(away(3, p))))
    face(a[0], a[1], a[2])
    face(a[0], a[2], a[3])
    return
  }
  const code = narrow || height < 2.6 ? ROOF.plain : large ? ROOF.seams : ROOF.low
  // the panels of a large roof run along its longest edge
  let along = 0
  for (let i = 1; large && i < shape[0].length; i++) if (points[i].distanceTo(points[after[i]]) > points[along].distanceTo(points[after[along]])) along = i
  let least = Infinity
  if (large) for (const p of points) least = Math.min(least, away(along, p))
  const room = large ? 3 : 4
  const corners = [0, 0, 0]
  const far = [0, 0, 0, 0]
  for (const triangle of ShapeUtils.triangulateShape(shape[0], shape.slice(1))) {
    const edges = []
    for (let k = 0; k < 3; k++) if (after[triangle[k]] === triangle[(k + 1) % 3]) edges.push(triangle[k])
    for (const i of triangle) if (convex(i)) for (const e of [before[i], i]) if (edges.length < room && !edges.includes(e)) edges.push(e)
    for (let c = 0; c < 3; c++) {
      const p = points[triangle[c]]
      for (let k = 0; k < 4; k++) far[k] = k < edges.length ? steps(away(edges[k], p)) : FAR
      if (large) far[3] = steps(away(along, p) - least)
      corners[c] = vertex(p.x, top, -p.y, paint, high | code, far[0], far[1], far[2], far[3])
    }
    face(corners[0], corners[1], corners[2])
  }
}

/** The number a building's own choices are drawn from, by where it stands. */
export const seedAt = (x, y) => mix32((Math.imul(x, 40503) ^ Math.imul(y, 73856093)) >>> 0)
