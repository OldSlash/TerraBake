// Green areas and template trees. Park and grass are drawn in one colour, forest in a
// darker one. Template trees are the viewer's own rule, not part of the file format: the
// grid step S in units comes from `?treestep=` (params.js), counted from the file's
// coordinate origin. The rule uses 32-bit integer arithmetic only: for grid cell (i, j),
// negative ones included, h = mix32((i·73856093 mod 2^32) xor (j·19349663 mod 2^32)), the
// candidate stands at x = i·S + floor((h mod 65536)·S / 65536),
// y = j·S + floor(floor(h / 65536)·S / 65536), and becomes a tree when it lies inside a
// forest polygon by the even-odd rule over all its rings and no clearance leaves it out;
// its size factor is 0.8 + 0.4·(mix32(h) mod 1024) / 1024. The trees mapped in the data
// (the `trees` layer) are not drawn. Pure functions over the reader's arrays, so they are
// tested under Node.

import { waterAreaGeometry } from './water.js'

export const PARK_COLOUR = [188, 218, 160]
export const FOREST_COLOUR = [126, 170, 112]
const FOREST = 3

export function mix32 (h) {
  h >>>= 0
  h ^= h >>> 16
  h = Math.imul(h, 0x85ebca6b) >>> 0
  h ^= h >>> 13
  h = Math.imul(h, 0xc2b2ae35) >>> 0
  h ^= h >>> 16
  return h >>> 0
}

/** The candidate tree of cell (i, j) for a grid step in units: { x, y, size }. */
export function treeCandidate (i, j, spacing) {
  const h = mix32((Math.imul(i, 73856093) ^ Math.imul(j, 19349663)) >>> 0)
  const x = i * spacing + Math.floor(((h & 0xffff) * spacing) / 65536)
  const y = j * spacing + Math.floor(((h >>> 16) * spacing) / 65536)
  return { x, y, size: 0.8 + 0.4 * (mix32(h) % 1024) / 1024 }
}

/** Flat triangles of the given green features, forest or not, in their colour. */
export function greenGeometry (layer, features, unit, forest) {
  const chosen = features.filter(f => (layer.kind[f] === FOREST) === forest)
  return waterAreaGeometry(layer, chosen, unit, forest ? FOREST_COLOUR : PARK_COLOUR)
}

// The edges of one feature's rings by the grid row of the tree spacing, so that a candidate
// meets only those of its row: per row the two vertices of one edge after another.
function ringIndex (layer, f, spacing, oy) {
  const { y } = layer
  const rows = new Map()
  for (let part = layer.partOffsets[f]; part < layer.partOffsets[f + 1]; part++) {
    const a = layer.vertexOffsets[part]
    const b = layer.vertexOffsets[part + 1]
    for (let v = a; v < b; v++) {
      const w = v + 1 < b ? v + 1 : a
      const lo = Math.floor((Math.min(y[v], y[w]) + oy) / spacing)
      const hi = Math.floor((Math.max(y[v], y[w]) + oy) / spacing)
      for (let r = lo; r <= hi; r++) {
        if (!rows.has(r)) rows.set(r, [])
        rows.get(r).push(v, w)
      }
    }
  }
  return rows
}

// Even-odd rule with integers: a crossing where the edge from vertex v to w spans the point's
// y and the point lies left of the edge. Products stay below 2^53 for maps of a few tens of km.
function crosses ({ x, y }, v, w, px, py) {
  if ((y[v] > py) === (y[w] > py)) return false
  const left = (px - x[v]) * (y[w] - y[v]) - (py - y[v]) * (x[w] - x[v])
  return y[w] > y[v] ? left < 0 : left > 0
}

/**
 * The trees of the forest features among `features`: [{ x, y, size, i, j }] in units, in
 * the order of their grid cells (j, then i). `clear(x, y)` (in units) returns true where a
 * tree must not stand. `origin`: the scene origin in units, by which the coordinates are
 * moved; the grid is counted from the system's origin whatever it is.
 */
export function placeTrees (layer, features, spacing, clear = () => false, origin = [0, 0]) {
  const trees = []
  const [ox, oy] = origin
  for (const f of features) {
    if (layer.kind[f] !== FOREST) continue
    let x0 = Infinity; let y0 = Infinity; let x1 = -Infinity; let y1 = -Infinity
    const a = layer.vertexOffsets[layer.partOffsets[f]]
    const b = layer.vertexOffsets[layer.partOffsets[f + 1]]
    for (let v = a; v < b; v++) {
      x0 = Math.min(x0, layer.x[v]); x1 = Math.max(x1, layer.x[v])
      y0 = Math.min(y0, layer.y[v]); y1 = Math.max(y1, layer.y[v])
    }
    // the grid counted from the system's origin: the scene origin is added back for the
    // cells and taken off the candidates again
    const rows = ringIndex(layer, f, spacing, oy)
    for (let j = Math.floor((y0 + oy) / spacing); j <= Math.floor((y1 + oy) / spacing); j++) {
      const edges = rows.get(j)
      if (!edges) continue
      for (let i = Math.floor((x0 + ox) / spacing); i <= Math.floor((x1 + ox) / spacing); i++) {
        const cell = treeCandidate(i, j, spacing)
        const c = { x: cell.x - ox, y: cell.y - oy, size: cell.size, i, j }
        if (c.x < x0 || c.x > x1 || c.y < y0 || c.y > y1) continue
        let odd = false
        for (let e = 0; e < edges.length; e += 2) if (crosses(layer, edges[e], edges[e + 1], c.x, c.y)) odd = !odd
        if (odd && !clear(c.x, c.y)) trees.push(c)
      }
    }
  }
  // in the order of their cells, whatever the order of the forest pieces
  return trees.sort((p, q) => p.j - q.j || p.i - q.i)
}

// The test against drawn ribbons lives with the ribbons; it is offered here as well.
export { ribbonClearance } from './segments.js'

/**
 * A test for tree positions against polygons (water, buildings): returns clear(x, y), true
 * when the point (in units) lies inside one of the given features by the even-odd rule.
 */
export function polygonClearance (layer, features, cell = 2000) {
  const { x: xs, y: ys } = layer
  const grid = new Map()
  for (const f of features) {
    let x0 = Infinity; let y0 = Infinity; let x1 = -Infinity; let y1 = -Infinity
    for (let v = layer.vertexOffsets[layer.partOffsets[f]]; v < layer.vertexOffsets[layer.partOffsets[f + 1]]; v++) {
      x0 = Math.min(x0, xs[v]); x1 = Math.max(x1, xs[v])
      y0 = Math.min(y0, ys[v]); y1 = Math.max(y1, ys[v])
    }
    const item = { x0, y0, x1, y1, f }
    for (let gx = Math.floor(x0 / cell); gx <= Math.floor(x1 / cell); gx++) {
      for (let gy = Math.floor(y0 / cell); gy <= Math.floor(y1 / cell); gy++) {
        const k = gx * 1000003 + gy
        if (!grid.has(k)) grid.set(k, [])
        grid.get(k).push(item)
      }
    }
  }
  const inside = (f, x, y) => {
    let odd = false
    for (let p = layer.partOffsets[f]; p < layer.partOffsets[f + 1]; p++) {
      const a = layer.vertexOffsets[p]
      const b = layer.vertexOffsets[p + 1]
      for (let v = a; v < b; v++) if (crosses(layer, v, v + 1 < b ? v + 1 : a, x, y)) odd = !odd
    }
    return odd
  }
  return (x, y) => {
    const list = grid.get(Math.floor(x / cell) * 1000003 + Math.floor(y / cell))
    if (!list) return false
    for (const it of list) {
      if (x < it.x0 || x > it.x1 || y < it.y0 || y > it.y1) continue
      if (inside(it.f, x, y)) return true
    }
    return false
  }
}

export const TREE_HEIGHT_M = 8
export const TREE_COLOUR = [70, 120, 62]
export const TRUNK_COLOUR = [110, 84, 60]
