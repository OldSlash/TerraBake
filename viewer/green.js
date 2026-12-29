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

import { free } from './free.js'
import { Grow } from './grow.js'
import { onPiece, ribbonClearance } from './segments.js'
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

/** The trees `treesOf` gives, one object each: [{ x, y, size, i, j }]. */
export function placeTrees (...given) {
  const { length, x, y, size, i, j } = treesOf(...given)
  return Array.from({ length }, (_, n) => ({ x: x[n], y: y[n], size: size[n], i: i[n], j: j[n] }))
}

/**
 * The trees of the forest features among `features`: { length, x, y, size, i, j }, a list of numbers each, x and
 * y in units, in the order of their grid cells (j, then i). `clear(x, y)` (in units) returns true where a
 * tree must not stand. `origin`: the scene origin in units, by which the coordinates are
 * moved; the grid is counted from the system's origin whatever it is.
 */
export function treesOf (layer, features, spacing, clear = () => false, origin = [0, 0]) {
  const cells = new Grow(Int32Array) // i and j of each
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
        const c = { x: cell.x - ox, y: cell.y - oy }
        if (c.x < x0 || c.x > x1 || c.y < y0 || c.y > y1) continue
        let odd = false
        for (let e = 0; e < edges.length; e += 2) if (crosses(layer, edges[e], edges[e + 1], c.x, c.y)) odd = !odd
        if (odd && !clear(c.x, c.y)) cells.push2(i, j)
      }
    }
  }
  // in the order of their cells, whatever the order of the forest pieces
  const length = cells.length / 2
  const own = cells.take()
  let [i0, i1, j0] = [Infinity, -Infinity, Infinity]
  for (let n = 0; n < length; n++) {
    i0 = Math.min(i0, own[2 * n])
    i1 = Math.max(i1, own[2 * n])
    j0 = Math.min(j0, own[2 * n + 1])
  }
  const wide = i1 - i0 + 1
  const order = new Float64Array(length)
  for (let n = 0; n < length; n++) order[n] = (own[2 * n + 1] - j0) * wide + own[2 * n] - i0
  order.sort()
  free(own)
  const out = { length, x: new Float64Array(length), y: new Float64Array(length), size: new Float64Array(length), i: new Int32Array(length), j: new Int32Array(length) }
  for (let n = 0; n < length; n++) {
    const i = out.i[n] = order[n] % wide + i0
    const j = out.j[n] = Math.floor(order[n] / wide) + j0
    const { x, y, size } = treeCandidate(i, j, spacing)
    out.x[n] = x - ox
    out.y[n] = y - oy
    out.size[n] = size
  }
  free(order)
  return out
}

/**
 * Trees that may stand, from which what lies there strikes out its own. A city is gone through once, one
 * feature after another, and nothing is kept of it: only the trees lie in squares of `cell` units.
 * `trees`: as `treesOf` gives them, or a list of { x, y }.
 */
export class Standing {
  constructor (trees, cell = 1000) {
    const { x, y } = this.at = Array.isArray(trees) ? { x: Float64Array.from(trees, t => t.x), y: Float64Array.from(trees, t => t.y) } : trees
    let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity]
    for (let n = 0; n < trees.length; n++) {
      if (x[n] < x0) x0 = x[n]
      if (x[n] > x1) x1 = x[n]
      if (y[n] < y0) y0 = y[n]
      if (y[n] > y1) y1 = y[n]
    }
    const [west, south] = [Math.floor(x0 / cell), Math.floor(y0 / cell)]
    const [w, h] = trees.length ? [Math.floor(x1 / cell) - west + 1, Math.floor(y1 / cell) - south + 1] : [0, 0]
    Object.assign(this, { trees, cell, west, south, w, h, first: new Int32Array(w * h).fill(-1), next: new Int32Array(trees.length), gone: new Uint8Array(trees.length) })
    for (let n = 0; n < trees.length; n++) {
      const k = (Math.floor(y[n] / cell) - south) * w + Math.floor(x[n] / cell) - west
      this.next[n] = this.first[k]
      this.first[k] = n
    }
  }

  // every tree in the squares of a box that still stands, until `act` says that this is enough
  #within (x0, y0, x1, y1, act) {
    const { cell, west, south, w, h, first, next, gone } = this
    const [i0, i1] = [Math.max(0, Math.floor(x0 / cell) - west), Math.min(w - 1, Math.floor(x1 / cell) - west)]
    const [j0, j1] = [Math.max(0, Math.floor(y0 / cell) - south), Math.min(h - 1, Math.floor(y1 / cell) - south)]
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) for (let n = first[j * w + i]; n >= 0; n = next[n]) if (!gone[n] && act(n)) return true
    return false
  }

  /** Whether a tree may stand within `more` units of feature f: told by the squares. */
  beside (layer, f, more = 0) {
    const [x0, y0, x1, y1] = boxOf(layer, f)
    return this.#within(x0 - more, y0 - more, x1 + more, y1 + more, () => true)
  }

  /** Those inside one of the features go, by the even-odd rule (`polygonClearance`). */
  clearPolygons (layer, features) {
    for (const f of features) {
      const [x0, y0, x1, y1] = boxOf(layer, f)
      this.#within(x0, y0, x1, y1, n => {
        const [x, y] = [this.at.x[n], this.at.y[n]]
        if (!(x < x0 || x > x1 || y < y0 || y > y1) && insideOf(layer, f, x, y)) this.gone[n] = 1
      })
    }
  }

  /** Those on ribbons go: five numbers a piece, one piece after the other (`ribbonClearance`). */
  clearRibbons (pieces) {
    for (let k = 0; k < pieces.length; k += 5) {
      const x1 = pieces[k]
      const y1 = pieces[k + 1]
      const x2 = pieces[k + 2]
      const y2 = pieces[k + 3]
      const half = pieces[k + 4]
      this.#within(Math.min(x1, x2) - half, Math.min(y1, y2) - half, Math.max(x1, x2) + half, Math.max(y1, y2) + half, n => {
        const [x, y] = [this.at.x[n], this.at.y[n]]
        if (onPiece(pieces, k, x, y)) this.gone[n] = 1
      })
    }
  }

  /** Those at a place, x and y in units, that `taken` names go. */
  clear (taken) {
    const { at: { x, y }, gone } = this
    for (let n = 0; n < gone.length; n++) if (!gone[n] && taken(x[n], y[n])) gone[n] = 1
  }

  /** The trees that are left, in their order. */
  left () {
    const { trees, gone } = this
    const stands = (_, n) => !gone[n]
    if (Array.isArray(trees)) return trees.filter(stands)
    const left = Object.fromEntries(['x', 'y', 'size', 'i', 'j'].map(key => [key, trees[key].filter(stands)]))
    return { length: left.x.length, ...left }
  }
}

// The box around a feature: [x0, y0, x1, y1].
function boxOf ({ x, y, partOffsets, vertexOffsets }, f) {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity]
  for (let v = vertexOffsets[partOffsets[f]]; v < vertexOffsets[partOffsets[f + 1]]; v++) {
    if (x[v] < x0) x0 = x[v]
    if (x[v] > x1) x1 = x[v]
    if (y[v] < y0) y0 = y[v]
    if (y[v] > y1) y1 = y[v]
  }
  return [x0, y0, x1, y1]
}

// Whether a point lies inside feature f by the even-odd rule over all its rings.
function insideOf (layer, f, x, y) {
  let odd = false
  for (let p = layer.partOffsets[f]; p < layer.partOffsets[f + 1]; p++) {
    const a = layer.vertexOffsets[p]
    const b = layer.vertexOffsets[p + 1]
    for (let v = a; v < b; v++) if (crosses(layer, v, v + 1 < b ? v + 1 : a, x, y)) odd = !odd
  }
  return odd
}

// The test against drawn ribbons lives with the ribbons; it is offered here as well.
export { ribbonClearance }

/**
 * A test for tree positions against polygons (water, buildings): returns clear(x, y), true
 * when the point (in units) lies inside one of the given features by the even-odd rule.
 */
export function polygonClearance (layer, features, cell = 2000) {
  const grid = new Map()
  for (const f of features) {
    const [x0, y0, x1, y1] = boxOf(layer, f)
    const item = { x0, y0, x1, y1, f }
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
      if (insideOf(layer, it.f, x, y)) return true
    }
    return false
  }
}

export const TREE_HEIGHT_M = 8
export const TREE_COLOUR = [70, 120, 62]
export const TRUNK_COLOUR = [110, 84, 60]
