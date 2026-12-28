// Water from the two water layers: polygons as flat surfaces with their islands left open,
// lines as ribbons as wide as their kind. One water colour for both. Pure functions over
// the reader's arrays, so they are tested under Node.

import { trianglesOf } from './triangles.js'
import { Buckets } from './grow.js'
import { polygonsOf } from './mesh.js'
import { lineRibbon, newBuffer, pack, vertex } from './segments.js'
import { WATER_LINE_KINDS } from './reader.js'

export const WATER_COLOUR = [143, 184, 224]
// Ribbon width in metres per water line kind: starting values
export const WATER_LINE_WIDTH = { unknown: 3, river: 12, stream: 3, canal: 6, drain: 1.5, ditch: 1.5, other: 3 }

/**
 * Flat triangles of the given polygons at height 0: { positions, colours, index, triangles }.
 * `colour` is one colour, or a function of the feature giving its colour.
 */
export function waterAreaGeometry (layer, features, unit, colour = WATER_COLOUR) {
  const buffer = newBuffer()
  for (const f of features) {
    const rgb = typeof colour === 'function' ? colour(f) : colour
    for (const polygon of polygonsOf(layer, f)) {
      const rings = [polygon.outer, ...polygon.holes].map(part => {
        const ring = []
        for (let v = layer.vertexOffsets[part]; v < layer.vertexOffsets[part + 1]; v++) ring.push({ x: layer.x[v] * unit, y: layer.y[v] * unit })
        return ring
      })
      const [contour, ...holes] = rings
      const corners = trianglesOf(contour, holes)
      const base = buffer.next
      for (const ring of rings) {
        for (const p of ring) vertex(buffer, p.x, 0, -p.y, rgb)
      }
      for (let k = 0; k < corners.length; k += 3) buffer.index.push3(base + corners[k], base + corners[k + 1], base + corners[k + 2])
    }
  }
  return pack(buffer)
}

/** Ribbons of the given water lines, each as wide as its kind. */
export function waterLineGeometry (layer, features, unit, colourOf = () => WATER_COLOUR) {
  const buffer = newBuffer()
  for (const f of features) {
    const half = (WATER_LINE_WIDTH[WATER_LINE_KINDS[layer.kind[f]]] || WATER_LINE_WIDTH.unknown) / 2
    for (let p = layer.partOffsets[f]; p < layer.partOffsets[f + 1]; p++) {
      const xs = []
      const ys = []
      for (let v = layer.vertexOffsets[p]; v < layer.vertexOffsets[p + 1]; v++) {
        xs.push(layer.x[v] * unit)
        ys.push(layer.y[v] * unit)
      }
      if (xs.length >= 2) lineRibbon(buffer, xs, ys, half, 0, colourOf(2 * half))
    }
  }
  return pack(buffer)
}

/** A test for places in metres: whether one lies in the water, or in another area of such a layer but for those of the Set `but`. */
export function waterTest (areas, unit) {
  let known = tests.get(areas)
  if (!known) {
    // the areas by the squares their boxes lie in: of the hundreds of a city a place asks for one or two
    const list = Array.from({ length: areas.featureCount }, (_, f) => new WaterArea(areas, f))
    const size = SQUARE_M / unit
    const squares = new Buckets(take => {
      list.forEach(({ x1, y1, x2, y2 }, k) => {
        for (let gx = Math.floor(x1 / size); gx <= Math.floor(x2 / size); gx++) for (let gy = Math.floor(y1 / size); gy <= Math.floor(y2 / size); gy++) take(gx * 1000003 + gy, k)
      })
    })
    tests.set(areas, known = { list, squares, size })
  }
  const { list, squares, size } = known
  return (x, y, but = null) => {
    const u = x / unit
    const v = y / unit
    if (!squares.at(Math.floor(u / size) * 1000003 + Math.floor(v / size))) return false
    for (let i = squares.from; i < squares.to; i++) {
      const area = list[squares.values[i]]
      if (u >= area.x1 && u <= area.x2 && v >= area.y1 && v <= area.y2 && !but?.has(area.f) && area.holds(u, v)) return true
    }
    return false
  }
}
const SQUARE_M = 200
const tests = new WeakMap() // the areas of a layer, whose edges are sorted once

// One area of water: its box, and its edges by the bands of it from south to north they lie in, once a place in it is asked
// for: a bay has a hundred thousand edges, and a line across it meets a few.
class WaterArea {
  constructor (areas, f) {
    let [x1, y1, x2, y2] = [Infinity, Infinity, -Infinity, -Infinity]
    for (let v = areas.vertexOffsets[areas.partOffsets[f]]; v < areas.vertexOffsets[areas.partOffsets[f + 1]]; v++) {
      x1 = Math.min(x1, areas.x[v]); x2 = Math.max(x2, areas.x[v])
      y1 = Math.min(y1, areas.y[v]); y2 = Math.max(y2, areas.y[v])
    }
    Object.assign(this, { areas, f, x1, y1, x2, y2, bands: 0, starts: null, edges: null })
  }

  band (y) { return Math.max(0, Math.min(this.bands - 1, Math.floor((y - this.y1) / (this.y2 - this.y1) * this.bands))) }

  sort () {
    const { areas: { x, y, partOffsets, vertexOffsets }, f } = this
    const count = vertexOffsets[partOffsets[f + 1]] - vertexOffsets[partOffsets[f]]
    this.bands = Math.max(1, Math.min(1024, count >> 3))
    // counted, then put in: the two ends of every edge that is not level
    const each = put => {
      for (let p = partOffsets[f]; p < partOffsets[f + 1]; p++) {
        const to = vertexOffsets[p + 1]
        for (let v = vertexOffsets[p], w = to - 1; v < to; w = v++) {
          if (y[v] === y[w]) continue
          const last = this.band(Math.max(y[v], y[w]))
          for (let b = this.band(Math.min(y[v], y[w])); b <= last; b++) put(b, x[v], y[v], x[w], y[w])
        }
      }
    }
    const starts = this.starts = new Uint32Array(this.bands + 1)
    each(b => { starts[b + 1]++ })
    for (let b = 0; b < this.bands; b++) starts[b + 1] += starts[b]
    const next = starts.slice()
    const edges = this.edges = new Float64Array(4 * starts[this.bands])
    each((b, ax, ay, bx, by) => {
      const k = 4 * next[b]++
      edges[k] = ax
      edges[k + 1] = ay
      edges[k + 2] = bx
      edges[k + 3] = by
    })
  }

  holds (x, y) {
    if (!this.edges) this.sort()
    const { starts, edges } = this
    const b = this.band(y)
    let odd = false
    for (let k = 4 * starts[b], end = 4 * starts[b + 1]; k < end; k += 4) {
      const ay = edges[k + 1]
      const by = edges[k + 3]
      if ((ay > y) !== (by > y) && x < (edges[k + 2] - edges[k]) * (y - ay) / (by - ay) + edges[k]) odd = !odd
    }
    return odd
  }
}

/** The triangles of all waters, the metres east and north of their corners. */
export function waterTriangles (areas, unit) {
  const { positions, index } = waterAreaGeometry(areas, Array.from({ length: areas.featureCount }, (_, f) => f), unit)
  const out = new Float32Array(2 * index.length)
  index.forEach((v, k) => { out[2 * k] = positions[3 * v]; out[2 * k + 1] = -positions[3 * v + 2] })
  return out
}
