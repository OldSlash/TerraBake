// How wide the streets on the ground are, as a pure function over the segment layer (tested under Node), for every look.
//
// The width a line states is often that of the whole street from house to house, with its other carriageway and the median;
// some state far too little, and most state none, so that their class is all that is known. What lies beside the line tells
// more: the kerb is a little before a mapped walk, the way to another carriageway is shared with it, and no roadway runs
// through a house. Each side is looked at by itself, so a line that is not in the middle of its street is moved there
// (road-room.js), and a street is as wide all the way between two junctions. What the
// values are read off is in docs/road-construction-rules.md, "Width".

import { free } from './free.js'
import { Grow, Ids } from './grow.js'
import { lengthOf } from './lists.js'
import { edgeStates, segmentStyle, vertexHeights } from './segments.js'

/** Starting values. */
export const STREET = {
  walk: [2, 16], // m, so far off a walk is one of this street,
  kerb: 0.2, // and the kerb lies this share of the way before its line,
  verge: [1, 2.5], // but at least and at most so many metres
  odd: 2.3, // more than so many usual half widths off, a walk goes its own way
  reach: 25, // m, how far off another road is looked for
  seen: 0.5, // of its way a street has a walk or a road beside it, or it counts as none
  strip: [2, 6, 0.5], // m left between the two carriageways of a street at most, half of what their lines lie farther apart than this, or none
  step: 20, // m between two places it is looked at
  short: 4, // m, a shorter edge tells nothing where there are longer ones
  one: 0.8, // of the width of its class for both directions a street of one direction has,
  half: 0.5, // and a carriageway of a motorway or a ramp; any other at least so much
  stated: 2 / 3, // of a stated width that is the whole street's is roadway,
  most: 0.85, // at most so much of the class's for one direction,
  small: 1.2, // of a small street, in which cars are parked,
  both: 1.7, // and for two
  doubt: [1.05, 1.25], // times half the least width, and of an expressway: from here on a stated one is doubted as too wide,
  less: 1.5, // and where walks leave so many times as much room as too narrow
  shoulder: 2.2, // m on the outer side of an expressway
  fill: [5, 8], // m, a narrower strip beside a motorway is paved, and one before its other carriageway,
  along: 0.9, // along so much of its way
  column: 1.4, // m from the middle line of a viaduct along a street to the side of its columns and what is clear before them
  keep: 0.8, // of its least half width a street has beside rails and columns: nearer ones lie in it, or stand over it
  brief: 40, // m, a shorter stretch that goes straight on in a longer one has the walks of the crossing beside it, and not its own
  hops: 3, // streets on from here a walk may tell of the kerb
  straight: 0.95, // the cosine of the turn up to which a street goes on in another
  house: 0.4, // m between a roadway and a house
  stairs: 1.5, // m, what the way down to an underpass takes on either side of where it begins
  over: 1, // m, a house that reaches farther over the middle line than this is none beside the street
  least: [0.43, 0.3], // of its class's width a street keeps between houses, one of one direction,
  narrow: 2.5 // m, and any
}
const SMALL = new Set(['residential', 'unclassified', 'living_street'])
const EXPRESS = new Set(['motorway', 'trunk'])
// of the other ways for cars, drives and tracks, walks tell nothing
const STREETS = new Set([...SMALL, ...EXPRESS, 'primary', 'secondary', 'tertiary'])
const LINK = 1 // a subclass
const ALONG = 0.97 // the least cosine between lines that run side by side
const [LEVEL, APART] = [1.5, 4.5] // m, how far a walk and a road may lie above or below a street and still be beside it
const BED = 1.15 // a bed of rails is drawn a little wider than its class
const ROOF = 8 // the kind of an outbuilding (openings.js)
const NONE = -1
// of every edge of a walk, a road or rails, one number after the other: its feature, x and y of its beginning, its direction and length, its heights
// at both ends, and what it is (0 a road, 1 a walk, 2 rails) or, of rails, half their width
const [F, AX, AY, DX, DY, LENGTH, H, H1, WHAT, FIELDS] = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]
const CELL = 50 // m, of the grid of those edges
const LOT = 24 // m, of the grid the houses are looked for in

// Whole numbers by the squares of a map they lie in: `visit(take)` calls take(gx, gy, value) for each, the same twice; those of a square are in `values`
// from `starts[at(gx, gy)]` to before the next start, in that order. Squares far apart may share a list: who reads it asks where a thing lies in any case.
class Squares {
  constructor (count, visit) {
    let side = 64
    while (side * side < 2 * count) side *= 2
    this.side = side
    const starts = this.starts = new Int32Array(side * side + 1)
    visit((gx, gy) => { starts[this.at(gx, gy) + 1]++ })
    for (let k = 0; k < side * side; k++) starts[k + 1] += starts[k]
    const values = this.values = new Int32Array(starts[side * side])
    const next = starts.slice()
    visit((gx, gy, value) => { values[next[this.at(gx, gy)]++] = value })
    free(next)
  }

  at (gx, gy) { return (gy & (this.side - 1)) * this.side + (gx & (this.side - 1)) }

  letGo () { free(this.starts, this.values) }
}

/** What is known of a class of roads, widths in metres: `whole` that of both directions, `base` half of the least one it has where the file
 * states none, `usual` half of what it has then, `least` what it keeps between houses. */
export function classOf (style, oneway, link) {
  const { name, width: whole } = style
  const street = STREETS.has(name)
  const base = (oneway ? STREET.half * whole : whole) / 2
  // what is known of an expressway or a ramp is its lanes alone
  const usual = oneway && street && name !== 'motorway' && !link ? STREET.one * whole / 2 : base
  return { name, street, small: SMALL.has(name), express: EXPRESS.has(name), whole, oneway, base, usual, least: Math.max(STREET.narrow, STREET.least[oneway ? 1 : 0] * whole) }
}

/**
 * How far every road on the ground reaches to the left and to the right of its line, in metres: two numbers a feature, both 0 where it stays
 * as it is. `houses`: the layers of the buildings, one or the pieces of it.
 */
export const streetWidths = (layer, unit, houses = []) => besideHouses(besideLines(layer, unit), unit, houses)

/**
 * The same by all but the houses (`sides`), and what `besideHouses` takes: which roads are to give way to them (`assumed`), how wide each stays in any
 * case (`least`), which lines are one street between two junctions (`Ends`), where walks go down to an underpass (`stairs`), and the edges of those roads,
 * five numbers each and `owner`, its road.
 */
export function besideLines (layer, unit) {
  const { featureCount: count, kind, columns } = layer
  const out = new Float64Array(2 * count)
  const classes = []
  // of a road its class, whether it is a ramp and whether it runs in one direction, -1 for all else
  const codes = new Int32Array(count).fill(NONE)
  const what = new Int8Array(count).fill(NONE)
  for (let f = 0; f < count; f++) {
    const code = columns.class ? columns.class[f] : 0
    const style = segmentStyle(kind[f], code)
    what[f] = kind[f] === 2 ? 2 : style.name === 'footway' ? 1 : style.light ? NONE : 0
    if (what[f] !== 0) continue
    codes[f] = 4 * code + (columns.subclass && columns.subclass[f] === LINK ? 2 : 0) + (columns.oneway && columns.oneway[f] ? 1 : 0)
    classes[codes[f]] ??= classOf(style, (codes[f] & 1) === 1, (codes[f] & 2) > 0)
  }
  const kerbs = new Float64Array(2 * count).fill(NONE) // how far off a walk says the kerb is
  const limits = new Float64Array(2 * count).fill(Infinity) // how far a side may reach beside another road, rails or columns
  const twins = new Uint8Array(count) // on which sides the other carriageway of the street lies
  const nextTo = new Int32Array(2 * count).fill(NONE) // beside which side of which road each side runs, twice its feature and the side,
  const aparts = [new Float64Array(2 * count), new Float64Array(2 * count)] // and how far apart their lines are along most of the way, and along half of it
  const stated = new Float64Array(count) // the width the file states along most of the line, 0 for none
  const looked = new Uint8Array(count)
  const longs = new Float64Array(count) // how long each is, as far as it was looked along
  const seen = new Beside(layer, unit, what)
  for (let f = 0; f < count; f++) {
    if (what[f] !== 0) continue
    const own = classes[codes[f]]
    if (!seen.look(f, own)) continue
    looked[f] = 1
    stated[f] = seen.stated
    longs[f] = seen.long
    if (!seen.count) continue
    for (let side = 0; side < 2; side++) {
      const walk = own.street ? seen.walk(side) : NONE
      const kerb = walk - Math.min(STREET.verge[1], Math.max(STREET.verge[0], STREET.kerb * walk))
      if (walk > 0 && kerb <= STREET.odd * own.usual) kerbs[2 * f + side] = kerb
      let most = seen.rails(side, own.base * STREET.keep)
      const far = seen.road(side)
      if (far > 0) {
        const other = classes[codes[seen.by]]
        const twin = own.oneway && other.oneway && seen.turned
        if (twin) twins[f] |= 1 << side
        const by = seen.by
        nextTo[2 * f + side] = 2 * by + (seen.turned ? side : 1 - side)
        if (own.name === 'motorway') {
          aparts[0][2 * f + side] = seen.road(side, STREET.along)
          aparts[1][2 * f + side] = far
        }
        const strip = twin && own.name !== 'motorway' ? stripAt(far) : 0
        most = Math.min(most, (far - strip) * own.base / (own.base + other.base))
      }
      limits[2 * f + side] = most
    }
  }
  seen.letGo()
  const ends = new Ends(layer, codes, looked)
  ends.leaveBrief(kerbs, longs)
  ends.tellOn(kerbs, limits)
  ends.letGo()
  // what is only assumed gives way to houses
  for (let f = 0; f < count; f++) if (looked[f] && !sidesOf(classes[codes[f]], stated[f], kerbs, limits, twins[f], 2 * f, out)) looked[f] = 0
  evenSides(ends, out, looked, longs)
  pave(f => looked[f] > 0 && stated[f] > 0 && classes[codes[f]].name === 'motorway', stated, nextTo, aparts, out)
  free(kerbs, limits, stated, longs, nextTo, ...aparts)
  const least = Float64Array.from(looked, (is, f) => (is ? classes[codes[f]].least : 0))
  return { sides: out, assumed: looked, least, first: ends.first, some: Int32Array.from(ends.some), stairs: stairsOf(layer, unit), ...edgesOf(layer, unit, looked) }
}

/** The two sides of one street, as far as walks, other roads and a stated width tell them, into `out` from `at` on. Gives whether they are only
 * assumed, and not stated. */
export function sidesOf (own, stated, kerbs, limits, twins, at, out) {
  const { base, usual, whole, oneway, small, express, street } = own
  const a = kerbs[at]
  const b = kerbs[at + 1]
  const told = a > 0 && b > 0 ? a + b : a > 0 || b > 0 ? 2 * Math.max(a, b) : 0
  const wide = stated > 0 && stated / 2 > base * STREET.doubt[express ? 1 : 0]
  const put = (left, right, assumed = true) => {
    out[at] = Math.min(left, limits[at])
    out[at + 1] = Math.min(right, limits[at + 1])
    return assumed
  }
  // a narrower one is believed, unless walks lie far beyond it, which beside an expressway they do: such a road stays as it is but beside others
  if (stated > 0 && !wide && (express || told <= STREET.less * stated)) return limits[at] >= stated / 2 && limits[at + 1] >= stated / 2 ? false : put(stated / 2, stated / 2, false)
  // what is roadway of a stated width: of the whole street's two carriageways have a share each
  const cap = whole * (oneway ? (small ? STREET.small : STREET.most) : STREET.both)
  const lanes = wide ? Math.max(2 * base, Math.min(STREET.stated * stated / (twins ? 2 : 1), cap)) : 2 * (stated > 0 && express ? base : usual)
  // (a walk beside an expressway says little of its kerb: there is a shoulder and a verge)
  if (express && stated > 0) {
    const side = k => lanes / 2 + (twins && !(twins & (1 << k)) ? STREET.shoulder : 0)
    return put(side(0), side(1))
  }
  if (a > 0 && b > 0) return put(a, b)
  if (!(a > 0 || b > 0) || !street) return put(lanes / 2, lanes / 2)
  const [k, j] = a > 0 ? [0, 1] : [1, 0]
  let kerb = kerbs[at + k]
  let other
  if (wide) other = Math.max(base, lanes - kerb)
  else if (twins & (1 << j)) {
    // the line of a carriageway lies in its middle where no width tells otherwise
    kerb = Math.min(kerb, Math.max(base, limits[at + j]))
    other = Math.max(kerb, base)
  } else other = Math.max(Math.min(base, kerb), Math.min(kerb, cap - kerb))
  return k ? put(other, kerb) : put(kerb, other)
}

// How wide a strip is left between two carriageways whose lines lie so far apart.
function stripAt (far) {
  const [most, from, least] = STREET.strip
  const strip = Math.min(most, (far - from) / 2)
  return strip < least ? 0 : strip
}

// A narrow strip beside a motorway is pavement: a shoulder, a barrier, the wedge before a ramp. `doubted`: which roads are such ones whose stated
// width does not count, and that would leave one.
function pave (doubted, stated, nextTo, aparts, out) {
  const more = []
  for (let at = 0; at < nextTo.length; at++) {
    if (nextTo[at] < 0 || !doubted(at >> 1)) continue
    const other = nextTo[at]
    // a road that stays as it is has no sides here
    const beside = out[other] || out[other ^ 1] ? out[other] : stated[other >> 1] / 2
    if (!beside) continue
    // two that run against one another have the same side towards each other
    const most = STREET.fill[(at ^ other) & 1 ? 0 : 1]
    const strip = aparts.map(far => far[at] - out[at] - beside).find(strip => strip > 0 && strip <= most)
    if (strip) more.push([at, doubted(other >> 1) && nextTo[other] === at ? strip / 2 : strip])
  }
  for (const [at, strip] of more) out[at] += strip
}

/** What a street has beside it: `look(f)` goes along it, then `walk`, `road` and `rails` tell of each side what lies there along most of its way. */
class Beside {
  constructor (layer, unit, what) {
    Object.assign(this, { layer, unit, stated: 0, count: 0, long: 0, by: NONE, turned: false })
    const { featureCount, x, y, partOffsets, vertexOffsets, kind, columns } = layer
    let most = 0
    for (let f = 0; f < featureCount; f++) if (what[f] !== NONE) most += vertexOffsets[partOffsets[f + 1]] - vertexOffsets[partOffsets[f]]
    const lines = new Grow(Float64Array, FIELDS * most)
    const linesOf = f => {
      const states = lengthOf(columns.spans, f) ? edgeStates(layer, f) : null
      const zs = lengthOf(columns.zs, f) ? vertexHeights(layer, f) : null
      const v0 = vertexOffsets[partOffsets[f]]
      const half = what[f] === 2 ? BED * segmentStyle(kind[f], columns.class ? columns.class[f] : 0).width / 2 : what[f] === 1 ? NONE : 0
      for (let p = partOffsets[f]; p < partOffsets[f + 1]; p++) {
        for (let v = vertexOffsets[p]; v < vertexOffsets[p + 1] - 1; v++) {
          if (states && (states[v - v0].tunnel || states[v - v0].enclosed)) continue
          const ax = x[v] * unit
          const ay = y[v] * unit
          const dx = x[v + 1] * unit - ax
          const dy = y[v + 1] * unit - ay
          const length = Math.hypot(dx, dy)
          if (length < 0.2) continue
          const at = lines.more(FIELDS)
          const { list } = lines
          list[at + F] = f
          list[at + AX] = ax
          list[at + AY] = ay
          list[at + DX] = dx / length
          list[at + DY] = dy / length
          list[at + LENGTH] = length
          list[at + H] = zs ? zs[v - v0] : 0
          list[at + H1] = zs ? zs[v + 1 - v0] : 0
          list[at + WHAT] = half
        }
      }
    }
    for (let f = 0; f < featureCount; f++) if (what[f] !== NONE) linesOf(f)
    const all = this.lines = lines.take()
    this.grid = new Squares(all.length / FIELDS, take => {
      for (let k = 0; k < all.length; k += FIELDS) {
        const ax = all[k + AX]
        const ay = all[k + AY]
        const bx = ax + all[k + DX] * all[k + LENGTH]
        const by = ay + all[k + DY] * all[k + LENGTH]
        const gx1 = Math.floor(Math.max(ax, bx) / CELL)
        const gy1 = Math.floor(Math.max(ay, by) / CELL)
        for (let gx = Math.floor(Math.min(ax, bx) / CELL); gx <= gx1; gx++) for (let gy = Math.floor(Math.min(ay, by) / CELL); gy <= gy1; gy++) take(gx, gy, k)
      }
    })
    this.#room(256)
    this.found = []
  }

  letGo () {
    free(this.lines)
    this.grid.letGo()
  }

  // Room for so many places along a street: how long a way each stands for, and by its two sides how far off the nearest walk, road and rails are, and
  // the edge of that road, less 1 where it runs against this one.
  #room (n) {
    this.ways = new Float64Array(n)
    this.walks = new Float64Array(2 * n)
    this.roads = new Float64Array(2 * n)
    this.tracks = new Float64Array(2 * n)
    this.edges = new Float64Array(2 * n)
  }

  /** Whether a road has a stretch on the ground whose width may be another; what lies beside that is known then. */
  look (f, own) {
    const { layer, unit } = this
    const { x, y, partOffsets, vertexOffsets, columns } = layer
    const v0 = vertexOffsets[partOffsets[f]]
    const states = lengthOf(columns.spans, f) ? edgeStates(layer, f) : null
    const zs = lengthOf(columns.zs, f) ? vertexHeights(layer, f) : null
    this.count = this.long = this.stated = 0
    const lengthAt = v => Math.hypot(x[v + 1] - x[v], y[v + 1] - y[v]) * unit
    let longest = -1
    const widths = states ? new Map() : null // the stated ones and how long each is
    for (let p = partOffsets[f]; p < partOffsets[f + 1]; p++) {
      for (let v = vertexOffsets[p]; v < vertexOffsets[p + 1] - 1; v++) {
        if (states && !isOpen(states, v - v0)) continue
        const length = lengthAt(v)
        longest = Math.max(longest, length)
        if (states) widths.set(states[v - v0].width, (widths.get(states[v - v0].width) ?? 0) + length)
      }
    }
    if (longest < 0) return false
    let most = -1
    if (states) for (const [width, length] of widths) if (length > most) [most, this.stated] = [length, width]
    // a drive as wide as its class shares nothing
    if (!own.street && !(this.stated > 0)) return true
    const least = Math.min(STREET.short, longest)
    const reach = own.oneway ? STREET.reach : STREET.walk[1]
    for (let p = partOffsets[f]; p < partOffsets[f + 1]; p++) {
      for (let v = vertexOffsets[p]; v < vertexOffsets[p + 1] - 1; v++) {
        const length = lengthAt(v)
        if (length < least || length < 0.2 || (states && !isOpen(states, v - v0))) continue
        this.#beside(f, x[v] * unit, y[v] * unit, (x[v + 1] - x[v]) * unit / length, (y[v + 1] - y[v]) * unit / length, length, zs ? zs[v - v0] : 0, zs ? zs[v + 1 - v0] : 0, reach)
      }
    }
    return true
  }

  // The places along one edge: every line beside it is asked once for all of them.
  #beside (f, ax, ay, dx, dy, length, low, high, reach) {
    const { lines, grid } = this
    const n = Math.ceil(length / STREET.step)
    const from = this.count
    this.count += n
    if (this.count > this.ways.length) {
      const old = [this.ways, this.walks, this.roads, this.tracks, this.edges]
      this.#room(2 * this.count)
      ;[this.ways, this.walks, this.roads, this.tracks, this.edges].forEach((list, k) => list.set(old[k]))
    }
    const { ways, walks, roads, tracks, edges } = this
    for (let s = from; s < this.count; s++) {
      ways[s] = length / n
      walks[2 * s] = walks[2 * s + 1] = roads[2 * s] = roads[2 * s + 1] = tracks[2 * s] = tracks[2 * s + 1] = Infinity
    }
    this.long += length
    const bx = ax + dx * length
    const by = ay + dy * length
    const gx1 = Math.floor((Math.max(ax, bx) + reach) / CELL)
    const gy1 = Math.floor((Math.max(ay, by) + reach) / CELL)
    for (let gx = Math.floor((Math.min(ax, bx) - reach) / CELL); gx <= gx1; gx++) {
      for (let gy = Math.floor((Math.min(ay, by) - reach) / CELL); gy <= gy1; gy++) {
        const square = grid.at(gx, gy)
        for (let i = grid.starts[square]; i < grid.starts[square + 1]; i++) {
          const k = grid.values[i]
          const cosine = lines[k + DX] * dx + lines[k + DY] * dy
          if ((cosine < ALONG && cosine > -ALONG) || lines[k + F] === f) continue
          const px = lines[k + AX] - ax
          const py = lines[k + AY] - ay
          const own = lines[k + LENGTH]
          // from where to where along this edge the other lies
          const start = px * dx + py * dy
          const end = start + cosine * own
          if ((start < 0 && end < 0) || (start > length && end > length)) continue
          const across = py * dx - px * dy
          const lean = (lines[k + DY] * dx - lines[k + DX] * dy) / cosine // so far it comes nearer in a metre
          const half = lines[k + WHAT] // -1 for a walk, 0 for a road
          for (let s = 0; s < n; s++) {
            const at = (s + 0.5) * length / n
            const along = (at - start) / cosine
            if (along < 0 || along > own) continue
            const off = across + lean * (at - start)
            const far = Math.abs(off)
            if (far < 1 || far > reach) continue
            const higher = lines[k + H] + along / own * (lines[k + H1] - lines[k + H]) - low - at / length * (high - low)
            const place = 2 * (from + s) + (off > 0 ? 0 : 1)
            // what runs high above the street and along it stands on columns beside its roadway
            if (higher > APART && half >= 0) {
              if (far - STREET.column < tracks[place]) tracks[place] = far - STREET.column
              continue
            }
            if (Math.abs(higher) > (half ? LEVEL : APART)) continue
            if (half < 0) {
              if (far >= STREET.walk[0] && far <= STREET.walk[1] && far < walks[place]) walks[place] = far
            } else if (half > 0) {
              if (far - half < tracks[place]) tracks[place] = far - half
            } else if (far < roads[place]) {
              roads[place] = far
              edges[place] = cosine < 0 ? -k - 1 : k
            }
          }
        }
      }
    }
  }

  // The value that half of the way has at most (or `part` of it), of a list by places, or NONE where less than half of the way has one: `ok(place)`. Sets
  // `at`, the place.
  #middle (list, side, ok, part = 0.5) {
    const { ways, found } = this
    found.length = 0
    let sum = 0
    for (let s = 0; s < this.count; s++) {
      const place = 2 * s + side
      if (!ok(place)) continue
      sum += ways[s]
      let n = found.length
      found.push(place)
      for (; n > 0 && list[found[n - 1]] > list[place]; n--) found[n] = found[n - 1]
      found[n] = place
    }
    if (!sum || sum < STREET.seen * this.long) return NONE
    let half = 0
    for (const place of found) {
      half += ways[place >> 1]
      this.at = place
      if (half >= sum * part) break
    }
    return list[this.at]
  }

  /** How far off a walk goes along a side with no road before it, or NONE. */
  walk (side) { return this.#middle(this.walks, side, k => this.walks[k] < this.roads[k]) }

  /** How far off the next road goes along a side with no walk before it, or NONE; `by` is that road then, and `turned` whether it runs against this one. */
  road (side, part) {
    const far = this.#middle(this.roads, side, k => this.roads[k] < Infinity && this.roads[k] <= this.walks[k], part)
    if (far > 0) {
      const edge = this.edges[this.at]
      this.turned = edge < 0
      this.by = this.lines[(edge < 0 ? -edge - 1 : edge) + F]
    }
    return far
  }

  /** How much room rails or the columns of a viaduct leave on a side, Infinity where there are none or where they lie nearer than `least`, in the street. */
  rails (side, least) {
    const far = this.#middle(this.tracks, side, k => this.tracks[k] < Infinity)
    return far >= least ? far - STREET.house : Infinity
  }
}

/** Whether the width of an edge may be another than the file says: it lies on the ground, is seen, and is not the last stretch before a
 * bridge, which has the width of that. */
export function isOpen (states, e) {
  const { bridge, tunnel, enclosed, width } = states[e]
  if (bridge || tunnel || enclosed) return false
  if (!(width > 0)) return true
  for (const step of [-1, 1]) {
    let k = e + step
    while (k >= 0 && k < states.length && states[k].width === width && !states[k].bridge) k += step
    if (k >= 0 && k < states.length && states[k].width === width) return false
  }
  return true
}

/** Which streets go on in which: `pairs` where one goes straight on, over junctions too (`tellOn`), and `first` between two junctions, for those of `some`
 * that are not alone there (`evenSides`). */
class Ends {
  constructor (layer, codes, looked) {
    const { featureCount, x, y, partOffsets, vertexOffsets } = layer
    // the ends by their places: at each the last one, and of each the one before it
    const places = new Ids()
    const last = new Grow(Int32Array)
    const before = new Grow(Int32Array)
    const features = new Grow(Int32Array)
    const ways = new Grow(Float64Array)
    // the pairs that go straight on into one another: twice the feature of each, and 1 where they run against one another
    const pairs = this.pairs = new Grow(Int32Array)
    for (let f = 0; f < featureCount; f++) {
      if (!looked[f]) continue
      for (let p = partOffsets[f]; p < partOffsets[f + 1]; p++) {
        const from = vertexOffsets[p]
        const to = vertexOffsets[p + 1] - 1
        if (to <= from) continue
        for (let end = 0; end < 2; end++) {
          const v = end ? to : from
          const dx = x[end ? v - 1 : v + 1] - x[v]
          const dy = y[end ? v - 1 : v + 1] - y[v]
          const length = Math.hypot(dx, dy) || 1
          const place = places.of(x[v] * 4194304 + y[v])
          if (place === last.length) last.push(NONE)
          for (let k = last.list[place]; k >= 0; k = before.list[k]) {
            const other = features.list[k] >> 1
            if (other === f || codes[other] !== codes[f]) continue
            if ((ways.list[2 * k] * dx + ways.list[2 * k + 1] * dy) / length < -STREET.straight) pairs.push2(2 * other, 2 * f + ((features.list[k] & 1) === end ? 1 : 0))
          }
          before.push(last.list[place])
          last.list[place] = before.length - 1
          features.push(2 * f + end)
          ways.push2(dx / length, dy / length)
        }
      }
    }
    // The lines of one street between two junctions, where nothing but two of them meet: `first` of each the one they all count by, and 1 where it runs
    // against that. Few are not alone.
    const first = this.first = new Int32Array(featureCount)
    for (let f = 0; f < featureCount; f++) first[f] = 2 * f
    const rootOf = f => {
      let on = f
      let turned = 0
      while (first[on] >> 1 !== on) [on, turned] = [first[on] >> 1, turned ^ (first[on] & 1)]
      return 2 * on + turned
    }
    for (let place = 0; place < last.length; place++) {
      const k = last.list[place]
      const j = before.list[k]
      if (j < 0 || before.list[j] >= 0) continue
      const f = features.list[k]
      const g = features.list[j]
      if (codes[f >> 1] !== codes[g >> 1]) continue
      const a = rootOf(f >> 1)
      const b = rootOf(g >> 1)
      const turned = (f & 1) === (g & 1) ? 1 : 0
      if (a >> 1 !== b >> 1) first[Math.max(a, b) >> 1] = 2 * (Math.min(a, b) >> 1) + ((a ^ b ^ turned) & 1)
    }
    const some = this.some = []
    for (let f = 0; f < featureCount; f++) if (first[f] >> 1 !== f) first[f] = rootOf(f)
    const heads = new Set()
    for (let f = 0; f < featureCount; f++) if (first[f] >> 1 !== f) { some.push(f); heads.add(first[f] >> 1) }
    some.push(...heads)
    free(places.places, places.keys, last.list, before.list, features.list, ways.list)
  }

  letGo () { free(this.pairs.list) }

  /** What the walks beside short stretches say does not count where a longer one goes straight on from there. */
  leaveBrief (kerbs, longs) {
    const { pairs } = this
    const leave = (f, other) => { if (longs[f] < STREET.brief && longs[other] >= STREET.brief) kerbs[2 * f] = kerbs[2 * f + 1] = NONE }
    for (let k = 0; k < pairs.length; k += 2) {
      const f = pairs.list[k] >> 1
      const g = pairs.list[k + 1] >> 1
      leave(f, g)
      leave(g, f)
    }
  }

  /** Where walks say nothing of a side, those beside the same street before and behind it do: from one stretch to the next, `hops` times at most. */
  tellOn (kerbs, limits) {
    const { pairs } = this
    const sums = new Float64Array(kerbs.length)
    const counts = new Uint8Array(kerbs.length)
    const told = []
    const tell = (from, to) => {
      if (kerbs[from] < 0 || kerbs[to] >= 0) return
      if (!counts[to]) told.push(to)
      sums[to] += kerbs[from]
      counts[to]++
    }
    for (let hop = 0; hop < STREET.hops; hop++) {
      told.length = 0
      for (let k = 0; k < pairs.length; k += 2) {
        const f = pairs.list[k]
        const g = pairs.list[k + 1]
        for (let side = 0; side < 2; side++) {
          const i = f + side
          const j = (g & 1) ? g - side : g + side
          tell(i, j)
          tell(j, i)
        }
      }
      for (const to of told) {
        // a side towards another road ends there
        kerbs[to] = Math.min(sums[to] / counts[to], limits[to])
        sums[to] = counts[to] = 0
      }
    }
  }
}

// The lines of a street between two junctions (`first`, `some` of `Ends`) get one value on either side: `sides` by the way each stands for, or, without
// `longs`, the least of them. Only those of `which` count.
function evenSides ({ first, some }, sides, which, longs = null) {
  const known = new Map() // of the first line of each street: left, right, and the way
  const own = f => 2 * f + (first[f] & 1)
  for (const f of some) {
    if (!which[f] || (longs && !longs[f])) continue
    const l = sides[own(f)]
    const r = sides[own(f) ^ 1]
    const at = first[f] >> 1
    const all = known.get(at)
    if (!all) known.set(at, longs ? [l * longs[f], r * longs[f], longs[f]] : [l, r, 1])
    else if (longs) {
      all[0] += l * longs[f]
      all[1] += r * longs[f]
      all[2] += longs[f]
    } else {
      all[0] = Math.min(all[0], l)
      all[1] = Math.min(all[1], r)
    }
  }
  for (const f of some) {
    const all = known.get(first[f] >> 1)
    if (!which[f] || !all) continue
    sides[own(f)] = all[0] / all[2]
    sides[own(f) ^ 1] = all[1] / all[2]
  }
}

// Where walks go down to an underpass, each as a small house of its own, which no roadway runs over: a layer of squares.
function stairsOf (layer, unit) {
  const { featureCount, kind, x, y, partOffsets, vertexOffsets, columns } = layer
  const places = []
  const ends = new Map() // of the tunnels that end with their line: whether it goes on in the open is known by the others there
  const isWalk = f => kind[f] !== 2 && segmentStyle(kind[f], columns.class ? columns.class[f] : 0).light
  const placeAt = v => x[v] * 4194304 + y[v]
  const under = new Map() // which edges of a walk with spans are
  for (let f = 0; f < featureCount; f++) {
    if (!lengthOf(columns.spans, f) || !isWalk(f)) continue
    const states = edgeStates(layer, f)
    if (!states.some(state => state.tunnel)) continue
    under.set(f, states)
    const v0 = vertexOffsets[partOffsets[f]]
    for (let p = partOffsets[f]; p < partOffsets[f + 1]; p++) {
      const from = vertexOffsets[p]
      const to = vertexOffsets[p + 1] - 1
      for (let v = from + 1; v < to; v++) if (states[v - 1 - v0].tunnel !== states[v - v0].tunnel) places.push(x[v], y[v])
      if (states[from - v0]?.tunnel) ends.set(placeAt(from), from)
      if (states[to - 1 - v0]?.tunnel) ends.set(placeAt(to), to)
    }
  }
  for (let f = 0; ends.size && f < featureCount; f++) {
    if (!isWalk(f)) continue
    const states = under.get(f)
    const v0 = vertexOffsets[partOffsets[f]]
    for (let p = partOffsets[f]; p < partOffsets[f + 1]; p++) {
      const from = vertexOffsets[p]
      const to = vertexOffsets[p + 1] - 1
      for (let end = 0; end < 2; end++) {
        const v = end ? to : from
        if (states?.[(end ? to - 1 : from) - v0]?.tunnel || !ends.delete(placeAt(v))) continue
        places.push(x[v], y[v])
      }
    }
  }
  const count = places.length / 2
  const half = STREET.stairs / unit
  const corners = k => [places[2 * (k >> 2)] + ((k + 1) & 2 ? half : -half), places[2 * (k >> 2) + 1] + (k & 2 ? half : -half)]
  const upTo = n => Uint32Array.from({ length: count + 1 }, (_, k) => n * k)
  return { featureCount: count, kind: new Uint8Array(count), partOffsets: upTo(1), vertexOffsets: upTo(4), x: Float64Array.from({ length: 4 * count }, (_, k) => corners(k)[0]), y: Float64Array.from({ length: 4 * count }, (_, k) => corners(k)[1]), columns: {} }
}

// The edges on the ground of the roads `which`: x and y of the beginning, direction and length; and whose each is.
function edgesOf ({ featureCount, x, y, partOffsets, vertexOffsets, columns, ...layer }, unit, which) {
  const edges = new Grow(Float64Array, 4096)
  const owners = new Grow(Int32Array, 1024)
  Object.assign(layer, { x, y, partOffsets, vertexOffsets, columns })
  for (let f = 0; f < featureCount; f++) {
    if (!which[f]) continue
    const v0 = vertexOffsets[partOffsets[f]]
    const states = lengthOf(columns.spans, f) ? edgeStates(layer, f) : null
    const zs = lengthOf(columns.zs, f) ? vertexHeights(layer, f) : null
    for (let p = partOffsets[f]; p < partOffsets[f + 1]; p++) {
      for (let v = vertexOffsets[p]; v < vertexOffsets[p + 1] - 1; v++) {
        const e = v - v0
        if ((zs && (zs[e] || zs[e + 1])) || (states && !isOpen(states, e))) continue
        const ax = x[v] * unit
        const ay = y[v] * unit
        const dx = x[v + 1] * unit - ax
        const dy = y[v + 1] * unit - ay
        const length = Math.hypot(dx, dy)
        if (length < 0.2) continue
        edges.push3(ax, ay, dx / length)
        edges.push2(dy / length, length)
        owners.push(f)
      }
    }
  }
  return { lines: edges.take(), owner: owners.take() }
}

/**
 * The sides of the roads (`streetWidths`) between the houses, from what `besideLines` gives: every street whose width is only assumed ends before
 * them, all of it, and moves over where that leaves it less than the least of its class. `origin`: what is still to be taken from the coordinates of the houses.
 */
export function besideHouses ({ sides, assumed, least, first, some, stairs, lines, owner }, unit, houses, origin = [0, 0]) {
  const out = sides.slice()
  if (!houses.length && !stairs.featureCount) return out
  // the squares each edge may reach, row by row
  const grid = new Squares(2 * owner.length, take => {
    for (let k = 0; k < owner.length; k++) {
      const ax = lines[5 * k]
      const ay = lines[5 * k + 1]
      const dx = lines[5 * k + 2]
      const dy = lines[5 * k + 3]
      const length = lines[5 * k + 4]
      const reach = Math.max(out[2 * owner[k]], out[2 * owner[k] + 1]) + STREET.house
      const bx = ax + dx * length
      const by = ay + dy * length
      const rows = Math.floor((Math.max(ay, by) + reach) / LOT)
      for (let gy = Math.floor((Math.min(ay, by) - reach) / LOT); gy <= rows; gy++) {
        // from where to where along it the row lies
        let from = 0
        let to = length
        if (dy) {
          const s = (gy * LOT - reach - ay) / dy
          const t = ((gy + 1) * LOT + reach - ay) / dy
          from = Math.max(from, Math.min(s, t))
          to = Math.min(to, Math.max(s, t))
          if (from > to) continue
        }
        const p = ax + dx * from
        const q = ax + dx * to
        const end = Math.floor((Math.max(p, q) + reach) / LOT)
        for (let gx = Math.floor((Math.min(p, q) - reach) / LOT); gx <= end; gx++) take(gx, gy, k)
      }
    }
  })
  const room = out.slice() // how far each side may reach
  const asked = new Int32Array(owner.length).fill(NONE) // of every edge the house it was asked for last
  const beside = new Rooms(room)
  let house = houseRooms(stairs, unit, [0, 0], lines, owner, grid, asked, beside, 0)
  for (const layer of houses) house = houseRooms(layer, unit, origin, lines, owner, grid, asked, beside, house)
  grid.letGo()
  evenSides({ first, some }, room, assumed)
  for (let f = 0; f < assumed.length; f++) if (assumed[f] && (room[2 * f] < out[2 * f] || room[2 * f + 1] < out[2 * f + 1])) fitBetween(room[2 * f], room[2 * f + 1], least[f], 2 * f, out)
  return out
}

// What the house at hand leaves the sides of the streets it stands beside (`room`), and in which it stands.
class Rooms {
  constructor (room) { Object.assign(this, { room, count: 0, sides: [], rooms: [], over: [] }) }

  /** Along an edge of a street it reaches from `low` to `high` metres to the left of the line. */
  see (f, low, high) {
    // one that stands over the middle of the road is no house beside it
    if (Math.min(-low, high) > STREET.over) this.over.push(f)
    else {
      const left = high > -low
      this.sides[this.count] = 2 * f + (left ? 0 : 1)
      this.rooms[this.count++] = (left ? low : -high) - STREET.house
    }
  }

  close () {
    const { room, sides, rooms, over } = this
    for (let n = 0; n < this.count; n++) if (rooms[n] < room[sides[n]] && !(over.length && over.includes(sides[n] >> 1))) room[sides[n]] = rooms[n]
    this.count = over.length = 0
  }
}

function houseRooms (houses, unit, [ox, oy], lines, owner, grid, asked, beside, first) {
  const { x, y, partOffsets, vertexOffsets, kind, columns } = houses
  const { starts, values } = grid
  const { room } = beside
  const lower = columns.min_height_dm
  const gap = STREET.house
  for (let h = 0; h < houses.featureCount; h++) {
    // a roof stands over the street, and so does what begins higher up
    if (kind[h] === ROOF || (lower && lower[h] > 0)) continue
    const from = vertexOffsets[partOffsets[h]]
    const to = vertexOffsets[partOffsets[h] + 1]
    let x0 = Infinity
    let y0 = Infinity
    let x1 = -Infinity
    let y1 = -Infinity
    for (let v = from; v < to; v++) {
      if (x[v] < x0) x0 = x[v]
      if (x[v] > x1) x1 = x[v]
      if (y[v] < y0) y0 = y[v]
      if (y[v] > y1) y1 = y[v]
    }
    x0 = (x0 - ox) * unit
    x1 = (x1 - ox) * unit
    y0 = (y0 - oy) * unit
    y1 = (y1 - oy) * unit
    const gx1 = Math.floor(x1 / LOT)
    const gy1 = Math.floor(y1 / LOT)
    const cx = (x0 + x1) / 2
    const cy = (y0 + y1) / 2
    const wide = (x1 - x0) / 2
    const high = (y1 - y0) / 2
    for (let gx = Math.floor(x0 / LOT); gx <= gx1; gx++) {
      for (let gy = Math.floor(y0 / LOT); gy <= gy1; gy++) {
        const square = grid.at(gx, gy)
        for (let i = starts[square]; i < starts[square + 1]; i++) {
          const k = values[i]
          if (asked[k] === first + h) continue
          asked[k] = first + h
          // by its box: whether it lies beside the edge, and can come nearer to the line than the side may reach as yet
          // (Written out: it is asked a million times.)
          const at = 5 * k
          const ax = lines[at]
          const ay = lines[at + 1]
          const dx = lines[at + 2]
          const dy = lines[at + 3]
          const length = lines[at + 4]
          const px = cx - ax
          const py = cy - ay
          const sine = dy < 0 ? -dy : dy
          const cosine = dx < 0 ? -dx : dx
          const along = px * dx + py * dy
          const long = cosine * wide + sine * high
          if (along + long < 0 || along - long > length) continue
          const across = py * dx - px * dy
          const off = (across > 0 ? across : -across) - (sine * wide + cosine * high + gap)
          const f = owner[k]
          if (off > 0 && off > room[2 * f + (across > 0 ? 0 : 1)]) continue
          reachOf(x, y, from, to, ox, oy, unit, ax, ay, dx, dy, length)
          if (REACH[0] <= REACH[1]) beside.see(f, REACH[0], REACH[1])
        }
      }
    }
    if (beside.count || beside.over.length) beside.close()
  }
  return first + houses.featureCount
}

// How far to the left of a line, at least and at most, the walls of a house reach along one edge of it, into `REACH`.
const REACH = [0.5, 0.5]
function reachOf (x, y, from, to, ox, oy, unit, ax, ay, dx, dy, length) {
  let low = Infinity
  let high = -Infinity
  let ux = (x[to - 1] - ox) * unit - ax
  let uy = (y[to - 1] - oy) * unit - ay
  let s = ux * dx + uy * dy
  let p = uy * dx - ux * dy
  for (let v = from; v < to; v++) {
    ux = (x[v] - ox) * unit - ax
    uy = (y[v] - oy) * unit - ay
    const t = ux * dx + uy * dy
    const q = uy * dx - ux * dy
    if (!((s < 0 && t < 0) || (s > length && t > length))) {
      let a = p
      let b = q
      if (s !== t) {
        const lean = (q - p) / (t - s)
        a = p + lean * (Math.max(0, Math.min(length, s)) - s)
        b = p + lean * (Math.max(0, Math.min(length, t)) - s)
      }
      low = Math.min(low, a, b)
      high = Math.max(high, a, b)
    }
    s = t
    p = q
  }
  REACH[0] = low
  REACH[1] = high
}

/** The sides of a street between houses that leave it `left` and `right` metres, into `out` from `at` on, where it reached farther. */
export function fitBetween (left, right, least, at, out) {
  // no narrower than the least, or than it was: over to where there is more room, and then into the houses on both sides
  const wish = Math.min(least, out[at] + out[at + 1])
  let l = Math.min(left, out[at])
  let r = Math.min(right, out[at + 1])
  if (l + r < wish) l = Math.min(left, wish - r)
  if (l + r < wish) r = Math.min(right, wish - l)
  const more = Math.max(0, wish - l - r) / 2
  out[at] = l + more
  out[at + 1] = r + more
}
