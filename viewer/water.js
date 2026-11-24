// Water from the two water layers: polygons as flat surfaces with their islands left open,
// lines as ribbons as wide as their kind. One water colour for both. Pure functions over
// the reader's arrays, so they are tested under Node.

import { ShapeUtils, Vector2 } from './vendor/three/three.module.js'
import { polygonsOf } from './mesh.js'
import { lineRibbon, newBuffer, pack } from './segments.js'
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
        for (const p of ring) {
          buffer.positions.push(p.x, 0, -p.y)
          buffer.colours.push(...rgb)
          buffer.next++
        }
      }
      for (const [a, b, c] of faces) buffer.index.push(base + a, base + b, base + c)
    }
  }
  return pack(buffer)
}

/** Ribbons of the given water lines, each as wide as its kind. */
export function waterLineGeometry (layer, features, unit, colour = WATER_COLOUR) {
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
      if (xs.length >= 2) lineRibbon(buffer, xs, ys, half, 0, colour)
    }
  }
  return pack(buffer)
}
