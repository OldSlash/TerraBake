// Where the lines of the segment layer meet, as a pure function over the reader's arrays (tested under
// Node); what is made of it is in joints.js.
//
// The file names no meeting points: two lines meet where the end of one lies at the place of a vertex
// of the other, at the same height. The lines are simplified to a metre, which drops the vertex of a
// line that goes straight on through a junction, so an end within a metre of the middle of an edge
// lies on it too, and two lines off the ground that cross at one height meet where they cross. What
// shares no place, or lies a step higher or lower, does not meet.

import { free } from './free.js'
import { Grow } from './grow.js'
import { lengthOf, listOf } from './lists.js'
import { hiddenEdges } from './segments.js'

/** Heights that differ by more than so many metres do not meet. */
export const LEVEL_M = 0.3
/** So near to the middle of an edge, in metres, an end lies on it. */
export const REACH_M = 1
/** What a line does at a meeting point: it goes on through it, begins or ends there. */
export const [THROUGH, START, END] = [0, 1, 2]

const CELL_M = 32 // of the grid the ends are looked for in
const OWN_M = 10 // a line does not meet itself nearer than this along it
const LEVEL = 10 * LEVEL_M + 1e-6 // in the file's decimetres

const spread = (i, j) => { const k = Math.imul(i, 0x9e3779b1) ^ Math.imul(j, 0x85ebca6b); return k ^ (k >>> 15) }

// Places by their coordinates -> 0, 1, 2, ... in the order they come; there is room for `room` of them.
class Places {
  constructor (room) {
    let size = 1024
    while (size < 2 * room) size *= 2
    this.mask = size - 1
    this.slots = new Int32Array(size)
    // a bit for every place by its hash: most vertices are at none, which is seen without looking for them
    this.some = new Uint32Array(32768)
    this.x = new Float64Array(room)
    this.y = new Float64Array(room)
    this.count = 0
  }

  // the slot a place has, or the free one it would take
  slot (x, y) {
    let k = spread(x | 0, y | 0) & this.mask
    for (let n = this.slots[k]; n; n = this.slots[k = (k + 1) & this.mask]) if (this.x[n - 1] === x && this.y[n - 1] === y) return k
    return k
  }

  add (x, y) {
    const k = this.slot(x, y)
    if (!this.slots[k]) {
      this.x[this.count] = x
      this.y[this.count] = y
      this.slots[k] = ++this.count
      const h = spread(x | 0, y | 0)
      this.some[(h >>> 5) & 32767] |= 1 << (h & 31)
    }
    return this.slots[k] - 1
  }

  find (x, y) {
    const h = spread(x | 0, y | 0)
    return this.some[(h >>> 5) & 32767] & (1 << (h & 31)) ? this.slots[this.slot(x, y)] - 1 : -1
  }
}

// Numbers by the cell of a grid: `heads` the last one put into a cell, `next` the one before it. Two cells
// may share a list.
class Cells {
  constructor () {
    this.heads = new Int32Array(65536).fill(-1)
    this.next = new Grow(Int32Array)
    this.values = new Grow(Int32Array)
  }

  head (i, j) { return this.heads[spread(i, j) & 65535] }

  put (i, j, value) {
    const k = spread(i, j) & 65535
    this.next.push(this.heads[k])
    this.values.push(value)
    this.heads[k] = this.values.length - 1
  }
}

/**
 * The meeting points of a segment layer: { starts, vertices, along, does, features, parts }: the point
 * k has the members starts[k] to starts[k + 1]; a member is a line at its vertex `vertices` (over the
 * layer), or `along` of the way from it to the next one (0 to 1), and what it `does` there. `ofEnds` (part,
 * 0 for its start or 1 for its end -> whether that end is asked for): only the places of these, with who has a
 * vertex there.
 */
export function meetingPoints (layer, unit, ofEnds = null) {
  const { partOffsets, vertexOffsets, x, y } = layer
  const parts = partOffsets[layer.featureCount]
  const zs = layer.columns.zs
  const last = p => vertexOffsets[p + 1] - 1
  const cut = (codes, p) => Boolean(codes && codes[p])
  const isFlat = new Uint8Array(layer.featureCount)
  // the height of every vertex, in the file's decimetres
  const heights = new Float64Array(x.length)
  let room = 2 * parts
  for (let f = 0; f < layer.featureCount; f++) {
    const n = lengthOf(zs, f)
    isFlat[f] = n ? 0 : 1
    if (!n) continue
    room += 2 * n
    const own = listOf(zs, f)
    const v0 = vertexOffsets[partOffsets[f]]
    for (let k = 0; k < n && v0 + k < heights.length; k++) heights[v0 + k] = Number(own[k])
  }
  // whether a line stays at one place from vertex v to vertex w
  const same = (v, w) => { while (v < w && x[v] === x[v + 1] && y[v] === y[v + 1]) v++; return v === w }
  const heightAlong = (v, t) => heights[v] + t * (heights[v + 1] - heights[v])
  const cell = CELL_M / unit
  const reach = REACH_M / unit

  // the places where a line begins or ends, and the vertices of what is off the ground
  const places = new Places(room)
  for (let f = 0; f < layer.featureCount; f++) {
    for (let p = partOffsets[f]; p < partOffsets[f + 1]; p++) {
      const a = vertexOffsets[p]
      const b = last(p)
      if (b <= a) continue
      if (!cut(layer.cutStart, p) && (!ofEnds || ofEnds(p, 0))) places.add(x[a], y[a])
      if (!cut(layer.cutEnd, p) && (!ofEnds || ofEnds(p, 1))) places.add(x[b], y[b])
      if (!ofEnds && !isFlat[f]) for (let v = a + 1; v < b; v++) if (heights[v] !== 0) places.add(x[v], y[v])
    }
  }
  const crossed = ofEnds ? [] : crossings()

  // who is at each place: chains of members, the last one first
  const heads = new Int32Array(places.count).fill(-1)
  const ends = new Uint8Array(places.count)
  const next = new Grow(Int32Array, 1024)
  // of the members: vertex, feature and part; along and height; and what they do
  const members = new Grow(Uint32Array, 4096)
  const reals = new Grow(Float64Array, 2048)
  const deeds = new Grow(Uint8Array, 1024)
  const join = (place, f, p, vertex, along, does, h) => {
    next.push(heads[place])
    heads[place] = next.length - 1
    members.push3(vertex, f, p)
    reals.push2(along, h)
    deeds.push(does)
  }
  for (let f = 0; f < layer.featureCount; f++) {
    for (let p = partOffsets[f]; p < partOffsets[f + 1]; p++) {
      const a = vertexOffsets[p]
      const b = last(p)
      if (b <= a) continue
      for (let v = a; v <= b; v++) {
        const place = places.find(x[v], y[v])
        if (place < 0) continue
        if ((v === a && cut(layer.cutStart, p)) || (v === b && cut(layer.cutEnd, p))) continue
        // a vertex that is there twice is one place of its line: the end, if it is one
        if ((v !== b && v > a && x[v] === x[v - 1] && y[v] === y[v - 1]) || (v > a && v < b && same(v, b))) continue
        const does = v === a ? START : v === b ? END : THROUGH
        if (does) ends[place] = 1
        join(place, f, p, v, 0, does, heights[v])
      }
    }
  }
  if (!ofEnds) nearEdges()
  for (const [place, ...member] of crossed) join(place, ...member)
  return byHeight()

  // the members of a place that lie at one height are a point of their own
  function byHeight () {
    const starts = new Grow(Uint32Array, 1024)
    const out = new Grow(Uint32Array, 1024)
    const here = []
    starts.push(0)
    const links = next.list
    const high = reals.list
    for (let place = 0; place < places.count; place++) {
      if (heads[place] < 0 || links[heads[place]] < 0) continue
      // from the lowest to the highest, and of those at one height the first that came
      let n = 0
      for (let m = heads[place]; m >= 0; m = links[m]) {
        const h = high[2 * m + 1]
        let k = n++
        for (; k > 0 && (high[2 * here[k - 1] + 1] > h || (high[2 * here[k - 1] + 1] === h && here[k - 1] > m)); k--) here[k] = here[k - 1]
        here[k] = m
      }
      for (let i = 0, j; i < n; i = j) {
        for (j = i + 1; j < n && high[2 * here[j] + 1] - high[2 * here[j - 1] + 1] <= LEVEL;) j++
        if (j - i < 2) continue
        for (let k = i; k < j; k++) out.push(here[k])
        starts.push(out.length)
      }
    }
    const column = (List, from, width, k) => {
      const list = new List(out.length)
      for (let n = 0; n < list.length; n++) list[n] = from[width * out.list[n] + k]
      return list
    }
    const table = { starts: starts.take(), vertices: column(Uint32Array, members.list, 3, 0), along: column(Float32Array, high, 2, 0), does: column(Uint8Array, deeds.list, 1, 0), features: column(Uint32Array, members.list, 3, 1), parts: column(Uint32Array, members.list, 3, 2) }
    // some ten megabytes of a city, which would lie there until the collector comes
    free(heights, places.slots, places.some, places.x, places.y, heads, ends, links, high, members.list, deeds.list, out.list)
    return table
  }

  // where the middles of two edges of roads off the ground cross at one height: members, each with its place
  function crossings () {
    const edges = new Grow(Uint32Array) // feature, part and vertex one after another
    let covered = new Uint8Array(64)
    const cells = new Cells()
    const out = []
    for (let f = 0; f < layer.featureCount; f++) {
      if (isFlat[f] || layer.kind[f] !== 1) continue
      const v0 = vertexOffsets[partOffsets[f]]
      const bare = !lengthOf(layer.columns.spans, f)
      if (!bare) covered = hiddenEdges(layer, f, covered)
      for (let p = partOffsets[f]; p < partOffsets[f + 1]; p++) {
        for (let v = vertexOffsets[p]; v < last(p); v++) {
          if ((bare || !covered[v - v0]) && (heights[v] !== 0 || heights[v + 1] !== 0)) edges.push3(f, p, v)
        }
      }
    }
    const list = edges.take()
    for (let n = 0; n < list.length; n += 3) {
      const v = list[n + 2]
      const j0 = Math.min(y[v], y[v + 1])
      const j1 = Math.max(y[v], y[v + 1])
      for (let i = Math.floor(Math.min(x[v], x[v + 1]) / cell); i <= Math.floor(Math.max(x[v], x[v + 1]) / cell); i++) {
        for (let j = Math.floor(j0 / cell); j <= Math.floor(j1 / cell); j++) {
          for (let q = cells.head(i, j); q >= 0; q = cells.next.list[q]) crossing(cells.values.list[q], n, i, j)
          cells.put(i, j, n)
        }
      }
    }
    return out

    function crossing (m, n, i, j) {
      const f = list[m]
      const g = list[n]
      if (f === g) return
      const v = list[m + 2]
      const w = list[n + 2]
      const dx = x[v + 1] - x[v]
      const dy = y[v + 1] - y[v]
      const ex = x[w + 1] - x[w]
      const ey = y[w + 1] - y[w]
      const cx = x[w] - x[v]
      const cy = y[w] - y[v]
      const area = dx * ey - dy * ex
      const long = Math.hypot(dx, dy)
      const wide = Math.hypot(ex, ey)
      if (Math.abs(area) < 0.1 * long * wide) return
      const t = (cx * ey - cy * ex) / area
      const u = (cx * dy - cy * dx) / area
      // beside a vertex the lines meet there or nowhere
      if (Math.min(t, 1 - t) * long < reach || Math.min(u, 1 - u) * wide < reach) return
      const px = x[v] + t * dx
      const py = y[v] + t * dy
      if (Math.floor(px / cell) !== i || Math.floor(py / cell) !== j) return // told in the cell it lies in
      const h = heightAlong(v, t)
      const k = heightAlong(w, u)
      if (Math.abs(h - k) > LEVEL) return
      const place = places.add(px, py)
      out.push([place, f, list[m + 1], v, t, THROUGH, h], [place, g, list[n + 1], w, u, THROUGH, k])
    }
  }

  // the lines that pass a place in the middle of an edge, and have no vertex there
  // the way along a line from its vertex w to a place on its edge v
  function between (w, v, t) {
    const [from, to] = w <= v ? [w, v] : [v + 1, w]
    let long = (w <= v ? t : 1 - t) * Math.hypot(x[v + 1] - x[v], y[v + 1] - y[v])
    for (let n = from; n < to; n++) long += Math.hypot(x[n + 1] - x[n], y[n + 1] - y[n])
    return long
  }

  function nearEdges () {
    const cells = new Cells()
    for (let place = 0; place < ends.length; place++) if (ends[place]) cells.put(Math.floor(places.x[place] / cell), Math.floor(places.y[place] / cell), place)
    // (a call for each edge: a loop that long in one function is slow for long before the browser has compiled it)
    const edge = (f, p, v) => {
      const ax = x[v]
      const ay = y[v]
      const dx = x[v + 1] - ax
      const dy = y[v + 1] - ay
      const long = dx * dx + dy * dy
      if (!long) return
      const i0 = Math.floor((Math.min(ax, ax + dx) - reach) / cell)
      const i1 = Math.floor((Math.max(ax, ax + dx) + reach) / cell)
      for (let i = i0; i <= i1; i++) {
        // the part of the edge over this column of cells
        let y0 = ay
        let y1 = ay + dy
        if (dx && i1 > i0) {
          const s = Math.sign(dx)
          y0 = ay + dy * Math.min(1, Math.max(0, ((s > 0 ? i : i + 1) * cell - s * reach - ax) / dx))
          y1 = ay + dy * Math.min(1, Math.max(0, ((s > 0 ? i + 1 : i) * cell + s * reach - ax) / dx))
        }
        const j1 = Math.floor((Math.max(y0, y1) + reach) / cell)
        for (let j = Math.floor((Math.min(y0, y1) - reach) / cell); j <= j1; j++) {
          for (let q = cells.head(i, j); q >= 0; q = cells.next.list[q]) {
            const place = cells.values.list[q]
            const px = places.x[place] - ax
            const py = places.y[place] - ay
            const t = (px * dx + py * dy) / long
            if (t <= 0 || t >= 1 || (px * dy - py * dx) ** 2 > reach * reach * long) continue
            const h = heightAlong(v, t)
            if (meets(place, f, v, t, h)) join(place, f, p, v, t, THROUGH, h)
          }
        }
      }
    }
    for (let f = 0; f < layer.featureCount; f++) {
      for (let p = partOffsets[f]; p < partOffsets[f + 1]; p++) {
        for (let v = vertexOffsets[p], end = last(p); v < end; v++) edge(f, p, v)
      }
    }
  }

  // whether an end at the place lies at that height, and the line is not there already: it may end on itself,
  // but not `t` along an edge `v` that it reaches within OWN_M of its end, as a hook at its end does
  function meets (place, f, v, t, h) {
    let level = false
    for (let m = heads[place]; m >= 0; m = next.list[m]) {
      const w = members.list[3 * m]
      const does = deeds.list[m]
      if (members.list[3 * m + 1] === f && (!does || w === v || w === v + 1 || between(w, v, t) < OWN_M / unit)) return false
      if (does && Math.abs(reals.list[2 * m + 1] - h) <= LEVEL) level = true
    }
    return level
  }
}

/**
 * What the parts of a layer need of its table (joints.js `withoutBreaks`), each for a layer of its own (prepare.js
 * `cutPacked`): the features from `bounds[k]` to before `bounds[k + 1]`. For every part the same columns, and
 * `list`, the features its layer holds: its own first, and after them those they meet. A point where none of its
 * own is keeps only the members of the others, and who goes on there is told by their `roles` alone.
 */
export function tablesOfParts (table, layer, bounds) {
  const { starts, vertices, along, does, features, parts, chosen, joined, square, roles, ranks, held, streets, ahead } = table
  const { featureCount, partOffsets, vertexOffsets } = layer
  const points = starts.length - 1
  const count = bounds.length - 1
  const partOf = new Uint8Array(featureCount)
  for (let k = 0; k < count; k++) partOf.fill(k, bounds[k], bounds[k + 1])
  // a bit for every part whose layer holds a feature, and for every one that has a line at a point
  const inside = new Uint8Array(featureCount)
  for (let f = 0; f < featureCount; f++) inside[f] = 1 << partOf[f]
  const own = new Uint8Array(points)
  // (Calls for each point here and below, as in `nearEdges`.)
  const owned = k => {
    let bits = 0
    for (let m = starts[k]; m < starts[k + 1]; m++) bits |= 1 << partOf[features[m]]
    own[k] = bits
    if (bits & (bits - 1)) for (let m = starts[k]; m < starts[k + 1]; m++) inside[features[m]] |= bits
  }
  for (let k = 0; k < points; k++) owned(k)
  const there = new Uint8Array(points)
  for (let k = 0; k < points; k++) {
    let bits = 0
    for (let m = starts[k]; m < starts[k + 1]; m++) bits |= inside[features[m]]
    there[k] = bits
  }
  return bounds.slice(0, count).map((from, part) => {
    const to = bounds[part + 1]
    const bit = 1 << part
    let others = 0
    for (let f = 0; f < featureCount; f++) if (inside[f] & bit && partOf[f] !== part) others++
    const list = new Uint32Array(to - from + others)
    for (let f = from; f < to; f++) list[f - from] = f
    for (let f = 0, n = to - from; f < featureCount; f++) if (inside[f] & bit && partOf[f] !== part) list[n++] = f
    // their numbers there, and how far those of their parts and vertices move
    const number = new Int32Array(featureCount)
    const partsBy = new Int32Array(featureCount)
    const verticesBy = new Int32Array(featureCount)
    for (let n = 0, p = 0, v = 0; n < list.length; n++) {
      const f = list[n]
      const p0 = partOffsets[f]
      const p1 = partOffsets[f + 1]
      number[f] = n
      partsBy[f] = p - p0
      verticesBy[f] = v - vertexOffsets[p0]
      p += p1 - p0
      v += vertexOffsets[p1] - vertexOffsets[p0]
    }
    let n = 0
    let members = 0
    for (let k = 0; k < points; k++) {
      if (!(there[k] & bit)) continue
      n++
      for (let m = starts[k]; m < starts[k + 1]; m++) if (inside[features[m]] & bit) members++
    }
    const out = { list, starts: new Uint32Array(n + 1), vertices: new Uint32Array(members), along: new Float32Array(members), does: new Uint8Array(members), roles: new Uint8Array(members), features: new Uint32Array(members), parts: new Uint32Array(members), chosen: new Int32Array(2 * n).fill(-1), joined: new Uint8Array(n), streets: new Uint8Array(n), mine: new Uint8Array(n), square: new Uint8Array(2 * members), ahead: new Float32Array(2 * members), ranks: new Uint8Array(list.length) }
    n = 0
    let at = 0
    const put = k => {
      if (own[k] & bit) {
        // all its members are there
        const by = 2 * (at - starts[k])
        if (chosen[2 * k] >= 0) out.chosen[2 * n] = chosen[2 * k] + by
        if (chosen[2 * k + 1] >= 0) out.chosen[2 * n + 1] = chosen[2 * k + 1] + by
      }
      out.joined[n] = joined[k]
      if (streets) out.streets[n] = streets[k]
      // the first of the parts with a line there draws what belongs to the point
      out.mine[n] = own[k] & bit && !(own[k] & (bit - 1)) ? 1 : 0
      out.starts[n++] = at
      for (let m = starts[k]; m < starts[k + 1]; m++) {
        const f = features[m]
        if (!(inside[f] & bit)) continue
        out.vertices[at] = vertices[m] + verticesBy[f]
        out.along[at] = along[m]
        out.does[at] = does[m]
        out.roles[at] = roles[m]
        out.features[at] = number[f]
        out.parts[at] = parts[m] + partsBy[f]
        if (ahead) out.ahead.set(ahead.subarray(2 * m, 2 * m + 2), 2 * at)
        out.square[2 * at] = square[2 * m]
        out.square[2 * at + 1] = square[2 * m + 1]
        at++
      }
    }
    for (let k = 0; k < points; k++) if (there[k] & bit) put(k)
    out.starts[n] = at
    for (let i = 0; i < list.length; i++) out.ranks[i] = ranks[list[i]]
    if (held) {
      // the lines of a part come in another order: its own first
      const mine = Array.from(held.lines.keys()).filter(i => inside[held.lines[i]] & bit).sort((a, b) => number[held.lines[a]] - number[held.lines[b]] || a - b)
      out.held = { vertices: Uint32Array.from(mine, i => held.vertices[i] + verticesBy[held.lines[i]]), lines: Uint32Array.from(mine, i => number[held.lines[i]]), values: Float64Array.from(mine, i => held.values[i]) }
    }
    free(number, partsBy, verticesBy)
    return out
  })
}

/**
 * The same points in a layer whose features got more vertices, at equal distances along their edges: `added`,
 * from a feature to the place each vertex it had takes among those it has now (road-room.js `withPoints`).
 */
export function withAdded (table, { featureCount, partOffsets, vertexOffsets, added }) {
  if (!added?.size) return table
  const vertices = table.vertices.slice()
  const along = table.along.slice()
  // how many vertices came before each feature
  const before = new Uint32Array(featureCount)
  for (let f = 0, n = 0; f < featureCount; f++) {
    before[f] = n
    const places = added.get(f)
    if (places) n += places[places.length - 1] + 1 - places.length
  }
  for (let m = 0; m < vertices.length; m++) {
    const f = table.features[m]
    const places = added.get(f)
    if (!places) {
      vertices[m] += before[f]
      continue
    }
    const v0 = vertexOffsets[partOffsets[f]]
    const v = vertices[m] + before[f] - v0
    const pieces = along[m] ? places[v + 1] - places[v] : 1
    const n = Math.min(pieces - 1, Math.floor(along[m] * pieces))
    vertices[m] = v0 + places[v] + n
    along[m] = along[m] * pieces - n
  }
  return { ...table, vertices, along }
}

/** What is known of some vertices of a layer, { vertices, bases }, for the vertices it has with points added: a map from a
 * vertex. */
export function onAdded ({ vertices, bases }, before, { partOffsets, vertexOffsets, added }) {
  const out = new Map()
  for (let n = 0, f = 0; n < vertices.length; n++) {
    while (before.vertexOffsets[before.partOffsets[f + 1]] <= vertices[n]) f++
    const k = vertices[n] - before.vertexOffsets[before.partOffsets[f]]
    out.set(vertexOffsets[partOffsets[f]] + (added?.get(f)?.[k] ?? k), bases[n])
  }
  return out
}

/** What is known of some vertices of a layer with points added (`fitRoads`), for the vertices of the layer before: a map
 * from a vertex. */
export function withoutAdded (known, before, { partOffsets, vertexOffsets, added }) {
  const out = new Map()
  if (!known.size) return out
  for (let f = 0; f < before.featureCount; f++) {
    if (!lengthOf(before.columns.zs, f)) continue
    const from = before.vertexOffsets[before.partOffsets[f]]
    const to = before.vertexOffsets[before.partOffsets[f + 1]]
    const first = vertexOffsets[partOffsets[f]]
    const places = added?.get(f)
    for (let k = 0; k < to - from; k++) {
      const v = first + (places ? places[k] : k)
      if (known.has(v)) out.set(from + k, known.get(v))
    }
  }
  return out
}
