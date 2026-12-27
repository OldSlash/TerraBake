// Where the piers of the decks stand, as a pure function over the decks of `segmentPart` (tested under Node).
//
// A bridge has one row of them for all its lines: the decks that touch at one height are one body, whose widest line
// places them, in the middle of the whole. Over water they stand at the banks and on islands, and where the way
// between two of these is longer than the longest span at equal parts of it; on land at a fixed step. None stands on a
// road, walk or railway beneath, on the ground or on a lower deck: it comes to stand beside it, narrower or as
// two columns, or is left out. Nothing here knows the loaded tiles or the look but by the decks themselves.

import { bridgesOf, stepOf } from './arches.js'
import { Buckets, Grow } from './grow.js'
import { PIER_MIN_M, PIER_SPACING_M, ribbonClearance } from './segments.js'

/** The longest span over water of a road, of rails and of a walk, in metres; `far`: over a water wider than
 * PIER_WIDE_M, which bridges cross on many piers. */
export const PIER_SPAN_M = { road: 90, rail: 60, light: 45, far: 45 }
export const PIER_WIDE_M = 300
/** How far along its deck a pier reaches under rails, and under a road. */
export const PIER_ALONG = [1.2, 1.5]
const ACROSS = 0.4 // of the width of the whole deck, that a pier has on land,
const ACROSS_WET = 0.7 // and in the water
const LEAST = 2 // m, the least a pier is wide,
const LEAST_BESIDE = 1.2 // and one that has little room beside a road
const TOUCH = 0.8 // m, two decks nearer than this are one body
const LEVEL = 0.6 // m, the most their tops differ
const ALONG = 0.97 // the least cosine between lines that run side by side
const CLEAR = 0.8 // m, a pier keeps from the edge of a road beneath
const STOREY = 4 // m beside a deck where columns of the storey above still stand on it
const CELL = 40 // m, of the grid of the decks,
const ACROSS_ALL = 16 // and how far from its edge a line of the same whole deck is found
const [WET_STEP, FAR_STEP, FARTHEST] = [2.5, 5, 1500] // m, steps along a deck and to the shore, and the farthest one looks for it

const [AX, AY, BX, BY, TA, TB, HALF, THICK, DECK, FIELDS] = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]

/**
 * The piers under decks { points: [{ y, b }], xs, ys, deckThickness, half, cls, spacing, rail, bare } in metres.
 * `pieces`: gives the ribbons on the ground as `ribbonClearance` takes them; `groundAt` (x, y) -> metres; `isWet` (x, y):
 * whether water lies there; `stand` is called for each pier: x, y, angle, height, bottom, 0 under rails or 1, how
 * far it reaches across, and the number of its class. `more`: what the data say of the bridges, `supports` ([x, y, kind]
 * in metres), `inHouse` (x, y) whether a building stands there, and the `buffer` the bodies of the arches go into.
 */
export function placeAll (decks, pieces, unit, groundAt, isWet, stand, { supports = [], inHouse = null, buffer = null } = {}) {
  const edges = new Grow(Float64Array)
  const kinds = []
  for (const { points, xs, ys, deckThickness, half, cls, spacing, rail, bare, structure = 0, tone } of decks) {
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
    kinds.push({ from, to: edges.length, cls, spacing, rail, light: spacing === PIER_SPACING_M.light, bare: bare ?? [0, 0], structure, tone, thick: deckThickness })
  }
  const all = edges.take()
  if (!all.length) return
  const grid = new Buckets(take => {
    for (let k = 0; k < all.length; k += FIELDS) {
      const more = all[k + HALF] + ACROSS_ALL
      const gx1 = Math.floor((Math.max(all[k], all[k + BX]) + more) / CELL)
      const gy0 = Math.floor((Math.min(all[k + AY], all[k + BY]) - more) / CELL)
      const gy1 = Math.floor((Math.max(all[k + AY], all[k + BY]) + more) / CELL)
      for (let gx = Math.floor((Math.min(all[k], all[k + BX]) - more) / CELL); gx <= gx1; gx++) for (let gy = gy0; gy <= gy1; gy++) take(gx * 1000003 + gy, k)
    }
  })
  let clearance = null
  const onRibbon = (x, y) => (clearance ??= ribbonClearance(pieces(), 500, CLEAR / unit))(x / unit, y / unit)
  const lines = [] // of the decks near a place: the way along and across, and the height there
  const nearby = (x, y) => {
    lines.length = 0
    if (!grid.at(Math.floor(x / CELL) * 1000003 + Math.floor(y / CELL))) return
    for (let i = grid.from; i < grid.to; i++) lines.push(grid.values[i])
  }
  // The whole deck at (x, y) of one of its lines, that goes [dx, dy]: how far it reaches to the left and the right,
  // or null where another of its lines places the piers.
  const whole = (k, x, y, dx, dy, top, leads = true) => {
    let [left, right] = [all[k + HALF], -all[k + HALF]]
    let [thickRight, thickLeft] = [all[k + THICK], all[k + THICK]] // of the lines at the edges
    const others = []
    for (const o of lines) {
      if (all[o + DECK] === all[k + DECK]) continue
      const [ex, ey] = [all[o + BX] - all[o], all[o + BY] - all[o + AY]]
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
    others.sort((a, b) => Math.abs(a[0]) - Math.abs(b[0]) || a[0] - b[0])
    const [half, sign] = [all[k + HALF], dx > 1e-6 || (dx > -1e-6 && dy > 0) ? 1 : -1]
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
  const placed = new Map() // by squares of the grid: [x, y, top]
  const beside = (x, y, dx, dy, top, way, wide) => {
    const reach = Math.max(way, wide)
    for (let gx = Math.floor((x - reach) / CELL); gx <= Math.floor((x + reach) / CELL); gx++) {
      for (let gy = Math.floor((y - reach) / CELL); gy <= Math.floor((y + reach) / CELL); gy++) {
        for (const [px, py, high] of placed.get(gx * 1000003 + gy) ?? []) if (Math.abs(high - top) < 1.5 && Math.abs((px - x) * dx + (py - y) * dy) < way && Math.abs((px - x) * -dy + (py - y) * dx) < wide) return true
      }
    }
    return false
  }
  // Whether nothing lies or stands at a place under a deck.
  const freeAt = (px, py, under, bottom) => {
    if (onRibbon(px, py) || inHouse?.(px, py)) return false
    nearby(px, py)
    return !lines.some(o => {
      if (Math.min(all[o + TA], all[o + TB]) > under - 0.3) return false
      const [ox, oy] = [all[o + BX] - all[o], all[o + BY] - all[o + AY]]
      const s = Math.max(0, Math.min(1, ((px - all[o]) * ox + (py - all[o + AY]) * oy) / (ox * ox + oy * oy)))
      const high = all[o + TA] + s * (all[o + TB] - all[o + TA])
      return high < under - 0.3 && high > bottom + 0.3 && Math.hypot(all[o] + s * ox - px, all[o + AY] + s * oy - py) < all[o + HALF] + CLEAR
    })
  }
  let held = null // where a bridge has its supports already
  // Puts what fits under the whole deck at a place of an edge: a pier in the middle, one beside what lies there, two
  // columns, or nothing.
  // (true where none is wanted there or one was put).
  const put = (k, t, wet, least = 0, leads = true) => {
    const [ex, ey] = [all[k + BX] - all[k], all[k + BY] - all[k + AY]]
    const long = Math.hypot(ex, ey)
    const [dx, dy] = [ex / long, ey / long]
    const [x, y] = [all[k] + t * ex, all[k + AY] + t * ey]
    const top = all[k + TA] + t * (all[k + TB] - all[k + TA])
    const under = top - all[k + THICK]
    const bottom = groundAt ? groundAt(x, y) : 0
    if (!(under - bottom > PIER_MIN_M) || held?.(x, y, top)) return true
    nearby(x, y)
    const deck = whole(k, x, y, dx, dy, top, leads)
    if (!deck) return true
    const [right, left] = deck
    if (least && beside(x, y, dx, dy, top, least, left - right)) return true
    const free = c => freeAt(x - dy * c, y + dx * c, under, bottom)
    // the free stretches across
    const width = left - right
    const count = Math.max(2, Math.round((width - 0.6) / 0.5))
    const at = i => right + 0.3 + (width - 0.6) * i / count
    const want = Math.min(width, Math.max(LEAST, (wet ? ACROSS_WET : ACROSS) * width))
    const middle = (left + right) / 2
    const stood = (c, across) => {
      const kind = kinds[all[k + DECK]]
      stand(x - dy * c, y + dx * c, Math.atan2(dy, dx), under - bottom, bottom, kind.rail ? 0 : 1, across, kind.cls)
    }
    const stands = () => {
      const key = Math.floor(x / CELL) * 1000003 + Math.floor(y / CELL)
      if (!placed.has(key)) placed.set(key, [])
      placed.get(key).push([x, y, top])
    }
    // mostly nothing lies where it is to stand, and the rest need not be looked at
    const step = (width - 0.6) / count
    const [first0, last0] = [Math.floor((middle - want / 2 - right - 0.3) / step), Math.ceil((middle + want / 2 - right - 0.3) / step)]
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
    const [first, last] = [fits[0], fits.at(-1)]
    if (near) stood((near[0] + near[1]) / 2, near[1] - near[0])
    else if (first && first !== last) {
      // a column on either side of what lies in the middle
      stood(Math.min((first[0] + first[1]) / 2, first[0] + 1), Math.min(LEAST, first[1] - first[0]))
      stood(Math.max((last[0] + last[1]) / 2, last[1] - 1), Math.min(LEAST, last[1] - last[0]))
    } else return false
    stands()
    return true
  }
  // how far it is from a place to the shore, straight on, or Infinity
  const toShore = (x, y, dx, dy) => {
    for (let s = FAR_STEP; s <= FARTHEST; s += FAR_STEP) if (!isWet(x + s * dx, y + s * dy)) return s
    return Infinity
  }
  const overWater = (k, kind) => {
    const [ex, ey] = [all[k + BX] - all[k], all[k + BY] - all[k + AY]]
    const long = Math.hypot(ex, ey)
    const [dx, dy] = [ex / long, ey / long]
    const count = Math.max(1, Math.ceil(long / WET_STEP))
    let from = -1
    let before = null
    for (let i = 0; i <= count + 1; i++) {
      const s = long * i / count
      const wet = i <= count && isWet(all[k] + s * dx, all[k + AY] + s * dy)
      // the piers at the banks
      if (before === true && !wet && i <= count) put(k, i / count, false, 6)
      if (before === false && wet) put(k, (i - 1) / count, false, 6)
      if (wet && from < 0) from = i
      if (!wet && from >= 0) {
        const [a, b] = [long * from / count, long * (i - 1) / count]
        // the way over the water, straight on beyond this edge
        const back = from ? 0 : toShore(all[k], all[k + AY], -dx, -dy)
        const on = i <= count ? 0 : toShore(all[k] + b * dx, all[k + AY] + b * dy, dx, dy)
        const [start, wide] = [back === Infinity ? 0 : back, back + b - a + on]
        const most = wide > PIER_WIDE_M ? PIER_SPAN_M.far : kind.rail ? PIER_SPAN_M.rail : kind.light ? PIER_SPAN_M.light : PIER_SPAN_M.road
        const span = wide === Infinity ? most : wide / Math.ceil(wide / most)
        for (let n = Math.ceil((start + 1e-6) / span); n * span < start + b - a + (on ? 1e-6 : -1); n++) if (n > 0) put(k, (a + n * span - start) / long, true, 6)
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
          const [ex, ey] = [all[o + BX] - all[o], all[o + BY] - all[o + AY]]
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
  if (isWet) for (let k = 0; k < all.length; k += FIELDS) overWater(k, kinds[all[k + DECK]])
  let on = null // where the stretch before ends, and how far beyond it the next pier is due
  for (const { from, to, spacing: usual, structure, thick, bare: [least, last] } of kinds) {
    if (from === to) continue
    let clear = 0
    if (structure && groundAt) for (let k = from; k < to; k += FIELDS) clear = Math.max(clear, (all[k + TA] + all[k + TB]) / 2 - thick - groundAt((all[k] + all[k + BX]) / 2, (all[k + AY] + all[k + BY]) / 2))
    const spacing = stepOf(structure, usual, clear)
    // the steps go on where a line does
    let next = on && Math.hypot(all[from] - on.x, all[from + AY] - on.y) < 0.01 ? on.next : spacing
    // where another deck lies in the place of an end that is cut, that one has its own piers
    let long = 0
    if (last) for (let k = from; k < to; k += FIELDS) long += Math.hypot(all[k + BX] - all[k], all[k + BY] - all[k + AY])
    const most = last ? long - last : Infinity
    let walked = 0
    for (let k = from; k < to; k += FIELDS) {
      const length = Math.hypot(all[k + BX] - all[k], all[k + BY] - all[k + AY])
      for (; next <= walked + length; next += spacing) {
        if ((least && next <= least + 1) || next >= most - 1) continue
        const t = (next - walked) / length
        if (isWet?.(all[k] + t * (all[k + BX] - all[k]), all[k + AY] + t * (all[k + BY] - all[k + AY]))) continue
        // a high beam bridge has few of them: each is looked for a little farther on too
        const farther = structure && spacing > usual ? [0, 4, -4, 8, -8, 12, -12] : [0]
        farther.map(more => t + more / length).some(t => t >= 0 && t <= 1 && put(k, t, false, spacing / 2))
      }
      walked += length
    }
    on = { x: all[to - FIELDS + BX], y: all[to - FIELDS + BY], next: next - walked }
  }
}
