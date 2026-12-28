// Road markings drawn by a rule over the city file, as pure functions tested under Node:
// centre, lane and edge lines along the road from its class, one-way flag and drawn
// width; crosswalks, stop lines and give-way lines at the road points. Nothing of this is
// stored: every reader that follows the rule draws the same markings.
//
// Coordinates: x east and y north in metres; buffers use three.js's (x, up, -y).

import { listOf } from './lists.js'
import { Grow } from './grow.js'
import { STATED, alongLine, stationsOf } from './joints.js'
import { withStreets } from './junctions.js'
import { LANE_M, Lanes, runsOf } from './lanes.js'
import { segmentStyle, edgeStates, vertexHeights, halfWidth, miters } from './segments.js'

// Starting values, revisited from the pictures.
export const MARKING_STYLE = {
  laneWidth: 3.25, // m, the width one lane takes
  centreMin: LANE_M.two, // m, the narrowest two-way road with a centre line
  line: 0.15, // m, width of a line along the road
  dash: LANE_M.period / 2, // m, dash and gap of a dashed line
  gap: LANE_M.period / 2,
  edgeInset: 0.25, // m, from the road's edge to the middle of its edge line
  crosswalk: 4, // m, along the road
  stripe: 0.45, // m, a crosswalk stripe and the gap between stripes
  stripeGap: 0.45,
  bar: 0.3, // m, a crosswalk's side bar
  stop: 0.45, // m, a stop or give-way line
  giveWayDash: 0.6, // m, dash and gap of a give-way line
  reach: 1, // m, beyond a road's half width where a road point still finds it
  lift: 0.03, // m, deck markings above the deck top
  shade: 0.55 // markings are the road's colour darkened by this factor
}

export const MARKED_CLASSES = new Set(['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'residential', 'unclassified'])
const SOLID_CENTRE = new Set(['trunk', 'primary', 'secondary'])
const EDGE_LINES = new Set(['motorway', 'trunk', 'primary'])
const CROSSING = 1
const STOP = 2
const GIVE_WAY = 3

/** Lanes in each direction of a two-way road, or in all of a one-way one. */
export function laneCount (width, oneway) {
  const span = oneway ? width : width / 2
  return Math.max(1, Math.floor(span / MARKING_STYLE.laneWidth + 1e-9))
}

/**
 * The lines along a stretch: [{ offset, dashed }] with the offset in metres to the left of
 * the centre line (negative to the right).
 */
export function lineOffsets (name, width, oneway) {
  const out = []
  const half = width / 2
  if (oneway) {
    const n = laneCount(width, true)
    for (let k = 1; k < n; k++) out.push({ offset: -half + k * width / n, dashed: true })
  } else {
    const n = laneCount(width, false)
    if (width + 1e-9 >= MARKING_STYLE.centreMin) out.push({ offset: 0, dashed: !SOLID_CENTRE.has(name) })
    for (let k = 1; k < n; k++) {
      out.push({ offset: k * half / n, dashed: true })
      out.push({ offset: -k * half / n, dashed: true })
    }
  }
  if (EDGE_LINES.has(name)) {
    out.push({ offset: half - MARKING_STYLE.edgeInset, dashed: false })
    out.push({ offset: -(half - MARKING_STYLE.edgeInset), dashed: false })
  }
  return out
}

// A buffer; with `pulls`, every vertex also carries its pull toward the camera (metres),
// for markings on level roads (change 21).
function newBuffer (pulls = false) {
  const buffer = { positions: new Grow(Float32Array), colours: new Grow(Uint8Array), index: new Grow(Uint32Array), next: 0 }
  if (pulls) buffer.pulls = new Grow(Float32Array)
  return buffer
}

function pack (buffer) {
  const triangles = buffer.index.length / 3
  const out = { positions: buffer.positions.take(), colours: buffer.colours.take(), index: buffer.index.take(), triangles }
  if (buffer.pulls) out.pulls = buffer.pulls.take()
  return out
}

// A quadrilateral [[x, y, z] x 4] in order around it, all its corners with one pull.
function quad (buffer, corners, colour, pull = 0) {
  const base = buffer.next
  for (const [x, y, z] of corners) {
    buffer.positions.push3(x, z, -y)
    buffer.colours.push3(colour[0], colour[1], colour[2])
    if (buffer.pulls) buffer.pulls.push(pull)
    buffer.next++
  }
  buffer.index.push3(base, base + 1, base + 2)
  buffer.index.push3(base, base + 2, base + 3)
}

// A line of a width along points [{ x, y, z, pull? }].
function band (buffer, points, width, colour) {
  if (points.length < 2) return
  const m = miters(points.map(p => p.x), points.map(p => p.y))
  const base = buffer.next
  for (let i = 0; i < points.length; i++) {
    const ox = m[i].x * m[i].scale * width / 2
    const oy = m[i].y * m[i].scale * width / 2
    buffer.positions.push3(points[i].x + ox, points[i].z, -(points[i].y + oy))
    buffer.positions.push3(points[i].x - ox, points[i].z, -(points[i].y - oy))
    buffer.colours.push3(colour[0], colour[1], colour[2])
    buffer.colours.push3(colour[0], colour[1], colour[2])
    if (buffer.pulls) buffer.pulls.push2(points[i].pull || 0, points[i].pull || 0)
    buffer.next += 2
  }
  for (let i = 0; i < points.length - 1; i++) {
    const a = base + 2 * i
    buffer.index.push3(a, a + 1, a + 2)
    buffer.index.push3(a + 1, a + 3, a + 2)
  }
}

/** The polyline moved sideways by `offset` metres (to the left), each point by its miter. `before` and
 * `after`: a point the line comes from and goes on to, where another line continues it. */
export function offsetLine (points, offset, before = null, after = null) {
  const all = [...(before ? [before] : []), ...points, ...(after ? [after] : [])]
  const m = miters(all.map(p => p.x), all.map(p => p.y)).slice(before ? 1 : 0)
  return points.map((p, i) => ({ x: p.x + m[i].x * m[i].scale * offset, y: p.y + m[i].y * m[i].scale * offset, z: p.z, pull: p.pull }))
}

// The value of an optional field between two points.
const between = (a, b, t) => (a === undefined ? undefined : a + t * (b - a))

/** The running length of a polyline at each of its points, from `start`. */
export function runningLength (points, start = 0) {
  const out = [start]
  for (let i = 0; i < points.length - 1; i++) out.push(out[i] + Math.hypot(points[i + 1].x - points[i].x, points[i + 1].y - points[i].y))
  return out
}

/**
 * The dashes of a polyline: pieces `dash` long every `dash + gap`, counted along `along`
 * (metres at each point; by default the polyline's own running length from 0), so that a
 * line beside another takes its dash ends at the same fractions of the same edges, and a
 * line whose count starts past 0 begins inside a dash or a gap.
 */
export function dashes (points, dash, gap, along = null) {
  const at = along || runningLength(points)
  const period = dash + gap
  const out = []
  const k = Math.floor(at[0] / period)
  let drawing = at[0] - k * period < dash
  let next = k * period + (drawing ? dash : period) // where the current dash or gap ends
  let piece = drawing ? [points[0]] : null
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i]
    const b = points[i + 1]
    const length = at[i + 1] - at[i]
    while (next <= at[i + 1]) {
      const t = length > 0 ? (next - at[i]) / length : 0
      const p = { x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y), z: a.z + t * (b.z - a.z), pull: between(a.pull, b.pull, t) }
      if (drawing) {
        piece.push(p)
        if (piece.length >= 2) out.push(piece)
        piece = null
        next += gap
      } else {
        piece = [p]
        next += dash
      }
      drawing = !drawing
    }
    if (drawing && piece) piece.push(b)
  }
  if (drawing && piece && piece.length >= 2) out.push(piece)
  return out
}

function darker (colour) {
  return colour.map(c => Math.round(c * MARKING_STYLE.shade))
}

/**
 * The distance in metres of every vertex of a feature along its line from its first
 * vertex, parts in order with nothing between them; a line that begins at a cut end (its
 * neighbouring piece not loaded) counts from its `piece_start_dm`.
 */
export function lineLengths (layer, f, unit) {
  const first = layer.partOffsets[f]
  const pieceStart = layer.columns.piece_start_dm ? listOf(layer.columns.piece_start_dm, f) : null
  const start = layer.cutStart && layer.cutStart[first] && pieceStart !== null && pieceStart !== undefined ? pieceStart / 10 : 0
  const out = []
  let total = start
  for (let p = first; p < layer.partOffsets[f + 1]; p++) {
    const a = layer.vertexOffsets[p]
    const b = layer.vertexOffsets[p + 1]
    for (let v = a; v < b; v++) {
      if (v > a) total += Math.hypot(layer.x[v] - layer.x[v - 1], layer.y[v] - layer.y[v - 1]) * unit
      out.push(total)
    }
  }
  return out
}

/**
 * The marked stretches of a segment layer: pieces of one road with the same width and the
 * same place (on the ground, or raised or sunken), outside tunnels, indoor and enclosed
 * stretches, of the marked classes. Each: { name, oneway, half, ground, colour, points }
 * with points { x, y, z } in metres, z the height above the ground (with `base`, plus the
 * base of every vertex). With `level` (as for the ribbons, segments.js), a stretch on the
 * ground follows its level line: its points are the line's, z its height and `pull` its
 * pull, and the stretch is marked `level`. With `joints` (joints.js) a stretch ends where its road is cut
 * at the edge of another, and has a point `before` or `after` it where another line continues it.
 */
export function markedStretches (layer, unit, base = null, level = null, joints = null) {
  const out = []
  for (let f = 0; f < layer.featureCount; f++) {
    if (layer.kind[f] !== 1) continue
    const style = segmentStyle(layer.kind[f], layer.columns.class ? layer.columns.class[f] : 0)
    if (!MARKED_CLASSES.has(style.name)) continue
    const oneway = Boolean(layer.columns.oneway && layer.columns.oneway[f])
    const edges = edgeStates(layer, f)
    const heights = vertexHeights(layer, f)
    let bases = null // worked out for the first stretch that is not level on the ground
    const v0 = layer.vertexOffsets[layer.partOffsets[f]]
    const along = lineLengths(layer, f, unit)
    for (let p = layer.partOffsets[f]; p < layer.partOffsets[f + 1]; p++) {
      const a = layer.vertexOffsets[p] - v0
      const b = layer.vertexOffsets[p + 1] - v0
      let current = null
      for (let e = a; e < b - 1; e++) {
        const s = edges[e]
        if (s.tunnel || s.enclosed) { current = null; continue }
        const ground = Math.abs(heights[e]) < 1e-6 && Math.abs(heights[e + 1]) < 1e-6
        const half = halfWidth(style, s, oneway)
        if (base && !(level && ground)) bases ??= base(f)
        const point = v => ({ x: layer.x[v0 + v] * unit, y: layer.y[v0 + v] * unit, z: heights[v] + (bases ? bases[v] : 0) })
        if (!current || current.half !== half || current.ground !== ground) {
          current = { f, name: style.name, oneway, half, ground, colour: darker(style.colour), points: [point(e)], start: along[e] }
          out.push(current)
        }
        current.points.push(point(e + 1))
        if (joints && e === a && !layer.cutStart?.[p]) current.cuts = [joints.cut(v0 + a, 1), null]
        if (joints && e === b - 2 && !layer.cutEnd?.[p]) current.cuts = [current.cuts?.[0], joints.cut(v0 + b - 1, -1)]
      }
    }
  }
  for (const s of out) if (s.cuts) cutStretch(s)
  if (level) {
    for (const s of out) {
      if (!s.ground) continue
      const line = level.line(s.points.map(p => p.x), s.points.map(p => p.y), s.half, s.cuts?.map(cut => cut?.rest && { at: cut.rest }))
      s.points = line.xs.map((x, i) => ({ x, y: line.ys[i], z: line.hs[i], pull: line.pulls[i] }))
      s.level = true
    }
  }
  return out
}

// A stretch cut at its ends as its road is.
function cutStretch (s) {
  const [start, end] = s.cuts.map(cut => (cut?.looks ? cut : null))
  const beyond = (cut, p) => (cut?.on ? { x: p.x + cut.on[0], y: p.y + cut.on[1] } : null)
  s.before = beyond(start, s.points[0])
  s.after = beyond(end, s.points[s.points.length - 1])
  const along = runningLength(s.points)
  const at = cut => (cut?.from ? { from: cut.from, clear: cut.from } : null)
  if (!at(start) && !at(end)) return
  const keys = ['x', 'y', 'z']
  s.points = alongLine(along, stationsOf(along, at(start), at(end)), (k, t) => Object.fromEntries(keys.map(key => [key, between(s.points[k][key], s.points[k + 1][key], t)])))
  s.start += start?.from ?? 0
}

/** Where the lines of a road run (lanes.js), as a function of a feature: between the junctions that have a surface of their own, in
 * metres from its first vertex; null of one that has none, whose lines are counted from there. */
function lanesOf (layer, unit, { table }) {
  const lanes = new Lanes(layer, unit, withStreets(layer, table, unit), STATED)
  return f => {
    const along = lineLengths(layer, f, unit)
    const gaps = lanes.gaps(f, along)
    return gaps.length ? runsOf(gaps, along[along.length - 1]) : null
  }
}

// The parts of a line, whose points lie `along` metres from its first vertex, on which it is drawn: `along` then as its dashes are
// counted, a dash from 0 on.
function drawn (line, along, runs) {
  if (!runs) return [{ line, along }]
  const end = along[along.length - 1]
  const { dash, gap } = MARKING_STYLE
  return runs.filter(run => run.middle !== null).map(run => [Math.max(run.from, along[0]), Math.min(run.to, end), run.middle]).filter(([a, b]) => b - a > 0.5).map(([a, b, middle]) => {
    // so that a dash has its middle there
    const by = dash / 2 - middle + (dash + gap) * Math.ceil((middle - dash / 2) / (dash + gap))
    const at = s => {
      const next = along.findIndex(v => v > s)
      const k = next < 0 ? along.length - 2 : Math.max(0, next - 1)
      const t = Math.max(0, Math.min(1, (s - along[k]) / (along[k + 1] - along[k] || 1)))
      return Object.fromEntries(Object.keys(line[k]).map(key => [key, between(line[k][key], line[k + 1][key], t)]))
    }
    const inner = along.map((s, k) => k).filter(k => along[k] > a + 1e-6 && along[k] < b - 1e-6)
    return { line: [at(a), ...inner.map(k => line[k]), at(b)], along: [a, ...inner.map(k => along[k]), b].map(s => s + by) }
  })
}

/** The lines along every marked stretch, into the ground or deck buffer; `lanes` (feature): the runs of its lines. */
function linesAlong (stretches, ground, decks, lanes = null) {
  let lines = 0
  let runs = null
  for (const s of stretches) {
    const buffer = s.ground ? ground : decks
    // on the ground at 0 (cut to the terrain later), on a level road at its height, on a
    // deck lifted above it
    const points = s.level ? s.points : s.ground ? s.points.map(p => ({ ...p, z: 0 })) : s.points.map(p => ({ ...p, z: p.z + MARKING_STYLE.lift }))
    // dashes counted along the centre line from the line's first vertex, the same places
    // on every line beside it
    const along = runningLength(points, s.start || 0)
    if (lanes && s.ground && runs?.f !== s.f) runs = { f: s.f, list: lanes(s.f) }
    for (const { offset, dashed } of lineOffsets(s.name, 2 * s.half, s.oneway)) {
      const whole = offsetLine(points, offset, s.before, s.after)
      for (const part of drawn(whole, along, s.ground && runs ? runs.list : null)) {
        const pieces = dashed ? dashes(part.line, MARKING_STYLE.dash, MARKING_STYLE.gap, part.along) : [part.line]
        for (const piece of pieces) band(buffer, piece, MARKING_STYLE.line, s.colour)
      }
      lines++
    }
  }
  return lines
}

/**
 * A finder of the marked stretch under a point: the nearest centre line within its half
 * width plus the reach. Returns { stretch, x, y, z, dx, dy } (the foot on the line, its
 * height, the line's unit direction) or null.
 */
export function stretchFinder (stretches, cell = 100) {
  const grid = new Map()
  stretches.forEach((s, k) => {
    for (let i = 0; i < s.points.length - 1; i++) {
      const a = s.points[i]
      const b = s.points[i + 1]
      const r = s.half + MARKING_STYLE.reach
      for (let gx = Math.floor((Math.min(a.x, b.x) - r) / cell); gx <= Math.floor((Math.max(a.x, b.x) + r) / cell); gx++) {
        for (let gy = Math.floor((Math.min(a.y, b.y) - r) / cell); gy <= Math.floor((Math.max(a.y, b.y) + r) / cell); gy++) {
          const key = gx * 1000003 + gy
          if (!grid.has(key)) grid.set(key, [])
          grid.get(key).push([k, i])
        }
      }
    }
  })
  return (x, y) => {
    let best = null
    for (const [k, i] of grid.get(Math.floor(x / cell) * 1000003 + Math.floor(y / cell)) || []) {
      const s = stretches[k]
      const a = s.points[i]
      const b = s.points[i + 1]
      const dx = b.x - a.x
      const dy = b.y - a.y
      const len2 = dx * dx + dy * dy
      if (len2 === 0) continue
      const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / len2))
      const fx = a.x + t * dx
      const fy = a.y + t * dy
      const d = Math.hypot(x - fx, y - fy)
      if (d > s.half + MARKING_STYLE.reach) continue
      if (!best || d < best.d) {
        const len = Math.sqrt(len2)
        best = { d, stretch: s, x: fx, y: fy, z: a.z + t * (b.z - a.z), pull: between(a.pull, b.pull, t), dx: dx / len, dy: dy / len }
      }
    }
    return best
  }
}

// A rectangle centred at (cx, cy) with half extents `along` the road and `across` it.
function rectangle (buffer, at, along, across, z, cx, cy, colour) {
  const { dx, dy } = at
  const nx = -dy
  const ny = dx
  const corner = (sa, sc) => [cx + sa * along * dx + sc * across * nx, cy + sa * along * dy + sc * across * ny, z]
  quad(buffer, [corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)], colour, at.pull || 0)
}

// Pieces of a bar across the road: [from, to] offsets across, solid or dashed.
function across (width, dash) {
  if (!dash) return [[-width / 2, width / 2]]
  const out = []
  for (let t = -width / 2; t < width / 2 - 1e-9; t += 2 * dash) out.push([t, Math.min(t + dash, width / 2)])
  return out
}

/** The markings at the road points: crosswalks by their marking, stop and give-way lines. */
function atPoints (points, unit, find, ground, decks) {
  const counts = { crosswalks: 0, stopLines: 0, giveWayLines: 0, notOnARoad: 0 }
  if (!points) return counts
  const S = MARKING_STYLE
  for (let f = 0; f < points.featureCount; f++) {
    const kind = points.kind[f]
    const marking = points.columns.marking ? points.columns.marking[f] : 0
    const drawn = (kind === CROSSING && marking >= 2 && marking <= 8) || kind === STOP || kind === GIVE_WAY
    if (!drawn) continue
    const v = points.vertexOffsets[points.partOffsets[f]]
    const at = find(points.x[v] * unit, points.y[v] * unit)
    if (!at) { counts.notOnARoad++; continue }
    const s = at.stretch
    const buffer = s.ground ? ground : decks
    const z = s.level ? at.z : s.ground ? 0 : at.z + S.lift
    const width = 2 * s.half
    const colour = s.colour
    const piece = ([from, to], along, centreAlong = 0) => {
      const mid = (from + to) / 2
      const cx = at.x + centreAlong * at.dx - at.dy * mid
      const cy = at.y + centreAlong * at.dy + at.dx * mid
      rectangle(buffer, at, along, (to - from) / 2, z, cx, cy, colour)
    }
    if (kind === STOP || kind === GIVE_WAY) {
      for (const p of across(width, kind === GIVE_WAY ? S.giveWayDash : 0)) piece(p, S.stop / 2)
      if (kind === STOP) counts.stopLines++
      else counts.giveWayLines++
      continue
    }
    counts.crosswalks++
    const half = S.crosswalk / 2
    if (marking === 8) { piece([-width / 2, width / 2], half); continue } // surface
    if (marking <= 4) {
      // stripes along the road, repeated across it
      for (let t = -width / 2; t + S.stripe <= width / 2 + 1e-9; t += S.stripe + S.stripeGap) piece([t, t + S.stripe], half)
    }
    if (marking >= 4) {
      // a bar along each side of the crossing, solid, dashed or dotted
      const dash = marking === 6 ? 1 : marking === 7 ? S.bar : 0
      for (const side of [-1, 1]) {
        for (const p of across(width, dash)) piece(p, S.bar / 2, side * (half - S.bar / 2))
      }
    }
  }
  return counts
}

/**
 * The markings of a city: { ground, decks, counts }, two packed buffers ({ positions,
 * colours, index, triangles }), ground markings at height 0 and deck markings on their
 * decks. `base`, with terrain, gives the base of every vertex of a segment (as for the
 * road bodies); `level`, with terrain, puts ground markings on the level roads (as for
 * the ribbons, segments.js), with a pull per vertex in `ground.pulls`; `joints` cuts them where
 * the roads are cut, and ends them before the junctions that have a surface of their own.
 */
export function markingGeometry (segments, points, unit, base = null, level = null, joints = null) {
  const stretches = markedStretches(segments, unit, base, level, joints)
  const ground = newBuffer(Boolean(level))
  const decks = newBuffer()
  const lines = linesAlong(stretches, ground, decks, joints?.table ? lanesOf(segments, unit, joints) : null)
  const counts = atPoints(points, unit, stretchFinder(stretches), ground, decks)
  return { ground: pack(ground), decks: pack(decks), counts: { stretches: stretches.length, lines, ...counts } }
}
