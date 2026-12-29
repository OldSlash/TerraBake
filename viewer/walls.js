// Walls as thin bodies standing on the ground along their lines: a top at the wall's
// height, two sides down to the ground and, at the ends of an open line, two end faces.
// As wide as the kind's width in the table below; stone for city walls, concrete
// otherwise. All walls go into one geometry. Cliffs are not bodies: each is a dark band
// 2 m wide lying on the ground along its line, drawn with the flat layers. Pure functions over the reader's arrays, so
// they are tested under Node.

import { CONCRETE, lineRibbon, miters, newBuffer, pack, vertex } from './segments.js'
import { Buckets } from './grow.js'
import { WALL_KINDS } from './reader.js'

export const STONE = [168, 160, 144]
// A cliff is no body: a dark rock band on the ground along its line
export const CLIFF_COLOUR = [96, 92, 88]
export const CLIFF_WIDTH_M = 2
// Width in metres per wall kind: starting values, judged from pictures
export const WALL_WIDTH_M = { unknown: 0.4, wall: 0.4, retaining_wall: 0.8, city_wall: 2.5 }

/** The width and colour of feature f of the wall layer. */
export function wallStyle (layer, f) {
  const kind = WALL_KINDS[layer.kind[f]] || 'unknown'
  const width = WALL_WIDTH_M[kind] ?? WALL_WIDTH_M.unknown
  return { width, colour: kind === 'city_wall' ? STONE : CONCRETE }
}

function quad (buffer, a, b, c, d) {
  buffer.index.push3(a, b, c)
  buffer.index.push3(b, d, c)
}

/** One part of a wall (x, y in metres, y north) as a body from 0 to `height`; an end face
 * at each end of an open line that is the line's own end (`ends`: [start, end], false at a
 * cut end whose neighbouring piece is not loaded). */
function body (buffer, xs, ys, half, height, colour, ends = [true, true]) {
  const n = xs.length
  const closed = n > 2 && xs[0] === xs[n - 1] && ys[0] === ys[n - 1]
  // a closed line joins its last edge to its first at the shared vertex
  const m = closed
    ? miters([xs[n - 2], ...xs, xs[1]], [ys[n - 2], ...ys, ys[1]]).slice(1, n + 1)
    : miters(xs, ys)
  const edge = side => xs.map((x, i) => [x + side * m[i].x * half * m[i].scale, ys[i] + side * m[i].y * half * m[i].scale])
  const left = edge(1)
  const right = edge(-1)
  // three.js axes: x east, y up, z south
  const top = buffer.next
  for (let i = 0; i < n; i++) {
    vertex(buffer, left[i][0], height, -left[i][1], colour)
    vertex(buffer, right[i][0], height, -right[i][1], colour)
  }
  for (let i = 0; i < n - 1; i++) quad(buffer, top + 2 * i, top + 2 * i + 1, top + 2 * i + 2, top + 2 * i + 3)
  for (const side of [left, right]) {
    const base = buffer.next
    for (let i = 0; i < n; i++) {
      vertex(buffer, side[i][0], 0, -side[i][1], colour)
      vertex(buffer, side[i][0], height, -side[i][1], colour)
    }
    for (let i = 0; i < n - 1; i++) quad(buffer, base + 2 * i, base + 2 * i + 1, base + 2 * i + 2, base + 2 * i + 3)
  }
  if (closed) return
  for (const i of [0, n - 1]) {
    if (!ends[i === 0 ? 0 : 1]) continue
    const a = vertex(buffer, left[i][0], 0, -left[i][1], colour)
    const b = vertex(buffer, left[i][0], height, -left[i][1], colour)
    const c = vertex(buffer, right[i][0], 0, -right[i][1], colour)
    const d = vertex(buffer, right[i][0], height, -right[i][1], colour)
    quad(buffer, a, b, c, d)
  }
}

// of its length a wall lies over water that is no wall; three of five places are so much, whatever the last bits say
const OVER_WATER = 0.6 - 1e-6

/**
 * The walls that are the parapet of a bridge, which its deck has already: they run along a deck, at its edge or on it,
 * over most of their length, and over water, where no wall stands on the ground. One that lies over water for most of its
 * length may be farther from the deck, which is often drawn narrower than its bridge. `decks`: the edges of the decks,
 * [x1, y1, x2, y2, half width] one after another in the layer's units (segments.js `ribbonNumbers`); `isWet` (x, y in
 * metres).
 */
export function parapetWalls (layer, unit, decks, isWet) {
  const out = new Set()
  const cell = 50 / unit
  const near = 1.5 / unit
  const far = 8 / unit
  const grid = new Buckets(take => {
    for (let k = 0; k < decks.length; k += 5) {
      const more = decks[k + 4] + far
      const gx1 = Math.floor((Math.max(decks[k], decks[k + 2]) + more) / cell)
      const gy0 = Math.floor((Math.min(decks[k + 1], decks[k + 3]) - more) / cell)
      const gy1 = Math.floor((Math.max(decks[k + 1], decks[k + 3]) + more) / cell)
      for (let gx = Math.floor((Math.min(decks[k], decks[k + 2]) - more) / cell); gx <= gx1; gx++) for (let gy = gy0; gy <= gy1; gy++) take(gx * 1000003 + gy, k)
    }
  })
  const along = (x, y, dx, dy, beside) => {
    if (!grid.at(Math.floor(x / cell) * 1000003 + Math.floor(y / cell))) return false
    for (let i = grid.from; i < grid.to; i++) {
      const k = grid.values[i]
      const ex = decks[k + 2] - decks[k]
      const ey = decks[k + 3] - decks[k + 1]
      const long = Math.hypot(ex, ey)
      const s = ((x - decks[k]) * ex + (y - decks[k + 1]) * ey) / (long || 1)
      if (Math.abs(ex * dx + ey * dy) > 0.97 * long && s >= -beside && s <= long + beside && Math.abs((x - decks[k]) * ey - (y - decks[k + 1]) * ex) < (decks[k + 4] + beside) * long) return true
    }
    return false
  }
  for (let f = 0; f < layer.featureCount; f++) {
    if (isCliff(layer, f)) continue
    let whole = 0
    let on = 0
    let wet = 0
    let over = 0
    for (let p = layer.partOffsets[f]; p < layer.partOffsets[f + 1]; p++) {
      for (let v = layer.vertexOffsets[p]; v + 1 < layer.vertexOffsets[p + 1]; v++) {
        const dx = layer.x[v + 1] - layer.x[v]
        const dy = layer.y[v + 1] - layer.y[v]
        const long = Math.hypot(dx, dy)
        if (!long) continue
        const n = Math.max(1, Math.round(long * unit / 4))
        for (let i = 0; i < n; i++) {
          const t = (i + 0.5) / n
          const x = layer.x[v] + t * dx
          const y = layer.y[v] + t * dy
          whole += long / n
          if (!along(x, y, dx / long, dy / long, far)) continue
          const inWater = isWet(x * unit, y * unit)
          if (inWater) over += long / n
          if (!along(x, y, dx / long, dy / long, near)) continue
          on += long / n
          if (inWater) wet += long / n
        }
      }
    }
    if ((on > 0.7 * whole && wet * unit > 4) || over > OVER_WATER * whole) out.add(f)
  }
  return out
}

const isCliff = (layer, f) => WALL_KINDS[layer.kind[f]] === 'cliff'

/** The bodies of the given walls, cliffs left out: { positions, colours, index, triangles,
 * walls }. */
export function wallGeometry (layer, features, unit) {
  const buffer = newBuffer()
  let walls = 0
  for (const f of features) {
    if (isCliff(layer, f)) continue
    const height = layer.columns.height_dm ? layer.columns.height_dm[f] / 10 : 0
    if (!(height > 0)) continue
    const { width, colour } = wallStyle(layer, f)
    for (let p = layer.partOffsets[f]; p < layer.partOffsets[f + 1]; p++) {
      const xs = []
      const ys = []
      for (let v = layer.vertexOffsets[p]; v < layer.vertexOffsets[p + 1]; v++) {
        const x = layer.x[v] * unit
        const y = layer.y[v] * unit
        if (xs.length && x === xs[xs.length - 1] && y === ys[ys.length - 1]) continue
        xs.push(x)
        ys.push(y)
      }
      const ends = [!(layer.cutStart && layer.cutStart[p]), !(layer.cutEnd && layer.cutEnd[p])]
      if (xs.length >= 2) body(buffer, xs, ys, width / 2, height, colour, ends)
    }
    walls++
  }
  return { ...pack(buffer), walls }
}

/** The cliffs among the given walls as flat bands on the plane, CLIFF_WIDTH_M wide along
 * each part: { positions, colours, index, triangles, cliffs }. Drawn like a flat layer:
 * cut to the ground when there is terrain, without writing depth. */
export function cliffGeometry (layer, features, unit) {
  const buffer = newBuffer()
  let cliffs = 0
  for (const f of features) {
    if (!isCliff(layer, f)) continue
    for (let p = layer.partOffsets[f]; p < layer.partOffsets[f + 1]; p++) {
      const xs = []
      const ys = []
      for (let v = layer.vertexOffsets[p]; v < layer.vertexOffsets[p + 1]; v++) {
        const x = layer.x[v] * unit
        const y = layer.y[v] * unit
        if (xs.length && x === xs[xs.length - 1] && y === ys[ys.length - 1]) continue
        xs.push(x)
        ys.push(y)
      }
      if (xs.length >= 2) lineRibbon(buffer, xs, ys, CLIFF_WIDTH_M / 2, 0, CLIFF_COLOUR)
    }
    cliffs++
  }
  return { ...pack(buffer), cliffs }
}
