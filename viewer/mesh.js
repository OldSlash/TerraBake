// Building meshes from a layer of the city file: walls from the lower height to the height
// for every ring edge, and flat roofs with their holes, as one indexed geometry per block.
// No normals: the material shades each face flat from screen-space derivatives. Pure
// functions over the reader's arrays, so they are tested under Node.

import { ShapeUtils, Vector2 } from './vendor/three/three.module.js'

export const SOURCE_COLOURS = {
  0: [150, 150, 150], // unknown
  1: [52, 120, 214], // measured
  2: [60, 170, 90], // floors
  3: [240, 170, 40], // class default
  4: [215, 60, 60] // fallback
}

function defaultColour (heightM, roof) {
  const t = Math.min(heightM / 150, 1)
  const low = roof ? [205, 198, 186] : [176, 168, 155]
  const high = roof ? [246, 243, 236] : [228, 224, 215]
  return low.map((v, i) => Math.round(v + (high[i] - v) * t))
}

function colourOf (layer, feature, mode, roof) {
  const height = layer.columns.height_dm ? layer.columns.height_dm[feature] / 10 : 0
  if (mode === 'height-source') {
    const source = layer.columns.height_source ? layer.columns.height_source[feature] : 0
    const base = SOURCE_COLOURS[source] || SOURCE_COLOURS[0]
    return roof ? base.map(v => Math.min(255, v + 25)) : base
  }
  return defaultColour(height, roof)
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

/**
 * Geometry arrays for the given features of a building layer. `unit` is metres per file
 * unit; `bases`, with terrain, the height each feature stands at. Returns { positions: Float32Array, colours: Uint8Array, index: Uint32Array,
 * triangles }.
 */
export function buildingGeometry (layer, features, unit, mode = 'default', bases = null) {
  const positions = []
  const colours = []
  const index = []
  let next = 0
  const vertex = (x, y, z, c) => {
    positions.push(x, y, z)
    colours.push(c[0], c[1], c[2])
    return next++
  }
  for (const f of features) {
    // with terrain, a building stands at its base: the lowest ground under its vertices
    const lift = bases ? bases[f] : 0
    const top = (layer.columns.height_dm ? layer.columns.height_dm[f] / 10 : 10) + lift
    const bottom = (layer.columns.min_height_dm ? Math.min(layer.columns.min_height_dm[f] / 10, top - lift) : 0) + lift
    const wall = colourOf(layer, f, mode, false)
    const roof = colourOf(layer, f, mode, true)
    for (const polygon of polygonsOf(layer, f)) {
      const rings = [polygon.outer, ...polygon.holes]
      const shape = []
      for (const part of rings) {
        const first = layer.vertexOffsets[part]
        const last = layer.vertexOffsets[part + 1]
        const n = last - first
        const ring = []
        // walls: a bottom and a top vertex per ring vertex, two triangles per edge
        const base = next
        for (let v = first; v < last; v++) {
          const x = layer.x[v] * unit
          const z = -layer.y[v] * unit
          vertex(x, bottom, z, wall)
          vertex(x, top, z, wall)
          ring.push(new Vector2(layer.x[v] * unit, layer.y[v] * unit))
        }
        for (let i = 0; i < n; i++) {
          const j = (i + 1) % n
          const b0 = base + 2 * i
          const t0 = b0 + 1
          const b1 = base + 2 * j
          const t1 = b1 + 1
          index.push(b0, b1, t1, b0, t1, t0)
        }
        shape.push(ring)
      }
      // roof: the outer ring with its holes, triangulated
      const [contour, ...holes] = shape
      const faces = ShapeUtils.triangulateShape(contour, holes)
      const roofBase = next
      for (const ring of shape) for (const p of ring) vertex(p.x, top, -p.y, roof)
      for (const [a, b, c] of faces) index.push(roofBase + a, roofBase + b, roofBase + c)
    }
  }
  return {
    positions: new Float32Array(positions),
    colours: new Uint8Array(colours),
    index: new Uint32Array(index),
    triangles: index.length / 3
  }
}

export const SQUARE_M = 2000

/**
 * The features of a layer grouped by the 2 000 m square of the system's origin that holds
 * the centre of their bounding box (half the sum of their extremes, rounded down, in units;
 * `origin` the scene origin in units, added back), in order of the squares (south to north,
 * then west to east) and of the features within each: a list of [square, feature indices].
 * The same buildings give the same groups from a tile set and from its joined file.
 */
export function featuresBySquare (layer, unit, origin = [0, 0]) {
  const side = Math.round(SQUARE_M / unit)
  const groups = new Map()
  for (let f = 0; f < layer.featureCount; f++) {
    let x0 = Infinity; let x1 = -Infinity; let y0 = Infinity; let y1 = -Infinity
    for (let v = layer.vertexOffsets[layer.partOffsets[f]]; v < layer.vertexOffsets[layer.partOffsets[f + 1]]; v++) {
      const x = layer.x[v]; const y = layer.y[v]
      if (x < x0) x0 = x
      if (x > x1) x1 = x
      if (y < y0) y0 = y
      if (y > y1) y1 = y
    }
    const cx = Math.floor((x0 + x1 + 2 * origin[0]) / 2)
    const cy = Math.floor((y0 + y1 + 2 * origin[1]) / 2)
    const key = `${Math.floor(cx / side)},${Math.floor(cy / side)}`
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push(f)
  }
  const square = key => key.split(',').map(Number)
  return [...groups.entries()]
    .map(([key, features]) => [square(key), features])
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
