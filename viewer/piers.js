// Where the piers of the decks stand, as a pure function over the decks of `segmentPart` (tested under Node).
//
// A bridge has one row of them for all its lines: the decks that touch at one height are one body, whose widest line
// places them, in the middle of the whole. Over water they stand at the banks and on islands, and where the way
// between two of these is longer than the longest span at equal parts of it; on land at a fixed step, rails above a
// street at a wider one than on their own ground. None stands on a
// road, walk or railway beneath, on the ground, in a trench, on a ramp or on a lower deck: it comes to stand beside it,
// narrower or as two columns, a little farther along, or is left out. Nothing here knows the loaded tiles or the look but
// by the decks themselves.

import { bridgesOf, stepOf } from './arches.js'
import { Buckets, Grow } from './grow.js'
import { PIER_MIN_M, PIER_SPACING_M } from './segments.js'

/** The longest span over water of a road, of rails and of a walk, in metres; `far`: over a water wider than
 * PIER_WIDE_M, which bridges cross on many piers. */
export const PIER_SPAN_M = { road: 90, rail: 60, light: 45, far: 45 }
export const PIER_WIDE_M = 300
/** How far along its deck a pier reaches under rails, under a road, and what a row of frames is made of. */
export const PIER_ALONG = [1.2, 1.5, 2.2]
const ACROSS = 0.4 // of the width of the whole deck, that a pier has on land,
const ACROSS_WET = 0.7 // and in the water
const LEAST = 2 // m, the least a pier is wide,
const LEAST_BESIDE = 1.2 // and one that has little room beside a road
const TOUCH = 0.8 // m, two decks nearer than this are one body
const LEVEL = 0.6 // m, the most their tops differ
const ALONG = 0.97 // the least cosine between lines that run side by side
const CLEAR = 0.8 // m, a pier keeps from the edge of a road beneath,
const CLOSE = 0.2 // and from that of a raised walk, which often runs right beside the columns of a railway
const STOREY = 4 // m beside a deck where columns of the storey above still stand on it
const NONE = []
const TABLE = 1e6 // squares, up to which a table finds them
const CELL = 40 // m, of the grid of the decks,
const ACROSS_ALL = 16 // and how far from its edge a line of the same whole deck is found
/** How far along its deck a pier is looked for where it has no room: under a high beam bridge, and under a road and any other over
 * a ramp or a trench. */
const FARTHER = [[4, -4, 8, -8, 12, -12], [4, -4, 8, -8], [4, -4]]
/** The head of a pier on land, out to both edges of the deck: how high it is, how high at least, how much room it leaves above a
 * roadway, how much wider than the pier it is at least, and the steps in which it is looked for to either side. */
const HEAD = { high: 1.2, least: 0.5, room: 4.5, wider: 0.6, step: 1 }
/** A row of frames, on which rails stand where the very middle of the street they follow is a trench with lanes, and nowhere
 * else: the step between them, the one in which such a street is looked for, how long the street is like that at least, the least cosine between it and the rails, how deep
 * the trench lies there, half the width of what is a walk and no roadway, how far beside the trench a carriageway begins, how
 * wide it is at least and at most, how wide a column is, how far the beam reaches past it, the width of the street to the
 * height of the beam, how high a line may lie above another on the same beam, how far a house keeps off, and how far a side street. */
const ROW = { every: 30, look: 5, long: 60, along: 0.94, deep: 1, walk: 1.2, beside: 4, narrow: 4, wide: 16, column: 2.2, past: 0.4, beam: 8, blocks: 6, house: 2, corner: 3 }
/** A column on the line between two carriageways that run along beneath a deck and whose drawn edges leave no strip: how wide it is,
 * how far the edges overlap there at most, how far into the lanes of a ramp such a column stands, how narrow a carriageway is that
 * still gives way to it (the bed of a track is narrower), and how much of the deck reaches beyond it at least. */
const ROW_FAR = 40 // m, as far as the kerbs of a street with such a row lie from the middle of its trench, at most
const SEAM = { wide: 1.5, overlap: 1.5, deep: 0.8, narrow: 6, rim: 0.6 }
/** The numbers `visit(take)` gives by squares of `CELL` metres, as `Buckets` has them, for the edges in `all`: the number of a square
 * comes from a table where the map is not too large for one. */
class Squares {
  constructor (visit, all, fields) {
    let x0 = Infinity
    let y0 = Infinity
    let x1 = -Infinity
    let y1 = -Infinity
    for (let k = 0; k < all.length; k += fields) {
      for (let i = k; i < k + 4; i += 2) {
        x0 = Math.min(x0, all[i])
        x1 = Math.max(x1, all[i])
        y0 = Math.min(y0, all[i + 1])
        y1 = Math.max(y1, all[i + 1])
      }
    }
    // (no deck is wider than that)
    const gx0 = Math.floor(x0 / CELL) - 2
    const gy0 = Math.floor(y0 / CELL) - 2
    const wide = Math.floor(x1 / CELL) + 3 - gx0
    const high = Math.floor(y1 / CELL) + 3 - gy0
    if (wide * high > TABLE) {
      const { ids, ends, values } = new Buckets(take => visit((gx, gy, value) => take(gx * 1000003 + gy, value)))
      Object.assign(this, { ends, values, size: ids.size, at: (gx, gy) => ids.find(gx * 1000003 + gy) })
      return
    }
    const table = new Int32Array(wide * high)
    const ends = new Uint32Array(wide * high)
    let size = 0
    visit((gx, gy) => {
      const c = (gy - gy0) * wide + gx - gx0
      table[c] ||= ++size
      ends[table[c] - 1]++
    })
    for (let id = 1; id < size; id++) ends[id] += ends[id - 1]
    const values = new Uint32Array(size && ends[size - 1])
    const next = new Uint32Array(size)
    for (let id = 1; id < size; id++) next[id] = ends[id - 1]
    visit((gx, gy, value) => { values[next[table[(gy - gy0) * wide + gx - gx0] - 1]++] = value })
    Object.assign(this, { ends, values, size, at: (gx, gy) => (gx < gx0 || gy < gy0 || gx >= gx0 + wide || gy >= gy0 + high ? -1 : table[(gy - gy0) * wide + gx - gx0] - 1) })
  }
}

/** Things in an order, the first of which is taken again and again. */
class Queue {
  constructor (list, order) {
    Object.assign(this, { list: [], order })
    for (const thing of list) this.push(thing)
  }

  push (thing) {
    const { list, order } = this
    let k = list.length
    for (; k; k = (k - 1) >> 1) {
      const above = (k - 1) >> 1
      if (order(list[above], thing) <= 0) break
      list[k] = list[above]
    }
    list[k] = thing
  }

  pop () {
    const { list, order } = this
    const first = list[0]
    const last = list.pop()
    if (!list.length) return first
    let k = 0
    for (;;) {
      let next = 2 * k + 1
      if (next + 1 < list.length && order(list[next + 1], list[next]) < 0) next++
      if (next >= list.length || order(list[next], last) >= 0) break
      list[k] = list[next]
      k = next
    }
    list[k] = last
    return first
  }
}

/** How long a road or rails may hang between two supports before one is looked for that stands off its middle or in a ramp, the steps
 * in which one is looked for along them, and how far along. */
const HANG = 60
const LOOK = 4
const DOOR = 2 // m before a house, that columns looked for so keep free
const SHARED = 3.2 // m, how far the tops of tracks side by side may differ that stand on one column
const NEXT = [0, 6, -6, 12, -12]
/** Rails above a street stand on single columns as far apart as those of a road, a viaduct on its own ground on as many as
 * `PIER_SPACING_M.rail` says: on how many places at the wider step to either side it is looked whether a street runs beneath. */
const STREET_SIDES = 2
const ROW_WIDE = 10 // m to either side, where the piers of tracks side by side stand at the same places
const ROW_HANG = 50 // m, for one column missing in such a row is seen
const AMID = { reach: 15, across: 0.5 } // m to the roads on both sides of an island, and the least sine between them and the deck
const [WET_STEP, FAR_STEP, FARTHEST] = [2.5, 5, 1500] // m, steps along a deck and to the shore, and the farthest one looks for it

const [AX, AY, BX, BY, TA, TB, HALF, THICK, DECK, FIELDS] = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]

/**
 * The piers under decks { points: [{ y, b }], xs, ys, deckThickness, half, cls, spacing, rail, bare } in metres; one with
 * the `spacing` 0 is a ramp or a trench, which has none of its own, or with no `lanes` the outline of a surface (deck-plate.js), which
 * columns keep off and no head ends at, and one with a negative one the tunnel a trench goes on as. `pieces`: gives the ribbons on the ground, five numbers each: both ends and half the width in units; `groundAt` (x, y) -> metres; `isWet` (x, y):
 * whether water lies there; `stand` is called for each pier, head and beam: x, y, angle, height, bottom, which of `PIER_ALONG`, how
 * far it reaches across, and the number of its class. `more`: what the data say of the bridges, `supports` ([x, y, kind]
 * in metres), `inHouse` (x, y) whether a building stands there, and the `buffer` the bodies of the arches go into.
 */
export function placeAll (decks, pieces, unit, groundAt, isWet, stand, { supports = [], inHouse = null, buffer = null } = {}) {
  const edges = new Grow(Float64Array)
  const kinds = []
  const sunken = [] // the stretches of roads that are ramps, trenches or tunnels
  for (const { points, xs, ys, deckThickness, half, cls, spacing, rail, bare, structure = 0, tone, lanes = half } of decks) {
    const from = edges.length
    for (let i = 0; i + 1 < xs.length; i++) {
      if (Math.hypot(xs[i + 1] - xs[i], ys[i + 1] - ys[i]) < 1e-6) continue
      const at = edges.more(FIELDS)
      const { list } = edges
      list[at] = xs[i]
      list[at + 1] = ys[i]
      list[at + 2] = xs[i + 1]
      list[at + 3] = ys[i + 1]
      list[at + 4] = points[i].y + (points[i].b || 0)
      list[at + 5] = points[i + 1].y + (points[i + 1].b || 0)
      list[at + 6] = half
      list[at + 7] = deckThickness
      list[at + 8] = kinds.length
    }
    const ramp = !(spacing > 0)
    if (ramp && !rail && half > ROW.walk) sunken.push({ from, to: edges.length, covered: spacing < 0 })
    kinds.push({ from, to: ramp ? from : edges.length, ramp, covered: spacing < 0, lanes, cls, spacing, rail, light: spacing === PIER_SPACING_M.light, outline: lanes === 0, bare: bare ?? [0, 0], structure, tone, thick: deckThickness })
  }
  const all = edges.take()
  if (!all.length) return
  const grid = new Squares(take => {
    for (let k = 0; k < all.length; k += FIELDS) {
      if (kinds[all[k + DECK]].covered) continue
      const more = all[k + HALF] + ACROSS_ALL
      const gx1 = Math.floor((Math.max(all[k], all[k + BX]) + more) / CELL)
      const gy0 = Math.floor((Math.min(all[k + AY], all[k + BY]) - more) / CELL)
      const gy1 = Math.floor((Math.max(all[k + AY], all[k + BY]) + more) / CELL)
      for (let gx = Math.floor((Math.min(all[k], all[k + BX]) - more) / CELL); gx <= gx1; gx++) for (let gy = gy0; gy <= gy1; gy++) take(gx, gy, k)
    }
  }, all, FIELDS)
  const squareAt = grid.at // the number of a square there, -1 where no deck comes near
  // Whether rails on a deck come near a place.
  let withRails = null
  const railsNear = (x, y) => {
    withRails ??= Uint8Array.from({ length: grid.size }, (_, id) => {
      for (let i = id ? grid.ends[id - 1] : 0; i < grid.ends[id]; i++) { const { rail, ramp } = kinds[all[grid.values[i] + DECK]]; if (rail && !ramp) return 1 }
      return 0
    })
    return withRails[squareAt(Math.floor(x / CELL), Math.floor(y / CELL))] === 1
  }
  // The ribbons on the ground, five numbers each, by the squares with decks: all that come within `ACROSS_ALL` of one.
  let ribbons = null
  const ribbonsAt = (x, y) => {
    ribbons ??= (() => {
      const lie = pieces()
      const flat = lie instanceof Float64Array ? lie : Float64Array.from(lie.flat())
      const count = grid.size
      const found = new Grow(Uint32Array)
      const starts = new Uint32Array(count + 1)
      const size = CELL / unit
      const more = ACROSS_ALL / unit
      for (let k = 0; k < flat.length; k += 5) {
        const wide = flat[k + 4] + more
        const gx1 = Math.floor((Math.max(flat[k], flat[k + 2]) + wide) / size)
        const gy0 = Math.floor((Math.min(flat[k + 1], flat[k + 3]) - wide) / size)
        const gy1 = Math.floor((Math.max(flat[k + 1], flat[k + 3]) + wide) / size)
        for (let gx = Math.floor((Math.min(flat[k], flat[k + 2]) - wide) / size); gx <= gx1; gx++) {
          for (let gy = gy0; gy <= gy1; gy++) {
            const id = squareAt(gx, gy)
            if (id < 0) continue
            found.push2(id, k)
            starts[id + 1]++
          }
        }
      }
      for (let id = 0; id < count; id++) starts[id + 1] += starts[id]
      const next = starts.slice()
      const values = new Uint32Array(found.length / 2)
      for (let i = 0; i < found.length; i += 2) values[next[found.list[i]]++] = found.list[i + 1]
      return { flat, starts, values }
    })()
    const id = squareAt(Math.floor(x / CELL), Math.floor(y / CELL))
    ribbons.from = id < 0 ? 0 : ribbons.starts[id]
    ribbons.to = id < 0 ? 0 : ribbons.starts[id + 1]
    return ribbons
  }
  // Whether a place, in units, lies nearer than so much to the ribbon whose numbers begin at k.
  const onOne = (flat, k, u, v, more) => {
    const dx = flat[k + 2] - flat[k]
    const dy = flat[k + 3] - flat[k + 1]
    const half = flat[k + 4] + more
    const long = dx * dx + dy * dy
    const t = long > 0 ? Math.max(0, Math.min(1, ((u - flat[k]) * dx + (v - flat[k + 1]) * dy) / long)) : 0
    const ex = flat[k] + t * dx - u
    const ey = flat[k + 1] + t * dy - v
    return ex * ex + ey * ey <= half * half
  }
  const onRibbon = (x, y) => {
    const { flat, values, from, to } = ribbonsAt(x, y)
    for (let i = from; i < to; i++) if (onOne(flat, values[i], x / unit, y / unit, CLEAR / unit)) return true
    return false
  }
  const lines = [] // of the decks near a place: the way along and across, and the height there
  const nearby = (x, y) => {
    const id = squareAt(Math.floor(x / CELL), Math.floor(y / CELL))
    const end = id < 0 ? 0 : grid.ends[id]
    let n = 0
    for (let i = id > 0 ? grid.ends[id - 1] : 0; i < end; i++) lines[n++] = grid.values[i]
    lines.length = n
  }
  // The whole deck at (x, y) of one of its lines, that goes [dx, dy]: how far it reaches to the left and the right,
  // or null where another of its lines places the piers.
  const whole = (k, x, y, dx, dy, top, leads = true) => {
    let left = all[k + HALF]
    let right = -all[k + HALF]
    // of the lines at the edges
    let thickRight = all[k + THICK]
    let thickLeft = all[k + THICK]
    const others = []
    for (const o of lines) {
      if (all[o + DECK] === all[k + DECK] || Math.min(all[o + TA], all[o + TB]) > top + LEVEL + 0.1 || Math.max(all[o + TA], all[o + TB]) < top - LEVEL - 0.1 || kinds[all[o + DECK]].ramp) continue
      const ex = all[o + BX] - all[o]
      const ey = all[o + BY] - all[o + AY]
      const long = Math.hypot(ex, ey)
      const cos = (ex * dx + ey * dy) / long
      if (Math.abs(cos) < ALONG) continue
      const t = ((x - all[o]) * dx + (y - all[o + AY]) * dy) / (cos * long)
      if (t < -1e-3 || t > 1.001 || Math.abs(all[o + TA] + t * (all[o + TB] - all[o + TA]) - top) > LEVEL) continue
      const c = (all[o] + t * ex - x) * -dy + (all[o + AY] + t * ey - y) * dx
      // what begins or ends right there is the same line before or after
      if ((t < 1e-3 || t > 0.999) && Math.abs(c) < 0.1) continue
      others.push([c, all[o + HALF], all[o + THICK]])
    }
    if (others.length > 1) others.sort((a, b) => Math.abs(a[0]) - Math.abs(b[0]) || a[0] - b[0])
    const half = all[k + HALF]
    const sign = dx > 1e-6 || (dx > -1e-6 && dy > 0) ? 1 : -1
    for (let more = true; more;) {
      more = false
      for (const other of others) {
        const [c, h] = other
        if (h < 0 || c - h > left + TOUCH || c + h < right - TOUCH) continue
        // the widest line leads, of two alike the one to the left as one looks east
        if (leads) if (h > half + 0.05 || (h > half - 0.05 && c * sign > 0)) return null
        if (c + h > left) [left, thickLeft] = [c + h, other[2]]
        if (c - h < right) [right, thickRight] = [c - h, other[2]]
        other[1] = -1
        more = true
      }
    }
    return [right, left, thickRight, thickLeft]
  }
  const piersStood = [] // where, in their order
  const placed = [] // by the squares of the grid: [x, y, top]
  const placedAt = (gx, gy) => { const id = squareAt(gx, gy); return id < 0 ? NONE : placed[id] ?? NONE }
  const beside = (x, y, dx, dy, top, way, wide, high = 1.5) => {
    const reach = Math.max(way, wide)
    for (let gx = Math.floor((x - reach) / CELL); gx <= Math.floor((x + reach) / CELL); gx++) {
      for (let gy = Math.floor((y - reach) / CELL); gy <= Math.floor((y + reach) / CELL); gy++) {
        for (const [px, py, at] of placedAt(gx, gy)) if (Math.abs(at - top) < high && Math.abs((px - x) * dx + (py - y) * dy) < way && Math.abs((px - x) * -dy + (py - y) * dx) < wide) return true
      }
    }
    return false
  }
  // How far on along [dx, dy] the nearest pier stands of a line beside a place, less than half a step away, or null.
  const alongside = (x, y, dx, dy, top) => {
    const reach = Math.max(PIER_SPACING_M.road / 2, ROW_WIDE)
    let nearest = null
    for (let gx = Math.floor((x - reach) / CELL); gx <= Math.floor((x + reach) / CELL); gx++) {
      for (let gy = Math.floor((y - reach) / CELL); gy <= Math.floor((y + reach) / CELL); gy++) {
        for (const [px, py, at] of placedAt(gx, gy)) {
          const s = (px - x) * dx + (py - y) * dy
          if (Math.abs(at - top) < SHARED && Math.abs(s) < PIER_SPACING_M.road / 2 && Math.abs((px - x) * -dy + (py - y) * dx) < ROW_WIDE && (nearest === null || Math.abs(s) < Math.abs(nearest))) nearest = s
        }
      }
    }
    return nearest
  }
  // how wide a ramp or a trench is held to be: as it is drawn (0), as the lanes of its class are (1), as these with their edge given up
  // to a column (2), or not at all (3)
  let doubt = 0
  let lean = false // whether a column may stand off the middle of its deck: `put` leaves the first of them in `spare`
  let spare = null
  // Whether nothing lies or stands at a place under a deck; [ax, ay]: how far what is to stand there reaches along the deck, for
  // it touches no wall of a house with a corner either.
  const freeAt = (px, py, under, bottom, ax = 0, ay = 0, lies = onRibbon) => {
    if (lies(px, py)) return false
    nearby(px, py)
    // (the houses last, which are asked for the longest)
    return !lines.some(o => taken(o, px, py, under, bottom)) && !inHouse?.(px, py) && !((ax || ay) && inHouse && (inHouse(px + ax, py + ay) || inHouse(px - ax, py - ay)))
  }
  // Whether a lower deck, a ramp or a trench takes a place under a deck.
  const taken = (o, px, py, under, bottom) => {
    if (Math.min(all[o + TA], all[o + TB]) > under - 0.3) return false
    const ox = all[o + BX] - all[o]
    const oy = all[o + BY] - all[o + AY]
    const s = Math.max(0, Math.min(1, ((px - all[o]) * ox + (py - all[o + AY]) * oy) / (ox * ox + oy * oy)))
    const high = all[o + TA] + s * (all[o + TB] - all[o + TA])
    const { ramp, rail, light, lanes } = kinds[all[o + DECK]]
    const doubted = ramp && (rail ? Math.min(doubt, 1) : doubt) // (no column stands in a track)
    if (!(high < under - 0.3) || (ramp ? doubted > 1 : !(high > bottom + 0.3))) return false
    return Math.hypot(all[o] + s * ox - px, all[o + AY] + s * oy - py) < (doubted ? lanes : all[o + HALF]) + (light ? CLOSE : CLEAR)
  }
  const offEdge = (o, x, y) => {
    const ox = all[o + BX] - all[o]
    const oy = all[o + BY] - all[o + AY]
    const s = Math.max(0, Math.min(1, ((x - all[o]) * ox + (y - all[o + AY]) * oy) / (ox * ox + oy * oy)))
    return Math.hypot(all[o] + s * ox - x, all[o + AY] + s * oy - y)
  }
  // The same for places up to `far` across from one: what may lie in the way there is looked up once.
  const freeAround = (x, y, far, under, bottom, ax, ay) => {
    const reach = far + CLEAR
    const { flat, values, from, to } = ribbonsAt(x, y)
    const ribs = []
    const u = x / unit
    const v = y / unit
    const m = (reach + 2) / unit // (what `seamOf` asks for reaches so much farther)
    for (let i = from; i < to; i++) {
      const k = values[i]
      const half = flat[k + 4] + m
      if (Math.min(flat[k], flat[k + 2]) <= u + half && Math.max(flat[k], flat[k + 2]) >= u - half && Math.min(flat[k + 1], flat[k + 3]) <= v + half && Math.max(flat[k + 1], flat[k + 3]) >= v - half && onOne(flat, k, u, v, m)) ribs.push(k)
    }
    const decks = lines.filter(o => Math.min(all[o + TA], all[o + TB]) <= under - 0.3 && offEdge(o, x, y) < all[o + HALF] + reach)
    const houses = inHouse && (inHouse.around ? inHouse.around(x, y, far + 1) : inHouse)
    const onRib = (px, py) => {
      for (let i = 0; i < ribs.length; i++) if (onOne(flat, ribs[i], px / unit, py / unit, CLEAR / unit)) return true
      return false
    }
    const free = (px, py) => {
      if (onRib(px, py)) return false
      for (const o of decks) if (taken(o, px, py, under, bottom)) return false
      return !houses || !(houses(px, py) || houses(px + ax, py + ay) || houses(px - ax, py - ay))
    }
    // (within a house, whose walls are far, nothing is free)
    return { free, onRib, ribs, none: houses !== null && houses === inHouse?.all }
  }
  const groundOf = (x, y) => (groundAt ? groundAt(x, y) : 0)
  // How high the highest deck or ramp at a place is whose top is lower than `most`, and how low the underside of the decks above.
  // `some`: the edges to look at, where they are known.
  const between = (px, py, most, some = null) => {
    let best = -Infinity
    let least = Infinity
    if (!some) nearby(px, py)
    const list = some ?? lines
    for (let i = 0; i < list.length; i++) {
      const o = list[i]
      const ox = all[o + BX] - all[o]
      const oy = all[o + BY] - all[o + AY]
      const s = Math.max(0, Math.min(1, ((px - all[o]) * ox + (py - all[o + AY]) * oy) / (ox * ox + oy * oy)))
      const h = all[o + TA] + s * (all[o + TB] - all[o + TA])
      const x = all[o] + s * ox - px
      const y = all[o + AY] + s * oy - py
      if (x * x + y * y >= all[o + HALF] * all[o + HALF] || kinds[all[o + DECK]].outline) continue
      if (h < most) best = Math.max(best, h)
      else if (!kinds[all[o + DECK]].ramp) least = Math.min(least, h - all[o + THICK])
    }
    return [best, least]
  }
  // How far a place lies within the lanes of a ramp or a trench beneath a deck.
  const intoLanes = (px, py, under) => {
    nearby(px, py)
    let deep = -Infinity
    for (const o of lines) {
      const { ramp, rail, lanes } = kinds[all[o + DECK]]
      if (!ramp || rail || !(Math.min(all[o + TA], all[o + TB]) < under - 0.3)) continue
      const ox = all[o + BX] - all[o]
      const oy = all[o + BY] - all[o + AY]
      const s = Math.max(0, Math.min(1, ((px - all[o]) * ox + (py - all[o + AY]) * oy) / (ox * ox + oy * oy)))
      deep = Math.max(deep, lanes - Math.hypot(all[o] + s * ox - px, all[o + AY] + s * oy - py))
    }
    return deep
  }
  // Whether a house stands before what reaches so far around a place.
  const byHouse = (px, py, half) => {
    for (let n = 0; inHouse && n < 16; n++) for (const far of [half, half + DOOR / 2, half + DOOR]) if (inHouse(px + far * Math.cos(n * Math.PI / 8), py + far * Math.sin(n * Math.PI / 8))) return true
    return false
  }
  // Where across a deck [right, left] at (x, y) that goes [dx, dy] the line lies between two carriageways which run along beneath it and
  // leave no strip, the nearest to its middle on which nothing else lies, or null.
  const seamOf = (x, y, dx, dy, right, left, under, bottom, ribs = null) => {
    const ways = []
    // all that lies there, one after the other, until `see` says true: from where to where, half its width, whether it is a deck
    const here = ribbonsAt(x, y)
    const { flat } = here
    const [values, from, to] = ribs ? [ribs, 0, ribs.length] : [here.values, here.from, here.to]
    nearby(x, y)
    const lower = lines.filter(o => {
      const { ramp, rail } = kinds[all[o + DECK]]
      const top = Math.min(all[o + TA], all[o + TB])
      return top < under - 0.3 && (ramp ? rail || doubt < 3 || !(all[o + HALF] > ROW.walk) : top > bottom + 0.3)
    })
    const any = see => {
      for (let i = from, k = values[i]; i < to; k = values[++i]) if (see(flat[k] * unit, flat[k + 1] * unit, flat[k + 2] * unit, flat[k + 3] * unit, flat[k + 4] * unit, false)) return true
      return lower.some(o => {
        const { ramp, rail, lanes } = kinds[all[o + DECK]]
        const road = ramp && !rail && all[o + HALF] > ROW.walk
        return see(all[o], all[o + AY], all[o + BX], all[o + BY], road && doubt ? lanes : all[o + HALF], !road)
      })
    }
    any((ax, ay, bx, by, half, deck) => {
      const ex = bx - ax
      const ey = by - ay
      const cos = ex * dx + ey * dy
      const t = ((x - ax) * dx + (y - ay) * dy) / cos
      if (!deck && 2 * half >= SEAM.narrow && t >= 0 && t < 1 && Math.abs(cos) >= ROW.along * Math.hypot(ex, ey)) ways.push([(ax + t * ex - x) * -dy + (ay + t * ey - y) * dx, half])
      return false
    })
    ways.sort((a, b) => a[0] - b[0])
    const middle = (right + left) / 2
    let best = null
    for (let i = 0; i + 1 < ways.length; i++) {
      const a = ways[i][0] + ways[i][1]
      const b = ways[i + 1][0] - ways[i + 1][1]
      const c = (a + b) / 2
      if (a - b > SEAM.overlap || b - a > 2 * CLEAR + LEAST || c < right + SEAM.rim || c > left - SEAM.rim || (best !== null && Math.abs(c - middle) >= Math.abs(best - middle))) continue
      const px = x - dy * c
      const py = y + dx * c
      if (byHouse(px, py, SEAM.wide / 2)) continue
      const taken = any((ax, ay, bx, by, half, deck) => {
        const ex = bx - ax
        const ey = by - ay
        const s = Math.max(0, Math.min(1, ((px - ax) * ex + (py - ay) * ey) / (ex * ex + ey * ey || 1)))
        const off = Math.hypot(ax + s * ex - px, ay + s * ey - py)
        return off < half + CLEAR && (deck || 2 * half < SEAM.narrow || Math.abs(ex * dx + ey * dy) < ROW.along * Math.hypot(ex, ey) || off < half - SEAM.overlap / 2 - 0.05)
      })
      if (!taken) best = c
    }
    return best
  }
  let held = null // where a bridge has its supports already
  // Puts what fits under the whole deck at a place of an edge: a pier in the middle, one beside what lies there, two
  // columns, or nothing.
  // (true where none is wanted there or one was put, and `led` where another line of the deck places them).
  const put = (k, t, wet, least = 0, leads = true, led = true) => {
    const ex = all[k + BX] - all[k]
    const ey = all[k + BY] - all[k + AY]
    const long = Math.hypot(ex, ey)
    const dx = ex / long
    const dy = ey / long
    const x = all[k] + t * ex
    const y = all[k + AY] + t * ey
    const top = all[k + TA] + t * (all[k + TB] - all[k + TA])
    const under = top - all[k + THICK]
    const bottom = groundAt ? groundAt(x, y) : 0
    if (!(under - bottom > PIER_MIN_M) || held?.(x, y, top)) return true
    nearby(x, y)
    const deck = whole(k, x, y, dx, dy, top, leads)
    if (!deck) return led
    const [right, left] = deck
    if (least && beside(x, y, dx, dy, top, least, left - right)) return true
    const kind = kinds[all[k + DECK]]
    const reach = PIER_ALONG[kind.rail ? 0 : 1] / 2
    const place = c => [x - dy * c, y + dx * c]
    // (a square knows what lies as far from it as that)
    const far = Math.max(left, -right)
    const around = far + CLEAR < ACROSS_ALL ? freeAround(x, y, far, under, bottom, dx * reach, dy * reach) : null
    if (around?.none) return false
    const free = around ? c => around.free(x - dy * c, y + dx * c) : c => freeAt(...place(c), under, bottom, dx * reach, dy * reach)
    // the free stretches across
    const width = left - right
    const count = Math.max(2, Math.round((width - 0.6) / 0.5))
    const at = i => right + 0.3 + (width - 0.6) * i / count
    const want = Math.min(width, Math.max(LEAST, (wet ? ACROSS_WET : ACROSS) * width))
    const middle = (left + right) / 2
    const columns = [] // how far across, and how wide
    const stood = (c, across) => columns.push([c, across])
    const stands = () => {
      const angle = Math.atan2(dy, dx)
      const along = kind.rail ? 0 : 1
      const ends = [columns[0][0] - columns[0][1] / 2, columns.at(-1)[0] + columns.at(-1)[1] / 2]
      const [head, high, from, to] = wet || !leads || kind.light ? [under, 0] : headOf(place, [right, left], ends, under, bottom, around ? around.onRib : onRibbon, around?.ribs)
      for (const [c, across] of columns) stand(...place(c), angle, head - high - bottom, bottom, along, across, kind.cls)
      if (high) stand(...place((from + to) / 2), angle, high, head - high, along, to - from, kind.cls)
      const id = squareAt(Math.floor(x / CELL), Math.floor(y / CELL))
      placed[id] ??= []
      placed[id].push([x, y, top])
      piersStood.push([x, y])
    }
    if (doubt === 2) {
      // where a column reaches least into the lanes
      let best = null
      let least = SEAM.deep
      for (let i = 0; i <= count; i++) {
        const c = at(i)
        const deep = c < right + SEAM.rim || c > left - SEAM.rim ? Infinity : intoLanes(...place(c), under)
        if (deep < least && free(c) && !byHouse(...place(c), SEAM.wide / 2)) [best, least] = [c, deep]
      }
      if (best === null) return false
      stood(best, SEAM.wide)
      stands()
      return true
    }
    // mostly nothing lies where it is to stand, and the rest need not be looked at
    const step = (width - 0.6) / count
    const first0 = Math.floor((middle - want / 2 - right - 0.3) / step)
    const last0 = Math.ceil((middle + want / 2 - right - 0.3) / step)
    // (a deck narrower than its two rims has no room for one)
    if (step > 0 && first0 >= 0 && last0 <= count) {
      let i = first0
      while (i <= last0 && free(at(i))) i++
      if (i > last0) {
        stood(middle, want)
        stands()
        return true
      }
    }
    const runs = []
    for (let i = 0, from = -1; i <= count + 1; i++) {
      const open = i <= count && free(at(i))
      if (open && from < 0) from = i
      if (!open && from >= 0) { runs.push([at(from), at(i - 1)]); from = -1 }
    }
    const fits = runs.map(([a, b]) => [Math.max(a, Math.min(middle - want / 2, b - want)), Math.min(b, Math.max(middle + want / 2, a + want))]).filter(([a, b]) => b - a >= LEAST_BESIDE)
    const near = fits.find(([a, b]) => Math.abs((a + b) / 2 - middle) <= width / 5)
    const first = fits[0]
    const last = fits.at(-1)
    if (near) stood((near[0] + near[1]) / 2, near[1] - near[0])
    else if (first && first !== last) {
      // a column on either side of what lies in the middle
      stood(Math.min((first[0] + first[1]) / 2, first[0] + 1), Math.min(LEAST, first[1] - first[0]))
      stood(Math.max((last[0] + last[1]) / 2, last[1] - 1), Math.min(LEAST, last[1] - last[0]))
    } else {
      const seam = wet || !leads || kind.light ? null : seamOf(x, y, dx, dy, right, left, under, bottom, around?.ribs)
      const c = first ? (first[0] + first[1]) / 2 : 0
      if (seam === null) {
        if (lean && !spare && first && !byHouse(...place(c), (first[1] - first[0]) / 2)) spare = () => { stood(c, first[1] - first[0]); stands() }
        return false
      }
      stood(seam, SEAM.wide)
    }
    stands()
    return true
  }
  // Whether a ramp or a trench runs beneath the middle of a deck at a place of an edge.
  const overRamp = (k, t, more = 0) => {
    const x = all[k] + t * (all[k + BX] - all[k])
    const y = all[k + AY] + t * (all[k + BY] - all[k + AY])
    const under = all[k + TA] + t * (all[k + TB] - all[k + TA]) - all[k + THICK]
    nearby(x, y)
    return lines.some(o => {
      if (!kinds[all[o + DECK]].ramp) return false
      const ox = all[o + BX] - all[o]
      const oy = all[o + BY] - all[o + AY]
      const s = Math.max(0, Math.min(1, ((x - all[o]) * ox + (y - all[o + AY]) * oy) / (ox * ox + oy * oy)))
      return all[o + TA] + s * (all[o + TB] - all[o + TA]) < under - 0.3 && Math.hypot(all[o] + s * ox - x, all[o + AY] + s * oy - y) < all[o + HALF] + all[k + HALF] + more
    })
  }
  // The head of the columns that stand across a deck [right, left] between two places: its top, its height, and from where to where
  // it reaches, out to both edges of the deck or as far as no line of it lies lower and room is left above what passes beneath.
  // Without a head the height is 0.
  const headOf = (place, [right, left], ends, under, bottom, onRib, ribs = null) => {
    let top = under
    let room = bottom + (under - bottom) * 2 / 3
    // the decks of all the way across, looked for once
    const [x, y] = place((right + left) / 2)
    const far = (left - right) / 2
    nearby(x, y)
    const some = far > ACROSS_ALL ? null : []
    // those that may make the head lower or shorter: a line of the deck that lies lower, or what lies not far below
    const clearBelow = ribs && (!ribs.length || Math.max(groundOf(...place(right)), bottom, groundOf(...place(left))) + 1 <= room - HEAD.room)
    if (some) {
      const [ax, ay] = place(1 + (right + left) / 2)
      for (let i = 0; i < lines.length; i++) {
        const o = lines[i]
        if (kinds[all[o + DECK]].outline) continue
        const least = Math.min(all[o + TA], all[o + TB])
        if (Math.max(all[o + TA], all[o + TB]) + HEAD.room <= room || least - all[o + THICK] >= under - 1e-6) continue
        const ox = all[o + BX] - all[o]
        const oy = all[o + BY] - all[o + AY]
        const long = ox * ox + oy * oy
        const s = Math.max(0, Math.min(1, ((x - all[o]) * ox + (y - all[o + AY]) * oy) / long))
        if (Math.hypot(all[o] + s * ox - x, all[o + AY] + s * oy - y) >= all[o + HALF] + far) continue
        // (how low its top may lie across the way the head has)
        const rise = all[o + TB] - all[o + TA]
        const low = all[o + TA] + s * rise - Math.abs(rise * ((ax - x) * ox + (ay - y) * oy)) / long * far
        if (low < under - 0.3 || (!kinds[all[o + DECK]].ramp && low - all[o + THICK] < under - 1e-6)) some.push(o)
      }
    }
    if (some?.length === 0 && clearBelow && ends[0] >= right && ends[1] <= left) return left - right < ends[1] - ends[0] + HEAD.wider || under - room < HEAD.least ? [under, 0] : [under, Math.min(HEAD.high, under - room), right, left]
    const over = c => {
      const at = place(Math.max(right + 0.01, Math.min(left - 0.01, c)))
      const [below, above] = between(...at, under - 0.3, some)
      const low = Math.max(room, HEAD.room + Math.max(below, !clearBelow && onRib(...at) ? groundOf(...at) : -Infinity))
      const high = Math.min(top, above)
      if (high < under - LEVEL || high - low < HEAD.least) return false
      top = high
      room = low
      return true
    }
    let [from, to] = ends
    for (let c = from; c < to + 1; c++) if (!over(Math.min(c, to))) return [under, 0]
    while (from > right && over(Math.max(right, from - HEAD.step))) from = Math.max(right, from - HEAD.step)
    while (to < left && over(Math.min(left, to + HEAD.step))) to = Math.min(left, to + HEAD.step)
    return to - from < ends[1] - ends[0] + HEAD.wider ? [under, 0] : [top, Math.min(HEAD.high, top - room), from, to]
  }
  const rows = [] // of frames: where the middle of each beam is, the way of its street, half its length and the tops of what it carries
  let tunnels = null // the edges of all of them by squares
  const rowsNear = new Map() // these by the squares they may hold a deck in
  const onRoad = (x, y) => {
    const { flat, values, from, to } = ribbonsAt(x, y)
    for (let i = from; i < to; i++) if (flat[values[i] + 4] * unit > ROW.walk && onOne(flat, values[i], x / unit, y / unit, 0)) return true
    return false
  }
  // The street at a place of a trench or a tunnel that goes [dx, dy] and is `half` wide to either side, where rails run along
  // above its middle and a carriageway lies beside it on both sides, else null: where the columns of a frame would stand
  // behind its kerbs, what the beam on them carries, and whether there is `room` for it all.
  const streetAt = (x, y, dx, dy, half, tunnel) => {
    const place = c => [x - dy * c, y + dx * c]
    const beside = []
    const rails = []
    const meets = o => {
      const { ramp, rail, covered, cls } = kinds[all[o + DECK]]
      const ex = all[o + BX] - all[o]
      const ey = all[o + BY] - all[o + AY]
      const cos = ex * dx + ey * dy
      const t = ((x - all[o]) * dx + (y - all[o + AY]) * dy) / cos
      if (Math.abs(cos) < ROW.along * Math.hypot(ex, ey) || !(t >= 0 && t < 1)) return
      const line = { c: (all[o] + t * ex - x) * -dy + (all[o + AY] + t * ey - y) * dx, half: all[o + HALF], top: all[o + TA] + t * (all[o + TB] - all[o + TA]), thick: all[o + THICK], cls }
      if (rail && !ramp) rails.push(line)
      else if (ramp && !rail && line.half > ROW.walk && (covered || line.top < groundOf(...place(line.c)) - ROW.deep)) beside.push(line)
    }
    nearby(x, y)
    if (!lines.some(o => kinds[all[o + DECK]].rail && !kinds[all[o + DECK]].ramp)) return null
    lines.forEach(meets)
    if (!rails.some(({ c }) => Math.abs(c) < half + ROW.beside + ROW.wide)) return null
    if (tunnel) {
      tunnels ??= new Buckets(take => {
        for (const { from, to, covered } of sunken) {
          if (!covered) continue
          for (let o = from; o < to; o += FIELDS) {
            const more = all[o + HALF] + ROW_FAR
            for (let gx = Math.floor((Math.min(all[o], all[o + BX]) - more) / CELL); gx <= (Math.max(all[o], all[o + BX]) + more) / CELL; gx++) for (let gy = Math.floor((Math.min(all[o + AY], all[o + BY]) - more) / CELL); gy <= (Math.max(all[o + AY], all[o + BY]) + more) / CELL; gy++) take(gx * 1000003 + gy, o)
          }
        }
      })
      if (tunnels.at(Math.floor(x / CELL) * 1000003 + Math.floor(y / CELL))) for (let i = tunnels.from; i < tunnels.to; i++) meets(tunnels.values[i])
    }
    // of all the lanes down there
    let right = -half
    let left = half
    for (const { c, half } of beside.sort((a, b) => Math.abs(a.c) - Math.abs(b.c))) if (c - half < left + ROW.beside && c + half > right - ROW.beside) [right, left] = [Math.min(right, c - half), Math.max(left, c + half)]
    // (where no line runs above the trench, nor lines on both sides of its middle, the kerbs need no look)
    if (!rails.some(({ c }) => c > right && c < left) && !(rails.some(({ c }) => 2 * c < right + left) && rails.some(({ c }) => 2 * c > right + left))) return null
    const kerbs = []
    for (const [from, out] of [[right, -1], [left, 1]]) {
      // the roadways that come near this side of the cut
      const [ax, ay, bx, by] = [...place(from), ...place(from + out * (ROW.beside + ROW.wide + 0.5))]
      const near = new Set()
      for (let gx = Math.floor(Math.min(ax, bx) / CELL); gx <= Math.max(ax, bx) / CELL; gx++) {
        for (let gy = Math.floor(Math.min(ay, by) / CELL); gy <= Math.max(ay, by) / CELL; gy++) {
          const { flat, values, from, to } = ribbonsAt((gx + 0.5) * CELL, (gy + 0.5) * CELL)
          for (let i = from; i < to; i++) {
            const k = values[i]
            const half = flat[k + 4] * unit
            if (half > ROW.walk && Math.min(flat[k], flat[k + 2]) * unit - half <= Math.max(ax, bx) && Math.max(flat[k], flat[k + 2]) * unit + half >= Math.min(ax, bx) && Math.min(flat[k + 1], flat[k + 3]) * unit - half <= Math.max(ay, by) && Math.max(flat[k + 1], flat[k + 3]) * unit + half >= Math.min(ay, by)) near.add(k)
          }
        }
      }
      const onRoad = c => { for (const k of near) if (onOne(ribbons.flat, k, (x - dy * c) / unit, (y + dx * c) / unit, 0)) return true; return false }
      let s = 0
      let wide = 0
      while (s <= ROW.beside && !onRoad(from + out * s)) s += 0.25
      while (wide <= ROW.wide && onRoad(from + out * (s + wide))) wide += 0.25
      if (wide < ROW.narrow || wide > ROW.wide) return null
      kerbs.push(from + out * (s + wide))
    }
    const wide = kerbs[1] - kerbs[0]
    if (Math.abs(kerbs[0] + kerbs[1] - right - left) > wide / 4) return null
    // a line above the trench, or lines on both sides of its middle
    const above = rails.filter(({ c }) => c > kerbs[0] && c < kerbs[1]).sort((a, b) => a.top - b.top)
    const first = Math.min(...above.map(r => r.c))
    const last = Math.max(...above.map(r => r.c))
    if (!above.some(({ c }) => c > right && c < left) && !(2 * first < right + left && 2 * last > right + left)) return null
    const over = above[0]
    const own = ROW.column / 2
    const under = over.top - over.thick
    // the lines that lie higher stand on blocks upon the beam
    const carried = above.filter(r => r.top < over.top + ROW.blocks)
    const low = under - wide / ROW.beam
    const feet = [[kerbs[0] - CLEAR - own, -1], [kerbs[1] + CLEAR + own, 1]]
    const from = feet[0][0] - own - ROW.past
    const to = feet[1][0] + own + ROW.past
    let room = true
    for (let c = from; room && c <= to; c++) room = between(...place(c), over.top - 0.3)[0] < low - HEAD.room
    for (const [c, out] of feet) {
      const bottom = groundOf(...place(c))
      if (low - bottom < PIER_MIN_M || isWet?.(...place(c))) room = false
      // nor within the rounded corner of a side street
      for (const v of [-1, 1]) room &&= !onRoad(place(c)[0] + v * (own + ROW.corner) * dx, place(c)[1] + v * (own + ROW.corner) * dy)
      for (const u of [-1, 0, 1]) for (const v of [-1, 0, 1]) {
        const [px, py] = place(c + u * own)
        const [qx, qy] = place(c + u * own + (u === out ? out * ROW.house : 0))
        room &&= freeAt(px + v * own * dx, py + v * own * dy, under, bottom, 0, 0, onRoad) && !inHouse?.(qx + v * own * dx, qy + v * own * dy)
      }
    }
    const blocks = carried.map(r => [...place(r.c), r.top - r.thick - under, Math.min(ROW.column, 2 * r.half)])
    return { room, feet: feet.map(([c]) => place(c)), under, low, middle: place((from + to) / 2), half: (to - from) / 2, blocks, tops: carried.map(r => r.top), cls: over.cls, dx, dy }
  }
  // Stands rails on rows of frames where they run along above a street whose very middle is a trench with lanes, and on beyond it as
  // far as the trench goes on as a tunnel and the street above it stays the same.
  const frame = ({ room, feet, under, low, middle: [x, y], half, blocks, tops, cls, dx, dy }) => {
    if (!room || rows.some(r => Math.hypot(r.x - x, r.y - y) < ROW.every - 0.01)) return
    const angle = Math.atan2(dy, dx)
    for (const at of feet) stand(...at, angle, low - groundOf(...at), groundOf(...at), 2, ROW.column, cls)
    stand(x, y, angle, under - low, low, 2, 2 * half, cls)
    for (const [px, py, high, wide] of blocks) if (high > 0.05) stand(px, py, angle, high, under, 2, wide, cls)
    const row = { x, y, dx, dy, half, tops }
    rows.push(row)
    for (let gx = Math.floor((x - HANG - half) / HANG); gx <= (x + HANG + half) / HANG; gx++) {
      for (let gy = Math.floor((y - HANG - half) / HANG); gy <= (y + HANG + half) / HANG; gy++) {
        const key = gx * 1000003 + gy
        if (!rowsNear.has(key)) rowsNear.set(key, [])
        rowsNear.get(key).push(row)
      }
    }
  }
  // Whether a deck lies on a row at a place: near one of its frames, or between two of them.
  const inRow = (x, y, top) => {
    const here = rowsNear.get(Math.floor(x / HANG) * 1000003 + Math.floor(y / HANG))
    if (!here) return false
    let back = Infinity
    let on = Infinity
    for (const r of here) {
      const along = (x - r.x) * r.dx + (y - r.y) * r.dy
      if (Math.abs(along) > HANG || !r.tops.some(t => Math.abs(t - top) < 1.5) || Math.abs((y - r.y) * r.dx - (x - r.x) * r.dy) >= r.half) continue
      if ((along > 0) === (r.dx > 0 || (r.dx === 0 && r.dy > 0))) back = Math.min(back, Math.abs(along))
      else on = Math.min(on, Math.abs(along))
    }
    return Math.min(back, on) < ROW.every || back + on < HANG
  }
  const frames = () => {
    // calls `seen` with the street every other metre along a stretch, from its end on where `back`, until it says false
    const along = ({ from, to, covered }, back, seen, step = ROW.look) => {
      let gone = 0
      for (let n = 0; n < (to - from) / FIELDS; n++) {
        const k = back ? to - (n + 1) * FIELDS : from + n * FIELDS
        const ex = all[k + BX] - all[k]
        const ey = all[k + BY] - all[k + AY]
        const long = Math.hypot(ex, ey)
        for (; gone < long; gone += step) {
          const t = back ? 1 - gone / long : gone / long
          const x = all[k] + t * ex
          const y = all[k + AY] + t * ey
          if (seen(railsNear(x, y) && (covered || all[k + TA] + t * (all[k + TB] - all[k + TA]) < groundOf(x, y) - ROW.deep) ? streetAt(x, y, ex / long, ey / long, all[k + HALF], covered) : null) === false) return false
        }
        gone -= long
      }
      return true
    }
    for (const trench of sunken) {
      if (trench.covered) continue
      // (most have no such street above them, or one that has its row by another of its lanes, which a look every so often tells)
      const some = []
      along(trench, false, street => { if (street) some.push(street.middle) }, ROW.every)
      if (some.every(([x, y]) => rows.some(r => Math.hypot(r.x - x, r.y - y) < ROW.every))) continue
      const streets = []
      along(trench, false, street => { if (street?.room) streets.push(street) })
      if (streets.length * ROW.look < ROW.long) continue
      streets.forEach(frame)
      for (const back of [true, false]) {
        let without = 0 // metres
        const seen = street => {
          without = street?.room ? 0 : without + ROW.look
          if (street) frame(street)
          return without < ROW.every
        }
        const end = ({ from, to }, first) => (first ? [all[from], all[from + AY]] : [all[to - FIELDS + BX], all[to - FIELDS + BY]])
        const been = new Set()
        for (let at = end(trench, back); at;) {
          const near = (s, first) => Math.hypot(end(s, first)[0] - at[0], end(s, first)[1] - at[1]) < 1
          const next = sunken.find(s => s.covered && !been.has(s) && s.to > s.from && (near(s, true) || near(s, false)))
          const from = next && near(next, true)
          at = next && along(next, !from, seen) ? end(next, !from) : null
          been.add(next)
        }
      }
    }
  }
  // Where a line on a deck goes on beyond the end of a stretch: the ends of all of them, by places in tenths of a metre.
  let ends = null
  const endKey = (x, y) => Math.round(10 * x) * 4000003 + Math.round(10 * y)
  const goesOn = (k, dir) => {
    const { from, to } = kinds[all[k + DECK]]
    const next = k + dir * FIELDS
    if (next >= from && next < to) return dir * (next + 1)
    if (!ends) {
      ends = new Map()
      const add = (x, y, k, dir) => { const key = endKey(x, y); if (!ends.has(key)) ends.set(key, []); ends.get(key).push(dir * (k + 1)) }
      for (const { from, to } of kinds) {
        if (from === to) continue
        add(all[from], all[from + AY], from, 1)
        add(all[to - FIELDS + BX], all[to - FIELDS + BY], to - FIELDS, -1)
      }
    }
    const top = dir > 0 ? all[k + TB] : all[k + TA]
    const own = dir * Math.hypot(all[k + BX] - all[k], all[k + BY] - all[k + AY])
    let best = 0
    let most = 0.5
    for (const end of (dir > 0 ? ends.get(endKey(all[k + BX], all[k + BY])) : ends.get(endKey(all[k], all[k + AY]))) ?? NONE) {
      const o = Math.abs(end) - 1
      if (o === k || Math.abs((end > 0 ? all[o + TA] : all[o + TB]) - top) > LEVEL) continue
      const long = Math.sign(end) * Math.hypot(all[o + BX] - all[o], all[o + BY] - all[o + AY])
      const straight = (all[k + BX] - all[k]) / own * ((all[o + BX] - all[o]) / long) + (all[k + BY] - all[k + AY]) / own * ((all[o + BY] - all[o + AY]) / long)
      if (straight > most) {
        best = end
        most = straight
      }
    }
    return best
  }
  // The place so many metres farther along a deck, or back, as far as it goes on, by its edge and the share of that, else null.
  const onward = (k, t, more) => {
    let dir = more < 0 ? -1 : 1
    let rest = Math.abs(more)
    let at = t
    for (let next = dir * (k + 1); next; next = goesOn(k, dir)) {
      k = Math.abs(next) - 1
      dir = Math.sign(next)
      const long = Math.hypot(all[k + BX] - all[k], all[k + BY] - all[k + AY])
      at ??= dir > 0 ? 0 : 1
      const left = (dir > 0 ? 1 - at : at) * long
      if (rest <= left) return { k, t: at + dir * rest / long }
      rest -= left
      at = null
    }
    return null
  }
  // Whether a place is an island in the middle of a crossing: a road crosses beneath the deck before it and another behind it.
  const amid = (k, t) => {
    const ex = all[k + BX] - all[k]
    const ey = all[k + BY] - all[k + AY]
    const long = Math.hypot(ex, ey)
    const x = all[k] + t * ex
    const y = all[k + AY] + t * ey
    const { flat, values, from, to } = ribbonsAt(x, y)
    let back = false
    let on = false
    const u0 = x / unit
    const v0 = y / unit
    const m = AMID.reach / unit
    for (let n = from; n < to && !(back && on); n++) {
      const i = values[n]
      if (!(flat[i + 4] * unit > ROW.walk) || Math.min(flat[i], flat[i + 2]) > u0 + m || Math.max(flat[i], flat[i + 2]) < u0 - m || Math.min(flat[i + 1], flat[i + 3]) > v0 + m || Math.max(flat[i + 1], flat[i + 3]) < v0 - m) continue
      const ax = flat[i] * unit - x
      const ay = flat[i + 1] * unit - y
      const wx = (flat[i + 2] - flat[i]) * unit
      const wy = (flat[i + 3] - flat[i + 1]) * unit
      const sin = (ex * wy - ey * wx) / long
      if (!(Math.abs(sin) >= AMID.across * Math.hypot(wx, wy)) || !sin) continue
      const u = (ax * ey - ay * ex) / long / sin
      const s = (ax * wy - ay * wx) / sin
      if (u < 0 || u > 1 || Math.abs(s) > AMID.reach) continue
      if (s < 0) back = true
      else on = true
    }
    return back && on
  }
  // Whether rails run along above a street at a place: one of its carriageways reaches beneath them.
  const overStreet = (k, t) => {
    const ex = all[k + BX] - all[k]
    const ey = all[k + BY] - all[k + AY]
    const long = Math.hypot(ex, ey)
    const dx = ex / long
    const dy = ey / long
    const x = all[k] + t * ex
    const y = all[k + AY] + t * ey
    const top = all[k + TA] + t * (all[k + TB] - all[k + TA])
    nearby(x, y)
    const [right, left] = whole(k, x, y, dx, dy, top, false)
    const meets = (ax, ay, bx, by, half) => {
      if (2 * half < SEAM.narrow) return false
      const wx = bx - ax
      const wy = by - ay
      const cos = wx * dx + wy * dy
      const s = ((x - ax) * dx + (y - ay) * dy) / cos
      if (!(s >= 0 && s < 1) || Math.abs(cos) < ROW.along * Math.hypot(wx, wy)) return false
      const c = (ax + s * wx - x) * -dy + (ay + s * wy - y) * dx
      return c - half < left && c + half > right
    }
    const { flat, values, from, to } = ribbonsAt(x, y)
    const u = x / unit
    const v = y / unit
    const w = Math.max(left, -right) / unit
    for (let n = from, i = values[n]; n < to; i = values[++n]) if (Math.min(flat[i], flat[i + 2]) - flat[i + 4] - w <= u && Math.max(flat[i], flat[i + 2]) + flat[i + 4] + w >= u && Math.min(flat[i + 1], flat[i + 3]) - flat[i + 4] - w <= v && Math.max(flat[i + 1], flat[i + 3]) + flat[i + 4] + w >= v && meets(flat[i] * unit, flat[i + 1] * unit, flat[i + 2] * unit, flat[i + 3] * unit, flat[i + 4] * unit)) return true
    const under = top - all[k + THICK]
    return lines.some(o => kinds[all[o + DECK]].ramp && !kinds[all[o + DECK]].rail && Math.min(all[o + TA], all[o + TB]) < under - 0.3 && meets(all[o], all[o + AY], all[o + BX], all[o + BY], all[o + HALF]))
  }
  // The step of the piers under a stretch of rails, by how far along it one is due.
  const railStep = (from, to, usual) => {
    let long = 0
    const lengths = []
    for (let k = from; k < to; k += FIELDS) long += lengths[lengths.push(Math.hypot(all[k + BX] - all[k], all[k + BY] - all[k + AY])) - 1]
    const every = PIER_SPACING_M.road
    const count = Math.max(1, Math.round(long / every))
    const streets = []
    let k = 0
    let gone = 0
    for (let i = 0; i < count; i++) {
      const at = (i + 0.5) * long / count
      while (k + 1 < lengths.length && at > gone + lengths[k]) gone += lengths[k++]
      streets.push(overStreet(from + k * FIELDS, Math.min(1, (at - gone) / lengths[k])))
    }
    return due => {
      const i = Math.min(count - 1, Math.floor(due / long * count))
      const near = streets.slice(Math.max(0, i - STREET_SIDES), i + STREET_SIDES + 1)
      return 2 * near.filter(Boolean).length > near.length ? every : usual
    }
  }
  // Whether a ramp begins at a place.
  const onRamp = (x, y, top) => {
    nearby(x, y)
    return lines.some(o => kinds[all[o + DECK]].ramp && [[AX, AY, TA], [BX, BY, TB]].some(([a, b, c]) => Math.hypot(all[o + a] - x, all[o + b] - y) < 0.5 && Math.abs(all[o + c] - top) < LEVEL))
  }
  // How far a deck runs on from a place of an edge, with its direction (1) or against it (-1), to the next support: a pier or an
  // arch, the ground, or a ramp at its end. No farther than `HANG`, nor where nobody knows.
  const around = (k, t) => {
    const x0 = all[k] + t * (all[k + BX] - all[k])
    const y0 = all[k + AY] + t * (all[k + BY] - all[k + AY])
    const piers = []
    const far = HANG + ACROSS_ALL + LEAST
    for (let gx = Math.floor((x0 - far) / CELL); gx <= (x0 + far) / CELL; gx++) for (let gy = Math.floor((y0 - far) / CELL); gy <= (y0 + far) / CELL; gy++) for (const p of placedAt(gx, gy)) if (Math.abs(p[0] - x0) < far && Math.abs(p[1] - y0) < far) piers.push(p)
    return { piers, arched: held && (held.near ? held.near(x0, y0, HANG + CELL) : true) }
  }
  const toSupport = (k, t, dir, { piers, arched }) => {
    const stands = (x, y, dx, dy, top, wide) => {
      const far = LOOK + wide
      for (let i = 0; i < piers.length; i++) {
        const px = piers[i][0] - x
        const py = piers[i][1] - y
        if (px < far && px > -far && py < far && py > -far && Math.abs(piers[i][2] - top) < SHARED && Math.abs(px * dx + py * dy) < LOOK && Math.abs(px * -dy + py * dx) < wide) return true
      }
      return false
    }
    let gone = 0
    let at = null
    for (let next = dir * (k + 1); next; next = goesOn(k, dir)) {
      k = Math.abs(next) - 1
      dir = Math.sign(next)
      const ex = all[k + BX] - all[k]
      const ey = all[k + BY] - all[k + AY]
      const long = Math.hypot(ex, ey)
      const start = at === null ? t * long : dir > 0 ? 0 : long
      const rest = dir > 0 ? long - start : start
      const count = Math.max(1, Math.ceil(rest / LOOK))
      for (let i = at === null ? 1 : 0; i <= count; i++) {
        const way = gone + rest * i / count
        if (way >= HANG) return HANG
        const s = (start + dir * rest * i / count) / long
        const x = all[k] + s * ex
        const y = all[k + AY] + s * ey
        const top = all[k + TA] + s * (all[k + TB] - all[k + TA])
        if ((piers.length && stands(x, y, ex / long, ey / long, top, all[k + HALF] + LEAST)) || top - all[k + THICK] - (groundAt ? groundAt(x, y) : 0) <= PIER_MIN_M || (arched && held(x, y, top))) return way
      }
      gone += rest
      at = 0
    }
    return onRamp(...(dir > 0 ? [all[k + BX], all[k + BY], all[k + TB]] : [all[k], all[k + AY], all[k + TA]])) ? gone : HANG
  }
  // Where a deck would hang long a pier stands a little farther along, else off the middle of the deck. Above a ramp or a trench the
  // width of that is what to doubt then, for the file often gives a ramp that of the whole street: a pier stands beside the lanes its
  // class has, or where that has no room either as if nothing ran beneath. The place farthest from any support comes first, and no more
  // of them than it takes.
  const nothing = [new Set(), new Set(), new Set()] // the places where nothing fits, by `doubt`
  // Whether a pier stands so near along a deck, its own or that of a line beside it.
  const pierNear = (k, t, reach) => {
    const ex = all[k + BX] - all[k]
    const ey = all[k + BY] - all[k + AY]
    const long = Math.hypot(ex, ey)
    return beside(all[k] + t * ex, all[k + AY] + t * ey, ex / long, ey / long, all[k + TA] + t * (all[k + TB] - all[k + TA]), reach, all[k + HALF] + LEAST, SHARED)
  }
  const spotOf = (k, t) => (Math.round(100 * (all[k] + t * (all[k + BX] - all[k]))) * 4000003 + Math.round(100 * (all[k + AY] + t * (all[k + BY] - all[k + AY])))) * 1009 + Math.round(5 * (all[k + TA] + t * (all[k + TB] - all[k + TA])))
  const hold = places => {
    const look = place => {
      const near = around(place.k, place.t)
      const a = toSupport(place.k, place.t, 1, near)
      const b = toSupport(place.k, place.t, -1, near)
      place.far = a + b > (place.row ? ROW_HANG : HANG) ? Math.min(a, b) : -1
      place.long = a + b > HANG
      place.most = a + b > (place.row ? 1.5 * HANG : HANG)
    }
    for (const place of places) {
      const { k, t } = place
      place.x = all[k] + t * (all[k + BX] - all[k])
      place.y = all[k + AY] + t * (all[k + BY] - all[k + AY])
      look(place)
      place.at = Math.round(place.far * 1e4)
      place.seen = piersStood.length
    }
    // the farthest first, of those as far the one farther south-west
    const queue = new Queue(places.filter(place => place.far >= 0), (a, b) => b.at - a.at || 0.6 * a.x + 0.8 * a.y - 0.6 * b.x - 0.8 * b.y)
    const reach = HANG + ACROSS_ALL + LEAST
    for (let place = queue.pop(); place; place = queue.pop()) {
      // (a support that came near since may stand nearer, and none farther)
      let came = false
      for (; place.seen < piersStood.length; place.seen++) came ||= Math.abs(piersStood[place.seen][0] - place.x) < reach && Math.abs(piersStood[place.seen][1] - place.y) < reach
      if (came) {
        look(place)
        if (place.far < 0) continue
        const at = Math.round(place.far * 1e4)
        if (at !== place.at) { place.at = at; queue.push(place); continue }
      }
      const { k, t, wet } = place
      // (for one that is missing in a row alone none stands in a ramp)
      const ramp = place.long && overRamp(k, t, CLEAR)
      // (most spans pass over a crossing whole, so an island in the middle of one comes last)
      const next = []
      for (const more of NEXT) { const at = onward(k, t, more); if (at) next.push(at) }
      // whether one stands now at the i-th of these, `last`: where that is an island
      const near = (i, last) => {
        const { k, t, island } = next[i]
        if (last && !island) return false
        const ex = all[k + BX] - all[k]
        const ey = all[k + BY] - all[k + AY]
        const x = all[k] + t * ex
        const y = all[k + AY] + t * ey
        // (near one that stands already another helps little)
        const { rail, spacing } = kinds[all[k + DECK]]
        const key = spotOf(k, t)
        if (nothing[doubt].has(key) || Boolean(isWet && !dry[k / FIELDS] && wetAt(x, y)) !== wet || pierNear(k, t, rail ? spacing : spacing / 2)) return false
        if (!last && (next[i].island ??= amid(k, t))) return false
        const stands = put(k, t, wet, 0, true, false)
        if (!stands && !spare) nothing[doubt].add(key)
        return stands
      }
      // on the middle at any of the places first, then off it, then with the ramp in doubt
      const some = () => {
        spare = null
        for (let i = 0; i < next.length; i++) if (near(i, false)) return true
        for (let i = 0; i < next.length; i++) if (near(i, true)) return true
        spare?.()
        return spare !== null
      }
      lean = true
      let stands = some()
      if (ramp) {
        // (at the edge of the lanes, or beside them where there is room, which reaches into them least)
        doubt = 2
        if (!stands) stands = some()
        doubt = 3
        spare = null
        if (!stands && place.most && !(stands = put(k, t, wet)) && spare) { spare(); stands = true }
        doubt = 0
      }
      lean = false
    }
  }
  // Whether water lies at a place, with a square of the decks all of one kind asked once.
  const wetSquares = new Uint8Array(grid.size) // 1: no water, 2: some, 3: nothing else
  const wetIn = (id, gx, gy) => {
    if (!wetSquares[id]) {
      const near = isWet.around((gx + 0.5) * CELL, (gy + 0.5) * CELL, CELL / 2 + 1)
      wetSquares[id] = !near ? 1 : near === isWet.all ? 3 : 2
    }
    return wetSquares[id]
  }
  const wetAt = (x, y) => {
    if (!isWet.around) return isWet(x, y)
    const gx = Math.floor(x / CELL)
    const gy = Math.floor(y / CELL)
    const id = squareAt(gx, gy)
    const all = id < 0 ? 2 : wetIn(id, gx, gy)
    return all === 2 ? isWet(x, y) : all === 3
  }
  // how far it is from a place to the shore, straight on, or Infinity
  const toShore = (x, y, dx, dy) => {
    for (let s = FAR_STEP; s <= FARTHEST; s += FAR_STEP) if (!wetAt(x + s * dx, y + s * dy)) return s
    return Infinity
  }
  const without = [] // the places without a pier: { k, t, wet }
  const putAt = (k, t, wet, least) => { if (!put(k, t, wet, least) && !kinds[all[k + DECK]].light) without.push({ k, t, wet }) }
  const dry = isWet && new Uint8Array(all.length / FIELDS) // the edges with no water near
  const isDry = k => {
    if (!isWet.around) return false
    const gx1 = Math.floor(Math.max(all[k], all[k + BX]) / CELL)
    const gy1 = Math.floor(Math.max(all[k + AY], all[k + BY]) / CELL)
    for (let gx = Math.floor(Math.min(all[k], all[k + BX]) / CELL); gx <= gx1; gx++) {
      for (let gy = Math.floor(Math.min(all[k + AY], all[k + BY]) / CELL); gy <= gy1; gy++) {
        const id = squareAt(gx, gy)
        if (id < 0) return false
        if (wetIn(id, gx, gy) > 1) return false
      }
    }
    return true
  }
  const overWater = (k, kind) => {
    const ex = all[k + BX] - all[k]
    const ey = all[k + BY] - all[k + AY]
    const long = Math.hypot(ex, ey)
    if (isDry(k)) { dry[k / FIELDS] = 1; return }
    const dx = ex / long
    const dy = ey / long
    const count = Math.max(1, Math.ceil(long / WET_STEP))
    let from = -1
    let before = null
    for (let i = 0; i <= count + 1; i++) {
      const s = long * i / count
      const wet = i <= count && wetAt(all[k] + s * dx, all[k + AY] + s * dy)
      // the piers at the banks
      if (before === true && !wet && i <= count) putAt(k, i / count, false, 6)
      if (before === false && wet) putAt(k, (i - 1) / count, false, 6)
      if (wet && from < 0) from = i
      if (!wet && from >= 0) {
        const a = long * from / count
        const b = long * (i - 1) / count
        // the way over the water, straight on beyond this edge
        const back = from ? 0 : toShore(all[k], all[k + AY], -dx, -dy)
        const on = i <= count ? 0 : toShore(all[k] + b * dx, all[k + AY] + b * dy, dx, dy)
        const start = back === Infinity ? 0 : back
        const wide = back + b - a + on
        const most = wide > PIER_WIDE_M ? PIER_SPAN_M.far : kind.rail ? PIER_SPAN_M.rail : kind.light ? PIER_SPAN_M.light : PIER_SPAN_M.road
        const span = wide === Infinity ? most : wide / Math.ceil(wide / most)
        for (let n = Math.ceil((start + 1e-6) / span); n * span < start + b - a + (on ? 1e-6 : -1); n++) if (n > 0) putAt(k, (a + n * span - start) / long, true, 6)
        from = -1
      }
      before = wet
    }
  }
  if (buffer && groundAt) {
    held = bridgesOf(kinds, all, FIELDS, {
      supports,
      groundAt,
      isWet: isWet ?? (() => false),
      across: (k, x, y, dx, dy, top) => { nearby(x, y); return whole(k, x, y, dx, dy, top, false) },
      free: freeAt,
      storey: (x, y, dx, dy, low, most) => {
        nearby(x, y)
        let high
        for (const o of lines) {
          if (kinds[all[o + DECK]].ramp) continue
          const ex = all[o + BX] - all[o]
          const ey = all[o + BY] - all[o + AY]
          const long = Math.hypot(ex, ey)
          const t = ((x - all[o]) * ex + (y - all[o + AY]) * ey) / long / long
          if (Math.abs(ex * dx + ey * dy) < ALONG * long || t < 0 || t > 1 || Math.abs((x - all[o]) * ey - (y - all[o + AY]) * ex) > (all[o + HALF] + STOREY) * long) continue
          const h = all[o + TA] + t * (all[o + TB] - all[o + TA])
          if (h > low && h < most && !(h <= high)) high = h
        }
        return high
      },
      put: (k, t, wet) => put(k, t, wet, 3, false),
      buffer
    })
  }
  frames()
  if (rows.length) {
    const arched = held
    held = (x, y, top) => arched?.(x, y, top) || inRow(x, y, top)
    held.near = (x, y, reach) => arched?.near(x, y, reach) || rows.some(r => Math.abs(r.x - x) < reach + HANG + r.half && Math.abs(r.y - y) < reach + HANG + r.half)
  }
  if (isWet) for (let k = 0; k < all.length; k += FIELDS) if (!kinds[all[k + DECK]].ramp) overWater(k, kinds[all[k + DECK]])
  let on = null // where the stretch before ends, and how far beyond it the next pier is due
  for (const { from, to, spacing: usual, structure, thick, light, rail, bare: [least, last] } of kinds) {
    if (from === to) continue
    let clear = 0
    if (structure && groundAt) for (let k = from; k < to; k += FIELDS) clear = Math.max(clear, (all[k + TA] + all[k + TB]) / 2 - thick - groundAt((all[k] + all[k + BX]) / 2, (all[k + AY] + all[k + BY]) / 2))
    const spacing = stepOf(structure, usual, clear)
    // a high beam bridge has few of them
    const few = structure && spacing > usual
    const stepAt = rail && !few ? railStep(from, to, usual) : () => spacing
    // the steps go on where a line does; a wide one begins with half of it, for short tracks lie between others
    let next = on && Math.hypot(all[from] - on.x, all[from + AY] - on.y) < 0.01 ? on.next : stepAt(0) > usual && !few ? stepAt(0) / 2 : stepAt(0)
    // where another deck lies in the place of an end that is cut, that one has its own piers
    let long = 0
    if (last) for (let k = from; k < to; k += FIELDS) long += Math.hypot(all[k + BX] - all[k], all[k + BY] - all[k + AY])
    const most = last ? long - last : Infinity
    let walked = 0
    // the misses since the last pier that stands on this stretch, and how far along it that is: between two near each other no deck hangs
    let misses = []
    let since = null
    let left = false // whether the one before was left out
    const stoodAt = far => {
      if (since === null || far === null || far - since > (misses.some(place => place.row) ? ROW_HANG : HANG)) without.push(...misses)
      misses = []
      left = false
      since = far
    }
    for (let k = from; k < to; k += FIELDS) {
      const length = Math.hypot(all[k + BX] - all[k], all[k + BY] - all[k + AY])
      while (next <= walked + length) {
        const due = next
        const step = stepAt(next)
        next += step
        if ((least && due <= least + 1) || due >= most - 1) continue
        const t = (due - walked) / length
        if (isWet && !dry[k / FIELDS] && wetAt(all[k] + t * (all[k + BX] - all[k]), all[k + AY] + t * (all[k + BY] - all[k + AY]))) continue
        spare = null
        lean = !light
        // (rails above a street pass over a crossing whole)
        const row = rail && step > usual && !few
        const before = piersStood.length
        let shift = 0
        const skipped = row && amid(k, t)
        let stands = false
        if (row) {
          const ex = all[k + BX] - all[k]
          const ey = all[k + BY] - all[k + AY]
          const more = alongside(all[k] + t * ex, all[k + AY] + t * ey, ex / length, ey / length, all[k + TA] + t * (all[k + TB] - all[k + TA]))
          const at = more === null ? null : onward(k, t, more)
          stands = at !== null && !amid(at.k, at.t) && put(at.k, at.t, false, step / 2, true, false)
          if (stands || spare) shift = more
          // (off the middle of its own deck sooner than at a place of its own)
          if (!stands && spare) { spare(); stands = true }
          spare = null
        }
        stands ||= !skipped && put(k, t, false, step / 2)
        lean = false
        // where there are few of them, and over a ramp or a trench, where many would go, each is looked for a little farther on too
        const over = !stands && !row && overRamp(k, t)
        let vain = false // whether nothing can stand at any of the places `hold` would try
        if (!stands && row) {
          vain = !spare && !skipped
          if (vain) nothing[0].add(spotOf(k, t))
          for (let i = 1; i < NEXT.length && !stands; i++) {
            const at = onward(k, t, NEXT[i])
            if (!at || nothing[0].has(spotOf(at.k, at.t))) continue
            if (amid(at.k, at.t) || pierNear(at.k, at.t, step / 2)) { vain = false; continue }
            lean = true
            spare = null
            stands = put(at.k, at.t, false, 0, true, false)
            shift = NEXT[i]
            lean = false
            if (!stands && !spare) nothing[0].add(spotOf(at.k, at.t))
            else vain = false
          }
          vain &&= !stands && !overRamp(k, t, CLEAR)
        }
        if (!row && !stands && (few || over)) stands = FARTHER[few ? 0 : step > 20 ? 1 : 2].some(more => { shift = more; const at = t + more / length; return at >= 0 && at <= 1 && put(k, at, false, step / 2, true, !over) })
        if (stands) stoodAt(piersStood.length > before ? due + shift : null)
        if (!stands && !light) {
          // (at the narrow step of rails every other place is enough, for `NEXT` reaches the one between)
          const narrow = !row && step <= NEXT.at(-2)
          // (and inside a house, as far as `NEXT` reaches, nothing is found)
          const x = all[k] + t * (all[k + BX] - all[k])
          const y = all[k + AY] + t * (all[k + BY] - all[k + AY])
          const wx = NEXT.at(-2) * (all[k + BX] - all[k]) / length
          const wy = NEXT.at(-2) * (all[k + BY] - all[k + AY]) / length
          const inside = inHouse?.(x, y) && inHouse(x + wx, y + wy) && inHouse(x - wx, y - wy)
          if (!inside && !vain && (!narrow || !left)) misses.push({ k, t, wet: false, row })
          left = !inside && narrow && !left
          if (!row && !spare) nothing[0].add(spotOf(k, t))
        }
      }
      walked += length
    }
    without.push(...misses)
    on = { x: all[to - FIELDS + BX], y: all[to - FIELDS + BY], next: next - walked }
  }
  if (without.length) hold(without)
}
