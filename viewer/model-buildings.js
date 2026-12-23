// The buildings of the "model" look (?style=model) as blocks a model maker cuts: every wall has a row
// of openings, every roof a parapet along its edges. No shape is added: the corners lie where the
// outline and the heights put them. The graphics card works all of that out (model-paint.js
// `modelHouses`, blocks.js), but for the roofs that have not four corners: they are cut here, so that
// every corner of their triangles knows how far it lies from the edges. Pure functions over the
// reader's arrays, tested under Node.

import { ShapeUtils } from './vendor/three/three.module.js'
import { Grow } from './grow.js'
import { heightsOf, isSquare, outlines, polygonsOf } from './mesh.js'
import { EDGE_STEPS, Numbers, ringStart, selectRoofs } from './blocks.js'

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
/** The number of a cut by its name. */
export const CUT = Object.fromEntries(CUTS.map((c, i) => [c.name, i]))


const FAR = 65535

/**
 * The roofs of the given buildings that have not four corners, a part for blocks.js `joinRoofs`.
 * `bases`, with terrain, the height each feature stands at. `corners` holds the point of each corner,
 * `rises` four distances from the edges around.
 */
export function modelRoofs (layer, features, unit, bases) {
  const numbers = new Numbers()
  const [corners, index, places] = [new Grow(Uint32Array), new Grow(Uint32Array), new Grow(Float64Array)]
  const rises = new Grow(Uint16Array)
  let level = 0
  const vertex = (point, { x, y }, a, b, d, e) => {
    corners.push(point)
    places.push3(x, level, -y)
    rises.push2(a, b)
    rises.push2(d, e)
    return corners.length - 1
  }
  for (const f of features) {
    const [, top] = heightsOf(layer, f)
    level = top / 10 + (bases ? bases[f] : 0)
    numbers.begin(layer, f)
    let large = null // told of the first outline, as the shader is (mesh.js `factsOf`)
    for (const polygon of polygonsOf(layer, f)) {
      const { shape, numbers: points } = outlines(layer, polygon, unit, (first, n, ring) => numbers.ring(layer.x, layer.y, first, n, ringStart(ring)))
      large ??= isLarge(shape[0])
      if (!(numbers.single && isSquare(shape))) roofOf(shape, points, vertex, (a, b, c) => index.push3(a, b, c), large)
    }
  }
  const at = places.take()
  const roofs = selectRoofs(index.take(), (n, out) => { for (let k = 0; k < 3; k++) out[k] = at[3 * n + k] })
  return { count: numbers.count, corners: corners.take(), rises: rises.take(), ...roofs }
}

// Whether a roof is large enough for panels and no mere strip.
function isLarge (ring) {
  let area = 0
  let reach = 0
  const [a] = ring
  ring.forEach((p, i) => {
    const q = ring[(i + 1) % ring.length]
    area += (p.x - a.x) * (q.y - a.y) - (q.x - a.x) * (p.y - a.y)
    reach = Math.max(reach, Math.hypot(p.x - a.x, p.y - a.y))
  })
  area = Math.abs(area) / 2
  return area > 320 && area >= reach * reach * 0.06
}

// The roof of one polygon: the distances of every corner of its triangles from the edges
// that bound them there, so that a point inside knows how far it is from the parapet.
function roofOf (shape, numbers, vertex, face, large) {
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
      corners[c] = vertex(numbers[triangle[c]], p, far[0], far[1], far[2], far[3])
    }
    face(corners[0], corners[1], corners[2])
  }
}

