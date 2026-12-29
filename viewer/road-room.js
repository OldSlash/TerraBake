// The roads as they are drawn, from the segment layer (pure functions, tested under Node), for every look.
//
// The file holds the lines of the data and, as spans of their own (`CORRECTED` of reader.js), what the bake has corrected of them: how wide a road
// is, how far to its left it lies, and beside which edges of a deck another goes on: a kerb stands there and no parapet. Here the two are taken apart
// (`asMapped`), for lines meet and lie on the ground as the data have them, and the lines that are drawn are made of both (`drawnRoads`).
// Nothing else is worked out but on whose ground the walk of a deck stands: on that its road stands on (`rides`).

import { Buckets, Grow } from './grow.js'
import { lengthOf, listOf, Lists, ownLists, setList } from './lists.js'
import { edgeStates, halfWidth, segmentStyle, vertexHeights } from './segments.js'
import { CORRECTED, SPAN_FIELDS } from './reader.js'

const WIDTH = 4 // the span kind of a width, in decimetres
const POINTS = 30 // m between the points of a long edge of a deck
const CELL = 60 // m, of the grid of edges
const ALONG = 0.97 // the least cosine between lines that run side by side
const WALK_LEVEL = 0.5 // m, the most the heights of a walk and of its road differ, for it has the road's in the file
const DECK_GAP = 10 // m, the widest between two ways of a bridge the data say the kind of: they stand on one ground
const WALK_GAP = 7.5 // m, the same between a walk and the road of its deck
const RAIL_BED = 1.15 // a bed is drawn a little wider than its class
const [WALK, RAILS] = [1, 2] // what a line is, 0 a road
/** The column of lists `asMapped` puts the spans of the corrections in, for `drawnRoads`. */
export const DRAWN = 'corrections'

/** The layer of a file with corrections with the spans of the data alone, and those of the corrections in the column `DRAWN`. */
export function asMapped (layer) {
  const { featureCount, columns } = layer
  if (!columns.spans) return layer
  const [spans, drawn] = [new Column(featureCount), new Column(featureCount)]
  for (let f = 0; f < featureCount; f++) {
    if (lengthOf(columns.spans, f)) {
      const list = listOf(columns.spans, f)
      for (let i = 0; i < list.length; i++) (list[i - i % SPAN_FIELDS] < CORRECTED.first ? spans : drawn).values.push(list[i])
    }
    spans.end(f)
    drawn.end(f)
  }
  return { ...layer, columns: { ...columns, spans: spans.take(), [DRAWN]: drawn.take() } }
}

// Lists of whole numbers of the rows of a layer, put in one after the other.
class Column {
  constructor (count) { Object.assign(this, { ends: new Uint32Array(count), values: new Grow(Int32Array) }) }

  end (f) { this.ends[f] = this.values.length }

  take () { return new Lists(this.ends, this.values.take()) }
}

/** A layer of `asMapped` as [the lines of the data, the column `DRAWN` or null]. */
export function apart (layer) {
  const { [DRAWN]: drawn = null, ...columns } = layer.columns
  return [{ ...layer, columns }, drawn]
}

/**
 * The lines as they are drawn: { ...layer, x, y, joined, rides }, of a map with corrections (`drawn`, the column `DRAWN`) with points along the long
 * edges of decks (`withPoints`), for the corrections change at them, every vertex at its corrected place and every edge as wide as it was
 * corrected. `joined`: a map from a feature to the bits of its edges (`CORRECTED.beside`); `rides`, of the vertices of walks on the deck of a road the
 * place on that: a map from a vertex to [the road, its vertex before that place, how far on to the next, 0 to 1]. The given layer stays as it is.
 */
export function drawnRoads (given, unit, drawn = null) {
  if (!drawn) return { ...given, joined: new Map(), rides: ridesOf(given, unit) }
  const layer = withPoints(given, unit)
  const { featureCount, partOffsets, vertexOffsets } = layer
  const x = Float64Array.from(layer.x)
  const y = Float64Array.from(layer.y)
  const spans = ownLists(layer.columns.spans)
  const joined = new Map()
  for (let f = 0; f < featureCount; f++) {
    if (!lengthOf(drawn, f)) continue
    const list = listOf(drawn, f)
    const v0 = vertexOffsets[partOffsets[f]]
    const last = vertexOffsets[partOffsets[f + 1]] - 1 - v0
    let widths = null
    let bits = null
    const shifts = []
    const apart = []
    for (let i = 0; i < list.length; i += SPAN_FIELDS) {
      const [kind, value, from] = [list[i], list[i + 1], list[i + 2]]
      // a range from 0 to 0 is the whole line, but where a single vertex is told of
      const to = list[i + 3] || (kind === CORRECTED.east || kind === CORRECTED.north ? 0 : last)
      if (kind === CORRECTED.beside) (bits ??= new Uint8Array(last)).fill(value, from, to)
      else if (kind === CORRECTED.width) (widths ??= new Int32Array(last)).fill(value, from, to)
      else if (kind === CORRECTED.shift) shifts.push([value * CORRECTED.unitM, from, list[i + 3]])
      else if (kind === CORRECTED.east) apart.push(i)
      else if (kind === CORRECTED.north) apart.push(i)
    }
    if (shifts.length) shift(layer, unit, f, shifts, x, y)
    for (const i of apart) {
      const [kind, value, from] = [list[i], list[i + 1], list[i + 2]]
      if (kind === CORRECTED.east) x[v0 + from] += value * CORRECTED.unitM / unit
      else y[v0 + from] += value * CORRECTED.unitM / unit
    }
    if (widths) setList(spans, f, withWidths(listOf(spans, f), widths))
    if (bits) joined.set(f, bits)
  }
  return { ...layer, x, y, columns: { ...layer.columns, spans }, joined, rides: ridesOf(layer, unit) }
}

/**
 * The layer with points added along the long edges of its decks, so that a deck can follow what
 * comes and goes beside it. The lines, the heights along them and the edges' spans stay the
 * same. An edge on the ground at both ends gets none: a point at height 0 is tied to the ground.
 * `added`: from a feature that got some to the place of each vertex it had among those it has now.
 */
export function withPoints (layer, unit) {
  const x = new Grow(Float64Array)
  const y = new Grow(Float64Array)
  const vertexOffsets = new Grow(Float64Array)
  vertexOffsets.push(0)
  const spans = layer.columns.spans ? ownLists(layer.columns.spans) : null
  const zs = layer.columns.zs ? ownLists(layer.columns.zs) : null
  const added = new Map()
  for (let f = 0; f < layer.featureCount; f++) {
    const v0 = layer.vertexOffsets[layer.partOffsets[f]]
    if (!lengthOf(layer.columns.spans, f)) {
      // no bridge, no points
      const n = layer.vertexOffsets[layer.partOffsets[f + 1]] - v0
      const by = x.more(n) - v0
      y.more(n)
      const toX = x.list
      const toY = y.list
      for (let v = v0; v < v0 + n; v++) {
        toX[by + v] = layer.x[v]
        toY[by + v] = layer.y[v]
      }
      for (let p = layer.partOffsets[f]; p < layer.partOffsets[f + 1]; p++) vertexOffsets.push(by + layer.vertexOffsets[p + 1])
      continue
    }
    const edges = edgeStates(layer, f)
    const heights = vertexHeights(layer, f)
    const start = x.length
    const at = [] // where each vertex of the feature went
    const high = []
    for (let p = layer.partOffsets[f]; p < layer.partOffsets[f + 1]; p++) {
      for (let v = layer.vertexOffsets[p]; v < layer.vertexOffsets[p + 1]; v++) {
        const k = v - v0
        at.push(x.length - start)
        x.push(layer.x[v])
        y.push(layer.y[v])
        high.push(heights[k] * 10)
        if (v + 1 === layer.vertexOffsets[p + 1] || !edges[k].bridge || edges[k].tunnel || (heights[k] === 0 && heights[k + 1] === 0)) continue
        const dx = layer.x[v + 1] - layer.x[v]
        const dy = layer.y[v + 1] - layer.y[v]
        const n = Math.round(Math.hypot(dx, dy) * unit / POINTS)
        for (let i = 1; i < n; i++) {
          x.push(layer.x[v] + dx * i / n)
          y.push(layer.y[v] + dy * i / n)
          high.push((heights[k] + (heights[k + 1] - heights[k]) * i / n) * 10)
        }
      }
      vertexOffsets.push(x.length)
    }
    if (high.length === at.length) continue
    added.set(f, at)
    if (zs) setList(zs, f, high)
    if (spans) setList(spans, f, listOf(spans, f).map((value, i) => (i % SPAN_FIELDS >= 2 ? at[value] : value)))
  }
  const columns = { ...layer.columns }
  if (spans) columns.spans = spans
  if (zs) columns.zs = zs
  return { ...layer, x: x.take(), y: y.take(), vertexOffsets: vertexOffsets.take(), columns, added }
}

// Moves the vertices of a line to the left of the way: `shifts` are stretches [metres, first vertex, last], between two of which the shift goes over from
// the one to the other, evenly by the length of the way; one alone from 0 to 0 is the whole line. Each vertex goes square to the way
// from the one before it to the one behind it in its part, by the places of the data.
function shift (layer, unit, f, shifts, x, y) {
  const { partOffsets, vertexOffsets } = layer
  const v0 = vertexOffsets[partOffsets[f]]
  const by = offsets(layer, f, shifts)
  for (let p = partOffsets[f]; p < partOffsets[f + 1]; p++) {
    for (let v = vertexOffsets[p]; v < vertexOffsets[p + 1]; v++) {
      const own = by[v - v0]
      if (!own) continue
      const a = Math.max(vertexOffsets[p], v - 1)
      const b = Math.min(vertexOffsets[p + 1] - 1, v + 1)
      const dx = layer.x[b] - layer.x[a]
      const dy = layer.y[b] - layer.y[a]
      const length = Math.hypot(dx, dy)
      if (!length) continue
      x[v] = layer.x[v] - dy / length * own / unit
      y[v] = layer.y[v] + dx / length * own / unit
    }
  }
}

// How many metres each vertex of a line goes to the left by `shifts` (`shift`).
function offsets ({ x, y, partOffsets, vertexOffsets }, f, shifts) {
  const v0 = vertexOffsets[partOffsets[f]]
  const last = vertexOffsets[partOffsets[f + 1]] - 1 - v0
  if (shifts.length === 1 && shifts[0][2] === 0) shifts[0][2] = last
  const by = new Float64Array(last + 1)
  const long = v => Math.hypot(x[v0 + v + 1] - x[v0 + v], y[v0 + v + 1] - y[v0 + v])
  shifts.forEach(([own, from, to], k) => {
    by.fill(own, from, to + 1)
    if (!k) return
    const [before, , left] = shifts[k - 1]
    let all = 0
    for (let v = left; v < from; v++) all += long(v)
    let gone = 0
    for (let v = left + 1; v < from; v++) {
      gone += long(v - 1)
      by[v] = before + (own - before) * (gone / all)
    }
  })
  return by
}

/**
 * What is drawn of a line that tiles have in pieces, for the line as it is joined: the list of the column `DRAWN`. `pieces`, one after the other, and
 * `line`: { parts: [[xs, ys], ...], spans, zs }, the pieces with `drawn`, their own lists. Every list counts the vertices of its own piece with the points along its
 * decks, which the joined line has in other places; so each is laid along the way and read off again at the vertices of the line.
 */
export function drawnOfPieces (pieces, line, unit) {
  const list = pieces[0].drawn ?? []
  // what is said of every piece as a whole, and the same of each, is so of the line
  if (pieces.every(({ drawn }) => (drawn?.length ?? 0) === list.length && list.every((v, k) => v === drawn[k] && (k % SPAN_FIELDS < 2 || !v)))) return list
  const { shift: SHIFT, east: EAST, north: NORTH, beside: BESIDE, width: WIDE } = CORRECTED
  // the line with its points: how far along the way each vertex lies, and where its parts begin
  const along = ({ parts, spans, zs }) => {
    if (!spans?.length) {
      const [begins, at] = [new Set(), []]
      for (const [xs, ys] of parts) {
        begins.add(at.length)
        for (let v = 0; v < xs.length; v++) at.push(at.length ? at[at.length - 1] + (v && Math.hypot(xs[v] - xs[v - 1], ys[v] - ys[v - 1])) : 0)
      }
      const x = parts.length > 1 ? parts.flatMap(([xs]) => xs) : parts[0][0]
      const y = parts.length > 1 ? parts.flatMap(([, ys]) => ys) : parts[0][1]
      return { layer: { x, y, partOffsets: [0, parts.length], vertexOffsets: [...begins, at.length] }, begins, at }
    }
    const layer = withPoints({ featureCount: 1, partOffsets: [0, parts.length], vertexOffsets: parts.reduce((all, [xs]) => [...all, all.at(-1) + xs.length], [0]), x: parts.flatMap(([xs]) => xs), y: parts.flatMap(([, ys]) => ys), columns: { spans: [spans ?? []], zs: [zs ?? []] } }, unit)
    const begins = new Set(Array.from(layer.vertexOffsets).slice(0, -1))
    const at = [0]
    for (let v = 1; v < layer.x.length; v++) at.push(at[v - 1] + (begins.has(v) ? 0 : Math.hypot(layer.x[v] - layer.x[v - 1], layer.y[v] - layer.y[v - 1])))
    return { layer, begins, at }
  }
  const places = [] // of every vertex of the pieces [along the way, metres to the left, east, north]
  const edges = [] // and of every edge [from, to, width, bits]
  let from = 0
  for (const { drawn, ...piece } of pieces) {
    const { layer, at } = along(piece)
    const last = at.length - 1
    const [shifts, widths, bits, east, north] = [[], new Int32Array(last), new Int32Array(last), new Int32Array(last + 1), new Int32Array(last + 1)]
    for (let i = 0; i < (drawn?.length ?? 0); i += SPAN_FIELDS) {
      const [kind, value, a, b] = drawn.slice(i, i + SPAN_FIELDS)
      if (kind === SHIFT) shifts.push([value, a, b])
      else if (kind === EAST) east[a] = value
      else if (kind === NORTH) north[a] = value
      else (kind === WIDE ? widths : bits).fill(value, a, b || last)
    }
    const by = offsets(layer, 0, shifts)
    at.forEach((s, v) => {
      places.push([from + s, by[v], east[v], north[v]])
      if (v < last) edges.push([from + s, from + at[v + 1], widths[v], bits[v]])
    })
    from += at[last]
  }
  const { begins, at } = along(line)
  const last = at.length - 1
  // the way of the joined line is a little shorter where a cut had put a point beside it
  const scale = at[last] ? from / at[last] : 1
  const out = []
  const runs = (kind, values) => {
    for (let k = 0; k < values.length;) {
      let end = k
      while (end + 1 < values.length && values[end + 1] === values[k]) end++
      if (values[k]) out.push(kind, values[k], k, end + 1)
      k = end + 1
    }
  }
  let e = 0
  const own = []
  for (let v = 0; v < last; v++) {
    const middle = (at[v] + at[v + 1]) / 2 * scale
    while (e + 1 < edges.length && edges[e][1] < middle) e++
    own.push(edges[e])
  }
  runs(BESIDE, own.map(edge => edge[3]))
  runs(WIDE, own.map(edge => edge[2]))
  let p = 0
  const there = at.map((s, v) => {
    s *= scale
    const NEAR = 0.5 // units
    // of two parts that follow one another the second begins where the first ends
    if (begins.has(v)) while (p + 1 < places.length && places[p + 1][0] <= s + NEAR) p++
    else while (p + 1 < places.length && places[p][0] < s - NEAR) p++
    const [q, before] = [places[p], places[Math.max(0, p - 1)]]
    if (q[0] <= s + NEAR || q === before) return q
    const t = (s - before[0]) / (q[0] - before[0])
    return [s, before[1] + t * (q[1] - before[1]), 0, 0]
  })
  const shifts = there.map(([, by]) => Math.round(by))
  if (shifts.some(Boolean)) {
    const first = shifts.findIndex(Boolean)
    const end = shifts.findLastIndex(Boolean)
    const whole = shifts.every(value => value === shifts[0])
    if (whole) out.push(SHIFT, shifts[0], 0, 0)
    else {
      for (let k = first; k <= end;) {
        let to = k
        while (to < end && shifts[to + 1] === shifts[k]) to++
        out.push(SHIFT, shifts[k], k, to)
        k = to + 1
      }
      // the first vertex by itself, which alone would stand for the whole line
      if (end === 0) out.push(SHIFT, 0, 1, 1)
    }
  }
  there.forEach(([, , east, north], v) => {
    if (east || north) out.push(EAST, east, v, v, NORTH, north, v, v)
  })
  return out
}

// The spans of a feature with the widths of the edges that have a new one, in decimetres.
function withWidths (list, widths) {
  const out = []
  const at = new Int32Array(widths.length)
  for (let i = 0; i + SPAN_FIELDS <= list.length; i += SPAN_FIELDS) {
    if (list[i] !== WIDTH) out.push(...list.slice(i, i + SPAN_FIELDS))
    else at.fill(list[i + 1], list[i + 2], list[i + 3])
  }
  for (let e = 0; e < at.length;) {
    const wide = widths[e] || at[e]
    let last = e
    while (last + 1 < at.length && (widths[last + 1] || at[last + 1]) === wide) last++
    if (wide > 0) out.push(WIDTH, wide, e, last + 1)
    e = last + 1
  }
  return out
}

/** The ways on bridges that stand on the ground of another one there (`rides` above), by the places of the data: two decks moved together
 * would both reach to the walk between them. */
export function ridesOf (layer, unit) {
  const { featureCount, partOffsets, vertexOffsets, x, y, kind, columns } = layer
  const rides = new Map()
  // the edges of bridges: the feature, x and y of the beginning, direction and length, half the width, what it is, the heights at both ends,
  // the first vertex and what that is built as
  const lines = new Grow(Float64Array)
  const [F, AX, AY, DX, DY, LENGTH, HALF, WHAT, H, H1, V, BUILT, FIELDS] = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]
  // One number for the ways that may be of one bridge of a known kind: built alike, at one level, and railways by themselves, which
  // often have a storey of their own; 0 for any other.
  const builtOf = (style, s) => (s.structure ? 1000 * (style.group === 'rail' && style.name !== 'tram') + 100 * s.structure + 50 + s.order : 0)
  const riders = [] // the features that may stand on the ground of others
  const linesOf = f => {
    const edges = edgeStates(layer, f)
    if (!edges.some(s => s.bridge)) return
    const style = segmentStyle(kind[f], columns.class ? columns.class[f] : 0)
    const oneway = Boolean(columns.oneway && columns.oneway[f])
    const heights = vertexHeights(layer, f)
    const v0 = vertexOffsets[partOffsets[f]]
    if (style.light || edges.some(s => s.bridge && s.structure)) riders.push(f)
    for (let p = partOffsets[f]; p < partOffsets[f + 1]; p++) {
      for (let v = vertexOffsets[p]; v < vertexOffsets[p + 1] - 1; v++) {
        const s = edges[v - v0]
        if (!s.bridge || s.tunnel || s.enclosed) continue
        const ax = x[v] * unit
        const ay = y[v] * unit
        const dx = x[v + 1] * unit - ax
        const dy = y[v + 1] * unit - ay
        const length = Math.hypot(dx, dy)
        if (length < 0.2) continue
        const at = lines.more(FIELDS)
        const { list } = lines
        list[at + F] = f
        list[at + AX] = ax
        list[at + AY] = ay
        list[at + DX] = dx / length
        list[at + DY] = dy / length
        list[at + LENGTH] = length
        list[at + HALF] = halfWidth(style, s, oneway) * (style.group === 'rail' && !(s.width > 0) ? RAIL_BED : 1)
        list[at + WHAT] = style.light ? WALK : style.group === 'rail' ? RAILS : 0
        list[at + H] = heights[v - v0]
        list[at + H1] = heights[v - v0 + 1]
        list[at + V] = v
        list[at + BUILT] = builtOf(style, s)
      }
    }
  }
  for (let f = 0; f < featureCount; f++) if (lengthOf(columns.spans, f)) linesOf(f)
  if (!riders.length) return rides
  const all = lines.take()
  const grid = new Buckets(take => {
    for (let k = 0; k < all.length; k += FIELDS) {
      const bx = all[k + AX] + all[k + DX] * all[k + LENGTH]
      const by = all[k + AY] + all[k + DY] * all[k + LENGTH]
      for (let gx = Math.floor(Math.min(all[k + AX], bx) / CELL); gx <= Math.floor(Math.max(all[k + AX], bx) / CELL); gx++) {
        for (let gy = Math.floor(Math.min(all[k + AY], by) / CELL); gy <= Math.floor(Math.max(all[k + AY], by) / CELL); gy++) take(gx * 1000003 + gy, k)
      }
    }
  })
  // how far a feature runs on bridges of a known kind: the longest of a bridge has the fewest ends, each of which it would stand on
  const runs = new Float64Array(featureCount)
  for (let k = 0; k < all.length; k += FIELDS) if (all[k + BUILT]) runs[all[k + F]] += all[k + LENGTH]
  // The nearest road on whose deck a walk of half the width `half` lies at (px, py): [the road, its vertex, the place along it], or null.
  // `built`: of a road or the tracks of a tram on a bridge of that kind, the longest way beside it on the same bridge, where that is another.
  const under = (f, px, py, dx, dy, h, half, built) => {
    let best = -1
    let at = 0
    let least = built ? -runs[f] : Infinity
    const reach = WALK_GAP + 10.5
    for (let gx = Math.floor((px - reach) / CELL); gx <= Math.floor((px + reach) / CELL); gx++) {
      for (let gy = Math.floor((py - reach) / CELL); gy <= Math.floor((py + reach) / CELL); gy++) {
        if (!grid.at(gx * 1000003 + gy)) continue
        for (let i = grid.from; i < grid.to; i++) {
          const k = grid.values[i]
          const ldx = all[k + DX]
          const ldy = all[k + DY]
          const length = all[k + LENGTH]
          if (all[k + F] === f || (built ? all[k + WHAT] === WALK || all[k + BUILT] !== built : all[k + WHAT]) || Math.abs(ldx * dx + ldy * dy) < ALONG) continue
          const ax = px - all[k + AX]
          const ay = py - all[k + AY]
          const along = ax * ldx + ay * ldy
          // a little beyond its end the walk still goes by it
          if (along < -3 || along > length + 3) continue
          const gap = Math.abs(ax * -ldy + ay * ldx) - all[k + HALF] - half
          const t = Math.max(0, Math.min(1, along / length))
          const by = built ? -runs[all[k + F]] : gap
          if (gap > (built ? DECK_GAP : WALK_GAP) || by > least || (by === least && (!built || all[k + F] > f)) || Math.abs(all[k + H] + t * (all[k + H1] - all[k + H]) - h) > WALK_LEVEL) continue
          least = by
          best = k
          at = t
        }
      }
    }
    return best < 0 ? null : [all[best + F], all[best + V], at]
  }
  // Other ways than walks take the ground of the longest one of their bridge, else each of two carriageways would stand on that of its own
  // ends, metres apart.
  const ride = f => {
    const style = segmentStyle(kind[f], columns.class ? columns.class[f] : 0)
    const edges = edgeStates(layer, f)
    const heights = vertexHeights(layer, f)
    const v0 = vertexOffsets[partOffsets[f]]
    for (let p = partOffsets[f]; p < partOffsets[f + 1]; p++) {
      for (let v = vertexOffsets[p]; v < vertexOffsets[p + 1] - 1; v++) {
        const s = edges[v - v0]
        if (!s.bridge || s.tunnel || s.enclosed || !(style.light || s.structure)) continue
        const dx = (x[v + 1] - x[v]) * unit
        const dy = (y[v + 1] - y[v]) * unit
        const length = Math.hypot(dx, dy)
        if (length < 0.2) continue
        for (const t of [0, 1]) {
          const end = v + t
          if (!(heights[end - v0] > 0) || rides.has(end)) continue
          // (of two edges of a road that meet beside it the last bits decide)
          const road = under(f, x[v] * unit + dx * t, y[v] * unit + dy * t, dx / length, dy / length, heights[v - v0] + (heights[v + 1 - v0] - heights[v - v0]) * t, halfWidth(style, s, false), style.light ? 0 : builtOf(style, s))
          if (road) rides.set(end, road)
        }
      }
    }
  }
  riders.forEach(ride)
  return rides
}
