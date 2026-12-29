// A crossing up on a bridge. The data have a line for every lane, walk and track of it, and the strips drawn along
// them lie over one another or leave holes between one another with a railing round each. What is built there is one slab with a
// railing along its outer edge. So around the junctions on decks the roads are drawn as one surface (deck-plate.js) in place
// of their pieces: here is told which pieces those are, what lies on it, and where the railings of other decks are open since
// one of them, the surface or its floor goes on there. It is worked out for the whole map at once, for the parts that draw
// it hold only their own lines and those they meet. Used by prepare.js; the GLB export does the same (deck_floor.rs,
// deck_plate.rs).
import { PLATE, Plate, pieceAt } from './deck-plate.js'
import { Grow } from './grow.js'
import { withoutStubs } from './joints.js'
import { lengthOf } from './lists.js'
import { deckJunctions } from './junctions.js'
import { IN_STREETS, RAIL_M, SUNK_M, WALK_M, edgeStates, segmentStyle, vertexHeights } from './segments.js'

const CELL_M = 0.5
const NEAR_M = 30 // from a junction it is looked at so far
const LEVEL_M = 2.5 // a deck that lies farther above or below a junction is another storey
const STEP_M = 1 // and one that lies so much higher than its neighbour is no part of one floor with it
const BEYOND_M = 0.75 // so far beyond an edge it is looked what lies there: no cell whose middle is in the deck itself
const SQUARE_M = 128
const [WALK, ROAD] = [1, 2]

/**
 * The floors of a layer: { parts, sides, spans, plates, hidden, drapes }. `spans`: [from, to] in metres along the part `parts[n]`
 * where its edge on the side `sides[n]`, 0 the left, has no railing. `plates`: the surfaces, [{ owner: the feature it is drawn with, paved: whether it
 * is floor between walks, places: x, y, h, index, lines: [{ at: numbers
 * of places, bare: per edge whether a side and a railing stand there }] }], `hidden`: { parts, spans } of the stretches that are not drawn, and
 * `drapes`: [{ part, places: along it, and the height of its left and right edge }] of the walks that lie on a surface.
 * `table`: with `decks` (`withStreets`), `baseOf(f)`: the ground under a line.
 */
export function deckFloors (layer, unit, table, looks, baseOf = null) {
  const [parts, sides, spans] = [Uint32Array, Uint8Array, Float32Array].map(kind => new Grow(kind))
  const plates = []
  const drapes = []
  const hidden = new Map()
  const done = () => {
    const gone = [...hidden].sort((p, q) => p[0] - q[0]).flatMap(([p, list]) => list.map(span => [p, ...span]))
    return {
      parts: parts.take(), sides: sides.take(), spans: spans.take(), plates, drapes,
      hidden: { parts: Uint32Array.from(gone, g => g[0]), spans: Float32Array.from(gone.flatMap(g => [g[1], g[2]])) }
    }
  }
  const { surfaceOf } = deckJunctions(layer, unit, table, looks)
  const { starts, vertices, along, features } = table
  const facts = new Map()
  const factOf = f => {
    if (!facts.has(f)) {
      const base = baseOf?.(f)
      facts.set(f, { v0: layer.vertexOffsets[layer.partOffsets[f]], z: vertexHeights(layer, f).map((h, v) => h + (base ? base[v] : 0)), states: edgeStates(layer, f), style: segmentStyle(layer.kind[f], layer.columns.class ? layer.columns.class[f] : 0), oneway: Boolean(layer.columns.oneway?.[f]) })
    }
    return facts.get(f)
  }
  // the junctions, those near one another together
  const middles = []
  for (let k = 0; k + 1 < starts.length; k++) {
    if (!table.decks[k] || !surfaceOf(k)) continue
    const m = starts[k]
    const { v0, z } = factOf(features[m])
    const v = vertices[m]
    const t = along[m]
    const mid = list => (t ? list[v] + t * (list[v + 1] - list[v]) : list[v])
    middles.push({ k, x: mid(layer.x) * unit, y: mid(layer.y) * unit, h: t ? z[v - v0] + t * (z[v + 1 - v0] - z[v - v0]) : z[v - v0], f: features[m], group: middles.length })
  }
  if (!middles.length) return done()
  const root = k => { while (middles[k].group !== k) k = middles[k].group; return k }
  for (let i = 0; i < middles.length; i++) {
    for (let j = i + 1; j < middles.length; j++) {
      const p = middles[i]
      const q = middles[j]
      if (Math.hypot(p.x - q.x, p.y - q.y) > NEAR_M || Math.abs(p.h - q.h) > LEVEL_M) continue
      const a = root(i)
      const b = root(j)
      middles[Math.max(a, b)].group = Math.min(a, b)
    }
  }
  const groups = new Map()
  middles.forEach((middle, k) => { const r = root(k); if (!groups.has(r)) groups.set(r, []); groups.get(r).push(middle) })
  const grids = [...groups.values()].map(own => new Grid(own))
  // the edges of decks near them, looked for by the squares the grids reach into
  const squares = new Map()
  const square = v => Math.floor(v / SQUARE_M)
  for (const grid of grids) {
    for (let i = square(grid.x0); i <= square(grid.x1); i++) {
      for (let j = square(grid.y0); j <= square(grid.y1); j++) {
        const key = i * 1000003 + j
        if (!squares.has(key)) squares.set(key, new Set())
        squares.get(key).add(grid)
      }
    }
  }
  const nearby = (px, py, qx, qy) => {
    const i0 = square(Math.min(px, qx))
    const i1 = square(Math.max(px, qx))
    const j0 = square(Math.min(py, qy))
    const j1 = square(Math.max(py, qy))
    if (i0 === i1 && j0 === j1) return squares.get(i0 * 1000003 + j0)
    const out = new Set()
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) squares.get(i * 1000003 + j)?.forEach(grid => out.add(grid))
    return out
  }
  for (let f = 0; f < layer.featureCount; f++) {
    for (let p = layer.partOffsets[f]; p < layer.partOffsets[f + 1]; p++) {
      const a = layer.vertexOffsets[p]
      const b = layer.vertexOffsets[p + 1] - 1
      for (let v = a; v < b; v++) {
        const px = layer.x[v] * unit
        const py = layer.y[v] * unit
        const qx = layer.x[v + 1] * unit
        const qy = layer.y[v + 1] * unit
        const some = nearby(px, py, qx, qy)
        if (!some?.size) continue
        for (const grid of grids) {
          if (!some.has(grid) || Math.max(px, qx) < grid.x0 || Math.min(px, qx) > grid.x1 || Math.max(py, qy) < grid.y0 || Math.min(py, qy) > grid.y1) continue
          const { v0, z, states, style, oneway } = factOf(f)
          const state = states[v - v0]
          if (state.tunnel || state.enclosed) continue
          const rail = style.group === 'rail'
          const edge = { f, p, v, px, py, qx, qy, ha: z[v - v0], hb: z[v + 1 - v0], half: looks[0].half(style, state, oneway), light: style.light, rail, more: (style.light ? WALK_M : 0) - (state.joined && !style.light && !rail ? SUNK_M : 0), over: IN_STREETS.has(style.name) ? RAIL_M : 0 }
          if (grid.level(edge)) (state.bridge ? grid.edges : grid.ground).push(edge)
        }
      }
    }
  }
  const open = new Map() // of a part the stretches of either side
  const lines = new Lines(layer, unit, table, factOf, (style, state, oneway) => looks[0].half(style, state, oneway), new Set(grids.flatMap(grid => [...grid.edges, ...grid.ground].map(edge => edge.p))))
  for (const grid of grids) {
    grid.surface(lines, surfaceOf, { plates, drapes, hidden })
    grid.decks()
    grid.outline?.()
    grid.beyond(layer, unit, (p, side, span) => {
      if (!open.has(p)) open.set(p, [[], []])
      open.get(p)[side].push(span)
    })
  }
  for (const { plate } of grids) plate?.letGo()
  for (const [p, both] of [...open].sort((p, q) => p[0] - q[0])) {
    both.forEach((list, side) => {
      for (const [from, to] of withoutStubs(list)) {
        parts.push(p)
        sides.push(side)
        spans.push2(from, to)
      }
    })
  }
  return done()
}

/** Where the railings of a part are open for the floors, as `within` of joints.js has it: { left, right }. */
export function openFor (floors, p) {
  const out = { left: [], right: [] }
  const { parts, sides, spans } = floors
  let a = 0
  let b = parts.length
  while (a < b) { const m = (a + b) >> 1; if (parts[m] < p) a = m + 1; else b = m }
  for (; parts[a] === p; a++) out[sides[a] ? 'right' : 'left'].push([spans[2 * a], spans[2 * a + 1]])
  return out
}

/** Which stretches [from, to] of a part are not drawn, a surface lying in their place. */
export function hiddenOf ({ hidden: { parts, spans } }, p) {
  const out = []
  let a = 0
  let b = parts.length
  while (a < b) { const m = (a + b) >> 1; if (parts[m] < p) a = m + 1; else b = m }
  for (; parts[a] === p; a++) out.push([spans[2 * a], spans[2 * a + 1]])
  return out
}

/** The floors of the features from..to of a layer, whose parts lie there `by` farther back. */
export function floorsOf (floors, layer, from, to) {
  const first = layer.partOffsets[from]
  const last = layer.partOffsets[to]
  const mine = p => p >= first && p < last
  const gone = Array.from(floors.hidden.parts.keys()).filter(n => mine(floors.hidden.parts[n]))
  const more = {
    plates: floors.plates.filter(({ owner }) => owner >= from && owner < to).map(plate => ({ ...plate, owner: plate.owner - from })),
    drapes: floors.drapes.filter(({ part }) => mine(part)).map(drape => ({ ...drape, part: drape.part - first })),
    hidden: { parts: Uint32Array.from(gone, n => floors.hidden.parts[n] - first), spans: Float32Array.from(gone.flatMap(n => [floors.hidden.spans[2 * n], floors.hidden.spans[2 * n + 1]])) }
  }
  const own = Array.from(floors.parts.keys()).filter(n => floors.parts[n] >= first && floors.parts[n] < last)
  const out = { parts: Uint32Array.from(own, n => floors.parts[n] - first), sides: Uint8Array.from(own, n => floors.sides[n]), spans: Float32Array.from(own.flatMap(n => [floors.spans[2 * n], floors.spans[2 * n + 1]])) }
  return { ...out, ...more }
}

// The lines of some parts by the way along them, and where streets join on them.
class Lines {
  constructor (layer, unit, { starts, vertices, along, parts, features }, factOf, halfOf, wanted) {
    Object.assign(this, { layer, unit, factOf, halfOf, parts, features, held: new Map(), joins: new Map(), of: new Map() })
    const { x, y } = layer
    for (let k = 0; k + 1 < starts.length; k++) {
      for (let m = starts[k]; m < starts[k + 1]; m++) {
        if (!wanted.has(parts[m])) continue
        const v = vertices[m]
        const s = this.line(parts[m], features[m]).way[v - layer.vertexOffsets[parts[m]]] + (along[m] ? along[m] * Math.hypot(x[v + 1] - x[v], y[v + 1] - y[v]) * unit : 0)
        if (!this.of.has(parts[m])) this.of.set(parts[m], [])
        this.of.get(parts[m]).push({ s, k })
        if (!this.line(parts[m]).road) continue
        if (!this.joins.has(k)) this.joins.set(k, [])
        this.joins.get(k).push({ m, p: parts[m], s })
      }
    }
  }

  line (p, f) {
    if (!this.held.has(p)) {
      const { layer, unit } = this
      const { v0, z, states, style, oneway } = this.factOf(f)
      const a = layer.vertexOffsets[p]
      const b = layer.vertexOffsets[p + 1]
      const at = Array.from({ length: b - a }, (_, i) => [layer.x[a + i] * unit, layer.y[a + i] * unit])
      const way = [0]
      for (let i = 1; i < at.length; i++) way.push(way[i - 1] + Math.hypot(at[i][0] - at[i - 1][0], at[i][1] - at[i - 1][1]))
      const own = i => states[a - v0 + i]
      const road = !style.light && style.group !== 'rail'
      const sunk = i => (own(i).joined && road ? SUNK_M : 0)
      this.held.set(p, { f, p, at, way, road, light: style.light, z: at.map((_, i) => z[a - v0 + i]), more: at.slice(1).map((_, i) => (style.light ? WALK_M : 0) - sunk(i)), half: at.slice(1).map((_, i) => this.halfOf(style, own(i), oneway)), deck: at.slice(1).map((_, i) => own(i).bridge && !own(i).tunnel && !own(i).enclosed) })
    }
    return this.held.get(p)
  }

  // The edge of a line so far along it, looking ahead or back.
  edge ({ way }, s, dir) {
    let i = 0
    while (i + 2 < way.length && (dir > 0 ? way[i + 1] <= s + 0.01 : way[i + 1] < s - 0.01)) i++
    return i
  }

  // How far the deck goes on from there that way, or null where there is none.
  deckEnd (line, s, dir) {
    const { way, deck } = line
    if (dir > 0 ? s >= way.at(-1) - 0.01 : s <= 0.01) return null
    let i = this.edge(line, s, dir)
    if (!deck[i]) return null
    while (i + dir >= 0 && i + dir < deck.length && deck[i + dir]) i += dir
    return way[dir > 0 ? i + 1 : i]
  }

  // Past the last vertex near a place at which a line turns, as far as its edges lie slanted there, or the place itself.
  bend ({ at, way, half }, s, dir) {
    let out = s
    for (let i = 1; i + 1 < way.length; i++) {
      if ((way[i] - s) * dir < 0 || Math.abs(way[i] - s) > 5) continue
      const [[ax, ay], [bx, by], [cx, cy]] = [at[i - 1], at[i], at[i + 1]]
      const turn = Math.abs((bx - ax) * (cy - by) - (by - ay) * (cx - bx)) / ((way[i] - way[i - 1]) * (way[i + 1] - way[i]) || 1)
      const past = way[i] + dir * (Math.max(half[i - 1], half[i]) * turn / 2 + 0.3)
      if (turn > 0.17 && (past - out) * dir > 0) out = Math.max(0, Math.min(way.at(-1), past))
    }
    return out
  }

  place ({ at, way }, s) {
    const i = this.edge({ way }, s, 1)
    const t = (s - way[i]) / (way[i + 1] - way[i] || 1)
    return [at[i][0] + t * (at[i + 1][0] - at[i][0]), at[i][1] + t * (at[i + 1][1] - at[i][1])]
  }

  // A stretch of a line as pieces (deck-plate.js).
  pieces (line, from, to) {
    const { at, way, half, z, more } = line
    const out = []
    for (let i = 0; i < half.length; i++) {
      const a = Math.max(from, way[i])
      const b = Math.min(to, way[i + 1])
      if (b - a < 1e-6) continue
      const mid = (s, p, q) => p + (s - way[i]) / (way[i + 1] - way[i]) * (q - p)
      const [[px, py], [qx, qy]] = [at[i], at[i + 1]]
      out.push({ ax: mid(a, px, qx), ay: mid(a, py, qy), bx: mid(b, px, qx), by: mid(b, py, qy), half: half[i], ha: mid(a, z[i], z[i + 1]) + more[i], hb: mid(b, z[i], z[i + 1]) + more[i] })
    }
    return out
  }

  // Whether an edge of a road lies in one of some pieces so far along it.
  within (line, s, pieces) {
    const [x, y] = this.place(line, s)
    const i = this.edge(line, s, 1)
    const long = line.way[i + 1] - line.way[i] || 1
    const nx = -(line.at[i + 1][1] - line.at[i][1]) / long * line.half[i]
    const ny = (line.at[i + 1][0] - line.at[i][0]) / long * line.half[i]
    return [1, -1].some(to => pieces.some(piece => pieceAt(piece, x + to * nx, y + to * ny)[0] < 0))
  }
}

// The stretches of a list as few as they are, with what lies between two of them where it is shorter than `least`.
function together (list, least) {
  const out = []
  for (const [a, b] of list.sort((p, q) => p[0] - q[0])) {
    if (out.length && a - out.at(-1)[1] < least) out.at(-1)[1] = Math.max(out.at(-1)[1], b)
    else out.push([a, b])
  }
  return out
}

// The cells around some junctions: what lies on each, and how high its top is.
class Grid {
  constructor (middles) {
    this.middles = middles
    this.edges = []
    this.ground = []
    this.gone = new Map() // of a part the stretches that are not drawn
    const low = key => Math.floor((Math.min(...middles.map(m => m[key])) - NEAR_M) / CELL_M) - 1
    const high = key => Math.ceil((Math.max(...middles.map(m => m[key])) + NEAR_M) / CELL_M) + 1
    Object.assign(this, { i0: low('x'), j0: low('y') })
    this.wide = high('x') - this.i0
    this.tall = high('y') - this.j0
    Object.assign(this, { x0: this.i0 * CELL_M, y0: this.j0 * CELL_M, x1: (this.i0 + this.wide) * CELL_M, y1: (this.j0 + this.tall) * CELL_M })
  }

  // Whether an edge lies near a junction at its height.
  level ({ px, py, qx, qy, ha, hb, half }) {
    const dx = qx - px
    const dy = qy - py
    const long2 = dx * dx + dy * dy || 1
    return this.middles.some(m => {
      const t = Math.max(0, Math.min(1, ((m.x - px) * dx + (m.y - py) * dy) / long2))
      return Math.hypot(px + t * dx - m.x, py + t * dy - m.y) <= NEAR_M + half && Math.abs(ha + t * (hb - ha) - m.h) <= LEVEL_M
    })
  }

  // The surface over the roads that join here: what of them is part of it, and what lies on it.
  surface (lines, surfaceOf, { plates, drapes, hidden }) {
    const taken = new Map()
    let touched = new Set()
    const take = (p, a, b) => {
      touched.add(p)
      if (!taken.has(p)) taken.set(p, [])
      taken.get(p).push([Math.min(a, b), Math.max(a, b)])
    }
    const near = ([x, y]) => this.middles.some(m => Math.hypot(x - m.x, y - m.y) <= PLATE.far)
    const seen = new Set(this.middles.map(m => m.k))
    const rings = []
    const done = new Set()
    const grow = k => {
      done.add(k)
      const junction = this.middles.some(m => m.k === k) ? surfaceOf(k) : null
      const ends = new Map()
      if (junction) {
        const points = junction.points[0]
        rings.push({ ring: Array.from({ length: points.length / 2 }, (_, i) => points[4 * (i >> 1) + i % 2]), h: this.middles.find(m => m.k === k).h })
        junction.own.forEach(({ m, dir }, i) => ends.set(2 * m + (dir > 0 ? 1 : 0), junction.arms[i].ends[0]))
      }
      const arms = (lines.joins.get(k) ?? []).flatMap(({ m, p, s }) => [1, -1].map(dir => ({ m, line: lines.line(p), s, dir, end: lines.deckEnd(lines.line(p), s, dir) }))).filter(arm => arm.end !== null)
      for (const arm of arms) {
        const { m, line, s, dir, end } = arm
        const ahead = lines.of.get(line.p).filter(q => (q.s - s) * dir > 0.05 && (q.s - end) * dir < 0.01 && (lines.joins.get(q.k)?.length ?? 0) > 1)
        const next = ahead.reduce((best, q) => (!best || (q.s - best.s) * dir < 0 ? q : best), null)
        const stop = next ? next.s : end
        const long = Math.abs(stop - s)
        // a place where one street only goes on as another is passed at a short distance alone
        const most = !next ? PLATE.merge : lines.joins.get(next.k).reduce((sum, q) => sum + (q.s > 0.01 ? 1 : 0) + (q.s < lines.line(q.p).way.at(-1) - 0.01 ? 1 : 0), 0) > 2 ? PLATE.whole : 12
        if (long <= most && near(lines.place(line, stop))) {
          take(line.p, s, stop)
          if (next) seen.add(next.k)
          continue
        }
        const others = arms.filter(q => q !== arm).flatMap(q => lines.pieces(q.line, Math.min(q.s, q.s + q.dir * PLATE.reach), Math.max(q.s, q.s + q.dir * PLATE.reach)))
        let reach = 0
        for (let d = 0.5; d < Math.min(PLATE.reach, Math.abs(end - s)); d += 0.5) if (lines.within(line, s + dir * d, others)) reach = d
        // (one that leaves along another one does so for long)
        if (reach > PLATE.reach - 1.5) reach = 0
        take(line.p, s, s + dir * Math.min(Math.abs(end - s), Math.max(reach + 1, (ends.get(2 * m + (dir > 0 ? 1 : 0)) ?? 0) + 0.3)))
      }
    }
    // (a set gives those added on the way too)
    for (const k of seen) grow(k)
    if (!taken.size) return
    for (const [p, list] of taken) taken.set(p, together(list, PLATE.merge))
    // what runs on over the others belongs to it too
    const widen = p => {
      const list = taken.get(p)
      const line = lines.line(p)
      const others = [...taken].filter(([q]) => q !== p).flatMap(([q, own]) => own.flatMap(([a, b]) => lines.pieces(lines.line(q), a, b)))
      for (const span of list) {
        for (const [side, dir] of [[1, 1], [0, -1]]) {
          const end = lines.deckEnd(line, span[side], dir)
          if (end === null) continue
          let on = 0
          for (let d = 0.5; d < Math.min(PLATE.reach, Math.abs(end - span[side])); d += 0.5) if (lines.within(line, span[side] + dir * d, others)) on = d
          if (on > PLATE.reach - 1.5) on = 0
          if (on) span[side] += dir * Math.min(Math.abs(end - span[side]), on + 1)
          if (Math.abs(end - span[side]) < PLATE.last) span[side] = end
          // not in the midst of a bend
          else span[side] = lines.bend(line, span[side], dir)
        }
      }
      taken.set(p, together(list, PLATE.merge))
    }
    for (const p of [...taken.keys()]) widen(p)
    // and where it comes to the end of a line there, the street goes on beyond a joint
    for (const p of [...taken.keys()]) {
      for (const [a, b] of [...taken.get(p)]) {
        for (const { s, k } of lines.of.get(p)) {
          if (done.has(k) || (Math.abs(s - a) > 0.05 && Math.abs(s - b) > 0.05) || (lines.joins.get(k)?.length ?? 0) < 2) continue
          seen.add(k)
          touched = new Set()
          grow(k)
          for (const q of touched) {
            taken.set(q, together(taken.get(q), PLATE.merge))
            if (q !== p) widen(q)
          }
        }
      }
    }
    const roads = []
    for (const [p, list] of taken) {
      const line = lines.line(p)
      for (const [a, b] of list) {
        const own = lines.pieces(line, a, b)
        if (!own.length) continue
        for (const [s, dir, piece, flat, exit] of [[a, -1, own[0], 'flatA', 'exitA'], [b, 1, own.at(-1), 'flatB', 'exitB']]) {
          const met = lines.of.get(p).some(q => Math.abs(q.s - s) < 0.05 && seen.has(q.k))
          if (lines.deckEnd(line, s, dir) === null && met) continue
          piece[flat] = piece[exit] = true
          // nor does what is round at a bend before it go farther
          const ex = (piece.bx - piece.ax) * dir
          const ey = (piece.by - piece.ay) * dir
          const long = Math.hypot(ex, ey) || 1
          const [x, y] = dir > 0 ? [piece.bx, piece.by] : [piece.ax, piece.ay]
          for (const q of own) if (Math.min(Math.hypot(q.ax - x, q.ay - y), Math.hypot(q.bx - x, q.by - y)) < 2 * q.half) (q.cuts ??= []).push([x, y, ex / long, ey / long])
        }
        roads.push(...own)
      }
      this.gone.set(p, list)
    }
    const piece = ({ px, py, qx, qy, ha, hb, half, more, over }) => ({ ax: px, ay: py, bx: qx, by: qy, half, ha: ha + more + over, hb: hb + more + over, flatA: true, flatB: true })
    const [walks, tracks] = [e => e.light, e => e.rail].map(is => this.edges.filter(is).map(piece))
    // of the other roads what goes on being drawn
    const arms = this.edges.filter(e => !e.light && !e.rail).flatMap(e => {
      const line = lines.line(e.p)
      const [from, to] = [0, 1].map(k => line.way[e.v - lines.layer.vertexOffsets[e.p] + k])
      const left = []
      let at = from
      for (const [a, b] of this.gone.get(e.p) ?? []) {
        if (b <= from || a >= to) continue
        if (a > at) left.push([at, a])
        at = Math.max(at, b)
      }
      if (at < to) left.push([at, to])
      return left.flatMap(([a, b]) => lines.pieces(line, a, b)).map(q => ({ ...q, flatA: true, flatB: true }))
    })
    const plate = this.plate = new Plate({ x0: this.x0, y0: this.y0, cell: CELL_M, wide: this.wide, tall: this.tall }, { roads, rings, walks, tracks, arms, ground: this.ground.map(piece) })
    let owner = null
    for (const p of taken.keys()) { const line = lines.line(p); const wide = Math.max(...line.half); if (!owner || wide > owner.wide) owner = { wide, f: line.f } }
    this.outline = () => {
      const goesOn = (x, y, h) => this.goesOn(x, y, h)
      for (const [paved, { places, index, sides }] of [[false, plate.surface(goesOn)], [true, plate.surface(goesOn, plate.floor, PLATE.rails)]]) if (index.length) plates.push({ owner: owner.f, paved, places: Float32Array.from(places), index: Uint32Array.from(index), lines: sides.map(({ line, bare }) => ({ at: Uint32Array.from(line), bare: Uint8Array.from(bare) })) })
    }
    // what lies on it: a walk that crosses the lanes goes unseen, any other lies on the surface; and a road that belongs to
    // no junction here but runs over it
    for (const p of new Set(this.edges.filter(e => !e.rail).map(e => e.p))) {
      const line = lines.line(p, this.edges.find(e => e.p === p).f)
      if (this.gone.has(p)) continue
      const gone = []
      const steps = []
      for (let s = 0.25; s < line.way.at(-1); s += 0.5) {
        const deck = line.deck[lines.edge(line, s, 1)]
        const [x, y] = lines.place(line, s)
        const inside = x > this.x0 && y > this.y0 && x < this.x1 && y < this.y1
        steps.push({ s, deck, over: deck && inside && (line.light ? Math.min(plate.at(plate.road, x, y), plate.at(plate.arms, x, y), plate.at(plate.track, x, y)) < 0 : plate.at(plate.road, x, y) < -0.3), on: deck && inside && plate.at(plate.road, x, y) < PLATE.along + 0.25 })
      }
      for (const { s, over } of steps) if (over) gone.push([s - 0.25, Math.min(line.way.at(-1), s + 0.25)])
      let list = together(gone, PLATE.stub)
      // up to where the line or its deck ends, if that is as near as the steps
      const ends = line.way.filter((_, i) => i === 0 || i === line.way.length - 1 || line.deck[i - 1] !== line.deck[i])
      for (const span of list) for (const side of [0, 1]) span[side] = ends.find(s => Math.abs(s - span[side]) < 0.6) ?? span[side]
      list = list.filter(([a, b]) => b - a > 0.05)
      if (list.length) this.gone.set(p, list)
      if (!line.light) continue
      let run = null
      for (const { s, on } of [...steps, { s: Infinity, on: false }]) {
        const seen = on && !list.some(([a, b]) => s > a - 0.5 && s < b + 0.5)
        if (!seen) { if (run?.length > 3) drapes.push({ part: p, places: Float32Array.from(run) }); run = null; continue }
        const i = lines.edge(line, s, 1)
        const [x, y] = lines.place(line, s)
        const long = line.way[i + 1] - line.way[i] || 1
        const nx = -(line.at[i + 1][1] - line.at[i][1]) / long * line.half[i]
        const ny = (line.at[i + 1][0] - line.at[i][0]) / long * line.half[i]
        const middle = plate.heightAt(x, y)
        if (middle === null) continue
        run ??= []
        run.push(s, (plate.heightAt(x + nx, y + ny) ?? middle) + PLATE.tuck, (plate.heightAt(x - nx, y - ny) ?? middle) + PLATE.tuck)
      }
    }
    for (const [p, list] of this.gone) hidden.set(p, together([...(hidden.get(p) ?? []), ...list], 0.01))
    this.wayTo = edge => lines.line(edge.p, edge.f).way[edge.v - lines.layer.vertexOffsets[edge.p]]
  }

  // Whether something goes on at a place at that height: a deck, a floor, or what lies on the ground.
  goesOn (x, y, h) {
    const { plate } = this
    const i = Math.floor(x / CELL_M) - this.i0
    const j = Math.floor(y / CELL_M) - this.j0
    const c = j * this.wide + i
    if (i >= 0 && j >= 0 && i < this.wide && j < this.tall && this.on[c] > 0 && Math.abs(this.top[c] - h) < STEP_M) return true
    return plate.at(plate.beside, x, y) <= 0.1
  }

  // put (cell, x, y) for all whose middle lies in a box
  cells (x0, y0, x1, y1, put) {
    const i0 = Math.max(0, Math.ceil(x0 / CELL_M - 0.5) - this.i0)
    const i1 = Math.min(this.wide - 1, Math.floor(x1 / CELL_M - 0.5) - this.i0)
    const j0 = Math.max(0, Math.ceil(y0 / CELL_M - 0.5) - this.j0)
    const j1 = Math.min(this.tall - 1, Math.floor(y1 / CELL_M - 0.5) - this.j0)
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) put(j * this.wide + i, (this.i0 + i + 0.5) * CELL_M, (this.j0 + j + 0.5) * CELL_M)
  }

  decks () {
    const size = this.wide * this.tall
    const [on, top] = [this.on, this.top] = [new Uint8Array(size), new Float64Array(size)]
    const near = this.near = new Uint8Array(size)
    for (const m of this.middles) this.cells(m.x - NEAR_M, m.y - NEAR_M, m.x + NEAR_M, m.y + NEAR_M, (c, x, y) => { if (Math.hypot(x - m.x, y - m.y) <= NEAR_M) near[c] = 1 })
    const put = (c, kind, h) => {
      if (!near[c]) return
      // of two decks the road counts, whose lanes may lie lower
      if (on[c] < kind || (on[c] === kind && h < top[c])) { on[c] = kind; top[c] = h }
    }
    const ends = new Map() // the decks that end at a place, by its cell of 0.1 m
    for (const edge of this.edges) {
      const { p, px, py, qx, qy, ha, hb, half, light, more } = edge
      const gone = this.gone.get(p)
      const from = gone && this.wayTo(edge)
      const kind = light ? WALK : ROAD
      const dx = qx - px
      const dy = qy - py
      const long = Math.hypot(dx, dy)
      if (!long) continue
      this.cells(Math.min(px, qx) - half, Math.min(py, qy) - half, Math.max(px, qx) + half, Math.max(py, qy) + half, (c, x, y) => {
        const s = ((x - px) * dx + (y - py) * dy) / long
        if (gone?.some(([a, b]) => from + s > a && from + s < b)) return
        if (s >= 0 && s <= long && Math.abs((x - px) * dy - (y - py) * dx) <= half * long) put(c, kind, ha + s / long * (hb - ha) + more)
      })
      for (const [x, y, h, s] of [[px, py, ha, 0], [qx, qy, hb, long]]) {
        if (gone?.some(([a, b]) => from + s > a - 0.01 && from + s < b + 0.01)) continue
        const key = `${Math.round(10 * x)} ${Math.round(10 * y)}`
        if (!ends.has(key)) ends.set(key, { x, y, h: Infinity, halves: [], kind: WALK })
        const end = ends.get(key)
        end.halves.push(half)
        end.h = Math.min(end.h, h + more)
        if (!light) end.kind = ROAD
      }
    }
    // where two go on from one another the outer corner of the turn is theirs too
    const free = on.map(kind => (kind ? 0 : 1))
    for (const { x, y, h, halves, kind } of ends.values()) {
      if (halves.length < 2) continue
      const half = halves.sort((p, q) => q - p)[1]
      this.cells(x - half, y - half, x + half, y + half, (c, u, v) => { if (free[c] && Math.hypot(u - x, v - y) <= half) put(c, kind, h) })
    }
    const { plate } = this
    this.flat = new Uint8Array(size)
    if (!plate) return
    this.cells(this.x0, this.y0, this.x1, this.y1, (c, x, y) => {
      if (plate.at(plate.field, x, y) >= 0 && plate.at(plate.floor, x, y) >= 0) return
      on[c] = ROAD
      top[c] = plate.at(plate.heights, x, y)
      this.flat[c] = near[c] = 1
    })
  }

  // tell (part, side, [from, to]) for where a deck or a floor lies beyond the edge of a road or a walk, at its height.
  beyond (layer, unit, tell) {
    const { on, top } = this
    const before = new Map()
    for (const { p, v, px, py, qx, qy, ha, hb, half, rail, light, more } of this.edges) {
      if (rail) continue
      if (!before.has(p)) before.set(p, new Map([[layer.vertexOffsets[p], 0]]))
      const ways = before.get(p)
      if (!ways.has(v)) {
        let way = 0
        for (let u = layer.vertexOffsets[p]; u < v; u++) way += Math.hypot(layer.x[u + 1] - layer.x[u], layer.y[u + 1] - layer.y[u]) * unit
        ways.set(v, way)
      }
      const at = ways.get(v)
      const dx = qx - px
      const dy = qy - py
      const long = Math.hypot(dx, dy)
      if (!long) continue
      const count = Math.max(1, Math.round(long / CELL_M))
      for (const side of [0, 1]) {
        const out = (side ? -1 : 1) * (half + BEYOND_M) / long
        let from = -1
        for (let n = 0; n <= count; n++) {
          let there = false
          if (n < count) {
            const t = (n + 0.5) / count
            const i = Math.floor((px + t * dx - dy * out) / CELL_M) - this.i0
            const j = Math.floor((py + t * dy + dx * out) / CELL_M) - this.j0
            const c = j * this.wide + i
            there = i >= 0 && j >= 0 && i < this.wide && j < this.tall && on[c] > 0 && (Math.abs(top[c] - ha - t * (hb - ha) - more) < STEP_M || (light && this.flat[c] > 0))
          }
          if (there && from < 0) from = n
          if (!there && from >= 0) {
            tell(p, side, [at + from / count * long, at + n / count * long])
            from = -1
          }
        }
      }
    }
  }
}
