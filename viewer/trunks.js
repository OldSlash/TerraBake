// Where the trees mapped one by one stand, the same in every look (tested under Node).
//
// A mapped tree is a real one, but the ways beside it are drawn as wide as their class: so one trunk in six stood in a
// roadway, on a walk or on rails, though the tree stands beside them. It goes to the nearest place that is free of all that is
// paved on its own level, of houses and of water. Its crown may hang over a road. A tree that has no such place near by is left out.
// The rule reads the places alone, not their order, so that a joined file and its tile set have the same trees.

import { Buckets, Grow } from './grow.js'
import { junctionPlan } from './junctions.js'
import { mix32 } from './green.js'
import { STATED } from './joints.js'
import { edgeStates, segmentStyle, vertexHeights } from './segments.js'

/** In metres: half the breadth a trunk keeps free, how far a tree is moved at most, and from which height on a deck leaves room
 * for a tree beneath it. */
export const TRUNK = { half: 0.4, beside: 6, under: 8 }
const WAY = 6 // numbers of a way
const SPARE_M = 0.1 // so far beyond the edge a tree is set, for its place is one of the file's grid
const SQUARE_M = 16 // the squares the ways are sorted into
const [RINGS, WAYS_ROUND] = [0.5, 16] // where no edge near by leads out: places on circles so far apart, so many on each
const WIDEST_M = 40 // no way reaches farther to a side, with the room to go round it
const REACH_M = 40 // from its middle a surface of a junction reaches (junctions.js), its needles aside

/**
 * The ways a trunk stands clear of: x1, y1, x2, y2, half the width with that of the trunk, and how much of that it gives up where there
 * is no other room, as beside a walk, six numbers a piece, one piece after the other, in metres.
 * They are as wide as the widest of the `looks` draws them. `trees` (raster.js `Squares`): where trees stand, for the ways near them alone.
 */
export function waysOf (layer, unit, { trees = null, looks = STATED } = {}) {
  const out = new Grow(Float64Array)
  for (let f = 0; f < layer.featureCount; f++) {
    if (trees && !trees.besideFeature(layer, f, unit, WIDEST_M)) continue
    const style = segmentStyle(layer.kind[f], layer.columns.class ? layer.columns.class[f] : 0)
    const oneway = Boolean(layer.columns.oneway && layer.columns.oneway[f])
    const edges = edgeStates(layer, f)
    const heights = vertexHeights(layer, f)
    const v0 = layer.vertexOffsets[layer.partOffsets[f]]
    for (let p = layer.partOffsets[f]; p < layer.partOffsets[f + 1]; p++) {
      for (let v = layer.vertexOffsets[p]; v < layer.vertexOffsets[p + 1] - 1; v++) {
        const s = edges[v - v0]
        if (s.tunnel || s.enclosed || Math.min(heights[v - v0], heights[v - v0 + 1]) >= TRUNK.under) continue
        let half = 0
        for (const look of looks) half = Math.max(half, look.half(style, s, oneway))
        const x1 = layer.x[v] * unit
        const y1 = layer.y[v] * unit
        const x2 = layer.x[v + 1] * unit
        const y2 = layer.y[v + 1] * unit
        if (trees && !trees.besideLine(x1, y1, x2, y2, half + TRUNK.half + TRUNK.beside)) continue
        out.push2(x1, y1)
        out.push3(x2, y2, half + TRUNK.half)
        out.push(style.light ? TRUNK.half : 0)
      }
    }
  }
  return out.take()
}

/**
 * The surfaces of the junctions near a tree as rings: { ends, points }, `points` x and y in metres one after the other and `ends`
 * where each ring ends in it. `table`: the meeting points with `streets` and `ahead` (junctions.js `withStreets`);
 * `near(x, y, reach)`: whether a tree may stand within so many metres.
 */
export function pavedRings (layer, unit, table, near) {
  const ends = new Grow(Uint32Array)
  const points = new Grow(Float64Array)
  const { list, surfaceOf } = junctionPlan(layer, unit, table, STATED)
  const { starts, vertices } = table
  for (const k of list) {
    const v = vertices[starts[k]]
    if (!near(layer.x[v] * unit, layer.y[v] * unit, REACH_M)) continue
    const surface = surfaceOf(k)
    if (!surface) continue
    const [ring] = surface.points
    for (let i = 0; i < ring.length; i += 4) points.push2(ring[i], ring[i + 1])
    ends.push(points.length)
    // a needle has the points of its two edges in turns
    for (const { points: [own] } of surface.noses) {
      for (let i = 0; i < own.length; i += 4) points.push2(own[i], own[i + 1])
      for (let i = own.length - 2; i > 0; i -= 4) points.push2(own[i], own[i + 1])
      ends.push(points.length)
    }
  }
  return { ends: ends.take(), points: points.take() }
}

/** Whether a place lies in one of such rings: a test for places in metres. */
export function inRings ({ ends, points }) {
  const squares = new Buckets(take => {
    for (let r = 0, from = 0; r < ends.length; from = ends[r++]) {
      let x1 = Infinity
      let y1 = Infinity
      let x2 = -Infinity
      let y2 = -Infinity
      for (let i = from; i < ends[r]; i += 2) {
        x1 = Math.min(x1, points[i]); x2 = Math.max(x2, points[i])
        y1 = Math.min(y1, points[i + 1]); y2 = Math.max(y2, points[i + 1])
      }
      eachSquare(x1, y1, x2, y2, key => take(key, r))
    }
  })
  return (x, y) => {
    if (!squares.at(squareAt(x, y))) return false
    for (let n = squares.from; n < squares.to; n++) {
      const r = squares.values[n]
      const from = r ? ends[r - 1] : 0
      const to = ends[r]
      let odd = false
      for (let i = from, j = to - 2; i < to; j = i, i += 2) {
        if ((points[i + 1] > y) !== (points[j + 1] > y) && x < (points[j] - points[i]) * (y - points[i + 1]) / (points[j + 1] - points[i + 1]) + points[i]) odd = !odd
      }
      if (odd) return true
    }
    return false
  }
}
const squareAt = (x, y) => Math.floor(x / SQUARE_M) * 1000003 + Math.floor(y / SQUARE_M)
function eachSquare (x1, y1, x2, y2, act) {
  for (let i = Math.floor(x1 / SQUARE_M); i <= Math.floor(x2 / SQUARE_M); i++) for (let j = Math.floor(y1 / SQUARE_M); j <= Math.floor(y2 / SQUARE_M); j++) act(i * 1000003 + j)
}

/**
 * The trees of the `trees` layer where they stand: { places, seeds }, x and y in metres one after the other, and of each tree the number
 * its shape and its tone come from: that of the place it is mapped at, so that they stay when it is moved. `ways` and `rings` as above;
 * `taken(u, v)`: whether a place in units lies in a house or in water; `origin`: that of the scene, in units.
 */
export function standingTrees (layer, unit, origin, { ways, rings, taken = () => false }) {
  const squares = new Buckets(take => {
    for (let k = 0; k < ways.length; k += WAY) {
      const more = ways[k + 4] + TRUNK.beside
      eachSquare(Math.min(ways[k], ways[k + 2]) - more, Math.min(ways[k + 1], ways[k + 3]) - more, Math.max(ways[k], ways[k + 2]) + more, Math.max(ways[k + 1], ways[k + 3]) + more, key => take(key, k))
    }
  })
  const paved = inRings(rings)
  // the ways near the tree at hand
  let from = 0
  let to = 0
  let tight = 0 // 1 where a walk gives up the room of a trunk beside it
  // (as `footOn` has it, without a list: it is asked for every way near every tree)
  const onWay = (x, y) => {
    for (let n = from; n < to; n++) {
      const k = squares.values[n]
      const ax = ways[k]
      const ay = ways[k + 1]
      const ex = ways[k + 2] - ax
      const ey = ways[k + 3] - ay
      const long = Math.hypot(ex, ey)
      const t = long && Math.max(0, Math.min(1, ((x - ax) * ex + (y - ay) * ey) / (long * long)))
      const half = ways[k + 4] - tight * ways[k + 5]
      if ((x - (ax + t * ex)) ** 2 + (y - (ay + t * ey)) ** 2 < half * half) return true
    }
    return false
  }
  // of a place in units
  const stands = (u, v) => !onWay(u * unit, v * unit) && !paved(u * unit, v * unit) && !taken(u, v)
  // Of a tree at (u, v) in units the nearest free place, of two alike the one farther west, then south; null where there is none.
  const most = (TRUNK.beside / unit) ** 2
  const beside = (u, v) => {
    const x = u * unit
    const y = v * unit
    let best = null
    const ask = (toX, toY) => {
      const a = Math.round(toX / unit)
      const b = Math.round(toY / unit)
      const d = (a - u) ** 2 + (b - v) ** 2
      if (d > most || (best && (d - best[2] || a - best[0] || b - best[1]) >= 0)) return
      if (stands(a, b)) best = [a, b, d]
    }
    // out over either edge of the ways near by
    for (let n = from; n < to; n++) {
      const k = squares.values[n]
      const [px, py, dx, dy] = footOn(ways, k, x, y)
      const out = ways[k + 4] - tight * ways[k + 5] + SPARE_M
      ask(px - dy * out, py + dx * out)
      ask(px + dy * out, py - dx * out)
    }
    for (let r = RINGS; !best && r <= TRUNK.beside; r += RINGS) for (let q = 0; q < WAYS_ROUND; q++) ask(x + r * Math.cos(q * 2 * Math.PI / WAYS_ROUND), y + r * Math.sin(q * 2 * Math.PI / WAYS_ROUND))
    return best
  }
  const places = new Grow(Float64Array)
  const seeds = new Grow(Uint32Array)
  for (let f = 0; f < layer.featureCount; f++) {
    const v = layer.vertexOffsets[layer.partOffsets[f]]
    const x = layer.x[v]
    const y = layer.y[v]
    const seed = mix32((Math.imul(x + origin[0], 73856093) ^ Math.imul(y + origin[1], 19349663)) >>> 0)
    ;[from, to] = squares.at(squareAt(x * unit, y * unit)) ? [squares.from, squares.to] : [0, 0]
    // where a kerb and a walk leave no room for the whole trunk it stands at the edge of the walk
    let place = null
    for (tight of [0, 1]) {
      place = stands(x, y) ? [x, y] : beside(x, y)
      if (place) break
    }
    if (!place) continue
    places.push2(place[0] * unit, place[1] * unit)
    seeds.push(seed)
  }
  return { places: places.take(), seeds: seeds.take() }
}

// The place on the middle of a way nearest to (x, y), and the way it goes there.
function footOn (ways, k, x, y) {
  const ax = ways[k]
  const ay = ways[k + 1]
  const ex = ways[k + 2] - ax
  const ey = ways[k + 3] - ay
  const long = Math.hypot(ex, ey)
  if (!long) return [ax, ay, 1, 0]
  const t = Math.max(0, Math.min(1, ((x - ax) * ex + (y - ay) * ey) / (long * long)))
  return [ax + t * ex, ay + t * ey, ex / long, ey / long]
}
