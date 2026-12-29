// Where the lane lines of a road run, for both that draw them: the natural look, whose shader paints them on the
// ribbon (natural-materials.js), and the road markings (markings.js). Pure functions, tested under Node.
//
// A line stops where the surface of a junction begins (junctions.js) and goes on behind it. Its dashes are counted from
// the middle between two such openings, so that they are alike at both, and there lies the middle of a dash or of a gap,
// whichever leaves the last dash whole; over a way so short that it is a part of the crossing there is no line at all.

import { LEVEL } from './drape.js'
import { free } from './free.js'
import { openingsOf } from './junctions.js'
import { segmentStyle } from './segments.js'

/** Metres from one dash to the next, how long one is as the natural look has it, the least way between two openings that
 * has lines, and the least width of a road that has any: two lanes. */
export const LANE_M = { period: 10, dash: 5.2, least: 20, two: 5.5 }
/** The code of a place on a ribbon: how far it is from one dash to the next, in this many steps, or that there is no line. */
export const NO_LANE = 63

const within = (v, by) => ((v % by) + by) % by

// Whether an opening cuts a dash by more than a hand's breadth or two, where one has its middle `from` metres before it.
const cuts = from => { const s = within(from, LANE_M.period); return s < LANE_M.dash / 2 - 0.21 || s > LANE_M.period - LANE_M.dash / 2 - 0.001 }

/**
 * The runs of the lines of a road that is `long` metres long, whose openings are `gaps`, [from, to] in metres along it, in
 * their order: [{ from, to, middle }], `middle` a place where a dash has its middle, or null where no line is drawn.
 */
export function runsOf (gaps, long) {
  const out = []
  const put = (from, to, opens, closes) => {
    const way = to - from
    if (way < 0.05) return
    let middle = (from + to) / 2
    if (opens && closes) {
      if (way < LANE_M.least) middle = null
      else if (cuts(way / 2)) middle += LANE_M.period / 2
    } else if (opens || closes) {
      // from an end of the line, where another may go on, with half a gap; so does that one
      if (way < LANE_M.dash) middle = null
      else {
        const end = opens ? to : from
        middle = cuts(way + LANE_M.period / 2) ? end : end + LANE_M.period / 2
      }
    } else middle = from + LANE_M.period / 2
    out.push({ from, to, middle })
  }
  let at = 0
  let opens = false
  for (const [from, to] of gaps) {
    if (from > at) put(at, Math.min(from, long), opens, true)
    at = Math.max(at, to)
    opens = true
  }
  if (at < long) put(at, long, opens, false)
  return out
}

/** How far the place `s` metres along is from one dash to the next, 0 to 1, the middle of a dash at a half. */
export const laneAt = (s, middle) => within((s - middle) / LANE_M.period + 0.5, 1)

/** The openings in the lines of every road of a layer: `gaps` (feature) -> [[from, to], ...] in metres from its first vertex, its
 * parts one after another. `table`, `looks`: as `junctionsOf` takes them, of which the first look counts. */
export class Lanes {
  constructor (layer, unit, table, looks) {
    const { starts, features } = table
    Object.assign(this, { layer, unit, table, look: looks[0], endOf: openingsOf(layer, unit, table, looks) })
    // the members of the meeting points by their line
    const first = this.first = new Uint32Array(layer.featureCount + 1)
    const each = put => { for (let k = 0; k + 1 < starts.length; k++) for (let m = starts[k]; m < starts[k + 1]; m++) put(m, features[m], k) }
    each((m, f) => { first[f + 1]++ })
    for (let f = 0; f < layer.featureCount; f++) first[f + 1] += first[f]
    const at = first.slice()
    this.members = new Uint32Array(first[layer.featureCount])
    this.points = new Uint32Array(this.members.length)
    each((m, f, k) => { this.members[at[f]] = m; this.points[at[f]++] = k })
  }

  /** Gives back what it knows of the whole layer; it must not be used again. */
  letGo () {
    free(this.first, this.members, this.points)
    this.endOf.letGo()
  }

  /** How far every vertex of a line lies from its first, its parts one after another. */
  along (f) {
    const { layer: { x, y, partOffsets, vertexOffsets }, unit } = this
    const out = []
    let s = 0
    for (let p = partOffsets[f]; p < partOffsets[f + 1]; p++) {
      for (let v = vertexOffsets[p]; v < vertexOffsets[p + 1]; v++) {
        if (v > vertexOffsets[p]) s += Math.hypot(x[v] - x[v - 1], y[v] - y[v - 1]) * unit
        out.push(s)
      }
    }
    return out
  }

  /** The openings, and in the third and fourth place of each whether other streets come in on its left and on its right: 0 for
   * nowhere, 1 before and 2 behind the junction, 3 on both. */
  gaps (f, along = this.along(f)) {
    const { layer, table, first, members, points, endOf } = this
    const v0 = layer.vertexOffsets[layer.partOffsets[f]]
    const out = []
    for (let i = first[f]; i < first[f + 1]; i++) {
      if (!table.streets[points[i]]) continue
      const m = members[i]
      const v = table.vertices[m] - v0
      const at = along[v] + (table.along[m] ? table.along[m] * (along[v + 1] - along[v]) : 0)
      const ahead = endOf(points[i], m, 1)
      const back = endOf(points[i], m, -1)
      // the left of the way back is the right of the line
      const on = endOf.besideOf(m, 1)
      const from = endOf.besideOf(m, -1)
      if (ahead || back) out.push([at - back, at + ahead, (from >> 1) + 2 * (on & 1), (from & 1) + (on & 2), at])
    }
    return out.sort((a, b) => a[0] - b[0])
  }

  /** Where drives, tracks and walks that end at a road come in on its left and on its right, over its own edge: [from, to, left, right, tall], the third and
   * fourth whether on that side, `tall` the most metres between it and the ground there that such a way climbs to come to its height (drape.js `leanTo`). `half`: half its width. */
  mouths (f, along, half) {
    const { layer: { x, y, kind, columns, partOffsets, vertexOffsets, featureCount }, unit, table, first, members, points, look } = this
    const v0 = vertexOffsets[partOffsets[f]]
    const out = []
    const way = (v, w) => {
      const dx = x[w] - x[v]
      const dy = y[w] - y[v]
      const long = Math.hypot(dx, dy) || 1
      return [dx / long, dy / long]
    }
    for (let i = first[f]; i < first[f + 1]; i++) {
      const m = members[i]
      const k = points[i]
      const v = table.vertices[m]
      const at = along[v - v0] + (table.along[m] ? table.along[m] * (along[v - v0 + 1] - along[v - v0]) : 0)
      const last = v + 1 - v0 >= along.length
      for (let n = table.starts[k]; n < table.starts[k + 1]; n++) {
        const g = table.features[n]
        if (g === f || g >= featureCount || kind[g] === 2 || !table.does[n]) continue
        const w = table.vertices[n]
        const [ax, ay] = way(w, table.does[n] === 1 ? w + 1 : w - 1)
        // the piece of the road on the side to which it leans
        const on = last ? way(v - 1, v) : way(v, v + 1)
        const before = v > v0 && !table.along[m] ? way(v - 1, v) : on
        const [dx, dy] = ax * on[0] + ay * on[1] < 0 ? before : on
        const sine = dx * ay - dy * ax
        if (Math.abs(sine) < 0.3) continue
        const own = look.half(segmentStyle(kind[g], columns.class ? columns.class[g] : 0), NO_SPAN, Boolean(columns.oneway && columns.oneway[g])) / Math.abs(sine)
        const middle = at + half * (dx * ax + dy * ay) / Math.abs(sine)
        // an end that is cut has its height
        const square = table.square[2 * n + (table.does[n] === 1 ? 0 : 1)]
        const tall = square ? (0.45 * this.along(g).at(-1) - Math.min(12, half / Math.max(0.35, Math.abs(sine)))) / LEVEL.steep : Infinity
        out.push([middle - own, middle + own, sine > 0, sine < 0, tall])
      }
    }
    return out
  }
}
const NO_SPAN = { tunnel: false, bridge: false, enclosed: false, order: 0, width: 0 }
