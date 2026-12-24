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
// - Piers: along each bridge deck at a fixed spacing, where its underside is high enough
//   and the pier does not stand on a ribbon on the ground.
// Indoor and covered stretches are left out unless asked for. Every triangle carries the
// number of its class, so that classes can be switched off by rebuilding the index.

import { Grow } from './grow.js'
import { sharedRibbon } from './roads.js'
import { ROAD_CLASSES, RAIL_CLASSES, SPAN_FIELDS } from './reader.js'

export const MITER_LIMIT = 2.5
export const PARAPET_M = 1.0
export const KERB_M = 0.2 // where a deck goes on beyond the edge (road-room.js)
export const SUNK_M = 0.12 // a carriageway on such a deck lies this far below its walks and rails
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

export function bridgeTint (colour) {
  return [Math.round(colour[0] * 0.75 + 200 * 0.25), Math.round(colour[1] * 0.75 + 120 * 0.25), Math.round(colour[2] * 0.75 + 60 * 0.25)]
}

function spansOf (layer, f) {
  const list = layer.columns.spans ? layer.columns.spans[f] : []
  const out = []
  for (let i = 0; i + SPAN_FIELDS <= list.length; i += SPAN_FIELDS) out.push({ kind: list[i], value: list[i + 1], first: list[i + 2], last: list[i + 3] })
  return out
}

/**
 * Per edge of a feature (edge e runs from vertex e to e + 1, counted over the feature's
 * vertices): tunnel, bridge, enclosed (indoor or covered), order (signed, the one farthest
 * from 0) and width in metres (0 when the class width applies); in a layer of road-room.js
 * also `joined`, the bits of the sides where the deck goes on: 1 and 2 left and right, 4 and
 * 8 the same where what lies there is raised itself.
 */
export function edgeStates (layer, f) {
  const n = layer.vertexOffsets[layer.partOffsets[f + 1]] - layer.vertexOffsets[layer.partOffsets[f]]
  // most edges have no span: they share one state, and an edge gets its own with its first
  const edges = new Array(Math.max(n - 1, 0)).fill(NO_SPAN)
  const own = e => (edges[e] === NO_SPAN ? (edges[e] = { tunnel: false, bridge: false, enclosed: false, order: 0, width: 0 }) : edges[e])
  const list = layer.columns.spans ? layer.columns.spans[f] : []
  for (let i = 0; i + SPAN_FIELDS <= list.length; i += SPAN_FIELDS) {
    const kind = list[i]
    const value = list[i + 1]
    for (let e = list[i + 2]; e < list[i + 3] && e < edges.length; e++) {
      const edge = own(e)
      if (kind === TUNNEL) edge.tunnel = true
      else if (kind === BRIDGE) edge.bridge = true
      else if (kind === INDOOR || kind === COVERED) edge.enclosed = true
      else if (kind === ORDER) { if (Math.abs(value) > Math.abs(edge.order)) edge.order = value }
      else if (kind === WIDTH) edge.width = value / 10
    }
  }
  const joined = layer.joined?.get(f)
  if (joined) for (let e = 0; e < edges.length; e++) own(e).joined = joined[e]
  return edges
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
  const zs = layer.columns.zs ? layer.columns.zs[f] : null
  if (!zs || zs.length !== n) return new Array(n).fill(0)
  // into a list of its own kind of number, whatever kind the file's come in
  const out = new Array(n)
  for (let v = 0; v < n; v++) out[v] = Number(zs[v]) / 10
  return out
}

/** Half the width of a stretch in metres: its width span, else its class's width, halved
 * again for a one-way road (the class widths are of both directions). */
export function halfWidth (style, state, oneway) {
  if (state.width > 0) return state.width / 2
  return (oneway ? style.width / 2 : style.width) / 2
}

/** The miter of every vertex of one part (x, y in metres, y north): unit direction to the left
 * edge and its scale. */
export function miters (xs, ys) {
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
  const out = new Array(n)
  for (let i = 0; i < n; i++) {
    const a = Math.max(i - 1, 0)
    const b = Math.min(i, last)
    let mx = -(ey[a] + ey[b])
    let my = ex[a] + ex[b]
    let len = Math.hypot(mx, my)
    if (len < 1e-9) { mx = -ey[a]; my = ex[a]; len = 1 }
    mx /= len
    my /= len
    // the miter's length over the half width: 1 / cos of half the turn, limited
    const cos = mx * -ey[a] + my * ex[a]
    out[i] = { x: mx, y: my, scale: Math.min(1 / Math.max(cos, 1e-6), MITER_LIMIT) }
  }
  return out
}
const DIRECTION = { x: new Float64Array(64), y: new Float64Array(64) } // of the edges of the line at hand

export function newBuffer () {
  return { positions: new Grow(Float32Array), colours: new Grow(Uint8Array), index: new Grow(Uint32Array), cls: new Grow(Uint16Array), next: 0 }
}

export function vertex (buffer, x, y, z, colour) {
  buffer.positions.push3(x, y, z)
  buffer.colours.push3(colour[0], colour[1], colour[2])
  return buffer.next++
}

// A buffer that `lift`s adds each point's base `b` (its ground under terrain) to every
// height it is given; flat buffers do not, they are cut to the ground later.
const lifted = (buffer, p) => (buffer.lift ? (p.b || 0) : 0)

/** A strip along points [{ x, z, y, ox, oz, b }] (centre, height, offset to the left edge,
 * base). */
function strip (buffer, points, colour, cls, heightOf = p => p.y) {
  const base = buffer.next
  for (const p of points) {
    const y = heightOf(p) + lifted(buffer, p)
    vertex(buffer, p.x + p.ox, y, p.z + p.oz, colour)
    vertex(buffer, p.x - p.ox, y, p.z - p.oz, colour)
  }
  for (let i = 0; i < points.length - 1; i++) {
    const l0 = base + 2 * i
    buffer.index.push3(l0, l0 + 1, l0 + 2)
    buffer.index.push3(l0 + 1, l0 + 3, l0 + 2)
    buffer.cls.push2(cls, cls)
  }
}

/** A vertical wall along one edge (side 1 the left, -1 the right) between two heights. */
function wall (buffer, points, side, low, high, colour, cls) {
  const base = buffer.next
  for (const p of points) {
    const x = p.x + side * p.ox
    const z = p.z + side * p.oz
    vertex(buffer, x, low(p) + lifted(buffer, p), z, colour)
    vertex(buffer, x, high(p) + lifted(buffer, p), z, colour)
  }
  for (let i = 0; i < points.length - 1; i++) {
    const a = base + 2 * i
    buffer.index.push3(a, a + 1, a + 2)
    buffer.index.push3(a + 1, a + 3, a + 2)
    buffer.cls.push2(cls, cls)
  }
}

/** A dark face across the ribbon at a point, from its height up to the ground. */
function portal (buffer, p, cls, colour = PORTAL) {
  const lift = lifted(buffer, p)
  const a = vertex(buffer, p.x + p.ox, p.y + lift, p.z + p.oz, colour)
  const b = vertex(buffer, p.x - p.ox, p.y + lift, p.z - p.oz, colour)
  const c = vertex(buffer, p.x - p.ox, lift, p.z - p.oz, colour)
  const d = vertex(buffer, p.x + p.ox, lift, p.z + p.oz, colour)
  buffer.index.push3(a, b, c)
  buffer.index.push3(a, c, d)
  buffer.cls.push2(cls, cls)
}

/**
 * A ribbon level across along a level line (drape.js `levelLine`): both edges at the
 * line's height at every point, every vertex with its pull; and where an edge lies more
 * than `level.face` metres above or below the drawn ground (`level.groundAt`), a face from
 * the edge to the ground, in `level.faceColour`, with the same pulls. Returns the number of
 * faces.
 */
function levelRibbon (buffer, line, half, colour, cls, level) {
  const n = line.xs.length
  const { xs, ys, hs, pulls } = line
  const m = miters(xs, ys)
  const base = buffer.next
  // the cell of the edge a piece lies on, so that both levels of detail part at the same points
  const cells = level.cellAt ? new Uint32Array(n) : null
  if (cells) {
    const { vertexAt } = line
    for (let e = 0; e + 1 < vertexAt.length; e++) cells.fill(level.cellAt((xs[vertexAt[e]] + xs[vertexAt[e + 1]]) / 2, (ys[vertexAt[e]] + ys[vertexAt[e + 1]]) / 2), vertexAt[e], vertexAt[e + 1])
  }
  for (let i = 0; i < n; i++) {
    const ox = m[i].x * m[i].scale * half
    const oy = m[i].y * m[i].scale * half
    vertex(buffer, xs[i] + ox, hs[i], -(ys[i] + oy), colour)
    vertex(buffer, xs[i] - ox, hs[i], -(ys[i] - oy), colour)
    buffer.pulls.push2(pulls[i], pulls[i])
  }
  for (let i = 0; i < n - 1; i++) {
    const l0 = base + 2 * i
    buffer.index.push3(l0, l0 + 1, l0 + 2)
    buffer.index.push3(l0 + 1, l0 + 3, l0 + 2)
    buffer.cls.push2(cls, cls)
    if (cells) buffer.cells.push2(cells[i], cells[i])
  }
  let faces = 0
  for (const side of [1, -1]) {
    let [ax, ay, ground] = [0, 0, 0] // the corner before
    for (let i = 0; i < n; i++) {
      const bx = xs[i] + side * m[i].x * m[i].scale * half
      const by = ys[i] + side * m[i].y * m[i].scale * half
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

/** The mode of an edge from its two heights: on the ground, raised or sunken. */
function modeOf (h0, h1) {
  if (h0 < -1e-6 || h1 < -1e-6) return 'sunken'
  if (h0 > 1e-6 || h1 > 1e-6) return 'raised'
  return 'ground'
}

/**
 * The geometry of the given features. Options: `showIndoor` (draw indoor and covered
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
 * cut and fill faces, instead of flat into `ground`). Returns { classes, ground, level,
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
    for (let i = start; i <= end; i++) {
      points.push({ x: xs[i], z: -ys[i], y: 0, ox: m[i].x * half * m[i].scale, oz: -m[i].y * half * m[i].scale })
    }
    strip(buffer, points, colour, cls)
  }
  return pack(buffer)
}

/** The ribbons `name` of parts in one drawing order, by the runs of equal order
 * each part lists. */
export function joinRibbons (parts, name, pulled = name === 'level') {
  if (parts.length === 1) return parts[0][name]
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
  }), pulled)
}

/**
 * What `segmentGeometry` returns, from the parts of consecutive features (`segmentPart`, all
 * with the `classes` of the whole layer), without the ghosts: the same buffers as from one
 * part. The ribbons on the ground are put in one drawing order again, by the runs of equal
 * order each part lists.
 */
export function joinSegmentParts (parts, unit, groundAt = null) {
  const ribbons = name => joinRibbons(parts, name)
  const counts = { ...parts[0].counts }
  for (const part of parts.slice(1)) for (const [key, n] of Object.entries(part.counts)) counts[key] = (counts[key] || 0) + n
  const level = parts.some(p => p.leveled)
  const piers = standPiers(parts.flatMap(p => p.candidates), () => parts.flatMap(p => p.pieces), unit, groundAt)
  counts.piers = piers.length
  return {
    classes: parts[0].classes,
    ground: level ? joinPacked([]) : ribbons('ground'),
    level: level ? ribbons('level') : joinPacked([], true),
    bodies: joinPacked(parts.map(p => p.bodies)),
    openings: joinPacked(parts.map(p => p.openings)),
    piers,
    counts
  }
}

/** Packed buffers one after the other; `first`: the number of a part's first vertex in its
 * own index (0). `pulled`: with a pull per vertex. */
export function joinPacked (parts, pulled = parts.some(p => p.pulls)) {
  if (parts.length === 1 && !parts[0].first) {
    const { first, ...part } = parts[0]
    return { ...part, triangles: part.index.length / 3 }
  }
  const sum = key => parts.reduce((n, p) => n + p[key].length, 0)
  const out = { positions: new Float32Array(sum('positions')), colours: new Uint8Array(sum('colours')), index: new Uint32Array(sum('index')), cls: new Uint16Array(sum('cls')), triangles: sum('index') / 3 }
  if (pulled) out.pulls = new Float32Array(sum('pulls'))
  const aside = parts.length > 0 && parts.every(p => p.asides)
  if (aside) out.asides = new Int16Array(sum('asides'))
  const cells = parts.length > 0 && parts.every(p => p.cells)
  if (cells) out.cells = new Uint32Array(sum('cells'))
  let v = 0
  let t = 0
  for (const part of parts) {
    out.positions.set(part.positions, 3 * v)
    out.colours.set(part.colours, 3 * v)
    out.cls.set(part.cls, t)
    if (cells) out.cells.set(part.cells, t)
    if (pulled) out.pulls.set(part.pulls, v)
    if (aside) out.asides.set(part.asides, 4 * v)
    const shift = v - (part.first || 0)
    for (let k = 0; k < part.index.length; k++) out.index[3 * t + k] = part.index[k] + shift
    v += part.positions.length / 3
    t += part.index.length / 3
  }
  return out
}

/** The geometry of some features of a layer, to be joined with the parts before and after
 * them (`joinSegmentParts`). `options.classes`: the classes of the whole layer; `options.only`:
 * 'standing', all but the ribbons on the ground, or 'lying', these alone and for all the looks
 * (roads.js), with `widths` (`widthsOf`), `kind` (style -> a kind of paints.js) and `faceKind`. */
export function segmentPart (layer, features, unit, options = {}) {
  const lying = options.only === 'lying'
  const showIndoor = Boolean(options.showIndoor)
  const thickness = options.thickness ?? DECK_THICKNESS_M
  const lightThickness = options.lightThickness ?? LIGHT_DECK_THICKNESS_M
  const classes = options.classes ?? segmentClasses(layer, features)
  const classId = new Map(classes.map(c => [c.name, c.id]))
  const counts = { stretches: 0, raised: 0, sunken: 0, tunnels: 0, enclosed: 0, portals: 0, piers: 0 }
  const groundStretches = []
  const bodies = newBuffer()
  bodies.lift = true
  const openings = newBuffer()
  const tunnels = []
  const candidates = []
  for (const f of features) {
    const style = segmentStyle(layer.kind[f], layer.columns.class ? layer.columns.class[f] : 0)
    const cls = classId.get(style.name)
    // kinds in place of colours carry the rank of the line they belong to
    const ranked = c => (options.ranks ? [c[0], c[1], f % options.ranks] : c)
    const colour = ranked(options.colour ? options.colour(style) : style.colour)
    const [concrete, parapet, trench] = [CONCRETE, PARAPET, TRENCH].map(c => ranked(options.body ? options.body(c, style) : c))
    const side = options.side ? ranked(options.side(style)) : concrete
    if (options.width) style.width = options.width(style)
    const oneway = Boolean(layer.columns.oneway && layer.columns.oneway[f])
    const deckThickness = style.light ? lightThickness : thickness
    const spacing = style.group === 'rail' ? PIER_SPACING_M.rail : style.light ? PIER_SPACING_M.light : PIER_SPACING_M.road
    const edges = edgeStates(layer, f)
    const heights = vertexHeights(layer, f)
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
      // the points of vertices `from` to `to`, both included
      const pointsOf = (from, to, half, sunk) => {
        own()
        if (options.base) bases ??= options.base(f)
        const points = []
        for (let v = from; v <= to; v++) {
          const i = v - a
          points.push({ x: xs[i], z: -ys[i], y: heights[v] - sunk, ox: m[i].x * half * m[i].scale, oz: -m[i].y * half * m[i].scale, b: bases ? bases[v] : 0 })
        }
        return points
      }
      const hidden = e => edges[e].tunnel || (edges[e].enclosed && !showIndoor)
      const mode = e => modeOf(heights[e], heights[e + 1])
      const same = (e, s, md) => (edges[e] === s || (edges[e].tunnel === s.tunnel && edges[e].enclosed === s.enclosed && edges[e].width === s.width && edges[e].bridge === s.bridge && edges[e].joined === s.joined)) && mode(e) === md
      let e = a
      while (e < b - 1) {
        const s = edges[e]
        const md = mode(e)
        let last = e
        while (last + 1 < b - 1 && same(last + 1, s, md)) last++
        // edges e..last, vertices e..last+1
        const half = options.half ? options.half(style, halfWidth(style, s, oneway)) : halfWidth(style, s, oneway)
        if (s.tunnel) {
          // Keep the part's original miters at the joins with adjacent stretches.
          if (!lying) tunnels.push({ xs, ys, m: own(), start: e - a, end: last + 1 - a, half, colour, cls })
          counts.tunnels++
          e = last + 1
          continue
        }
        const sunk = s.joined && s.bridge && !style.light && style.group !== 'rail' ? SUNK_M : 0
        if (lying && (md !== 'ground' || s.enclosed)) {
          e = last + 1
          continue
        }
        const points = hidden(e) || (md === 'ground' && !s.enclosed) ? null : pointsOf(e, last + 1, half, sunk)
        if (hidden(e)) {
          counts.enclosed++
        } else if (s.enclosed) {
          counts.stretches++
          strip(bodies, points, colour, cls, q => Math.max(q.y, 0))
        } else if (md === 'ground') {
          counts.stretches++
          // the points are laid out when the stretch is drawn, not kept for the whole layer
          const [from, to] = [e, last + 1]
          const looks = lying && options.widths({ f, style, oneway, edges, heights, first: a, v0, from, to, end: b })
          groundStretches.push({ looks, kind: lying && options.kind(style), key: s.order * 1000 + style.rank, points: options.level || options.only ? null : () => pointsOf(from, to, half, sunk), colour, cls, half, xs, ys, start: e - a, end: last + 1 - a })
        } else if (options.bare) {
          strip(bodies, points, colour, cls)
        } else if (md === 'raised') {
          counts.stretches++
          counts.raised++
          strip(bodies, points, s.bridge ? options.deck ? ranked(options.deck(style)) : options.colour ? colour : bridgeTint(colour) : colour, cls)
          // a deck has an underside; a road or rail ramp stands on sides down to the
          // ground; footways and steps are always thin decks, open below
          const slab = s.bridge || style.light
          const bottom = slab ? q => Math.max(q.y - deckThickness, 0) : () => 0
          wall(bodies, points, 1, bottom, q => q.y, side, cls)
          wall(bodies, points, -1, bottom, q => q.y, side, cls)
          if (slab) strip(bodies, points, concrete, cls, bottom)
          // tracks of a viaduct are separate lines side by side: no parapet between them
          if (s.bridge && style.group !== 'rail') {
            for (const [to, bit] of [[1, 1], [-1, 2]]) {
              if (!(s.joined & 4 * bit)) wall(bodies, points, to, q => q.y, q => q.y + (s.joined & bit ? KERB_M : PARAPET_M), parapet, cls)
            }
          }
          if (s.bridge) candidates.push({ points, xs: xs.slice(e - a, last + 2 - a), ys: ys.slice(e - a, last + 2 - a), deckThickness, half, cls, spacing, rail: style.group === 'rail' })
        } else {
          counts.stretches++
          counts.sunken++
          strip(bodies, points, colour, cls)
          wall(bodies, points, 1, q => Math.min(q.y, 0), () => 0, trench, cls)
          wall(bodies, points, -1, q => Math.min(q.y, 0), () => 0, trench, cls)
          strip(openings, points, [0, 0, 0], cls, () => 0)
          // a portal where the trench meets a tunnel inside the part, or ends below the
          // ground at the part's end (where another line goes on as a tunnel); at a cut end
          // (the neighbouring piece not loaded) only where a span of that vertex alone says
          // a tunnel begins or ends exactly there
          const before = e > a ? edges[e - 1].tunnel : partEnd(layer, f, p, a, 'start')
          const after = last + 1 < b - 1 ? edges[last + 1].tunnel : partEnd(layer, f, p, b - 1, 'end')
          if (before && points[0].y < -0.05) { portal(bodies, points[0], cls, options.portal && ranked(options.portal)); counts.portals++ }
          if (after && points[points.length - 1].y < -0.05) { portal(bodies, points[points.length - 1], cls, options.portal && ranked(options.portal)); counts.portals++ }
        }
        e = last + 1
      }
    }
  }
  // ground ribbons in drawing order: lower levels first, then minor classes first; with
  // terrain (`level`) they are level across and go into their own buffer with pulls
  groundStretches.sort((p, q) => p.key - q.key)
  const ground = newBuffer()
  const level = newBuffer()
  level.pulls = new Grow(Float32Array)
  if (options.level?.cellAt) level.cells = new Grow(Uint32Array)
  if (lying) ground.asides = new Grow(Int16Array)
  if (lying) level.asides = new Grow(Int16Array)
  const runs = []
  for (const g of options.only === 'standing' ? [] : groundStretches) {
    const buffer = options.level ? level : ground
    let run = runs.at(-1)
    if (run?.key !== g.key) runs.push(run = { key: g.key, vertices: [buffer.next, 0], triangles: [buffer.cls.length, 0] })
    if (options.level || lying) {
      const whole = g.start === 0 && g.end === g.xs.length - 1
      const [xs, ys] = whole ? [g.xs, g.ys] : [g.xs.slice(g.start, g.end + 1), g.ys.slice(g.start, g.end + 1)]
      if (lying) {
        const line = options.level ? options.level.line(xs, ys, Math.max(...g.looks.map(look => look.half))) : { xs, ys, vertexAt: xs.map((_, i) => i) }
        counts.faces = (counts.faces || 0) + sharedRibbon(buffer, line, g.looks, g.kind, options.faceKind, g.cls, options.level)
        run.vertices[1] = buffer.next
        run.triangles[1] = buffer.cls.length
        continue
      }
      const line = options.level.line(xs, ys, g.half)
      counts.faces = (counts.faces || 0) + levelRibbon(level, line, g.half, g.colour, g.cls, options.level)
    } else strip(ground, g.points(), g.colour, g.cls, () => 0)
    run.vertices[1] = buffer.next
    run.triangles[1] = buffer.cls.length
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
    candidates,
    // a list for every edge: made only for who asks
    get pieces () { return (pieces ??= stretchPieces(groundStretches, unit)) },
    counts
  }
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
 * Piers under bridge decks: at every multiple of the spacing along each deck stretch from
 * its first vertex, where the deck's underside is above PIER_MIN_M and the point is not on
 * a ribbon on the ground. A pier is 40 % as wide as the deck, at least 2 m. With terrain
 * (`groundAt`), the deck stands on its points' bases and the pier on the ground under it.
 */
export function placePiers (candidates, groundStretches, unit, groundAt = null) {
  return standPiers(candidates, () => stretchPieces(groundStretches, unit), unit, groundAt)
}

function standPiers (candidates, pieces, unit, groundAt) {
  let clearance = null
  const onRibbon = (x, y) => (clearance ??= ribbonClearance(pieces()))(x, y)
  const out = []
  for (const c of candidates) {
    let walked = 0
    let next = c.spacing
    for (let i = 0; i < c.xs.length - 1; i++) {
      const dx = c.xs[i + 1] - c.xs[i]
      const dy = c.ys[i + 1] - c.ys[i]
      const len = Math.hypot(dx, dy)
      while (len > 0 && next <= walked + len) {
        const t = (next - walked) / len
        const x = c.xs[i] + t * dx
        const y = c.ys[i] + t * dy
        const p0 = c.points[i]
        const p1 = c.points[i + 1]
        const underside = p0.y + (p0.b || 0) + t * (p1.y + (p1.b || 0) - p0.y - (p0.b || 0)) - c.deckThickness
        const bottom = groundAt ? groundAt(x, y) : 0
        const height = underside - bottom
        if (height > PIER_MIN_M && !onRibbon(x / unit, y / unit)) {
          out.push({ x, y, angle: Math.atan2(dy, dx), height, bottom, along: c.rail ? 1.2 : 1.5, across: Math.max(2, 0.8 * c.half), cls: c.cls })
        }
        next += c.spacing
      }
      walked += len
    }
  }
  return out
}

/**
 * A test of positions (trees, piers) against drawn ribbons: segments given as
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

/** A flat ribbon along one line (x, y in metres, y north) at a height, into a buffer. */
export function lineRibbon (buffer, xs, ys, half, height, colour) {
  const m = miters(xs, ys)
  const points = xs.map((x, i) => ({ x, z: -ys[i], y: height, ox: m[i].x * half * m[i].scale, oz: -m[i].y * half * m[i].scale }))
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
 * file units: tunnel edges, hidden indoor and covered edges and hidden classes left out.
 * Used to keep trees off roads. `matters` (layer, feature): whether one is wanted at all.
 */
export function ribbonPieces (layer, features, unit, hidden = new Set(), showIndoor = false, matters = null) {
  const out = []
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
        if (s.tunnel || (s.enclosed && !showIndoor)) continue
        out.push([layer.x[v], layer.y[v], layer.x[v + 1], layer.y[v + 1], halfWidth(style, s, oneway) / unit])
      }
    }
  }
  return out
}
