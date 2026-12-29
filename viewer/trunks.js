// Where the trees mapped one by one stand, the same in every look, and what is paved near the template trees (tested under Node).

import { Buckets, Grow } from './grow.js'
import { junctionPlan } from './junctions.js'
import { lengthOf, listOf } from './lists.js'
import { mix32 } from './green.js'
import { STATED } from './joints.js'

/** In metres: half the breadth a trunk keeps free. */
export const TRUNK = { half: 0.4 }
const SQUARE_M = 16 // the squares the surfaces are sorted into
const REACH_M = 40 // from its middle a surface of a junction reaches (junctions.js), its needles aside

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
      for (let i = Math.floor(x1 / SQUARE_M); i <= Math.floor(x2 / SQUARE_M); i++) for (let j = Math.floor(y1 / SQUARE_M); j <= Math.floor(y2 / SQUARE_M); j++) take(i * 1000003 + j, r)
    }
  })
  return (x, y) => {
    if (!squares.at(Math.floor(x / SQUARE_M) * 1000003 + Math.floor(y / SQUARE_M))) return false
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

/**
 * The trees of the `trees` layer: { places, seeds }, x and y in metres one after the other, and of each tree the number its shape and its tone
 * come from: that of the place it is mapped at, which the file tells of one that was moved (in the column `spans` the way back to it, in units), so
 * that it keeps the shape it has there. `origin`: that of the scene, in units.
 */
export function standingTrees ({ featureCount, partOffsets, vertexOffsets, x, y, columns: { spans } }, unit, origin) {
  const places = new Float64Array(2 * featureCount)
  const seeds = new Uint32Array(featureCount)
  for (let f = 0; f < featureCount; f++) {
    const v = vertexOffsets[partOffsets[f]]
    places[2 * f] = x[v] * unit
    places[2 * f + 1] = y[v] * unit
    const [dx, dy] = spans && lengthOf(spans, f) ? listOf(spans, f) : [0, 0]
    seeds[f] = mix32((Math.imul(x[v] + dx + origin[0], 73856093) ^ Math.imul(y[v] + dy + origin[1], 19349663)) >>> 0)
  }
  return { places, seeds }
}
