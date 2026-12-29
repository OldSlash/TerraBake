// Where streets meet on the ground, as one paved surface (tested under Node).
//
// Every street is drawn by itself, one ribbon over the other, so that its lines and its kerbs run on through a
// crossing and the corners are square. Here a surface without lines is laid over the place where three or more ways of
// streets meet: it goes round through the ends of its arms, where the edges of the roads have left one another, and
// the corners between them, which are rounded. The roads beneath stay as they are, so that nothing opens where the
// surface ends. Junctions so near one another that no road is left between them are laid out to one another and
// make one surface together. What is mapped inside is drawn as before.
//
// Where two streets part at a narrow angle a needle of ground lies between them, which no street has: it is paved as far as
// it is narrow (`noseOf`), and from there on the ground, the median or the island begins.
//
// The looks draw the same roads in other widths: a surface has the same points in all of them, in the same order.
//
// Those on decks are not laid here: their corners are part of the surface that deck-plate.js lays over all the roads that join there
// (`deckJunctions`).

import { free } from './free.js'
import { Grow } from './grow.js'
import { Way, taper } from './joints.js'
import { lengthOf, listOf } from './lists.js'
import { edgeStates, miters, segmentStyle } from './segments.js'

/** The classes that make a junction: a driveway or a footway does not break the road it comes to. */
const STREETS = new Set(['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'residential', 'unclassified', 'living_street', 'unknown'])
const [THROUGH, START, END] = [0, 1, 2] // what a line does at a meeting point (meets.js)
const FARTHEST_M = 32 // from its middle a surface reaches along an arm
const BEND = Math.cos(12 * Math.PI / 180) // an arm is straight as far as its way turns by less
// and comes no farther aside: over a long way small turns add up, and the surface would lie beside its street. (Roads lie aside by whole centimetres: this
// limit and `STEP_M` are none, or the last bits would decide)
const ASIDE_M = 1.002
const STRAIGHT = 165 * Math.PI / 180 // two arms that part by more than this have no corner between them
const NARROW = 30 * Math.PI / 180 // and two by less are a fork, whose lines go on
const ARC = 3 // points of a corner
/** The radius of a corner by the narrower half of its two roads: [least, share of the half width, most], in metres. */
const CORNER = [3, 0.6, 7]
const OVER_M = 0.05 // the start of a ramp lies over the ramp
const STEEP = 0.15 // an arm that climbs more is no part of a surface
const STEP_M = 0.102 // edges that lie less apart are one
const BESIDE_M = 1.002 // two that go the same way so far apart are two carriageways
const CROSSED_M = 30 // so long at most is a way between two junctions of one crossing
const PAST = 1.3 // so far each of them paves its middle, 1 the middle itself
const CORNERED = Math.sin(50 * Math.PI / 180) // and so much it turns there
const STRAIGHT_ON = Math.cos(25 * Math.PI / 180)
const LEFT_M = 3 // less road than this between two junctions is none
const DECK_M = 20 // a deck that begins so near a junction meets its surface
const NOSE_M = 1.5 // so wide the ground between two streets that part is where it begins
const NOSE_FAR_M = 100 // and no farther from the point: two streets that run on side by side have a strip between them
const NOSE_TURN = Math.PI / 2 // two that leave by more have none
const NOSE_ACROSS = 4 // places along a nose, each on either side
const NOSE_LAP_M = 0.05 // so far it lies over the streets

// The arms of streets at a point of a table: { m, f, dir, next, style, oneway, atX, atY, state, climb, fact }, the member and the way
// it goes, the vertex it goes to, its place in the layer's units, the state of its edge and what is known of its line; and room for
// what `star` finds out. null where it is no junction of three on the ground, or with `high` of three on decks.
function armsOf (layer, { starts, vertices, along, does, features }, high = false) {
  const { x, y, columns } = layer
  const styles = []
  const streets = [] // by the same code whether it is one of a street
  const codeOf = f => 256 * layer.kind[f] + (columns.class ? columns.class[f] : 0)
  const isStreet = f => {
    const code = codeOf(f)
    if (streets[code] === undefined) {
      const style = styles[code] = segmentStyle(layer.kind[f], code & 255)
      streets[code] = style.group === 'road' && STREETS.has(style.name)
    }
    return streets[code]
  }
  let held = { f: -1 }
  const plain = [] // the edges of lines without spans, by how many they are
  const edgesOf = (f, v0) => {
    if (lengthOf(columns.spans, f) || layer.joined?.has(f)) return edgeStates(layer, f)
    return (plain[layer.vertexOffsets[layer.partOffsets[f + 1]] - v0] ??= edgeStates(layer, f))
  }
  const factOf = f => {
    if (held.f === f) return held
    const v0 = layer.vertexOffsets[layer.partOffsets[f]]
    held = { f, style: styles[codeOf(f)], v0, oneway: Boolean(columns.oneway && columns.oneway[f]), edges: edgesOf(f, v0), heights: lengthOf(columns.zs, f) ? listOf(columns.zs, f) : null }
    return held
  }
  return k => {
    let count = 0
    for (let m = starts[k]; m < starts[k + 1]; m++) if (isStreet(features[m])) count += does[m] === THROUGH ? 2 : 1
    if (count < 3) return null
    const out = []
    for (let m = starts[k]; m < starts[k + 1]; m++) {
      const f = features[m]
      if (!isStreet(f)) continue
      const fact = factOf(f)
      const { style, oneway, v0, heights, edges } = fact
      const v = vertices[m]
      const lies = v => (high ? heights && Number(heights[v - v0]) > 0 : !heights || Number(heights[v - v0]) === 0)
      if (!lies(v) || (along[m] && !lies(v + 1))) return null
      // an arm may climb from here, as where a ramp begins, but not go down; on a deck either
      const here = high ? Number(heights[v - v0]) + along[m] * (Number(heights[v + 1 - v0]) - Number(heights[v - v0]) || 0) : 0
      const climb = v => (high ? (Number(heights[v - v0]) - here) / 10 : heights ? Math.max(0, Number(heights[v - v0]) / 10) : 0)
      const down = v => heights && Number(heights[v - v0]) < 0
      const atX = along[m] ? x[v] + along[m] * (x[v + 1] - x[v]) : x[v]
      const atY = along[m] ? y[v] + along[m] * (y[v + 1] - y[v]) : y[v]
      for (let dir = does[m] === THROUGH || does[m] === START ? 1 : -1; ; dir = -1) {
        const next = dir > 0 ? v + 1 : along[m] ? v : v - 1
        const state = edges[Math.min(next, next - dir) - v0]
        if (!state || state.tunnel || state.enclosed || (state.bridge && !high) || down(next)) return null
        // (halves, for the engine keeps such numbers another way than whole ones)
        out.push({ m, f, dir, next, style, oneway, atX, atY, state, climb: climb(next), high, fact, crossed: false, halves: null, x: 0.5, y: 0.5, way: 0.5, joins: false, dx: 0.5, dy: 0.5, turn: 0.5, rises: 0.5, deck: null })
        if (does[m] !== THROUGH || dir < 0) break
      }
    }
    return out
  }
}

/**
 * A table with what the surfaces need to know of the whole map, so that a part of it draws them the same: `streets`, which
 * points are junctions of streets on the ground, 0 for none, else the level it is drawn at, that of its highest arm, and
 * 128; `decks`, which are junctions of streets on decks; and `ahead`, of every member how far it is to the next of all these on
 * its line along it and against it, in metres, 0 where there is none, less than 0 where on the left of the way there lies the middle of a crossing of
 * two divided roads (`crossed`).
 */
export function withStreets (layer, table, unit) {
  const { starts, vertices, along, parts } = table
  const { x, y } = layer
  const arms = armsOf(layer, table)
  const armsHigh = armsOf(layer, table, true)
  const streets = new Uint8Array(starts.length - 1)
  const decks = new Uint8Array(streets.length)
  const on = [] // the members of streets there
  for (let k = 0; k < streets.length; k++) {
    // (most points have no line that leaves the ground anywhere)
    const own = arms(k) ?? (lengthOf(layer.columns.zs, table.features[starts[k]]) ? armsHigh(k) : null)
    if (!own) continue
    if (own[0].high) decks[k] = 1
    else streets[k] = 128 + Math.max(-127, Math.min(127, Math.max(...own.map(arm => arm.state.order))))
    for (const { m } of own) if (on.at(-1) !== m) on.push(m)
  }
  const ahead = new Float32Array(2 * vertices.length)
  const next = new Map() // of a way out of a junction (twice the member, and 1 against its line) that is short the way back from the next one
  on.sort((a, b) => parts[a] - parts[b] || vertices[a] - vertices[b] || along[a] - along[b])
  const edge = v => Math.hypot(x[v + 1] - x[v], y[v + 1] - y[v]) * unit
  const between = (a, b) => {
    let way = 0
    for (let v = vertices[a]; v < vertices[b]; v++) way += edge(v)
    return way + (along[b] ? along[b] * edge(vertices[b]) : 0) - (along[a] ? along[a] * edge(vertices[a]) : 0)
  }
  // from one to the next that does not lie in the same place, along the line and against it
  for (let i = 0; i < on.length; i++) {
    for (const to of [1, -1]) {
      let way = 0
      for (let j = i + to; parts[on[j]] === parts[on[i]] && j >= 0 && j < on.length; j += to) {
        way += to > 0 ? between(on[j - 1], on[j]) : between(on[j], on[j + 1])
        if (way <= 0.05) continue
        ahead[2 * on[i] + (to > 0 ? 0 : 1)] = way
        if (way <= CROSSED_M) next.set(2 * on[i] + (to > 0 ? 0 : 1), 2 * on[j] + (to > 0 ? 1 : 0))
        break
      }
    }
  }
  for (const n of crossed(layer, table, streets, next)) ahead[n] = -ahead[n]
  return { ...table, streets, decks, ahead }
}

// Where two divided roads cross, or one ends at the other, their four carriageways enclose a piece of ground that is no island but the middle of the
// crossing, and paved in photographs. The ways out of junctions that have one on their left: four short ones round it, at each corner a turn, and at
// each one of the two streets that goes on beyond it, which tells it from a roundabout. `next`: of a short way the way back from its end.
function crossed (layer, { starts, vertices, along, does, features }, streets, next) {
  const { x, y } = layer
  const out = []
  if (!next.size) return out
  const pointOf = new Map() // of the members of these ways
  for (let k = 0; k < streets.length; k++) if (streets[k]) for (let m = starts[k]; m < starts[k + 1]; m++) if (next.has(2 * m) || next.has(2 * m + 1)) pointOf.set(m, k)
  const wayOf = n => {
    const m = n >> 1
    const dir = n & 1 ? -1 : 1
    const v = vertices[m]
    const t = along[m]
    const w = dir > 0 ? v + 1 : t ? v : v - 1
    const dx = x[w] - (x[v] + (t ? t * (x[v + 1] - x[v]) : 0))
    const dy = y[w] - (y[v] + (t ? t * (y[v + 1] - y[v]) : 0))
    const long = Math.hypot(dx, dy) || 1
    return [dx / long, dy / long]
  }
  // the ways of streets out of a point: every member along its line or against it, or both
  const each = (k, visit) => {
    for (let m = starts[k]; m < starts[k + 1]; m++) {
      const f = features[m]
      if (layer.kind[f] === 2 || !STREETS.has(segmentStyle(layer.kind[f], layer.columns.class ? layer.columns.class[f] : 0).name)) continue
      if (does[m] !== END) visit(2 * m)
      if (does[m] !== START) visit(2 * m + 1)
    }
  }
  const cross = (a, b) => a[0] * b[1] - a[1] * b[0]
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1]
  // from a way that came in the one that leaves to the left of it, or -1: the short one that turns by a corner
  const turn = back => {
    const k = pointOf.get(back >> 1)
    if (k === undefined) return -1
    const from = wayOf(back)
    let best = -1
    each(k, n => { if (n !== back && next.has(n) && cross(from, wayOf(n)) < -CORNERED) best = best < 0 || dot(from, wayOf(n)) > dot(from, wayOf(best)) ? n : best })
    if (best < 0) return -1
    // whether either goes straight on at the other side of the point
    const on = [from, wayOf(best)]
    let goes = false
    each(k, n => { const way = wayOf(n); if (on.some(one => dot(one, way) < -STRAIGHT_ON)) goes = true })
    return goes ? best : -1
  }
  for (const first of next.keys()) {
    const round = [first]
    let n = first
    while (round.length < 5) {
      n = turn(next.get(n))
      if (n < 0 || n === first) break
      round.push(n)
    }
    if (n === first && round.length === 4) out.push(first)
  }
  return out
}

/** The junctions on decks of a table, which are few, for one that goes to every thread: { points, ahead }, their numbers and of
 * their members, one after the other, how far it is to the next. */
export function decksOf ({ starts, decks, ahead }) {
  const points = Uint32Array.from(decks.keys()).filter(k => decks[k])
  const own = new Grow(Float32Array)
  for (const k of points) for (let m = 2 * starts[k]; m < 2 * starts[k + 1]; m++) own.push(ahead[m])
  return { points, ahead: own.take() }
}

/** A table with them as `withStreets` has them. */
export function withDecks (table, { points, ahead }) {
  const out = { ...table, decks: new Uint8Array(table.starts.length - 1), ahead: new Float32Array(2 * table.vertices.length) }
  let n = 0
  for (const k of points) {
    out.decks[k] = 1
    for (let m = 2 * table.starts[k]; m < 2 * table.starts[k + 1]; m++) out.ahead[m] = ahead[n++]
  }
  return out
}

/** The junctions a table is asked for, in the order they are laid in, and what makes the surface of one, or null: they are
 * made one by one, since all of a city's at once would be a hundred thousand little lists. `reached`: of `openingsOf`, which is told how
 * far each surface reaches, so that nobody works that out again. */
export function junctionPlan (layer, unit, table, looks, counts = {}, reached = null) {
  const { streets, mine } = table
  // counted by their levels, then put in
  const at = new Uint32Array(257)
  for (let k = 0; k < streets.length; k++) if (streets[k] && (!mine || mine[k])) at[streets[k] + 1]++
  for (let level = 0; level < 256; level++) at[level + 1] += at[level]
  const list = new Uint32Array(at[256])
  for (let k = 0; k < streets.length; k++) if (streets[k] && (!mine || mine[k])) list[at[streets[k]]++] = k
  const { surface } = surfacesOf(layer, unit, table, looks, counts)
  return { list, keyOf: k => junctionKey({ order: streets[k] - 128 }), surfaceOf: k => surface(k, reached) }
}

/**
 * The surfaces of the junctions of a layer: [{ rank, order, f, x, y, arms, points }], in metres. `points`: for
 * each of the `looks` [x, y, arm, share, ...], the way round from the right end of the first arm, with for the height
 * the arm a point lies at, or how far on it lies to the next arm (0 to 1). `arms`: [x, y] of the middle of their ends
 * where they end: { x, y, member, dir, end }. `table`: the meeting points of the layer (joints.js) with `streets`
 * and `ahead` (`withStreets`), of which those with `mine` are asked for, or all; `looks`: with `half` as for Joints. `counts`
 * is told how many there are by kind and how many stay as they were. `ramps`: those alone at which an arm climbs.
 */
export function junctionsOf (layer, unit, table, looks, counts = {}, ramps = false) {
  const { surface: surfaceOf } = surfacesOf(layer, unit, table, looks, counts, ramps)
  const { starts, features } = table
  // most points have no line that leaves the ground anywhere
  const climbs = k => { for (let m = starts[k]; m < starts[k + 1]; m++) if (lengthOf(layer.columns.zs, features[m])) return true; return false }
  const out = []
  for (let k = 0; k + 1 < starts.length; k++) {
    const surface = table.streets[k] && (!table.mine || table.mine[k]) && (!ramps || climbs(k)) ? surfaceOf(k) : null
    if (surface) out.push(surface)
  }
  return out
}

const alike = (arm, other) => Math.abs(other.turn - arm.turn) < 0.02

function surfacesOf (layer, unit, table, looks, counts, ramps = false, high = false) {
  const { parts, ahead } = table
  const { x, y, vertexOffsets } = layer
  const armsAt = armsOf(layer, table, high)
  // How far an arm goes straight on (`way`), and how far it is to the next junction, if that comes before (`joins`), and its direction.
  const follow = arm => {
    const { m, dir, state } = arm
    const next = Math.abs(ahead[2 * m + (dir > 0 ? 0 : 1)]) || Infinity
    arm.crossed = ahead[2 * m + (dir > 0 ? 0 : 1)] < 0
    const { edges, v0 } = arm.fact
    const p = parts[m]
    const first = vertexOffsets[p]
    const last = vertexOffsets[p + 1] - 1
    let px = arm.atX
    let py = arm.atY
    let dx = 0
    let dy = 0
    let way = 0
    let aside = 0
    arm.joins = false
    for (let v = arm.next; v >= first && v <= last; v += dir) {
      const ex = (x[v] - px) * unit
      const ey = (y[v] - py) * unit
      const long = Math.hypot(ex, ey)
      const e = (dir > 0 ? v - 1 : v) - v0
      if (edges[e] !== state && (edges[e].width !== state.width || edges[e].bridge || edges[e].tunnel)) break
      if (long > 0.05) {
        if (!way) {
          dx = ex / long
          dy = ey / long
        } else if ((ex * dx + ey * dy) / long < BEND) break
        aside += ey * dx - ex * dy
        if (Math.abs(aside) > ASIDE_M && !arm.crossed) break
      }
      // a junction inside this edge or at its end
      if (next <= way + long + 1e-3) {
        way = next
        arm.joins = true
        break
      }
      way += long
      // with a ramp only as far as it climbs evenly
      if (arm.climb && !high) break
      if (way > FARTHEST_M) break
      px = x[v]
      py = y[v]
    }
    arm.way = way
    arm.dx = dx
    arm.dy = dy
  }
  // The deck an arm runs into before the next junction, on the ground: { s, x, y, ox, oy, halves }, how far along the arm it begins, where,
  // the way to its left corner there for a half width of 1, and half its width in the looks; null where none is near.
  const deckOf = ({ m, f, dir, atX, atY, next, style, oneway, fact }) => {
    if (!lengthOf(layer.columns.spans, f)) return null
    const { edges, v0, heights } = fact
    const first = vertexOffsets[parts[m]]
    const last = vertexOffsets[parts[m] + 1] - 1
    const end = Math.min(DECK_M, Math.abs(ahead[2 * m + (dir > 0 ? 0 : 1)]) || Infinity)
    let px = atX * unit
    let py = atY * unit
    let s = 0
    for (let v = next; v >= first && v <= last && v + dir >= first && v + dir <= last; v += dir) {
      if (heights && Number(heights[v - v0]) !== 0) return null
      const vx = x[v] * unit
      const vy = y[v] * unit
      s += Math.hypot(vx - px, vy - py)
      // (a junction may stand where the deck begins; `ahead` is told in 32 bits)
      if (s >= end - 1e-3) return null
      const state = edges[(dir > 0 ? v : v - 1) - v0]
      if (state.tunnel || state.enclosed) return null
      if (state.bridge) {
        const qx = x[v + dir] * unit - vx
        const qy = y[v + dir] * unit - vy
        const long = Math.hypot(qx, qy) || 1
        const dx = qx / long
        const dy = qy / long
        const [m] = miters([px, vx, vx + qx], [py, vy, vy + qy]).slice(1)
        const mx = m.x * m.scale
        const my = m.y * m.scale
        // where it turns there, its outer corner lies square to it
        const turn = (vx - px) * dy - (vy - py) * dx
        const left = turn < 0 ? [-dy, dx] : [mx, my]
        const right = turn > 0 ? [dy, -dx] : [-mx, -my]
        return { s, x: vx, y: vy, dx, dy, left, right, halves: looks.map(look => look.half(style, state, oneway)) }
      }
      ;[px, py] = [vx, vy]
    }
    return null
  }
  // An arm as its street goes on, bends and side streets and all: to its end, to where it leaves the ground, or as far as a nose may
  // reach.
  const wayOf = ({ m, dir, atX, atY, next, state, fact }, way) => {
    const { edges, v0, heights } = fact
    const first = vertexOffsets[parts[m]]
    const last = vertexOffsets[parts[m] + 1] - 1
    let px = atX * unit
    let py = atY * unit
    let s = 0
    way.length = 0
    way.push(px, py, 0, 0, 0)
    for (let v = next; v >= first && v <= last && s < NOSE_FAR_M; v += dir) {
      const edge = edges[(dir > 0 ? v - 1 : v) - v0]
      if (edge !== state && (edge.bridge || edge.tunnel || edge.enclosed || edge.width !== state.width)) break
      if (heights && Number(heights[v - v0]) !== 0) break
      const x1 = x[v] * unit
      const y1 = y[v] * unit
      const long = Math.hypot(x1 - px, y1 - py)
      if (long > 0.05) way.push(x1, y1, s += long, 0, 0)
      ;[px, py] = [x1, y1]
    }
    return way.length > 1 ? way.offsets() : null
  }
  const ONE = new Way()
  const TWO = new Way()
  // The needle of ground between two arms that part, the second to the left of the first: { points, middles }, for each of the looks
  // [x, y] on the edge of the one and of the other in turns from its tip on, and the middles of the two streets there, whose height it
  // takes; null where they part at once, or run on beside one another with a strip between them.
  const noseOf = (arm, other) => {
    const a = wayOf(arm, ONE)
    const b = wayOf(other, TWO)
    if (!a || !b) return null
    const long = Math.min(a.long, NOSE_FAR_M)
    const middles = []
    const pointsIn = look => {
      const w = arm.halves[look]
      const u = other.halves[look]
      const gap = s => b.foot(...a.edge(w, s))[1] - u
      // the place between two where it grows to so much
      const where = (from, to, wide) => {
        for (let n = 0; n < 12; n++) {
          const s = (from + to) / 2
          if (gap(s) < wide) from = s
          else to = s
        }
        return to
      }
      let tip = -1
      for (let s = 0; s <= long; s++) {
        const wide = gap(s)
        if (wide <= 0) tip = s
        if (wide < NOSE_M) continue
        if (tip < 0 || s < tip) return null
        const from = where(tip, s, 0)
        const to = where(Math.max(tip, s - 1), s, NOSE_M)
        if (b.foot(...a.edge(w, to))[0] > b.long) return null
        const out = []
        for (let n = 0; n <= NOSE_ACROSS; n++) {
          const at = from + n / NOSE_ACROSS * (to - from)
          const beside = Math.max(0, b.foot(...a.edge(w, at))[0])
          out.push(...a.edge(w - NOSE_LAP_M, at), ...b.edge(NOSE_LAP_M - u, beside))
          if (!look) middles.push(...a.edge(0, at), ...b.edge(0, beside))
        }
        return out
      }
      return null
    }
    const first = pointsIn(0)
    if (!first) return null
    const same = [arm, other].every(({ halves }) => halves.every(half => half === halves[0]))
    // a look in which it is not there has all of it in its tip
    const none = () => first.map((_, i) => first[i % 2])
    return { points: looks.map((_, look) => (same || !look ? first : pointsIn(look) ?? none())), middles }
  }
  // The arms of a point as they lie round about it, and the gaps between them; null where no surface is laid.
  const star = k => {
    const arms = armsAt(k)
    if (!arms || (ramps && !arms.some(arm => arm.climb))) return null
    // the place of the point: that of the line of the highest class
    arms.sort((a, b) => b.style.rank - a.style.rank || a.m - b.m || b.dir - a.dir)
    const main = arms[0]
    const cx = main.atX * unit
    const cy = main.atY * unit
    for (const arm of arms) {
      const halves = arm.halves = []
      for (let n = 0; n < looks.length; n++) halves.push(looks[n].half(arm.style, arm.state, arm.oneway))
      follow(arm)
      const { way } = arm
      if (!(way > 0.5)) { counts.short = (counts.short ?? 0) + 1; return null }
      if (Math.abs(arm.climb) > STEEP * way) { counts.steep = (counts.steep ?? 0) + 1; return null }
      const deck = ramps || high ? null : deckOf(arm)
      // up to it the arm is as wide as it
      if (deck) arm.halves = arm.halves.map((half, look) => Math.max(half, deck.halves[look]))
      // the lines of streets are moved to the middle of their room, each by itself; on decks all begin at the point
      arm.x = high ? cx : arm.atX * unit
      arm.y = high ? cy : arm.atY * unit
      if (deck) arm.way = deck.s
      arm.turn = Math.atan2(arm.dy, arm.dx)
      arm.rises = arm.climb / way
      arm.deck = deck
    }
    arms.sort((a, b) => a.turn - b.turn)
    const n = arms.length
    // Two that go the same way: the carriageways of one street, of which the one farther to the left comes later; or the same way twice, as where a line is
    // mapped twice: no way round.
    for (let i = 0; n > 1 && i < n; i++) {
      const j = (i + 1) % n
      const [arm, other] = [arms[i], arms[j]]
      if (!alike(arm, other)) continue
      const aside = arm.dx * (other.y - arm.y) - arm.dy * (other.x - arm.x)
      if (Math.abs(aside) < BESIDE_M) { counts.twice = (counts.twice ?? 0) + 1; return null }
      if (aside < 0 === i < j) [arms[i], arms[j]] = [other, arm]
    }
    const gaps = []
    for (let i = 0; i < n; i++) {
      const arm = arms[i]
      const other = arms[(i + 1) % n]
      gaps.push({ arm, other, angle: alike(arm, other) ? 0 : ((other.turn - arm.turn) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) })
    }
    return { main, cx, cy, arms, gaps }
  }
  // The corner between two arms of which one or both run into a deck, whose own edge it leaves from: as `reaches` has it, null where
  // the two edges do not meet between them. `onto` and `from` are told how far along the second and the first the surface reaches.
  const beside = (arm, other, look, cx, cy, onto, from) => {
    const [a, b] = [arm, other].map(({ deck, dx, dy }) => (deck ? [deck.dx, deck.dy] : [dx, dy]))
    const sine = a[0] * b[1] - a[1] * b[0]
    const angle = Math.atan2(sine, a[0] * b[0] + a[1] * b[1])
    if (angle < NARROW || angle > STRAIGHT) return null
    // from the corner of a deck back to where the two edges meet, or from the point of an arm on
    const p = edgeOf(arm, look, 1, 0)
    const q = edgeOf(other, look, -1, 0)
    const s = ((q[0] - p[0]) * b[1] - (q[1] - p[1]) * b[0]) / sine
    const t = ((q[0] - p[0]) * a[1] - (q[1] - p[1]) * a[0]) / sine
    const reach = Math.min(CORNER[2], Math.max(CORNER[0], CORNER[1] * Math.min(arm.halves[look], other.halves[look]) + 1.5)) / Math.tan(angle / 2)
    const [on, to] = [[arm, s], [other, t]].map(([own, at]) => (own.deck ? -at : Math.min(reach, own.way - at, FARTHEST_M - at)))
    if (on < 0.2 || to < 0.2) return null
    if (!arm.deck) from(s + on)
    if (!other.deck) onto(t + to)
    return { s: s + on, t: t + to, corner: [p[0] + s * a[0] - cx, p[1] + s * a[1] - cy] }
  }
  // How far the surface reaches along each arm in a look, and the corners between them.
  const reaches = ({ cx, cy, arms, gaps }, look) => {
    const n = arms.length
    const ends = arms.map(() => 0)
    const cornerOf = ({ arm, other, angle }, i) => {
      if (arm.deck || other.deck) return beside(arm, other, look, cx, cy, reach => { ends[(i + 1) % n] = Math.max(ends[(i + 1) % n], reach) }, reach => { ends[i] = Math.max(ends[i], reach) })
      if (angle > STRAIGHT || angle < NARROW) return null
      const w = arm.halves[look]
      const u = other.halves[look]
      // how far along either arm the left edge of the one meets the right edge of the other
      const p = edgeOf(arm, look, 1, 0)
      const q = edgeOf(other, look, -1, 0)
      const px = q[0] - p[0]
      const py = q[1] - p[1]
      const sine = arm.dx * other.dy - arm.dy * other.dx
      const s = (px * other.dy - py * other.dx) / sine
      const t = (px * arm.dy - py * arm.dx) / sine
      const free = Math.min(arm.way - s, other.way - t, FARTHEST_M - Math.max(s, t))
      const wanted = Math.min(CORNER[2], Math.max(CORNER[0], CORNER[1] * Math.min(w, u) + 1.5))
      const reach = Math.min(wanted / Math.tan(angle / 2), free)
      if (reach < 0.2) return null
      ends[i] = Math.max(ends[i], s + reach)
      const j = (i + 1) % n
      ends[j] = Math.max(ends[j], t + reach)
      return { s: s + reach, t: t + reach, corner: [p[0] + s * arm.dx - cx, p[1] + s * arm.dy - cy] }
    }
    const corners = []
    for (let i = 0; i < n; i++) corners.push(cornerOf(gaps[i], i))
    // the one of two that go on into one another whose edge lies farther in comes to it as a road does that gets narrower
    for (let i = 0; i < n; i++) {
      const step = stepAt(gaps[i], look)
      if (!step) continue
      const inner = step > 0 ? i : (i + 1) % n
      ends[inner] = Math.max(ends[inner], taper(Math.abs(step)))
    }
    // an arm reaches at least past what crosses it, and all the way to a junction that is as near
    for (let i = 0; i < n; i++) {
      const arm = arms[i]
      let across = 0
      for (let j = 0; j < n; j++) if (j !== i) across = Math.max(across, arms[j].halves[look] * Math.abs(Math.sin(arms[j].turn - arm.turn)))
      const end = Math.min(Math.max(ends[i], across), FARTHEST_M)
      // or to a deck, whose corners its end then has
      ends[i] = arm.deck || (arm.joins && arm.way < 2 * end + LEFT_M) ? arm.way : Math.min(end, arm.way)
    }
    return { ends, corners }
  }
  // A place on the right (-1) or the left edge (1) of an arm, so far along it; of one that runs into a deck the corner of that.
  const edgeOf = ({ dx, dy, halves, deck, x, y }, look, side, s) => {
    if (deck) return (side > 0 ? deck.left : deck.right).map((v, k) => (k ? deck.y : deck.x) + v * deck.halves[look])
    const w = side * halves[look]
    return [x + dx * s - dy * w, y + dy * s + dx * w]
  }
  // How much farther out than that of an arm the edge of the next one lies at the point, where they are one street that goes straight on, or 0.
  const stepAt = ({ arm, other, angle }, look) => {
    if (angle <= STRAIGHT || arm.deck || other.deck) return 0
    const p = edgeOf(arm, look, 1, 0)
    const q = edgeOf(other, look, -1, 0)
    const step = (q[0] - p[0]) * -arm.dy + (q[1] - p[1]) * arm.dx
    return Math.abs(step) > STEP_M ? step : 0
  }
  const surface = (k, reached = null) => {
    const found = star(k)
    if (!found) {
      reached?.tell(k)
      return null
    }
    const { main, cx, cy, arms, gaps } = found
    const n = arms.length
    // most looks have a street as wide as the others
    const same = arms.every(arm => arm.halves.every(half => half === arm.halves[0]))
    // where the edges of two that go straight on lie apart at the point in any look
    const steps = gaps.map(gap => gap.arm.halves.some((_, look) => stepAt(gap, look) !== 0))
    const points = []
    for (let look = 0; look < (same ? 1 : looks.length); look++) {
      const { ends, corners } = reaches(found, look)
      const list = []
      for (let i = 0; i < n; i++) {
        const arm = arms[i]
        const p = edgeOf(arm, look, -1, ends[i])
        const q = edgeOf(arm, look, 1, ends[i])
        list.push(p[0], p[1], i, 0, q[0], q[1], i, 0)
        const { angle } = gaps[i]
        const j = (i + 1) % n
        if (angle > STRAIGHT) {
          // One street that goes straight on, narrower or a little aside from here: along the edge that lies farther out up to the point, and from there
          // over to the other.
          if (!steps[i]) continue
          const [x, y] = stepAt(gaps[i], look) > 0 ? edgeOf(arms[j], look, -1, 0) : edgeOf(arm, look, 1, 0)
          list.push(x, y, i, 0.5)
          continue
        }
        const corner = corners[i]
        if (arm.crossed && arm.joins && arms[j].joins) {
          // the middle of a crossing: each of its four corners reaches there, and a little farther, for its sides are seldom alike
          const o = arm
          const p = arms[j]
          list.push(cx + PAST * ((o.x + p.x + o.dx * o.way + p.dx * p.way) / 2 - cx), cy + PAST * ((o.y + p.y + o.dy * o.way + p.dy * p.way) / 2 - cy), i, 0.5)
          continue
        }
        const [ax, ay] = edgeOf(arm, look, 1, corner ? corner.s : ends[i])
        const [bx, by] = edgeOf(arms[j], look, -1, corner ? corner.t : ends[j])
        const bend = corner ? corner.corner : null
        for (let a = 0; a <= ARC; a++) {
          const h = a / ARC
          // the curve that leaves either edge along it: near enough to a circle
          if (bend) list.push((1 - h) * (1 - h) * ax + 2 * h * (1 - h) * (cx + bend[0]) + h * h * bx, (1 - h) * (1 - h) * ay + 2 * h * (1 - h) * (cy + bend[1]) + h * h * by, i, h)
          else list.push((1 - h) * ax + h * bx, (1 - h) * ay + h * by, i, h)
        }
      }
      points.push({ list, ends, corners })
    }
    while (points.length < looks.length) points.push(points[0])
    reached?.tell(k, put => tellEnds(found, points[0].ends, put))
    const noses = ramps || high ? [] : gaps.map(({ arm, other, angle }, i) => (angle < NOSE_TURN && !points[0].corners[i] ? noseOf(arm, other) : null)).filter(Boolean)
    if (noses.length) counts.noses = (counts.noses ?? 0) + noses.length
    const joins = arms.filter((arm, i) => arm.joins && points[0].ends[i] === arm.way).length
    const kind = joins ? 'cluster' : 'plain'
    counts[kind] = (counts[kind] ?? 0) + 1
    return {
      f: main.f,
      style: main.style,
      order: Math.max(...arms.map(arm => arm.state.order)),
      x: cx,
      y: cy,
      points: points.map(({ list }) => list),
      ...(high && { gaps: gaps.map(({ angle }) => angle), own: arms }),
      noses,
      arms: arms.map((arm, i) => ({ x: arm.x + arm.dx * points[0].ends[i], y: arm.y + arm.dy * points[0].ends[i], up: arm.rises * points[0].ends[i], m: arm.m, dir: arm.dir, ends: points.map(({ ends }) => ends[i]), ...(arm.climb && { from: [arm.x, arm.y], f: arm.f, style: arm.style, dx: arm.dx, dy: arm.dy, halves: arm.halves, vertices: [Math.min(arm.next, arm.next - arm.dir), Math.max(arm.next, arm.next - arm.dir)] }) }))
    }
  }
  // how far each arm reaches, and whether another one leaves beside it, on its left and on its right
  const tellEnds = ({ arms, gaps }, ends, put) => ends.forEach((end, i) => put(arms[i], end, gaps[i].angle <= STRAIGHT, gaps[(i || arms.length) - 1].angle <= STRAIGHT))
  return { surface, endsOf (k, put) {
    const found = star(k)
    if (found) tellEnds(found, reaches(found, 0).ends, put)
  } }
}

/** How far the surfaces of the junctions reach along their arms, asked for one by one: (point, member, direction 1 or -1) -> metres
 * in the first of the `looks`, 0 where there is none; and `besideOf`, of the same whether other streets leave beside the arm: 1 on its left
 * and 2 on its right, as one leaves the point. `tell` (point, each): what somebody else has worked out of one already. */
export function openingsOf (layer, unit, table, looks) {
  const { endsOf } = surfacesOf(layer, unit, table, looks, {})
  // all the ways out of a point are worked out at once, and kept
  const reached = new Float32Array(2 * table.parts.length)
  const beside = new Uint8Array(2 * table.parts.length)
  const asked = new Uint8Array(table.streets.length)
  const put = ({ m, dir }, end, left, right) => {
    const n = 2 * m + (dir > 0 ? 0 : 1)
    reached[n] = end
    beside[n] = (left ? 1 : 0) + (right ? 2 : 0)
  }
  const endOf = (k, m, dir) => {
    if (table.streets[k] && !asked[k]) {
      asked[k] = 1
      endsOf(k, put)
    }
    return reached[2 * m + (dir > 0 ? 0 : 1)]
  }
  const tell = (k, each = null) => {
    asked[k] = 1
    each?.(put)
  }
  return Object.assign(endOf, { besideOf: (m, dir) => beside[2 * m + (dir > 0 ? 0 : 1)], tell, letGo: () => free(reached, beside, asked) })
}

/**
 * Where the ramps of a surface begin, whose road is drawn after all that lies on the ground: { f, style, corners }, the
 * four corners of the road there as [x, y, height], left and right in turns, a little over it. `look`: which of the
 * looks; `pointOf` (vertex) and `heightOf` (feature, vertex) in metres.
 */
export function rampStarts (surface, look, pointOf, heightOf) {
  return surface.arms.filter(arm => arm.vertices).map(({ from: [ox, oy], f, style, dx, dy, halves, vertices, ends }) => {
    const [a, b] = vertices.map(pointOf)
    const [p, q] = vertices.map(v => heightOf(f, v))
    const ex = b[0] - a[0]
    const ey = b[1] - a[1]
    const corners = []
    for (const s of [-0.5, ends[look]]) for (const w of [halves[look], -halves[look]]) {
      const x = ox + dx * s - dy * w
      const y = oy + dy * s + dx * w
      const share = Math.max(0, Math.min(1, ((ox + dx * s - a[0]) * ex + (oy + dy * s - a[1]) * ey) / (ex * ex + ey * ey || 1)))
      corners.push([x, y, p + share * (q - p) + OVER_M])
    }
    return { f, style, corners }
  })
}

/**
 * The junctions of streets on decks: { surfaceOf (k): as `junctionsOf` gives one, or null }. One without a corner, as where a ramp leaves
 * an expressway, has none: the decks lie over one another there and their lines go on. `table`: with `decks` (`withStreets`).
 */
export function deckJunctions (layer, unit, table, looks) {
  const { surface } = surfacesOf(layer, unit, table, looks, {}, false, true)
  // (a ramp that leaves at a narrow angle has a wide one on its other side)
  const isCorner = angle => angle >= NARROW && angle <= Math.PI - NARROW
  return { surfaceOf: k => { const found = surface(k); return found && found.gaps.some(isCorner) ? found : null } }
}

/** The key of the drawing order of a surface among the ribbons (segments.js): over every road, under the rails. */
export const junctionKey = ({ order }) => order * 1000 + 16.5

/**
 * Lays a surface into the buffer of the ribbons for all the looks (roads.js). Its points lie there twice, one after
 * the other, and its triangles have one of each pair alone: so no shader takes it for a ribbon and draws lines on it.
 * `level`: with `surfaceAt` and `groundAt` the ground of the file and that which is drawn, `margin` and `face`.
 */
export function laySurface (buffer, surface, kind, cls, step, level = null) {
  const { x, y, arms, points: [own, model, plain] } = surface
  const heights = level && arms.map(arm => level.surfaceAt(arm.x, arm.y) + arm.up)
  const middle = level ? level.surfaceAt(x, y) : 0
  const count = own.length / 4
  const heightOf = i => (level ? heights[own[4 * i + 2]] + own[4 * i + 3] * (heights[(own[4 * i + 2] + 1) % arms.length] - heights[own[4 * i + 2]]) : 0)
  let pull = 0
  if (level) {
    pull = level.groundAt(x, y) - middle
    for (let i = 0; i < count; i++) {
      const px = own[4 * i]
      const py = own[4 * i + 1]
      const h = heightOf(i)
      // at its rim and halfway to it
      pull = Math.max(pull, level.groundAt(px, py) - h, level.groundAt((x + px) / 2, (y + py) / 2) - (middle + h) / 2)
    }
    pull = Math.max(0, pull) + level.margin
  }
  for (const nose of surface.noses ?? []) layNose(buffer, nose, kind, cls, step, level)
  const base = buffer.next
  const same = own === model && own === plain
  let p = buffer.positions.more(6 * (count + 1))
  let c = buffer.colours.more(6 * (count + 1))
  let s = buffer.asides.more(8 * (count + 1)) // 0 where the looks have a point in one place
  const places = buffer.positions.list
  const colours = buffer.colours.list
  const asides = buffer.asides.list
  for (let i = -1; i < count; i++) {
    const k = 4 * i
    const [px, py, h] = i < 0 ? [x, y, middle] : [own[k], own[k + 1], heightOf(i)]
    for (let twice = 0; twice < 2; twice++) {
      places[p++] = px
      places[p++] = h
      places[p++] = -py
      colours[c] = kind
      colours[c + 1] = 7
      c += 3
      if (!same && i >= 0) {
        asides[s] = step(model[k] - px)
        asides[s + 1] = step(py - model[k + 1])
        asides[s + 2] = step(plain[k] - px)
        asides[s + 3] = step(py - plain[k + 1])
      }
      s += 4
      if (level) buffer.pulls.push(pull)
    }
  }
  buffer.next += 2 * (count + 1)
  const cell = level?.cellAt?.(x, y)
  for (let i = 0; i < count; i++) {
    buffer.index.push3(base, base + 2 + 2 * i, base + 2 + 2 * ((i + 1) % count))
    buffer.cls.push(cls)
    if (buffer.cells) buffer.cells.push(cell)
  }
}

// Lays the needle between two streets that part, in the same way: from edge to edge, at the height either street has there. Where one lies
// so much higher than the other that a wall stands between them there is none.
function layNose (buffer, { points: [own, model, plain], middles }, kind, cls, step, level) {
  const heights = level ? own.filter((_, i) => i % 2).map((_, i) => level.surfaceAt(middles[2 * i], middles[2 * i + 1])) : null
  if (heights?.some((h, i) => i % 2 && Math.abs(h - heights[i - 1]) > level.face)) return
  const base = buffer.next
  const pull = level ? Math.max(0, ...heights.map((h, i) => level.groundAt(own[2 * i], own[2 * i + 1]) - h)) + level.margin : 0
  const cell = level?.cellAt?.(own[0], own[1])
  for (let i = 0; 2 * i < own.length; i++) {
    const px = own[2 * i]
    const py = own[2 * i + 1]
    for (let twice = 0; twice < 2; twice++) {
      buffer.positions.push3(px, heights ? heights[i] : 0, -py)
      buffer.colours.push3(kind, 7, 0)
      buffer.asides.push2(step(model[2 * i] - px), step(py - model[2 * i + 1]))
      buffer.asides.push2(step(plain[2 * i] - px), step(py - plain[2 * i + 1]))
      if (level) buffer.pulls.push(pull)
    }
    buffer.next += 2
  }
  // the numbers of the places on the one edge and on the other in turns, each there twice
  for (let i = 0; 2 * i + 4 < own.length; i++) {
    const [a, b, c] = i % 2 ? [i + 1, i, i + 2] : [i, i + 1, i + 2]
    buffer.index.push3(base + 2 * a, base + 2 * b, base + 2 * c)
    buffer.cls.push(cls)
    if (buffer.cells) buffer.cells.push(cell)
  }
}
