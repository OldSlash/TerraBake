// Building meshes from a layer of the city file: walls from the lower height to the height
// for every ring edge, and flat roofs with their holes, in the form of blocks.js.
// No normals: the material shades each face flat from screen-space derivatives. Pure
// functions over the reader's arrays, so they are tested under Node.

import { free } from './free.js'
import { Grow } from './grow.js'
import { trianglesOf } from './triangles.js'
import { DETAILS, FACTS, STRAIGHT, Shapes, ringStart } from './blocks.js'
import { Skyline } from './skyline.js'

export const SOURCE_COLOURS = {
  0: [150, 150, 150], // unknown
  1: [52, 120, 214], // measured
  2: [60, 170, 90], // floors
  3: [240, 170, 40], // class default
  4: [215, 60, 60] // fallback
}

/** How the houses of the plain look are painted (blocks.js `paintHouses`): the higher the lighter, or by
 * where their height comes from. */
export function plainHouses (mode = 'default') {
  if (mode === 'height-source') {
    const colours = Array.from({ length: 8 }, (_, k) => SOURCE_COLOURS[k] || SOURCE_COLOURS[0])
    return { key: 'plain by source', bays: null, lists: { colours: colours.flat() }, house: `uniform vec3 colours[8];
uvec2 houseLook(ivec2 at, uint height, uint flags) {
  vec3 colour = colours[flags >> ${FACTS.source} & 7u];
  return uvec2(blockBytes(colour, 0u), blockBytes(colour + 25., 0u));
}` }
  }
  return { key: 'plain', bays: null, house: `uvec2 houseLook(ivec2 at, uint height, uint flags) {
  float t = min(float(height) / 1500., 1.);
  return uvec2(blockBytes(mix(vec3(176., 168., 155.), vec3(228., 224., 215.), t), 0u), blockBytes(mix(vec3(205., 198., 186.), vec3(246., 243., 236.), t), 0u));
}` }
}

// Polygons of a feature: each outer ring with the holes that follow it, as part indices.
export function polygonsOf (layer, feature) {
  const polygons = []
  for (let p = layer.partOffsets[feature]; p < layer.partOffsets[feature + 1]; p++) {
    if (layer.roles[p] === 1 && polygons.length) polygons[polygons.length - 1].holes.push(p)
    else polygons.push({ outer: p, holes: [] })
  }
  return polygons
}

/** The heights of a building over its base in decimetres: [foot, top]; 10 m without a height. */
export function heightsOf (layer, feature) {
  const top = layer.columns.height_dm ? layer.columns.height_dm[feature] : 100
  return [layer.columns.min_height_dm ? Math.min(layer.columns.min_height_dm[feature], top) : 0, top]
}

/** The outlines of a polygon as points in metres, and the number of each in blocks (`ring`: of
 * the ring that begins at `first` with n points). */
export function outlines (layer, { outer, holes }, unit, ring) {
  const shape = []
  const numbers = []
  for (const part of [outer, ...holes]) {
    const first = layer.vertexOffsets[part]
    const n = layer.vertexOffsets[part + 1] - first
    const points = []
    for (let v = first; v < first + n; v++) points.push({ x: layer.x[v] * unit, y: layer.y[v] * unit })
    shape.push(points)
    for (const at of ring(first, n, points)) numbers.push(at)
  }
  return { shape, numbers }
}

// The square metres (doubled, in square units) that the ring of a part encloses, by its sign.
function doubleArea (layer, part) {
  const { x, y, vertexOffsets } = layer
  const [from, to] = [vertexOffsets[part], vertexOffsets[part + 1]]
  let sum = 0
  for (let v = from; v < to; v++) {
    const n = v + 1 < to ? v + 1 : from
    // from the first corner, so that nothing is lost far from the origin
    sum += (x[v] - x[from]) * (y[n] - y[from]) - (x[n] - x[from]) * (y[v] - y[from])
  }
  return sum
}

/** What is known of a building for all looks (blocks.js FACTS). `isWet(x, y)`: whether a place in
 * metres lies in the water, asked for towers alone. */
export function factsOf (layer, f, unit, origin = [0, 0], isWet = null) {
  const [foot, top] = heightsOf(layer, f)
  const { x, y, vertexOffsets, partOffsets } = layer
  const [from, to] = [vertexOffsets[partOffsets[f]], vertexOffsets[partOffsets[f] + 1]]
  let all = 0
  for (const { outer } of polygonsOf(layer, f)) all += Math.abs(doubleArea(layer, outer)) / 2 * unit * unit
  const area = Math.abs(doubleArea(layer, partOffsets[f])) / 2 * unit ** 2
  let reach = 0
  for (let v = from + 1; v < to; v++) reach = Math.max(reach, Math.hypot(x[v] - x[from], y[v] - y[from]))
  const size = reach * unit
  const height = top / 10
  const over = (value, bounds) => bounds.reduce((n, over) => n + (over ? 1 : 0), 0)
  let wet = false
  if (isWet && height > 12 && area < 160) {
    let [mx, my] = [0, 0]
    for (let v = from; v < to; v++) { mx += x[v]; my += y[v] }
    wet = isWet(mx / (to - from) * unit, my / (to - from) * unit)
  }
  const flags = ((layer.kind?.[f] ?? 0) & 15) << FACTS.kind |
    ((layer.columns.height_source?.[f] ?? 0) & 7) << FACTS.source |
    Number(height > 4 * Math.sqrt(all)) << FACTS.slim |
    over(all, [all >= 90, all >= 260, all > 2200]) << FACTS.natural |
    over(area, [area >= 14, area >= 160, area >= 260, area > 320, area > 900, area > 1500]) << FACTS.model |
    Number(area < size * size * 0.06) << FACTS.long |
    Number(size > 34) << FACTS.wide |
    Number(size > 60) << FACTS.wider |
    Number(wet) << FACTS.wet
  return [x[from] + origin[0], y[from] + origin[1], (top | foot << 16) >>> 0, flags]
}

/** The way the longest edge of a ring runs and the rectangle around the ring along it. */
export function alongLongestEdge (ring) {
  let best = -1
  let ux = 1
  let uy = 0
  for (let i = 0; i < ring.length; i++) {
    const p = ring[i]
    const q = ring[(i + 1) % ring.length]
    const d = Math.hypot(q.x - p.x, q.y - p.y)
    if (d > best) { best = d; ux = (q.x - p.x) / (d || 1); uy = (q.y - p.y) / (d || 1) }
  }
  let s0 = Infinity; let s1 = -Infinity; let t0 = Infinity; let t1 = -Infinity
  for (const p of ring) {
    const s = p.x * ux + p.y * uy
    const t = -p.x * uy + p.y * ux
    s0 = Math.min(s0, s); s1 = Math.max(s1, s)
    t0 = Math.min(t0, t); t1 = Math.max(t1, t)
  }
  return { ux, uy, s0, t0, w: s1 - s0, d: t1 - t0 }
}

/** Whether a polygon is a roof of four corners that bulges nowhere inwards. */
export function isSquare (shape) {
  if (shape.length !== 1 || shape[0].length !== 4) return false
  const [ring] = shape
  return ring.every((p, i) => {
    const [a, b] = [ring[(i + 3) % 4], ring[(i + 1) % 4]]
    return (p.x - a.x) * (b.y - a.y) - (p.y - a.y) * (b.x - a.x) > 0 && Math.hypot(p.x - a.x, p.y - a.y) > 0
  })
}

// How far of a length a place lies, in twelve bits.
const partOf = (v, of) => Math.max(0, Math.min(4095, Math.round(4095 * v / (of || 1))))

// What is known of the points of a ring begun at `from` (blocks.js DETAILS).
function detailsOf (ring, from, box, square) {
  const n = ring.length
  return k => {
    const i = (from + k) % n
    const p = ring[i]
    const a = ring[(i + n - 1) % n]
    const b = ring[(i + 1) % n]
    const s = partOf(p.x * box.ux + p.y * box.uy - box.s0, box.w)
    const t = partOf(-p.x * box.uy + p.y * box.ux - box.t0, box.d)
    const x0 = p.x - a.x
    const y0 = p.y - a.y
    const x1 = b.x - p.x
    const y1 = b.y - p.y
    const bend = k === 0 || k === n || !(x0 * x1 + y0 * y1 > STRAIGHT * Math.hypot(x0, y0) * Math.hypot(x1, y1))
    return ((box.w >= box.d ? s : t) | (box.w >= box.d ? t : s) << 12 | Number(bend) << DETAILS.bend | (square ? 1 << DETAILS.square | from << DETAILS.from | k << DETAILS.nth : 0)) >>> 0
  }
}

/** Puts the box of a feature, west, south, east, north in units, into `out` from `at` on. */
function boxInto (out, at, { x, y, vertexOffsets, partOffsets }, f) {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity]
  for (let v = vertexOffsets[partOffsets[f]], end = vertexOffsets[partOffsets[f + 1]]; v < end; v++) {
    if (x[v] < x0) x0 = x[v]
    if (x[v] > x1) x1 = x[v]
    if (y[v] < y0) y0 = y[v]
    if (y[v] > y1) y1 = y[v]
  }
  out[at] = x0
  out[at + 1] = y0
  out[at + 2] = x1
  out[at + 3] = y1
}

// Buildings nearer than this may share a wall as the eye sees them, in metres.
const TOUCH_M = 0.3
const RANKS = 16
/** The boxes of all features of a layer, four numbers each (`boxInto`). */
export function boxesOf (layer) {
  const boxes = new Float64Array(4 * layer.featureCount)
  for (let f = 0; f < layer.featureCount; f++) boxInto(boxes, 4 * f, layer, f)
  return boxes
}

/**
 * A rank, 0 to 15, for every building of a layer, no two alike that touch: where two of them have a wall
 * or a roof in one plane, the higher one is seen (blocks.js). Each takes the lowest that none of its
 * neighbours before it has. `boxes`: of `boxesOf`.
 */
export function ranksOf (layer, unit, boxes = boxesOf(layer)) {
  const n = layer.featureCount
  const ranks = new Uint8Array(n)
  const cell = Math.round(40 / unit)
  const touch = TOUCH_M / unit
  // the buildings of a square of the map, in lists: the last one of each, and before it `next`
  const mask = 2 ** Math.ceil(Math.log2(2 * n + 2)) - 1
  const last = new Int32Array(mask + 1).fill(-1)
  let next = new Int32Array(2 * n + 16)
  let whose = new Int32Array(2 * n + 16)
  let count = 0
  for (let f = 0; f < n; f++) {
    const at = 4 * f
    const x0 = boxes[at] - touch
    const y0 = boxes[at + 1] - touch
    const x1 = boxes[at + 2] + touch
    const y1 = boxes[at + 3] + touch
    const i0 = Math.floor(x0 / cell)
    const i1 = Math.floor(x1 / cell)
    const j0 = Math.floor(y0 / cell)
    const j1 = Math.floor(y1 / cell)
    let taken = 0
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        const list = (Math.imul(i, 73856093) ^ Math.imul(j, 19349663)) & mask
        for (let e = last[list]; e >= 0; e = next[e]) {
          const g = 4 * whose[e]
          if (boxes[g] <= x1 && boxes[g + 2] >= x0 && boxes[g + 1] <= y1 && boxes[g + 3] >= y0) taken |= 1 << ranks[whose[e]]
        }
      }
    }
    let rank = 0
    while (rank < RANKS - 1 && taken >> rank & 1) rank++
    ranks[f] = rank
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        if (count === next.length) [next, whose] = [grown(next), grown(whose)]
        const list = (Math.imul(i, 73856093) ^ Math.imul(j, 19349663)) & mask
        next[count] = last[list]
        whose[count] = f
        last[list] = count++
      }
    }
  }
  free(last, next, whose)
  return ranks
}
function grown (list) {
  const more = new Int32Array(2 * list.length)
  more.set(list)
  free(list)
  return more
}

/** The height of a building's roof in metres: `stands` as `buildingStands` of houses.js gives them, or null. */
export const roofOf = (layer, f, stands) => (stands ? stands.bases[f] + stands.lifts[f] / 10 : 0) + heightsOf(layer, f)[1] / 10

/** How high the given buildings reach (skyline.js), in squares of `cell` metres. */
export function housesSkyline (layer, features, unit, stands, cell) {
  if (!features.length) return null
  const boxes = new Float64Array(4 * features.length)
  const all = [Infinity, Infinity, -Infinity, -Infinity]
  features.forEach((f, k) => {
    boxInto(boxes, 4 * k, layer, f)
    for (let q = 0; q < 4; q++) all[q] = Math[q < 2 ? 'min' : 'max'](all[q], boxes[4 * k + q])
  })
  const skyline = new Skyline(all.map(v => v * unit), cell)
  features.forEach((f, k) => skyline.raise(boxes[4 * k] * unit, -boxes[4 * k + 3] * unit, boxes[4 * k + 2] * unit, -boxes[4 * k + 1] * unit, roofOf(layer, f, stands)))
  return { ...skyline }
}

/** The shapes of the given features as a part for blocks.js `joinBlocks`; `stands`: how they stand on the
 * ground (houses.js `buildingStands`), or null; `origin` in units and `isWet` as `factsOf` takes them;
 * `ranks`: of `ranksOf`. The steps of a house (houses.js `inSteps`) look as the house does, and where two of them meet the
 * higher one alone has a wall. */
export function buildingGeometry (layer, features, unit, stands = null, { origin = [0, 0], isWet = null, ranks = null } = {}) {
  const shapes = new Shapes(layer, features)
  const [index, squares] = [new Grow(Uint32Array), new Grow(Uint32Array)]
  for (const f of features) {
    // on a slope its walls are higher than the file says, and it looks as what it is on level ground
    const facts = layer.of ? factsOf(layer.of, layer.whole[f], unit, origin, isWet) : factsOf(layer, f, unit, origin, isWet)
    if (ranks) facts[3] |= ranks[f] << FACTS.rank
    if (stands) facts[3] |= Math.min(stands.lifts[f], 2047) << FACTS.lift
    const inner = layer.beside && (v => layer.beside[v] >= 0 && roofOf(layer, layer.beside[v], stands) >= roofOf(layer, f, stands))
    const [foot, top] = heightsOf(layer, f)
    shapes.building(layer, f, stands ? stands.bases[f] : 0, foot, top + (stands ? stands.lifts[f] : 0), facts)
    for (const polygon of polygonsOf(layer, f)) {
      let box = null
      let square = false
      const { shape, numbers } = outlines(layer, polygon, unit, (first, n, ring) => {
        const from = ringStart(ring)
        if (!box) {
          box = alongLongestEdge(ring)
          square = shapes.single && !polygon.holes.length && isSquare([ring])
        }
        return shapes.ring(layer.x, layer.y, first, n, from, detailsOf(ring, from, box, square), inner)
      })
      // roof: the outer ring with its holes, triangulated
      if (square) for (const k of [0, 1, 2, 0, 2, 3]) squares.push(numbers[k])
      else for (const k of trianglesOf(shape[0], shape.slice(1))) index.push(numbers[k])
    }
  }
  return shapes.data(index.take(), squares.take())
}

export const SQUARE_M = 2000

/**
 * The features of a layer grouped by the 2 000 m square of the system's origin that holds
 * the centre of their bounding box (half the sum of their extremes, rounded down, in units;
 * `origin` the scene origin in units, added back), in order of the squares (south to north,
 * then west to east) and of the features within each: a list of [square, feature indices].
 * The same buildings give the same groups from a tile set and from its joined file.
 */
export function featuresBySquare (layer, unit, origin = [0, 0], boxes = boxesOf(layer)) {
  const side = Math.round(SQUARE_M / unit)
  const groups = new Map()
  for (let f = 0; f < layer.featureCount; f++) {
    const [x0, y0, x1, y1] = [boxes[4 * f], boxes[4 * f + 1], boxes[4 * f + 2], boxes[4 * f + 3]]
    const cx = Math.floor((x0 + x1 + 2 * origin[0]) / 2)
    const cy = Math.floor((y0 + y1 + 2 * origin[1]) / 2)
    const [i, j] = [Math.floor(cx / side), Math.floor(cy / side)]
    const key = i * 2 ** 26 + j
    if (!groups.has(key)) groups.set(key, [[i, j], new Grow(Uint32Array)])
    groups.get(key)[1].push(f)
  }
  return [...groups.values()]
    .map(([square, features]) => [square, features.take()])
    .sort((a, b) => a[0][1] - b[0][1] || a[0][0] - b[0][0])
}

// The features of a layer grouped by block, in file order: Map block -> feature indices.
export function featuresByBlock (layer) {
  const groups = new Map()
  for (let f = 0; f < layer.featureCount; f++) {
    const block = layer.block[f]
    if (!groups.has(block)) groups.set(block, [])
    groups.get(block).push(f)
  }
  return groups
}
