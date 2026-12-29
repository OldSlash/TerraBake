// Water from the two water layers: polygons as flat surfaces with their islands left open,
// lines as ribbons as wide as their kind. One water colour for both. Pure functions over
// the reader's arrays, so they are tested under Node.

import { trianglesOf } from './triangles.js'
import { Buckets } from './grow.js'
import { boxesOf, polygonsOf } from './mesh.js'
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

/** A test for places in metres, or, with 1 for the `unit`, in units: whether one lies in the water, or in another area of such a
 * layer but for those of the Set `but`. `square`: how wide the squares are the areas are sorted into, in metres, narrower for many small ones. */
export function waterTest (areas, unit, square = SQUARE_M) {
  let known = tests.get(areas)
  if (!known) {
    // the areas by the squares their boxes lie in: of the hundreds of a city, or the ten thousands of its houses, a place
    // asks for one or two, and only these are looked at closer
    const boxes = boxesOf(areas)
    const size = square / unit
    const squares = new Buckets(take => {
      for (let f = 0; f < areas.featureCount; f++) {
        const [gx1, gy1] = [Math.floor(boxes[4 * f + 2] / size), Math.floor(boxes[4 * f + 3] / size)]
        for (let gx = Math.floor(boxes[4 * f] / size); gx <= gx1; gx++) for (let gy = Math.floor(boxes[4 * f + 1] / size); gy <= gy1; gy++) take(gx * 1000003 + gy, f)
      }
    })
    tests.set(areas, known = { boxes, list: [], squares, size })
  }
  const { boxes, list, squares, size } = known
  const area = f => (list[f] ??= new WaterArea(areas, f, boxes[4 * f + 1], boxes[4 * f + 3]))
  const test = (x, y, but = null) => {
    const u = x / unit
    const v = y / unit
    if (!squares.at(Math.floor(u / size) * 1000003 + Math.floor(v / size))) return false
    for (let i = squares.from; i < squares.to; i++) {
      const f = squares.values[i]
      if (u >= boxes[4 * f] && u <= boxes[4 * f + 2] && v >= boxes[4 * f + 1] && v <= boxes[4 * f + 3] && !but?.has(f) && area(f).holds(u, v)) return true
    }
    return false
  }
  // The same test for the places up to `reach` from one, which looks up once what lies there; null where nothing does.
  test.around = (x, y, reach, but = null) => {
    const u0 = (x - reach) / unit
    const v0 = (y - reach) / unit
    const u1 = (x + reach) / unit
    const v1 = (y + reach) / unit
    const u = x / unit
    const v = y / unit
    const [gx0, gx1, gy1] = [Math.floor(u0 / size), Math.floor(u1 / size), Math.floor(v1 / size)]
    let cut = null
    for (let gx = gx0; gx <= gx1; gx++) {
      for (let gy = Math.floor(v0 / size); gy <= gy1; gy++) {
        if (!squares.at(gx * 1000003 + gy)) continue
        for (let i = squares.from; i < squares.to; i++) {
          const f = squares.values[i]
          if (boxes[4 * f] > u1 || boxes[4 * f + 2] < u0 || boxes[4 * f + 1] > v1 || boxes[4 * f + 3] < v0 || but?.has(f) || cut?.includes(f)) continue
          // an area none of whose edges comes near holds all of these places or none
          if (area(f).meets(u0, v0, u1, v1)) (cut ??= []).push(f)
          else if (u >= boxes[4 * f] && u <= boxes[4 * f + 2] && v >= boxes[4 * f + 1] && v <= boxes[4 * f + 3] && area(f).holds(u, v)) return ALL
        }
      }
    }
    if (!cut) return null
    return (x, y) => {
      const u = x / unit
      const v = y / unit
      for (let i = 0; i < cut.length; i++) {
        const f = cut[i]
        if (u >= boxes[4 * f] && u <= boxes[4 * f + 2] && v >= boxes[4 * f + 1] && v <= boxes[4 * f + 3] && area(f).holds(u, v)) return true
      }
      return false
    }
  }
  return test
}
export const SQUARE_M = 200
const ALL = () => true
waterTest.all = ALL // what `around` gives where all lies within an area
const tests = new WeakMap() // the areas of a layer, whose edges are sorted once

// One area of water from `y1` to `y2`: its edges by the bands of it from south to north they lie in, once a place in it is asked
// for: a bay has a hundred thousand edges, and a line across it meets a few.
class WaterArea {
  constructor (areas, f, y1, y2) { Object.assign(this, { areas, f, y1, y2, bands: 0, starts: null, edges: null, level: null }) }

  band (y) { return Math.max(0, Math.min(this.bands - 1, Math.floor((y - this.y1) / (this.y2 - this.y1) * this.bands))) }

  sort () {
    const { areas: { x, y, partOffsets, vertexOffsets }, f } = this
    const count = vertexOffsets[partOffsets[f + 1]] - vertexOffsets[partOffsets[f]]
    this.bands = Math.max(1, Math.min(1024, count >> 3))
    this.level = [] // the edges that are: from, to, and where
    for (let p = partOffsets[f]; p < partOffsets[f + 1]; p++) {
      const to = vertexOffsets[p + 1]
      for (let v = vertexOffsets[p], w = to - 1; v < to; w = v++) if (y[v] === y[w]) this.level.push(x[v], x[w], y[v])
    }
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

  /** Whether the box around one of the edges meets a square. */
  meets (x0, y0, x1, y1) {
    if (!this.edges) this.sort()
    const { starts, edges, level } = this
    for (let k = 0; k < level.length; k += 3) if (level[k + 2] >= y0 && level[k + 2] <= y1 && Math.min(level[k], level[k + 1]) <= x1 && Math.max(level[k], level[k + 1]) >= x0) return true
    for (let k = 4 * starts[this.band(y0)], end = 4 * starts[this.band(y1) + 1]; k < end; k += 4) {
      const ax = edges[k]
      const ay = edges[k + 1]
      const bx = edges[k + 2]
      const by = edges[k + 3]
      if ((ax < bx ? ax : bx) <= x1 && (ax < bx ? bx : ax) >= x0 && (ay < by ? ay : by) <= y1 && (ay < by ? by : ay) >= y0) return true
    }
    return false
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
