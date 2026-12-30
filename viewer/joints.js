// How strips and decks are cut where their lines meet (meets.js), as pure functions over the segment layer
// (tested under Node).
//
// At every meeting point two ways are the ones that go on: a line that has no end there, or two ends that
// make the straightest way of the highest class. Two ends are cut along the line that halves the angle
// between them, and the narrower begins as wide as the wider. Every other way is cut where it leaves these
// two: a little under their edge on the ground, along it up on decks, whose parapets are left out there. So
// no strip has a notch, and no deck lies twice.
//
// A cut: { looks: [{ l, r }], the left and the right corner of the end in every look, [x, y] in metres, as one
// sees them from the meeting point;
//   from: where on its line the end lies, in metres from the point;
//   clear: up to where the line's own vertices are left out, but of a deck cut by others (`keep`);
//   guard: a cross-section square to the way stands there;
//   slant: the end is not square to the way;
//   heights: [l, r] of a deck's end, in metres with its base;
//   climb: how much higher or lower that is than its own way there, `by`, and over which metres it comes to it;
//   rest: the place whose ground the end of a strip takes, and `rests`, [l, r], those of its two corners;
//   cover: how thick what it meets is, `thick`, or `closed`: it ends over the other as if alone;
//   on: the way the line goes on, where it does;
//   far, stops: of a deck cut far more slanted than it is wide the side that follows the edge it meets, and
//     the cross-sections there;
//   lip: the heights of the corners between a bent edge and the end that meets it }.
// More of a look: { nl, nr } the corners of the way's own width where it begins as wide as the one before,
// { il, ir } those of the narrow way that goes on from a wide deck, { sl, sr } how far along the line the
// corners of an end cut by others lie, `leaves` [l, r] how far along it its edges leave them, `border` the edge its far side follows, [s, x, y, height], and `lip`
// the corners there.

import { free } from './free.js'
import { Ends, Grow, Recent } from './grow.js'
import { Judge, LEAST } from './judge.js'
import { lengthOf } from './lists.js'
import { roundEnd } from './roads.js'
import { MITER_LIMIT, SUNK_M, isRound, edgeStates, halfWidth, miters, modeOf, segmentStyle, vertexHeights } from './segments.js'
import { END, LEVEL_M, START } from './meets.js'

const STRAIGHT = Math.cos(3 * Math.PI / 4) // two ends that make a way of less than 45 degrees of turn
const HAIRPIN = Math.cos(35 * Math.PI / 180) // two ends that lie side by side, and are left as they are
const RANKS = 32 // of the lines in one plane (thin.js `DECKS`)
const RAIL = 2 // the kind of a line that is a railway
const NOTCH_M = 0.1 // a gap at the edges that one sees
const SEEN_M = 0.15 // and a step
const CLIMB = 0.04 // metres in one that a line may climb more to meet another
const RISE_M = 0.3 // and at once, where it leaves the edge of the other
const EVEN_M = 0.001 // two ends between which a turn opens no wider gap at their edges need no cut: a centimetre shows as a dotted line
const UNDER_M = 0.5 // so far a strip on the ground reaches in under the one it ends on
const FLARE = 2 // metres in which a wider way comes down by one metre on either side, and the most it takes: farther on it
// would lie over what stands beside it
const FLARE_M = 12
const [EASE, EASE_M] = [4, 20] // the same where the width of a road changes on its way,
const [DECK_EASE, DECK_EASE_M] = [12, 40] // and that of a deck, whose edge stands out in the open
const DROP_M = 9 // a way that comes down by more on either side keeps its ledge, on the ground too
export const taper = more => Math.min(FLARE_M, FLARE * more)
const ease = (more, bridge) => (bridge ? Math.min(DECK_EASE_M, DECK_EASE * more) : Math.min(EASE_M, EASE * more))
// the same where one line goes on in another: a deck with nothing else at that point (`alone`) takes longer as far as its first edge goes, up to a bend
const comesDown = (arm, more, alone) => (alone && arm.mode !== 'ground' && arm.state.bridge ? Math.max(taper(more), Math.min(ease(more, true), arm.long)) : taper(more))
const SLANTS = 2.5 // half widths an end is cut slanted at the most
const BEHIND = 1.2 // half widths an end reaches back behind its point to close the corner beside it; one is enough up to
// a right angle
const LEAST_M = 0.05 // widths that differ by less are the same
const STEEP = 0.2 // metres in one that a stair climbs and a ramp does not
const APART_M = 3 // an end drawn so far over or under what it should meet does not meet it
const STEP_M = 0.5 // two decks so far one over the other are two again
const NEAR_M = 60 // so far from a point where two lines meet the deck of the one is looked for under the edge of the other
const INSIDE_M = 0.3 // and an edge that lies in it by less runs beside it
const STUB_M = 2 // a railing shorter than this between two stretches without one is none
const FALL_M = 0.6 // a stair that falls by more along a slanted end is not cut so
const FORK_M = 20 // so near a joint a line whose width changes is drawn up to what leaves it there
const BEND_M = 0.15 // so far a bend may lie beside the straight side of an end that leaves it out
const FAR_M = { ground: 60, deck: 160 } // the most a line is followed from its meeting point
const SLANT = 1.1 // an end cut so much longer than its strip is wide is slanted
const GUARD_M = 0.3 // from a slanted end to the first cross-section that is square to the way
const ROUND_GUARD_M = 2.5 // and from the inner corner of an end that goes round a turn, which has the height of the middle of the turn: on a
// slope a cross-section right beside it would stand like a wall

const between = (a, b, t) => a + t * (b - a)
const middle = (p, q) => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]

// The stretches [from, to] of an edge, those that lie nearer to one another than STUB_M made one.
export function withoutStubs (stretches) {
  if (stretches.length < 2) return stretches
  const out = []
  for (const [a, b] of stretches.sort((p, q) => p[0] - q[0] || p[1] - q[1])) {
    const last = out.at(-1)
    if (last && a <= last[1] + STUB_M) last[1] = Math.max(last[1], b)
    else out.push([a, b])
  }
  return out
}

/** How far along a way its first bend lies that is left out where its end is cut at `sl` and `sr` and goes straight on from there to its
 * first cross-section at `clear`; Infinity where none lies beside that by more than BEND_M. */
export function bendIn (way, sl, sr, clear) {
  const near = Math.max(0, Math.min(sl, sr))
  if (way.length < 3 || way.s[1] >= clear - LEAST_M) return Infinity
  const at = s => {
    way.seek(s)
    return [between(way.x[way.at], way.x[way.at + 1], way.share), between(way.y[way.at], way.y[way.at + 1], way.share)]
  }
  const [ax, ay] = at(near)
  const [bx, by] = at(clear)
  const long = Math.hypot(bx - ax, by - ay) || 1
  for (let n = 1; n < way.length && way.s[n] < clear - LEAST_M; n++) {
    if (way.s[n] > near + LEAST_M && Math.abs((way.x[n] - ax) * (by - ay) - (way.y[n] - ay) * (bx - ax)) / long > BEND_M) return way.s[n]
  }
  return Infinity
}

/** The way from a line's vertex to its left edge, for a half width of 1, where the direction (ax, ay) turns
 * into (bx, by): segments.js `miters`. Into MITER. */
const MITER = [0, 0]
function miter (ax, ay, bx, by) {
  let x = -(ay + by)
  let y = ax + bx
  let length = Math.hypot(x, y)
  if (length < 1e-9) { x = -ay; y = ax; length = 1 }
  const scale = Math.min(length / Math.max(y * ax - x * ay, 1e-6), MITER_LIMIT) / length
  MITER[0] = x * scale
  MITER[1] = y * scale
}

// A line followed from a meeting point: per station its place, the metres from the point along it, its vertex
// (-1 where it has none), and the edge that goes on from there.
export class Way {
  constructor () { Object.assign(this, { x: new Float64Array(16), y: new Float64Array(16), s: new Float64Array(16), v: new Int32Array(16), e: new Int32Array(16), ox: new Float64Array(16), oy: new Float64Array(16), length: 0, at: 0, share: 0, ex: 0, ey: 0 }) }

  get long () { return this.s[this.length - 1] }

  push (x, y, s, v, e) {
    const n = this.length++
    if (n === this.x.length) for (const key of ['x', 'y', 's', 'v', 'e', 'ox', 'oy']) { const list = this[key]; this[key] = new list.constructor(2 * n); this[key].set(list) }
    this.x[n] = x
    this.y[n] = y
    this.s[n] = s
    this.v[n] = v
    this.e[n] = e
  }

  // the direction of the piece after a station
  dx (n) { return (this.x[n + 1] - this.x[n]) / (this.s[n + 1] - this.s[n]) }
  dy (n) { return (this.y[n + 1] - this.y[n]) / (this.s[n + 1] - this.s[n]) }

  // The ways to its left edge at every station for a half width of 1; `back`: the arm it goes on from.
  offsets (back = null) {
    const last = this.length - 1
    for (let n = 0; n <= last; n++) {
      const after = Math.min(n, last - 1)
      const ax = n ? this.dx(n - 1) : back ? -back.dx : this.dx(0)
      const ay = n ? this.dy(n - 1) : back ? -back.dy : this.dy(0)
      miter(ax, ay, this.dx(after), this.dy(after))
      this.ox[n] = MITER[0]
      this.oy[n] = MITER[1]
    }
    return this
  }

  // The number of the station before a place along it, and how far between it and the next one it is: `at` and
  // `share`.
  seek (s) {
    let n = 0
    while (n + 2 < this.length && this.s[n + 1] <= s) n++
    this.at = n
    this.share = Math.max(0, Math.min(1, (s - this.s[n]) / (this.s[n + 1] - this.s[n])))
  }

  find (s) {
    this.seek(s)
    return [this.at, this.share]
  }

  // How far along it a place lies beside it: the metres to the foot of the shortest way from there, counted on
  // straight ahead for a place behind its beginning or beyond its end.
  beside (x, y) { return this.foot(x, y)[0] }

  // The same, and how far to the side of it the place lies.
  foot (x, y) {
    let near = Infinity
    let at = 0
    for (let n = 0; n + 1 < this.length; n++) {
      const dx = this.dx(n)
      const dy = this.dy(n)
      const long = this.s[n + 1] - this.s[n]
      const s = Math.max(0, Math.min(long, (x - this.x[n]) * dx + (y - this.y[n]) * dy))
      const away = Math.hypot(this.x[n] + s * dx - x, this.y[n] + s * dy - y)
      if (away < near) [near, at] = [away, this.s[n] + s]
    }
    if (at > 0 && at < this.long) return [at, near]
    const [k, n] = at === 0 ? [0, 0] : [this.length - 1, this.length - 2]
    const px = x - this.x[k]
    const py = y - this.y[k]
    const on = px * this.dx(n) + py * this.dy(n)
    return [at === 0 ? Math.min(0, on) : at + Math.max(0, on), Math.abs(px * this.dy(n) - py * this.dx(n))]
  }

  // A point of its edge, `w` metres to the left, `s` metres along it; before it begins, straight back: `ex` and `ey`.
  reach (w, s) {
    const { x, y, ox, oy } = this
    if (s <= 0) {
      this.ex = x[0] + w * ox[0] + s * this.dx(0)
      this.ey = y[0] + w * oy[0] + s * this.dy(0)
      return
    }
    this.seek(s)
    const { at: n, share: t } = this
    this.ex = between(x[n] + w * ox[n], x[n + 1] + w * ox[n + 1], t)
    this.ey = between(y[n] + w * oy[n], y[n + 1] + w * oy[n + 1], t)
  }

  edge (w, s) {
    this.reach(w, s)
    return [this.ex, this.ey]
  }
}

// What a piece of a way covers, a convex quadrilateral with the corners l0, l1, r1, r0, from s0 to s1 metres
// along its arm, z0 and z1 high.
class Quad {
  constructor () { Object.assign(this, { arm: null, corners: new Float64Array(8), sides: new Float64Array(12), count: 0, s0: 0, s1: 0, z0: 0, z1: 0, u: 0, empty: false }) }

  // of an arm, with its corners put in already, from s0 to s1 metres along it, z0 and z1 high
  set (arm, s0, s1, z0, z1) {
    this.arm = arm
    this.s0 = s0
    this.s1 = s1
    this.z0 = z0
    this.z1 = z1
    // its sides as half planes: inside where nx x + ny y + c >= 0
    const { corners, sides } = this
    let area = 0
    for (let k = 0; k < 8; k += 2) area += corners[k] * corners[(k + 3) & 7] - corners[(k + 2) & 7] * corners[k + 1]
    this.empty = Math.abs(area) < 1e-6
    const turn = Math.sign(area)
    let n = 0
    for (let k = 0; k < 8; k += 2) {
      const nx = turn * (corners[k + 1] - corners[(k + 3) & 7])
      const ny = turn * (corners[(k + 2) & 7] - corners[k])
      // two corners in one place are no side
      if (Math.abs(nx) + Math.abs(ny) > 1e-6) {
        sides[n++] = nx
        sides[n++] = ny
        sides[n++] = -(nx * corners[k] + ny * corners[k + 1])
      }
    }
    this.count = n
    return this
  }

  // Its height beside its middle, at a place not farther from it than half its width and `more`; null elsewhere. `u`: how far
  // along the arm that is.
  heightAt (x, y, more) {
    const { corners: c, z0, z1 } = this
    const ax = (c[0] + c[6]) / 2
    const ay = (c[1] + c[7]) / 2
    const dx = (c[2] + c[4]) / 2 - ax
    const dy = (c[3] + c[5]) / 2 - ay
    const long = Math.hypot(dx, dy)
    if (!long) return null
    const t = ((x - ax) * dx + (y - ay) * dy) / long ** 2
    const wide = Math.max(Math.hypot(c[0] - c[6], c[1] - c[7]), Math.hypot(c[2] - c[4], c[3] - c[5])) / 2
    this.u = between(this.s0, this.s1, Math.max(0, Math.min(1, t)))
    return t < 0 || t > 1 || Math.abs((x - ax) * dy - (y - ay) * dx) / long > wide + more ? null : between(z0, z1, t)
  }

  // The part of the way from (px, py) by (dx, dy) inside it, as two fractions into PART; whether there is one.
  holds (px, py, dx, dy) {
    if (this.empty) return false
    let from = 0
    let to = 1
    const { sides, count } = this
    for (let k = 0; k < count; k += 3) {
      const at = sides[k] * px + sides[k + 1] * py + sides[k + 2]
      const by = sides[k] * dx + sides[k + 1] * dy
      if (by > 1e-9) from = Math.max(from, -at / by)
      else if (by < -1e-9) to = Math.min(to, -at / by)
      else if (at < -1e-6) return false
    }
    PART[0] = from
    PART[1] = to
    return to >= from
  }
}
const PART = new Float64Array([0, 1])
const INSIDE = []
const ORDER = []
const NO_FLARES = []
// its sides: the left and the right one, the end and the beginning, by their two corners
const [SIDES, SIDE_FROM, SIDE_TO] = [['l', 'r', 'end', 'face'], [0, 6, 2, 0], [2, 4, 4, 6]]

// Where an edge of an end leaves the ways that go on (`Joints.exit`), with what `Joints.leaving` adds.
class Exit {
  constructor (s, quad, side, u, z, rest, over, face = false) {
    this.s = s
    this.quad = quad
    this.side = side
    this.u = u
    this.z = z
    this.rest = rest
    this.over = over
    this.face = face
    this.w = 0
    this.way = null
    this.lip = null
    this.bent = false
    this.leaves = 0
    this.short = false
  }
}

/**
 * The cuts at the meeting points of a layer, worked out when they are asked for. `table`: its
 * `meetingPoints`; `looks`: how wide each look that shares the geometry draws an edge,
 * [{ half (style, state, oneway, f, e) }], the first the one the others are carried from;
 * `baseOf` (f -> metres a vertex): the ground under the raised lines; `levelAt` (x, y) -> the
 * height of a strip on the ground whose middle lies there, from edge to edge; `only`: 'lying' or 'standing',
 * where only what lies on the ground or what does not is asked for.
 */
export class Joints {
  constructor (layer, unit, table, looks, { baseOf = null, levelAt = null, only = null } = {}) {
    const { starts, vertices, along } = table
    Object.assign(this, { layer, unit, table, looks, baseOf, levelAt, only, raise: null, known: new Recent(), styles: [], plainEdges: [], flatHeights: [], held: new Map(), open: new Map(), scratch: new Way(), along: new Way(), ways: [], waysUsed: 0, pieces: [], piecesUsed: 0 })
    this.chosen = new Recent() // of the points `choice`
    this.strict = Boolean(table.joined)
    this.whole = false
    this.wary = false // while it is judged whether a joint is laid (`exit`)
    this.done = new Uint8Array(starts.length) // of the points whose cuts are known
    this.ends = new Ends(2 * vertices.length) // the cuts by the end: 2 m for a member along its line, 2 m + 1 against it
    this.members = new Int32Array(layer.x.length) // of a vertex the member that lies there, and one more
    this.edges = this.nextOn = null // the members on the edge after a vertex (`mouths`)
    this.told = new Map() // of a part how its edges are open (`openOf`)
    this.ramps = null // the junctions at which a ramp begins (segments.js)
    this.reached = null // how far the surface of a junction lies over the ways out of it (junctions.js `openingsOf`), where that is known
    this.pointOf = new Uint32Array(vertices.length)
    for (let k = 0; k + 1 < starts.length; k++) {
      for (let m = starts[k]; m < starts[k + 1]; m++) {
        this.pointOf[m] = k
        if (!along[m]) this.members[vertices[m]] = m + 1
      }
    }
  }

  /** Gives back what it knows of the whole layer; it must not be used again. */
  letGo () { this.judge = this.ramps = this.told = null; free(this.members, this.pointOf, this.done, this.edges, this.nextOn, this.ends.places) }

  // The number of the point a vertex lies at, or -1.
  pointAt (v) { return this.members[v] ? this.pointOf[this.members[v] - 1] : -1 }

  // ---- what is asked for

  /** Whether a line off the ground that has no end at this vertex is cut there by another that goes on. */
  brokenAt (v) {
    const m = this.members[v] - 1
    return m >= 0 && this.joined(this.pointOf[m]) && (this.role(m) & 4) > 0
  }

  /** Whether the surface of a junction lies over the ends of two ways out of a point, along a member's line or against it: what is under it is not cut. */
  paved (k, a, b) { return this.reached !== null && this.reached(k, a.m, a.dir) > 0 && this.reached(k, b.m, b.dir) > 0 }

  // Who of a member's ways out of its point ends there at the others that go on: 1 the one along its line, 2 the
  // one against it, and 4 where a road off the ground that has no end there is cut by them.
  role (m) {
    const { roles } = this.table
    if (roles) return roles[m]
    return this.choice(this.pointOf[m]).groups.reduce((role, { sides }) => role | roleAmong(sides, m), 0)
  }

  // Whether what meets at a point is drawn as joined there (`withChosen`); without that everything is.
  joined (k) { return this.table.joined?.[k] !== 0 }

  /** The cut of the line that leaves the vertex v with (1) or against (-1) its own direction: null where its
   * end is square, as it is where nothing meets it. */
  cut (v, dir) {
    const m = this.members[v] - 1
    if (m < 0) return null
    this.cutAt(this.pointOf[m])
    return this.ends.get(2 * m + (dir > 0 ? 0 : 1)) ?? null
  }

  /** The end of a stretch at a vertex of its own line, `dir` as one goes from there into it, where the
   * stretch before is wider: it begins as wide, within `room` metres. Null where it is not. Where that is a deck and this lies on the ground it
   * begins as narrow as well: a deck is as wide as it is up to its end. */
  inner (f, v, dir, room, raised = false) {
    const { v0, edges } = this.facts(f)
    // where a deck begins a parapet does, which would stand slanted there, a stub that nothing goes on from
    const [at, before] = dir > 0 ? [edges[v], edges[v - 1]] : [edges[v - 1], edges[v]]
    if (at.bridge && !before.bridge) return null
    const own = this.halves(f, dir > 0 ? v : v - 1)
    const other = this.halves(f, dir > 0 ? v - 1 : v)
    const more = Math.max(...own.map((w, n) => other[n] - w))
    if (this.turns(v0 + v)) return raised || Math.abs(more) > DROP_M ? null : this.around(f, v, dir, room, own, other)
    const less = !at.bridge && before.bridge ? Math.max(...own.map((w, n) => w - other[n])) : 0
    const narrows = more <= LEAST_M && less > LEAST_M && less <= DROP_M
    if (!narrows && (more <= LEAST_M || more > DROP_M)) return raised ? null : this.seam(f, v, dir, own)
    const [onLeft, onRight] = narrows ? NO_DECK : this.beside(f, v, dir)
    if (onLeft && onRight) return null
    const lean = this.leans(v0 + v, Math.max(...own, ...other))
    const clear = this.straight(f, v, dir, Math.min(Math.max(ease(narrows ? less : more, at.bridge), lean), room))
    // no room for a square cross-section beyond the seam: the two would cross
    if (clear < lean - LEAST_M) return null
    const looks = this.looks.map((look, n) => {
      const [[ax, ay], [bx, by], [cx, cy]] = [-1, 0, 1].map(k => this.place(v0 + v + k * dir))
      const d = Math.hypot(bx - ax, by - ay) || 1
      const e = Math.hypot(cx - bx, cy - by) || 1
      miter((bx - ax) / d, (by - ay) / d, (cx - bx) / e, (cy - by) / e)
      if (narrows) {
        const [l, r] = corners(bx, by, Math.min(own[n], other[n]))
        return { l, r }
      }
      const [[l, r], [nl, nr]] = [Math.max(own[n], other[n]), own[n]].map(w => corners(bx, by, w))
      return { l: onLeft ? nl : l, r: onRight ? nr : r, nl, nr }
    })
    return { looks, from: 0, clear, guard: true, slant: false }
  }

  // An end on the ground where the stretch before is as wide or narrower: along the line that halves the turn, as the other one has it, or a
  // slit opens on its outer side; null where it hardly turns.
  seam (f, v, dir, own) {
    const { v0 } = this.facts(f)
    const [[ax, ay], [bx, by], [cx, cy]] = [-1, 0, 1].map(k => this.place(v0 + v + k * dir))
    const d = Math.hypot(bx - ax, by - ay) || 1
    const e = Math.hypot(cx - bx, cy - by) || 1
    if (Math.max(...own) * Math.abs((bx - ax) * (cy - by) - (by - ay) * (cx - bx)) / (d * e) < EVEN_M) return null
    const looks = own.map(w => {
      miter((bx - ax) / d, (by - ay) / d, (cx - bx) / e, (cy - by) / e)
      const [l, r] = corners(bx, by, w)
      return { l, r }
    })
    return { looks, from: 0, clear: 0, guard: false, slant: false, heights: null, rest: null, cover: null }
  }

  // The same on the ground where the line also turns sharply, for the wider stretch and the narrower one: both go round the turn as wide as
  // the wider one; null where they lie side by side or have no room for it.
  around (f, v, dir, room, own, other) {
    const { v0 } = this.facts(f)
    const [[ax, ay], [bx, by], [cx, cy]] = [-1, 0, 1].map(k => this.place(v0 + v + k * dir))
    const d = Math.hypot(bx - ax, by - ay) || 1
    const e = Math.hypot(cx - bx, cy - by) || 1
    const px = (bx - ax) / d
    const py = (by - ay) / d
    const qx = (cx - bx) / e
    const qy = (cy - by) / e
    const halves = own.map((w, n) => [w, other[n]])
    if (!goesRound(px, py, qx, qy, halves)) return null
    return this.rounded(bx, by, px, py, qx, qy, halves, long => this.straight(f, v, dir, Math.min(long, room)))
  }

  // An end that goes round a turn at (x, y), where the way (px, py) turns into its own (qx, qy); `halves`: half its own width and that of the other
  // end in the looks; `room` (metres): how much of so long a way it may take to come to its own width.
  rounded (x, y, px, py, qx, qy, halves, room) {
    miter(px, py, qx, qy)
    const most = Math.max(...halves.flat())
    const lean = most * Math.sqrt(Math.hypot(...MITER) ** 2 - 1)
    const more = Math.max(...halves.map(([own, other]) => other - own))
    const clear = room(lean + Math.max(ROUND_GUARD_M, more > LEAST_M ? taper(more) : 0))
    if (clear < lean + GUARD_M - LEAST_M) return null
    const known = new Map()
    const looks = halves.map(([own, other]) => {
      const w = Math.max(own, other)
      if (!known.has(w)) known.set(w, roundEnd(x, y, px, py, qx, qy, w))
      return known.get(w)
    })
    return { looks, from: 0, clear, guard: true, slant: true, round: true, heights: null, rest: null, cover: null }
  }

  // Whether a line turns so much at a vertex of its own that a wider beginning there would throw a corner out.
  turns (v) {
    const { x, y } = this.layer
    const ax = x[v] - x[v - 1]
    const ay = y[v] - y[v - 1]
    const bx = x[v + 1] - x[v]
    const by = y[v + 1] - y[v]
    return ax * bx + ay * by < Math.SQRT1_2 * Math.hypot(ax, ay) * Math.hypot(bx, by)
  }

  // How far along a line, `w` metres wide on either side, the seam at a vertex where it turns leans over it, and a little more: the
  // first cross-section that is square to it stands beyond that.
  leans (v, w) {
    const { x, y } = this.layer
    const ax = x[v] - x[v - 1]
    const ay = y[v] - y[v - 1]
    const bx = x[v + 1] - x[v]
    const by = y[v + 1] - y[v]
    const cosine = (ax * bx + ay * by) / (Math.hypot(ax, ay) * Math.hypot(bx, by) || 1)
    const lean = w * Math.sqrt(Math.max(0, 1 - cosine) / Math.max(0.01, 1 + cosine))
    return lean > LEAST_M ? lean + GUARD_M : 0
  }

  // How far a line may be drawn straight on from a vertex in the direction `dir`, `long` metres at the most: to its first bend that
  // would be left out.
  straight (f, v, dir, long) {
    const { edges, v0 } = this.facts(f)
    const { x, y } = this.layer
    const { unit } = this
    const step = n => Math.hypot(x[v0 + n + dir] - x[v0 + n], y[v0 + n + dir] - y[v0 + n]) * unit
    let to = v
    let s = 0
    for (; edges[dir > 0 ? to : to - 1]; to += dir) {
      const next = s + step(to)
      if (next >= long - LEAST_M) break
      s = next
    }
    // back from the last vertex before that, until none lies beside the way there
    for (let end = long; to !== v; to -= dir) {
      const ax = x[v0 + v] * unit
      const ay = y[v0 + v] * unit
      const on = edges[dir > 0 ? to : to - 1] ? Math.min(1, (end - s) / (step(to) || 1)) : 0
      const bx = x[v0 + to] * unit
      const by = y[v0 + to] * unit
      const dx = bx - ax + on * ((on ? x[v0 + to + dir] * unit : bx) - bx)
      const dy = by - ay + on * ((on ? y[v0 + to + dir] * unit : by) - by)
      let beside = false
      for (let n = v + dir; n !== to + dir && !beside; n += dir) beside = Math.abs((x[v0 + n] * unit - ax) * dy - (y[v0 + n] * unit - ay) * dx) / (Math.hypot(dx, dy) || 1) > BEND_M
      if (!beside) return end
      end = s
      s -= step(to - dir)
    }
    return Math.min(long, step(v))
  }

  // On which sides of a line that goes out from a joint in the direction `dir` another one leaves with it: [left, right].
  leavesAt (k, f, dir) {
    const { roles, starts, features } = this.table
    let bits = 0
    for (let m = starts[k]; m < starts[k + 1]; m++) if (features[m] === f) bits |= roles ? roles[m] : this.besideBits(m)
    bits >>= dir > 0 ? 3 : 5
    return [(bits & 1) > 0, (bits & 2) > 0]
  }

  // The same of a member as bits of its role, since a part of the layer does not hold all that meet elsewhere
  // (meets.js `tablesOfParts`): 8 and 16 on the left and the right along its line, 32 and 64 against it.
  besideBits (m) {
    let bits = 0
    for (const { arms } of this.choice(this.pointOf[m]).groups) {
      for (const own of arms) {
        if (own.m !== m) continue
        for (const arm of arms) if (arm !== own && arm.dx * own.dx + arm.dy * own.dy > 0.5) bits |= (own.dir > 0 ? 8 : 32) << (own.dx * arm.dy - own.dy * arm.dx > 0 ? 0 : 1)
      }
    }
    return bits
  }

  // On which sides, the left and the right in the direction `dir`, a stretch that begins at a vertex of its own line begins no wider
  // than it is: where another deck goes on beside it, which is as near as the stretch is wide. By a joint it is wider all the same,
  // up to what leaves the line there.
  beside (f, v, dir) {
    const { edges, v0 } = this.facts(f)
    const [at, before] = dir > 0 ? [edges[v], edges[v - 1]] : [edges[v - 1], edges[v]]
    // (on the ground before a deck what that has beside it is a walk or rails, over which the road would come)
    if (!at.bridge && before.bridge) return beyond(before, dir)
    const sides = beyond(at, dir)
    if (!sides[0] && !sides[1]) return NO_DECK
    const { x, y } = this.layer
    for (const step of [1, -1]) {
      let s = 0
      for (let n = v; s <= FORK_M; n += step) {
        const k = this.pointAt(v0 + n)
        if (k >= 0 && this.joined(k)) {
          // what leaves it with the line on the way from there to here, or on from here
          const out = n === v ? dir : -step
          const [left, right] = this.leavesAt(k, f, out)
          return out === dir ? [sides[0] && !left, sides[1] && !right] : [sides[0] && !right, sides[1] && !left]
        }
        if (!edges[step > 0 ? n : n - 1]) break // the end of the line
        s += Math.hypot(x[v0 + n + step] - x[v0 + n], y[v0 + n + step] - y[v0 + n]) * this.unit
      }
    }
    return sides
  }

  /** Whether nothing open goes on from a vertex, so that a trench which ends there runs into a tunnel. */
  onlyTunnel (v) {
    const k = this.pointAt(v)
    return k < 0 || !this.joined(k) || this.choice(k).groups.reduce((n, { arms }) => n + arms.length, 0) < 2
  }

  // Of a vertex the first member on the edge after it, and one more, or 0; and of a member the next one there (`nextOn`).
  onEdge (v) {
    if (!this.edges) {
      const { along, vertices } = this.table
      this.edges = new Int32Array(this.layer.x.length)
      this.nextOn = new Int32Array(along.length)
      for (let m = along.length - 1; m >= 0; m--) {
        if (!along[m]) continue
        this.nextOn[m] = this.edges[vertices[m]]
        this.edges[vertices[m]] = m + 1
      }
    }
    return this.edges[v]
  }

  /** Where the edges of a part, the vertices `from` to `to` of a feature, are open: { left, right }, each
   * [from, to] in metres along it from its first vertex. */
  mouths (f, from, to) {
    const { v0 } = this.facts(f)
    const { along, features } = this.table
    const out = { left: [], right: [] }
    const take = (k, at) => {
      this.cutAt(k)
      for (const { m, dir, side, from, to } of this.open.get(k) ?? []) {
        if (features[m] === f) out[(side === 'l') === (dir > 0) ? 'left' : 'right'].push(dir > 0 ? [at + from, at + to] : [at - to, at - from])
      }
    }
    let at = 0
    for (let v = v0 + from; v <= v0 + to; v++) {
      if (this.members[v]) take(this.pointAt(v), at)
      if (v === v0 + to) break
      const [[ax, ay], [bx, by]] = [this.place(v), this.place(v + 1)]
      const long = Math.hypot(bx - ax, by - ay)
      for (let m = this.onEdge(v); m; m = this.nextOn[m - 1]) take(this.pointOf[m - 1], at + along[m - 1] * long)
      at += long
    }
    return out
  }

  /** What `make` tells of the edges of a part, which every look asks for. */
  openOf (p, make) {
    if (!this.told.has(p)) this.told.set(p, make())
    return this.told.get(p)
  }

  /** Where the edges of a part, the vertices `from` to `to` of a feature, run within another line that meets it, at its height: as
   * `mouths`, and `under` where that is a road or a railway. A parapet there would stand across the way or in the middle of one deck. Only near the point where the two meet: two
   * decks that run on side by side farther out are two bridges, however close they lie. */
  within (f, from, to) {
    const { v0, heights, edges } = this.facts(f)
    const out = { left: [], right: [], under: { left: [], right: [] } }
    const count = to - from
    const at = [0]
    const xs = []
    const ys = []
    for (let v = v0 + from; v <= v0 + to; v++) {
      const [x, y] = this.place(v)
      if (xs.length) at.push(at[at.length - 1] + Math.hypot(x - xs[xs.length - 1], y - ys[ys.length - 1]))
      xs.push(x)
      ys.push(y)
    }
    const look = this.looks[0]
    let own = null
    const high = (heights, bases, v) => heights[v] + (bases ? bases[v] : 0)
    const beside = (k, here, ends) => {
      const { starts, features, does } = this.table
      for (let m = starts[k]; m < starts[k + 1]; m++) {
        const g = features[m]
        // (two ends that are cut into one another lie nowhere twice)
        if (g === f || (ends && does[m] && this.joined(k))) continue
        const other = this.facts(g)
        const bases = this.baseOf?.(g)
        const start = this.table.vertices[m] - other.v0
        // the edges of the other line on both sides of the point, as far as it is looked at
        for (const step of [1, -1]) {
          let s = 0
          // of an end that is cut only what is drawn as wide as the line is
          const whole = this.table.along[m] ? 0 : this.wholeFrom(other.v0 + start, step)
          for (let e = step > 0 ? start : this.table.along[m] ? start : start - 1; s < NEAR_M && other.edges[e] && !this.apart(g, e); e += step) {
            const [ax, ay] = this.place(other.v0 + e)
            const [bx, by] = this.place(other.v0 + e + 1)
            const long = Math.hypot(bx - ax, by - ay)
            const off = Math.max(0, whole - s)
            s += long
            if (long - off < 0.05 || other.edges[e].tunnel || other.edges[e].enclosed) continue
            const dx = (bx - ax) / long
            const dy = (by - ay) / long
            const half = this.half(look, g, e) - INSIDE_M
            const za = high(other.heights, bases, e)
            const zb = high(other.heights, bases, e + 1)
            if (half > 0) this.over({ f, xs, ys, at, here, from, edges, look, own: own ??= { m: miters(xs, ys), bases: this.baseOf?.(f) }, heights }, { ax, ay, dx, dy, long, half, za, zb, low: step > 0 ? off : 0, high: step > 0 ? long : long - off, heavy: !other.style.light }, out)
          }
        }
      }
    }
    for (let i = 0; i <= count; i++) {
      const v = v0 + from + i
      if (this.members[v]) beside(this.pointAt(v), at[i], !i || i === count)
      if (i < count) for (let m = this.onEdge(v); m; m = this.nextOn[m - 1]) beside(this.pointOf[m - 1], at[i] + this.table.along[m - 1] * (at[i + 1] - at[i]), false)
    }
    // no stub of a railing between two that go
    return { left: withoutStubs(out.left), right: withoutStubs(out.right), under: { left: withoutStubs(out.under.left), right: withoutStubs(out.under.right) } }
  }

  // From where on a line that leaves the vertex v with (1) or against (-1) its own direction is drawn as wide as it is: 0 but at a cut end.
  wholeFrom (v, dir) {
    if (!this.members[v] || !this.joined(this.pointAt(v))) return 0
    const cut = this.cut(v, dir)
    if (!cut) return 0
    const { sl = 0, sr = 0, leaves = [0, 0] } = cut.looks?.[0] ?? {}
    return Math.max(cut.from ?? 0, cut.clear ?? 0, sl, sr, ...leaves)
  }

  // Whether the edges e and e + 1 of a feature belong to two parts of it.
  apart (f, e) {
    const { layer } = this
    const v = this.facts(f).v0 + e + 1
    for (let p = layer.partOffsets[f] + 1; p < layer.partOffsets[f + 1]; p++) if (layer.vertexOffsets[p] === v) return true
    return false
  }

  // Puts into `out` where the edges of a line, near the place `here` along it, run over an edge of another one.
  over ({ f, xs, ys, at, here, from, edges, look, own: { m, bases }, heights }, { ax, ay, dx, dy, long, half, za, zb, low, high, heavy }, out) {
    for (let i = 0; i + 1 < xs.length; i++) {
      const length = at[i + 1] - at[i]
      if (at[i + 1] < here - NEAR_M || at[i] > here + NEAR_M || length < 0.05 || !edges[from + i].bridge) continue
      const wide = this.half(look, f, from + i)
      for (const [name, side] of [['left', wide], ['right', -wide]]) {
        const [p, q] = [i, i + 1].map(n => {
          const x = xs[n] + m[n].x * m[n].scale * side - ax
          const y = ys[n] + m[n].y * m[n].scale * side - ay
          return [x * dx + y * dy, y * dx - x * dy]
        })
        // the part of it that lies between the ends and the edges of the other
        let t0 = 0
        let t1 = 1
        for (const [a, b, least, most] of [[p[0], q[0], low, high], [p[1], q[1], -half, half]]) {
          const d = b - a
          if (Math.abs(d) < 1e-9) { if (a < least || a > most) t1 = -1; continue }
          const u = (least - a) / d
          const v = (most - a) / d
          t0 = Math.max(t0, Math.min(u, v))
          t1 = Math.min(t1, Math.max(u, v))
        }
        if (t1 - t0 < 1e-6) continue
        // and at its height there
        const t = (t0 + t1) / 2
        const [ha, hb] = [i, i + 1].map(n => heights[from + n] + (bases ? bases[from + n] : 0))
        if (Math.abs(ha + t * (hb - ha) - za - (p[0] + t * (q[0] - p[0])) / long * (zb - za)) > STEP_M) continue
        out[name].push([at[i] + t0 * length, at[i] + t1 * length])
        if (heavy) out.under[name].push([at[i] + t0 * length, at[i] + t1 * length])
      }
    }
  }

  /** The base of a feature's vertices that lie on another line off the ground, which goes on there and has
   * its base from its own ends: vertex -> metres, or null. `surfaceAt(x, y)`: the ground of an end. */
  heldOf (f, surfaceAt) {
    if (this.held.has(f)) return this.held.get(f)
    if (this.table.held) return this.given(f)
    this.held.set(f, null) // of a ring of lines that lie on one another the first stands by itself
    const { heights, v0 } = this.facts(f)
    let held = null
    heights.forEach((h, v) => {
      const k = h ? this.pointAt(v0 + v) : -1
      if (k < 0 || !this.joined(k)) return
      for (const { main, arms } of this.choice(k).groups) {
        if (!main.length || main.some(arm => arm.f === f) || !arms.some(arm => arm.f === f && arm.v === v)) continue
        const [arm] = main
        const bases = arm.does ? null : this.baseOf(arm.f)
        const other = arm.does ? surfaceAt(arm.x, arm.y) : arm.t ? between(bases[arm.v], bases[arm.v + 1], arm.t) : bases[arm.v]
        // a line that is too short to climb there stays on its own ground, apart from the other
        if (Math.abs(other - surfaceAt(this.layer.x[v0 + v] * this.unit, this.layer.y[v0 + v] * this.unit)) > this.longOf(f)) continue
        held ??= new Map()
        held.set(v, other)
      }
    })
    this.held.set(f, held)
    return held
  }

  // The same where the table has it already (`withoutBreaks`).
  given (f) {
    const { lines, vertices, values } = this.table.held
    // they lie in the order of the lines
    let low = 0
    let high = lines.length
    while (low < high) {
      const middle = (low + high) >> 1
      if (lines[middle] < f) low = middle + 1
      else high = middle
    }
    if (lines[low] !== f) return null
    const { v0 } = this.facts(f)
    const held = new Map()
    for (let i = low; lines[i] === f; i++) held.set(vertices[i] - v0, values[i])
    return held
  }

  // ---- lines

  longOf (f) {
    const { layer, unit } = this
    let long = 0
    for (let v = layer.vertexOffsets[layer.partOffsets[f]]; v + 1 < layer.vertexOffsets[layer.partOffsets[f] + 1]; v++) long += Math.hypot(layer.x[v + 1] - layer.x[v], layer.y[v + 1] - layer.y[v])
    return long * unit
  }

  /** What is known of a feature: { style, oneway, edges, heights, v0 }. */
  facts (f) {
    const { known } = this
    let facts = known.get(f)
    if (!facts) {
      const { layer } = this
      const v0 = layer.vertexOffsets[layer.partOffsets[f]]
      const n = layer.vertexOffsets[layer.partOffsets[f + 1]] - v0
      const plain = !lengthOf(layer.columns.spans, f) && !layer.joined?.has(f)
      const flat = !lengthOf(layer.columns.zs, f)
      const code = 256 * layer.kind[f] + (layer.columns.class ? layer.columns.class[f] : 0)
      facts = {
        style: this.styles[code] ??= segmentStyle(layer.kind[f], code & 255),
        oneway: Boolean(layer.columns.oneway && layer.columns.oneway[f]),
        // the most have neither spans nor heights: those of one length share what is said of them
        edges: plain ? (this.plainEdges[n] ??= edgeStates(layer, f)) : edgeStates(layer, f),
        heights: flat ? (this.flatHeights[n] ??= vertexHeights(layer, f)) : vertexHeights(layer, f),
        v0
      }
      known.set(f, facts)
    }
    return facts
  }

  place (v) { return [this.layer.x[v] * this.unit, this.layer.y[v] * this.unit] }

  // Half the width of an edge of a feature in one look, and in every look.
  half (look, f, e) {
    const { style, oneway, edges } = this.facts(f)
    return look.half(style, edges[e], oneway, f, e)
  }

  halves (f, e) { return this.looks.map(look => this.half(look, f, e)) }

  // The way out of a point along one of its lines.
  arm (m, dir) {
    const { table, layer } = this
    const f = table.features[m]
    const facts = this.facts(f)
    const { style, edges, heights, v0 } = facts
    const v = table.vertices[m] - v0
    const t = table.along[m]
    const p = table.parts[m]
    const e = dir > 0 || t ? v : v - 1
    const state = edges[e]
    const mode = modeOf(heights[e], heights[e + 1])
    const arm = { m, f, dir, v, t, e, v0, facts, style, state, first: layer.vertexOffsets[p] - v0, last: layer.vertexOffsets[p + 1] - 1 - v0, does: table.does[m], mode, hidden: state.tunnel || state.enclosed, slab: mode === 'raised' && (state.bridge || style.light), x: 0, y: 0, dx: 1, dy: 0, long: 0, stretch: -1, run: -1, cut: null, w: 0, same: true }
    this.heading(arm)
    // half its width in the first look, and whether the others have it as this one does
    arm.w = this.half(this.looks[0], f, e)
    arm.same = true
    for (let n = 1; n < this.looks.length && arm.same; n++) arm.same = Math.abs(this.half(this.looks[n], f, e) - arm.w) < 1e-6
    return arm
  }

  // Where an arm begins, x and y, the direction it leaves in, dx and dy, and how far it goes on in it, `long`: into the arm.
  heading (arm) {
    const { v0, v, t, dir, first, last } = arm
    const { layer, unit } = this
    let n = v0 + (dir > 0 ? v + 1 : t ? v : v - 1)
    const end = v0 + (dir > 0 ? last : first)
    arm.x = layer.x[v0 + v] * unit
    arm.y = layer.y[v0 + v] * unit
    if (t) {
      const [x, y] = this.place(v0 + v + 1)
      arm.x = between(arm.x, x, t)
      arm.y = between(arm.y, y, t)
    }
    for (;; n += dir) {
      const dx = layer.x[n] * unit - arm.x
      const dy = layer.y[n] * unit - arm.y
      const long = Math.hypot(dx, dy)
      if (long > 0) {
        Object.assign(arm, { dx: dx / long, dy: dy / long, long })
        return
      }
      if (n === end) break
    }
    Object.assign(arm, { dx: 1, dy: 0, long: 0 })
  }

  // An arm followed as far as `reach`, and as its line is drawn; into `way`, which is written over.
  walk (arm, reach, way = this.scratch) {
    const { facts: { edges }, v0, v: first, t, dir, e: edge, first: least, last: most } = arm
    const { layer: { x: xs, y: ys }, unit } = this
    way.length = 0
    let x = xs[v0 + first] * unit
    let y = ys[v0 + first] * unit
    if (t) {
      const [bx, by] = this.place(v0 + first + 1)
      x = between(x, bx, t)
      y = between(y, by, t)
    }
    way.push(x, y, 0, t ? -1 : first, edge)
    let s = 0
    for (let v = dir > 0 ? first + 1 : t ? first : first - 1, e = edge; v >= least && v <= most && s <= reach; v += dir, e += dir) {
      if (e !== edge && (edges[e].tunnel || edges[e].enclosed)) break
      const px = xs[v0 + v] * unit
      const py = ys[v0 + v] * unit
      const long = Math.hypot(px - x, py - y)
      if (long > 0) way.push(px, py, s += long, v, e + dir)
      else {
        way.v[way.length - 1] = v
        way.e[way.length - 1] = e + dir
      }
      x = px
      y = py
    }
    return way
  }

  // A way and a quadrilateral to write into, which stay as they are until the next end is cut (`meeting`).
  freeWay () { return (this.ways[this.waysUsed++] ??= new Way()) }
  freeQuad () { return (this.pieces[this.piecesUsed++] ??= new Quad()) }

  // How far an arm's end may be moved in: along the stretch it begins with, or with `whole` as far as its line
  // stays on the ground, above or below it.
  room (arm, whole = false) {
    const name = whole ? 'run' : 'stretch'
    if (arm[name] >= 0) return arm[name]
    const { facts: { edges, heights }, state, v0 } = arm
    const same = e => modeOf(heights[e], heights[e + 1]) === arm.mode && (whole || (edges[e].width === state.width && edges[e].bridge === state.bridge && edges[e].joined === state.joined))
    const way = this.walk(arm, whole ? FAR_M.deck : FAR_M.ground)
    let k = 1
    while (k + 1 < way.length && same(way.e[k]) && !(whole && this.brokenAt(v0 + way.v[k]))) k++
    // the other end may be moved in as well
    return (arm[name] = k < way.length ? (this.members[v0 + way.v[k]] || (!whole && k + 1 < way.length) ? 0.45 : 0.9) * way.s[k] : 0)
  }

  // The height of an arm at a vertex, with its base, and at a station of its way or between it and the next.
  high ({ facts: { heights, v0 }, f }, v) {
    const own = heights[v] + (this.baseOf ? this.baseOf(f)[v] : 0)
    if (this.raise?.f !== f) return own
    // on trial (`better`): drawn up to what it meets, by less and less along its line
    let far = 0
    for (let n = Math.min(v, this.raise.v); n < Math.max(v, this.raise.v); n++) far += Math.hypot(this.layer.x[v0 + n + 1] - this.layer.x[v0 + n], this.layer.y[v0 + n + 1] - this.layer.y[v0 + n]) * this.unit
    return own + this.raise.by * Math.max(0, 1 - far / this.raise.long)
  }

  top (arm, way, n, t = 0) {
    const at = way.v[n] >= 0 ? this.high(arm, way.v[n]) : between(this.high(arm, arm.v), this.high(arm, arm.v + 1), arm.t)
    return t ? between(at, this.top(arm, way, n + 1), t) : at
  }

  // ---- what is left as it is

  // Whether an end that is drawn square at its point leaves a notch beside what goes on there, or lies over it as a wedge.
  gapes (arm, main) {
    const { x, y, dx, dy, w, state: { order }, style: { rank } } = arm
    if (main.every(by => (order > by.state.order || (order === by.state.order && rank >= by.style.rank)) && Math.abs(dx * by.dx + dy * by.dy) > 0.5)) return true
    // its two corners, with some room for looks that draw what goes on narrower
    return [-w, w].some(side => !main.some(by => {
      const px = x - side * dy - by.x
      const py = y + side * dx - by.y
      const along = px * by.dx + py * by.dy
      return along >= -NOTCH_M && along <= by.long && Math.abs(px * by.dy - py * by.dx) <= 0.8 * by.w
    }))
  }

  // Whether a point off the ground is better joined: the lines drawn by themselves have a fault there that one sees, a
  // notch, a step, a parapet or the end of a trench across the way, and joined they have none of their own: every edge ends on
  // one of what goes on, no line has to climb more for it, and no walk is drawn up into a roadway.
  better (main, sides) {
    const railed = ({ mode, state, style }) => mode === 'raised' && state.bridge && style.group === 'road'
    const deep = arm => arm.mode === 'sunken' && arm.facts.heights[arm.v] < -0.05
    const raised = main.some(({ mode }) => mode !== 'ground')
    let level = null // the ground under a line is worked out only where it is asked for
    const off = arm => (level ??= this.heightOf(main[0])) - this.heightOf(arm)
    let fault = false
    if (main.length === 2 && main[0].does) {
      const [a, b] = main
      const cos = -(a.dx * b.dx + a.dy * b.dy)
      fault = Math.min(a.w, b.w) * Math.sqrt((1 - cos) / Math.max(1 + cos, 1e-6)) > NOTCH_M || Math.abs(off(b)) > SEEN_M || (deep(a) && deep(b))
    }
    for (const arm of sides) {
      if (fault) break
      // a walk or a stair that begins on the ground lies on it as it is
      fault = arm.mode === 'ground' || !raised ? !(arm.mode !== 'ground' && arm.style.light) && this.gapes(arm, main) : Math.abs(off(arm)) > SEEN_M || railed(arm) || main.some(railed) || (deep(arm) && main.some(deep)) || this.gapes(arm, main)
    }
    // a line that goes on steeper than any stair has a fault of its own there
    if (!fault || [...main, ...sides].some(arm => !arm.does && this.steepness(arm) > 1)) return false
    // a deck far wider than the one it goes on into would taper over what stands beside it
    if (raised && main.length === 2 && Math.abs(main[0].w - main[1].w) > DROP_M) return false
    if (main.length === 2 && main[0].does && !even(...main)) this.halved(...main).forEach((cut, n) => { main[n].cut = cut })
    return sides.every(arm => {
      if (arm.mode === 'ground') return true
      const by = raised ? off(arm) : 0
      if (Math.abs(by) > SEEN_M && (Math.abs(by) > APART_M || Math.abs(by) > CLIMB * this.longOf(arm.f) || (arm.style.light && !main[0].style.light && Math.abs(by) > STEP_M))) return false
      const mouths = []
      this.raise = { f: arm.f, by, v: arm.v, long: this.longOf(arm.f) }
      const cut = this.meeting(arm, main, mouths)
      this.raise = null
      if (!arm.does && arm.t) return mouths.length > 0
      // what a stair falls or climbs by itself on its way to the edge is no more than its line has
      return Boolean(cut) && !cut.closed && !cut.short && Math.abs(cut.climb?.by ?? 0) <= RISE_M + this.steepness(arm) * cut.from
    })
  }

  // Whether of the two that go on at a point one is so steep that the slanted end which halves their turn would leave a step
  // beside the other: it falls away along the cut by more than FALL_M.
  falls (k) {
    for (const { main } of this.choice(k).groups) {
      if (main.length < 2 || !main[0].does) continue
      const [a, b] = main
      const cosine = -(a.dx * b.dx + a.dy * b.dy)
      const lean = Math.max(a.w, b.w) * Math.sqrt(Math.max(0, 1 - cosine) / Math.max(0.01, 1 + cosine))
      if (main.some(arm => arm.mode !== 'ground' && this.steepness(arm) * lean > FALL_M)) return true
    }
    return false
  }

  // What the joint of a point changes there (judge.js), beside its lines drawn by themselves, each on its own ground (`alone`: f ->
  // metres a vertex); null where nothing is cut.
  verdict (k, alone) {
    const [group] = this.choice(k).groups
    if (!group || group.arms.length < 2) return null
    const { arms, main, sides } = group
    const { only } = this
    this.only = null // what lies on the ground as well
    this.done[k] = 0
    this.cutAt(k)
    this.only = only
    const cuts = arms.map(arm => this.ends.get(2 * arm.m + (arm.dir > 0 ? 0 : 1)) ?? null)
    if (cuts.every(cut => !cut)) return null
    const mouths = this.open.get(k) ?? []
    this.waysUsed = this.piecesUsed = 0
    const [look] = this.looks
    const reach = Math.min(36, Math.max(8, ...cuts.map(cut => (cut ? cut.clear + 3 : 0)), ...mouths.map(({ to }) => to + 1)))
    const railed = arm => arm.mode === 'raised' && arm.state.bridge && arm.style.group === 'road'
    const hung = this.baseOf
    this.whole = true
    const pieces = (arm, base) => {
      this.baseOf = base
      const quads = this.quads(arm, look, reach, main.length === 2 && main.includes(arm) ? main[main[0] === arm ? 1 : 0] : null, true)
      if (arm.mode === 'ground' && this.levelAt) for (const quad of quads) [quad.z0, quad.z1] = [this.levelAt((quad.corners[0] + quad.corners[6]) / 2, (quad.corners[1] + quad.corners[7]) / 2), this.levelAt((quad.corners[2] + quad.corners[4]) / 2, (quad.corners[3] + quad.corners[5]) / 2)]
      this.baseOf = hung
      return quads
    }
    this.judge ??= new Judge()
    const told = this.judge.of(arms.map((arm, n) => {
      const cut = cuts[n]
      const goes = main.includes(arm)
      arm.cut = null
      const quads = pieces(arm, alone)
      // (the same pieces where it stands on the same ground)
      if (goes) arm.cut = cut
      const own = cut || hung(arm.f) !== alone(arm.f) ? pieces(arm, hung) : quads
      const open = []
      let kerbs = NO_DECK
      if (railed(arm)) {
        const bits = kerbs = beyond(arm.state, arm.dir)
        for (const { m, dir, side, from, to } of mouths) if (m === arm.m && dir === arm.dir && !bits[side === 'l' ? 0 : 1]) open.push([side === 'l' ? 0 : 1, from, to])
        if (cut?.keep) cut.looks[0].leaves.forEach((s, side) => { if (s > 0 && !bits[side]) open.push([side, 0, s]) })
      }
      return { dx: arm.dx, dy: arm.dy, lies: arm.mode === 'ground', quads, own, cut: goes ? null : cut, open, kerbs }
    }), arms[0].x, arms[0].y, reach, this.groundAt)
    this.whole = false
    return told
  }

  // ---- who goes on

  // The arms of a point, roads and rails apart, and who goes on there: { groups: [{ arms, main, sides }] }.
  choice (k) {
    let choice = this.chosen.get(k)
    if (choice) return choice
    const { starts, does } = this.table
    const arms = []
    for (let m = starts[k]; m < starts[k + 1]; m++) {
      for (let dir = 1; dir >= -1; dir -= 2) {
        if (does[m] === (dir > 0 ? END : START)) continue
        // rails run beside and into one another as their lines do
        if (this.layer.kind[this.table.features[m]] === RAIL) continue
        const arm = this.arm(m, dir)
        if (!arm.hidden) arms.push(arm)
      }
    }
    choice = { groups: arms.length ? [this.group(arms, k)] : [] }
    this.chosen.set(k, choice)
    return choice
  }

  group (arms, k) {
    let main = arms.length < 2 ? [] : null
    const { chosen } = this.table
    if (chosen && !main) {
      main = [chosen[2 * k], chosen[2 * k + 1]].filter(n => n >= 0).map(n => arms.find(({ m, dir }) => 2 * m + (dir > 0 ? 0 : 1) === n)).filter(Boolean)
      return { arms, main, sides: arms.filter(arm => !main.includes(arm)) }
    }
    // of two choices alike the first is taken: by the direction, since a tile set has its lines in another order
    if (arms.length > 2) {
      const turn = new Map(arms.map(arm => [arm, Math.atan2(arm.dy, arm.dx)]))
      arms.sort((a, b) => turn.get(a) - turn.get(b) || b.w - a.w || b.style.rank - a.style.rank || a.dir - b.dir)
    }
    // a road is not cut for walks that go on past its end
    const roads = arms.filter(({ style }) => !style.light)
    if (roads.length === 1 && arms.length > 2 && roads[0].does) main = roads
    // stairs begin at the edge of a landing, they do not go on over it into one another
    const steep = arms.length > 2 ? arms.map(arm => arm.mode === 'raised' && arm.style.light && this.steepness(arm) > STEEP) : []
    let best = -Infinity
    const widest = Math.max(1e-6, ...arms.map(({ w }) => w))
    const lies = arms.every(({ mode }) => mode === 'ground')
    for (let i = 0; i < arms.length && !(main && main.length === 1); i++) {
      for (let j = i + 1; j < arms.length; j++) {
        const a = arms[i]
        const b = arms[j]
        const on = a.m === b.m
        if (!on && (!a.does || !b.does)) continue
        const straight = -(a.dx * b.dx + a.dy * b.dy)
        if (!on && straight < -HAIRPIN) continue
        // the higher class, then the line without an end, then the straighter way and the wider one; a raised
        // line that has no vertex here cannot be cut, and what is steep goes on into what is level
        // nor are two narrow ones chosen before the widest, which would be cut to a point along them; two that turn sharply go on into one
        // another only where all else is of a lower class, as a street goes round a corner at which a lane leaves it
        const corner = lies && !on && straight < -STRAIGHT && !arms.every(arm => arm === a || arm === b || arm.style.rank < Math.min(a.style.rank, b.style.rank))
        const score = 4 * Math.max(a.w, b.w) / widest + 10 * Math.min(a.style.rank, b.style.rank) + 4 * straight + 2 * Math.min(a.w, b.w) / Math.max(a.w, b.w, 1e-6) + (on ? 6 : 0) - (corner || (!lies && !on && straight < -STRAIGHT) ? 1000 : 0) + (on && a.t && a.mode !== 'ground' ? 5000 : 0) - (on ? 0 : 2000 * ((steep[i] ? 1 : 0) + (steep[j] ? 1 : 0)))
        if (score > best) {
          best = score
          main = [a, b]
        }
      }
    }
    main ??= [arms.reduce((a, b) => (b.style.rank > a.style.rank ? b : a))]
    return { arms, main, sides: main.length ? arms.filter(arm => !main.includes(arm)) : [] }
  }

  // How many metres an arm climbs or falls in one, from the point to its next vertex.
  steepness ({ facts: { heights }, v, t, dir, long }) {
    const here = t ? between(heights[v], heights[v + 1], t) : heights[v]
    const next = heights[dir > 0 ? v + 1 : t ? v : v - 1]
    return long ? Math.abs(next - here) / long : 0
  }

  // ---- the cuts

  // Works out the cuts of a point: `ends`, by the vertex and the direction of its arms, and `open`, where the
  // edges of what goes on are open.
  cutAt (k) {
    if (this.done[k]) return
    this.done[k] = 1
    if (!this.joined(k)) return
    const mouths = []
    const put = (arm, cut) => { this.ends.set(2 * arm.m + (arm.dir > 0 ? 0 : 1), cut) }
    const lying = this.only !== 'standing'
    const standing = this.only !== 'lying'
    for (const { arms, main, sides } of this.choice(k).groups) {
      let some = false
      for (let n = 0; n < arms.length && !some; n++) some = arms[n].mode === 'ground' ? lying : standing
      if (!some) continue
      if (arms.length === 1) continue
      if (main.length === 2 && main[0].does && !even(...main) && !(main[0].mode === 'ground' && main[1].mode === 'ground' && this.paved(k, ...main))) {
        this.halved(...main).forEach((cut, n) => { put(main[n], main[n].cut = cut) })
      }
      for (const arm of sides) {
        if (this.table.square?.[2 * arm.m + (arm.dir > 0 ? 0 : 1)]) continue
        // on the ground a line that has no end here goes on under the others
        if (arm.mode === 'ground' ? !lying || !arm.does || (main.length === 2 && covered(arm, main)) : !standing) continue
        const cut = this.under(arm, main) ?? this.meeting(arm, main, mouths)
        if (cut) put(arm, cut)
      }
    }
    if (mouths.length) this.open.set(k, mouths)
    // the arms are many, and quickly found again where the table knows who goes on
    if (this.table.chosen) this.chosen.delete(k)
  }

  // The cuts of the looks from one for each that has arms of its own (`of` a look), null in the place of
  // those that share the first.
  eachLook (arms, of) {
    const first = of(this.looks[0])
    if (!first) return null
    const out = new Array(this.looks.length).fill(first)
    if (arms.every(arm => arm.same)) return out
    for (let n = 1; n < out.length; n++) {
      const look = this.looks[n]
      if (arms.some(({ f, e, w }) => Math.abs(this.half(look, f, e) - w) > 1e-6)) out[n] = of(look)
      if (!out[n]) return null
    }
    return out
  }

  sunk ({ state, style }) { return state.joined && state.bridge && !style.light && style.group !== 'rail' ? SUNK_M : 0 }

  // What lies under an arm: 'slab', 'light', 'solid' down to the ground, or null.
  thick ({ mode, slab, style }) { return mode !== 'raised' ? null : slab ? (style.light ? 'light' : 'slab') : 'solid' }

  // Two ends that go on into one another, cut along the line that halves the angle between them: their cuts.
  halved (a, b) {
    if (a.mode === 'ground' && b.mode === 'ground' && a.style.light === b.style.light) {
      const [wa, wb] = [a, b].map(arm => this.looks.map(look => this.half(look, arm.f, arm.e)))
      if (goesRound(-a.dx, -a.dy, b.dx, b.dy, wa.map((w, n) => [w, wb[n]]))) {
        const x = (a.x + b.x) / 2
        const y = (a.y + b.y) / 2
        const cuts = [[a, b, wa, wb], [b, a, wb, wa]].map(([arm, by, own, other]) => this.rounded(x, y, -by.dx, -by.dy, arm.dx, arm.dy, own.map((w, n) => [w, other[n]]), long => {
          const clear = Math.min(long, this.room(arm))
          return clear > arm.long ? Math.min(clear, bendIn(this.walk(arm, clear, this.along), 0, 0, clear)) : clear
        }))
        if (cuts.every(Boolean)) return cuts.map((cut, k) => ({ ...cut, on: k ? [a.dx, a.dy] : [b.dx, b.dy] }))
      }
    }
    const flares = a.style.light === b.style.light && Math.abs(a.w - b.w) <= DROP_M
    const looks = this.eachLook([a, b], look => {
      const x = (a.x + b.x) / 2
      const y = (a.y + b.y) / 2
      const from = [-a.dx, -a.dy]
      const to = [b.dx, b.dy]
      const wa = this.half(look, a.f, a.e)
      const wb = this.half(look, b.f, b.e)
      miter(...from, ...to) // to the left of the way from a to b
      // half the way between the two, of which one may begin within an edge
      const apart = Math.hypot(a.x - b.x, a.y - b.y) / 2
      if (Math.abs(wa - wb) > LEAST_M) return { ...unequal(x, y, from, to, wa, wb), from, to, apart }
      return { apart, w: [wa, wb], scale: Math.hypot(...MITER), a: corners(x, y, wa), b: corners(x, y, wb), wide: corners(x, y, Math.max(wa, wb)), from, to }
    })
    const [{ scale, from, to }] = looks
    const sunk = Math.min(this.sunk(a), this.sunk(b))
    // the most of two ends alike are cut across, as if they were one line
    if (a.same && b.same && scale <= SLANT && Math.abs(a.w - b.w) <= LEAST_M) {
      const [{ a: [l, r] }] = looks
      return [[r, l], [l, r]].map(([l, r], k) => {
        const arm = k ? b : a
        const z = this.endOf(arm, k ? a : b, sunk)
        return { looks: new Array(this.looks.length).fill({ l, r }), from: 0, clear: 0, guard: false, slant: false, heights: z === null ? null : [z, z], cover: this.thick(k ? a : b), on: k ? [-from[0], -from[1]] : to }
      })
    }
    const point = this.pointOf[a.m]
    const alone = this.table.starts[point + 1] - this.table.starts[point] === 2
    return [a, b].map((arm, k) => {
      const more = Math.max(...looks.map(({ w }) => w[1 - k] - w[k]))
      // as `beside`
      const leaves = arm.mode === 'ground' || !arm.state.joined ? null : this.leavesAt(this.pointOf[arm.m], arm.f, arm.dir)
      const [onLeft, onRight] = leaves ? beyond(arm.state, arm.dir).map((deck, side) => deck && !leaves[side]) : NO_DECK
      const flared = flares && more > LEAST_M && !(onLeft && onRight) && looks.every(({ sharp }) => !sharp)
      const steps = !(flares && looks.every(({ sharp }) => !sharp)) && Math.max(...looks.map(({ w }) => w[k] - w[1 - k])) > LEAST_M
      // where the end is cut slanted or wider than its way, a cross-section stands behind the cut
      const back = looks.map(({ w, scale, back }) => (back ? back[k][flared ? 1 : 0] : Math.max(...w) * Math.sqrt(scale ** 2 - 1)))
      const slant = looks[0].back ? Math.max(...back) > 0.4 : scale > SLANT
      const behind = Math.max(...looks.map(({ w }, n) => (flared ? comesDown(arm, w[1 - k] - w[k], alone) : 0) + (slant ? back[n] + GUARD_M : 0)))
      // each comes over to it by a metre in ten
      const over = 10 * Math.max(...looks.map(({ apart }) => apart))
      let clear = Math.max(behind, over) > LEAST_M ? Math.min(Math.max(behind, over), this.room(arm)) : 0
      if (clear > arm.long && arm.mode === 'ground') clear = Math.max(slant ? Math.min(clear, Math.max(...back) + GUARD_M) : 0, Math.min(clear, bendIn(this.walk(arm, clear, this.along), 0, 0, clear)))
      // the left of the way from a to b is the right of a as one sees it from the point
      const seen = pair => (k ? pair : [pair[1], pair[0]])
      const ends = new Map()
      const z = this.endOf(arm, k ? a : b, sunk)
      return {
        looks: looks.map(look => {
          if (!ends.has(look)) {
            const [own, other, wide] = [look[k ? 'b' : 'a'], look[k ? 'a' : 'b'], look.wide].map(seen)
            const [l, r] = flared ? [onLeft ? own[0] : wide[0], onRight ? own[1] : wide[1]] : own
            ends.set(look, { l, r, ...(flared && { nl: own[0], nr: own[1] }), ...(steps && { il: other[0], ir: other[1] }) })
          }
          return ends.get(look)
        }),
        from: 0,
        clear,
        guard: clear > 0,
        slant,
        heights: z === null ? null : [z, z],
        cover: this.thick(k ? a : b),
        on: k ? [-from[0], -from[1]] : to
      }
    })
  }

  // Where a stretch of a way is drawn wider because the one before or after it is (`inner`): [{ from, to, begins, left,
  // right }] in metres along it, how much on either side at the wider end, its beginning or not.
  flares (arm, look, way) {
    const { edges } = arm.facts
    let out = NO_FLARES
    for (let n = 1; n + 1 < way.length; n++) {
      const before = way.e[n - 1]
      const after = way.e[n]
      if (before === after || edges[before] === edges[after]) continue
      const more = this.half(look, arm.f, before) - this.half(look, arm.f, after)
      // a deck is as wide as it is up to its end (`inner`)
      const [wide, thin] = more > 0 ? [before, after] : [after, before]
      if (edges[thin].bridge && !edges[wide].bridge) continue
      if (Math.abs(more) <= LEAST_M || Math.abs(more) > DROP_M || way.v[n] < 0 || this.turns(arm.v0 + way.v[n])) continue
      // the narrower stretch, as far as its edges are alike
      const [step, own] = more > 0 ? [1, after] : [-1, before]
      let end = n + step
      while (end > 0 && end + 1 < way.length && Math.abs(this.half(look, arm.f, way.e[step > 0 ? end : end - 1]) - this.half(look, arm.f, own)) <= LEAST_M) end += step
      const most = Math.max(...this.halves(arm.f, before).map((w, k) => Math.abs(w - this.half(this.looks[k], arm.f, after))))
      const lean = this.leans(arm.v0 + way.v[n], Math.max(...this.halves(arm.f, before), ...this.halves(arm.f, after)))
      const long = this.straight(arm.f, way.v[n], step * arm.dir, Math.min(Math.max(ease(most, edges[thin].bridge), lean), 0.45 * Math.abs(way.s[end] - way.s[n])))
      // `beside`, in the direction of the arm
      if (long < lean - LEAST_M) continue
      const [one, other] = this.beside(arm.f, way.v[n], step * arm.dir)
      const [onLeft, onRight] = step > 0 ? [one, other] : [other, one]
      if (onLeft && onRight) continue
      if (out === NO_FLARES) out = []
      out.push({ ...(more > 0 ? { from: way.s[n], to: way.s[n] + long, begins: true } : { from: way.s[n] - long, to: way.s[n], begins: false }), left: onLeft ? 0 : Math.abs(more), right: onRight ? 0 : Math.abs(more) })
    }
    return out
  }

  // The height at which an arm is drawn at its point.
  heightOf (arm) {
    if (arm.mode === 'ground' && this.levelAt) return this.levelAt(arm.x, arm.y)
    return (arm.t ? between(this.high(arm, arm.v), this.high(arm, arm.v + 1), arm.t) : this.high(arm, arm.v)) - this.sunk(arm)
  }

  // How far along an arm that goes on, `reach` at the most, no other point can take it away: up to where another line
  // breaks it, and over the part of it that an end which is cut there leaves in any case.
  sure (arm, reach) {
    const way = this.walk(arm, reach, this.along)
    if (this.whole) return reach // (`verdict`: as far as it is asked for, whatever others do there)
    // and what lies on the ground only to where it rises: a ramp may lie under a bulge of the ground there
    if (arm.mode === 'ground') {
      const { heights } = arm.facts
      for (let n = 1; n + 1 < way.length; n++) if (modeOf(heights[way.e[n]], heights[way.e[n] + 1]) !== 'ground') { reach = Math.min(reach, way.s[n]); break }
    }
    for (let n = 1; n < way.length; n++) {
      if (way.v[n] < 0 || !this.members[arm.v0 + way.v[n]]) continue
      const m = this.members[arm.v0 + way.v[n]] - 1
      if (!(this.role(m) & 3)) continue
      if (this.table.does[m]) return Math.min(reach, 0.55 * way.s[n])
      if (arm.mode !== 'ground') return Math.min(reach, way.s[n] - LEAST_M)
    }
    return reach
  }

  // The height of an end off the ground that goes on into `other`; null of one on it.
  endOf (arm, other, sunk) {
    if (arm.mode === 'ground') return null
    const own = this.high(arm, arm.v) - sunk
    return other.mode === 'ground' && this.levelAt ? this.levelAt(arm.x, arm.y) : own
  }

  // What an arm that goes on covers in a look as far as `reach`, `other` the one on the other side of the
  // point; with its heights where a deck is to meet it.
  quads (arm, look, reach, other, high, out = []) {
    const sure = this.sure(arm, reach)
    const way = sure === reach ? this.along : this.walk(arm, sure, this.along)
    if (way.length < 2) return out
    way.offsets(other && !arm.does ? other : null)
    const cut = arm.cut?.looks[this.looks.indexOf(look)]
    const sunk = this.sunk(arm)
    // its end may stand higher than its line, on a road that lies over it
    const at = n => (!high ? 0 : !n && cut && arm.cut.heights ? (arm.cut.heights[0] + arm.cut.heights[1]) / 2 : this.top(arm, way, n) - sunk)
    const flares = this.flares(arm, look, way)
    // The flare of its end is a piece of its own; and off the ground, where others follow its edge, the piece up to the
    // first cross-section that is square to it, as it is drawn (segments.js `pointsOf`).
    const flare = (cut?.nl || (high && arm.cut?.guard && !this.wary)) && arm.cut.clear < way.long ? way.find(arm.cut.clear) : null
    const { x, y, ox, oy, s, e } = way
    for (let n = flare ? flare[0] : 0; n + 1 < way.length; n++) {
      const w = this.half(look, arm.f, e[n])
      const quad = this.freeQuad()
      const c = quad.corners
      c[0] = x[n] + w * ox[n]
      c[1] = y[n] + w * oy[n]
      c[2] = x[n + 1] + w * ox[n + 1]
      c[3] = y[n + 1] + w * oy[n + 1]
      c[4] = x[n + 1] - w * ox[n + 1]
      c[5] = y[n + 1] - w * oy[n + 1]
      c[6] = x[n] - w * ox[n]
      c[7] = y[n] - w * oy[n]
      let s0 = s[n]
      let z0 = at(n)
      if (!n && cut) {
        const l = cut.nl ?? cut.l
        const r = cut.nr ?? cut.r
        c[0] = l[0]
        c[1] = l[1]
        c[6] = r[0]
        c[7] = r[1]
      }
      if (flare && n === flare[0]) {
        const [, t] = flare
        const mx = between(x[n], x[n + 1], t)
        const my = between(y[n], y[n + 1], t)
        const dx = way.dx(n)
        const dy = way.dy(n)
        const [lx, ly, rx, ry] = high && !this.wary
          ? [mx - w * dy, my + w * dx, mx + w * dy, my - w * dx]
          : [between(c[0], c[2], t), between(c[1], c[3], t), between(c[6], c[4], t), between(c[7], c[5], t)]
        const z = high ? this.top(arm, way, n, t) - sunk : 0
        const first = this.freeQuad()
        first.corners.set([...cut.l, lx, ly, rx, ry, ...cut.r])
        out.push(first.set(arm, 0, arm.cut.clear, at(0), z))
        ;[c[0], c[1], c[6], c[7], s0, z0] = [lx, ly, rx, ry, arm.cut.clear, z]
      }
      if (sure < reach && s[n + 1] > sure) {
        const t = (sure - s0) / (s[n + 1] - s0)
        const z = between(z0, at(n + 1), t)
        c[2] = between(c[0], c[2], t)
        c[3] = between(c[1], c[3], t)
        c[4] = between(c[6], c[4], t)
        c[5] = between(c[7], c[5], t)
        if (t > 0) out.push(quad.set(arm, s0, sure, z0, z))
        break
      }
      const z1 = at(n + 1)
      const breaks = flares.length ? flares.filter(({ from, to }) => to > s0 + LEAST_M && from < s[n + 1] - LEAST_M) : flares
      if (!breaks.length) {
        out.push(quad.set(arm, s0, s[n + 1], z0, z1))
        continue
      }
      // beside a wider stretch it is drawn as wide as that, and comes down to its own width
      const dx = way.dx(n)
      const dy = way.dy(n)
      const across = at => {
        let left = 0
        let right = 0
        for (const by of breaks) {
          if (at < by.from - 1e-6 || at > by.to + 1e-6) continue
          const t = (by.begins ? by.to - at : at - by.from) / (by.to - by.from)
          left = Math.max(left, by.left * t)
          right = Math.max(right, by.right * t)
        }
        const first = at <= s0 + 1e-6
        const last = at >= s[n + 1] - 1e-6
        const t = (at - s0) / (s[n + 1] - s0)
        const [lx, ly, rx, ry] = first ? [c[0], c[1], c[6], c[7]] : last ? [c[2], c[3], c[4], c[5]] : [between(c[0], c[2], t), between(c[1], c[3], t), between(c[6], c[4], t), between(c[7], c[5], t)]
        return [lx - left * dy, ly + left * dx, rx + right * dy, ry - right * dx, between(z0, z1, t)]
      }
      const stations = [s0, ...breaks.flatMap(({ from, to }) => [from, to]).filter(at => at > s0 + LEAST_M && at < s[n + 1] - LEAST_M).sort((a, b) => a - b), s[n + 1]]
      for (let k = 0; k + 1 < stations.length; k++) {
        const a = across(stations[k])
        const b = across(stations[k + 1])
        const part = this.freeQuad()
        part.corners.set([a[0], a[1], b[0], b[1], b[2], b[3], a[2], a[3]])
        out.push(part.set(arm, stations[k], stations[k + 1], a[4], b[4]))
      }
    }
    return out
  }

  // An end that meets others that go on, cut where each of its edges leaves them. A deck that crosses in the
  // middle of an edge has no vertex to be cut at: only its parapets and those it crosses are left out.
  meeting (arm, main, mouths) {
    // two that only cross have each a ground of their own, and so has an end that is too short to climb to the other
    // (`heldOf`): they are one deck where they are drawn at one height
    this.waysUsed = this.piecesUsed = 0
    if ((arm.t || arm.does) && arm.mode !== 'ground' && Math.abs(this.heightOf(arm) - this.heightOf(main[0])) > (arm.does ? APART_M : STEP_M)) return null
    const ground = arm.mode === 'ground' || main.every(a => a.mode === 'ground')
    const room = this.room(arm, !ground)
    if (!room) return null
    const slant = Math.max(0.12, Math.min(...main.map(a => Math.abs(arm.dx * a.dy - arm.dy * a.dx))))
    const found = this.eachLook([arm, ...main], look => this.leaving(arm, main, look, room, slant, ground))
    if (!found) return null
    if (ground) {
      // what lies on the ground may reach in farther: as far in every look, and not cut too slanted
      const [l, r] = [0, 1].map(k => Math.min(...found.map(ends => ends[k].s)))
      const long = SLANTS * arm.w
      const most = Math.max(0, room - 2 * GUARD_M)
      for (const ends of found) {
        ends[0].s = Math.min(most, l, r + long)
        ends[1].s = Math.min(most, r, l + long)
      }
      // nor past a bend, which its sides would leave out
      for (let n = 0; n < 3; n++) {
        const all = found.flatMap(ends => ends.map(end => end.s))
        const near = Math.min(...all)
        const far = Math.max(...all)
        const bend = bendIn(found[0][0].way, near, far, Math.min(Math.max(0, far) + GUARD_M, room))
        if (bend === Infinity) break
        for (const ends of found) for (const end of ends) end.s = Math.min(end.s, Math.max(0, bend - 2 * GUARD_M))
      }
    }
    // an end off the ground is cut where its edges leave the others within its room, or where those end under it, and where one
    // leaves them and the other runs along on them; not where its line ends while it lies on them whole
    if (this.strict && arm.mode !== 'ground' && (arm.does || !arm.t) && !found.every(ends => ends.every((end, n) => (end.quad ? end.leaves <= room + end.w : end.over && (end.z !== undefined || ends[1 - n].quad || end.leaves <= SLANTS * end.w))))) return null
    const [[l, r]] = found
    // the same line twice, or one inside another as wide: each is whole, and has its parapets
    if (!ground && l.quad && l.quad.arm === r.quad?.arm && l.side !== r.side && Math.min(l.leaves, r.leaves) > l.way.long - LEAST_M && arm.w > l.quad.arm.w - 0.1) return null
    if (!arm.does && arm.t) {
      this.opening(l, r, mouths)
      for (const [side, end] of [['l', l], ['r', r]]) if (end.s > 0) mouths.push({ m: arm.m, dir: arm.dir, side, from: 0, to: end.s })
      return null
    }
    const all = found.flatMap(ends => ends.map(end => end.s))
    const most = Math.max(0, ...all)
    const slanted = Math.max(...all) - Math.min(...all) > 0.4
    const clear = Math.min(most + (slanted ? GUARD_M : 0.05), room)
    const from = Math.max(0, Math.min(ground ? (l.s + r.s) / 2 : Math.min(l.s, r.s), clear - 0.02))
    const ends = new Map(found.map(([l, r]) => [l, { l: l.way.edge(l.w, l.s), r: r.way.edge(-r.w, r.s), sl: l.s, sr: r.s, leaves: [l.leaves, r.leaves] }]))
    const cut = { looks: found.map(([l]) => ends.get(l)), from, clear, keep: !ground, guard: slanted && clear > from + 0.05 && (ground || !this.tooNear(arm, l.way, clear)), slant: slanted, heights: null, rest: null, cover: null }
    const p = l.rest ?? r.rest
    const q = r.rest ?? l.rest
    if (p) {
      cut.rest = middle(p, q)
      cut.rests = [p, q]
      cut.cover = this.thick(main.find(a => this.thick(a) === 'slab') ?? main[0])
    }
    if (arm.mode !== 'ground') {
      cut.closed = l.z === undefined && r.z === undefined
      // an edge that has left the others far behind the point would stand out beside them, a step in an outer edge that ran on
      cut.short = found.some(ends => ends.some(end => end.short))
      cut.heights = this.levels(arm, l, r)
      this.opening(l, r, mouths)
    }
    if (!ground) this.follow(cut, found, arm)
    if (cut.stops) cut.stops = cut.stops.filter(s => !this.tooNear(arm, l.way, s))
    if (cut.heights && !cut.closed) {
      // from the height of what it meets it comes to its own by a tenth of the way
      const by = (cut.heights[0] + cut.heights[1]) / 2 + this.sunk(arm) - this.top(arm, l.way, ...l.way.find(from))
      if (Math.abs(by) > LEAST_M && !cut.stops) {
        // a piece that is steeper itself takes all of it, or what lies level behind it would be lifted along
        const [n] = l.way.find(from)
        const steep = Math.abs(this.top(arm, l.way, n + 1) - this.top(arm, l.way, n)) > 0.1 * (l.way.s[n + 1] - l.way.s[n])
        cut.climb = { by, from, to: Math.min(from + 10 * Math.abs(by), steep ? l.way.s[n + 1] : Infinity) }
      }
    }
    return cut
  }

  // Whether a square cross-section at a place along a way would cross the slanted one at a bend just before or behind it.
  tooNear (arm, way, clear) {
    for (let n = 1; n < way.length && way.v[n] > arm.first && way.v[n] < arm.last; n++) {
      if (Math.abs(way.s[n] - clear) < this.leans(arm.v0 + way.v[n], this.half(this.looks[0], arm.f, way.e[n - 1])) - GUARD_M) return true
    }
    return false
  }

  // The heights of the corners of an end off the ground: each that of the edge it leaves by, or its own where it leaves
  // none. Near the point both are the point's: a stair that falls away from a landing does not take the corner of
  // what goes on from it along, nor does a line that falls away itself drop its corner below what it leaves.
  levels (arm, l, r) {
    const sunk = this.sunk(arm)
    const point = (arm.t ? between(this.high(arm, arm.v), this.high(arm, arm.v + 1), arm.t) : this.high(arm, arm.v)) - sunk
    const near = z => z !== undefined && Math.abs(z - point) <= STEP_M
    return [[l, r], [r, l]].map(([end, other]) => {
      const own = this.top(arm, end.way, ...end.way.find(end.s)) - sunk
      if (end.z === undefined) return !near(own) && near(other.z) ? other.z : own
      if (Math.abs(end.z - own) <= STEP_M || near(end.z)) return end.z
      return !near(own) && near(other.z) ? other.z : own
    })
  }

  // The cut of a strip on the ground that meets a way of one width before their next vertices, as most do; null
  // where it is not so simple. Beside a bend it may reach in farther than need be.
  under (arm, main) {
    const [a, b] = main
    if (arm.mode !== 'ground' || main.length < 2 || a.dx * b.dx + a.dy * b.dy > -0.5 || a.cut?.clear || b.cut?.clear || Math.abs(a.w - b.w) > LEAST_M) return null
    const room = this.room(arm)
    if (room < 2 * GUARD_M) return null
    const same = arm.same && a.same && b.same
    const halves = [arm.w]
    const reach = [Infinity, Infinity] // of the left and the right edge, in the look where it is least
    const rests = [null, null]
    for (let n = 0; n < (same ? 1 : this.looks.length); n++) {
      let wide = a.w
      if (n) {
        const look = this.looks[n]
        halves.push(this.half(look, arm.f, arm.e))
        wide = this.half(look, a.f, a.e)
        if (Math.abs(wide - this.half(look, b.f, b.e)) > LEAST_M) return null
      }
      for (let k = 0; k < 2; k++) {
        const side = k ? -halves[n] : halves[n]
        let by = a
        let s = across(arm, a, side, wide)
        let u = ACROSS.u
        let sine = ACROSS.sine
        if (u < 0) {
          const other = across(arm, b, side, wide)
          // beside the corner between the two the nearer one
          if (!(ACROSS.u < 0 && s < other)) {
            by = b
            s = other
            u = ACROSS.u
            sine = ACROSS.sine
          }
        }
        if (!(s < arm.long - 0.5 * halves[n] - 0.5) || u > by.long) return null
        reach[k] = Math.min(reach[k], room - 2 * GUARD_M, s - UNDER_M / sine)
        if (!n) rests[k] = [by.x + u * by.dx, by.y + u * by.dy]
      }
    }
    const [sl, sr] = [Math.min(reach[0], reach[1] + SLANTS * arm.w), Math.min(reach[1], reach[0] + SLANTS * arm.w)].map(s => Math.max(s, -BEHIND * arm.w))
    const slant = Math.abs(sl - sr) > 0.4
    const clear = Math.min(Math.max(0, sl, sr) + (slant ? GUARD_M : 0.05), room)
    const from = Math.max(0, Math.min((sl + sr) / 2, clear - 0.02))
    const { x, y, dx, dy } = arm
    const looks = halves.map(w => ({ l: [x - w * dy + sl * dx, y + w * dx + sl * dy], r: [x + w * dy + sr * dx, y - w * dx + sr * dy], sl, sr }))
    return { looks: same ? new Array(this.looks.length).fill(looks[0]) : looks, from, clear, keep: false, guard: slant && clear > from + 0.05, slant, heights: null, rest: middle(...rests), rests, cover: null }
  }

  // Where the left and the right edge of an end leave in one look what goes on: [l, r], each { s, w, way } and,
  // where it is an edge they leave by, { quad, side, u, z, rest } (`exit`), with the corners between them, `lip`.
  leaving (arm, main, look, room, slant, ground) {
    const w = this.half(look, arm.f, arm.e)
    const wide = Math.max(...main.map(a => this.half(look, a.f, a.e)))
    const reach = Math.min(ground ? FAR_M.ground : FAR_M.deck, 3 + (wide + w) / slant + w)
    const quads = []
    for (const a of main) this.quads(a, look, reach, main.length === 2 ? main[main[0] === a ? 1 : 0] : null, arm.mode !== 'ground', quads)
    const way = this.walk(arm, Math.min(room, reach), this.freeWay())
    if (way.length < 2 || !quads.length) return null
    way.offsets()
    const l = this.exit(way, w, quads, wide)
    const r = l && this.exit(way, -w, quads, wide)
    if (!r) return null
    // it is cut no farther than its middle asks for, which may be open between two ways its edges lie on
    const middle = ground && Math.max(l.s, r.s) <= SLANTS * w ? null : this.exit(way, 0, quads, wide)
    const least = (middle ? Math.max(0, middle.s) : 0) + SLANTS * w
    if (ground || (middle?.s ?? 0) < Math.min(l.s, r.s) - LEAST_M) for (const end of [l, r]) if (end.s > least) Object.assign(end, { s: least })
    // nor anywhere between its corners farther than it is covered there
    if (ground && Math.abs(l.s - r.s) > w) {
      const [near, far, side] = l.s < r.s ? [l, r, -1] : [r, l, 1]
      for (const part of [0.1, 0.25, 0.5, 0.75]) {
        const covered = Math.max(0, this.exit(way, side * w * (2 * part - 1), quads, wide)?.s ?? 0)
        const least = Math.max(0, near.s)
        if (least + part * (far.s - least) > covered) Object.assign(far, { s: Math.max(least, least + (covered - least) / part) })
      }
    }
    if (arm.mode !== 'ground') {
      // where they run side by side and the one climbs away, they part before their edges do
      const farther = Math.max(l.s, r.s)
      let part = farther > 2 * (wide + w) || this.steepness(arm) > STEEP ? this.partOf(arm, way, w, quads, farther) : null
      // a stair that climbs from the middle of a deck begins there; one that falls begins at the deck's edge
      if (part && farther <= 2 * (wide + w) && this.top(arm, way, ...way.find(farther)) - this.sunk(arm) < part.z) part = null
      if (part) for (const end of [l, r]) if (end.s > part.s) Object.assign(end, { quad: null, rest: null, z: part.z, s: part.s, over: part.arm, u: part.u })
    }
    let lip = ground && (!l.quad || !r.quad || l.s > room || r.s > room) ? [] : this.lip(l, r, quads)
    // the edge of what turns away from it is none that it could follow
    if (!ground) lip = lip.filter(([x, y]) => way.foot(x, y)[1] <= w + wide)
    // how far the edge it ends on bends away from the straight line between the corners
    let bent = 0
    if (lip.length && (l.quad || l.face) && (r.quad || r.face)) {
      const [[ax, ay], [bx, by]] = [way.edge(w, l.s), way.edge(-w, r.s)]
      const long = Math.hypot(bx - ax, by - ay) || 1
      for (const [x, y] of lip) bent = Math.max(bent, ((by - ay) * (x - ax) - (bx - ax) * (y - ay)) / long)
    }
    for (const end of [l, r]) {
      end.w = w
      end.way = way
      end.lip = lip
      end.bent = bent > LEAST_M
      end.leaves = end.s
      if (ground && end.quad) {
        const { corners: c, s0, s1 } = end.quad
        const dx = (c[2] - c[0]) / (s1 - s0)
        const dy = (c[3] - c[1]) / (s1 - s0)
        end.s -= (UNDER_M + bent) / Math.max(0.35, Math.abs(arm.dx * dy - arm.dy * dx))
      }
      end.s = Math.min(room, end.s)
      // an edge that would meet the other's only far behind the point ends square there, and the cut still runs along
      // the other's edge
      if (end.leaves < -BEHIND * w) Object.assign(end, { s: 0, short: Boolean(end.quad) })
      // nor does it reach in under the other so far that it comes out behind it
      else if (ground) end.s = Math.max(end.s, -BEHIND * w)
      // the other's edge is open only as far as the end really reaches back beside it
      if (!ground && end.quad && end.s > end.leaves) end.u = Math.max(0, end.u - (end.s - end.leaves))
    }
    return [l, r]
  }

  // Where along its way, before `most`, a deck begins to leave the height of those it lies over, to be far over or
  // under them: { s, z }, z their height there; null where it stays with them.
  partOf (arm, way, w, quads, most) {
    const sunk = this.sunk(arm)
    let last = null // where both were still at one height
    for (let s = 0; s < most; s += 1) {
      const [x, y] = way.edge(0, s)
      const own = this.top(arm, way, ...way.find(s)) - sunk
      let off = Infinity
      let z = 0
      let by = null
      for (const quad of quads) {
        let under = quad.heightAt(x, y, w)
        if (under !== null && quad.arm.mode === 'ground' && this.levelAt) under = this.levelAt(x, y)
        if (under !== null && Math.abs(under - own) < Math.abs(off)) [off, z, by] = [under - own, under, quad]
      }
      if (off === Infinity) continue
      if (Math.abs(off) <= LEVEL_M / 2 || !last) last = { s, z, arm: by.arm, u: by.u }
      if (Math.abs(off) > STEP_M) return last
    }
    return null
  }

  // Where an edge of a way, `w` metres to its left, leaves the quads: { s, quad, side, u, z, rest }, `u` metres from
  // the point along the arm it leaves, by its left or its right `side`, z its height and `rest` its middle
  // there; without them where it leaves by its end; null where it does not touch them.
  exit (way, w, quads, wide) {
    const inside = INSIDE // from, to and the number of the quad one after another
    let count = 0
    let from = -(Math.abs(w) + 3 * wide)
    way.reach(w, from)
    let px = way.ex
    let py = way.ey
    for (let n = 0; n < way.length; n++) {
      const to = way.s[n]
      const x = way.x[n] + w * way.ox[n]
      const y = way.y[n] + w * way.oy[n]
      for (let q = 0; q < quads.length; q++) {
        if (!quads[q].holds(px, py, x - px, y - py)) continue
        inside[count] = from + PART[0] * (to - from)
        inside[count + 1] = from + PART[1] * (to - from)
        inside[count + 2] = q
        count += 3
      }
      from = to
      px = x
      py = y
    }
    if (!count) return null
    // the pieces that hang together, and of them the one at the point
    const order = ORDER
    const pieces = count / 3
    for (let i = 0; i < pieces; i++) {
      let j = i
      for (; j > 0 && inside[order[j - 1]] > inside[3 * i]; j--) order[j] = order[j - 1]
      order[j] = 3 * i
    }
    let off = Infinity
    let end = 0
    let last = 0
    for (let i = 0, j; i < pieces; i = j) {
      const begin = inside[order[i]]
      let to = inside[order[i] + 1]
      let quad = inside[order[i] + 2]
      for (j = i + 1; j < pieces && inside[order[j]] <= to + 0.03; j++) {
        if (inside[order[j] + 1] <= to) continue
        to = inside[order[j] + 1]
        quad = inside[order[j] + 2]
      }
      const away = begin > 0 ? begin : to < 0 ? -to : 0
      if (away < off) {
        off = away
        end = to
        last = quad
      }
    }
    const quad = quads[last]
    const { corners: c, s0, s1, z0, z1 } = quad
    way.reach(w, end)
    const x = way.ex
    const y = way.ey
    let side = null
    let near = 0.05
    let t = 0
    // Where a piece begins behind another there is no edge. But a joint whose edge comes out just there is not laid: it
    // turns on a hand's breadth, and as often as not the outer edge has a kink then.
    for (let n = 0; n < (s0 && !this.wary ? 3 : 4); n++) {
      const a = SIDE_FROM[n]
      const b = SIDE_TO[n]
      const dx = c[b] - c[a]
      const dy = c[b + 1] - c[a + 1]
      const at = Math.max(0, Math.min(1, ((x - c[a]) * dx + (y - c[a + 1]) * dy) / (dx * dx + dy * dy || 1)))
      const away = Math.hypot(c[a] + at * dx - x, c[a + 1] + at * dy - y)
      if (away < near) {
        side = SIDES[n]
        near = away
        t = at
      }
    }
    // where what it lies over ends, or is taken away by others, it goes on at the height of that; `over` whom it is
    // still where it leaves none, `u` metres along
    if (side === 'end') return new Exit(end, null, null, s1, z1, null, quad.arm)
    // by the end of a wide way at the point itself, beside a narrower one that goes on from there
    if (side === 'face') return new Exit(end, null, null, 0, z0, null, quad.arm, true)
    if (!side) return new Exit(end, null, null, between(s0, s1, Math.max(0, Math.min(1, ((x - c[0]) * (c[2] - c[0]) + (y - c[1]) * (c[3] - c[1])) / ((c[2] - c[0]) ** 2 + (c[3] - c[1]) ** 2 || 1)))), undefined, null, quad.arm)
    const rest = [between(c[0] + c[6], c[2] + c[4], t) / 2, between(c[1] + c[7], c[3] + c[5], t) / 2]
    // a strip on the ground lies as the ground does, whatever stands at its line's ends
    const z = quad.arm.mode === 'ground' && this.levelAt ? this.levelAt(...rest) : between(z0, z1, t)
    return new Exit(end, quad, side, between(s0, s1, t), z, rest, null)
  }

  // The corners of the edges that are left, from where the left edge of an end leaves them to where the right one
  // does: [[x, y, height]].
  lip (l, r, quads) {
    // of an arm's side the corners between two places along it, from the nearer to the farther one
    // (an edge that is still over it where its line ends has left it nowhere)
    const along = ({ quad: { arm }, side }, from, to) => quads.filter(quad => quad.arm === arm && quad.s1 > from + LEAST_M && quad.s1 < to - LEAST_M).map(({ corners, z1 }) => (side === 'l' ? [corners[2], corners[3], z1] : [corners[4], corners[5], z1]))
    const start = ({ quad: { arm }, side }) => { const { corners, z0 } = quads.find(quad => quad.arm === arm); return side === 'l' ? [corners[0], corners[1], z0] : [corners[6], corners[7], z0] }
    if (l.quad && r.face) return [...along(l, 0, l.u).reverse(), start(l)]
    if (l.face && r.quad) return [start(r), ...along(r, 0, r.u)]
    if (!l.quad || !r.quad) return l.quad ? along(l, l.u, Infinity) : r.quad ? along(r, r.u, Infinity).reverse() : []
    if (l.quad.arm === r.quad.arm && l.side === r.side) return l.u < r.u ? along(l, l.u, r.u) : along(l, r.u, l.u).reverse()
    // where one is wider than the other there are two corners at the point, at either end of its face
    const a = start(l)
    const b = start(r)
    return [...along(l, 0, l.u).reverse(), a, ...(Math.hypot(a[0] - b[0], a[1] - b[1]) > LEAST_M ? [b] : []), ...along(r, 0, r.u)]
  }

  // A deck cut far more slanted than it is wide follows the edge it meets, from its nearer corner to the farther
  // one, and its cross-sections stay square to its way. What lies between a bent edge and a shorter cut is
  // filled.
  follow (cut, found, arm) {
    const [[l, r]] = found
    const far = l.leaves > r.leaves ? 0 : 1
    const borders = Math.abs(l.leaves - r.leaves) > SLANTS * l.w ? found.map(ends => this.border(ends, far, cut)) : []
    if (borders.length && borders.every(border => border.length > 1)) {
      const name = far ? 'sr' : 'sl'
      cut.looks = cut.looks.map((look, n) => ({ ...look, border: borders[n], [name]: Math.min(found[n][far].s, borders[n].at(-1)[0]) }))
      // where the line has no room for all of it, it goes on over what it has not left yet
      const end = cut.looks[0][name]
      const stops = [...borders[0].slice(1).map(([s]) => s).filter(s => s < end - LEAST_M), end]
      // where the edge ends before it is left, the way has its whole width at once
      if (!l.quad || !r.quad) stops.push(end + LEAST_M)
      Object.assign(cut, { stops, clear: stops.at(-1), guard: false, slant: false, far: 'lr'[far] })
    } else if (borders.length) {
      // there is no edge to follow: it is cut as far as an end may be slanted, and lies over the rest
      const end = Math.min(l.leaves, r.leaves) + SLANTS * l.w
      cut.looks = cut.looks.map((look, n) => ({ ...look, [far ? 'r' : 'l']: found[n][far].way.edge(far ? -found[n][far].w : found[n][far].w, end), [far ? 'sr' : 'sl']: end }))
      cut.clear = Math.min(cut.clear, end + GUARD_M)
      cut.heights[far] = this.top(arm, l.way, ...l.way.find(end)) - this.sunk(arm)
    } else if (l.bent && l.leaves === l.s && r.leaves === r.s && found.every(([{ lip }]) => lip.length === l.lip.length)) {
      found.forEach(([{ lip }], n) => { cut.looks[n].lip = lip })
      cut.lip = l.lip.map(([, , z]) => z)
    }
  }

  // The edge that an end follows, from its nearer corner on: [[s, x, y, height]], s metres along its own line.
  border (ends, far, cut) {
    const corner = k => [ends[k].leaves, ...ends[k].way.edge(k ? -ends[k].w : ends[k].w, ends[k].leaves), cut.heights[k]]
    const out = [corner(1 - far)]
    for (const [x, y, z] of far ? ends[0].lip : [...ends[0].lip].reverse()) {
      const s = ends[0].way.beside(x, y)
      // of two corners in one place along the line, a wide way's and a narrower one's that begins there, the farther counts
      const on = s - out.at(-1)[0]
      if (on <= LEAST_M) {
        if (on >= -LEAST_M && out.length > 1) out[out.length - 1] = [out.at(-1)[0], x, y, z]
        continue
      }
      if (s > ends[far].leaves - LEAST_M && ends[far].quad) break
      out.push([s, x, y, z])
      if (s > ends[far].leaves) break
    }
    if (ends[far].quad) out.push(corner(far))
    return out
  }

  // The parapets of what goes on are left out where another way comes in between its corners l and r.
  opening (l, r, mouths) {
    const put = ({ quad, side }, from, to) => mouths.push({ m: quad.arm.m, dir: quad.arm.dir, side, from, to })
    if (l.quad && r.quad && l.quad.arm === r.quad.arm && l.side === r.side) return put(l, Math.min(l.u, r.u), Math.max(l.u, r.u))
    if (l.quad && r.quad) for (const end of [l, r]) put(end, 0, end.u)
    else if (l.quad || r.quad) {
      // the other edge is still over one of them where its line ends or parts from it
      const [one, other] = l.quad ? [l, r] : [r, l]
      if (other.over !== one.quad.arm) put(one, 0, one.u)
      else put(one, Math.min(one.u, other.u), Math.max(one.u, other.u))
    }
  }
}

const NO_DECK = [false, false]
const PARTS = [0.1, 0.25, 0.5, 0.75]

// Whether the deck goes on beyond the left and the right edge of an edge of a line (road-room.js `joined`), as one goes along
// it in the direction `dir`.
const beyond = ({ joined }, dir) => [(joined & (dir > 0 ? 5 : 10)) > 0, (joined & (dir > 0 ? 10 : 5)) > 0]

// `role` of the member m, of those ways that end at the others at its point.
const roleAmong = (sides, m) => sides.reduce((role, arm) => (arm.m === m ? role | (arm.dir > 0 ? 1 : 2) | (!arm.does && !arm.t && arm.mode !== 'ground' && arm.style.group === 'road' ? 4 : 0) : role), 0)

/**
 * The cuts of the ends on the ground, one at a time as the ribbons are laid. Nearly half of all ends of a city
 * are cut, and most of them in one of two plain ways: two ends as wide as each other go on into one another
 * in a slight turn, or one end meets a straight way before its next vertex. Those are worked out here in numbers
 * and kept as such, the rest by `joints` (a Joints for what lies on the ground, of three looks of roads.js). `leans`: on terrain, where a
 * square end is told what its corners lie by; `reached`: how far the surfaces of the junctions reach (junctions.js `openingsOf`).
 */
export class GroundCuts {
  constructor (joints, leans = false, reached = null) {
    const { layer, table, looks } = joints
    joints.reached = reached
    Object.assign(this, { joints, layer, table, looks, leans })
    this.done = new Uint8Array(table.starts.length)
    // of a member along its line and against it: 0 no cut, -1 one of `joints`, or where its numbers begin, and 1
    this.where = new Int32Array(2 * table.vertices.length)
    this.numbers = new Grow(Float64Array)
    this.widths = [] // half the widths by class and whether it is one way, of lines that state none
    this.styles = []
    this.ways = Array.from({ length: 3 }, () => new GroundWay())
    // of an end at hand: its line in each look, the line of one that goes on, and what those cover
    this.owns = [new Way(), new Way(), new Way()]
    this.line = new Way()
    this.quads = []
    this.pool = []
    this.turns = Array.from({ length: 3 }, () => ({ w: [0.5, 0.5], apart: 0.5, scale: 0.5, sharp: false, back: null, a: null, b: null, wide: null }))
  }

  /** Gives back its lists, the numbers of all cuts among them; it must not be used again. */
  letGo () { free(this.done, this.where, this.numbers.list) }

  /** As `Joints.cut`; it is asked for once. */
  cut (v, dir) {
    const { joints, table: { starts } } = this
    const m = joints.members[v] - 1
    if (m < 0) return null
    const k = joints.pointOf[m]
    const n = 2 * m + (dir > 0 ? 0 : 1)
    if (!this.done[k]) {
      this.done[k] = 1
      if (joints.joined(k)) {
        const from = this.numbers.length
        if (!this.plain(k)) {
          this.numbers.length = from
          for (let i = 2 * starts[k]; i < 2 * starts[k + 1]; i++) {
            this.where[i] = 0
            joints.ends.delete(i)
          }
          joints.cutAt(k)
          for (let i = 2 * starts[k]; i < 2 * starts[k + 1]; i++) if (joints.ends.has(i)) this.where[i] = -1
        }
      }
    }
    const at = this.where[n]
    if (!at && this.leans && this.table.does[m]) return this.leansOn(k, n)
    if (at < 0) {
      const cut = joints.ends.get(n)
      joints.ends.delete(n)
      return cut
    }
    return at ? this.told(at - 1) : null
  }

  // Of an end that begins square under the ways that go on, on terrain: { rests, hold }, the places on these that its two corners lie by,
  // as those of a cut end, and how far along it these reach; null of one that goes on itself.
  leansOn (k, n) {
    const { chosen } = this.table
    const one = chosen[2 * k]
    const two = chosen[2 * k + 1]
    if (one < 0 || n === one || n === two) return null
    const [a, b, arm] = this.ways
    if (!this.read(arm, n) || !this.read(a, one) || (two >= 0 && !this.read(b, two))) return null
    const { x, y, dx, dy, w2: w } = arm
    const beside = side => {
      const ox = -side * dy
      const oy = side * dx
      let by = a
      let s = ox * a.dx + oy * a.dy
      if (!(s > 0) && two >= 0) {
        by = b
        s = ox * b.dx + oy * b.dy
      }
      return s > 0 ? [x + Math.min(s, by.long) * by.dx, y + Math.min(s, by.long) * by.dy] : [x, y]
    }
    return { rests: [beside(w), beside(-w)], hold: Math.min(FLARE_M, a.w2 / Math.max(0.35, Math.abs(dx * a.dy - dy * a.dx))) }
  }

  // A cut from its numbers: how it is made, from, clear, the places its two corners rest on, and the corners of each look.
  told (at) {
    const { list } = this.numbers
    const how = list[at]
    const pair = i => [list[at + i], list[at + i + 1]]
    const corners = how & 32
      ? n => ({ l: pair(7 + 8 * n), r: pair(9 + 8 * n), nl: pair(11 + 8 * n), nr: pair(13 + 8 * n) })
      : n => ({ l: pair(7 + 4 * n), r: pair(9 + 4 * n) })
    const rests = how & 16 ? [pair(3), pair(5)] : null
    const first = corners(0)
    let n = 1
    return { looks: [first, how & 1 ? corners(n++) : first, how & 2 ? corners(n++) : first], from: list[at + 1], clear: list[at + 2], keep: false, guard: (how & 4) > 0, slant: (how & 8) > 0, heights: null, rest: rests && middle(...rests), rests, cover: null }
  }

  // Reads the way out of a point that is the number n of the table (2 m along the line of the member m, 2 m + 1
  // against it); whether it lies on the ground.
  read (way, n) {
    const { layer, table, joints: { unit }, looks } = this
    const m = n >> 1
    const f = table.features[m]
    const { columns, x, y, vertexOffsets, partOffsets } = layer
    const v = table.vertices[m]
    const t = table.along[m]
    const dir = n & 1 ? -1 : 1
    const e = dir > 0 || t ? v : v - 1
    const code = columns.class ? columns.class[f] : 0
    const oneway = columns.oneway && columns.oneway[f] ? 1 : 0
    const style = this.styles[code] ??= segmentStyle(layer.kind[f], code)
    way.n = n
    way.f = f
    way.v = v
    way.t = t
    way.e = e
    way.does = table.does[m]
    way.rank = style.rank
    way.light = style.light
    way.clear = 0
    let state = PLAIN_EDGE
    way.ground = true
    if (lengthOf(columns.spans, f) || lengthOf(columns.zs, f) || layer.joined?.has(f)) {
      const { edges, heights, v0 } = this.joints.facts(f)
      state = edges[e - v0]
      way.ground = modeOf(heights[e - v0], heights[e + 1 - v0]) === 'ground'
    }
    way.order = state.order
    if (state === PLAIN_EDGE) {
      const known = this.widths[2 * code + oneway] ??= looks.map(look => look.half(style, PLAIN_EDGE, Boolean(oneway), f, 0))
      way.w0 = known[0]
      way.w1 = known[1]
      way.w2 = known[2]
    } else {
      const { v0, edges } = this.joints.facts(f)
      way.w0 = looks[0].half(style, edges[e - v0], Boolean(oneway), f, e - v0)
      way.w1 = looks[1].half(style, edges[e - v0], Boolean(oneway), f, e - v0)
      way.w2 = looks[2].half(style, edges[e - v0], Boolean(oneway), f, e - v0)
    }
    way.same = Math.abs(way.w1 - way.w0) < 1e-6 && Math.abs(way.w2 - way.w0) < 1e-6
    // where it begins and the direction it leaves in, in the first look
    let px = x[v] * unit
    let py = y[v] * unit
    if (t) {
      px = between(px, x[v + 1] * unit, t)
      py = between(py, y[v + 1] * unit, t)
    }
    way.x = px
    way.y = py
    way.dx = 1
    way.dy = 0
    way.long = 0
    const last = dir > 0 ? vertexOffsets[table.parts[m] + 1] - 1 : vertexOffsets[table.parts[m]]
    for (let to = dir > 0 ? v + 1 : t ? v : v - 1; ; to += dir) {
      const dx = x[to] * unit - px
      const dy = y[to] * unit - py
      const long = Math.hypot(dx, dy)
      if (long > 0) {
        way.dx = dx / long
        way.dy = dy / long
        way.long = long
        break
      }
      if (to === last) break
    }
    return way.ground
  }

  // Works out the cuts of a point; whether that could be done here.
  plain (k) {
    const { starts, chosen, roles, square, does } = this.table
    const { ways } = this
    const a = ways[0]
    const b = ways[1]
    const arm = ways[2]
    const one = chosen[2 * k]
    const two = chosen[2 * k + 1]
    if (one < 0) return true
    const ends = two >= 0 && does[one >> 1] > 0
    let sides = false
    for (let m = starts[k]; m < starts[k + 1]; m++) if (roles[m] & 3) sides = true
    if (!ends && !sides) return true
    if (!this.read(a, one) || (two >= 0 && !this.read(b, two))) return false
    if (ends && !this.evenly(a, b) && !this.joints.paved(k, wayOut(one), wayOut(two)) && !this.halved(a, b)) return false
    if (!sides) return true
    for (let m = starts[k]; m < starts[k + 1]; m++) {
      for (let n = 2 * m; n < 2 * m + 2; n++) {
        if (!(roles[m] & (n & 1 ? 2 : 1)) || square[n] || !does[m] || !this.read(arm, n)) continue
        if (two >= 0 && arm.same && lies(arm, a) && lies(arm, b)) continue
        if ((two < 0 || !this.meets(arm, a, b)) && !this.crosses(arm, a, two < 0 ? null : b)) this.leaves(n, one, two)
      }
    }
    return true
  }

  // An end cut as `Joints.meeting` does it where it leaves one or two that go on on the ground: whatever turns they
  // take, but each as wide all along; false where they are not.
  crosses (arm, a, b) {
    const { where, numbers } = this
    const room = this.room(arm)
    if (room < 0) return false
    if (!room) return true
    const plain = arm.same && a.same && (!b || b.same)
    const second = !plain && (other(arm.w1, arm.w0, a.w1, a.w0) || Boolean(b && Math.abs(b.w1 - b.w0) > 1e-6))
    const third = !plain && (other(arm.w2, arm.w0, a.w2, a.w0) || Boolean(b && Math.abs(b.w2 - b.w0) > 1e-6))
    const slant = Math.max(0.12, Math.min(Math.abs(arm.dx * a.dy - arm.dy * a.dx), b ? Math.abs(arm.dx * b.dy - arm.dy * b.dx) : Infinity))
    let left = Infinity
    let right = Infinity
    let rest = null
    for (let n = 0; n < 3; n++) {
      if ((n === 1 && !second) || (n === 2 && !third)) continue
      const ends = this.sight(arm, a, b, n, room, slant)
      if (ends === null) return true
      if (!ends) return false
      const [l, r] = ends
      left = Math.min(left, l.s)
      right = Math.min(right, r.s)
      if (n || !(l.rest || r.rest)) continue
      rest = [...(l.rest ?? r.rest), ...(r.rest ?? l.rest)]
    }
    // what lies on the ground may reach in farther: as far in every look, and not cut too slanted
    const long = SLANTS * arm.w0
    const most = Math.max(0, room - 2 * GUARD_M)
    let sl = Math.min(most, left, right + long)
    let sr = Math.min(most, right, left + long)
    if (Math.max(sl, sr) + GUARD_M > arm.long) {
      this.follow(arm, room, this.line)
      for (let n = 0; n < 3; n++) {
        const bend = bendIn(this.line, sl, sr, Math.min(Math.max(0, sl, sr) + GUARD_M, room))
        if (bend === Infinity) break
        sl = Math.min(sl, Math.max(0, bend - 2 * GUARD_M))
        sr = Math.min(sr, Math.max(0, bend - 2 * GUARD_M))
      }
    }
    const slanted = Math.abs(sl - sr) > 0.4
    const clear = Math.min(Math.max(0, sl, sr) + (slanted ? GUARD_M : 0.05), room)
    const from = Math.max(0, Math.min((sl + sr) / 2, clear - 0.02))
    const at = numbers.more(7)
    numbers.list[at] = (second ? 1 : 0) + (third ? 2 : 0) + (slanted && clear > from + 0.05 ? 4 : 0) + (slanted ? 8 : 0) + (rest ? 16 : 0)
    numbers.list[at + 1] = from
    numbers.list[at + 2] = clear
    for (let k = 0; k < 4; k++) numbers.list[at + 3 + k] = rest ? rest[k] : 0
    for (let n = 0; n < 3; n++) {
      if ((n === 1 && !second) || (n === 2 && !third)) continue
      const own = this.owns[n]
      const w = n === 0 ? arm.w0 : n === 1 ? arm.w1 : arm.w2
      const to = numbers.more(4)
      own.reach(w, sl)
      numbers.list[to] = own.ex
      numbers.list[to + 1] = own.ey
      own.reach(-w, sr)
      numbers.list[to + 2] = own.ex
      numbers.list[to + 3] = own.ey
    }
    where[arm.n] = at + 1
    return true
  }

  // Where the two edges of the end leave the others in the look n (`Joints.leaving`): [l, r], null where they do not
  // lie on them, false where it is not told here.
  sight (arm, a, b, n, room, slant) {
    const { joints } = this
    const w = n === 0 ? arm.w0 : n === 1 ? arm.w1 : arm.w2
    const wa = n === 0 ? a.w0 : n === 1 ? a.w1 : a.w2
    const wb = !b ? 0 : n === 0 ? b.w0 : n === 1 ? b.w1 : b.w2
    const wide = b ? Math.max(wa, wb) : wa
    const reach = Math.min(FAR_M.ground, 3 + (wide + w) / slant + w)
    const quads = this.quads
    quads.length = 0
    if (!this.pieces(a, b, n, wa, reach) || (b && !this.pieces(b, a, n, wb, reach))) return false
    const own = this.owns[n]
    this.follow(arm, Math.min(room, reach), own)
    if (own.length < 2 || !quads.length) return null
    own.offsets()
    const l = joints.exit(own, w, quads, wide)
    const r = l && joints.exit(own, -w, quads, wide)
    if (!r) return null
    // it is cut no farther than its middle asks for, which may be open between two ways its edges lie on
    if (Math.max(l.s, r.s) > SLANTS * w) {
      const middle = joints.exit(own, 0, quads, wide)
      const least = (middle ? Math.max(0, middle.s) : 0) + SLANTS * w
      l.s = Math.min(l.s, least)
      r.s = Math.min(r.s, least)
    }
    // nor anywhere between its corners farther than it is covered there
    if (Math.abs(l.s - r.s) > w) {
      const [near, far, side] = l.s < r.s ? [l, r, -1] : [r, l, 1]
      for (const part of PARTS) {
        const covered = Math.max(0, joints.exit(own, side * w * (2 * part - 1), quads, wide)?.s ?? 0)
        const least = Math.max(0, near.s)
        if (least + part * (far.s - least) > covered) far.s = Math.max(least, least + (covered - least) / part)
      }
    }
    // how far the edge it ends on bends away from the straight line between the corners
    const bent = l.quad && r.quad && l.s <= room && r.s <= room ? this.bend(own, w, l, r) : 0
    for (const end of [l, r]) {
      const leaves = end.s
      if (end.quad) {
        const { corners: c, s0, s1 } = end.quad
        end.s -= (UNDER_M + bent) / Math.max(0.35, Math.abs(arm.dx * ((c[3] - c[1]) / (s1 - s0)) - arm.dy * ((c[2] - c[0]) / (s1 - s0))))
      }
      end.s = Math.min(room, end.s)
      // an edge that would meet the other's only far behind the point ends square there; nor does it reach in under the
      // other so far that it comes out behind it
      end.s = leaves < -BEHIND * w ? 0 : Math.max(end.s, -BEHIND * w)
    }
    return [l, r]
  }

  // The most that the corners of the edges between the two ends of an end (`Joints.lip`) lie off the line from the one to the
  // other.
  bend (own, w, l, r) {
    own.reach(w, l.s)
    const ax = own.ex
    const ay = own.ey
    own.reach(-w, r.s)
    const bx = own.ex
    const by = own.ey
    const long = Math.hypot(bx - ax, by - ay) || 1
    let bent = 0
    const see = (x, y) => { bent = Math.max(bent, ((by - ay) * (x - ax) - (bx - ax) * (y - ay)) / long) }
    // an arm's corners between two places along it
    const along = ({ quad: { arm }, side }, from, to) => {
      for (const { arm: whose, s1, corners: c } of this.quads) {
        if (whose !== arm) continue
        if (s1 > from + LEAST_M && s1 < to - LEAST_M) see(side === 'l' ? c[2] : c[4], side === 'l' ? c[3] : c[5])
      }
    }
    if (l.quad.arm === r.quad.arm && l.side === r.side) along(l, Math.min(l.u, r.u), Math.max(l.u, r.u))
    else {
      along(l, 0, l.u)
      along(r, 0, r.u)
      // and those they begin with, which may be one
      const [one, two] = [l, r].map(({ quad: { arm }, side }) => {
        const { corners: c } = this.quads.find(quad => quad.arm === arm)
        return side === 'l' ? [c[0], c[1]] : [c[6], c[7]]
      })
      see(...one)
      if (Math.hypot(one[0] - two[0], one[1] - two[1]) > LEAST_M) see(...two)
    }
    return bent
  }

  // What a way that goes on covers (`Joints.quads`), into `quads`; whether it is as wide all along.
  pieces (way, other, n, w, reach) {
    const { joints, table: { does }, quads, line } = this
    const { edges, v0 } = this.known(way.f)
    this.follow(way, reach, line)
    // up to where an end that is cut there may take it away, or the line rises from the ground (`Joints.sure`)
    let sure = reach
    const { heights } = this.known(way.f)
    if (heights && way.ground) for (let i = 1; i + 1 < line.length; i++) if (modeOf(heights[line.e[i] - v0], heights[line.e[i] + 1 - v0]) !== 'ground') { sure = Math.min(sure, line.s[i]); break }
    for (let i = 1; i < line.length; i++) {
      const m = line.v[i] < 0 ? -1 : joints.members[line.v[i]] - 1
      if (m < 0 || !(joints.role(m) & 3) || !does[m]) continue
      sure = Math.min(sure, 0.55 * line.s[i])
      break
    }
    if (sure !== reach) this.follow(way, sure, line)
    if (line.length < 2) return true
    const { x, y, s, e, ox, oy } = line
    if (edges) {
      const { width } = edges[way.e - v0]
      for (let i = 0; i + 1 < line.length; i++) {
        if (edges[e[i] - v0].width !== width) return false
      }
    }
    line.offsets(other && !way.does ? other : null)
    // its own end may be cut, and begin wider: that is a piece of its own
    const { list } = this.numbers
    const cut = this.where[way.n] - 1
    const how = cut < 0 ? 0 : list[cut]
    const wider = (how & 32) > 0
    const corner = cut + 7 + (wider ? 8 : 4) * (n === 0 ? 0 : n === 1 ? how & 1 : how & 2 ? 1 + (how & 1) : 0)
    const clear = wider ? list[cut + 2] : Infinity
    let flare = -1
    if (clear < line.long) {
      line.seek(clear)
      flare = line.at
    }
    for (let i = Math.max(0, flare); i + 1 < line.length; i++) {
      let quad = this.quad()
      let c = quad.corners
      c[0] = x[i] + w * ox[i]
      c[1] = y[i] + w * oy[i]
      c[2] = x[i + 1] + w * ox[i + 1]
      c[3] = y[i + 1] + w * oy[i + 1]
      c[4] = x[i + 1] - w * ox[i + 1]
      c[5] = y[i + 1] - w * oy[i + 1]
      c[6] = x[i] - w * ox[i]
      c[7] = y[i] - w * oy[i]
      if (!i && cut >= 0) {
        const k = corner + (wider ? 4 : 0)
        c[0] = list[k]
        c[1] = list[k + 1]
        c[6] = list[k + 2]
        c[7] = list[k + 3]
      }
      let from = s[i]
      if (i === flare) {
        const t = line.share
        const rest = quad.corners
        const lx = between(rest[0], rest[2], t)
        const ly = between(rest[1], rest[3], t)
        const rx = between(rest[6], rest[4], t)
        const ry = between(rest[7], rest[5], t)
        const ax = rest[2]
        const ay = rest[3]
        const bx = rest[4]
        const by = rest[5]
        c[0] = list[corner]
        c[1] = list[corner + 1]
        c[2] = lx
        c[3] = ly
        c[4] = rx
        c[5] = ry
        c[6] = list[corner + 2]
        c[7] = list[corner + 3]
        quads.push(quad.set(way, 0, clear, 0, 0))
        quad = this.quad()
        c = quad.corners
        c[0] = lx
        c[1] = ly
        c[2] = ax
        c[3] = ay
        c[4] = bx
        c[5] = by
        c[6] = rx
        c[7] = ry
        from = clear
      }
      if (sure < reach && s[i + 1] > sure) {
        const t = (sure - from) / (s[i + 1] - from)
        c[2] = between(c[0], c[2], t)
        c[3] = between(c[1], c[3], t)
        c[4] = between(c[6], c[4], t)
        c[5] = between(c[7], c[5], t)
        if (t > 0) quads.push(quad.set(way, from, sure, 0, 0))
        break
      }
      quads.push(quad.set(way, from, s[i + 1], 0, 0))
    }
    return true
  }

  quad () { return (this.pool[this.quads.length] ??= new Quad()) }

  // A way out of a point as far as `reach` (`Joints.walk`), its vertices and edges by their numbers in the layer.
  follow (way, reach, into) {
    const { layer: { x: xs, y: ys, vertexOffsets }, table: { parts }, joints: { unit } } = this
    const { edges, v0 } = this.known(way.f)
    const p = parts[way.n >> 1]
    const dir = way.n & 1 ? -1 : 1
    const least = vertexOffsets[p]
    const most = vertexOffsets[p + 1] - 1
    into.length = 0
    let { x, y } = way
    into.push(x, y, 0, way.t ? -1 : way.v, way.e)
    let s = 0
    for (let v = dir > 0 ? way.v + 1 : way.t ? way.v : way.v - 1, e = way.e; v >= least && v <= most && s <= reach; v += dir, e += dir) {
      if (edges && e !== way.e && (edges[e - v0].tunnel || edges[e - v0].enclosed)) break
      const px = xs[v] * unit
      const py = ys[v] * unit
      const long = Math.hypot(px - x, py - y)
      if (long > 0) into.push(px, py, s += long, v, e + dir)
      else {
        into.v[into.length - 1] = v
        into.e[into.length - 1] = e + dir
      }
      x = px
      y = py
    }
  }

  // The end n, cut by `Joints` where it leaves the ways one and two (or one alone, two -1), which are cut already.
  leaves (n, one, two) {
    const { joints, table: { vertices }, where } = this
    const wayOf = n => {
      const arm = joints.arm(n >> 1, n & 1 ? -1 : 1)
      if (where[n] > 0) arm.cut = this.told(where[n] - 1)
      return arm
    }
    const main = two < 0 ? [wayOf(one)] : [wayOf(one), wayOf(two)]
    const arm = wayOf(n)
    const cut = joints.under(arm, main) ?? joints.meeting(arm, main, NO_MOUTHS)
    if (!cut) return
    joints.ends.set(n, cut)
    where[n] = -1
  }

  // `even`
  evenly (a, b) { return a.same && b.same && Math.abs(a.w0 - b.w0) <= LEAST_M && a.dx * b.dx + a.dy * b.dy < 0 && a.w0 * Math.abs(a.dx * b.dy - a.dy * b.dx) < EVEN_M }

  // Two ends that go on into one another as `Joints.halved` cuts them; false of the few that go round a sharp turn, which it does itself.
  halved (a, b) {
    const { numbers } = this
    const plain = a.same && b.same
    if (a.light === b.light && goesRound(-a.dx, -a.dy, b.dx, b.dy, [[a.w0, b.w0], [a.w1, b.w1], [a.w2, b.w2]])) return false
    // most are of one width in all looks, and turn a little
    if (plain && Math.abs(a.w0 - b.w0) <= LEAST_M) {
      miter(-a.dx, -a.dy, b.dx, b.dy)
      const mx = MITER[0]
      const my = MITER[1]
      if (Math.hypot(mx, my) <= SLANT) {
        const x = (a.x + b.x) / 2
        const y = (a.y + b.y) / 2
        const w = a.w0
        const at = numbers.more(22)
        const { list } = numbers
        list.fill(0, at, at + 22) // a point that was given up may have left some there
        list[at + 7] = list[at + 20] = x - w * mx
        list[at + 8] = list[at + 21] = y - w * my
        list[at + 9] = list[at + 18] = x + w * mx
        list[at + 10] = list[at + 19] = y + w * my
        this.where[a.n] = at + 1
        this.where[b.n] = at + 12
        return true
      }
    }
    // a look that has both as the first has them shares its corners
    const second = !plain && other(a.w1, a.w0, b.w1, b.w0)
    const third = !plain && other(a.w2, a.w0, b.w2, b.w0)
    const [first, one, two] = this.turns
    this.turn(first, a, b, a.w0, b.w0)
    if (second) this.turn(one, a, b, a.w1, b.w1)
    if (third) this.turn(two, a, b, a.w2, b.w2)
    const flares = a.light === b.light && Math.abs(a.w0 - b.w0) <= DROP_M
    let most = first.apart
    let sharp = first.sharp
    if (second) [most, sharp] = [Math.max(most, one.apart), sharp || one.sharp]
    if (third) [most, sharp] = [Math.max(most, two.apart), sharp || two.sharp]
    // the most of two ends alike are cut across, as if they were one line
    const alike = plain && first.scale <= SLANT && Math.abs(a.w0 - b.w0) <= LEAST_M
    for (let k = 0; k < 2; k++) {
      const way = k ? b : a
      let flared = false
      let slant = false
      let clear = 0
      if (!alike) {
        let more = first.w[1 - k] - first.w[k]
        if (second) more = Math.max(more, one.w[1 - k] - one.w[k])
        if (third) more = Math.max(more, two.w[1 - k] - two.w[k])
        flared = flares && more > LEAST_M && !sharp
        // where the end is cut slanted or wider than its way, a cross-section stands behind the cut
        const back = [behindOf(first, k, flared), second ? behindOf(one, k, flared) : -Infinity, third ? behindOf(two, k, flared) : -Infinity]
        slant = first.back ? Math.max(...back) > 0.4 : first.scale > SLANT
        let behind = 0
        for (let n = 0; n < 3; n++) {
          if ((n === 1 && !second) || (n === 2 && !third)) continue
          const { w } = this.turns[n]
          behind = Math.max(n ? behind : -Infinity, (flared ? taper(w[1 - k] - w[k]) : 0) + (slant ? back[n] + GUARD_M : 0))
        }
        // each comes over to it by a metre in ten
        const over = Math.max(behind, 10 * most)
        if (over > LEAST_M) {
          const room = this.room(way)
          if (room < 0) return false
          clear = Math.min(over, room)
          if (clear > way.long) {
            this.follow(way, clear, this.line)
            clear = Math.max(slant ? Math.min(clear, Math.max(...back) + GUARD_M) : 0, Math.min(clear, bendIn(this.line, 0, 0, clear)))
          }
        }
      }
      const at = numbers.more(7)
      const { list } = numbers
      list.fill(0, at, at + 7)
      list[at] = (second ? 1 : 0) + (third ? 2 : 0) + (clear > 0 ? 4 : 0) + (slant ? 8 : 0) + (flared ? 32 : 0)
      list[at + 2] = clear
      for (let n = 0; n < 3; n++) {
        if (n === 0 || (n === 1 && second) || (n === 2 && third)) {
          const turn = this.turns[n]
          const mine = k && !alike ? turn.b : turn.a
          if (flared) this.corners(turn.wide, k)
          this.corners(mine, k)
        }
      }
      this.where[way.n] = at + 1
      way.clear = clear
    }
    return true
  }

  // the left of the way from the one to the other is the right of the first as one sees it from the point
  corners ([l, r], k) {
    const to = this.numbers.more(4)
    const { list } = this.numbers
    ;[list[to], list[to + 1]] = k ? l : r
    ;[list[to + 2], list[to + 3]] = k ? r : l
  }

  // How two such ends, p and q, wa and wb wide from their middles in a look, are cut in it.
  turn (out, p, q, wa, wb) {
    const x = (p.x + q.x) / 2
    const y = (p.y + q.y) / 2
    miter(-p.dx, -p.dy, q.dx, q.dy) // to the left of the way from the one to the other
    // half the way between the two, of which one may begin within an edge
    out.apart = Math.hypot(p.x - q.x, p.y - q.y) / 2
    out.w[0] = wa
    out.w[1] = wb
    if (Math.abs(wa - wb) > LEAST_M) {
      const { scale, sharp, back, a, b, wide } = unequal(x, y, [-p.dx, -p.dy], [q.dx, q.dy], wa, wb)
      Object.assign(out, { scale, sharp, back, a, b, wide })
      return
    }
    out.scale = Math.hypot(...MITER)
    out.sharp = false
    out.back = null
    out.a = corners(x, y, wa)
    out.b = corners(x, y, wb)
    out.wide = wa > wb ? out.a : out.b
  }

  // An end that meets two that go on, as `Joints.under` cuts it.
  meets (arm, a, b) {
    if (a.dx * b.dx + a.dy * b.dy > -0.5 || a.clear || b.clear || Math.abs(a.w0 - b.w0) > LEAST_M) return false
    const room = this.room(arm)
    if (room < 2 * GUARD_M) return false
    const same = arm.same && a.same && b.same
    let left = Infinity // how far each edge reaches in the look where it is least
    let right = Infinity
    const rest = RESTS
    for (let n = 0; n < (same ? 1 : 3); n++) {
      const w = n === 0 ? arm.w0 : n === 1 ? arm.w1 : arm.w2
      const wide = n === 0 ? a.w0 : n === 1 ? a.w1 : a.w2
      if (n && Math.abs(wide - (n === 1 ? b.w1 : b.w2)) > LEAST_M) return false
      for (let k = 0; k < 2; k++) {
        const side = k ? -w : w
        let by = a
        let s = across(arm, a, side, wide)
        let u = ACROSS.u
        let sine = ACROSS.sine
        if (u < 0) {
          const other = across(arm, b, side, wide)
          // beside the corner between the two the nearer one
          if (!(ACROSS.u < 0 && s < other)) {
            by = b
            s = other
            u = ACROSS.u
            sine = ACROSS.sine
          }
        }
        if (!(s < arm.long - 0.5 * w - 0.5) || u > by.long) return false
        const reach = Math.min(room - 2 * GUARD_M, s - UNDER_M / sine)
        if (k) right = Math.min(right, reach)
        else left = Math.min(left, reach)
        if (n) continue
        rest[2 * k] = by.x + u * by.dx
        rest[2 * k + 1] = by.y + u * by.dy
      }
    }
    const least = -BEHIND * arm.w0
    const sl = Math.max(Math.min(left, right + SLANTS * arm.w0), least)
    const sr = Math.max(Math.min(right, left + SLANTS * arm.w0), least)
    const slant = Math.abs(sl - sr) > 0.4
    const clear = Math.min(Math.max(0, sl, sr) + (slant ? GUARD_M : 0.05), room)
    const from = Math.max(0, Math.min((sl + sr) / 2, clear - 0.02))
    const { numbers } = this
    const at = numbers.more(same ? 11 : 19)
    const { list } = numbers
    list[at] = (same ? 0 : 3) + (slant && clear > from + 0.05 ? 4 : 0) + (slant ? 8 : 0) + 16
    list[at + 1] = from
    list[at + 2] = clear
    for (let k = 0; k < 4; k++) list[at + 3 + k] = rest[k]
    const { x, y, dx, dy } = arm
    for (let n = 0, to = at + 7; n < (same ? 1 : 3); n++, to += 4) {
      const w = n === 0 ? arm.w0 : n === 1 ? arm.w1 : arm.w2
      list[to] = x - w * dy + sl * dx
      list[to + 1] = y + w * dx + sl * dy
      list[to + 2] = x + w * dy + sr * dx
      list[to + 3] = y - w * dx + sr * dy
    }
    this.where[arm.n] = at + 1
    return true
  }

  // How far such an end may be moved in (`Joints.room`): along the stretch it begins with.
  room (arm) {
    const { layer, joints: { members, unit } } = this
    const { x, y } = layer
    const dir = arm.n & 1 ? -1 : 1
    const p = this.table.parts[arm.n >> 1]
    const end = dir > 0 ? layer.vertexOffsets[p + 1] - 1 : layer.vertexOffsets[p]
    const { edges, heights, v0 } = this.known(arm.f)
    const state = edges ? edges[arm.e - v0] : null
    let s = 0
    let px = arm.x
    let py = arm.y
    for (let v = arm.v, e = arm.e; ;) {
      v += dir
      const qx = x[v] * unit
      const qy = y[v] * unit
      const long = Math.hypot(qx - px, qy - py)
      if (!long) return -1 // a place that is there twice: told by `Joints`
      s += long
      px = qx
      py = qy
      e += dir
      if (v !== end && s <= FAR_M.ground) {
        if (!edges) continue
        const next = edges[e - v0]
        if (!next.tunnel && !next.enclosed) {
          if (next.width === state.width && next.bridge === state.bridge && next.joined === state.joined && modeOf(heights[e - v0], heights[e + 1 - v0]) === 'ground') continue
          return x[v + dir] === x[v] && y[v + dir] === y[v] ? -1 : 0.45 * s
        }
      }
      return (members[v] ? 0.45 : 0.9) * s
    }
  }

  // What is known of a line that has spans or heights, or nothing.
  known (f) {
    const { columns, joined } = this.layer
    return lengthOf(columns.spans, f) || lengthOf(columns.zs, f) || joined?.has(f) ? this.joints.facts(f) : NOTHING
  }
}
// The member and the direction of a way out by its number.
const wayOut = n => ({ m: n >> 1, dir: n & 1 ? -1 : 1 })

// How far behind its cut the way with the number k of a turn (`GroundCuts.turn`) has its whole width.
const behindOf = ({ w, scale, back }, k, flared) => (back ? back[k][flared ? 1 : 0] : Math.max(w[0], w[1]) * Math.sqrt(scale ** 2 - 1))
const RESTS = [0, 0, 0, 0] // the places the two corners of an end at hand rest on
const NO_MOUTHS = [] // nothing on the ground has an edge to be open
const NOTHING = { edges: null, heights: null, v0: 0 }
const other = (a, wasA, b, wasB) => Math.abs(a - wasA) > 1e-6 || Math.abs(b - wasB) > 1e-6

// A way out of a point as GroundCuts reads it: its number in the table, line, vertex, how far along the edge after it, edge,
// what it does; order and rank; half its width in the three looks and whether they are the same; where it
// begins, its direction and how far it goes on in it.
class GroundWay {
  constructor () { Object.assign(this, { n: 0, f: 0, v: 0, t: 0.5, e: 0, does: 0, order: 0, rank: 0, light: false, clear: 0.5, w0: 0.5, w1: 0.5, w2: 0.5, same: true, ground: true, x: 0.5, y: 0.5, dx: 0.5, dy: 0.5, long: 0.5 }) }
}

// `covered` by one of the ways that go on.
const lies = (arm, by) => by.same && !(by.order < arm.order || (by.order === arm.order && by.rank <= arm.rank) || arm.w0 * Math.abs(arm.dx * by.dx + arm.dy * by.dy) > by.w0 - 0.1)

// Two ends on the ground so straight and alike that they need no cut.
const even = (a, b) => a.mode === 'ground' && b.mode === 'ground' && a.same && b.same && Math.abs(a.w - b.w) <= LEAST_M && a.dx * b.dx + a.dy * b.dy < 0 && a.w * Math.abs(a.dx * b.dy - a.dy * b.dx) < EVEN_M

// Whether the square end of a strip lies under a way that is drawn after it, in every look.
function covered (arm, main) {
  const { state: { order }, style: { rank }, same, w, dx, dy } = arm
  if (!same) return false
  for (const by of main) {
    if (!by.same || by.mode !== 'ground' || by.state.order < order || (by.state.order === order && by.style.rank <= rank) || w * Math.abs(dx * by.dx + dy * by.dy) > by.w - 0.1) return false
  }
  return true
}

// Two ends of unequal width that go on into one another at (x, y), one coming along `from`, one leaving along `to`: the
// line they are cut on is slanted against the wider one by no more than the narrower one asks for, so that a
// turn neither throws a corner of the wider one far out nor takes one away. `back`: how far along its way the corners of either lie from the
// point, its own and those of the wider one; `sharp`: the way turns too much for the narrower one to widen.
function unequal (x, y, from, to, wa, wb) {
  const wide = Math.max(wa, wb)
  const narrow = Math.min(wa, wb)
  const turn = Math.atan2(from[0] * to[1] - from[1] * to[0], from[0] * to[0] + from[1] * to[1])
  const most = Math.sqrt(MITER_LIMIT ** 2 - 1)
  const reach = narrow * Math.max(-most, Math.min(most, Math.tan(turn / 2)))
  // of the line against the wider way's cross-section: only so far that the narrower one, as it comes to it, does not stand out
  // beside it, or the wider one would lose a corner that nothing else covers
  const need = Math.max(0, Math.abs(turn) - Math.acos(narrow / wide))
  const lean = Math.sign(reach) * Math.min(Math.atan(Math.abs(reach) / wide), need) * (wa > wb ? 1 : -1)
  const [dx, dy] = wa > wb ? from : to
  const nx = dx * Math.cos(lean) - dy * Math.sin(lean)
  const ny = dx * Math.sin(lean) + dy * Math.cos(lean)
  const at = w => [[x - w * ny, y + w * nx], [x + w * ny, y - w * nx]]
  const rest = Math.abs(turn) - Math.abs(lean) // between the line and the narrower way's cross-section
  const outer = at(wide / Math.cos(lean))
  const [ox, oy] = wa > wb ? to : from
  // nearly along the line the narrower one just begins, half of it on the wider one
  const inner = Math.cos(rest) < 1 / SLANTS ? [[x - narrow * oy, y + narrow * ox], [x + narrow * oy, y - narrow * ox]] : at(narrow / Math.cos(rest))
  const own = Math.cos(rest) < 1 / SLANTS ? 0 : narrow * Math.tan(rest)
  const behind = wide * Math.tan(Math.abs(lean))
  const big = [behind, behind]
  const small = [own, wide / Math.cos(lean) * Math.sin(Math.min(rest, Math.PI / 2))]
  return { w: [wa, wb], scale: 1, sharp: rest > Math.PI / 4, a: wa > wb ? outer : inner, b: wa > wb ? inner : outer, wide: outer, back: wa > wb ? [big, small] : [small, big] }
}

// How far along it the edge of an arm, `side` metres to its left, crosses that of another one, `wide` metres from its
// middle on this side; into ACROSS how far along the other, `u`, and the sine between them.
const ACROSS = { u: 0, sine: 1 }
function across (arm, by, side, wide) {
  const sine = by.dx * arm.dy - by.dy * arm.dx
  ACROSS.u = 0
  if (Math.abs(sine) < 0.2) return NaN
  const cosine = by.dx * arm.dx + by.dy * arm.dy
  const x = arm.x - by.x
  const y = arm.y - by.y
  const s = (Math.sign(sine) * wide - (by.dx * y - by.dy * x) - side * cosine) / sine
  ACROSS.u = by.dx * x + by.dy * y - side * sine + s * cosine
  ACROSS.sine = Math.abs(sine)
  return s
}

/**
 * What is decided at every point, once for all looks, from the lines as the file has them: { ...table, chosen, joined,
 * square, roles, ranks, raised }. `chosen`: who goes on, two numbers a point, 2 m of a member m along its line, 2 m + 1 against
 * it, or -1. `joined`: 0 at a point off the ground where every line stays as it is drawn by itself, because that
 * has no fault there or a joint would bring one (`better`). `square`: 1 for an end on the ground, numbered like
 * `chosen`, that already lies closed under what it meets (`gapes`). `roles`: of the members (`role`). `ranks`: which of the lines in one plane is seen
 * (thin.js `before`): by their number, but two that are joined never have the same. `raised`: the joined points off the ground. `baseOf`, `levelAt`: as for Joints, the
 * ground under every line by itself.
 */
export function withChosen (layer, unit, table, { baseOf = null, levelAt = null } = {}, who = whoGoesOn(layer, unit, table)) {
  const { chosen, roles, square, high } = who
  const joined = new Uint8Array(table.starts.length - 1).fill(1)
  const joints = new Joints(layer, unit, { ...table, chosen, roles }, STATED, { baseOf, levelAt })
  joints.strict = joints.wary = true
  const raised = new Grow(Uint32Array)
  const ranks = new Uint8Array(layer.featureCount)
  for (let f = 0; f < ranks.length; f++) ranks[f] = f % RANKS
  // off the ground
  for (let i = 0; i < high.length;) {
    const k = high[i++]
    const end = i + 1 + high[i++]
    for (const { arms, main, sides } of joints.choice(k).groups) joined[k] = arms.length > 1 && joints.better(main, sides) ? 1 : 0
    joints.chosen.delete(k)
    if (joined[k]) raised.push(k)
    i = end
  }
  partRanks(table.features, high, joined, ranks)
  joints.letGo()
  return { ...table, chosen, joined, square, roles, ranks, raised: raised.take() }
}

// Gives the lines that are joined at a point off the ground ranks of their own, over and over until none has that of another
// there: a new one for the one may be that of a third at its other end. The lines beside each other in the file mostly
// lie beside each other, so that a line in need of another rank takes that of the farthest from it.
function partRanks (features, high, joined, ranks) {
  const taken = new Int32Array(RANKS) // rank -> the line that has it, and 1
  for (let pass = 0, some = true; some && pass < 4; pass++) {
    some = false
    for (let i = 0; i < high.length;) {
      const k = high[i++]
      const end = i + 1 + high[i++]
      if (joined[k]) {
        taken.fill(0)
        for (let n = i; n < end; n++) {
          const f = features[high[n]]
          for (let next = 1; taken[ranks[f]] && taken[ranks[f]] !== f + 1 && next < 2 * RANKS; next++) {
            // 16, 8, 24, 4, 20 .. away: the bits of the number the other way round; at first only upward, since a ramp of a lower rank
            // sinks deeper under a bulge of the ground
            let far = 0
            for (let bit = 1, to = RANKS / 2; bit < RANKS; bit *= 2, to /= 2) if (next & bit) far += to
            if (next < RANKS && f % RANKS + far >= RANKS) continue
            ranks[f] = (f + far) % RANKS
            some = true
          }
          taken[ranks[f]] = f + 1
        }
      }
      i = end
    }
  }
}

// The styles by their number as `segmentStyle` gives them, and the state of an edge without spans.
const PLAIN_EDGE = { tunnel: false, bridge: false, enclosed: false, order: 0, width: 0 }

/**
 * Who goes on at every point, by the lines as the file has them (`chosen`, `roles` and `square` of
 * `withChosen`), and `high`: of every point where a way is off the ground its number, how many ways out of it
 * there are, and the member of each, round about. Some hundred thousand points, most of them of two or three
 * ways: their numbers lie in lists that are used again, not in an object each.
 */
export function whoGoesOn (layer, unit, table) {
  const { starts, vertices, along, does, features, parts } = table
  const { x, y, vertexOffsets, partOffsets, kind, columns } = layer
  const points = starts.length - 1
  const chosen = new Int32Array(2 * points).fill(-1)
  const roles = new Uint8Array(vertices.length)
  const square = new Uint8Array(2 * vertices.length)
  const high = new Grow(Uint32Array)
  let most = 0
  for (let k = 0; k < points; k++) most = Math.max(most, starts[k + 1] - starts[k])
  const list = (List = Float64Array) => new List(2 * most)
  // of the ways out of the point at hand: member, whether against its line, where it begins, its direction, how far it goes on
  // in it, half its width, the drawing order, rank, whether it is a walk, 1 above and 2 below the ground, how steep, and which
  // way it goes
  const M = list(Uint32Array)
  const B = list(Uint8Array)
  const X = list()
  const Y = list()
  const DX = list()
  const DY = list()
  const LONG = list()
  const W = list()
  const ORDER = list()
  const RANK = list()
  const LIGHT = list(Uint8Array)
  const MODE = list(Uint8Array)
  const CLIMBS = list()
  const TURN = list()
  const turns = list(Uint32Array) // the ways as they lie round about
  const styles = []
  // of the features that have heights and spans, worked out at the first point of each: by the vertex its height in metres,
  // and of the edge after it whether it is hidden, its order and its width
  const known = new Uint8Array(kind.length)
  const HIGH = new Float64Array(x.length)
  const HIDDEN = new Uint8Array(x.length)
  const LEVELS = new Float64Array(x.length)
  const WIDE = new Float64Array(x.length)
  const state = { ...PLAIN_EDGE }
  const learn = (f, v0) => {
    known[f] = 1
    if (lengthOf(columns.zs, f)) {
      const heights = vertexHeights(layer, f)
      for (let v = 0; v < heights.length; v++) HIGH[v0 + v] = heights[v]
    }
    if (!lengthOf(columns.spans, f)) return
    const edges = edgeStates(layer, f)
    for (let e = 0; e < edges.length; e++) {
      const { tunnel, enclosed, order, width } = edges[e]
      HIDDEN[v0 + e] = tunnel || enclosed ? 1 : 0
      LEVELS[v0 + e] = order
      WIDE[v0 + e] = width
    }
  }
  const { zs, spans, oneway: oneways, class: classes } = columns

  // Whether the square end of a way leaves a notch beside those that go on there, or lies over it as a wedge
  // (`gapes`).
  const gapes = (a, mains, count) => {
    let over = true
    for (let i = 0; i < count && over; i++) {
      const b = mains[i]
      over = (ORDER[a] > ORDER[b] || (ORDER[a] === ORDER[b] && RANK[a] >= RANK[b])) && Math.abs(DX[a] * DX[b] + DY[a] * DY[b]) > 0.5
    }
    if (over) return true
    for (let side = -W[a], n = 0; n < 2; n++, side = W[a]) {
      let lies = false
      for (let i = 0; i < count && !lies; i++) {
        const b = mains[i]
        const px = X[a] - side * DY[a] - X[b]
        const py = Y[a] + side * DX[a] - Y[b]
        const at = px * DX[b] + py * DY[b]
        lies = at >= -NOTCH_M && at <= LONG[b] && Math.abs(px * DY[b] - py * DX[b]) <= 0.8 * W[b]
      }
      if (!lies) return true
    }
    return false
  }

  // The direction a line without spans and heights leaves its end in, into AWAY; whether it is such an end.
  const AWAY = [0, 0]
  const plainEnd = m => {
    const f = features[m]
    const end = does[m]
    if (!end || kind[f] === RAIL || lengthOf(zs, f) || lengthOf(spans, f)) return false
    const v = vertices[m]
    const w = end === START ? v + 1 : v - 1
    const dx = x[w] * unit - x[v] * unit
    const dy = y[w] * unit - y[v] * unit
    const long = Math.hypot(dx, dy)
    if (!(long > 0)) return false
    AWAY[0] = dx / long
    AWAY[1] = dy / long
    return true
  }

  const main = [0, 0]
  // (A call for each point: a loop that long in one function is slow for long before the browser has compiled it.)
  const decide = k => {
    // nearly half of all: two plain ends go on into one another, but where they lie side by side
    const m = starts[k]
    if (starts[k + 1] - m === 2 && plainEnd(m)) {
      const ax = AWAY[0]
      const ay = AWAY[1]
      if (plainEnd(m + 1) && ax * AWAY[0] + ay * AWAY[1] <= HAIRPIN) {
        chosen[2 * k] = 2 * m + (does[m] === START ? 0 : 1)
        chosen[2 * k + 1] = 2 * m + 2 + (does[m + 1] === START ? 0 : 1)
        return
      }
    }
    let n = 0
    let lies = true
    for (let m = starts[k]; m < starts[k + 1]; m++) {
      const f = features[m]
      if (kind[f] === RAIL) continue
      const code = classes ? classes[f] : 0
      const style = styles[code] ??= segmentStyle(kind[f], code)
      const v = vertices[m]
      const t = along[m]
      const tall = lengthOf(zs, f) > 0
      if (!known[f] && (tall || lengthOf(spans, f))) learn(f, vertexOffsets[partOffsets[f]])
      const oneway = Boolean(oneways && oneways[f])
      for (let dir = 1; dir >= -1; dir -= 2) {
        if (does[m] === (dir > 0 ? END : START)) continue
        const e = dir > 0 || t ? v : v - 1
        if (HIDDEN[e]) continue
        state.order = LEVELS[e]
        state.width = WIDE[e]
        let px = x[v] * unit
        let py = y[v] * unit
        if (t) {
          px = between(px, x[v + 1] * unit, t)
          py = between(py, y[v + 1] * unit, t)
        }
        // the next place of the line that is another one
        const last = dir > 0 ? vertexOffsets[parts[m] + 1] - 1 : vertexOffsets[parts[m]]
        let dx = 1
        let dy = 0
        let long = 0
        for (let to = dir > 0 ? v + 1 : t ? v : v - 1; ; to += dir) {
          const ax = x[to] * unit - px
          const ay = y[to] * unit - py
          const length = Math.hypot(ax, ay)
          if (length > 0) {
            dx = ax / length
            dy = ay / length
            long = length
            break
          }
          if (to === last) break
        }
        M[n] = m
        B[n] = dir > 0 ? 0 : 1
        X[n] = px
        Y[n] = py
        DX[n] = dx
        DY[n] = dy
        LONG[n] = long
        W[n] = halfWidth(style, state, oneway)
        ORDER[n] = state.order
        RANK[n] = style.rank
        LIGHT[n] = style.light ? 1 : 0
        MODE[n] = tall ? MODES[modeOf(HIGH[e], HIGH[e + 1])] : 0
        if (MODE[n]) lies = false
        CLIMBS[n] = 0
        if (MODE[n] === 1 && style.light && long) {
          const here = t ? between(HIGH[v], HIGH[v + 1], t) : HIGH[v]
          CLIMBS[n] = Math.abs(HIGH[dir > 0 ? v + 1 : t ? v : v - 1] - here) / long
        }
        turns[n] = n
        n++
      }
    }
    if (n < 2) {
      if (n && !lies) high.push3(k, 1, M[0])
      return
    }
    // of two choices alike the first is taken: by the direction, since a tile set has its lines in another order
    if (n > 2) {
      for (let i = 0; i < n; i++) TURN[i] = Math.atan2(DY[i], DX[i])
      for (let i = 1; i < n; i++) {
        const a = turns[i]
        let j = i
        for (; j > 0; j--) {
          const b = turns[j - 1]
          if ((TURN[b] - TURN[a] || W[a] - W[b] || RANK[a] - RANK[b] || B[a] - B[b]) <= 0) break
          turns[j] = b
        }
        turns[j] = a
      }
    }
    let count = 0
    if (n === 2 && M[0] === M[1]) {
      main[0] = 0
      main[1] = 1
      count = 2
    } else {
      // a road is not cut for walks that go on past its end
      if (n > 2) {
        let roads = 0
        let road = -1
        for (let i = 0; i < n; i++) {
          if (LIGHT[turns[i]]) continue
          roads++
          road = turns[i]
        }
        if (roads === 1 && does[M[road]]) {
          main[0] = road
          count = 1
        }
      }
      let widest = 1e-6
      for (let i = 0; i < n; i++) widest = Math.max(widest, W[i])
      let best = -Infinity
      for (let i = 0; i < n && count !== 1; i++) {
        for (let j = i + 1; j < n; j++) {
          const a = turns[i]
          const b = turns[j]
          const on = M[a] === M[b]
          if (!on && (!does[M[a]] || !does[M[b]])) continue
          const straight = -(DX[a] * DX[b] + DY[a] * DY[b])
          if (!on && straight < -HAIRPIN) continue
          // the higher class, then the line without an end, then the straighter way and the wider one; a raised
          // line that has no vertex here cannot be cut, and what is steep goes on into what is level: stairs begin
          // at the edge of a landing, they do not go on over it into one another;
          // nor are two narrow ones chosen before the widest, which would be cut to a point along them; two that turn sharply go
          // on into one another only where all else is of a lower class (`Joints.group`)
          let corner = !on && straight < -STRAIGHT
          if (corner && lies) {
            const least = Math.min(RANK[a], RANK[b])
            let lower = true
            for (let i = 0; i < n; i++) if (i !== a && i !== b && RANK[i] >= least) lower = false
            corner = !lower
          }
          const steep = n > 2 && !on ? (CLIMBS[a] > STEEP ? 1 : 0) + (CLIMBS[b] > STEEP ? 1 : 0) : 0
          const score = 4 * Math.max(W[a], W[b]) / widest + 10 * Math.min(RANK[a], RANK[b]) + 4 * straight + 2 * Math.min(W[a], W[b]) / Math.max(W[a], W[b], 1e-6) + (on ? 6 : 0) - (corner ? 1000 : 0) + (on && along[M[a]] && MODE[a] ? 5000 : 0) - 2000 * steep
          if (score > best) {
            best = score
            main[0] = a
            main[1] = b
            count = 2
          }
        }
      }
      if (!count) {
        let a = turns[0]
        for (let i = 1; i < n; i++) if (RANK[turns[i]] > RANK[a]) a = turns[i]
        main[0] = a
        count = 1
      }
    }
    for (let i = 0; i < count; i++) chosen[2 * k + i] = 2 * M[main[i]] + B[main[i]]
    if (!lies) {
      high.push2(k, n)
      for (let i = 0; i < n; i++) high.push(M[turns[i]])
    }
    if (n === count) return
    for (let a = 0; a < n; a++) {
      if (a === main[0] || (count > 1 && a === main[1])) continue
      const m = M[a]
      roles[m] |= (B[a] ? 2 : 1) | (!does[m] && !along[m] && MODE[a] && kind[features[m]] !== RAIL ? 4 : 0)
      if (lies && !gapes(a, main, count)) square[2 * m + B[a]] = 1
    }
  }
  for (let k = 0; k < points; k++) decide(k)
  free(HIGH, HIDDEN, LEVELS, WIDE)
  return { chosen, roles, square, high: high.take() }
}
const MODES = { ground: 0, raised: 1, sunken: 2 }

// What `heldOf` gives of all lines of a table: { vertices, lines, values }, and `apart`, the points where lines are held that
// come to stand farther from another one than by themselves at some point off the ground.
function hangingLines (joints, table, baseOf, baseWith, levelAt) {
  const { starts, features, vertices, along } = table
  const bases = new Map()
  const hung = f => {
    if (!bases.has(f)) {
      const held = joints.heldOf(f, levelAt)
      bases.set(f, held ? baseWith(f, held) : baseOf(f))
    }
    return bases.get(f)
  }
  Object.assign(joints, { table, baseOf: hung, held: new Map(), chosen: new Recent() })
  const there = new Uint8Array(joints.layer.featureCount)
  for (const k of table.raised) if (table.joined[k]) for (let m = starts[k]; m < starts[k + 1]; m++) there[features[m]] = 1
  const out = { vertices: [], lines: [], values: [], apart: new Set() }
  // how far the lines off the ground at a point stand from each other
  const spread = (k, base) => {
    let low = Infinity
    let high = -Infinity
    for (let m = starts[k]; m < starts[k + 1]; m++) {
      const f = features[m]
      const { heights, edges, v0 } = joints.facts(f)
      const v = vertices[m] - v0
      const t = along[m]
      const here = edges[Math.min(v, edges.length - 1)]
      const before = edges[Math.max(0, v - 1)]
      if ((here.tunnel || here.enclosed) && (before.tunnel || before.enclosed)) continue
      const own = t ? between(heights[v], heights[v + 1], t) : heights[v]
      if (Math.abs(own) < APART_LEAST_M) continue
      const ground = base(f)
      const z = own + (t ? between(ground[v], ground[v + 1], t) : ground[v])
      low = Math.min(low, z)
      high = Math.max(high, z)
    }
    return high - low
  }
  const hold = f => {
    const own = joints.heldOf(f, levelAt)
    if (!own) return
    const { v0 } = joints.facts(f)
    there[f] = 2
    for (const [v, h] of own) {
      out.vertices.push(v0 + v)
      out.lines.push(f)
      out.values.push(h)
    }
  }
  for (let f = 0; f < there.length; f++) if (there[f]) hold(f)
  const apart = k => {
    let held = false
    for (let m = starts[k]; m < starts[k + 1]; m++) if (there[features[m]] === 2) held = true
    if (!held || !(spread(k, hung) > spread(k, baseOf) + APART_LEAST_M)) return
    for (let m = starts[k]; m < starts[k + 1]; m++) {
      const f = features[m]
      if (there[f] === 2) for (const v of joints.heldOf(f, levelAt).keys()) out.apart.add(joints.pointAt(joints.facts(f).v0 + v))
    }
  }
  for (let k = 0; k + 1 < starts.length; k++) apart(k)
  return out
}
const APART_LEAST_M = 0.35 // what one sees of two decks beside each other

/**
 * The table without the joints that would break an outer edge in the looks as they are drawn, which move and widen the
 * lines of the file (`short` of a cut): the lines there stay as they are by themselves; and with `held`, what
 * `heldOf` gives of them all: { vertices, lines, values }, one feature after another. `layer`, `looks`, `baseOf`,
 * `levelAt`: as for Joints; `baseWith` (f, what `heldOf` gives of it): the base then; `groundAt`: how high the ground is drawn.
 */
export function withoutBreaks (layer, unit, table, looks, { baseOf = null, baseWith = null, levelAt = null, groundAt = null } = {}) {
  const joined = table.joined.slice()
  const joints = new Joints(layer, unit, table, looks, { only: 'standing', baseOf, levelAt })
  joints.groundAt = groundAt // for `verdict`
  const roles = table.roles.slice()
  for (const k of table.raised) for (let m = table.starts[k]; m < table.starts[k + 1]; m++) roles[m] |= joints.besideBits(m)
  // An end that meets a line right where that turns sharply and gets wider or narrower stays square: the line has no corner drawn
  // there that would cover the place.
  const square = table.square.slice()
  const squareAt = k => {
    const m = table.chosen[2 * k] >> 1
    if (m < 0 || m !== table.chosen[2 * k + 1] >> 1 || table.does[m] || table.along[m]) return
    const f = table.features[m]
    // the most have one width
    if ((!lengthOf(layer.columns.spans, f) && !layer.joined?.has(f)) || !joints.turns(table.vertices[m])) return
    const v = table.vertices[m] - joints.facts(f).v0
    const before = joints.halves(f, v - 1)
    const after = joints.halves(f, v)
    if (before.every((w, n) => Math.abs(w - after[n]) <= LEAST_M)) return
    for (let i = table.starts[k]; i < table.starts[k + 1]; i++) if (roles[i] & 3) square[2 * i] = square[2 * i + 1] = 1
  }
  for (let k = 0; k + 1 < table.starts.length; k++) squareAt(k)
  table = joints.table = { ...table, roles, square }
  joints.wary = true
  // whether a line is as wide in all looks as the file has it, and where: what it does was seen by `better` then
  const asStated = m => {
    const f = table.features[m]
    // a deck that was joined to what lies beside it has another width than the file's
    if (layer.joined?.has(f)) return false
    const { edges, v0, style, oneway } = joints.facts(f)
    const v = table.vertices[m] - v0
    return [v - 1, v].every(e => !edges[e] || joints.halves(f, e).every(w => Math.abs(w - halfWidth(style, edges[e], oneway)) < 1e-9))
  }
  for (const k of table.raised) {
    let some = false // only an end that meets others that go on may be short
    let same = true
    for (let m = table.starts[k]; m < table.starts[k + 1]; m++) {
      if (joints.role(m) & 3) some = true
      if (same && !asStated(m)) same = false
    }
    if (!some || same) continue
    joints.cutAt(k)
    for (let m = table.starts[k]; m < table.starts[k + 1]; m++) if (joints.ends.get(2 * m)?.short || joints.ends.get(2 * m + 1)?.short) joined[k] = 0
    joints.ends.clear()
    joints.open.clear()
  }
  for (const k of table.raised) if (joined[k] && joints.falls(k)) joined[k] = 0
  joints.wary = false
  if (!baseOf) {
    joints.letGo()
    return { ...table, joined, raised: table.raised.filter(k => joined[k]) }
  }
  // The ground under the lines that hang on others there. A line that is held at one end lies otherwise at its other:
  // where that takes it away from what it meets there, it stays on its own ground.
  let held = null
  const hang = () => {
    for (let pass = 0, off = null; pass < 4 && off !== 0; pass++) {
      held = hangingLines(joints, { ...table, joined }, baseOf, baseWith, levelAt)
      off = 0
      for (const k of pass < 3 ? held.apart : []) if (joined[k]) [joined[k], off] = [0, off + 1]
    }
  }
  hang()
  // and every joint that takes more away than it mends (judge.js) is taken back, as it is drawn then
  let worse = false
  for (const k of table.raised) {
    if (!joined[k]) continue
    const told = joints.verdict(k, baseOf)
    if (!told || !Object.entries(LEAST).some(([what, most]) => told[what] > most)) continue
    joined[k] = 0
    worse = true
  }
  joints.ends.clear()
  joints.open.clear()
  if (worse) hang()
  joints.letGo()
  const { vertices, lines, values } = held
  return { ...table, joined, raised: table.raised.filter(k => joined[k]), held: { vertices: Uint32Array.from(vertices), lines: Uint32Array.from(lines), values: Float64Array.from(values) } }
}

// The two corners `w` metres from a place along MITER.
const corners = (x, y, w) => [[x + w * MITER[0], y + w * MITER[1]], [x - w * MITER[0], y - w * MITER[1]]]

// Whether two ends on the ground that go on into one another from (px, py) to (qx, qy) go round the turn, as wide as the wider one: `halves`,
// half the width of either in the looks.
function goesRound (px, py, qx, qy, halves) {
  const cosine = px * qx + py * qy
  const scale = 1 / Math.sqrt(Math.max(1e-6, (1 + cosine) / 2))
  return cosine < Math.SQRT1_2 && cosine > -HAIRPIN && halves.some(([own, other]) => isRound(scale, Math.max(own, other))) && halves.every(([own, other]) => Math.abs(own - other) <= DROP_M)
}

/** One look alone, as wide as the file states it. */
export const STATED = [{ half: (...edge) => halfWidth(...edge) }]

/**
 * A line cut at its ends: the places in metres along it at which it has a cross-section, of those of its
 * vertices, `along`, and of its cuts (null where its end is square).
 */
export function stationsOf (along, start, end) {
  const long = along[along.length - 1]
  const first = start?.from ?? 0
  const last = long - (end?.from ?? 0)
  const least = start?.keep ? first : start?.clear ?? 0
  const most = end?.keep ? last : long - (end?.clear ?? 0)
  const guards = cut => cut?.stops ?? (cut?.guard ? [cut.clear] : [])
  const own = [...guards(start), ...guards(end).map(s => long - s).reverse()].filter(s => s > first && s < last)
  const out = [first]
  let g = 0
  for (let k = 1; k + 1 < along.length; k++) {
    if (along[k] <= least + (start ? LEAST_M : 0) || along[k] >= most - (end ? LEAST_M : 0)) continue
    while (g < own.length && own[g] < along[k] - LEAST_M) out.push(own[g++])
    if (g < own.length && own[g] < along[k] + LEAST_M) continue
    out.push(along[k])
  }
  while (g < own.length) out.push(own[g++])
  out.push(last)
  return out
}

/** A cut as the stretch sees it that begins `by` metres farther on; null where the cut does not reach it. */
export function shifted (cut, by) {
  if (!by || !cut?.looks) return cut
  if (!cut.keep || cut.clear <= by) return null
  return { ...cut, from: Math.max(0, cut.from - by), clear: cut.clear - by, looks: cut.looks.map(look => ({ ...look, sl: look.sl - by, sr: look.sr - by, leaves: look.leaves.map(s => s - by), border: look.border?.map(([s, ...at]) => [s - by, ...at]) })), stops: cut.stops?.map(s => s - by), climb: cut.climb && { ...cut.climb, from: cut.climb.from - by, to: cut.climb.to - by }, begun: cut.from < by }
}

/** Values at the vertices of a line, or lists of them, at places along it: value(k, t) between the vertex
 * k and the next one. */
export function alongLine (along, stations, value) {
  let k = 0
  return stations.map(s => {
    while (k + 2 < along.length && along[k + 1] <= s) k++
    const length = along[k + 1] - along[k]
    return value(k, length > 0 ? Math.max(0, Math.min(1, (s - along[k]) / length)) : 0)
  })
}
