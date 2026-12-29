// How buildings and ways share a place, as a file with corrections tells it in the column `spans` of the buildings (reader.js
// `correctedListError`): which houses stand open over a street, and where the mouth of a passage lies in the wall of a house. Pure functions over the reader's arrays, tested under Node.

import { lengthOf, listOf } from './lists.js'
import { MOUTH } from './reader.js'
import { segmentStyle } from './segments.js'
import { trianglesOf } from './triangles.js'

const HALL = 2 // a station
const [ROAD, RAIL] = [1, 2] // kinds of ways

/** The layer with `over`: the houses that stand open over a street by their numbers, and whether each is a station; the layer itself where
 * there are none. One that ends under a deck (its foot is 0) is a house like any other. */
export function withOver (layer) {
  const { spans: told, min_height_dm: feet } = layer.columns
  const over = new Map()
  if (told && feet) for (let f = 0; f < layer.featureCount; f++) if (feet[f] > 0 && listOf(told, f)?.[0] > 0) over.set(f, listOf(told, f)[0] === HALL)
  return over.size ? { ...layer, over } : layer
}

/** Where a way that is marked as a tunnel or as covered goes through the wall of a building: { xs, ys, z, high, name }, in metres, a line along
 * the wall, z and high over the ground and the class of the way. */
export function mouthsOf ({ featureCount, partOffsets, vertexOffsets, x, y, columns: { spans } }, unit) {
  const out = []
  if (!spans) return out
  for (let f = 0; f < featureCount; f++) {
    if (lengthOf(spans, f) < 2) continue
    const list = listOf(spans, f)
    const v = vertexOffsets[partOffsets[f]]
    for (let at = 1; at < list.length;) {
      const [count, z, high, cls] = list.slice(at, at + 4)
      at += MOUTH.fields
      const [xs, ys] = [[], []]
      for (const end = at + 2 * count; at < end; at += 2) {
        xs.push(x[v] * unit + list[at] * MOUTH.unitM)
        ys.push(y[v] * unit + list[at + 1] * MOUTH.unitM)
      }
      out.push({ xs, ys, z: z / 10, high: high / 10, name: (cls >= MOUTH.rail ? segmentStyle(RAIL, cls - MOUTH.rail) : segmentStyle(ROAD, cls)).name })
    }
  }
  return out
}

/**
 * What closes the houses over a street (`over` of a layer of `withOver`) from beneath, for a building has walls and a roof alone:
 * { xs, ys, index, high }, in metres, the corners of an outline and of its holes, the triangles over them and the height of
 * its foot. `stands`: of `buildingStands`, or null on level ground.
 */
export function undersidesOf (layer, unit, stands = null) {
  const out = []
  for (const f of layer.over?.keys() ?? []) {
    const high = (stands ? stands.bases[f] : 0) + layer.columns.min_height_dm[f] / 10
    let rings = []
    const put = () => {
      if (!rings.length) return
      const index = trianglesOf(rings[0], rings.slice(1))
      const corners = rings.flat()
      out.push({ xs: corners.map(p => p.x), ys: corners.map(p => p.y), index, high })
      rings = []
    }
    for (let p = layer.partOffsets[f]; p < layer.partOffsets[f + 1]; p++) {
      if (layer.roles[p] === 0) put()
      const ring = []
      for (let v = layer.vertexOffsets[p]; v < layer.vertexOffsets[p + 1]; v++) ring.push({ x: layer.x[v] * unit, y: layer.y[v] * unit })
      rings.push(ring)
    }
    put()
  }
  return out
}
