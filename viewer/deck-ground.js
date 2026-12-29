// The ground a bridge over a cut or a valley stands on, as a pure function over the reader's arrays (tested
// under Node).
//
// The file says how high a deck lies over level ground: it climbs so far that what runs beneath it has room.
// Where the elevation data has the cut in which that runs, the room is there already, and the deck lies as level
// as its streets; to climb once more would build a hill where there is none. And the pieces of one crossing,
// each on the ground beneath its own ends, would stand at as many heights as there are pieces.
//
// So the decks that hang together, over at most `FAR_M`, have one ground: it lies at that of the streets where they
// come down to it, and between these places it runs as a sheet held at them would. Over it they are as high as the
// file says; but where the land beneath most of the bridge lies lower than the streets, by so much lower as that does, if
// what they cross over still has room, and what leads up to it.

import { edgeStates, segmentStyle } from './segments.js'
import { Grow } from './grow.js'
import { lengthOf, listOf } from './lists.js'

/** The longest way across decks that hang together and have one ground, in metres. */
export const FAR_M = 400
const DEEP_M = 2 // so much lower than the streets the land beneath is a cut
const SHARE = 0.5 // of the bridge that lies over it
const GRADE = 0.05 // at which a deck comes down on either side of what it crosses over
// from the surface of what runs beneath to that of the deck: roads, railways, walks
const ROOM_M = [5, 6, 2.5]
const OVER_M = 0.1 // a deck lies at least so high over the land, if the file has it that high
const CELL_M = 32
const EXACT_M = 1e-3
const SWEEPS = 400

const spread = (i, j) => { const k = Math.imul(i, 0x9e3779b1) ^ Math.imul(j, 0x85ebca6b); return (k ^ (k >>> 15)) & 65535 }

/**
 * The bases (m) of the vertices of such decks: { vertices, bases }, the vertices in their order. `table`: the
 * points where the lines meet (meets.js); `ground`: a Ground of drape.js.
 */
export function deckGround (layer, unit, ground, table) {
  const { partOffsets, vertexOffsets, x, y } = layer
  const zs = layer.columns.zs
  const runs = raisedRuns(layer)
  const none = { vertices: new Uint32Array(0), bases: new Float64Array(0) }
  if (!runs.list.length) return none

  // the runs that meet, off the ground, are one
  const parent = Int32Array.from(runs.list, (_, k) => k)
  const root = k => { while (parent[k] !== k) k = parent[k] = parent[parent[k]]; return k }
  const { starts, vertices, along } = table
  const points = [] // those of raised lines, with a run that meets there
  const meets = new Uint8Array(runs.list.length) // which ends of a run lie at such a point
  for (let k = 0; k + 1 < starts.length; k++) {
    let first = -1
    for (let m = starts[k]; m < starts[k + 1]; m++) {
      const v = vertices[m]
      const run = runs.of[v]
      if (run < 0 || (along[m] && runs.of[v + 1] !== run)) continue
      if (first < 0) first = run
      const a = root(first)
      const b = root(run)
      parent[Math.max(a, b)] = Math.min(a, b)
      if (along[m]) continue
      if (v === runs.list[run].from) meets[run] |= 1
      if (v === runs.list[run].to) meets[run] |= 2
    }
    if (first >= 0) points.push([k, first])
  }
  const groups = new Map()
  runs.list.forEach((run, k) => {
    const r = root(k)
    let group = groups.get(r)
    if (!group) groups.set(r, group = { runs: [], points: [], bad: false, bridge: false, x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity })
    run.group = group
    group.runs.push(run)
    group.bad ||= run.bad
    group.bridge ||= run.bridge
    for (let v = run.from; v <= run.to; v++) {
      group.x0 = Math.min(group.x0, x[v])
      group.y0 = Math.min(group.y0, y[v])
      group.x1 = Math.max(group.x1, x[v])
      group.y1 = Math.max(group.y1, y[v])
    }
    run.meets = meets[k]
  })
  // (not the first raised line at the point: one that comes down on the edge the point lies on does not meet the others there)
  for (const [k, run] of points) runs.list[run].group.points.push(k)

  const place = v => [x[v] * unit, y[v] * unit]
  const surface = v => ground.surfaceAt(...place(v))
  const chosen = []
  for (const group of groups.values()) {
    if (group.bad || !group.bridge || Math.hypot(group.x1 - group.x0, group.y1 - group.y0) * unit > FAR_M) continue
    // where it comes down to the streets, and the ends that nothing meets
    group.ties = []
    for (const run of group.runs) {
      if (run.before) group.ties.push([run.from, run.from - 1, surface(run.from - 1)])
      else if (!(run.meets & 1)) group.ties.push([run.from, run.from, ground.anchorAt(...place(run.from))])
      if (run.after) group.ties.push([run.to, run.to + 1, surface(run.to + 1)])
      else if (!(run.meets & 2)) group.ties.push([run.to, run.to, ground.anchorAt(...place(run.to))])
    }
    if (!group.ties.length) continue
    const streets = group.ties.reduce((sum, tie) => sum + tie[2], 0) / group.ties.length
    // how much of the bridge lies over land that much lower
    let all = 0
    let deep = 0
    let depth = 0
    for (const run of group.runs) {
      for (let v = run.from; v < run.to; v++) {
        if (!run.edges[v - run.v0].bridge) continue
        const long = Math.hypot(x[v + 1] - x[v], y[v + 1] - y[v]) * unit
        all += long
        const down = streets - ground.surfaceAt((x[v] + x[v + 1]) / 2 * unit, (y[v] + y[v + 1]) / 2 * unit)
        if (!(down >= DEEP_M)) continue
        deep += long
        depth += down * long
      }
    }
    group.depth = deep ? depth / deep : 0
    if (deep >= SHARE * all) chosen.push(group)
  }
  if (!chosen.length) return none

  const needs = needsOf(layer, unit, ground, chosen, runs)
  const found = []
  for (const group of chosen) {
    const sheet = sheetOf(layer, unit, group, table, runs)
    const from = []
    for (const run of group.runs) for (let v = run.from; v <= run.to; v++) if (needs.has(v)) from.push([...place(v), needs.get(v)])
    for (const run of group.runs) {
      for (let v = run.from; v <= run.to; v++) {
        const z = run.zs[v - run.v0]
        const base = sheet.get(v)
        const [px, py] = place(v)
        let high = Math.max(base, base + z - group.depth, ground.surfaceAt(px, py) + Math.min(z, OVER_M))
        for (const [qx, qy, need] of from) high = Math.max(high, need - GRADE * Math.hypot(px - qx, py - qy))
        found.push([v, Math.min(high, base + z) - z])
      }
    }
  }
  found.sort((a, b) => a[0] - b[0])
  return { vertices: Uint32Array.from(found, f => f[0]), bases: Float64Array.from(found, f => f[1]) }

  // Per line the stretches off the ground: { of: vertex -> run or -1, list: [{ f, v0, zs, edges, from, to, before,
  // after, bad, bridge }] }, `before` and `after` whether the line goes on on the ground there.
  function raisedRuns () {
    const of = new Int32Array(x.length).fill(-1)
    const list = []
    for (let f = 0; f < layer.featureCount; f++) {
      if (!lengthOf(zs, f)) continue
      const own = listOf(zs, f).map(z => Number(z) / 10)
      if (!own.some(z => z > 0)) continue
      const edges = edgeStates(layer, f)
      const v0 = vertexOffsets[partOffsets[f]]
      for (let p = partOffsets[f]; p < partOffsets[f + 1]; p++) {
        const a = vertexOffsets[p]
        const b = vertexOffsets[p + 1] - 1
        for (let v = a; v <= b; v++) {
          if (!(own[v - v0] > 0)) continue
          const run = { f, v0, zs: own, edges, from: v, to: v, before: v > a, after: false, bad: false, bridge: false }
          while (run.to < b && own[run.to + 1 - v0] > 0) run.to++
          run.after = run.to < b
          run.bad = Boolean((run.before ? own[v - 1 - v0] < 0 : layer.cutStart?.[p]) || (run.after ? own[run.to + 1 - v0] < 0 : layer.cutEnd?.[p]))
          for (let e = v - v0; e < run.to - v0; e++) {
            run.bridge ||= edges[e].bridge
            run.bad ||= edges[e].tunnel
          }
          of.fill(list.length, v, run.to + 1)
          list.push(run)
          v = run.to
        }
      }
    }
    return { of, list }
  }
}

// How high the surface of the decks of the `groups` must lie over what they cross over, for both ends of
// every edge that does: vertex -> metres.
function needsOf (layer, unit, ground, groups, runs) {
  const { partOffsets, vertexOffsets, x, y } = layer
  const cell = CELL_M / unit
  const out = new Map()
  const heads = new Int32Array(65536).fill(-1)
  const next = new Grow(Int32Array)
  const edges = new Grow(Int32Array)
  const cells = (v, visit) => {
    for (let i = Math.floor(Math.min(x[v], x[v + 1]) / cell); i <= Math.floor(Math.max(x[v], x[v + 1]) / cell); i++) {
      for (let j = Math.floor(Math.min(y[v], y[v + 1]) / cell); j <= Math.floor(Math.max(y[v], y[v + 1]) / cell); j++) visit(spread(i, j))
    }
  }
  for (const group of groups) {
    for (const run of group.runs) {
      for (let v = run.from; v < run.to; v++) {
        if (run.edges[v - run.v0].bridge) cells(v, k => { next.push(heads[k]); edges.push(v); heads[k] = next.length - 1 })
      }
    }
  }
  for (let f = 0; f < layer.featureCount; f++) {
    let own = null
    for (let p = partOffsets[f]; p < partOffsets[f + 1]; p++) {
      for (let v = vertexOffsets[p]; v + 1 < vertexOffsets[p + 1]; v++) {
        cells(v, k => {
          for (let n = heads[k]; n >= 0; n = next.list[n]) cross(edges.list[n], v)
        })
      }
    }

    function cross (u, v) {
      const ax = x[u + 1] - x[u]
      const ay = y[u + 1] - y[u]
      const bx = x[v + 1] - x[v]
      const by = y[v + 1] - y[v]
      const across = ax * by - ay * bx
      if (across === 0) return
      const cx = x[v] - x[u]
      const cy = y[v] - y[u]
      const s = (cx * by - cy * bx) / across
      const t = (cx * ay - cy * ax) / across
      if (!(s >= 0 && s <= 1 && t >= 0 && t <= 1)) return
      const deck = runs.list[runs.of[u]]
      if (runs.of[v] >= 0 && runs.list[runs.of[v]].group === deck.group) return
      own ??= { v0: vertexOffsets[partOffsets[f]], edges: edgeStates(layer, f), zs: lengthOf(layer.columns.zs, f) ? listOf(layer.columns.zs, f).map(z => Number(z) / 10) : null }
      const e = v - own.v0
      if (own.edges[e].tunnel || own.edges[e].enclosed) return
      const low = own.zs ? own.zs[e] + t * (own.zs[e + 1] - own.zs[e]) : 0
      const high = deck.zs[u - deck.v0] + s * (deck.zs[u + 1 - deck.v0] - deck.zs[u - deck.v0])
      if (low > high - 0.5) return
      const { group, light } = segmentStyle(layer.kind[f], layer.columns.class ? layer.columns.class[f] : 0)
      const need = ground.surfaceAt((x[v] + t * bx) * unit, (y[v] + t * by) * unit) + low + ROOM_M[group === 'rail' ? 1 : light ? 2 : 0]
      for (const w of [u, u + 1]) if (!(out.get(w) >= need)) out.set(w, need)
    }
  }
  return out
}

// The ground under the vertices of a group: at its ties that of the streets, elsewhere the mean of its neighbours by
// how near they are, as a sheet that is held at the ties: vertex -> metres.
function sheetOf (layer, unit, group, table, runs) {
  const { x, y } = layer
  const number = new Map()
  const same = []
  const find = k => { while (same[k] !== k) k = same[k]; return k }
  for (const run of group.runs) for (let v = run.from; v <= run.to; v++) { number.set(v, same.length); same.push(same.length) }
  const links = []
  const link = (a, b, long) => { if (find(a) !== find(b)) links.push([a, b, 1 / Math.max(long, 0.1)]) }
  // the vertices at one point are one; a line that goes on through it in the middle of an edge is tied to it
  const middle = []
  for (const k of group.points) {
    let first = -1
    for (let m = table.starts[k]; m < table.starts[k + 1]; m++) {
      const v = table.vertices[m]
      const t = table.along[m]
      if (runs.of[v] < 0 || (t && runs.of[v + 1] !== runs.of[v])) continue
      if (t) { middle.push([k, v, t]); continue }
      const n = find(number.get(v))
      if (first >= 0) same[Math.max(first, n)] = Math.min(first, n)
      first = first < 0 ? n : Math.min(first, n)
    }
    if (first < 0) { first = same.length; same.push(first) }
    for (const own of middle) if (own[0] === k) own[0] = -1 - first
  }
  const away = (v, w) => Math.hypot(x[w] - x[v], y[w] - y[v]) * unit
  for (const run of group.runs) for (let v = run.from; v < run.to; v++) link(number.get(v), number.get(v + 1), away(v, v + 1))
  for (const [k, v, t] of middle) {
    const long = away(v, v + 1)
    link(-1 - k, number.get(v), t * long)
    link(-1 - k, number.get(v + 1), (1 - t) * long)
  }
  const count = same.length
  const weight = new Float64Array(count)
  const pull = new Float64Array(count)
  const near = Array.from({ length: count }, () => [])
  for (const [a, b, w] of links) {
    const i = find(a)
    const j = find(b)
    near[i].push(j, w)
    near[j].push(i, w)
    weight[i] += w
    weight[j] += w
  }
  let mean = 0
  for (const [v, tie, height] of group.ties) {
    const w = 1 / Math.max(away(v, tie), 0.1)
    const i = find(number.get(v))
    weight[i] += w
    pull[i] += w * height
    mean += height / group.ties.length
  }
  const at = new Float64Array(count).fill(mean)
  for (let sweep = 0; sweep < SWEEPS; sweep++) {
    let most = 0
    for (let i = 0; i < count; i++) {
      if (same[i] !== i || !weight[i]) continue
      let sum = pull[i]
      for (let n = 0; n < near[i].length; n += 2) sum += near[i][n + 1] * at[near[i][n]]
      const now = sum / weight[i]
      // a little farther than that, which comes to the end sooner
      const step = 1.6 * (now - at[i])
      at[i] += step
      most = Math.max(most, Math.abs(step))
    }
    if (most < EXACT_M) break
  }
  const out = new Map()
  for (const [v, n] of number) out.set(v, at[find(n)])
  return out
}
