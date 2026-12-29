// How buildings and ways share a place: the street stays open beneath a roof or a station that stands above it, shops
// beneath a viaduct end under it, and a passage the data mark through a house has a mouth in its wall. Pure functions over
// the reader's arrays, tested under Node.
//
// The file has a building's outline and its height, and a way's marks, but seldom on which level a building stands, and of
// many no height is known. So a roof over a shopping street would be a block that bars it, and shops of an assumed height
// would swallow the railway above them. What runs through the outline tells which it is. No building goes, none gets another
// outline, and a height the file knows stays.

import { Buckets } from './grow.js'
import { lengthOf, listOf } from './lists.js'
import { SPAN_FIELDS } from './reader.js'
import { halfWidth, segmentStyle, edgeStates, vertexHeights } from './segments.js'
import { trianglesOf } from './triangles.js'

/** Starting values. */
export const OVER = {
  roof: 0.1, // the share of a roof that streets beneath it cover at least
  hall: 0.3, // and of a station on a viaduct
  rails: 10, // m of a railway that run through a station high up
  high: 25, // dm, where they lie at least
  room: 50, // dm, what is open over a street
  walk: 25, // and over a walk
  slab: 8, // dm, the least a roof is thick
  thick: 30, // and the most where its height is known
  cell: 40 // m, of the grids
}
/** Of a building under a deck. */
export const UNDER = {
  share: 0.4, // of its outline that lies beneath decks at least
  low: 25, // dm, how high they are over the ground at least
  ramp: 0.1, // the share of them that may lie lower than what is taken for their height
  gap: 2, // dm between its roof and the deck
  ends: 2 // railways that end in a building: so many, and it is the hall of a terminus, over its tracks
}
const [ROAD_DECK, LIGHT_DECK] = [15, 6] // dm, how thick decks are when the file does not say
export const MOUTH = {
  road: 45, // dm, how high a passage is, of a street,
  walk: 30, // of a walk
  rail: 55, // and of rails
  above: 5, // dm of wall over it at least
  least: 20, // dm, a lower one is none
  wide: 1.2, // m, nor a narrower one
  skims: 0.35, // the sine between way and wall: less, and it runs along the wall
  reach: 6, // m, how far inside a house the mark of a passage may begin,
  end: 10, // and how far from the end of a tunnel its mouth lies: farther in the way before the wall is not drawn
  off: 0.1, // m before the wall
  bend: 0.7 // the cosine of the turn at which a wall ends
}
const [TUNNEL, COVERED] = [2, 6] // kinds of spans
const OUTBUILDING = 8 // the kind of a roof, a shelter, a garage
const ASSUMED = 3 // from this number on a height's source says that nobody knows it
const RAIL = 2
const key = (gx, gy) => gx * 1000003 + gy

/**
 * { features, feet, tops, marks, halls, mouths }: the buildings that stand otherwise than the file's heights alone say, by
 * their numbers, with the heights of their feet and tops in decimetres and with what tells them from others (`markOf`).
 * - Over a street: a roof over a shopping street, the pumps of a filling station or a covered footbridge (a garage or a shed
 *   has no street through it), a station on a viaduct above an avenue. Such a one stands on what is open over the street, and a
 *   height the file only assumes counts from there, while one it knows stays; a station (`halls`, by their numbers too)
 *   reaches up to the tracks it carries.
 * - Under a deck, which covers much of the outline: where the height is only assumed, it ends under the deck (foot 0).
 * `thickness`: of the decks of roads and rails and of walks, in decimetres. `mouths`: where a way marked as a tunnel or as
 * covered goes through the wall of another building: { xs, ys, z, high, name, looks }, in metres, a line along the wall, z and
 * high over the ground, the class of the way and which way it goes in.
 */
export function openingsOf (houses, roads, unit, thickness = [ROAD_DECK, LIGHT_DECK]) {
  const { x, y, partOffsets, vertexOffsets, kind, columns: { height_dm: heights, height_source: sources, min_height_dm: lower } } = houses
  const cell = OVER.cell / unit
  const { zs, spans } = roads.columns
  const has = (column, f) => Boolean(column) && lengthOf(column, f) > 0
  const isHigh = f => has(zs, f) && has(spans, f)
  const markSquares = (set, ax, ay, bx, by) => {
    const dx = bx - ax
    const dy = by - ay
    const n = Math.ceil(2 * Math.max(Math.abs(dx), Math.abs(dy)) / cell) + 1
    for (let k = 0; k <= n; k++) set.add(key(Math.floor((ax + dx * k / n) / cell), Math.floor((ay + dy * k / n) / cell)))
  }
  // the squares in which decks lie, and the passages with those they lie in; the ends of railways up there
  const decked = new Set()
  const ends = new Map()
  const passed = new Set()
  const passages = passagesOf(roads, unit)
  for (const { ax, ay, bx, by } of passages) {
    const [x0, x1, y0, y1] = [Math.min(ax, bx), Math.max(ax, bx), Math.min(ay, by), Math.max(ay, by)].map(v => Math.floor(v / cell))
    for (let gx = x0; gx <= x1; gx++) for (let gy = y0; gy <= y1; gy++) passed.add(key(gx, gy))
  }
  const eachEdge = (f, visit) => {
    const v0 = roads.vertexOffsets[roads.partOffsets[f]]
    for (let p = roads.partOffsets[f]; p < roads.partOffsets[f + 1]; p++) for (let v = roads.vertexOffsets[p]; v + 1 < roads.vertexOffsets[p + 1]; v++) visit(v, v - v0)
  }
  for (let f = 0; f < roads.featureCount; f++) {
    if (!isHigh(f)) continue
    const high = vertexHeights(roads, f)
    eachEdge(f, (v, e) => { if (10 * Math.min(high[e], high[e + 1]) >= OVER.high) markSquares(decked, roads.x[v], roads.y[v], roads.x[v + 1], roads.y[v + 1]) })
    if (roads.kind[f] !== RAIL) continue
    for (let p = roads.partOffsets[f]; p < roads.partOffsets[f + 1]; p++) {
      for (const v of [roads.vertexOffsets[p], roads.vertexOffsets[p + 1] - 1]) {
        const at = placeOf(roads.x[v], roads.y[v])
        if (10 * high[v - roads.vertexOffsets[roads.partOffsets[f]]] >= OVER.high) ends.set(at, ends.has(at) ? null : [roads.x[v], roads.y[v]])
      }
    }
  }
  // the roofs, what else may stand on a viaduct, and the houses beside a passage
  const some = []
  for (let h = 0; h < houses.featureCount; h++) {
    let x0 = Infinity
    let y0 = Infinity
    let x1 = -Infinity
    let y1 = -Infinity
    for (let v = vertexOffsets[partOffsets[h]], end = vertexOffsets[partOffsets[h + 1]]; v < end; v++) {
      if (x[v] < x0) x0 = x[v]
      if (x[v] > x1) x1 = x[v]
      if (y[v] < y0) y0 = y[v]
      if (y[v] > y1) y1 = y[v]
    }
    const roof = kind[h] === OUTBUILDING
    let hall = false
    let near = false
    if (decked.size || passed.size) {
      const assumed = !roof && sources?.[h] >= ASSUMED
      for (let gx = Math.floor(x0 / cell); gx <= Math.floor(x1 / cell); gx++) {
        for (let gy = Math.floor(y0 / cell); gy <= Math.floor(y1 / cell); gy++) {
          near ||= passed.has(key(gx, gy))
          hall ||= assumed && decked.has(key(gx, gy))
        }
      }
    }
    if (roof || hall || near) some.push({ h, roof, hall, x0, y0, x1, y1, street: 0, walk: 0, rails: 0, decks: 0, under: [], tracks: [], bridge: 0, level: 0, open: lower?.[h] > 0, top: heights ? heights[h] : 100 })
  }
  const grid = new Buckets(take => some.forEach(({ x0, y0, x1, y1 }, k) => {
    for (let gx = Math.floor(x0 / cell); gx <= Math.floor(x1 / cell); gx++) for (let gy = Math.floor(y0 / cell); gy <= Math.floor(y1 / cell); gy++) take(key(gx, gy), k)
  }))
  // where the way from a to b meets the walls of a house: [share of the way, vertex a wall begins at, the one it ends at], in
  // order, and whether a lies inside
  const crossings = (h, ax, ay, bx, by) => {
    const dx = bx - ax
    const dy = by - ay
    const cuts = []
    let odd = false
    for (let p = partOffsets[h]; p < partOffsets[h + 1]; p++) {
      const end = vertexOffsets[p + 1]
      for (let v = vertexOffsets[p], w = end - 1; v < end; w = v++) {
        // on which side of the way its two ends lie
        const c0 = dx * (y[w] - ay) - dy * (x[w] - ax)
        const c1 = dx * (y[v] - ay) - dy * (x[v] - ax)
        if ((c0 > 0) === (c1 > 0)) continue
        const t = c0 / (c0 - c1)
        const s = ((x[w] + t * (x[v] - x[w]) - ax) * dx + (y[w] + t * (y[v] - y[w]) - ay) * dy) / (dx * dx + dy * dy)
        if (s <= 0) odd = !odd
        else if (s < 1) cuts.push([s, w, v])
      }
    }
    return { cuts: cuts.sort((a, b) => a[0] - b[0]), odd }
  }
  const seen = new Int32Array(some.length)
  let turn = 0
  const beside = (ax, ay, bx, by, found) => {
    turn++
    const gx0 = Math.floor(Math.min(ax, bx) / cell)
    const gx1 = Math.floor(Math.max(ax, bx) / cell)
    const gy0 = Math.floor(Math.min(ay, by) / cell)
    const gy1 = Math.floor(Math.max(ay, by) / cell)
    for (let gx = gx0; gx <= gx1; gx++) {
      for (let gy = gy0; gy <= gy1; gy++) {
        if (!grid.at(key(gx, gy))) continue
        for (let q = grid.from, to = grid.to; q < to; q++) {
          const k = grid.values[q]
          if (seen[k] === turn) continue
          seen[k] = turn
          found(some[k])
        }
      }
    }
  }
  // how much of the ways lies inside; most ways pass none of those it is asked of
  const asked = new Set()
  for (const { roof, hall, x0, y0, x1, y1 } of some) if (roof || hall) for (let gx = Math.floor(x0 / cell); gx <= Math.floor(x1 / cell); gx++) for (let gy = Math.floor(y0 / cell); gy <= Math.floor(y1 / cell); gy++) asked.add(key(gx, gy))
  const passes = f => {
    let x0 = Infinity
    let y0 = Infinity
    let x1 = -Infinity
    let y1 = -Infinity
    for (let v = roads.vertexOffsets[roads.partOffsets[f]], end = roads.vertexOffsets[roads.partOffsets[f + 1]]; v < end; v++) {
      if (roads.x[v] < x0) x0 = roads.x[v]
      if (roads.x[v] > x1) x1 = roads.x[v]
      if (roads.y[v] < y0) y0 = roads.y[v]
      if (roads.y[v] > y1) y1 = roads.y[v]
    }
    for (let gx = Math.floor(x0 / cell); gx <= Math.floor(x1 / cell); gx++) for (let gy = Math.floor(y0 / cell); gy <= Math.floor(y1 / cell); gy++) if (asked.has(key(gx, gy))) return true
    return false
  }
  for (let f = 0; f < roads.featureCount; f++) {
    const rail = roads.kind[f] === RAIL
    if ((rail && !has(zs, f)) || !passes(f)) continue
    const plain = !has(zs, f) && !has(spans, f)
    const high = plain ? null : vertexHeights(roads, f)
    let style = null
    let edges = null
    let covers = null
    // which edges are marked as covered
    const marks = f => {
      if (covers) return covers
      covers = new Uint8Array(high.length)
      const list = listOf(spans, f)
      for (let i = 0; i + SPAN_FIELDS <= list.length; i += SPAN_FIELDS) if (list[i] === COVERED) covers.fill(1, list[i + 2], list[i + 3])
      return covers
    }
    eachEdge(f, (v, e) => {
      const lies = !rail && (plain || (high[e] === 0 && high[e + 1] === 0))
      if (!lies && 10 * Math.min(high[e], high[e + 1]) < OVER.high) return
      const ax = roads.x[v]
      const ay = roads.y[v]
      const bx = roads.x[v + 1]
      const by = roads.y[v + 1]
      beside(ax, ay, bx, by, one => {
        if (!one.roof && !one.hall) return
        const { cuts, odd } = crossings(one.h, ax, ay, bx, by)
        let sum = 0
        let from = 0
        let inside = odd
        for (const [s] of [...cuts, [1]]) {
          if (inside) sum += s - from
          inside = !inside
          from = s
        }
        if (!sum) return
        const long = sum * Math.hypot(bx - ax, by - ay) * unit
        style ??= segmentStyle(roads.kind[f], roads.columns.class ? roads.columns.class[f] : 0)
        edges ??= edgeStates(roads, f)
        if (edges[e].tunnel || edges[e].enclosed) return
        const wide = long * 2 * halfWidth(style, edges[e], Boolean(roads.columns.oneway && roads.columns.oneway[f]))
        if (lies) { one[style.light ? 'walk' : 'street'] += wide; return }
        if (rail) one.rails += long
        if (!edges[e].bridge) return
        if (one.roof) {
          if (!marks(f)[e]) return
          one.bridge += wide
          one.level = Math.max(one.level, 10 * Math.max(high[e], high[e + 1]) + (style.light ? OVER.walk : OVER.room))
          return
        }
        one.decks += wide
        const deck = [10 * Math.min(high[e], high[e + 1]) - thickness[style.light ? 1 : 0], wide]
        one.under.push(deck)
        if (rail) one.tracks.push(deck)
      })
    })
  }
  const features = []
  const feet = []
  const tops = []
  const halls = []
  // the underside of decks as it lies over nearly all of them, for a ramp beside them may be lower
  const underside = under => {
    let less = UNDER.ramp * under.reduce((sum, [, wide]) => sum + wide, 0)
    return Math.floor(under.sort((a, b) => a[0] - b[0]).find(([, wide]) => (less -= wide) <= 0)?.[0] ?? 0)
  }
  for (const one of some) {
    const { h, roof, hall, street, walk, rails, decks, bridge, level, open, top } = one
    if (!(street || walk || decks || bridge) || open || !(roof || hall)) continue
    let size = 0
    for (let p = partOffsets[h]; p < partOffsets[h + 1]; p++) for (let v = vertexOffsets[p], end = vertexOffsets[p + 1], w = end - 1; v < end; w = v++) size += (x[w] - x[v]) * (y[w] + y[v]) / 2
    size = Math.abs(size) * unit * unit
    if ((street + walk + bridge) / size < (roof ? OVER.roof : OVER.hall) || (!roof && rails < OVER.rails)) {
      if (roof || decks / size < UNDER.share) continue
      const roofTop = underside(one.under) - UNDER.gap
      if (roofTop < UNDER.low - UNDER.gap || top <= roofTop) continue
      let dead = 0
      for (const end of ends.values()) if (end && holds(h, ...end)) dead++
      if (dead >= UNDER.ends) continue
      features.push(h)
      feet.push(0)
      tops.push(one.top = roofTop)
      continue
    }
    // over what lies highest in it
    const foot = Math.max(street ? OVER.room : OVER.walk, bridge / size < OVER.roof ? 0 : Math.ceil(level))
    if (sources?.[h] >= ASSUMED) {
      feet.push(foot)
      tops.push(Math.max(foot + top, underside(one.tracks)))
      if (!roof) halls.push(h)
    } else if (top >= OVER.walk + OVER.slab && !(foot > OVER.room && foot > top - OVER.slab)) {
      feet.push(Math.min(Math.max(foot, top - OVER.thick), top - OVER.slab))
      tops.push(top)
    } else continue
    features.push(h)
    one.open = true
  }
  return { features, feet, tops, marks: features.flatMap(h => markOf(houses, h)), halls, mouths: mouths() }

  function mouths () {
    const out = []
    for (const { ax, ay, bx, by, from, to, z, half, name, high, since, until } of passages) {
      const dx = bx - ax
      const dy = by - ay
      const long = Math.hypot(dx, dy)
      const near = []
      beside(ax, ay, bx, by, one => { if (!one.open) near.push(one) })
      for (const { h, top: roof } of near) {
        const { cuts, odd } = crossings(h, ax, ay, bx, by)
        cuts.forEach(([s, w, v], k) => {
          const leaves = odd === (k % 2 === 0) // the way goes out of the house there
          // before the mark begins only the wall of the house it begins in counts
          if (s < from && !(leaves === false && cuts.every(([t], i) => i <= k || t >= from))) return
          if (s > to && !(leaves && cuts.every(([t], i) => i >= k || t <= to))) return
          const gone = (s - from) * long * unit
          if (since + gone > MOUTH.end && until - gone > MOUTH.end) return
          const top = Math.min(high, roof - 10 * z - MOUTH.above)
          if (top < MOUTH.least) return
          const wx = x[v] - x[w]
          const wy = y[v] - y[w]
          const wall = Math.hypot(wx, wy)
          const sine = Math.abs(dx * wy - dy * wx) / long / wall
          if (sine < MOUTH.skims) return
          // the place just before it
          const out0 = leaves ? 1 : -1
          const px = ax + s * dx + out0 * dx / long * 0.5 / unit
          const py = ay + s * dy + out0 * dy / long * 0.5 / unit
          if (near.some(other => other.h !== h && holds(other.h, px, py))) return
          // the wall to both sides of the place, round slight bends of it
          const side = Math.sign((dx * wy - dy * wx) * out0)
          const wide = half / sine / unit
          const at = ((ax + s * dx - x[w]) * wx + (ay + s * dy - y[w]) * wy) / wall
          const line = [...wallFrom(h, w, v, at, wide, -1).reverse(), ...wallFrom(h, w, v, at, wide, 1)]
          if (line.reduce((sum, [px, py], k) => (k ? sum + Math.hypot(px - line[k - 1][0], py - line[k - 1][1]) : 0), 0) * unit < MOUTH.wide) return
          const off = side * MOUTH.off / unit
          out.push({ xs: line.map(([px, , nx]) => (px + off * nx) * unit), ys: line.map(([, py, , ny]) => (py + off * ny) * unit), z, high: top / 10, name, looks: [-out0 * dx / long, -out0 * dy / long] })
        })
      }
    }
    return out
  }
  // The wall of a house from a place of it on, `at` from vertex w on the way to v, as far as `rest` with its outline (1) or against
  // it (-1): points with the way across it there. It ends at a corner.
  function wallFrom (h, w, v, at, rest, dir) {
    let p = partOffsets[h]
    while (vertexOffsets[p + 1] <= w) p++
    const first = vertexOffsets[p]
    const count = vertexOffsets[p + 1] - vertexOffsets[p]
    const step = (k, by) => first + (k - first + by + count) % count
    const across = (a, b) => { const l = Math.hypot(x[b] - x[a], y[b] - y[a]); return [(y[b] - y[a]) / l, -(x[b] - x[a]) / l, l] }
    let [nx, ny, l] = across(w, v)
    const out = []
    let from = [x[w] + (x[v] - x[w]) * at / l, y[w] + (y[v] - y[w]) * at / l]
    let left = dir > 0 ? l - at : at
    for (let k = 0; k < count; k++) {
      const to = dir > 0 ? v : w
      if (left >= rest) {
        out.push([from[0] - dir * ny * rest, from[1] + dir * nx * rest, nx, ny])
        break
      }
      rest -= left
      const next = dir > 0 ? [v, step(v, 1)] : [step(w, -1), w]
      const [mx, my, m] = across(...next)
      const straight = mx * nx + my * ny
      if (!(straight > MOUTH.bend)) {
        out.push([x[to], y[to], nx, ny])
        break
      }
      out.push([x[to], y[to], (nx + mx) / (1 + straight), (ny + my) / (1 + straight)])
      from = [x[to], y[to]]
      ;[w, v] = next
      ;[nx, ny, left] = [mx, my, m]
    }
    return out
  }
  function holds (h, px, py) {
    let odd = false
    for (let p = partOffsets[h]; p < partOffsets[h + 1]; p++) for (let v = vertexOffsets[p], end = vertexOffsets[p + 1], w = end - 1; v < end; w = v++) if ((y[w] > py) !== (y[v] > py) && px < x[w] + (py - y[w]) / (y[v] - y[w]) * (x[v] - x[w])) odd = !odd
    return odd
  }
}

// The edges of ways marked as a tunnel or covered that do not lie in the ground, in units; the first and the last of a
// passage go on a little: `from` and `to` say which share of the edge has the mark.
function passagesOf (roads, unit) {
  const out = []
  const ends = new Map() // how many passages end at a point
  const { spans, zs } = roads.columns
  if (!spans) return out
  const reach = MOUTH.reach / unit
  for (let f = 0; f < roads.featureCount; f++) {
    if (!lengthOf(spans, f)) continue
    const list = listOf(spans, f)
    let marks = null // 1 a tunnel, 2 covered
    const v0 = roads.vertexOffsets[roads.partOffsets[f]]
    const n = roads.vertexOffsets[roads.partOffsets[f + 1]] - v0
    for (let i = 0; i + SPAN_FIELDS <= list.length; i += SPAN_FIELDS) {
      if (list[i] !== TUNNEL && list[i] !== COVERED) continue
      marks ??= new Uint8Array(n)
      for (let e = list[i + 2]; e < Math.min(list[i + 3], n - 1); e++) if (marks[e] !== 1) marks[e] = list[i] === TUNNEL ? 1 : 2
    }
    if (!marks) continue
    const high = lengthOf(zs ?? [], f) ? vertexHeights(roads, f) : null
    const style = segmentStyle(roads.kind[f], roads.columns.class ? roads.columns.class[f] : 0)
    const edges = edgeStates(roads, f)
    const has = (p, v, mark = marks[v - v0]) => v >= roads.vertexOffsets[p] && v + 1 < roads.vertexOffsets[p + 1] && mark > 0 && marks[v - v0] === mark && !(high && (high[v - v0] < 0 || high[v + 1 - v0] < 0))
    for (let p = roads.partOffsets[f]; p < roads.partOffsets[f + 1]; p++) {
      let run = [] // the edges of one passage, one after another
      for (let v = roads.vertexOffsets[p]; v + 1 < roads.vertexOffsets[p + 1]; v++) {
        if (!has(p, v)) continue
        const ax = roads.x[v]
        const ay = roads.y[v]
        const bx = roads.x[v + 1]
        const by = roads.y[v + 1]
        if (ax === bx && ay === by) continue
        const mark = marks[v - v0]
        const before = !has(p, v - 1, mark)
        const after = !has(p, v + 1, mark)
        if (before) run = []
        const one = { ax, ay, bx, by, before, after, covered: mark === 2, run, z: high ? Math.min(high[v - v0], high[v + 1 - v0]) : 0, half: halfWidth(style, edges[v - v0], Boolean(roads.columns.oneway && roads.columns.oneway[f])), name: style.name, high: style.group === 'rail' ? MOUTH.rail : style.light ? MOUTH.walk : MOUTH.road }
        run.push(one)
        for (const end of [one.before && `${ax},${ay}`, one.after && `${bx},${by}`]) if (end) ends.set(end, (ends.get(end) ?? 0) + 1)
        out.push(one)
      }
    }
  }
  // an end where another passage begins is none
  const single = (x, y) => ends.get(`${x},${y}`) === 1
  for (const { before, run } of out) {
    if (!before) continue
    let sum = single(run[0].ax, run[0].ay) ? 0 : Infinity
    for (const one of run) { one.since = one.covered ? 0 : sum; sum += Math.hypot(one.bx - one.ax, one.by - one.ay) * unit }
    sum = single(run.at(-1).bx, run.at(-1).by) ? 0 : Infinity
    for (const one of run.toReversed()) { sum += Math.hypot(one.bx - one.ax, one.by - one.ay) * unit; one.until = one.covered ? 0 : sum }
  }
  return out.map(({ ax, ay, bx, by, before, after, covered, run, ...rest }) => {
    const long = Math.hypot(bx - ax, by - ay)
    const more = [before && single(ax, ay) ? reach / long : 0, after && single(bx, by) ? reach / long : 0]
    const all = 1 + more[0] + more[1]
    if (covered) rest.since = -Infinity
    return { ...rest, ax: ax - more[0] * (bx - ax), ay: ay - more[0] * (by - ay), bx: bx + more[1] * (bx - ax), by: by + more[1] * (by - ay), from: more[0] / all, to: (1 + more[0]) / all }
  })
}

// What tells a building from every other in a layer and in one of some of its features: its first two corners, for neighbours
// may begin at one place, and how many it has.
const markOf = ({ x, y, partOffsets, vertexOffsets }, h) => {
  const v = vertexOffsets[partOffsets[h]]
  return [placeOf(x[v], y[v]), placeOf(x[v + 1], y[v + 1]), vertexOffsets[partOffsets[h + 1]] - v]
}

/**
 * The layer, or one of some of its features, with the feet and the tops of the houses that stand otherwise (`openingsOf`), and with
 * `over`: those over a street by their numbers, and whether each is a station.
 */
export function withFeet (layer, { features, marks, feet, tops, halls }) {
  if (!feet.length) return layer
  const known = new Map() // by the first corner
  feet.forEach((_, k) => { const own = marks[3 * k]; if (!known.has(own)) known.set(own, []); known.get(own).push(k) })
  let columns = null
  const over = new Map()
  for (let f = 0; f < layer.featureCount; f++) {
    const v = layer.vertexOffsets[layer.partOffsets[f]]
    const there = known.get(placeOf(layer.x[v], layer.y[v]))
    if (!there) continue
    const mark = markOf(layer, f)
    const k = there.find(k => mark.every((m, n) => m === marks[3 * k + n]))
    if (k === undefined) continue
    const { height_dm: high = new Int32Array(layer.featureCount).fill(100), min_height_dm: low = new Int32Array(layer.featureCount) } = layer.columns
    columns ??= { ...layer.columns, height_dm: Int32Array.from(high), min_height_dm: Int32Array.from(low) }
    columns.height_dm[f] = tops[k]
    columns.min_height_dm[f] = feet[k]
    if (feet[k] > 0) over.set(f, halls.includes(features[k]))
  }
  return columns ? { ...layer, columns, over } : layer
}
const placeOf = (x, y) => x * 2 ** 26 + y

/**
 * What closes the houses over a street (`over` of a layer of `withFeet`) from beneath, for a building has walls and a roof alone:
 * { xs, ys, index, high }, in metres, the corners of an outline and of its holes, the triangles over them and the height of
 * its foot. `stands`: of `buildingStands`, or null on level ground.
 */
export function undersidesOf (layer, unit, stands = null) {
  const out = []
  for (const f of layer.over?.keys() ?? []) {
    const high = (stands ? stands.bases[f] : 0) + layer.columns.min_height_dm[f] / 10
    let rings = []
    const put = () => {
      if (!rings.length) return
      const index = trianglesOf(rings[0], rings.slice(1))
      const corners = rings.flat()
      out.push({ xs: corners.map(p => p.x), ys: corners.map(p => p.y), index, high })
      rings = []
    }
    for (let p = layer.partOffsets[f]; p < layer.partOffsets[f + 1]; p++) {
      if (layer.roles[p] === 0) put()
      const ring = []
      for (let v = layer.vertexOffsets[p]; v < layer.vertexOffsets[p + 1]; v++) ring.push({ x: layer.x[v] * unit, y: layer.y[v] * unit })
      rings.push(ring)
    }
    put()
  }
  return out
}
