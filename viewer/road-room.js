// The room a road has beside the lines that run along it, as a pure function over the
// segment layer (tested under Node), for every look.
//
// How far a street on the ground reaches to either side is told (street-widths.js); it ends before a row of mapped
// trees that stands within that, as at a kerb or in a planted median, and its line goes over to the middle of what is left.
// On a bridge the file has the carriageway's own width: it ends where the line beside it begins, and also reaches over the gap to
// its neighbour, a little way in under a walk or rails, so that the lines of one bridge make one
// deck, and the edge they share is marked: a kerb stands there and no parapet. A walk of such a deck
// stands on the ground its road stands on (`rides`). Nothing is added: where the file has no walk,
// none is drawn. A road that runs back beside itself in tight turns is as narrow as they leave it room.

import { free as letGo } from './free.js'
import { Buckets, Grow } from './grow.js'
import { lengthOf, listOf, ownLists, setList } from './lists.js'
import { edgeStates, halfWidth, roomInTurns, segmentStyle, vertexHeights } from './segments.js'
import { SPAN_FIELDS } from './reader.js'
import { isOpen } from './street-widths.js'

const WIDTH = 4 // the span kind of a width, in decimetres
const CELL = 60 // m, of the grid of edges
const ALONG = 0.97 // the least cosine between lines that run side by side
const LEVEL = 1.5 // m, the most the heights of one deck differ
const WALK_LEVEL = 0.5 // m, the same for a walk, which has its road's height in the file
const LOOSE = 0.75 // of its stated half width, what a deck must have free beside a neighbour's stated one
const APART = 4.5 // m, less than this one deck cannot lie over another
const BRIDGE_GAP = 3.5 // m, the widest gap to rails a deck is drawn across
const DECK_GAP = 10 // m, the widest between two ways of a bridge the data say the kind of: they stand on one ground
const WALK_GAP = 6 // m, the same to a walk: the file gives one the road's height up to as far (`[bridges] gap_m`)
const TWIN_GAP = 0.3 // m, the same between two carriageways: wider apart they are two decks
const POINTS = 30 // m between the points of a long edge of a deck
const SAMPLE = 15 // m between the places a long edge is measured at
const UNDER = 0.25 // m, a carriageway reaches in under what lies above it
const LEAST = 0.8 // of the class's half width, the least a road keeps on the ground
const STEP = 0.4 // m, a deck's room may change by without a new stretch
const RAIL_BED = 1.15 // a bed is drawn a little wider than its class
const RAMPS = new Set(['motorway', 'trunk'])
const SIDES = ['left', 'right']
const FORK_M = 60 // so far from a fork on a deck a carriageway comes back to its line,
const FORK_LOOK_M = 15 // so far it is looked which way it goes,
const FORK_ON = 30 * Math.PI / 180 // and at most by such an angle it turns off from the deck, or the two have a surface in common (junctions.js `NARROW`);
const FORK_FILL = [0.8, 0.75] // of its width all of them take at least, and each at most
// A row of trees along a stretch: so many of them at least, of which each stands for so many metres to either side, along this share of
// the stretch; and the carriageway ends so far before the middle of the trunks of all but this share of them.
const ROW = { least: 3, reach: 12, along: 0.5, clear: 0.6, before: 0.25 }

const NO_SPAN = { tunnel: false, bridge: false, enclosed: false, order: 0, width: 0 }
/** The bits of `joined`: the deck goes on beyond the left, the right edge; `up`: with a walk or
 * rails, which lie a step above the carriageway. */
export const JOINED = { left: 1, right: 2, up: 4 }

/**
 * The layer with every road as wide as it has room: { ...layer, x, y, columns.spans,
 * joined, rides } with the lines of bridge carriageways moved to the middle of their room, width
 * spans in place of those of the changed edges, `joined`, a map from a feature to the bits of its
 * edges, and `rides`, of the vertices of walks on the deck of a road the place on that: a map from a
 * vertex to [the road, its vertex before that place, how far on to the next, 0 to 1]. `counts` says
 * what changed; `added` as `withPoints` gives it. The given layer stays as it is. `trees`: the layer of the mapped trees, or null.
 */
export function fitRoads (given, unit, trees = null, sides = new Float64Array(2 * given.featureCount)) {
  const layer = withPoints(withRamps(given), unit)
  const count = layer.featureCount
  // the lines nothing is hidden of, edge by edge: its feature, x and y of its beginning, its direction and
  // length, half its width and half the widest it may be, whether it is a walk or rails, its heights at both ends, on a bridge its first vertex, and what that is built as
  const lines = new Grow(Float64Array)
  const ends = new Grow(Float64Array)
  const F = 0
  const AX = 1
  const AY = 2
  const DX = 3
  const DY = 4
  const LENGTH = 5
  const HALF = 6
  const WIDE = 7
  const UP = 8
  const H = 9
  const H1 = 10
  const V = 11
  const BUILT = 12
  const FIELDS = 13
  // what `UP` says, 0 a road
  const WALK = 1
  const RAILS = 2
  // what is known of a feature, worked out again when it is asked for
  const about = f => {
    const style = segmentStyle(layer.kind[f], layer.columns.class ? layer.columns.class[f] : 0)
    const oneway = Boolean(layer.columns.oneway && layer.columns.oneway[f])
    const edges = edgeStates(layer, f)
    const heights = vertexHeights(layer, f)
    const v0 = layer.vertexOffsets[layer.partOffsets[f]]
    const own = halfWidth(style, { width: 0 }, oneway) * (style.group === 'rail' ? RAIL_BED : 1)
    return { style, oneway, edges, heights, v0, own }
  }
  const spanned = f => lengthOf(layer.columns.spans, f) > 0
  // the same of one without spans and heights, by its class
  const known = []
  const plainAbout = f => {
    const code = 2 * (256 * layer.kind[f] + (layer.columns.class ? layer.columns.class[f] : 0)) + (layer.columns.oneway && layer.columns.oneway[f] ? 1 : 0)
    if (!known[code]) {
      const style = segmentStyle(layer.kind[f], (code >> 1) & 255)
      known[code] = { style, edges: null, heights: null, v0: 0, own: halfWidth(style, NO_SPAN, (code & 1) === 1) * (style.group === 'rail' ? RAIL_BED : 1) }
    }
    return known[code]
  }
  // One number for the ways that may be of one bridge of a known kind: built alike, at one level, and railways by themselves, which
  // often have a storey of their own; 0 for any other.
  const builtOf = (style, s) => (s.bridge && s.structure ? 1000 * (style.group === 'rail' && style.name !== 'tram') + 100 * s.structure + 50 + s.order : 0)
  // (Calls for each feature and each line here and below: a loop that long in one function is slow for long before the browser has
  // compiled it.)
  const linesOf = f => {
    // most have neither spans nor heights
    const plain = !spanned(f) && !lengthOf(layer.columns.zs, f)
    const { style, edges, heights, v0, own } = plain ? plainAbout(f) : about(f)
    const up = style.light ? WALK : style.group === 'rail' ? RAILS : 0
    for (let p = layer.partOffsets[f]; p < layer.partOffsets[f + 1]; p++) {
      const last = layer.vertexOffsets[p + 1] - 1
      for (let v = layer.vertexOffsets[p]; v < last; v++) {
        const s = plain ? NO_SPAN : edges[v - v0]
        if (s.tunnel || s.enclosed) continue
        const ax = layer.x[v] * unit
        const ay = layer.y[v] * unit
        const bx = layer.x[v + 1] * unit
        const by = layer.y[v + 1] * unit
        const length = Math.hypot(bx - ax, by - ay)
        if (length < 0.2) continue
        // a stated width narrower than the class is believed, a wider one may be the street's but on a bridge
        const half = s.width > 0 ? (style.light || s.bridge ? s.width / 2 : Math.min(s.width / 2, own)) : own
        const at = lines.more(FIELDS)
        const { list } = lines
        list[at] = f
        list[at + 1] = ax
        list[at + 2] = ay
        list[at + 3] = (bx - ax) / length
        list[at + 4] = (by - ay) / length
        list[at + 5] = length
        list[at + 6] = half
        list[at + 7] = Math.max(half, s.width / 2)
        list[at + 8] = up
        list[at + 9] = plain ? 0 : heights[v - v0]
        list[at + 10] = plain ? 0 : heights[v - v0 + 1]
        list[at + 11] = s.bridge ? v : -1
        list[at + 12] = builtOf(style, s)
        // where it ends, for the squares it lies in
        ends.push2(bx, by)
      }
    }
  }
  for (let f = 0; f < count; f++) linesOf(f)
  const all = lines.take()
  const to = ends.take()
  const grid = new Buckets(take => {
    const line = k => {
      const ax = all[k + AX]
      const ay = all[k + AY]
      const bx = to[k / FIELDS * 2]
      const by = to[k / FIELDS * 2 + 1]
      const gx1 = Math.floor(Math.max(ax, bx) / CELL)
      const gy0 = Math.floor(Math.min(ay, by) / CELL)
      const gy1 = Math.floor(Math.max(ay, by) / CELL)
      for (let gx = Math.floor(Math.min(ax, bx) / CELL); gx <= gx1; gx++) for (let gy = gy0; gy <= gy1; gy++) take(gx * 1000003 + gy, k)
    }
    for (let k = 0; k < all.length; k += FIELDS) line(k)
  })
  const heightAt = (k, t) => all[k + H] + t * (all[k + H1] - all[k + H])
  // the free way from (x, y) to the left and to the right of a direction, up to `reach`, what ends
  // it, and the least way to any deck that is not clear above or below. On a bridge (`own` > 0, half the
  // width of the deck itself) two carriageways that would lie over one another meet between their lines.
  const free = (f, x, y, dx, dy, h, reach, own = 0) => {
    const out = [Infinity, Infinity, 0, 0, Infinity]
    for (let gx = Math.floor((x - reach) / CELL); gx <= Math.floor((x + reach) / CELL); gx++) {
      for (let gy = Math.floor((y - reach) / CELL); gy <= Math.floor((y + reach) / CELL); gy++) {
        if (!grid.at(gx * 1000003 + gy)) continue
        for (let i = grid.from; i < grid.to; i++) {
          const k = grid.values[i]
          const ldx = all[k + DX]; const ldy = all[k + DY]; const half = all[k + HALF]
          if (all[k + F] === f || Math.abs(ldx * dx + ldy * dy) < ALONG) continue
          // where the line across from (x, y) meets this one
          const along = ((x - all[k + AX]) * dx + (y - all[k + AY]) * dy) / (ldx * dx + ldy * dy)
          if (along < 0 || along > all[k + LENGTH]) continue
          const lh = heightAt(k, along / all[k + LENGTH])
          if (Math.abs(lh - h) > APART) continue
          const across = (all[k + AX] + along * ldx - x) * -dy + (all[k + AY] + along * ldy - y) * dx
          if (Math.abs(across) < 1) continue
          const side = across > 0 ? 0 : 1
          const apart = Math.abs(across)
          const way = own && !all[k + UP] && apart < own + half ? apart * own / (own + half) : Math.max(apart - half, 0)
          const one = Math.abs(lh - h) <= (all[k + UP] === WALK && own ? WALK_LEVEL : LEVEL)
          // a neighbour that keeps the width it states must not reach this one either
          if (!own || !one) out[4] = Math.min(out[4], way, Math.max(apart - all[k + WIDE], 0) / LOOSE)
          if (!one) continue
          if (way < out[side]) { out[side] = way; out[side + 2] = all[k + UP] }
        }
      }
    }
    return out
  }
  const planted = trees && new Buckets(take => {
    for (let f = 0; f < trees.featureCount; f++) {
      const v = trees.vertexOffsets[trees.partOffsets[f]]
      take(Math.floor(trees.x[v] * unit / CELL) * 1000003 + Math.floor(trees.y[v] * unit / CELL), v)
    }
  })
  // The way to a row of trees on the left and on the right of the vertices `from` to `to`, between `least` and `most` from the middle.
  const rowsBeside = (from, to, least, most) => {
    const sides = [[], []] // of each tree how far along it stands and how far aside
    let long = 0
    for (let v = from; v < to; v++) {
      const ax = layer.x[v] * unit
      const ay = layer.y[v] * unit
      const ex = layer.x[v + 1] * unit - ax
      const ey = layer.y[v + 1] * unit - ay
      const length = Math.hypot(ex, ey)
      if (length < 0.2) continue
      const x1 = Math.min(ax, ax + ex) - most
      const x2 = Math.max(ax, ax + ex) + most
      const y1 = Math.min(ay, ay + ey) - most
      const y2 = Math.max(ay, ay + ey) + most
      for (let gx = Math.floor(x1 / CELL); gx <= Math.floor(x2 / CELL); gx++) {
        for (let gy = Math.floor(y1 / CELL); gy <= Math.floor(y2 / CELL); gy++) {
          if (!planted.at(gx * 1000003 + gy)) continue
          for (let i = planted.from; i < planted.to; i++) {
            const px = trees.x[planted.values[i]] * unit - ax
            const py = trees.y[planted.values[i]] * unit - ay
            const along = (px * ex + py * ey) / length
            const across = (py * ex - px * ey) / length
            if (along < 0 || along >= length || Math.abs(across) < least || Math.abs(across) > most) continue
            sides[across > 0 ? 0 : 1].push([long + along, Math.abs(across)])
          }
        }
      }
      long += length
    }
    return sides.map(row => {
      if (row.length < ROW.least) return Infinity
      row.sort((a, b) => a[0] - b[0])
      let covered = 0
      let end = 0
      for (const [s] of row) {
        const next = Math.min(long, s + ROW.reach)
        covered += Math.max(0, next - Math.max(end, s - ROW.reach))
        end = Math.max(end, next)
      }
      if (covered < ROW.along * long) return Infinity
      return row.map(tree => tree[1]).sort((a, b) => a - b)[Math.floor(ROW.before * row.length)] - ROW.clear
    })
  }
  const counts = { streets: 0, narrowed: 0, decks: 0, edges: 0, turns: 0, rows: 0 }
  const joined = new Map()
  const x = Float64Array.from(layer.x)
  const y = Float64Array.from(layer.y)
  const spans = layer.columns.spans ? ownLists(layer.columns.spans) : new Array(count).fill([])
  // A stretch of a street on the ground, side by side, from one vertex to another: moved to its middle; its width, or 0 where it is as wide as it was
  // (`half`).
  const street = (f, from, to, own, half) => {
    let l = sides[2 * f]
    let r = sides[2 * f + 1]
    if (planted && Math.max(l, r) > own) {
      const rows = rowsBeside(from, to, own * LEAST, Math.max(l, r)).map(far => Math.max(far, own * LEAST))
      if (rows[0] < l || rows[1] < r) counts.rows++
      l = Math.min(l, rows[0])
      r = Math.min(r, rows[1])
    }
    if (Math.abs(l - half) < 0.05 && Math.abs(r - half) < 0.05) return 0
    shift(layer, unit, from, to, (l - r) / 2, x, y)
    counts.streets++
    return l + r
  }
  const fit = f => {
    const { style, oneway, edges, heights, v0, own } = about(f)
    // of a walk only a row of trees ends the width it states
    if (style.group === 'rail' || (style.light && !planted)) return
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
        if ((sides[2 * f] || sides[2 * f + 1]) && isOpen(edges, run[0])) {
          const wide = street(f, v0 + run[0], v0 + run[1] + 1, own, stated)
          for (let k = run[0]; k <= run[1]; k++) widths[k] = wide
          changed ||= wide > 0
          continue
        }
        if (s.bridge ? style.light : stated <= own * 1.05) continue
        // the room along the run: a measure at every edge, weighed by its length
        const room = []
        const reach = stated + WALK_GAP + 3
        for (let k = run[0]; k <= run[1]; k++) {
          const v = v0 + k
          const ax = layer.x[v] * unit; const ay = layer.y[v] * unit
          const bx = layer.x[v + 1] * unit; const by = layer.y[v + 1] * unit
          const length = Math.hypot(bx - ax, by - ay)
          if (length < 0.2) continue
          const parts = s.bridge ? Math.ceil(length / SAMPLE) : 1
          for (let i = 0; i < parts; i++) {
            const t = (i + 0.5) / parts
            const [left, right, leftUp, rightUp, tight] = free(f, ax + (bx - ax) * t, ay + (by - ay) * t, (bx - ax) / length, (by - ay) / length, heights[k] + (heights[k + 1] - heights[k]) * t, reach, s.bridge ? stated : 0)
            room.push({ k, length: length / parts, left, right, leftUp, rightUp, tight })
          }
        }
        if (!room.length) continue
        const left = middle(room, 'left')
        const right = middle(room, 'right')
        if (!s.bridge) {
          const least = own * LEAST
          const trees = planted ? rowsBeside(v0 + run[0], v0 + run[1] + 1, least, stated) : [Infinity, Infinity]
          const ways = style.light ? [Infinity, Infinity] : [left, right]
          let half = Math.max(least, Math.min(stated, ...ways, ...trees))
          if (half > stated - 0.05) continue
          if (Math.min(...trees) <= half) {
            counts.rows++
          }
          for (let k = run[0]; k <= run[1]; k++) widths[k] = 2 * half
          counts.narrowed++
          changed = true
          continue
        }
        // a stated width that runs over what lies a little higher or lower is not this carriageway's own
        const half = middle(room, 'tight') < stated ? Math.min(stated, own) : stated
        // edge by edge: which sides go on, whether to what lies higher, and how far
        const rows = []
        for (let i = 0, j; i < room.length; i = j) {
          for (j = i; j < room.length && room[j].k === room[i].k;) j++
          const part = room.slice(i, j)
          const row = { k: room[i].k, bit: 0, part }
          for (const side of SIDES) {
            row[side] = half
            const over = part.filter(r => r[side + 'Up'])
            row[side + 'Up'] = 2 * over.length > part.length ? over[over.length >> 1][side + 'Up'] : 0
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
        for (const side of SIDES) {
          const gap = row => (row[side + 'Up'] === WALK ? WALK_GAP : row[side + 'Up'] ? BRIDGE_GAP : TWIN_GAP)
          for (const row of rows) join(row, side, gap(row))
          // a deck once joined goes on where the gap grows a little
          const spread = (row, from) => { if (from && row[side + 'Up'] && from[side + 'Up'] && from.bit & JOINED[side]) join(row, side, gap(row) + 1.5) }
          rows.forEach((row, i) => spread(row, rows[i - 1]))
          for (let i = rows.length - 2; i >= 0; i--) spread(rows[i], rows[i + 1])
        }
        if (rows.every(row => !row.bit) && half > stated - 0.05) continue
        // stretches along which that stays about the same
        for (let i = 0, j; i < rows.length; i = j) {
          for (j = i + 1; j < rows.length && rows[j].bit === rows[i].bit && SIDES.every(side => Math.abs(rows[j][side] - rows[i][side]) < STEP);) j++
          const [l, r] = SIDES.map(side => Math.max(...rows.slice(i, j).map(row => row[side])))
          const from = i ? rows[i].k : run[0]
          const to = j < rows.length ? rows[j].k - 1 : run[1]
          for (let k = from; k <= to; k++) { widths[k] = l + r; bits[k] = rows[i].bit }
          shift(layer, unit, v0 + from, v0 + to + 1, (l - r) / 2, x, y)
        }
        counts.decks++
        changed = true
      }
    }
    if (!changed) return
    setList(spans, f, withWidths(listOf(spans, f), widths))
    if (bits.some(Boolean)) joined.set(f, bits)
    counts.edges += widths.reduce((n, w) => n + (w > 0 ? 1 : 0), 0)
  }
  // without a stated width or a bridge a line has one width, that of its street or of its class
  const plain = f => {
    const p = layer.partOffsets[f]
    const q = layer.partOffsets[f + 1]
    const from = layer.vertexOffsets[p]
    const end = layer.vertexOffsets[q]
    const { own } = plainAbout(f)
    const wide = q === p + 1 && end > from + 1 ? street(f, from, end - 1, own, own) : 0
    if (!wide) return
    setList(spans, f, [WIDTH, Math.max(1, Math.round(10 * wide)), 0, end - from - 1])
    counts.edges += end - from - 1
  }
  for (let f = 0; f < count; f++) {
    const known = sides[2 * f] || sides[2 * f + 1]
    if (spanned(f) || (known && layer.partOffsets[f + 1] > layer.partOffsets[f] + 1)) fit(f)
    else if (known) plain(f)
  }
  // but for the roads of a mountain pass, whose turns lie closer to one another
  const turn = f => {
    const { light, group } = segmentStyle(layer.kind[f], layer.columns.class ? layer.columns.class[f] : 0)
    if (light || group === 'rail') return
    let own = null
    const seen = () => (own ??= about(f))
    const lies = v => {
      const { edges, heights, v0 } = seen()
      const s = edges[v - v0]
      return !s.bridge && !s.tunnel && !s.enclosed && !heights[v - v0] && !heights[v - v0 + 1]
    }
    const room = roomInTurns(layer, f, unit, lies)
    if (room === Infinity) return
    const { style, oneway, v0 } = seen()
    const most = Math.max(room, halfWidth(style, NO_SPAN, oneway)) // half as wide as its class at least
    const edges = edgeStates({ ...layer, columns: { ...layer.columns, spans } }, f)
    const widths = Float64Array.from(edges, (s, k) => (most < 2 * halfWidth(style, s, oneway) && lies(v0 + k) ? most : 0))
    if (!widths.some(Boolean)) return
    setList(spans, f, withWidths(listOf(spans, f), widths))
    counts.turns++
  }
  for (let f = 0; f < count; f++) turn(f)
  // how far a feature runs on bridges of a known kind: the longest of a bridge has the fewest ends, each of which it would stand on
  const runs = new Float64Array(count)
  for (let k = 0; k < all.length; k += FIELDS) if (all[k + BUILT]) runs[all[k + F]] += all[k + LENGTH]
  // The nearest road on whose deck a walk of half the width `half` lies at (x, y): its line, the side and the place along it.
  // `built`: of a road or the tracks of a tram on a bridge of that kind, the longest way beside it on the same bridge, where that is another.
  const under = (f, x, y, dx, dy, h, half, built = 0) => {
    let best = -1
    let side = 0
    let at = 0
    let least = built ? -runs[f] : Infinity
    const reach = WALK_GAP + 12
    for (let gx = Math.floor((x - reach) / CELL); gx <= Math.floor((x + reach) / CELL); gx++) {
      for (let gy = Math.floor((y - reach) / CELL); gy <= Math.floor((y + reach) / CELL); gy++) {
        if (!grid.at(gx * 1000003 + gy)) continue
        for (let i = grid.from; i < grid.to; i++) {
          const k = grid.values[i]
          const ldx = all[k + DX]
          const ldy = all[k + DY]
          const length = all[k + LENGTH]
          if (all[k + F] === f || (built ? all[k + UP] === WALK || all[k + BUILT] !== built : all[k + UP]) || all[k + V] < 0 || Math.abs(ldx * dx + ldy * dy) < ALONG) continue
          const ax = x - all[k + AX]
          const ay = y - all[k + AY]
          const along = ax * ldx + ay * ldy
          // a little beyond its end the walk still goes by it
          if (along < -3 || along > length + 3) continue
          const across = ax * -ldy + ay * ldx
          const gap = Math.abs(across) - all[k + HALF] - half
          const t = Math.max(0, Math.min(1, along / length))
          const by = built ? -runs[all[k + F]] : gap
          if (gap > (built ? DECK_GAP : WALK_GAP + 1.5) || by > least || (by === least && (!built || all[k + F] > f)) || Math.abs(heightAt(k, t) - h) > WALK_LEVEL) continue
          least = by
          best = k
          at = t
          side = across * (ldx * dx + ldy * dy) > 0 ? JOINED.right : JOINED.left
        }
      }
    }
    return best < 0 ? null : { line: best, side, at }
  }
  const rides = new Map()
  // walks beside a carriageway of a deck: the edge they share has no parapet, and they stand on what it stands on
  const walk = f => {
    const { style, edges, heights, v0 } = about(f)
    // Other ways take the ground of the longest one of their bridge, else each of two carriageways would stand on that of its own
    // ends, metres apart. They part no parapet from it.
    if (!(style.light ? edges.some(s => s.bridge) : edges.some(s => s.bridge && s.structure))) return
    const bits = new Uint8Array(edges.length)
    for (let p = layer.partOffsets[f]; p < layer.partOffsets[f + 1]; p++) {
      for (let v = layer.vertexOffsets[p]; v < layer.vertexOffsets[p + 1] - 1; v++) {
        const k = v - v0
        const s = edges[k]
        if (!s.bridge || s.tunnel || s.enclosed || !(style.light || s.structure)) continue
        const dx = (layer.x[v + 1] - layer.x[v]) * unit; const dy = (layer.y[v + 1] - layer.y[v]) * unit
        const length = Math.hypot(dx, dy)
        if (length < 0.2) continue
        const half = halfWidth(style, s, false)
        const at = t => under(f, (layer.x[v] * unit) + dx * t, (layer.y[v] * unit) + dy * t, dx / length, dy / length, heights[k] + (heights[k + 1] - heights[k]) * t, half, style.light ? 0 : builtOf(style, s))
        bits[k] = at(0.5)?.side ?? 0
        for (const end of [0, 1]) {
          const road = heights[k + end] > 0 && !rides.has(v + end) && at(end)
          if (road) rides.set(v + end, [all[road.line + F], all[road.line + V], road.at])
        }
      }
    }
    if (style.light && bits.some(Boolean)) joined.set(f, bits)
  }
  for (let f = 0; f < count; f++) if (spanned(f)) walk(f)
  partAtForks({ ...layer, columns: { ...layer.columns, spans } }, unit, x, y)
  // the points as `withPoints` left them, and the lines by their squares
  letGo(layer.x, layer.y, all, to, grid.values, grid.ends)
  return { ...layer, x, y, columns: { ...layer.columns, spans }, joined, rides, counts }
}

/**
 * The layer with every ramp as wide as its bridge: of a one-way line of an expressway the lanes are known on its bridges alone, and
 * the way from there down to the junction, for which the file states nothing, has that many too. Only where its class is wider.
 */
export function withRamps (layer) {
  if (!layer.columns.spans) return layer
  let spans = null
  for (let f = 0; f < layer.featureCount; f++) {
    if (!(layer.columns.oneway && layer.columns.oneway[f]) || !lengthOf(layer.columns.spans, f)) continue
    const style = segmentStyle(layer.kind[f], layer.columns.class ? layer.columns.class[f] : 0)
    if (!RAMPS.has(style.name)) continue
    const edges = edgeStates(layer, f)
    if (!edges.some(s => s.bridge && s.width > 0)) continue
    const own = 2 * halfWidth(style, NO_SPAN, true)
    // the width of the nearest bridge before every edge, and that of the one behind it where that is nearer
    const widths = new Float64Array(edges.length)
    const from = new Int32Array(edges.length).fill(-1)
    for (let e = 0, last = -1; e < edges.length; e++) { if (edges[e].bridge && edges[e].width > 0) last = e; from[e] = last }
    for (let e = edges.length - 1, next = -1; e >= 0; e--) {
      if (edges[e].bridge && edges[e].width > 0) next = e
      const { tunnel, bridge, width } = edges[e]
      if (tunnel || bridge || width > 0) continue
      const near = from[e] < 0 || (next >= 0 && next - e < e - from[e]) ? next : from[e]
      if (edges[near].width < own - STEP) widths[e] = edges[near].width
    }
    if (!widths.some(Boolean)) continue
    spans ??= ownLists(layer.columns.spans)
    setList(spans, f, withWidths(listOf(spans, f), widths))
  }
  return spans ? { ...layer, columns: { ...layer.columns, spans } } : layer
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

// The way that half of a run's length has at most, 0 to Infinity.
function middle (room, side) {
  const sorted = [...room].sort((a, b) => a[side] - b[side])
  const half = room.reduce((sum, r) => sum + r.length, 0) / 2
  let sum = 0
  for (const r of sorted) if ((sum += r.length) >= half) return r[side]
  return sorted[sorted.length - 1][side]
}

/**
 * Where a deck of both directions goes on in carriageways of one direction, the data have all of them begin at its middle, so that they would narrow
 * to a neck before it: moves their beginnings, in `x` and `y`, over to the half of that deck each belongs to, and lets them come back to their own
 * lines within `FORK_M`.
 */
function partAtForks (layer, unit, x, y) {
  const { featureCount, kind, partOffsets, vertexOffsets, columns } = layer
  if (!columns.zs || !columns.oneway) return
  const places = new Map() // of the ends of raised roads, by where they lie: [feature, vertex, the way it goes from there, -1 or 1]
  for (let f = 0; f < featureCount; f++) {
    if (!lengthOf(columns.zs, f) || kind[f] === 2 || segmentStyle(kind[f], columns.class ? columns.class[f] : 0).light) continue
    const zs = vertexHeights(layer, f)
    const v0 = vertexOffsets[partOffsets[f]]
    for (let p = partOffsets[f]; p < partOffsets[f + 1]; p++) {
      const last = vertexOffsets[p + 1] - 1
      if (last <= vertexOffsets[p]) continue
      for (const [v, way] of [[vertexOffsets[p], 1], [last, -1]]) {
        if (!(zs[v - v0] > 0)) continue
        const place = layer.x[v] * 4194304 + layer.y[v]
        if (!places.has(place)) places.set(place, [])
        places.get(place).push({ f, v, way, to: way > 0 ? last : vertexOffsets[p] })
      }
    }
  }
  // which way an end goes, from its first metres
  const directionOf = ({ v, way, to }) => {
    let k = v + way
    while (k !== to && Math.hypot(layer.x[k] - layer.x[v], layer.y[k] - layer.y[v]) * unit < FORK_LOOK_M) k += way
    const length = Math.hypot(layer.x[k] - layer.x[v], layer.y[k] - layer.y[v]) || 1
    return [(layer.x[k] - layer.x[v]) / length, (layer.y[k] - layer.y[v]) / length]
  }
  const widthOf = ({ f, v, way }) => {
    const state = edgeStates(layer, f)[v - vertexOffsets[partOffsets[f]] - (way > 0 ? 0 : 1)]
    return state.tunnel ? 0 : 2 * halfWidth(segmentStyle(kind[f], columns.class ? columns.class[f] : 0), state, Boolean(columns.oneway[f]))
  }
  for (const ends of places.values()) {
    if (ends.length < 3 || ends.length > 5) continue
    const whole = ends.filter(({ f }) => !columns.oneway[f])
    if (whole.length !== 1) continue
    const [deck] = whole
    const [bx, by] = directionOf(deck)
    const wide = widthOf(deck)
    // the carriageways from left to right as seen from the deck, and whether each leaves it
    const arms = ends.filter(end => end !== deck).map(end => {
      const [dx, dy] = directionOf(end)
      return { ...end, turn: Math.atan2(-bx * dy + by * dx, -(bx * dx + by * dy)), wide: widthOf(end), leaves: end.way > 0 }
    }).sort((p, q) => q.turn - p.turn || p.f - q.f)
    const first = arms.filter(arm => arm.leaves === arms[0].leaves).length
    // those of one direction lie together, and there are some of either; and they are about as wide as the deck: else it is another that goes on
    if (!wide || arms.reduce((sum, arm) => sum + arm.wide, 0) < FORK_FILL[0] * wide || arms.some(arm => arm.wide > FORK_FILL[1] * wide) || first === arms.length || arms.some((arm, k) => Math.abs(arm.turn) >= FORK_ON || (k > 0 && arms[k - 1].turn - arm.turn >= FORK_ON) || !arm.wide || arm.leaves !== (k < first ? arms[0].leaves : !arms[0].leaves))) continue
    // metres to the right of its middle: on either half the outer ones along its edge
    const own = (side, from, to) => side.forEach((arm, k) => {
      const free = to - from - arm.wide
      arm.at = free <= 0 || side.length === 1 ? (from + to) / 2 : from + arm.wide / 2 + free * k / (side.length - 1)
    })
    own(arms.slice(0, first), -wide / 2, 0)
    own(arms.slice(first), 0, wide / 2)
    const middle = [x[deck.v], y[deck.v]]
    for (const { v, way, to, at } of arms) {
      const ox = middle[0] - by * at / unit - x[v]
      const oy = middle[1] + bx * at / unit - y[v]
      let long = 0
      for (let k = v; k !== to; k += way) long += Math.hypot(layer.x[k + way] - layer.x[k], layer.y[k + way] - layer.y[k]) * unit
      const reach = Math.min(long, FORK_M)
      for (let k = v, gone = 0; gone < reach; k += way) {
        const share = 1 - gone / reach
        x[k] += ox * share
        y[k] += oy * share
        if (k === to) break
        gone += Math.hypot(layer.x[k + way] - layer.x[k], layer.y[k + way] - layer.y[k]) * unit
      }
    }
  }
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
