// Water from the two water layers: polygons as flat surfaces with their islands left open,
// lines as ribbons as wide as their kind. One water colour for both. Pure functions over
// the reader's arrays, so they are tested under Node.

import { ShapeUtils, Vector2 } from './vendor/three/three.module.js'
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
        for (let v = layer.vertexOffsets[part]; v < layer.vertexOffsets[part + 1]; v++) ring.push(new Vector2(layer.x[v] * unit, layer.y[v] * unit))
        return ring
      })
      const [contour, ...holes] = rings
      const faces = ShapeUtils.triangulateShape(contour, holes)
      const base = buffer.next
      for (const ring of rings) {
        for (const p of ring) vertex(buffer, p.x, 0, -p.y, rgb)
      }
      for (const [a, b, c] of faces) buffer.index.push3(base + a, base + b, base + c)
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

/** A test for places in metres: whether one lies in the water. */
export function waterTest (areas, unit) {
  const boxes = Array.from({ length: areas.featureCount }, (_, f) => {
    let [x1, y1, x2, y2] = [Infinity, Infinity, -Infinity, -Infinity]
    for (let v = areas.vertexOffsets[areas.partOffsets[f]]; v < areas.vertexOffsets[areas.partOffsets[f + 1]]; v++) {
      x1 = Math.min(x1, areas.x[v]); x2 = Math.max(x2, areas.x[v])
      y1 = Math.min(y1, areas.y[v]); y2 = Math.max(y2, areas.y[v])
    }
    return [x1, y1, x2, y2]
  })
  const inside = (f, x, y) => {
    let odd = false
    for (let p = areas.partOffsets[f]; p < areas.partOffsets[f + 1]; p++) {
      const [from, to] = [areas.vertexOffsets[p], areas.vertexOffsets[p + 1]]
      for (let v = from, w = to - 1; v < to; w = v++) {
        if ((areas.y[v] > y) !== (areas.y[w] > y) && x < (areas.x[w] - areas.x[v]) * (y - areas.y[v]) / (areas.y[w] - areas.y[v]) + areas.x[v]) odd = !odd
      }
    }
    return odd
  }
  return (x, y) => {
    const [u, v] = [x / unit, y / unit]
    return boxes.some(([x1, y1, x2, y2], f) => u >= x1 && u <= x2 && v >= y1 && v <= y2 && inside(f, u, v))
  }
}

/** The triangles of all waters, the metres east and north of their corners. */
export function waterTriangles (areas, unit) {
  const { positions, index } = waterAreaGeometry(areas, Array.from({ length: areas.featureCount }, (_, f) => f), unit)
  const out = new Float32Array(2 * index.length)
  index.forEach((v, k) => { out[2 * k] = positions[3 * v]; out[2 * k + 1] = -positions[3 * v + 2] })
  return out
}
