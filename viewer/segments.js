// Road and rail geometry from the segment layer, as pure functions over the reader's
// arrays (tested under Node). Every vertex stands at the height the file gives it (`zs`,
// decimetres; none means on the ground).
//
// - Ground ribbons: stretches on the ground, one buffer, triangles sorted by (level, class
//   rank), drawn without depth so that the order of the buffer is the drawing order. With
//   terrain they are level across, with cut and fill faces, and every vertex carries a
//   pull toward the camera (drape.js `levelLine`).
// - Bodies (one buffer, depth): a raised stretch is a deck with a top, sides down by the
//   deck thickness, an underside and low parapets when it is a bridge, and sides down to
//   the ground otherwise (ramps, embankments); a stretch below the ground outside a tunnel
//   is a trench: its floor and two walls up to the ground; a dark portal closes a trench
//   where a tunnel starts.
// - Openings: the outline of every trench at the ground, where the ground is cut.
// - Ghosts: tunnel stretches flat at the ground, drawn only on request.
// - Piers: one row for all the lines of a deck, where its underside is high enough (piers.js).
// Indoor stretches, and covered ones in the ground or in a building, are left out unless asked for. Every triangle carries the
// number of its class, so that classes can be switched off by rebuilding the index.

import { listOf, lengthOf } from './lists.js'
import { hiddenOf, openFor } from './deck-floor.js'
import { free } from './free.js'
import { Buckets, Grow } from './grow.js'
import { GroundCuts, alongLine, shifted, stationsOf } from './joints.js'
import { junctionPlan, junctionsOf, laySurface, rampStarts } from './junctions.js'
import { Lanes, NO_LANE, laneAt, runsOf } from './lanes.js'
import { PIER_ALONG, placeAll } from './piers.js'
import { asideStep, edgesOf, piece, sharedRibbon, wedges } from './roads.js'
import { ROAD_CLASSES, RAIL_CLASSES, SPAN_FIELDS } from './reader.js'

export const MITER_LIMIT = 2.5
export const PARAPET_M = 1.0
export const KERB_M = 0.2 // where a deck goes on beyond the edge (road-room.js)
export const SUNK_M = 0.12 // a carriageway on such a deck lies this far below its walks and rails
export const RAIL_M = 0.09 // and tracks that run in streets, over the surface of a crossing (junctions.js), as on the ground
export const IN_STREETS = new Set(['tram', 'light_rail'])
const OUTLINE_M = 0.1 // half as wide as the railing of a surface piers keep off, which count as lying so far down in its slab:
const OUTLINE_LOW_M = 1.05 // the end of no deck, and at no height the decimetres of the file give anything else
export const WALK_M = 0.03 // a walk on a deck lies over tracks and lanes at its height
export const PIER_MIN_M = 3 // the lowest underside that gets piers
export const PIER_SPACING_M = { road: 30, rail: 12, light: 15 }
export const DECK_THICKNESS_M = 1.5 // when the file's header does not say
export const LIGHT_DECK_THICKNESS_M = 0.6
export const CONCRETE = [176, 174, 168]
export const PARAPET = [206, 204, 198]
export const TRENCH = [150, 148, 142]
export const PORTAL = [36, 36, 42]
const BRIDGE = 1
const TUNNEL = 2
const ORDER = 3
const WIDTH = 4
const INDOOR = 5
const COVERED = 6
const STRUCTURE = 7
const LIGHT = new Set(['footway', 'path', 'cycleway', 'steps'])

// Width in metres (of a road in both directions), colour and drawing rank (minor first):
// starting values
const ROAD_STYLE = {
  motorway: [20, [226, 122, 82], 16],
  trunk: [16, [236, 152, 90], 15],
  primary: [14, [246, 200, 110], 14],
  secondary: [12, [250, 226, 150], 13],
  tertiary: [10, [255, 255, 255], 12],
  residential: [7, [255, 255, 255], 11],
  unclassified: [7, [255, 255, 255], 11],
  living_street: [6, [250, 250, 245], 10],
  service: [5, [246, 246, 240], 9],
  pedestrian: [4, [228, 226, 236], 8],
  track: [3, [196, 170, 120], 5],
  cycleway: [2, [150, 170, 220], 6],
  footway: [2, [210, 160, 150], 7],
  steps: [2, [200, 130, 120], 7],
  path: [1.5, [180, 140, 100], 4],
  bridleway: [1.5, [160, 140, 90], 4],
  unknown: [5, [235, 235, 230], 3]
}
const RAIL_STYLE = {
  standard_gauge: [4, [90, 90, 100], 17],
  narrow_gauge: [3, [90, 90, 100], 17],
  subway: [4, [110, 90, 140], 17],
  light_rail: [3.5, [100, 100, 130], 17],
  monorail: [3, [100, 110, 140], 17],
  tram: [3, [120, 110, 130], 17],
  funicular: [3, [110, 100, 100], 17],
  unknown: [3, [110, 110, 110], 17]
}

/** The style of a segment: { name, group, width, colour, rank, light }. */
export function segmentStyle (kind, classCode) {
  const rail = kind === 2
  const table = rail ? RAIL_CLASSES : ROAD_CLASSES
  const name = table[classCode] || 'unknown'
  const [width, colour, rank] = (rail ? RAIL_STYLE : ROAD_STYLE)[name] || (rail ? RAIL_STYLE.unknown : ROAD_STYLE.unknown)
  return { name, group: rail ? 'rail' : 'road', width, colour, rank, light: !rail && LIGHT.has(name) }
}

const PAVED = segmentStyle(1, Object.keys(ROAD_CLASSES).find(code => ROAD_CLASSES[code] === 'footway'))

export function bridgeTint (colour) {
  return [Math.round(colour[0] * 0.75 + 200 * 0.25), Math.round(colour[1] * 0.75 + 120 * 0.25), Math.round(colour[2] * 0.75 + 60 * 0.25)]
}

function spansOf (layer, f) {
  const list = layer.columns.spans ? listOf(layer.columns.spans, f) : []
  const out = []
  for (let i = 0; i + SPAN_FIELDS <= list.length; i += SPAN_FIELDS) out.push({ kind: list[i], value: list[i + 1], first: list[i + 2], last: list[i + 3] })
  return out
}

// Whether what covers an edge (from vertex e to e + 1 of a feature) hides it: in the ground, and up in a building, where it is no
// bridge. A street on the ground under a roof, a building or a deck is one like any other, open at both ends, and so is a bridge.
const shuts = (layer, f) => {
  const zs = layer.columns.zs && lengthOf(layer.columns.zs, f) ? listOf(layer.columns.zs, f) : null
  return (e, bridge) => zs !== null && (zs[e] < 0 || zs[e + 1] < 0 || (!bridge && (zs[e] > 0 || zs[e + 1] > 0)))
}

/**
 * Per edge of a feature (edge e runs from vertex e to e + 1, counted over the feature's
 * vertices): tunnel, bridge, enclosed (indoor, or covered and in the ground or a building), order (signed, the one farthest
 * from 0), width in metres (0 when the class width applies) and what a bridge is built as (STRUCTURES of reader.js, 0 unknown); in a layer of road-room.js
 * also `joined`, the bits of the sides where the deck goes on: 1 and 2 left and right, 4 and
 * 8 the same where what lies there is raised itself. `list`, `joined`: other spans and bits in place of the layer's.
 */
export function edgeStates (layer, f, list = layer.columns.spans ? listOf(layer.columns.spans, f) : [], joined = layer.joined?.get(f)) {
  const n = layer.vertexOffsets[layer.partOffsets[f + 1]] - layer.vertexOffsets[layer.partOffsets[f]]
  // most edges have no span: they share one state, and so do all that are alike (`stateOf`)
  const edges = new Array(Math.max(n - 1, 0)).fill(NO_SPAN)
  if (!list.length && !joined) return edges
  if (STATE.length < 4 * edges.length) STATE = new Float64Array(8 * edges.length)
  STATE.fill(0, 0, 4 * edges.length)
  let covered = null
  for (let i = 0; i + SPAN_FIELDS <= list.length; i += SPAN_FIELDS) {
    const kind = list[i]
    const value = list[i + 1]
    if (kind === COVERED) covered ??= shuts(layer, f)
    for (let e = list[i + 2]; e < list[i + 3] && e < edges.length; e++) {
      const k = 4 * e
      // 8: an edge with a span, whatever it says
      STATE[k] |= kind === TUNNEL ? 9 : kind === BRIDGE ? 10 : kind === INDOOR ? 12 : kind === COVERED ? 24 : 8
      if (kind === ORDER) { if (Math.abs(value) > Math.abs(STATE[k + 1])) STATE[k + 1] = value } else if (kind === WIDTH) STATE[k + 2] = value / 10
      else if (kind === STRUCTURE) STATE[k + 3] = value
    }
  }
  if (covered) for (let e = 0; e < edges.length; e++) if (STATE[4 * e] & 16 && covered(e, (STATE[4 * e] & 2) > 0)) STATE[4 * e] |= 4
  for (let e = 0; e < edges.length; e++) if (joined || STATE[4 * e]) edges[e] = stateOf(STATE[4 * e], STATE[4 * e + 1], STATE[4 * e + 2], joined?.[e], STATE[4 * e + 3])
  return edges
}
let STATE = new Float64Array(96) // flags, order, width and structure of every edge of the feature at hand
const states = new Map() // width -> order -> by flags and joined bits: the state, one for all edges that are alike; nobody writes into it
function stateOf (flags, order, width, joined, structure = 0) {
  let orders = states.get(width)
  if (!orders) states.set(width, orders = new Map())
  let own = orders.get(order)
  if (!own) orders.set(order, own = [])
  const k = 8 * (17 * structure + (joined === undefined ? 0 : joined + 1)) + (flags & 7)
  return (own[k] ??= { tunnel: (flags & 1) > 0, bridge: (flags & 2) > 0, enclosed: (flags & 4) > 0, order, width, ...(structure > 0 && { structure }), ...(joined !== undefined && { joined }) })
}
/** Which edges of a feature are not drawn, for they lie in a tunnel or are enclosed (`edgeStates`), a 1 for each, in `out` or a longer list. */
export function hiddenEdges (layer, f, out) {
  const n = layer.vertexOffsets[layer.partOffsets[f + 1]] - layer.vertexOffsets[layer.partOffsets[f]]
  if (out.length < n) out = new Uint8Array(2 * n)
  out.fill(0, 0, n)
  const list = listOf(layer.columns.spans, f)
  let covered = null
  for (let i = 0; i + SPAN_FIELDS <= list.length; i += SPAN_FIELDS) {
    // 2: a bridge, 4: covered
    const bit = list[i] === TUNNEL || list[i] === INDOOR ? 1 : list[i] === BRIDGE ? 2 : list[i] === COVERED ? 4 : 0
    if (bit === 4) covered ??= shuts(layer, f)
    if (bit) for (let e = list[i + 2]; e < list[i + 3] && e < n - 1; e++) out[e] |= bit
  }
  for (let e = 0; e < n - 1; e++) out[e] = out[e] & 1 || (out[e] & 4 && covered(e, (out[e] & 2) > 0)) ? 1 : 0
  return out
}
const NO_SPAN = { tunnel: false, bridge: false, enclosed: false, order: 0, width: 0 }

/**
 * Whether a part's end stands where a tunnel may continue: a line's own end (code 0, or a
 * layer without cut codes) always; a cut end (code 1 or 2, its neighbouring piece not
 * loaded) only where a span of that vertex alone of kind tunnel says a tunnel begins or ends
 * exactly there. `v` is the end's vertex over the feature's vertices.
 */
export function partEnd (layer, f, p, v, which) {
  const codes = which === 'start' ? layer.cutStart : layer.cutEnd
  if (!codes || !codes[p]) return true
  return spansOf(layer, f).some(span => span.kind === TUNNEL && span.first === v && span.last === v)
}

/** The height in metres of every vertex of a feature, over all its parts. */
export function vertexHeights (layer, f) {
  const n = layer.vertexOffsets[layer.partOffsets[f + 1]] - layer.vertexOffsets[layer.partOffsets[f]]
  const zs = layer.columns.zs ? listOf(layer.columns.zs, f) : null
  if (!zs || zs.length !== n) return new Array(n).fill(0)
  // into a list of its own kind of number, whatever kind the file's come in
  const out = new Array(n)
  for (let v = 0; v < n; v++) out[v] = Number(zs[v]) / 10
  return out
}

/** Where the outer corner of a turn would stand out beyond half the width of a strip by more than so many metres, the strip goes
 * round it, in a circle as wide. */
export const ROUND_M = 0.5
/** Whether it does, at a turn whose miter is `scale` half widths long. */
export const isRound = (scale, half) => half * (scale - 1) > ROUND_M

/**
 * A line on the ground with each of its sharp turns there three times, for the three cross-sections with which a strip goes
 * round it (roads.js `edgesOf`): { xs, ys, rounds }, `rounds` the numbers of the first of them; `half`: of the line as its file states it, for all the looks.
 */
function withRounds ({ xs, ys }, half) {
  const rounds = []
  let outX = xs
  let outY = ys
  for (let i = 1; i + 1 < xs.length; i++) {
    const ax = xs[i] - xs[i - 1]
    const ay = ys[i] - ys[i - 1]
    const bx = xs[i + 1] - xs[i]
    const by = ys[i + 1] - ys[i]
    // most turn too little for any width
    const on = ax * bx + ay * by
    if (on > 0 && Math.abs(ax * by - ay * bx) < 0.3 * on) continue
    const long = Math.hypot(ax, ay) * Math.hypot(bx, by)
    const scale = long && 1 / Math.sqrt(Math.max(1e-6, (1 + (ax * bx + ay * by) / long) / 2))
    if (!isRound(scale, half)) continue
    if (!rounds.length) [outX, outY] = [xs.slice(), ys.slice()]
    const at = i + 2 * rounds.length
    rounds.push(at)
    outX.splice(at, 0, xs[i], xs[i])
    outY.splice(at, 0, ys[i], ys[i])
  }
  return { xs: outX, ys: outY, rounds: rounds.length ? rounds : null }
}

const STREET_RANK = 8 // of a pedestrian street: what ranks lower is a track, a path or a flight of stairs

/** Half the width of a stretch in metres: its width span, else its class's width, halved
 * again for a one-way road (the class widths are of both directions). */
export function halfWidth (style, state, oneway) {
  if (state.width > 0) return state.width / 2
  return (oneway ? style.width / 2 : style.width) / 2
}

/**
 * How wide a road may be that runs back beside itself, as in the turns of a mountain pass (m): what its nearest stretch leaves
 * it with a metre for a wall on both sides, or Infinity where it never does. Two stretches count from 60 m of road between them on,
 * where they run against one another; `lies(v)`: whether the edge from vertex `v` on lies on the ground. The whole road is as wide.
 */
export function roomInTurns ({ x, y, partOffsets, vertexOffsets }, f, unit, lies) {
  let least = Infinity
  for (let p = partOffsets[f]; p < partOffsets[f + 1]; p++) {
    const from = vertexOffsets[p]
    const end = vertexOffsets[p + 1] - 1
    if (end - from < 3) continue
    // most ways never turn so far from where they began
    let turned = false
    const ox = x[from + 1] - x[from]
    const oy = y[from + 1] - y[from]
    for (let v = from + 1; v < end && !turned; v++) {
      const dx = x[v + 1] - x[v]
      const dy = y[v + 1] - y[v]
      turned = ox * dx + oy * dy < 0.25 * Math.sqrt((ox * ox + oy * oy) * (dx * dx + dy * dy))
    }
    if (turned) least = Math.min(least, nearestBack(x, y, from, end, unit, lies))
  }
  return least - 2
}
function nearestBack (x, y, from, end, unit, lies) {
  const edges = [] // their beginnings, directions and lengths, and how far along the road they begin
  let along = 0
  for (let v = from; v < end; v++) {
    const dx = (x[v + 1] - x[v]) * unit
    const dy = (y[v + 1] - y[v]) * unit
    const length = Math.hypot(dx, dy)
    if (length > 0.5 && lies(v)) edges.push([x[v] * unit, y[v] * unit, dx / length, dy / length, length, along])
    along += length
  }
  let least = Infinity
  for (const [ax, ay, adx, ady, long, at] of edges) {
    const mx = ax + adx * long / 2
    const my = ay + ady * long / 2
    for (const [bx, by, bdx, bdy, length, from] of edges) {
      if (adx * bdx + ady * bdy > -0.9) continue
      const t = (mx - bx) * bdx + (my - by) * bdy
      if (t >= 0 && t <= length && Math.abs(at + long / 2 - from - t) >= 60) least = Math.min(least, Math.abs((my - by) * bdx - (mx - bx) * bdy))
    }
  }
  return least
}

/** The miter of every vertex of one part (x, y in metres, y north): unit direction to the left
 * edge and its scale. */
export function miters (xs, ys) {
  const n = xs.length
  directions(xs, ys)
  const out = new Array(n)
  for (let i = 0; i < n; i++) {
    miterAt(i, n)
    out[i] = { x: MITER.x, y: MITER.y, scale: MITER.scale }
  }
  return out
}

/** The same in two lists that are used again, `out.x` and `out.y`: the way to the left edge for a half width of 1. */
export function mitersInto (out, xs, ys) {
  const n = xs.length
  if (out.x.length < n) {
    out.x = new Float64Array(2 * n)
    out.y = new Float64Array(2 * n)
  }
  directions(xs, ys)
  const { x, y } = out
  for (let i = 0; i < n; i++) {
    miterAt(i, n)
    x[i] = MITER.x * MITER.scale
    y[i] = MITER.y * MITER.scale
  }
  return out
}
export function newMiters () { return { x: new Float64Array(64), y: new Float64Array(64) } }

function directions (xs, ys) {
  const n = xs.length
  const last = Math.max(n - 2, 0) // the last edge
  if (DIRECTION.x.length <= last) {
    DIRECTION.x = new Float64Array(2 * n)
    DIRECTION.y = new Float64Array(2 * n)
  }
  const { x: ex, y: ey } = DIRECTION
  let first = -1 // the first edge with a length
  for (let i = 0; i < n - 1; i++) {
    const dx = xs[i + 1] - xs[i]
    const dy = ys[i + 1] - ys[i]
    const len = Math.hypot(dx, dy)
    // an edge of no length takes the direction of its neighbour
    if (len > 0) {
      ex[i] = dx / len
      ey[i] = dy / len
      if (first < 0) first = i
    } else if (first >= 0) {
      ex[i] = ex[i - 1]
      ey[i] = ey[i - 1]
    }
  }
  for (let i = 0; i <= (first < 0 ? last : first - 1); i++) {
    ex[i] = first < 0 ? 1 : ex[first]
    ey[i] = first < 0 ? 0 : ey[first]
  }
}

function miterAt (i, n) {
  const { x: ex, y: ey } = DIRECTION
  const a = Math.max(i - 1, 0)
  const b = Math.min(i, Math.max(n - 2, 0))
  let mx = -(ey[a] + ey[b])
  let my = ex[a] + ex[b]
  let len = Math.hypot(mx, my)
  if (len < 1e-9) { mx = -ey[a]; my = ex[a]; len = 1 }
  mx /= len
  my /= len
  // the miter's length over the half width: 1 / cos of half the turn, limited
  const cos = mx * -ey[a] + my * ex[a]
  MITER.x = mx
  MITER.y = my
  MITER.scale = Math.min(1 / Math.max(cos, 1e-6), MITER_LIMIT)
}
const MITER = { x: 0.5, y: 0.5, scale: 0.5 }
const DIRECTION = { x: new Float64Array(64), y: new Float64Array(64) } // of the edges of the line at hand

/** `room`: for about how many vertices, twice as many triangles at most. */
export function newBuffer (room = 0, faces = room) {
  const of = (List, n) => new Grow(List, Math.max(64, n))
  return { positions: of(Float32Array, 3 * room), colours: of(Uint8Array, 3 * room), index: of(Uint32Array, 3 * faces), cls: of(Uint16Array, faces), next: 0 }
}

export function vertex (buffer, x, y, z, colour) {
  buffer.positions.push3(x, y, z)
  buffer.colours.push3(colour[0], colour[1], colour[2])
  return buffer.next++
}

// A buffer that `lift`s adds each point's base `b` (its ground under terrain) to every
// height it is given; flat buffers do not, they are cut to the ground later.
const lifted = (buffer, p) => (buffer.lift ? (p.b || 0) : 0)

/** A strip along points [{ lx, lz, ly, rx, rz, ry, b }] (the left and the right edge with their heights,
 * and the base); `of` (a height -> the one drawn). An end that begins wider than its way has a `core`,
 * the corners of its own width, and wedges beside it (roads.js). */
function strip (buffer, points, colour, cls, of = y => y) {
  const n = points.length
  const first = points[0]
  const last = points[n - 1]
  if (first.core) pairAt(buffer, first, of, colour)
  const base = buffer.next
  for (let i = 0; i < n; i++) {
    const p = points[i]
    if (!p.core) {
      pairAt(buffer, p, of, colour)
      continue
    }
    const lift = lifted(buffer, p)
    const [[lx, ly], [rx, ry]] = p.core
    vertex(buffer, lx, of(p.ly) + lift, -ly, colour)
    vertex(buffer, rx, of(p.ry) + lift, -ry, colour)
  }
  if (last.core) pairAt(buffer, last, of, colour)
  if (first.core || last.core) wedges(buffer, base, n, [first.core, last.core], () => buffer.cls.push2(cls, cls))
  // what lies between an end and the bent edge it meets, by vertices of one side alone: no line is drawn there
  for (const p of [first, last]) {
    if (!p.lip) continue
    const from = buffer.next
    for (const [x, y, h] of [[p.lx, -p.lz, p.ly], ...(p === first ? p.lip : [...p.lip].reverse()), [p.rx, -p.rz, p.ry]]) for (let k = 0; k < 2; k++) vertex(buffer, x, of(h) + lifted(buffer, p), -y, colour)
    for (let k = 1; k <= p.lip.length; k++) {
      buffer.index.push3(from, from + 2 * k, from + 2 * k + 2)
      buffer.cls.push(cls)
    }
  }
  for (let i = 0; i < points.length - 1; i++) {
    piece(buffer, base + 2 * i, i === points.length - 2 && points[i + 1].slant)
    buffer.cls.push2(cls, cls)
  }
}

// The left and the right edge of a point.
function pairAt (buffer, p, of, colour) {
  const lift = lifted(buffer, p)
  vertex(buffer, p.lx, of(p.ly) + lift, p.lz, colour)
  vertex(buffer, p.rx, of(p.ry) + lift, p.rz, colour)
}

/** A vertical wall along one edge (side 1 the left, -1 the right) between two heights, `low` and `high` of
 * the edge's own, but where another way comes in: `gaps`, [from, to] in metres along the line. */
function wall (buffer, points, side, low, high, colour, cls, gaps = null) {
  if (!gaps?.length) {
    const base = buffer.next
    for (let i = 0; i < points.length; i++) {
      const p = points[i]
      const lift = lifted(buffer, p)
      const x = side > 0 ? p.lx : p.rx
      const z = side > 0 ? p.lz : p.rz
      const y = side > 0 ? p.ly : p.ry
      vertex(buffer, x, low(y) + lift, z, colour)
      vertex(buffer, x, high(y) + lift, z, colour)
    }
    return faces(buffer, base, points.length, cls)
  }
  const edge = side > 0 ? p => [p.lx, p.ly, p.lz] : p => [p.rx, p.ry, p.rz]
  const at = s => {
    const n = Math.max(1, points.findIndex(p => p.s >= s))
    const p = points[n - 1]
    const q = points[n]
    const t = q.s > p.s ? (s - p.s) / (q.s - p.s) : 0
    const a = [...edge(p), lifted(buffer, p)]
    const b = [...edge(q), lifted(buffer, q)]
    return a.map((v, k) => v + t * (b[k] - v))
  }
  const end = points[points.length - 1].s
  let from = points[0].s
  for (const [a, b] of [...gaps].sort((p, q) => p[0] - q[0]).concat([[end, end]])) {
    const to = Math.min(a, end)
    if (to - from > 0.02) upright(buffer, [at(from), ...points.filter(p => p.s > from + 1e-3 && p.s < to - 1e-3).map(p => [...edge(p), lifted(buffer, p)]), at(to)], low, high, colour, cls)
    from = Math.max(from, b)
  }
}

/** What stands along places [x, y, z, base], from `low` to `high` of their heights. */
function upright (buffer, places, low, high, colour, cls) {
  const base = buffer.next
  for (const [x, y, z, lift] of places) {
    vertex(buffer, x, low(y) + lift, z, colour)
    vertex(buffer, x, high(y) + lift, z, colour)
  }
  faces(buffer, base, places.length, cls)
}

// Where both edges of a line lie beneath another, of the stretches of either: [[from on the left, on the right], [to on the left, on the right]].
function beneath ({ left, right } = { left: [], right: [] }) {
  const out = []
  for (const [a, b] of left) for (const [c, d] of right) if (Math.min(b, d) - Math.max(a, c) > 0.05) out.push([[a, c], [b, d]])
  return out.sort((p, q) => p[0][0] - q[0][0])
}

// Lets a walk follow the surface of a crossing on a bridge: `drapes`: of deck-floor.js, `at`: how far along its part the strip begins.
function draped (points, drapes, at) {
  for (const { places } of drapes) {
    const first = places[0] - at
    const last = places[places.length - 3] - at
    // the points the strip has, its ends among them
    for (const p of points) {
      if (p.s < first - 0.3 || p.s > last + 0.3) continue
      let i = 0
      while (i + 6 < places.length && places[i + 3] - at < p.s) i += 3
      const t = Math.max(0, Math.min(1, (p.s - places[i] + at) / (places[i + 3] - places[i])))
      p.ly = places[i + 1] + t * (places[i + 4] - places[i + 1]) - p.b
      p.ry = places[i + 2] + t * (places[i + 5] - places[i + 2]) - p.b
    }
    for (let i = 0; i < places.length; i += 3) {
      const s = places[i] - at
      const n = points.findIndex(p => p.s >= s)
      if (n < 1 || points[n].s - s < 0.01) continue
      const p = points[n - 1]
      const q = points[n]
      const t = q.s > p.s ? (s - p.s) / (q.s - p.s) : 0
      const own = {}
      for (const key of ['lx', 'ly', 'lz', 'rx', 'ry', 'rz', 'b']) own[key] = p[key] + t * (q[key] - p[key])
      points.splice(n, 0, { ...own, s, ly: places[i + 1] - own.b, ry: places[i + 2] - own.b })
    }
  }
}

// What of the points of a strip lies outside such stretches, as strips of their own that end along the edge of what covers it.
function uncovered (points, stretches) {
  const first = points[0].s
  const last = points[points.length - 1].s
  const at = ([l, r]) => {
    const mid = (s, keys) => {
      const beyond = points.findIndex(p => p.s >= s)
      const n = beyond < 0 ? points.length - 1 : Math.max(1, beyond)
      const p = points[n - 1]
      const q = points[n]
      const t = q.s > p.s ? Math.max(0, Math.min(1, (s - p.s) / (q.s - p.s))) : 0
      return keys.map(key => p[key] + t * (q[key] - p[key]))
    }
    const [[lx, ly, lz, lb], [rx, ry, rz, rb], [b]] = [mid(l, ['lx', 'ly', 'lz', 'b']), mid(r, ['rx', 'ry', 'rz', 'b']), mid((l + r) / 2, ['b'])]
    return { lx, ly: ly + lb - b, lz, rx, ry: ry + rb - b, rz, b, s: (l + r) / 2 }
  }
  const out = []
  const put = (from, to) => {
    const low = from ? Math.max(...from) : first - 1
    const high = to ? Math.min(...to) : last + 1
    if (high - low <= 0.05) return
    const own = points.filter(p => p.s > low + 1e-3 && p.s < high - 1e-3)
    if (from) own.unshift(at(from))
    if (to) own.push(at(to))
    if (own.length > 1) out.push(own)
  }
  let from = null
  for (const [start, end] of stretches) {
    if (Math.max(...end) <= first || Math.min(...start) >= last) continue
    if (Math.min(...start) > first + 0.05) put(from, start)
    from = end
  }
  if (!from || Math.min(...from) < last - 0.05) put(from, null)
  return out
}

// What the stretches [from, to] of a line leave, before the first and after the last too.
function outside (stretches) {
  const out = []
  let from = -Infinity
  for (const [a, b] of [...stretches].sort((p, q) => p[0] - q[0])) {
    if (a > from) out.push([from, a])
    from = Math.max(from, b)
  }
  return [...out, [from, Infinity]]
}

// The faces between `n` pairs of vertices one over the other.
function faces (buffer, base, n, cls) {
  for (let i = 0; i < n - 1; i++) {
    const a = base + 2 * i
    buffer.index.push3(a, a + 1, a + 2)
    buffer.index.push3(a + 1, a + 3, a + 2)
    buffer.cls.push2(cls, cls)
  }
}

/** A dark face across the ribbon at a point, from its height up to the ground. */
function portal (buffer, p, cls, colour = PORTAL) {
  const lift = lifted(buffer, p)
  const a = vertex(buffer, p.lx, p.ly + lift, p.lz, colour)
  const b = vertex(buffer, p.rx, p.ry + lift, p.rz, colour)
  const c = vertex(buffer, p.rx, lift, p.rz, colour)
  const d = vertex(buffer, p.lx, lift, p.lz, colour)
  buffer.index.push3(a, b, c)
  buffer.index.push3(a, c, d)
  buffer.cls.push2(cls, cls)
}

/** The mouths of passages through buildings (openings.js), each a dark face before the wall. */
function mouthsInto (buffer, mouths, classes, groundAt, colour = PORTAL) {
  const ids = new Map(classes.map(c => [c.name, c.id]))
  for (const { xs, ys, z, high, name } of mouths) {
    // from the lowest ground on, so that nothing shows beneath it
    const foot = z + (groundAt ? Math.min(...xs.map((x, k) => groundAt(x, ys[k]))) : 0)
    const base = buffer.next
    xs.forEach((x, k) => {
      vertex(buffer, x, foot, -ys[k], colour)
      vertex(buffer, x, foot + high, -ys[k], colour)
    })
    faces(buffer, base, xs.length, ids.get(name) ?? 0)
  }
}

/** The undersides of the houses over a street (openings.js), of concrete. They belong to no class of roads. */
function undersidesInto (buffer, undersides, colour = CONCRETE) {
  for (const { xs, ys, index, high } of undersides) {
    const base = buffer.next
    xs.forEach((x, k) => vertex(buffer, x, high, -ys[k], colour))
    for (let i = 0; i < index.length; i += 3) {
      buffer.index.push3(base + index[i], base + index[i + 2], base + index[i + 1])
      buffer.cls.push(NO_CLASS)
    }
  }
}
const NO_CLASS = 0xffff

/**
 * A ribbon level across along a level line (drape.js `levelLine`), as wide as a look of roads.js: both
 * edges at the line's height at every point, every vertex with its pull; and where an edge lies more
 * than `level.face` metres above or below the drawn ground (`level.groundAt`), a face from
 * the edge to the ground, in `level.faceColour`, with the same pulls. Returns the number of
 * faces.
 */
function levelRibbon (buffer, line, look, colour, cls, level) {
  const n = line.xs.length
  const { xs, ys, hs, pulls } = line
  const { lx, ly, rx, ry, slanted } = edgesOf(look, line)
  const base = buffer.next
  // the cell of the edge a piece lies on, so that both levels of detail part at the same points
  const cells = level.cellAt ? new Uint32Array(n) : null
  if (cells) {
    const { vertexAt } = line
    for (let e = 0; e + 1 < vertexAt.length; e++) cells.fill(level.cellAt((xs[vertexAt[e]] + xs[vertexAt[e + 1]]) / 2, (ys[vertexAt[e]] + ys[vertexAt[e + 1]]) / 2), vertexAt[e], vertexAt[e + 1])
  }
  for (let i = 0; i < n; i++) {
    vertex(buffer, lx[i], hs[i], -ly[i], colour)
    vertex(buffer, rx[i], hs[i], -ry[i], colour)
    buffer.pulls.push2(pulls[i], pulls[i])
  }
  for (let i = 0; i < n - 1; i++) {
    piece(buffer, base + 2 * i, i === n - 2 && slanted)
    buffer.cls.push2(cls, cls)
    if (cells) buffer.cells.push2(cells[i], cells[i])
  }
  let faces = 0
  for (const [ex, ey] of [[lx, ly], [rx, ry]]) {
    // the corner before
    let ax = 0
    let ay = 0
    let ground = 0
    for (let i = 0; i < n; i++) {
      const bx = ex[i]
      const by = ey[i]
      const to = level.groundAt(bx, by)
      if (i > 0 && !(Math.max(Math.abs(hs[i - 1] - ground), Math.abs(hs[i] - to)) <= level.face)) {
        const q = buffer.next
        vertex(buffer, ax, hs[i - 1], -ay, level.faceColour)
        vertex(buffer, ax, ground, -ay, level.faceColour)
        vertex(buffer, bx, to, -by, level.faceColour)
        vertex(buffer, bx, hs[i], -by, level.faceColour)
        buffer.pulls.push2(pulls[i - 1], pulls[i - 1])
        buffer.pulls.push2(pulls[i], pulls[i])
        buffer.index.push3(q, q + 1, q + 2)
        buffer.index.push3(q, q + 2, q + 3)
        buffer.cls.push2(cls, cls)
        if (cells) buffer.cells.push2(cells[i - 1], cells[i - 1])
        faces++
      }
      ax = bx
      ay = by
      ground = to
    }
  }
  return faces
}

/** A face across the end of a body at a point, between two heights of its way. */
function face (buffer, p, low, high, colour, cls) {
  if (high(p.ly) - low(p.ly) < 0.01 && high(p.ry) - low(p.ry) < 0.01) return
  const lift = lifted(buffer, p)
  upright(buffer, [[p.lx, p.ly, p.lz, lift], [p.rx, p.ry, p.rz, lift]], low, high, colour, cls)
}

/** The mode of an edge from its two heights: on the ground, raised or sunken. */
export function modeOf (h0, h1) {
  if (h0 < -1e-6 || h1 < -1e-6) return 'sunken'
  if (h0 > 1e-6 || h1 > 1e-6) return 'raised'
  return 'ground'
}

/**
 * The geometry of the given features. Options: `showIndoor` (draw enclosed
 * stretches), `thickness` and `lightThickness` (deck thickness in metres, from the file's
 * height settings), `portal` (the colour of a tunnel's mouth), `deck` (style -> the colour of the way
 * over a bridge), `colour` (a segment's style -> its colour, in place of the table's; the
 * bridge tint is then left out), `half` (style, half width -> the half width drawn), `body`
 * (a colour of concrete, style -> the colour drawn), `width` (style -> a width in metres in
 * place of the class's), `side` (style -> the colour of a deck's sides), `bare` (raised and
 * sunken stretches as a surface alone, without sides, piers and openings), and with terrain
 * `base` (f -> the base in metres of every vertex of feature f, added to the bodies' heights), `groundAt` (x, y -> metres, where piers
 * stand) and `level` ({ line, groundAt, face, faceColour }: the ground ribbons are then
 * drawn level across along `line(xs, ys, half)` (drape.js `levelLine`) into `level`, with
 * cut and fill faces, instead of flat into `ground`), and `joints` (joints.js `Joints`: the ends are then
 * cut where lines meet; `look`: the number of the look drawn among those it knows). Returns { classes, ground, level,
 * bodies, openings, ghosts, piers, counts }, buffers packed as { positions, colours,
 * index, cls, triangles } (`level` also with `pulls`, metres per vertex), piers as
 * { x, y, angle, height, bottom, along, across, cls } in metres (y north).
 * Reading ghosts for the first time builds the optional tunnel strips.
 */
export function segmentGeometry (layer, features, unit, options = {}) {
  const part = segmentPart(layer, features, unit, options)
  const { tunnels } = part
  let ghosts
  return {
    ...joinSegmentParts([part], unit, options.groundAt),
    get ghosts () {
      ghosts ??= ghostStrips(tunnels)
      tunnels.length = 0
      return ghosts
    }
  }
}

/** The classes of the given features, numbered in the order they first appear. */
export function segmentClasses (layer, features) {
  const classes = []
  const known = new Set()
  for (const f of features) {
    const style = segmentStyle(layer.kind[f], layer.columns.class ? layer.columns.class[f] : 0)
    if (known.has(style.name)) continue
    known.add(style.name)
    classes.push({ id: classes.length, name: style.name, group: style.group, rank: style.rank })
  }
  return classes
}

/** The tunnels of a part, or of several, as strips on the plane. */
export function ghostStrips (tunnels) {
  const buffer = newBuffer()
  for (const { xs, ys, m, start, end, half, colour, cls } of tunnels) {
    const points = []
    for (let i = start; i <= end; i++) points.push(pointAt(xs[i], ys[i], 0, m[i].x * half * m[i].scale, m[i].y * half * m[i].scale))
    strip(buffer, points, colour, cls)
  }
  return pack(buffer)
}

// A point of a line with its edges: x, y in metres, y north, its height, and the way to its left edge.
const pointAt = (x, y, h, ox, oy, b = 0, s = 0) => ({ lx: x + ox, lz: -(y + oy), ly: h, rx: x - ox, rz: -(y - oy), ry: h, b, s })

// How a ramp is lifted where the land lies over it (`liftOver`): so far apart it is looked, on so many lines beside one another up to so many half widths from its middle,
// so far over the land it lies then, so steeply it comes up to that, how far its two ends stay, where it is cut for what it meets, and how steeply they let it.
const LIFT = { step: 2, lines: 5, off: 0.9, over: 0.08, grade: 0.1, stay: 4, end: 0.3 }

/**
 * Lifts the `points` of a ramp to over the land it runs through: between the ground at its foot and the deck it leads to the data have
 * a straight line, and the terrain an embankment or a wall that would cover it. `xs`, `ys`: the vertices of the part, `from` to `to` of
 * them those of the ramp, whose heights and bases begin at `first`; more points are put between the given ones where it is lifted.
 */
export function liftOver (points, xs, ys, from, to, heights, bases, first, half, groundAt) {
  const places = [] // how far along, and how far the land there lies over the line
  let at = 0
  let most = 0
  for (let k = from; k < to; k++) {
    const dx = xs[k + 1] - xs[k]
    const dy = ys[k + 1] - ys[k]
    const long = Math.hypot(dx, dy)
    if (!long) continue
    const low = heights[first + k] + bases[first + k]
    const rise = heights[first + k + 1] + bases[first + k + 1] - low
    const n = Math.ceil(long / LIFT.step)
    for (let i = places.length ? 1 : 0; i <= n; i++) {
      const t = i / n
      const x = xs[k] + t * dx
      const y = ys[k] + t * dy
      let land = -Infinity
      for (let line = 0; line < LIFT.lines; line++) {
        const off = LIFT.off * half * (2 * line / (LIFT.lines - 1) - 1) / long
        land = Math.max(land, groundAt(x - off * dy, y + off * dx))
      }
      const over = Math.max(0, land + LIFT.over - low - t * rise)
      most = Math.max(most, over)
      places.push([at + t * long, over])
    }
    at += long
  }
  if (most <= LIFT.over) return
  const lifts = places.map(([s]) => {
    let more = 0
    // (no steeper within a step: what lies highest between two places is seen at one of them alone)
    for (const [other, over] of places) more = Math.max(more, over - LIFT.grade * Math.max(0, Math.abs(other - s) - LIFT.step))
    return Math.max(0, Math.min(more, LIFT.end * (s - LIFT.stay), LIFT.end * (at - s - LIFT.stay)))
  })
  const liftAt = s => {
    let k = 1
    while (k < places.length - 1 && places[k][0] < s) k++
    const t = Math.max(0, Math.min(1, (s - places[k - 1][0]) / (places[k][0] - places[k - 1][0])))
    return lifts[k - 1] + t * (lifts[k] - lifts[k - 1])
  }
  const given = points.splice(0)
  given.forEach((q, i) => {
    const p = given[i - 1]
    if (p) {
      for (let k = 0; k < places.length; k++) {
        const s = places[k][0]
        if (s <= p.s + 0.5 || s >= q.s - 0.5 || !(lifts[k] || lifts[k - 1] || lifts[k + 1])) continue
        const t = (s - p.s) / (q.s - p.s)
        points.push(Object.fromEntries(['lx', 'lz', 'ly', 'rx', 'rz', 'ry', 'b', 's'].map(key => [key, p[key] + t * (q[key] - p[key])])))
      }
    }
    points.push(q)
  })
  for (const p of points) {
    const more = liftAt(p.s)
    p.ly += more
    p.ry += more
  }
}

/** The ribbons `name` of parts in one drawing order, by the runs of equal order
 * each part lists. */
export function joinRibbons (parts, name, pulled = name === 'level', spent = false) {
  // (of one part they may lie in order already)
  if (parts.length === 1 && !parts[0].runs?.some(({ key }, i, runs) => i && key < runs[i - 1].key)) return parts[0][name]
  const runs = parts.flatMap(part => part.runs.map(run => ({ ...run, part }))).sort((a, b) => a.key - b.key)
  return joinPacked(runs.map(({ part, vertices: [v0, v1], triangles: [t0, t1] }) => {
    const p = part[name]
    return {
      positions: p.positions.subarray(3 * v0, 3 * v1),
      colours: p.colours.subarray(3 * v0, 3 * v1),
      index: p.index.subarray(3 * t0, 3 * t1),
      cls: p.cls.subarray(t0, t1),
      ...(p.pulls && { pulls: p.pulls.subarray(v0, v1) }),
      ...(p.asides && { asides: p.asides.subarray(4 * v0, 4 * v1) }),
      ...(p.cells && { cells: p.cells.subarray(t0, t1) }),
      first: v0
    }
  }), pulled, spent)
}

/**
 * What `segmentGeometry` returns, from the parts of consecutive features (`segmentPart`, all
 * with the `classes` of the whole layer), without the ghosts: the same buffers as from one
 * part. The ribbons on the ground are put in one drawing order again, by the runs of equal
 * order each part lists. `isWet` (x, y in metres): whether water lies there, for the piers; `given`: those of
 * another look, whose decks are the same but for the beds of the rails; `known`: what the data say of the bridges
 * (`supports` and `inHouse` of piers.js `placeAll`), whose arches then stand among the bodies, and the `mouths` of passages
 * and `undersides` of houses (openings.js) in the colours `portal` and `slab`.
 */
export function joinSegmentParts (parts, unit, groundAt = null, spent = false, isWet = null, given = null, known = null) {
  const ribbons = name => joinRibbons(parts, name)
  const counts = { ...parts[0].counts }
  for (const part of parts.slice(1)) for (const [key, n] of Object.entries(part.counts)) counts[key] = (counts[key] || 0) + n
  const level = parts.some(p => p.leveled)
  const decks = function * () { for (const p of parts) yield * p.candidates instanceof Float64Array ? candidatesOf(p.candidates) : p.candidates }
  const lists = spent && !given ? new PierLists() : null
  const buffer = known && !given ? newBuffer() : null
  const stood = given ?? standPiers(decks(), () => piecesOf(parts.map(p => p.pieces)), unit, groundAt, lists, isWet, { ...known, buffer })
  if (buffer && known.mouths) mouthsInto(buffer, known.mouths, parts[0].classes, groundAt, known.portal)
  if (buffer && known.undersides) undersidesInto(buffer, known.undersides, known.slab)
  const arches = buffer?.next ? [pack(buffer)] : []
  // the same in every look
  if (parts[0].bodies.asides) for (const a of arches) a.asides = new Int16Array(a.positions.length / 3 * 4)
  const piers = lists ? lists.take() : stood
  counts.piers = piers.length
  return {
    classes: parts[0].classes,
    ground: level ? joinPacked([]) : ribbons('ground'),
    level: level ? ribbons('level') : joinPacked([], true),
    bodies: joinPacked([...parts.map(p => p.bodies), ...arches], undefined, spent && 'beside'),
    openings: joinPacked(parts.map(p => p.openings), undefined, spent),
    piers,
    counts
  }
}

/** Packed buffers one after the other; `first`: the number of a part's first vertex in its
 * own index (0). `pulled`: with a pull per vertex. `spent`: nobody needs the parts any more, whose memory is
 * given back array by array, so that the two do not lie there whole side by side; 'beside': with room for
 * a vertex before the first and after the last (thin.js `withBesides`). */
export function joinPacked (parts, pulled = parts.some(p => p.pulls), spent = false) {
  if (parts.length === 1 && !parts[0].first && !spent) {
    const { first, ...part } = parts[0]
    return { ...part, triangles: part.index.length / 3 }
  }
  const sum = key => parts.reduce((n, p) => n + p[key].length, 0)
  const all = key => parts.length > 0 && parts.every(p => p[key])
  const out = { triangles: sum('index') / 3 }
  const vertices = parts.map(p => p.positions.length / 3)
  const put = (key, List, size = 0) => {
    const beside = spent === 'beside' ? size : 0
    const whole = new List(sum(key) + 2 * beside)
    let at = beside
    parts.forEach(part => {
      whole.set(part[key], at)
      at += part[key].length
    })
    if (spent) free(...parts.map(part => part[key]))
    out[key] = beside ? whole.subarray(size, whole.length - size) : whole
  }
  // the index first, while the places are there to count the vertices by
  out.index = new Uint32Array(sum('index'))
  let v = 0
  let t = 0
  parts.forEach((part, n) => {
    const shift = v - (part.first || 0)
    const { index } = part
    for (let k = 0; k < index.length; k++) out.index[t + k] = index[k] + shift
    v += vertices[n]
    t += index.length
  })
  if (spent) free(...parts.map(part => part.index))
  if (pulled) put('pulls', Float32Array)
  if (all('cells')) put('cells', Uint32Array)
  put('cls', Uint16Array)
  put('colours', Uint8Array)
  if (all('asides')) put('asides', Int16Array, 4)
  put('positions', Float32Array, 3)
  return out
}

/** The geometry of some features of a layer, to be joined with the parts before and after
 * them (`joinSegmentParts`). `options.classes`: the classes of the whole layer; `options.only`:
 * 'standing', all but the ribbons on the ground, or 'lying', these alone and for all the looks
 * (roads.js), with `widths` (`widthsOf`), `kind` (style -> a kind of paints.js), `faceKind` and `lined` (style ->
 * whether a look paints lane lines on it). `options.piers`: false where those of another look are taken, so that nothing is told
 * for them. */
export function segmentPart (layer, features, unit, options = {}) {
  const lying = options.only === 'lying'
  const showIndoor = Boolean(options.showIndoor)
  const thickness = options.thickness ?? DECK_THICKNESS_M
  const lightThickness = options.lightThickness ?? LIGHT_DECK_THICKNESS_M
  const classes = options.classes ?? segmentClasses(layer, features)
  const classId = new Map(classes.map(c => [c.name, c.id]))
  const counts = { stretches: 0, raised: 0, sunken: 0, tunnels: 0, enclosed: 0, portals: 0, piers: 0 }
  const groundStretches = []
  // of the ribbons for all the looks only which vertices each has: laid out when it is drawn, they
  // are not all held at once
  const [keys, places] = lying ? [new Grow(Float64Array), new Grow(Uint32Array)] : []
  const edgesOnGround = options.only === 'standing' ? new Grow(Float64Array) : null
  const forPiers = options.piers !== false
  const bodies = newBuffer()
  bodies.lift = true
  const openings = newBuffer()
  const tunnels = []
  const candidates = options.only === 'standing' ? new Grow(Float64Array) : []
  const { look = 0 } = options
  // the styles by class, which nobody writes into
  const styles = []
  const styleOf = f => {
    const code = 256 * layer.kind[f] + (layer.columns.class ? layer.columns.class[f] : 0)
    return (styles[code] ??= segmentStyle(layer.kind[f], code & 255))
  }
  // Small functions, each for itself: the browser translates one that is used much as a whole, and takes memory for it by
  // its length, in every thread at the same moment.
  // Of what stands a line on the ground leaves its edges alone, on which no pier may stand.
  const edgesOf = f => {
      const style = segmentStyle(layer.kind[f], layer.columns.class ? layer.columns.class[f] : 0)
      if (options.width) style.width = options.width(style)
      const wide = halfWidth(style, NO_SPAN, Boolean(layer.columns.oneway && layer.columns.oneway[f]))
      const half = (options.half ? options.half(style, wide) : wide) / unit
      for (let p = layer.partOffsets[f]; p < layer.partOffsets[f + 1]; p++) {
        const last = layer.vertexOffsets[p + 1] - 1
        if (last <= layer.vertexOffsets[p]) continue
        counts.stretches++
        for (let v = layer.vertexOffsets[p]; v < last; v++) {
          edgesOnGround.push2(layer.x[v], layer.y[v])
          edgesOnGround.push3(layer.x[v + 1], layer.y[v + 1], half)
        }
      }
  }
  // A line on the ground without spans is one ribbon, laid out when it is drawn.
  const ribbonOf = f => {
      const { rank } = styleOf(f)
      for (let p = layer.partOffsets[f]; p < layer.partOffsets[f + 1]; p++) {
        const v0 = layer.vertexOffsets[layer.partOffsets[f]]
        if (layer.vertexOffsets[p + 1] - layer.vertexOffsets[p] < 2) continue
        counts.stretches++
        keys.push(rank)
        places.push2(f, p)
        places.push2(layer.vertexOffsets[p] - v0, layer.vertexOffsets[p + 1] - 1 - v0)
      }
  }
  // An end of a deck closed as far as nothing goes on from it.
  const closeEnd = (cut, point, l, r, bottom, railed, side, parapet, cls) => {
    const under = cut.cover === 'light' ? lightThickness : cut.cover === 'slab' ? thickness : 0
    const shut = cut.closed
    if (shut || under) face(bodies, point, bottom, shut ? y => y : y => Math.max(y - under, bottom(y)), side, cls)
    const corners = cut.looks?.[look]
    // a wide deck that goes on narrow is closed on either side of the narrow one
    if (!corners?.il) return
    const rail = ([x0, y0], [x1, y1], h) => upright(bodies, [[x0, h, -y0, lifted(bodies, point)], [x1, h, -y1, lifted(bodies, point)]], bottom, y => y + (railed ? PARAPET_M : 0), railed ? parapet : side, cls)
    rail(corners[l], corners[l === 'l' ? 'il' : 'ir'], point.ly)
    rail(corners[r], corners[r === 'l' ? 'il' : 'ir'], point.ry)
  }
  const linesOf = f => {
    // railways are drawn line by line
    const joints = (layer.kind[f] !== 2 && options.joints) || null
    const known = joints?.facts(f)
    const style = known ? { ...known.style } : segmentStyle(layer.kind[f], layer.columns.class ? layer.columns.class[f] : 0)
    const cls = classId.get(style.name)
    // kinds in place of colours carry the rank of the line they belong to
    // a rank no line has that may lie in one plane with it, or, without the table of the joints, any
    const rank = options.joints?.table.ranks?.[f] ?? f % options.ranks
    const ranked = c => (options.ranks ? [c[0], c[1], rank] : c)
    const oneway = Boolean(layer.columns.oneway && layer.columns.oneway[f])
    const colour = ranked(options.colour ? options.colour(style, oneway) : style.colour)
    const [concrete, parapet, trench] = [CONCRETE, PARAPET, TRENCH].map(c => ranked(options.body ? options.body(c, style) : c))
    const side = options.side ? ranked(options.side(style)) : concrete
    // the walks of a bridge of a known kind are of what the bridge is of
    let bridge = null
    const ofBridge = () => (bridge ??= (heavy => [...[CONCRETE, PARAPET].map(c => ranked(options.body ? options.body(c, heavy) : c)), options.side ? ranked(options.side(heavy)) : null])({ ...style, light: false }))
    if (options.width) style.width = options.width(style)
    const deckThickness = style.light ? lightThickness : thickness
    const spacing = style.group === 'rail' ? PIER_SPACING_M.rail : style.light ? PIER_SPACING_M.light : PIER_SPACING_M.road
    const edges = known?.edges ?? edgeStates(layer, f)
    const heights = known?.heights ?? vertexHeights(layer, f)
    let bases = null // worked out for the first stretch that stands
    const v0 = layer.vertexOffsets[layer.partOffsets[f]]
    for (let p = layer.partOffsets[f]; p < layer.partOffsets[f + 1]; p++) {
      const a = layer.vertexOffsets[p] - v0
      const b = layer.vertexOffsets[p + 1] - v0 // one past the part's last vertex
      const xs = new Array(b - a)
      const ys = new Array(b - a)
      for (let v = a; v < b; v++) {
        xs[v - a] = layer.x[v0 + v] * unit
        ys[v - a] = layer.y[v0 + v] * unit
      }
      // level roads do without: they get their own with their points
      let m = null
      const own = () => (m ??= miters(xs, ys))
      const hidden = e => edges[e].tunnel || (edges[e].enclosed && !showIndoor)
      const mode = e => modeOf(heights[e], heights[e + 1])
      // how long the line is between two of its vertices
      const length = (from, to) => {
        let sum = 0
        for (let i = from - a; i < to - a; i++) sum += Math.hypot(xs[i + 1] - xs[i], ys[i + 1] - ys[i])
        return sum
      }
      // how a stretch of the vertices `from` to `to` is cut at its two ends: by what its line meets there or
      // a little farther on, or where it goes on from a wider one; null: nothing of it is left
      const cutsOf = (from, to, raised) => {
        if (!joints) return [null, null]
        const long = length(from, to)
        const broken = v => raised && joints.brokenAt(v0 + v)
        const cuts = [[from, 1, a, from - 1, layer.cutStart], [to, -1, b - 1, to, layer.cutEnd]].map(([v, dir, end, before, codes]) => {
          let at = v
          while (at !== end && !broken(at)) at -= dir
          const cut = at === end && codes?.[p] ? null : at === v || raised ? joints.cut(v0 + at, dir) : null
          if (at === v) return cut
          const own = cut?.keep ? shifted(cut, dir > 0 ? length(at, v) : length(v, at)) : null
          return own ?? (hidden(before) ? null : joints.inner(f, v, dir, 0.45 * long, raised))
        })
        return cuts.some(cut => cut?.keep && cut.from > long - 0.05) ? null : cuts
      }
      // the points of vertices `from` to `to`, both included, or of such a stretch cut at its ends
      const pointsOf = (from, to, half, sunk, cuts = [null, null]) => {
        own()
        if (options.base) bases ??= options.base(f)
        const high = v => heights[v] - sunk
        const [start, end] = cuts.map(cut => (cut?.looks ? cut : null))
        const along = [0]
        for (let v = from; v < to; v++) along.push(along[v - from] + Math.hypot(xs[v + 1 - a] - xs[v - a], ys[v + 1 - a] - ys[v - a]))
        if (!start && !end) return along.map((s, k) => { const i = from + k - a; return pointAt(xs[i], ys[i], high(from + k), m[i].x * half * m[i].scale, m[i].y * half * m[i].scale, bases ? bases[from + k] : 0, s) })
        const points = alongLine(along, stationsOf(along, start, end), (k, t) => {
          const i = from + k - a
          const v = from + k
          const mid = (list, i) => list[i] + t * (list[i + 1] - list[i])
          const long = along[k + 1] - along[k] || 1
          const [ox, oy] = t === 0 ? [m[i].x * m[i].scale, m[i].y * m[i].scale] : t === 1 ? [m[i + 1].x * m[i + 1].scale, m[i + 1].y * m[i + 1].scale] : [-(ys[i + 1] - ys[i]) / long, (xs[i + 1] - xs[i]) / long]
          return pointAt(mid(xs, i), mid(ys, i), high(v) + t * (high(v + 1) - high(v)), ox * half, oy * half, bases ? mid(bases, v) : 0, along[k] + t * (along[k + 1] - along[k]))
        })
        for (const [cut, other] of [[start, end], [end, start]]) {
          if (!cut?.climb) continue
          // the other end of a short piece stays where it is, or it would stand off what goes on there
          const { by, from } = cut.climb
          const long = along[along.length - 1]
          const to = Math.max(from + 0.01, Math.min(cut.climb.to, long - (other?.from ?? 0)))
          for (const p of points) {
            const more = by * Math.max(0, Math.min(1, (to - (cut === start ? p.s : long - p.s)) / (to - from)))
            p.ly += more
            p.ry += more
          }
        }
        for (const [cut, point, l, r] of [[start, points[0], 'l', 'r'], [end, points[points.length - 1], 'r', 'l']]) {
          if (!cut) continue
          const corners = cut.looks[look]
          // beside the nearer corner the other edge has not begun
          if (cut.keep) {
            for (const p of points) {
              const s = cut === start ? p.s : along[along.length - 1] - p.s
              for (const [to, name, h] of [[l, 'l', cut.heights?.[l === 'l' ? 0 : 1]], [r, 'r', cut.heights?.[l === 'l' ? 1 : 0]]]) {
                if ((p !== point || cut.begun) && s > corners['s' + to]) continue
                if (corners.border && to === cut.far) {
                  const beyond = corners.border.findIndex(q => q[0] >= s - 1e-6)
                  const n = beyond < 0 ? corners.border.length - 1 : Math.max(1, beyond)
                  const q0 = corners.border[n - 1]
                  const q1 = corners.border[n]
                  const t = Math.max(0, Math.min(1, (s - q0[0]) / (q1[0] - q0[0] || 1)))
                  const [, x, y, h] = q0.map((v, k) => v + t * (q1[k] - v))
                  Object.assign(p, { [name + 'x']: x, [name + 'z']: -y, [name + 'y']: h - p.b })
                  continue
                }
                Object.assign(p, { [name + 'x']: corners[to][0], [name + 'z']: -corners[to][1] })
                if (h !== undefined) p[name + 'y'] = h - p.b
              }
            }
            point.slant = cut.slant
            if (!cut.begun && corners.lip) point.lip = corners.lip.map(([x, y], k) => [x, y, cut.lip[k] - point.b])
            continue
          }
          Object.assign(point, { lx: corners[l][0], lz: -corners[l][1], rx: corners[r][0], rz: -corners[r][1], slant: cut.slant, ...(corners.nl && { core: [corners['n' + l], corners['n' + r]] }) })
          if (cut.heights) Object.assign(point, { ly: cut.heights[l === 'l' ? 0 : 1] - point.b, ry: cut.heights[l === 'l' ? 1 : 0] - point.b })
        }
        return points
      }
      const same = (e, s, md) => (edges[e] === s || (edges[e].tunnel === s.tunnel && edges[e].enclosed === s.enclosed && edges[e].width === s.width && edges[e].bridge === s.bridge && edges[e].structure === s.structure && edges[e].joined === s.joined)) && mode(e) === md
      let mouths = null
      let e = a
      while (e < b - 1) {
        const s = edges[e]
        const md = mode(e)
        let last = e
        while (last + 1 < b - 1 && same(last + 1, s, md) && !(md !== 'ground' && joints?.brokenAt(v0 + last + 1))) last++
        // edges e..last, vertices e..last+1
        const half = options.half ? options.half(style, halfWidth(style, s, oneway)) : halfWidth(style, s, oneway)
        if (s.tunnel) {
          // Keep the part's original miters at the joins with adjacent stretches.
          if (!lying && options.ghosts !== false) tunnels.push({ xs, ys, m: own(), start: e - a, end: last + 1 - a, half, colour, cls })
          // (piers.js asks where the trench of a street goes on as one)
          if (forPiers && options.only === 'standing' && !style.light && style.group !== 'rail') packDeck(candidates, { points: heights.slice(e, last + 2).map(y => ({ y })), xs: xs.slice(e - a, last + 2 - a), ys: ys.slice(e - a, last + 2 - a), deckThickness, half, cls, spacing: -1, rail: false, bare: [0, 0], structure: 0, tone: [0, 0, 0], lanes: half })
          counts.tunnels++
          e = last + 1
          continue
        }
        const sunk = s.joined && s.bridge && !style.light && style.group !== 'rail' ? SUNK_M : 0
        if (lying && (md !== 'ground' || s.enclosed)) {
          e = last + 1
          continue
        }
        const cuts = hidden(e) || s.enclosed || (md === 'ground' && options.only) ? [null, null] : cutsOf(e, last + 1, md !== 'ground')
        if (!cuts) {
          e = last + 1
          continue
        }
        // an end in place of which a surface lies has no corners cut for what it meets
        const at = length(a, e)
        const taken = s.bridge && !s.enclosed && style.group !== 'rail' && joints?.table?.floors ? hiddenOf(joints.table.floors, p).map(([p, q]) => [p - at, q - at]) : []
        const bare = [0, length(e, last + 1)].map(s => taken.some(([p, q]) => s > p - 0.01 && s < q + 0.01))
        bare.forEach((is, k) => { if (is) cuts[k] = null })
        const points = hidden(e) || (md === 'ground' && !s.enclosed) ? null : pointsOf(e, last + 1, half, sunk, cuts)
        // (as wide as the file has it: both looks that share their bridges are lifted alike)
        if (points && md === 'raised' && !s.bridge && !s.enclosed && style.group !== 'rail' && options.groundAt && bases) liftOver(points, xs, ys, e - a, last + 1 - a, heights, bases, a, halfWidth(style, s, oneway), options.groundAt)
        if (points && s.bridge && style.light && joints?.table?.floors) draped(points, joints.table.floors.drapes.filter(({ part }) => part === p), at)
        // where its edges are open for others that come in
        const gaps = { left: null, right: null }
        // and where a parapet would stand within a deck that meets this one
        const inner = { left: [], right: [] }
        // where a walk lies in a road or in tracks, which are drawn over it as on the ground
        let covered = []
        // and where they have not begun: at the same places in every look, whose vertices are carried from one to the
        // other by their number (roads.js `besideBodies`)
        const none = { left: [], right: [] }
        if (points) {
          cuts.forEach((cut, k) => {
            if (!cut?.keep) return
            const [long, { leaves: [l, r] }] = [length(e, last + 1), cut.looks[0]]
            for (const [side, s] of [['left', k ? r : l], ['right', k ? l : r]]) if (s > 0) none[side].push(k ? [long - s, long] : [0, s])
          })
        }
        if (joints && points && !s.enclosed && (md === 'sunken' || s.bridge)) {
          mouths ??= joints.openOf(p, () => {
            const rail = style.group === 'rail'
            const open = joints.mouths(f, a, b - 1)
            const within = rail ? inner : joints.within(f, a, b - 1)
            const floor = !rail && joints.table?.floors ? openFor(joints.table.floors, p) : null
            return { left: open.left, right: open.right, within: floor ? { left: [...within.left, ...floor.left], right: [...within.right, ...floor.right] } : within, under: style.light ? beneath(within.under) : [] }
          })
          const from = at
          const to = at + length(e, last + 1)
          const gone = taken.filter(([p, q]) => q > 0 && p < to - from)
          for (const side of ['left', 'right']) {
            none[side].push(...gone)
            gaps[side] = [...none[side], ...mouths[side].map(([p, q]) => [p - at, q - at])]
            if (s.bridge) inner[side] = mouths.within[side].filter(([p, q]) => q > from && p < to).map(([p, q]) => [p - at, q - at])
          }
          if (s.bridge && mouths.under.length) covered = mouths.under.map(ends => ends.map(end => end.map(s => s - at)))
          if (gone.length) covered = [...covered.filter(([a, b]) => !gone.some(([p, q]) => Math.min(...a) < q + 1 && Math.max(...b) > p - 1)), ...gone.map(([p, q]) => [[p, p], [q, q]])].sort((p, q) => p[0][0] - q[0][0])
        }
        // The stretch as piers.js takes it: a deck that has piers every `step` metres, or with 0 a ramp or a trench, which has none
        // and keeps those of others off.
        const deckOf = (step, tone) => {
          if (!forPiers) return
          const deck = { points: heights.slice(e, last + 2).map((h, k) => ({ y: h - sunk, b: bases ? bases[e + k] : 0 })), xs: xs.slice(e - a, last + 2 - a), ys: ys.slice(e - a, last + 2 - a), deckThickness, half, cls, spacing: step, rail: style.group === 'rail', structure: s.structure ?? 0, tone, bare: cuts.map(cut => (cut?.keep ? Math.max(0, (cut.looks[0].sl + cut.looks[0].sr) / 2) : 0)), lanes: Math.min(half, halfWidth(style, NO_SPAN, oneway)) }
          if (options.only === 'standing') packDeck(candidates, deck)
          else candidates.push(deck)
        }
        if (hidden(e)) {
          counts.enclosed++
        } else if (s.enclosed) {
          counts.stretches++
          strip(bodies, points, colour, cls, y => Math.max(y, 0))
        } else if (md === 'ground') {
          counts.stretches++
          // the points are laid out when the stretch is drawn, not kept for the whole layer
          const from = e
          const to = last + 1
          if (lying) {
            keys.push(s.order * 1000 + style.rank)
            places.push2(f, p)
            places.push2(from, to)
          } else if (edgesOnGround) {
            for (let i = e - a; forPiers && i < last + 1 - a; i++) {
              edgesOnGround.push2(xs[i] / unit, ys[i] / unit)
              edgesOnGround.push3(xs[i + 1] / unit, ys[i + 1] / unit, half / unit)
            }
          } else groundStretches.push({ key: s.order * 1000 + style.rank, points: options.level ? null : () => pointsOf(from, to, half, sunk, cuts), cuts, colour, cls, half, xs, ys, start: e - a, end: last + 1 - a })
        } else if (options.bare) {
          strip(bodies, points, colour, cls)
        } else if (md === 'raised') {
          counts.stretches++
          counts.raised++
          const lanes = s.bridge ? options.deck ? ranked(options.deck(style, oneway)) : options.colour ? colour : bridgeTint(colour) : colour
          // a walk lies on what it crosses in one plane
          const seen = covered.length ? uncovered(points, covered) : [points]
          const coveredOn = side => covered.map(([p, q]) => [p[side > 0 ? 0 : 1], q[side > 0 ? 0 : 1]])
          const over = !s.bridge ? 0 : style.light ? WALK_M : IN_STREETS.has(style.name) ? RAIL_M : 0
          const top = over ? y => y + over : y => y
          for (const own of seen) strip(bodies, own, lanes, cls, top)
          // a deck has an underside; a road or rail ramp stands on sides down to the
          // ground; footways and steps are always thin decks, open below
          const slab = s.bridge || style.light
          // over the ground of a terrain a deck has its slab wherever it hangs, and in the ground nobody sees it
          const bottom = slab ? s.bridge && options.base ? y => y - deckThickness : y => Math.max(y - deckThickness, 0) : () => 0
          const [own, rail, flank] = s.structure && style.light ? ofBridge() : [concrete, parapet, side]
          for (const [to, name] of [[1, 'left'], [-1, 'right']]) {
            wall(bodies, points, to, bottom, top, flank ?? own, cls, [...none[name], ...inner[name]])
            // within another deck only a step of some centimetres shows of it: a line of concrete there would blink
            if (inner[name].length) wall(bodies, points, to, bottom, top, lanes, cls, [...none[name], ...outside(inner[name]), ...coveredOn(to)])
          }
          if (slab) for (const part of seen) strip(bodies, part, own, cls, bottom)
          const railed = s.bridge && style.group !== 'rail'
          if (joints) {
            if (cuts[0] && !cuts[0].begun && !bare[0]) closeEnd(cuts[0], points[0], 'l', 'r', bottom, railed, flank ?? own, rail, cls)
            if (cuts[1] && !cuts[1].begun && !bare[1]) closeEnd(cuts[1], points[points.length - 1], 'r', 'l', bottom, railed, flank ?? own, rail, cls)
          }
          // tracks of a viaduct are separate lines side by side: no parapet between them
          if (railed) {
            for (const [to, bit, name] of [[1, 1, 'left'], [-1, 2, 'right']]) {
              if (!(s.joined & 4 * bit)) wall(bodies, points, to, y => y, y => y + (s.joined & bit ? KERB_M : PARAPET_M), rail, cls, [...(gaps[name] ?? []), ...(s.joined & bit ? coveredOn(to) : inner[name])])
            }
          }
          deckOf(s.bridge ? spacing : 0, own)
        } else {
          counts.stretches++
          counts.sunken++
          strip(bodies, points, colour, cls)
          wall(bodies, points, 1, y => Math.min(y, 0), () => 0, trench, cls, gaps.left)
          wall(bodies, points, -1, y => Math.min(y, 0), () => 0, trench, cls, gaps.right)
          strip(openings, points, [0, 0, 0], cls, () => 0)
          // no pier stands in it
          deckOf(0, trench)
          // a portal where the trench meets a tunnel inside the part, or ends below the
          // ground at the part's end (where another line goes on as a tunnel); at a cut end
          // (the neighbouring piece not loaded) only where a span of that vertex alone says
          // a tunnel begins or ends exactly there
          const mouth = v => !joints || joints.onlyTunnel(v0 + v)
          const before = e > a ? edges[e - 1].tunnel : partEnd(layer, f, p, a, 'start') && mouth(a)
          const after = last + 1 < b - 1 ? edges[last + 1].tunnel : partEnd(layer, f, p, b - 1, 'end') && mouth(b - 1)
          if (before && heights[e] < -0.05) { portal(bodies, points[0], cls, options.portal && ranked(options.portal)); counts.portals++ }
          if (after && heights[last + 1] < -0.05) { portal(bodies, points[points.length - 1], cls, options.portal && ranked(options.portal)); counts.portals++ }
        }
        e = last + 1
      }
    }
  }
  for (const f of features) {
    const plain = !lengthOf(layer.columns.zs, f) && !lengthOf(layer.columns.spans, f)
    if (plain && options.only === 'standing') {
      if (forPiers) edgesOf(f)
    }
    else if (plain && lying && !layer.joined?.has(f)) ribbonOf(f)
    else linesOf(f)
  }
  // no line runs through a junction at which a ramp begins: its start once more, over it, by pairs of points of which
  // each triangle has one
  const { joints } = options
  if (!lying && joints?.table?.streets && !options.bare) {
    const pointOf = v => [layer.x[v] * unit, layer.y[v] * unit]
    const heightOf = (f, v) => {
      const at = v - layer.vertexOffsets[layer.partOffsets[f]]
      return vertexHeights(layer, f)[at] + (options.base ? options.base(f)[at] : 0)
    }
    const look = joints.looks.length > 1 ? options.look ?? 0 : 0
    const own = new Set(features)
    // (the same for every look)
    joints.ramps ??= junctionsOf(layer, unit, { ...joints.table, mine: null }, joints.looks, {}, true)
    for (const surface of joints.ramps) {
      for (const { f, style, corners } of rampStarts(surface, look, pointOf, heightOf)) {
        if (!own.has(f)) continue
        const from = bodies.next
        const paint = options.colour ? options.colour(style) : style.colour
        const colour = options.ranks ? [paint[0], paint[1], joints.table.ranks?.[f] ?? f % options.ranks] : paint
        for (const [x, y, h] of corners) for (let k = 0; k < 2; k++) vertex(bodies, x, h, -y, colour)
        bodies.index.push3(from, from + 2, from + 4)
        bodies.index.push3(from + 2, from + 6, from + 4)
        const cls = classId.get(style.name)
        bodies.cls.push2(cls, cls)
      }
    }
  }
  // the surfaces of the crossings up on bridges (deck-plate.js), in the colour of their widest road, and the floor between their walks in that of these: every place twice, of which one
  // is in a triangle, so that no shader draws lines there. The piers of other decks keep off its outline as off a track beneath them.
  const layPlates = () => {
    const own = new Set(features)
    for (const { owner, paved, places, index, lines } of joints.table.floors.plates) {
      if (!own.has(owner)) continue
      const style = paved ? { ...PAVED } : segmentStyle(layer.kind[owner], layer.columns.class ? layer.columns.class[owner] : 0)
      const tint = options.deck ? options.deck(style) : options.colour ? options.colour(style) : bridgeTint(style.colour)
      const [colour, concrete, parapet] = [tint, options.side ? options.side(style) : options.body ? options.body(CONCRETE, style) : CONCRETE, options.body ? options.body(PARAPET, style) : PARAPET].map(c => (options.ranks ? [c[0], c[1], joints.table.ranks?.[owner] ?? owner % options.ranks] : c))
      const cls = classId.get(style.name)
      for (const [down, tone, turned] of [[0, colour, false], [thickness, concrete, true]]) {
        const first = bodies.next
        for (let i = 0; i < places.length; i += 3) for (let k = 0; k < 2; k++) vertex(bodies, places[i], places[i + 2] - down, -places[i + 1], tone)
        for (let i = 0; i < index.length; i += 3) {
          const [p, q, r] = [index[i], index[i + 1], index[i + 2]].map(n => first + 2 * n)
          if (turned) bodies.index.push3(p, r, q)
          else bodies.index.push3(p, q, r)
          bodies.cls.push(cls)
        }
      }
      for (const { at, bare } of lines) {
        const place = n => [places[3 * at[n]], places[3 * at[n] + 2], -places[3 * at[n] + 1], 0]
        if (forPiers) {
          const [xs, ys] = [0, 1].map(k => Array.from(at, n => places[3 * n + k]))
          const points = Array.from(at, n => ({ y: places[3 * n + 2] - OUTLINE_LOW_M, b: 0 }))
          const line = { points, xs, ys, deckThickness: thickness, half: OUTLINE_M, cls, spacing: 0, rail: true, structure: 0, tone: [0, 0, 0], bare: [0, 0], lanes: 0 }
          if (options.only === 'standing') packDeck(candidates, line)
          else candidates.push(line)
        }
        for (let from = 0; from < bare.length;) {
          let to = from + 1
          while (to < bare.length && bare[to] === bare[from]) to++
          if (bare[from]) {
            const run = Array.from({ length: to - from + 1 }, (_, n) => place(from + n))
            upright(bodies, run, y => y - thickness, y => y, concrete, cls)
            upright(bodies, run, y => y, y => y + PARAPET_M, parapet, cls)
          }
          from = to
        }
      }
    }
  }
  if (!lying && joints?.table?.floors && !options.bare) {
    layPlates()
  }
  // ground ribbons in drawing order: lower levels first, then minor classes first; with
  // terrain (`level`) they are level across and go into their own buffer with pulls
  groundStretches.sort((p, q) => p.key - q.key)
  // the surfaces of the junctions
  const lanes = lying && options.lined && options.joints?.table.streets ? new Lanes(layer, unit, options.joints.table, options.joints.looks) : null
  const surfaces = lying && options.joints?.table.streets ? junctionPlan(layer, unit, options.joints.table, options.joints.looks, counts, lanes?.endOf) : null
  // with about the room they take, where these features are the first of the layer (`leads`): two vertices a point, and on
  // terrain the points and faces between
  // (`room`: how many of each a point of a line comes to there)
  // measured in five cities: 2.6 to 5.5 and 2.1 to 4.7; with too little a buffer is laid out anew twice as large
  const [corners, triangles] = options.level ? options.room ?? [5.6, 4.8] : [2, 2]
  // and those of a surface, which has 3.3 arms
  const [added, fans] = [42, 20].map(n => n * (surfaces?.list.length ?? 0))
  const [room, faces] = [[corners, added], [triangles, fans]].map(([n, more]) => (lying && (options.leads || features.length === layer.featureCount) ? more + Math.round(n * layer.vertexOffsets[layer.partOffsets[features.length]]) : 0))
  const ground = options.level ? newBuffer() : newBuffer(room, faces)
  const level = options.level ? newBuffer(room, faces) : newBuffer()
  level.pulls = new Grow(Float32Array, room || 64)
  if (options.level?.cellAt) level.cells = new Grow(Uint32Array, faces || 64)
  if (lying) (options.level ? level : ground).asides = new Grow(Int16Array, 4 * room || 64)
  const runs = []
  const sorted = lying ? inOrder(keys) : groundStretches
  let here = null // the feature laid out last
  const laidOut = k => {
    const { list } = places
    const f = list[4 * k]
    const p = list[4 * k + 1]
    const from = list[4 * k + 2]
    const to = list[4 * k + 3]
    if (here?.f !== f) {
      const { style, oneway, edges, v0 } = options.joints && layer.kind[f] !== 2 ? options.joints.facts(f) : {
        style: styleOf(f),
        oneway: Boolean(layer.columns.oneway && layer.columns.oneway[f]),
        edges: edgeStates(layer, f),
        v0: layer.vertexOffsets[layer.partOffsets[f]]
      }
      here = { f, style, oneway, edges, v0 }
    }
    const { style, oneway, edges, v0 } = here
    const first = layer.vertexOffsets[p] - v0
    const end = layer.vertexOffsets[p + 1] - v0
    const xs = new Array(to - from + 1)
    const ys = new Array(to - from + 1)
    for (let v = from; v <= to; v++) {
      xs[v - from] = layer.x[v0 + v] * unit
      ys[v - from] = layer.y[v0 + v] * unit
    }
    return { key: keys.list[k], cls: classId.get(style.name), kind: options.kind(style, oneway), looks: options.widths({ style, oneway, edges, first, v0, from, to, end }), cuts: groundCuts(p, first, from, to, end, xs, ys), xs, ys, start: 0, end: to - from, narrow: style.rank < STREET_RANK, f, from, lanes: lanes && options.lined?.(style) ? { f, from, to } : null }
  }
  // Where other streets come in beside a stretch on terrain, which has no wall there: as `sharedRibbon` asks for it, null where it has no
  // junction.
  const opensOf = ({ f, from, cuts: [start], looks: [{ half }] }, { xs, ys }) => {
    if (!lanes || !options.level || lanes.first[f] === lanes.first[f + 1]) return null
    let at = null
    let gaps = null
    let mouths = null
    return (side, i, tall) => {
      if (!at) {
        const { along, gaps: all } = laneFacts(f)
        gaps = all.filter(gap => gap[2] || gap[3])
        mouths = lanes.mouths(f, along, half)
        at = placesAlong(along[from] + (start?.looks ? start.from ?? 0 : 0), xs, ys)
      }
      const middle = (at[i - 1] + at[i]) / 2
      for (const gap of gaps) if (middle > gap[0] && middle < gap[1] && ((side ? gap[3] : gap[2]) & (middle < gap[4] ? 1 : 2)) > 0) return true
      for (const mouth of mouths) if ((side ? mouth[3] : mouth[2]) && middle > mouth[0] && middle < mouth[1] && tall < mouth[4]) return true
      return false
    }
  }
  // Of the line at hand the way along it and its openings, which two ask for.
  let told = { f: -1, along: null, gaps: null }
  const laneFacts = f => {
    if (told.f !== f) {
      const along = lanes.along(f)
      told = { f, along, gaps: lanes.gaps(f, along) }
    }
    return told
  }
  // How far the points of a line lie along it, the first `s` metres.
  const placesAlong = (s, xs, ys) => {
    const out = [s]
    for (let i = 1; i < xs.length; i++) out.push(s += Math.hypot(xs[i] - xs[i - 1], ys[i] - ys[i - 1]))
    return out
  }
  // Where the lane lines of a stretch run (lanes.js): its line, and for each of its points how far it is from one dash to the next.
  // What is the same all over a triangle the graphics card takes from its first or from its last corner (main.js), so both
  // ends of a piece must tell the same: where the dashes are counted anew the line has its point twice.
  let drawn = null // the runs of the feature at hand
  const withLanes = (line, { lanes: { f, from, to }, cuts: [start, end] }) => {
    if (drawn?.f !== f) {
      const { along, gaps: all } = laneFacts(f)
      const gaps = all.map(([a, b]) => [a, b])
      const long = along[along.length - 1]
      // a street that is cut at another begins where that ends
      const first = gaps[0]?.[0] <= 0.05 ? gaps[0] : null
      const last = gaps.at(-1)?.[1] >= long - 0.05 ? gaps.at(-1) : null
      if (first && from === 0 && start?.clear) first[1] = Math.max(first[1], start.clear)
      if (last && to === along.length - 1 && end?.clear) last[0] = Math.min(last[0], long - end.clear)
      const list = runsOf(gaps, long)
      // one run goes on to the next in the middle of the opening between them
      drawn = { f, along, list, bounds: list.slice(1).map((run, i) => (list[i].to + run.from) / 2) }
    }
    const { along, list, bounds } = drawn
    if (!list.length) return { line, codes: null }
    const { xs, ys } = line
    // the places of its points along the road, and more points where one run goes on to the next inside an edge
    const at = placesAlong(along[from] + (start?.looks ? start.from ?? 0 : 0), xs, ys)
    // of every point the one of the line it is or lies behind, its share of the way to the next, and its place
    const ks = []
    const ts = []
    const places = []
    const put = (k, t, place) => { ks.push(k); ts.push(t); places.push(place) }
    let n = 0
    for (let i = 0; i < at.length; i++) {
      while (n < bounds.length && i && bounds[n] < at[i] - 0.3) {
        // the piece beside an end that begins wider is one, as on terrain (drape.js `levelLine`)
        const whole = (i === 1 && start?.guard) || (i === at.length - 1 && end?.guard)
        if (bounds[n] > at[i - 1] + 0.3 && !whole) put(i - 1, (bounds[n] - at[i - 1]) / (at[i] - at[i - 1]), bounds[n])
        n++
      }
      put(i, 0, at[i])
    }
    // the run of every piece, none of one that lies in an opening
    const pieces = []
    let more = false // whether one goes on to another at a point, which the line has twice then
    for (let i = 0; i + 1 < ks.length; i++) {
      const a = places[i]
      const b = places[i + 1]
      let k = 0
      for (const at of bounds) if (at < (a + b) / 2) k++
      const run = list[k]
      pieces.push(run.middle === null || Math.min(b, run.to) - Math.max(a, run.from) < 0.3 ? null : run)
      if (i && pieces[i] !== pieces[i - 1]) more = true
    }
    const codeAt = (place, run) => (run ? Math.round(laneAt(place, run.middle) * NO_LANE) % NO_LANE : NO_LANE)
    if (!more && ks.length === xs.length) return { line, codes: places.map((place, i) => codeAt(place, pieces[Math.max(0, i - 1)])) }
    const codes = []
    const keys = LINE_LISTS.filter(key => line[key])
    const own = new Set(line.vertexAt)
    const those = [] // of every point of the new line which of these it is
    const vertexAt = []
    for (let i = 0; i < ks.length; i++) {
      if (!ts[i] && own.has(ks[i])) vertexAt.push(codes.length)
      if (i && i < pieces.length && pieces[i - 1] !== pieces[i]) {
        codes.push(codeAt(places[i], pieces[i - 1]), codeAt(places[i], pieces[i]))
        those.push(i, i)
      } else {
        codes.push(codeAt(places[i], pieces[Math.max(0, i - 1)]))
        those.push(i)
      }
    }
    const made = laidLine(line, line.rounds)
    made.turns = null
    made.vertexAt = vertexAt
    made.doubled = true
    for (const key of keys) {
      const of = line[key]
      const list = made[key] = []
      for (const i of those) {
        const k = ks[i]
        const t = ts[i]
        list.push(t ? key === 'pulls' ? Math.max(of[k], of[k + 1]) : of[k] + t * (of[k + 1] - of[k]) : of[k])
      }
    }
    return { line: made, codes }
  }
  const plain = lying && options.joints?.table.roles && options.joints.looks.length === 3 ? new GroundCuts(options.joints, Boolean(options.level), lanes?.endOf) : options.joints
  // how such a stretch is cut at its two ends (as `cutsOf`)
  const groundCuts = (p, first, from, to, end, xs, ys) => {
    const { joints } = options
    const { f, v0, edges } = here
    if (!joints || layer.kind[f] === 2) return [null, null]
    const inner = (v, dir, before) => {
      if (edges[before].tunnel || (edges[before].enclosed && !showIndoor)) return null
      let long = 0
      for (let i = 0; i + 1 < xs.length; i++) long += Math.hypot(xs[i + 1] - xs[i], ys[i + 1] - ys[i])
      return joints.inner(f, v, dir, 0.45 * long)
    }
    return [
      from > first ? inner(from, 1, from - 1) : layer.cutStart?.[p] ? null : plain.cut(v0 + from, 1),
      to < end - 1 ? inner(to, -1, to) : layer.cutEnd?.[p] ? null : plain.cut(v0 + to, -1)
    ]
  }
  // The surfaces come first, for the ribbons ask how far they reach; which lies over which the runs say (`joinRibbons`).
  const laySurfaces = () => {
    const buffer = options.level ? level : ground
    for (const k of surfaces.list) {
      const surface = surfaces.surfaceOf(k)
      if (!surface) continue
      const own = surfaces.keyOf(k)
      let run = runs.at(-1)
      if (run?.key !== own) runs.push(run = { key: own, vertices: [buffer.next, 0], triangles: [buffer.cls.length, 0] })
      laySurface(buffer, surface, options.kind(surface.style), classId.get(surface.style.name), asideStep, options.level)
      run.vertices[1] = buffer.next
      run.triangles[1] = buffer.cls.length
    }
  }
  if (surfaces) laySurfaces()
  for (const stretch of options.only === 'standing' ? [] : sorted) {
    const g = lying ? laidOut(stretch) : stretch
    const buffer = options.level ? level : ground
    let run = runs.at(-1)
    if (run?.key !== g.key) runs.push(run = { key: g.key, vertices: [buffer.next, 0], triangles: [buffer.cls.length, 0] })
    if (options.level || lying) {
      const whole = g.start === 0 && g.end === g.xs.length - 1
      const given = whole ? [g.xs, g.ys] : [g.xs.slice(g.start, g.end + 1), g.ys.slice(g.start, g.end + 1)]
      const cut = cutLine(...given, lying ? g.looks : [{ half: g.half }], g.cuts, lying ? 0 : look)
      const { looks, rests } = cut
      const { xs, ys, rounds } = withRounds(cut, looks[looks.length - 1].half)
      if (lying) {
        let wide = 0
        for (const { half } of looks) wide = Math.max(wide, half)
        const laid = laidLine(options.level ? options.level.line(xs, ys, wide, rests) : { xs, ys, vertexAt: xs.map((_, i) => i) }, rounds)
        const { line, codes } = g.lanes ? withLanes(laid, g) : { line: laid, codes: null }
        counts.faces = (counts.faces || 0) + sharedRibbon(buffer, line, looks, g.kind, options.faceKind, g.cls, options.level, g.narrow, codes, opensOf(g, line))
        run.vertices[1] = buffer.next
        run.triangles[1] = buffer.cls.length
        continue
      }
      const line = options.level.line(xs, ys, g.half, rests)
      line.rounds = rounds
      counts.faces = (counts.faces || 0) + levelRibbon(level, line, looks[0], g.colour, g.cls, options.level)
    } else strip(ground, g.points(), g.colour, g.cls, () => 0)
    run.vertices[1] = buffer.next
    run.triangles[1] = buffer.cls.length
  }
  if (lying) {
    // some megabytes, which would lie here until the collector comes
    free(keys.list, places.list)
    lanes?.letGo()
    if (plain instanceof GroundCuts) plain.letGo()
  }
  let pieces = null
  return {
    classes,
    leveled: Boolean(options.level),
    runs,
    ground: pack(ground),
    level: pack(level),
    bodies: pack(bodies),
    openings: pack(openings),
    tunnels,
    candidates: Array.isArray(candidates) ? candidates : candidates.take(),
    // a list for every edge: made only for who asks
    get pieces () { return (pieces ??= edgesOnGround ? edgesOnGround.take() : stretchPieces(groundStretches, unit)) },
    counts
  }
}

// The edges on the ground of several parts, each a list of them or their numbers one after another.
function piecesOf (parts) {
  if (!parts.every(p => p instanceof Float64Array)) return parts.flatMap(p => (p instanceof Float64Array ? Array.from({ length: p.length / 5 }, (_, i) => p.subarray(5 * i, 5 * i + 5)) : p))
  const out = new Float64Array(parts.reduce((n, p) => n + p.length, 0))
  parts.reduce((at, p) => { out.set(p, at); return at + p.length }, 0)
  return out
}

// A line as roads.js `sharedRibbon` takes it, always with the same fields in the same order: the engine makes one code for it then.
const laidLine = ({ xs, ys, hs, pulls, vertexAt, turns = null, left, right }, rounds) => ({ xs, ys, hs, pulls, vertexAt, turns, left, right, rounds, doubled: false })
const LINE_LISTS = ['xs', 'ys', 'hs', 'pulls', 'left', 'right'] // what a line has of every point

// The numbers 0, 1, 2 ... of the values of a list in their order, those of one value as they come: it has few of them.
function inOrder ({ list, length }) {
  const places = new Map()
  for (let k = 0; k < length; k++) places.set(list[k], (places.get(list[k]) ?? 0) + 1)
  let at = 0
  for (const value of [...places.keys()].sort((a, b) => a - b)) {
    const count = places.get(value)
    places.set(value, at)
    at += count
  }
  const out = new Uint32Array(length)
  for (let k = 0; k < length; k++) {
    const n = places.get(list[k])
    out[n] = k
    places.set(list[k], n + 1)
  }
  return out
}

// What drape.js is told of the places the corners of an end lie by, its left one first as one looks along the line (`last`: of the
// other end, whose own left is there on the right).
const leanOf = ({ rest, rests, guard, hold }, last) => ({ at: rest, whole: guard, sides: [rests[last], rests[1 - last]], hold: hold ?? 0 })
// What it is told of the ground beside an end.
const besideOf = ({ guard, round, looks: [{ l, r }] }) => ({ whole: guard, corners: round ? [l, r] : null })

// A line on the ground with its ends cut (joints.js): { xs, ys, looks, rests }, the looks of roads.js with
// the corners of their ends, and the places whose ground these take.
function cutLine (xs, ys, looks, [start, end], first) {
  // an end that is not cut may lean all the same
  const on = start?.rests ? leanOf(start, 0) : null
  const off = end?.rests ? leanOf(end, 1) : null
  start = start?.looks ? start : null
  end = end?.looks ? end : null
  if (!start && !end) return { xs, ys, looks, rests: on || off ? [on, off] : null }
  const n = xs.length - 1
  const rests = on || off || start?.guard || end?.guard ? [on ?? (start && besideOf(start)), off ?? (end && besideOf(end))] : null
  const far = Math.hypot(xs[1] - xs[0], ys[1] - ys[0])
  const near = Math.hypot(xs[n] - xs[n - 1], ys[n] - ys[n - 1])
  let shifts = shift => shift
  if (start?.guard || end?.guard || (start?.clear ?? 0) + (n === 1 ? end?.clear ?? 0 : 0) > far - 0.1 || (end?.clear ?? 0) > near - 0.1) {
    const along = [0]
    for (let i = 0; i < n; i++) along.push(along[i] + Math.hypot(xs[i + 1] - xs[i], ys[i + 1] - ys[i]))
    const stations = stationsOf(along, start, end)
    const wasX = xs
    const wasY = ys
    xs = []
    ys = []
    alongLine(along, stations, (k, t) => {
      xs.push(wasX[k] + t * (wasX[k + 1] - wasX[k]))
      ys.push(wasY[k] + t * (wasY[k + 1] - wasY[k]))
    })
    shifts = shift => alongLine(along, stations, (k, t) => [0, 1].map(i => shift[k][i] + t * (shift[k + 1][i] - shift[k][i])))
  } else if (start?.from || end?.from) {
    // the line keeps its vertices, only its ends lie a little farther in
    const t = (start?.from ?? 0) / far
    const u = (end?.from ?? 0) / near
    const ends = list => {
      const out = list.slice()
      out[0] += t * (list[1] - list[0])
      out[n] += u * (list[n - 1] - list[n])
      return out
    }
    xs = ends(xs)
    ys = ends(ys)
  }
  // an end that goes round a turn has a second cross-section in the same place
  if (start?.round) {
    xs = [xs[0], ...xs]
    ys = [ys[0], ...ys]
  }
  if (end?.round) {
    xs = [...xs, xs.at(-1)]
    ys = [...ys, ys.at(-1)]
  }
  const out = []
  for (let k = 0; k < looks.length; k++) {
    // the looks that were one line stay one where their ends are the same
    const twin = looks.indexOf(looks[k])
    const s = start && start.looks[first + k]
    const e = end && end.looks[first + k]
    if (twin < k && (!start || start.looks[first + twin] === s) && (!end || end.looks[first + twin] === e)) {
      out.push(out[twin])
      continue
    }
    const { half, shift, before, after } = looks[k]
    // the end as one looks along the line
    out.push({ half, shift: shift && shifts(shift), before, after, start: s && { l: s.l, r: s.r, slant: start.slant, nl: s.nl, nr: s.nr, ol: s.ol, or: s.or }, end: e && { l: e.r, r: e.l, slant: end.slant, nl: e.nr, nr: e.nl, ol: e.or, or: e.ol } })
  }
  return { xs, ys, looks: out, rests }
}

// The edges of the stretches on the ground, as `ribbonClearance` takes them.
function stretchPieces (stretches, unit) {
  const pieces = []
  for (const g of stretches) {
    const { start = 0, end = g.xs.length - 1 } = g
    for (let i = start; i < end; i++) pieces.push([g.xs[i] / unit, g.ys[i] / unit, g.xs[i + 1] / unit, g.ys[i + 1] / unit, g.half / unit])
  }
  return pieces
}

/**
 * Piers under bridge decks (piers.js `placeAll`). With terrain (`groundAt`) the deck stands on its
 * points' bases and the pier on the ground under it.
 */
export function placePiers (candidates, groundStretches, unit, groundAt = null, isWet = null) {
  return standPiers(candidates instanceof Float64Array ? candidatesOf(candidates) : candidates, () => stretchPieces(groundStretches, unit), unit, groundAt, null, isWet)
}

// A deck piers may stand under, as numbers one after another; `candidatesOf` gives such decks again.
function packDeck (out, { points, xs, ys, deckThickness, half, cls, spacing, rail, bare, structure, tone, lanes }) {
  out.push3(xs.length, deckThickness, half)
  out.push3(cls, spacing, Number(rail))
  out.push3(bare[0], bare[1], structure)
  out.push3(...tone)
  out.push(lanes)
  points.forEach(({ y, b }, i) => {
    out.push2(xs[i], ys[i])
    out.push2(y, b || 0)
  })
}
function * candidatesOf (packed) {
  for (let k = 0; k < packed.length;) {
    const [n, deckThickness, half, cls, spacing, rail, b0, b1, structure, t0, t1, t2, lanes] = packed.subarray(k, k += 13)
    const c = { points: [], xs: [], ys: [], deckThickness, half, cls, spacing, rail: rail === 1, bare: [b0, b1], structure, tone: [t0, t1, t2], lanes }
    for (let i = 0; i < n; i++, k += 4) {
      c.xs.push(packed[k])
      c.ys.push(packed[k + 1])
      c.points.push({ y: packed[k + 2], b: packed[k + 3] })
    }
    yield c
  }
}

/** Piers as arrays, for the page to hold: some fifty thousand of a city as an object each are megabytes of
 * its garbage heap. Where one stands and how high it is are kept in the 32 bits its matrix has for them. */
export function packPiers (piers) {
  const lists = new PierLists()
  for (const { x, y, angle, height, bottom, along, across, cls } of piers) lists.stand(x, y, angle, height, bottom, PIER_ALONG.indexOf(along), across, cls)
  return lists.take()
}

class PierLists {
  constructor () { Object.assign(this, { places: new Grow(Float32Array), turns: new Grow(Float64Array), kinds: new Grow(Uint16Array) }) }

  stand (x, y, angle, height, bottom, way, across, cls) {
    this.places.push2(x, y)
    this.places.push2(height, bottom)
    this.turns.push2(angle, across)
    this.kinds.push(4 * cls + way)
  }

  take () { return { length: this.kinds.length, places: this.places.take(), turns: this.turns.take(), kinds: this.kinds.take() } }
}

/** The piers of `packPiers` one after another; always the same object, written over. */
export function * piersOf ({ length, places, turns, kinds }) {
  const pier = { x: 0, y: 0, angle: 0, height: 0, bottom: 0, along: 0, across: 0, cls: 0 }
  for (let k = 0; k < length; k++) {
    pier.x = places[4 * k]
    pier.y = places[4 * k + 1]
    pier.height = places[4 * k + 2]
    pier.bottom = places[4 * k + 3]
    pier.angle = turns[2 * k]
    pier.across = turns[2 * k + 1]
    pier.along = PIER_ALONG[kinds[k] & 3]
    pier.cls = kinds[k] >> 2
    yield pier
  }
}

// `lists`: they are put there and not given as objects.
function standPiers (candidates, pieces, unit, groundAt, lists = null, isWet = null, more = undefined) {
  const out = []
  placeAll(candidates, pieces, unit, groundAt, isWet, lists ? (...pier) => lists.stand(...pier) : (x, y, angle, height, bottom, way, across, cls) => out.push({ x, y, angle, height, bottom, along: PIER_ALONG[way], across, cls }), more)
  return out
}

/**
 * A test of positions (trees, piers) against drawn ribbons: segments given as
 * [x1, y1, x2, y2, halfWidth] in units, bucketed on a grid. Returns clear(x, y), true when
 * the point lies within a ribbon's half width and `more` of its centre line.
 */
export function ribbonClearance (pieces, cell = 500, more = 0) {
  // five numbers a piece, one piece after the other
  const all = pieces instanceof Float64Array && !more ? pieces : pieces instanceof Float64Array ? pieces.slice() : Float64Array.from({ length: 5 * pieces.length }, (_, k) => pieces[Math.floor(k / 5)][k % 5])
  if (more) for (let k = 4; k < all.length; k += 5) all[k] += more
  const grid = new Buckets(take => {
    for (let k = 0; k < all.length; k += 5) {
      const x1 = all[k]
      const y1 = all[k + 1]
      const x2 = all[k + 2]
      const y2 = all[k + 3]
      const half = all[k + 4]
      const gx1 = Math.floor((Math.max(x1, x2) + half) / cell)
      const gy0 = Math.floor((Math.min(y1, y2) - half) / cell)
      const gy1 = Math.floor((Math.max(y1, y2) + half) / cell)
      for (let gx = Math.floor((Math.min(x1, x2) - half) / cell); gx <= gx1; gx++) for (let gy = gy0; gy <= gy1; gy++) take(gx * 1000003 + gy, k)
    }
  })
  return (x, y) => {
    if (!grid.at(Math.floor(x / cell) * 1000003 + Math.floor(y / cell))) return false
    for (let n = grid.from; n < grid.to; n++) if (onPiece(all, grid.values[n], x, y)) return true
    return false
  }
}

/** Whether a point lies on the piece of a ribbon whose five numbers begin at k. */
export function onPiece (all, k, x, y) {
  const x1 = all[k]
  const y1 = all[k + 1]
  const half = all[k + 4]
  const dx = all[k + 2] - x1
  const dy = all[k + 3] - y1
  const len2 = dx * dx + dy * dy
  const t = len2 > 0 ? Math.max(0, Math.min(1, ((x - x1) * dx + (y - y1) * dy) / len2)) : 0
  const ex = x1 + t * dx - x
  const ey = y1 + t * dy - y
  return ex * ex + ey * ey <= half * half
}

/** A flat ribbon along one line (x, y in metres, y north) at a height, into a buffer. */
export function lineRibbon (buffer, xs, ys, half, height, colour) {
  const m = miters(xs, ys)
  const points = xs.map((x, i) => pointAt(x, ys[i], height, m[i].x * half * m[i].scale, m[i].y * half * m[i].scale))
  strip(buffer, points, colour, 0)
}

/** What a buffer holds, in exactly sized arrays; the buffer is empty after. */
export function pack (buffer) {
  const triangles = buffer.index.length / 3
  const out = { positions: buffer.positions.take(), colours: buffer.colours.take(), index: buffer.index.take(), cls: buffer.cls.take(), triangles }
  if (buffer.pulls) out.pulls = buffer.pulls.take()
  if (buffer.asides) out.asides = buffer.asides.take()
  if (buffer.cells) out.cells = buffer.cells.take()
  return out
}

/** The cells (detail.js) of the triangles that `visibleIndex` gives. */
export const visibleCells = ({ cls, cells }, hidden) => (hidden.size && cells ? cells.filter((_, t) => !hidden.has(cls[t])) : cells)

/** The index of the triangles whose class is not switched off, in their order. */
export function visibleIndex (packed, hidden) {
  const { cls, index } = packed
  if (!hidden.size) return index
  // Classes are Uint16. Count first so even a large road layer needs only
  // one correctly sized typed buffer, without a growing JS number array.
  const skip = new Uint8Array(65536)
  for (const id of hidden) skip[id] = 1
  let excluded = 0
  for (let t = 0; t < cls.length; t++) excluded += skip[cls[t]]
  if (!excluded) return index
  const out = new Uint32Array(index.length - 3 * excluded)
  let cursor = 0
  for (let t = 0; t < cls.length; t++) {
    if (skip[cls[t]]) continue
    out[cursor++] = index[3 * t]
    out[cursor++] = index[3 * t + 1]
    out[cursor++] = index[3 * t + 2]
  }
  return out
}

/** The numbers of the classes that a set of names (class names, or road and rail) hides. */
export function hiddenIds (classes, names) {
  return new Set(classes.filter(c => names.has(c.name) || names.has(c.group)).map(c => c.id))
}

/**
 * The centre lines of the drawn ribbons, edge by edge, as [x1, y1, x2, y2, halfWidth] in
 * file units: tunnel edges, hidden enclosed edges and hidden classes left out.
 * Used to keep trees off roads. `matters` (layer, feature): whether one is wanted at all.
 */
export function ribbonPieces (layer, features, unit, hidden = new Set(), showIndoor = false, matters = null) {
  const all = ribbonNumbers(layer, features, unit, hidden, showIndoor, matters)
  return Array.from({ length: all.length / 5 }, (_, k) => Array.from(all.subarray(5 * k, 5 * k + 5)))
}

/** The same, five numbers a piece in one array; `bridges`: of the decks alone. */
export function ribbonNumbers (layer, features, unit, hidden = new Set(), showIndoor = false, matters = null, bridges = false) {
  const out = new Grow(Float64Array)
  for (const f of features) {
    if (matters && !matters(layer, f)) continue
    const style = segmentStyle(layer.kind[f], layer.columns.class ? layer.columns.class[f] : 0)
    if (hidden.has(style.name) || hidden.has(style.group)) continue
    const oneway = Boolean(layer.columns.oneway && layer.columns.oneway[f])
    const edges = edgeStates(layer, f)
    const v0 = layer.vertexOffsets[layer.partOffsets[f]]
    for (let p = layer.partOffsets[f]; p < layer.partOffsets[f + 1]; p++) {
      for (let v = layer.vertexOffsets[p]; v < layer.vertexOffsets[p + 1] - 1; v++) {
        const s = edges[v - v0]
        if (s.tunnel || (s.enclosed && !showIndoor) || (bridges && !s.bridge)) continue
        out.push2(layer.x[v], layer.y[v])
        out.push3(layer.x[v + 1], layer.y[v + 1], halfWidth(style, s, oneway) / unit)
      }
    }
  }
  return out.take()
}
