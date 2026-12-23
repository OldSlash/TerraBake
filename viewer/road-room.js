// The room a road has beside the lines that run along it, as a pure function over the
// segment layer (tested under Node), for the looks of `?style=`.
//
// The width a segment states is often that of the whole street or bridge: each of two
// one-way carriageways states it, and drawn that wide each covers the other, the rails
// between them and the walks beside them. Here a carriageway ends where the line beside it
// begins. On a bridge it also reaches over a narrow gap to its neighbour, a little way in under
// a walk or rails, so that the lines of one bridge make one deck, and the edge they share is
// marked: a kerb stands there and no parapet. Nothing is added: where the file has no walk, none is drawn.

import { edgeStates, halfWidth, segmentStyle, vertexHeights } from './segments.js'
import { SPAN_FIELDS } from './reader.js'

const WIDTH = 4 // the span kind of a width, in decimetres
const CELL = 60 // m, of the grid of edges
const ALONG = 0.97 // the least cosine between lines that run side by side
const LEVEL = 1.5 // m, the most the heights of one deck differ
const LOOSE = 0.75 // of its stated half width, what a deck must have free beside a neighbour's stated one
const APART = 4.5 // m, less than this one deck cannot lie over another
const BRIDGE_GAP = 3.5 // m, the widest gap to a walk or rails a deck is drawn across
const TWIN_GAP = 0.3 // m, the same between two carriageways: wider apart they are two decks
const POINTS = 30 // m between the points of a long edge of a deck
const SAMPLE = 15 // m between the places a long edge is measured at
const UNDER = 0.25 // m, a carriageway reaches in under what lies above it
const LEAST = 0.8 // of the class's half width, the least a road keeps on the ground
const STEP = 0.4 // m, a deck's room may change by without a new stretch
const RAIL_BED = 1.15 // a bed is drawn a little wider than its class

/** The bits of `joined`: the deck goes on beyond the left, the right edge; `up`: with a walk or
 * rails, which lie a step above the carriageway. */
export const JOINED = { left: 1, right: 2, up: 4 }

/**
 * The layer with every road as wide as it has room: { ...layer, x, y, columns.spans,
 * joined } with the lines of bridge carriageways moved to the middle of their room, width
 * spans in place of those of the changed edges, and `joined`, a map from a feature to the
 * bits of its edges. `counts` says what changed, and `unfitted` what it was, for the ribbons of
 * the plain look (roads.js): of the features with other widths their `spans`, and of the moved
 * vertices their places, `at`. The given layer stays as it is.
 */
export function fitRoads (given, unit) {
  const layer = withPoints(given, unit)
  const count = layer.featureCount
  const lines = []
  const grid = new Map()
  const known = new Array(count)
  for (let f = 0; f < count; f++) {
    const style = segmentStyle(layer.kind[f], layer.columns.class ? layer.columns.class[f] : 0)
    const oneway = Boolean(layer.columns.oneway && layer.columns.oneway[f])
    const edges = edgeStates(layer, f)
    const heights = vertexHeights(layer, f)
    const v0 = layer.vertexOffsets[layer.partOffsets[f]]
    const own = halfWidth(style, { width: 0 }, oneway) * (style.group === 'rail' ? RAIL_BED : 1)
    known[f] = { style, oneway, edges, heights, v0, own }
    for (let p = layer.partOffsets[f]; p < layer.partOffsets[f + 1]; p++) {
      for (let v = layer.vertexOffsets[p]; v < layer.vertexOffsets[p + 1] - 1; v++) {
        const s = edges[v - v0]
        if (s.tunnel || s.enclosed) continue
        const ax = layer.x[v] * unit; const ay = layer.y[v] * unit
        const bx = layer.x[v + 1] * unit; const by = layer.y[v + 1] * unit
        const length = Math.hypot(bx - ax, by - ay)
        if (length < 0.2) continue
        // a stated width narrower than the class is believed, a wider one may be the street's
        const half = s.width > 0 ? (style.light ? s.width / 2 : Math.min(s.width / 2, own)) : own
        const k = lines.push({ f, ax, ay, dx: (bx - ax) / length, dy: (by - ay) / length, length, half, wide: Math.max(half, s.width / 2), up: style.light || style.group === 'rail', h: (heights[v - v0] + heights[v - v0 + 1]) / 2 }) - 1
        for (let gx = Math.floor(Math.min(ax, bx) / CELL); gx <= Math.floor(Math.max(ax, bx) / CELL); gx++) {
          for (let gy = Math.floor(Math.min(ay, by) / CELL); gy <= Math.floor(Math.max(ay, by) / CELL); gy++) {
            const cell = gx * 1000003 + gy
            if (!grid.has(cell)) grid.set(cell, [])
            grid.get(cell).push(k)
          }
        }
      }
    }
  }
  // the free way from (x, y) to the left and to the right of a direction, up to `reach`, whether
  // a walk or rails end it, and the least way to any deck that is not clear above or below
  const free = (f, x, y, dx, dy, h, reach) => {
    const out = [Infinity, Infinity, false, false, Infinity]
    for (let gx = Math.floor((x - reach) / CELL); gx <= Math.floor((x + reach) / CELL); gx++) {
      for (let gy = Math.floor((y - reach) / CELL); gy <= Math.floor((y + reach) / CELL); gy++) {
        for (const k of grid.get(gx * 1000003 + gy) || []) {
          const l = lines[k]
          if (l.f === f || Math.abs(l.h - h) > APART || Math.abs(l.dx * dx + l.dy * dy) < ALONG) continue
          // where the line across from (x, y) meets this one
          const along = ((x - l.ax) * dx + (y - l.ay) * dy) / (l.dx * dx + l.dy * dy)
          if (along < 0 || along > l.length) continue
          const across = (l.ax + along * l.dx - x) * -dy + (l.ay + along * l.dy - y) * dx
          if (Math.abs(across) < 1) continue
          const side = across > 0 ? 0 : 1
          const way = Math.max(Math.abs(across) - l.half, 0)
          // a neighbour that keeps the width it states must not reach this one either
          out[4] = Math.min(out[4], way, Math.max(Math.abs(across) - l.wide, 0) / LOOSE)
          if (Math.abs(l.h - h) > LEVEL) continue
          if (way < out[side]) { out[side] = way; out[side + 2] = l.up }
        }
      }
    }
    return out
  }
  const counts = { narrowed: 0, decks: 0, edges: 0 }
  const unfitted = { spans: new Map(), at: new Map() }
  const joined = new Map()
  const x = Float64Array.from(layer.x)
  const y = Float64Array.from(layer.y)
  const spans = layer.columns.spans ? [...layer.columns.spans] : new Array(count).fill([])
  for (let f = 0; f < count; f++) {
    const { style, oneway, edges, heights, v0, own } = known[f]
    if (style.group === 'rail' || style.light) continue
    const widths = new Float64Array(edges.length)
    const bits = new Uint8Array(edges.length)
    let changed = false
    for (let p = layer.partOffsets[f]; p < layer.partOffsets[f + 1]; p++) {
      const first = layer.vertexOffsets[p] - v0
      const end = layer.vertexOffsets[p + 1] - v0 - 1
      for (let e = first; e < end;) {
        const s = edges[e]
        let last = e
        while (last + 1 < end && edges[last + 1].width === s.width && edges[last + 1].bridge === s.bridge && edges[last + 1].tunnel === s.tunnel && edges[last + 1].enclosed === s.enclosed) last++
        const run = [e, last]
        e = last + 1
        if (s.tunnel || s.enclosed) continue
        const stated = halfWidth(style, s, oneway)
        if (!s.bridge && stated <= own * 1.05) continue
        // the room along the run: a measure at every edge, weighed by its length
        const room = []
        for (let k = run[0]; k <= run[1]; k++) {
          const v = v0 + k
          const ax = layer.x[v] * unit; const ay = layer.y[v] * unit
          const bx = layer.x[v + 1] * unit; const by = layer.y[v + 1] * unit
          const length = Math.hypot(bx - ax, by - ay)
          if (length < 0.2) continue
          const parts = s.bridge ? Math.ceil(length / SAMPLE) : 1
          for (let i = 0; i < parts; i++) {
            const t = (i + 0.5) / parts
            const [left, right, leftUp, rightUp, tight] = free(f, ax + (bx - ax) * t, ay + (by - ay) * t, (bx - ax) / length, (by - ay) / length, heights[k] + (heights[k + 1] - heights[k]) * t, stated + BRIDGE_GAP + 3)
            room.push({ k, length: length / parts, left, right, leftUp, rightUp, tight })
          }
        }
        if (!room.length) continue
        const left = middle(room, 'left')
        const right = middle(room, 'right')
        if (!s.bridge) {
          const half = Math.max(own * LEAST, Math.min(stated, left, right))
          if (half > stated - 0.05) continue
          for (let k = run[0]; k <= run[1]; k++) widths[k] = 2 * half
          counts.narrowed++
          changed = true
          continue
        }
        // a stated width that runs over a neighbour is not this carriageway's own
        const half = middle(room, 'tight') < stated ? Math.min(stated, own) : stated
        // edge by edge: which sides go on, whether to what lies higher, and how far
        const sides = ['left', 'right']
        const rows = []
        for (let i = 0, j; i < room.length; i = j) {
          for (j = i; j < room.length && room[j].k === room[i].k;) j++
          const part = room.slice(i, j)
          const row = { k: room[i].k, bit: 0, part }
          for (const side of sides) {
            row[side] = half
            row[side + 'Up'] = 2 * part.filter(r => r[side + 'Up']).length > part.length
          }
          rows.push(row)
        }
        const join = (row, side, gap) => {
          const joins = way => way < half + gap
          const usual = middle(row.part, side)
          const bit = JOINED[side] * (row[side + 'Up'] ? 1 + JOINED.up : 1)
          if (row.bit & bit || !joins(usual)) return
          row.bit |= bit
          // under a walk the widest place counts, but not much more than the usual one
          const most = Math.max(...row.part.map(r => r[side]).filter(joins))
          row[side] = Math.max(1.2, row[side + 'Up'] ? Math.min(usual + 1.5, most) + UNDER : usual)
        }
        for (const side of sides) {
          for (const row of rows) join(row, side, row[side + 'Up'] ? BRIDGE_GAP : TWIN_GAP)
          // a deck once joined goes on where the gap grows a little
          const spread = (row, from) => { if (from && row[side + 'Up'] && from[side + 'Up'] && from.bit & JOINED[side]) join(row, side, BRIDGE_GAP + 1.5) }
          rows.forEach((row, i) => spread(row, rows[i - 1]))
          for (let i = rows.length - 2; i >= 0; i--) spread(rows[i], rows[i + 1])
        }
        if (rows.every(row => !row.bit) && half > stated - 0.05) continue
        // stretches along which that stays about the same
        for (let i = 0, j; i < rows.length; i = j) {
          for (j = i + 1; j < rows.length && rows[j].bit === rows[i].bit && sides.every(side => Math.abs(rows[j][side] - rows[i][side]) < STEP);) j++
          const [l, r] = sides.map(side => Math.max(...rows.slice(i, j).map(row => row[side])))
          const from = i ? rows[i].k : run[0]
          const to = j < rows.length ? rows[j].k - 1 : run[1]
          for (let k = from; k <= to; k++) { widths[k] = l + r; bits[k] = rows[i].bit }
          shift(layer, unit, v0 + from, v0 + to + 1, (l - r) / 2, x, y)
        }
        counts.decks++
        changed = true
      }
    }
    if (!changed) continue
    unfitted.spans.set(f, spans[f])
    for (let v = layer.vertexOffsets[layer.partOffsets[f]]; v < layer.vertexOffsets[layer.partOffsets[f + 1]]; v++) if (x[v] !== layer.x[v] || y[v] !== layer.y[v]) unfitted.at.set(v, [layer.x[v], layer.y[v]])
    spans[f] = withWidths(spans[f], widths)
    if (bits.some(Boolean)) joined.set(f, bits)
    counts.edges += widths.reduce((n, w) => n + (w > 0 ? 1 : 0), 0)
  }
  // walks and rails beside a carriageway of a deck: the edge they share has no parapet
  for (let f = 0; f < count; f++) {
    const { style, edges, heights, v0 } = known[f]
    if (!style.light || !edges.some(s => s.bridge)) continue
    const bits = new Uint8Array(edges.length)
    for (let p = layer.partOffsets[f]; p < layer.partOffsets[f + 1]; p++) {
      for (let v = layer.vertexOffsets[p]; v < layer.vertexOffsets[p + 1] - 1; v++) {
        const k = v - v0
        const s = edges[k]
        if (!s.bridge || s.tunnel || s.enclosed) continue
        const dx = (layer.x[v + 1] - layer.x[v]) * unit; const dy = (layer.y[v + 1] - layer.y[v]) * unit
        const length = Math.hypot(dx, dy)
        if (length < 0.2) continue
        const half = halfWidth(style, s, false)
        const [left, right] = free(f, (layer.x[v] + layer.x[v + 1]) / 2 * unit, (layer.y[v] + layer.y[v + 1]) / 2 * unit, dx / length, dy / length, (heights[k] + heights[k + 1]) / 2, half + BRIDGE_GAP + 8)
        const near = way => way < half + BRIDGE_GAP + 1.5
        bits[k] = (near(left) ? JOINED.left : 0) | (near(right) ? JOINED.right : 0)
      }
    }
    if (bits.some(Boolean)) joined.set(f, bits)
  }
  return { ...layer, x, y, columns: { ...layer.columns, spans }, joined, counts, unfitted }
}

/**
 * The layer with points added along the long edges of its decks, so that a deck can follow what
 * comes and goes beside it. The lines, the heights along them and the edges' spans stay the
 * same. An edge on the ground at both ends gets none: a point at height 0 is tied to the ground.
 */
export function withPoints (layer, unit) {
  const x = []
  const y = []
  const vertexOffsets = [0]
  const spans = layer.columns.spans ? [...layer.columns.spans] : null
  const zs = layer.columns.zs ? [...layer.columns.zs] : null
  for (let f = 0; f < layer.featureCount; f++) {
    const v0 = layer.vertexOffsets[layer.partOffsets[f]]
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
    if (zs) zs[f] = high
    if (spans) spans[f] = spans[f].map((value, i) => (i % SPAN_FIELDS >= 2 ? at[value] : value))
  }
  const columns = { ...layer.columns }
  if (spans) columns.spans = spans
  if (zs) columns.zs = zs
  return { ...layer, x: Float64Array.from(x), y: Float64Array.from(y), vertexOffsets, columns }
}

// The way that half of a run's length has at most, 0 to Infinity.
function middle (room, side) {
  const sorted = [...room].sort((a, b) => a[side] - b[side])
  const half = room.reduce((sum, r) => sum + r.length, 0) / 2
  let sum = 0
  for (const r of sorted) if ((sum += r.length) >= half) return r[side]
  return sorted[sorted.length - 1][side]
}

// The vertices from..to of one line moved `by` metres to its left.
function shift (layer, unit, from, to, by, x, y) {
  if (Math.abs(by) < 0.05) return
  for (let v = from; v <= to; v++) {
    const a = Math.max(from, v - 1)
    const b = Math.min(to, v + 1)
    const dx = layer.x[b] - layer.x[a]
    const dy = layer.y[b] - layer.y[a]
    const length = Math.hypot(dx, dy)
    if (!length) continue
    x[v] = layer.x[v] - dy / length * by / unit
    y[v] = layer.y[v] + dx / length * by / unit
  }
}

// The spans of a feature with the widths of the edges that have a new one.
function withWidths (list, widths) {
  const out = []
  const at = new Float64Array(widths.length)
  for (let i = 0; i + SPAN_FIELDS <= list.length; i += SPAN_FIELDS) {
    if (list[i] !== WIDTH) out.push(...list.slice(i, i + SPAN_FIELDS))
    else for (let e = list[i + 2]; e < list[i + 3] && e < at.length; e++) at[e] = list[i + 1]
  }
  for (let e = 0; e < at.length; e++) if (widths[e] > 0) at[e] = Math.max(1, Math.round(widths[e] * 10))
  for (let e = 0; e < at.length;) {
    let last = e
    while (last + 1 < at.length && at[last + 1] === at[e]) last++
    if (at[e] > 0) out.push(WIDTH, at[e], e, last + 1)
    e = last + 1
  }
  return out
}
