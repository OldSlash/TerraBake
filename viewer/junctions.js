// Where streets meet on the ground, as one paved surface (tested under Node).
//
// Every street is drawn by itself, one ribbon over the other, so that its lines and its kerbs run on through a
// crossing and the corners are square. Here a surface without lines is laid over the place where three or more ways of
// streets meet: it goes round through the ends of its arms, where the edges of the roads have left one another, and
// the corners between them, which are rounded. The roads beneath stay as they are, so that nothing opens where the
// surface ends. Junctions so near one another that no road is left between them are laid out to one another and
// make one surface together. What is mapped inside is drawn as before.
//
// The looks draw the same roads in other widths: a surface has the same points in all of them, in the same order.

import { lengthOf, listOf } from './lists.js'
import { edgeStates, segmentStyle } from './segments.js'

/** The classes that make a junction: a driveway or a footway does not break the road it comes to. */
const STREETS = new Set(['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'residential', 'unclassified', 'living_street', 'unknown'])
const [THROUGH, START] = [0, 1] // what a line does at a meeting point (meets.js)
const FARTHEST_M = 32 // from its middle a surface reaches along an arm
const BEND = Math.cos(12 * Math.PI / 180) // an arm is straight as far as its way turns by less
const STRAIGHT = 165 * Math.PI / 180 // two arms that part by more than this have no corner between them
const NARROW = 30 * Math.PI / 180 // and two by less are a fork, whose lines go on
const ARC = 3 // points of a corner
/** The radius of a corner by the narrower half of its two roads: [least, share of the half width, most], in metres. */
const CORNER = [3, 0.6, 7]
const OVER_M = 0.05 // the start of a ramp lies over the ramp
const STEEP = 0.15 // an arm that climbs more is no part of a surface
const LEFT_M = 3 // less road than this between two junctions is none

// The arms of streets at a point of a table: { m, f, dir, next, style, oneway, at, state }, the member and the way
// it goes, the vertex it goes to, its place in the layer's units and the state of its edge; null where it is no
// junction of three on the ground.
function armsOf (layer, { starts, vertices, along, does, features }) {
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
  const facts = f => {
    if (held.f === f) return held
    const street = isStreet(f)
    held = { f, style: styles[codeOf(f)], street, v0: layer.vertexOffsets[layer.partOffsets[f]], oneway: Boolean(columns.oneway && columns.oneway[f]), edges: null, heights: lengthOf(columns.zs, f) ? listOf(columns.zs, f) : null }
    return held
  }
  const edgesOf = fact => (fact.edges ??= edgeStates(layer, fact.f))
  const arms = k => {
    let count = 0
    for (let m = starts[k]; m < starts[k + 1]; m++) if (isStreet(features[m])) count += does[m] === THROUGH ? 2 : 1
    if (count < 3) return null
    const out = []
    for (let m = starts[k]; m < starts[k + 1]; m++) {
      const f = features[m]
      if (!isStreet(f)) continue
      const fact = facts(f)
      const { style, oneway, v0, heights } = fact
      const v = vertices[m]
      const lies = v => !heights || Number(heights[v - v0]) === 0
      if (!lies(v) || (along[m] && !lies(v + 1))) return null
      // an arm may climb from here, as where a ramp begins, but not go down
      const climb = v => (heights ? Math.max(0, Number(heights[v - v0]) / 10) : 0)
      const down = v => heights && Number(heights[v - v0]) < 0
      const at = along[m] ? [x[v] + along[m] * (x[v + 1] - x[v]), y[v] + along[m] * (y[v + 1] - y[v])] : [x[v], y[v]]
      for (const dir of does[m] === THROUGH ? [1, -1] : [does[m] === START ? 1 : -1]) {
        const next = dir > 0 ? v + 1 : along[m] ? v : v - 1
        const state = edgesOf(fact)[Math.min(next, next - dir) - v0]
        if (!state || state.tunnel || state.enclosed || state.bridge || down(next)) return null
        out.push({ m, f, dir, next, style, oneway, at, state, climb: climb(next) })
      }
    }
    return out
  }
  return Object.assign(arms, { facts: f => { const fact = facts(f); edgesOf(fact); return fact } })
}

/**
 * A table with what the surfaces need to know of the whole map, so that a part of it draws them the same: `streets`, which
 * points are junctions of streets on the ground, 0 for none, else the level it is drawn at, that of its highest arm, and
 * 128; and `ahead`, of every member how far it is to the next of them on its line along it and against it, in metres, 0
 * where there is none.
 */
export function withStreets (layer, table, unit) {
  const { starts, vertices, along, parts } = table
  const { x, y } = layer
  const arms = armsOf(layer, table)
  const streets = new Uint8Array(starts.length - 1)
  const on = [] // the members of streets there
  for (let k = 0; k < streets.length; k++) {
    const own = arms(k)
    if (!own) continue
    streets[k] = 128 + Math.max(-127, Math.min(127, Math.max(...own.map(arm => arm.state.order))))
    for (const { m } of own) if (on.at(-1) !== m) on.push(m)
  }
  const ahead = new Float32Array(2 * vertices.length)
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
        break
      }
    }
  }
  return { ...table, streets, ahead }
}

/** The junctions a table is asked for, in the order they are laid in, and what makes the surface of one, or null: they are
 * made one by one, since all of a city's at once would be a hundred thousand little lists. */
export function junctionPlan (layer, unit, table, looks, counts = {}) {
  const { streets, mine } = table
  const list = Uint32Array.from(streets.keys()).filter(k => streets[k] && (!mine || mine[k])).sort((a, b) => streets[a] - streets[b] || a - b)
  return { list, keyOf: k => junctionKey({ order: streets[k] - 128 }), surfaceOf: surfacesOf(layer, unit, table, looks, counts) }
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
  const surfaceOf = surfacesOf(layer, unit, table, looks, counts, ramps)
  const out = []
  for (let k = 0; k + 1 < table.starts.length; k++) {
    const surface = table.streets[k] && (!table.mine || table.mine[k]) ? surfaceOf(k) : null
    if (surface) out.push(surface)
  }
  return out
}

function surfacesOf (layer, unit, table, looks, counts, ramps = false) {
  const { parts, ahead } = table
  const { x, y, vertexOffsets } = layer
  const armsAt = armsOf(layer, table)
  const { facts } = armsAt
  // How far an arm goes straight on, and how far it is to the next junction, if that comes before: [way, next, dx, dy]
  const follow = arm => {
    const { m, f, dir, state } = arm
    const next = ahead[2 * m + (dir > 0 ? 0 : 1)] || Infinity
    const { edges, v0 } = facts(f)
    const p = parts[m]
    const [first, last] = [vertexOffsets[p], vertexOffsets[p + 1] - 1]
    let [px, py] = arm.at
    let [dx, dy] = [0, 0]
    let way = 0
    for (let v = arm.next; v >= first && v <= last; v += dir) {
      const [ex, ey] = [(x[v] - px) * unit, (y[v] - py) * unit]
      const long = Math.hypot(ex, ey)
      const e = (dir > 0 ? v - 1 : v) - v0
      if (edges[e] !== state && (edges[e].width !== state.width || edges[e].bridge || edges[e].tunnel)) break
      if (long > 0.05) {
        if (!way) [dx, dy] = [ex / long, ey / long]
        else if ((ex * dx + ey * dy) / long < BEND) break
      }
      // a junction inside this edge or at its end
      if (next <= way + long + 1e-3) return [next, true, dx, dy]
      way += long
      // with a ramp only as far as it climbs evenly
      if (arm.climb) break
      if (way > FARTHEST_M) break
      ;[px, py] = [x[v], y[v]]
    }
    return [way, false, dx, dy]
  }
  return k => {
    const arms = armsAt(k)
    if (!arms || (ramps && !arms.some(arm => arm.climb))) return null
    // the place of the point: that of the line of the highest class
    arms.sort((a, b) => b.style.rank - a.style.rank || a.m - b.m || b.dir - a.dir)
    const main = arms[0]
    const [cx, cy] = [main.at[0] * unit, main.at[1] * unit]
    for (const arm of arms) {
      arm.halves = looks.map(look => look.half(arm.style, arm.state, arm.oneway))
      const [way, next, dx, dy] = follow(arm)
      if (!(way > 0.5)) { counts.short = (counts.short ?? 0) + 1; return null }
      if (arm.climb > STEEP * way) { counts.steep = (counts.steep ?? 0) + 1; return null }
      Object.assign(arm, { way, joins: next, dx, dy, turn: Math.atan2(dy, dx), rises: arm.climb / way })
    }
    arms.sort((a, b) => a.turn - b.turn)
    const n = arms.length
    // the same way twice, as where a line is mapped twice: no way round
    for (let i = 0; i < n; i++) if (n > 1 && Math.abs(arms[(i + 1) % n].turn - arms[i].turn) < 0.02) { counts.twice = (counts.twice ?? 0) + 1; return null }
    const gaps = arms.map((arm, i) => {
      const other = arms[(i + 1) % n]
      return { arm, other, angle: ((other.turn - arm.turn) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) }
    })
    // most looks have a street as wide as the others
    const same = arms.every(arm => arm.halves.every(half => half === arm.halves[0]))
    const points = (same ? [0] : looks).map((_, look) => {
      const ends = arms.map(() => 0)
      const corners = gaps.map(({ arm, other, angle }, i) => {
        if (angle > STRAIGHT || angle < NARROW) return null
        const [w, u] = [arm.halves[look], other.halves[look]]
        const sin = Math.sin(angle)
        // how far along either arm the left edge of the one meets the right edge of the other
        const [s, t] = [(u + w * Math.cos(angle)) / sin, (w + u * Math.cos(angle)) / sin]
        const free = Math.min(arm.way - s, other.way - t, FARTHEST_M - Math.max(s, t))
        const wanted = Math.min(CORNER[2], Math.max(CORNER[0], CORNER[1] * Math.min(w, u) + 1.5))
        const reach = Math.min(wanted / Math.tan(angle / 2), free)
        if (reach < 0.2) return null
        ends[i] = Math.max(ends[i], s + reach)
        const j = (i + 1) % n
        ends[j] = Math.max(ends[j], t + reach)
        return { s: s + reach, t: t + reach, corner: [arm.dx * s - arm.dy * w, arm.dy * s + arm.dx * w] }
      })
      // an arm reaches at least past what crosses it, and all the way to a junction that is as near
      arms.forEach((arm, i) => {
        const across = Math.max(...arms.map((o, j) => (j === i ? 0 : o.halves[look] * Math.abs(Math.sin(o.turn - arm.turn)))))
        const end = Math.min(Math.max(ends[i], across), FARTHEST_M)
        ends[i] = arm.joins && arm.way < 2 * end + LEFT_M ? arm.way : Math.min(end, arm.way)
      })
      const list = []
      const xOf = ({ dx, dy }, s, w) => cx + dx * s - dy * w
      const yOf = ({ dx, dy }, s, w) => cy + dy * s + dx * w
      arms.forEach((arm, i) => {
        const w = arm.halves[look]
        list.push(xOf(arm, ends[i], -w), yOf(arm, ends[i], -w), i, 0, xOf(arm, ends[i], w), yOf(arm, ends[i], w), i, 0)
        const { angle } = gaps[i]
        if (angle > STRAIGHT) return
        const j = (i + 1) % n
        const [s, t, u] = [corners[i]?.s ?? ends[i], corners[i]?.t ?? ends[j], -arms[j].halves[look]]
        const [ax, ay, bx, by] = [xOf(arm, s, w), yOf(arm, s, w), xOf(arms[j], t, u), yOf(arms[j], t, u)]
        const bend = corners[i]?.corner
        for (let a = 0; a <= ARC; a++) {
          const h = a / ARC
          // the curve that leaves either edge along it: near enough to a circle
          if (bend) list.push((1 - h) * (1 - h) * ax + 2 * h * (1 - h) * (cx + bend[0]) + h * h * bx, (1 - h) * (1 - h) * ay + 2 * h * (1 - h) * (cy + bend[1]) + h * h * by, i, h)
          else list.push((1 - h) * ax + h * bx, (1 - h) * ay + h * by, i, h)
        }
      })
      return { list, ends }
    })
    while (points.length < looks.length) points.push(points[0])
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
      arms: arms.map((arm, i) => ({ x: cx + arm.dx * points[0].ends[i], y: cy + arm.dy * points[0].ends[i], up: arm.rises * points[0].ends[i], m: arm.m, dir: arm.dir, ends: points.map(({ ends }) => ends[i]), ...(arm.climb && { f: arm.f, style: arm.style, dx: arm.dx, dy: arm.dy, halves: arm.halves, vertices: [Math.min(arm.next, arm.next - arm.dir), Math.max(arm.next, arm.next - arm.dir)] }) }))
    }
  }
}

/**
 * Where the ramps of a surface begin, whose road is drawn after all that lies on the ground: { f, style, corners }, the
 * four corners of the road there as [x, y, height], left and right in turns, a little over it. `look`: which of the
 * looks; `pointOf` (vertex) and `heightOf` (feature, vertex) in metres.
 */
export function rampStarts (surface, look, pointOf, heightOf) {
  return surface.arms.filter(arm => arm.vertices).map(({ f, style, dx, dy, halves, vertices, ends }) => {
    const [a, b] = vertices.map(pointOf)
    const [p, q] = vertices.map(v => heightOf(f, v))
    const [ex, ey] = [b[0] - a[0], b[1] - a[1]]
    const corners = []
    for (const s of [-0.5, ends[look]]) for (const w of [halves[look], -halves[look]]) {
      const [x, y] = [surface.x + dx * s - dy * w, surface.y + dy * s + dx * w]
      const share = Math.max(0, Math.min(1, ((surface.x + dx * s - a[0]) * ex + (surface.y + dy * s - a[1]) * ey) / (ex * ex + ey * ey || 1)))
      corners.push([x, y, p + share * (q - p) + OVER_M])
    }
    return { f, style, corners }
  })
}

/** The key of the drawing order of a surface among the ribbons (segments.js): over every road, under the rails. */
export const junctionKey = ({ order }) => order * 1000 + 16.5

/**
 * Lays a surface into the buffer of the ribbons for all the looks (roads.js). Its points lie there twice, one after
 * the other, and its triangles have one of each pair alone: so no shader takes it for a ribbon and draws lines on it.
 * `level`: with `surfaceAt` and `groundAt` the ground of the file and that which is drawn, and `margin`.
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
    for (let i = 0; i < count; i++) pull = Math.max(pull, level.groundAt(own[4 * i], own[4 * i + 1]) - heightOf(i))
    pull = Math.max(0, pull) + level.margin
  }
  const base = buffer.next
  const same = own === model && own === plain
  let p = buffer.positions.more(6 * (count + 1))
  let c = buffer.colours.more(6 * (count + 1))
  let s = buffer.asides.more(8 * (count + 1)) // 0 where the looks have a point in one place
  const [places, colours, asides] = [buffer.positions.list, buffer.colours.list, buffer.asides.list]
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
