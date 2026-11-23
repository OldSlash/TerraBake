// Green areas and template trees. Park and grass are drawn in one colour, forest in a
// darker one. Trees are placed in forest by the format's rule, which uses 32-bit integer
// arithmetic only, so every reader places the same trees: for grid cell (i, j) of the
// tree spacing S, h = mix32(i·73856093 xor j·19349663), the candidate stands at
// x = i·S + floor((h mod 65536)·S / 65536), y = j·S + floor(floor(h / 65536)·S / 65536),
// and becomes a tree when it lies inside a forest polygon by the even-odd rule over all its
// rings; its size factor is 0.8 + 0.4·(mix32(h) mod 1024) / 1024. Pure functions over the
// reader's arrays, so they are tested under Node.

import { polygonsOf } from './mesh.js'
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

/** The candidate tree of cell (i, j) for a spacing in units: { x, y, size }. */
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

// The rings of one feature as arrays of integer points, with their edges bucketed by the
// grid row of the tree spacing, so that a candidate meets only the edges of its row.
function ringIndex (layer, f, spacing) {
  const edges = []
  for (const polygon of polygonsOf(layer, f)) {
    for (const part of [polygon.outer, ...polygon.holes]) {
      const a = layer.vertexOffsets[part]
      const b = layer.vertexOffsets[part + 1]
      for (let v = a; v < b; v++) {
        const w = v + 1 < b ? v + 1 : a
        edges.push([layer.x[v], layer.y[v], layer.x[w], layer.y[w]])
      }
    }
  }
  const rows = new Map()
  for (const e of edges) {
    const lo = Math.floor(Math.min(e[1], e[3]) / spacing)
    const hi = Math.floor(Math.max(e[1], e[3]) / spacing)
    for (let r = lo; r <= hi; r++) {
      if (!rows.has(r)) rows.set(r, [])
      rows.get(r).push(e)
    }
  }
  return rows
}

// Even-odd rule with integers: a crossing where the edge spans the point's y and the
// point lies left of the edge. Products stay below 2^53 for maps of a few tens of km.
function inside (px, py, edges) {
  let odd = false
  for (const [x1, y1, x2, y2] of edges) {
    if ((y1 > py) !== (y2 > py)) {
      const left = (px - x1) * (y2 - y1) - (py - y1) * (x2 - x1)
      if ((y2 > y1) ? left < 0 : left > 0) odd = !odd
    }
  }
  return odd
}

/**
 * The trees of the forest features among `features`: [{ x, y, size }] in units, in cell
 * order per feature. `clear(x, y)` (in units) returns true where a tree must not stand.
 */
export function placeTrees (layer, features, spacing, clear = () => false) {
  const trees = []
  for (const f of features) {
    if (layer.kind[f] !== FOREST) continue
    let x0 = Infinity; let y0 = Infinity; let x1 = -Infinity; let y1 = -Infinity
    const a = layer.vertexOffsets[layer.partOffsets[f]]
    const b = layer.vertexOffsets[layer.partOffsets[f + 1]]
    for (let v = a; v < b; v++) {
      x0 = Math.min(x0, layer.x[v]); x1 = Math.max(x1, layer.x[v])
      y0 = Math.min(y0, layer.y[v]); y1 = Math.max(y1, layer.y[v])
    }
    const rows = ringIndex(layer, f, spacing)
    for (let j = Math.floor(y0 / spacing); j <= Math.floor(y1 / spacing); j++) {
      const edges = rows.get(j)
      if (!edges) continue
      for (let i = Math.floor(x0 / spacing); i <= Math.floor(x1 / spacing); i++) {
        const c = treeCandidate(i, j, spacing)
        if (c.x < x0 || c.x > x1 || c.y < y0 || c.y > y1) continue
        if (inside(c.x, c.y, edges) && !clear(c.x, c.y)) trees.push(c)
      }
    }
  }
  return trees
}

/**
 * A test for tree positions against drawn ribbons: segments given as
 * [x1, y1, x2, y2, halfWidth] in units, bucketed on a grid. Returns clear(x, y), true when
 * the point lies within a ribbon's half width of its centre line.
 */
export function ribbonClearance (pieces, cell = 500) {
  const grid = new Map()
  for (const p of pieces) {
    const [x1, y1, x2, y2, half] = p
    const gx0 = Math.floor((Math.min(x1, x2) - half) / cell)
    const gx1 = Math.floor((Math.max(x1, x2) + half) / cell)
    const gy0 = Math.floor((Math.min(y1, y2) - half) / cell)
    const gy1 = Math.floor((Math.max(y1, y2) + half) / cell)
    for (let gx = gx0; gx <= gx1; gx++) {
      for (let gy = gy0; gy <= gy1; gy++) {
        const k = gx * 1000003 + gy
        if (!grid.has(k)) grid.set(k, [])
        grid.get(k).push(p)
      }
    }
  }
  return (x, y) => {
    const list = grid.get(Math.floor(x / cell) * 1000003 + Math.floor(y / cell))
    if (!list) return false
    for (const [x1, y1, x2, y2, half] of list) {
      const dx = x2 - x1
      const dy = y2 - y1
      const len2 = dx * dx + dy * dy
      const t = len2 > 0 ? Math.max(0, Math.min(1, ((x - x1) * dx + (y - y1) * dy) / len2)) : 0
      const ex = x1 + t * dx - x
      const ey = y1 + t * dy - y
      if (ex * ex + ey * ey <= half * half) return true
    }
    return false
  }
}

/**
 * A test for tree positions against polygons (water, buildings): returns clear(x, y), true
 * when the point (in units) lies inside one of the given features by the even-odd rule.
 */
export function polygonClearance (layer, features, cell = 2000) {
  const grid = new Map()
  for (const f of features) {
    let x0 = Infinity; let y0 = Infinity; let x1 = -Infinity; let y1 = -Infinity
    const edges = []
    for (let p = layer.partOffsets[f]; p < layer.partOffsets[f + 1]; p++) {
      const a = layer.vertexOffsets[p]
      const b = layer.vertexOffsets[p + 1]
      for (let v = a; v < b; v++) {
        const w = v + 1 < b ? v + 1 : a
        edges.push([layer.x[v], layer.y[v], layer.x[w], layer.y[w]])
        x0 = Math.min(x0, layer.x[v]); x1 = Math.max(x1, layer.x[v])
        y0 = Math.min(y0, layer.y[v]); y1 = Math.max(y1, layer.y[v])
      }
    }
    const item = { x0, y0, x1, y1, edges }
    for (let gx = Math.floor(x0 / cell); gx <= Math.floor(x1 / cell); gx++) {
      for (let gy = Math.floor(y0 / cell); gy <= Math.floor(y1 / cell); gy++) {
        const k = gx * 1000003 + gy
        if (!grid.has(k)) grid.set(k, [])
        grid.get(k).push(item)
      }
    }
  }
  return (x, y) => {
    const list = grid.get(Math.floor(x / cell) * 1000003 + Math.floor(y / cell))
    if (!list) return false
    for (const it of list) {
      if (x < it.x0 || x > it.x1 || y < it.y0 || y > it.y1) continue
      if (inside(x, y, it.edges)) return true
    }
    return false
  }
}

export const TREE_HEIGHT_M = 8
export const TREE_COLOUR = [70, 120, 62]
export const TRUNK_COLOUR = [110, 84, 60]
