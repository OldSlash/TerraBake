// The surface of a crossing up on a bridge. Where streets join on decks the data have short pieces of road at every angle, a few
// decimetres apart in height; drawn one by one they lie over one another like shards, each with its railing. What is built there is
// one slab. So the pieces of such a cluster are not drawn: in their place there is one surface with the outline of them all, in which
// slits are closed, at one height that runs evenly from one of its exits to the other; walks lie on it, tracks lie over it, and a
// railing stands along its outer edge alone. The outline is where a field on a grid is 0 that says how far a place lies from the
// nearest edge: it is exact along straight edges. Pure functions over numbers, used by deck-floor.js; the GLB export does the
// same (deck_plate.rs).

import { freeBut } from './free.js'

export const PLATE = {
  whole: 30, // m: a piece between two places where streets join is part of the surface up to this length
  far: 45, // and no farther from the junction than this
  reach: 25, // so far it is looked for where the edges of an arm leave those of the others
  merge: 8, // what is left between two pieces of a line, when shorter
  last: 12, // and before the end of a deck
  hole: 10, // m2: a hole in it that is no larger is none
  large: 150, // m2: one between it and walks that is no larger is floor
  lap: 0.3, // m of the floor beneath what is around it
  slit: 1.1, // half the width of a slit that is closed
  sure: 0.25, // so much more of it must be closed than the grid can tell
  beside: 3, // m from a road that slits beside a walk are closed
  over: 0.25, // so far the surface goes on beneath an arm that leaves it
  tuck: 0.02, // and so far beneath it, as beneath a walk
  along: 2.5, // m from a road: a walk so near it lies on the surface, one farther off has its own height
  rails: 0.06, // and beneath tracks
  even: 0.01, // m that blocks of cells may lie off the heights in them, to be drawn as one
  sweeps: 40,
  more: 1.7, // so much farther than to the middle of its neighbours a height goes in one of them
  beyond: 0.6, // m outward from the outline it is looked what goes on there
  least: 1.5, // m of railing at least
  stub: 4 // m of a walk between two roads that hide it
}
const FAR = 1e9
const BLOCK = 4 // cells
const PAD = 3.5
const TIE = 1e-6 // of two pieces as far from a place the first counts, whatever the sums end in

/** How far a place lies from the edge of a piece, below 0 within it, and how high the piece is there. A flat end is cut `over`
 * beyond it, another one is round; `cuts`: x, y and a direction where its line leaves the surface, beyond which it is not. */
export const pieceAt = (piece, x, y) => [awayFrom(piece, longOf(piece), x, y), topThere]
const longOf = ({ ax, ay, bx, by }) => Math.hypot(bx - ax, by - ay) || 1e-9
// The first of the two alone, for a hundred thousand places without a list for each; how high the piece is there lies in `topThere`.
// `long`: `longOf` it.
let topThere = 0
function awayFrom (piece, long, x, y) {
  let out = freeFrom(piece, long, x, y)
  const { cuts } = piece
  if (cuts) for (let k = 0; k < cuts.length; k++) out = Math.max(out, (x - cuts[k][0]) * cuts[k][2] + (y - cuts[k][1]) * cuts[k][3] - PLATE.over)
  return out
}
function freeFrom ({ ax, ay, bx, by, half, ha, hb, flatA, flatB }, long, x, y) {
  const dx = bx - ax
  const dy = by - ay
  const s = ((x - ax) * dx + (y - ay) * dy) / long
  const side = Math.abs((x - ax) * dy - (y - ay) * dx) / long - half
  topThere = ha + Math.max(0, Math.min(1, s / long)) * (hb - ha)
  if (s < 0) return flatA ? Math.max(side, -s - PLATE.over) : Math.hypot(x - ax, y - ay) - half
  if (s > long) return flatB ? Math.max(side, s - long - PLATE.over) : Math.hypot(x - bx, y - by) - half
  return side
}

/** The same for an outline [x, y, ...]. */
export function outlineAt (ring, x, y) {
  let least = FAR
  let inside = false
  for (let i = 0, n = ring.length / 2, j = n - 1; i < n; j = i++) {
    const ax = ring[2 * j]
    const ay = ring[2 * j + 1]
    const bx = ring[2 * i]
    const by = ring[2 * i + 1]
    const dx = bx - ax
    const dy = by - ay
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)))
    least = Math.min(least, Math.hypot(x - ax - t * dx, y - ay - t * dy))
    if (ay > y !== by > y && x < ax + (y - ay) / (by - ay) * dx) inside = !inside
  }
  return inside ? -least : least
}

/**
 * The surface over the pieces of a cluster: null where there is none, else { field, heights, triangles, sides }, on the corners of a grid of
 * `wide` x `tall` cells of `cell` m from x0, y0. `roads`: pieces as `pieceAt` has them, with `exitA`, `exitB` where the road goes on as a deck
 * or on the ground; `rings`: outlines [{ ring, h }] of the round corners of the junctions; `walks`, `tracks`, `arms`: pieces of others at this height that are
 * drawn as they are; `ground`: those that lie on the ground there.
 */
export class Plate {
  constructor ({ x0, y0, cell, wide, tall }, { roads, rings, walks, tracks, arms, ground }) {
    Object.assign(this, { x0, y0, cell, wide: wide + 1, tall: tall + 1 })
    const size = this.size = this.wide * this.tall
    const field = () => new Float64Array(size).fill(FAR)
    const near = (list, d, put = null, pad = PAD) => {
      for (const piece of list) {
        const more = piece.half + pad
        const long = longOf(piece)
        this.nodes(Math.min(piece.ax, piece.bx) - more, Math.min(piece.ay, piece.by) - more, Math.max(piece.ax, piece.bx) + more, Math.max(piece.ay, piece.by) + more, (n, x, y) => {
          const own = awayFrom(piece, long, x, y)
          if (put) put(n, own, topThere)
          if (own < d[n]) d[n] = own
        })
      }
    }
    const h = this.heights = new Float64Array(size)
    const road = this.road = field()
    near(roads, road, (n, own, top) => { if (own < road[n] - TIE) h[n] = top })
    for (const { ring, h: top } of rings) {
      const xs = ring.filter((_, i) => i % 2 === 0)
      const ys = ring.filter((_, i) => i % 2)
      this.nodes(Math.min(...xs) - PAD, Math.min(...ys) - PAD, Math.max(...xs) + PAD, Math.max(...ys) + PAD, (n, x, y) => {
        if (road[n] < 0) return
        const own = outlineAt(ring, x, y)
        if (own < road[n]) {
          if (own < road[n] - TIE) h[n] = top
          road[n] = own
        }
      })
    }
    const walk = field()
    const other = field()
    const track = field()
    const walkTop = new Float64Array(size)
    const under = new Float64Array(size).fill(FAR) // how high the surface may be for the tracks over it
    near(walks, walk, (n, own, top) => { if (own < walk[n] - TIE) walkTop[n] = top })
    near(tracks, track, (n, own, top) => { if (own < 0.4) under[n] = Math.min(under[n], top - PLATE.rails) })
    near(arms, other)
    this.arms = other.slice()
    this.track = track
    this.beside = field()
    near(ground, this.beside)
    for (let n = 0; n < size; n++) {
      other[n] = Math.min(other[n], walk[n], track[n])
      this.beside[n] = Math.min(this.beside[n], other[n])
    }
    const all = road.map((d, n) => Math.min(d, other[n]))
    const closed = this.closed(all)
    // beneath an arm that goes on it lies only beside a slit
    const slit = n => closed[n] < 0 && all[n] > 0
    const slitBy = n => slit(n) || slit(n - 1) || slit(n + 1) || slit(n - this.wide) || slit(n + this.wide)
    const f = this.field = this.filled(road.map((d, n) => (this.arms[n] < 0 && !slitBy(n) ? d : Math.min(d, Math.max(closed[n], d - PLATE.beside)))))
    this.floor = this.floorOf(f, all, closed, other)
    // the heights: fixed where a road or a walk leaves the surface, even between
    const fixed = new Uint8Array(size)
    for (const piece of roads) {
      for (const [exit, x, y, top, back] of [[piece.exitA, piece.ax, piece.ay, piece.ha, 1], [piece.exitB, piece.bx, piece.by, piece.hb, -1]]) {
        if (!exit) continue
        const long = Math.hypot(piece.bx - piece.ax, piece.by - piece.ay) || 1e-9
        const dx = (piece.bx - piece.ax) / long * back
        const dy = (piece.by - piece.ay) / long * back
        const more = piece.half + 1
        this.nodes(x - more, y - more, x + more, y + more, (n, u, v) => {
          const s = (u - x) * dx + (v - y) * dy
          if (s > 0.6 || s < -1 || Math.abs((u - x) * dy - (v - y) * dx) > piece.half + 0.5) return
          h[n] = top + s / long * (piece.hb - piece.ha) * back - PLATE.tuck
          fixed[n] = 1
        })
      }
    }
    const own = []
    for (let n = 0; n < size; n++) {
      if (road[n] >= PAD && this.floor[n] >= FAR) continue
      own.push(n)
      // (farther from the roads nearly as the walk there)
      if (road[n] >= PAD && walk[n] < FAR) h[n] = walkTop[n] - PLATE.tuck
      if (!fixed[n] && walk[n] < 0.2 && road[n] > PLATE.along) { h[n] = walkTop[n] - PLATE.tuck; fixed[n] = 1 }
    }
    this.own = own
    const active = this.active = new Uint8Array(size)
    for (const n of own) active[n] = 1
    // (the places of the neighbours of each, its own where there is none)
    const beside = new Int32Array(4 * own.length)
    own.forEach((n, k) => {
      const i = n % this.wide
      const all = [i > 0 ? n - 1 : -1, i + 1 < this.wide ? n + 1 : -1, n - this.wide, n + this.wide]
      for (let q = 0; q < 4; q++) beside[4 * k + q] = !fixed[n] && all[q] >= 0 && all[q] < size && active[all[q]] ? all[q] : -1
    })
    for (let k = 0; k < PLATE.sweeps; k++) {
      for (let c = 0; c < own.length; c++) {
        const n = own[c]
        let sum = 0
        let count = 0
        for (let q = 4 * c; q < 4 * c + 4; q++) if (beside[q] >= 0) { sum += h[beside[q]]; count++ }
        if (count) h[n] += PLATE.more * (sum / count - h[n])
        if (h[n] > under[n]) h[n] = under[n]
      }
    }
    freeBut(this, walk, other, walkTop, under, all, closed, fixed, beside)
  }

  /** Gives back the fields of the grid, two megabytes a surface: those of a city would lie in the thread until its collector comes. */
  letGo () { freeBut(null, this) }

  // put (node, x, y) for the corners of the grid in a box
  nodes (x0, y0, x1, y1, put) {
    const { cell, wide, tall } = this
    const i0 = Math.max(0, Math.ceil((x0 - this.x0) / cell))
    const i1 = Math.min(wide - 1, Math.floor((x1 - this.x0) / cell))
    const j0 = Math.max(0, Math.ceil((y0 - this.y0) / cell))
    const j1 = Math.min(tall - 1, Math.floor((y1 - this.y0) / cell))
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) put(j * wide + i, this.x0 + i * cell, this.y0 + j * cell)
  }

  // A field that is below 0 in the slits between the pieces and in these: where no disc of the width of a slit reaches from outside.
  closed (all) {
    const { cell, wide, tall, size } = this
    const out = new Float64Array(size)
    const reach = Math.ceil((PLATE.slit + 1) / cell)
    const row = 2 * reach + 1
    const away = Float64Array.from({ length: row * row }, (_, k) => Math.hypot(k % row - reach, Math.floor(k / row) - reach) * cell)
    for (let n = 0; n < size; n++) {
      out[n] = Math.min(1, all[n])
      if (all[n] <= 0 || all[n] >= 2 * PLATE.slit) continue
      let far = FAR
      const i = n % wide
      const j = Math.floor(n / wide)
      for (let v = Math.max(0, j - reach); v <= Math.min(tall - 1, j + reach); v++) {
        for (let u = Math.max(0, i - reach); u <= Math.min(wide - 1, i + reach); u++) {
          const m = v * wide + u
          const d = all[m]
          if (d >= PLATE.slit) far = Math.min(far, away[(v - j + reach) * row + u - i + reach] - (d - PLATE.slit))
        }
      }
      out[n] = Math.min(1, PLATE.slit - far + PLATE.sure)
    }
    return out
  }

  // The places of the grid where a field is not below 0, those that lie together at once: each (their numbers).
  open (f, each) {
    const { wide, size } = this
    const seen = new Uint8Array(size)
    for (let n = 0; n < size; n++) {
      if (seen[n] || f[n] < 0) continue
      const own = [n]
      seen[n] = 1
      for (let k = 0; k < own.length; k++) {
        const i = own[k] % wide
        for (const m of [i > 0 ? own[k] - 1 : -1, i + 1 < wide ? own[k] + 1 : -1, own[k] - wide, own[k] + wide]) {
          if (m < 0 || m >= size || seen[m] || f[m] < 0) continue
          seen[m] = 1
          own.push(m)
        }
      }
      each(own)
    }
  }

  // Without the small holes.
  filled (f) {
    this.open(f, own => { if (own.length * this.cell * this.cell <= PLATE.hole) for (const m of own) f[m] = -PLATE.sure })
    return f
  }

  // The field of the floor: the holes between the surface, the walks and the tracks, and the slits farther from the roads.
  floorOf (f, all, closed, other) {
    const { cell, wide, tall, size } = this
    const solid = all.map((d, n) => Math.min(d, closed[n], f[n]))
    const is = new Uint8Array(size)
    this.open(solid, own => {
      const outer = own.some(n => n < wide || n >= size - wide || n % wide === 0 || n % wide === wide - 1)
      if (!outer && own.length * cell * cell <= PLATE.large) for (const n of own) is[n] = 1
    })
    for (let n = 0; n < size; n++) if (solid[n] < 0 && all[n] > 0 && f[n] >= 0) is[n] = 1
    const out = new Float64Array(size).fill(FAR)
    for (let n = 0; n < size; n++) {
      if (!is[n]) continue
      const i = n % wide
      const j = Math.floor(n / wide)
      for (let v = Math.max(0, j - 2); v <= Math.min(tall - 1, j + 2); v++) {
        for (let u = Math.max(0, i - 2); u <= Math.min(wide - 1, i + 2); u++) {
          const m = v * wide + u
          out[m] = Math.max(-f[m] - PLATE.lap, -other[m] - PLATE.lap, is[m] ? -1 : closed[m])
        }
      }
    }
    return out
  }

  /** A field or the heights between the corners. */
  at (list, x, y) {
    const gx = (x - this.x0) / this.cell
    const gy = (y - this.y0) / this.cell
    const i = Math.max(0, Math.min(this.wide - 2, Math.floor(gx)))
    const j = Math.max(0, Math.min(this.tall - 2, Math.floor(gy)))
    const fx = gx - i
    const fy = gy - j
    const n = j * this.wide + i
    return (list[n] * (1 - fx) + list[n + 1] * fx) * (1 - fy) + (list[n + this.wide] * (1 - fx) + list[n + this.wide + 1] * fx) * fy
  }

  /** How high the surface is at a place, or null where it has no height. */
  heightAt (x, y) {
    const i = Math.floor((x - this.x0) / this.cell)
    const j = Math.floor((y - this.y0) / this.cell)
    if (i < 0 || j < 0 || i + 1 >= this.wide || j + 1 >= this.tall) return null
    const n = j * this.wide + i
    if (![n, n + 1, n + this.wide, n + this.wide + 1].every(m => this.active[m])) return null
    return this.at(this.heights, x, y)
  }

  /** Its triangles, { places: x, y, h, index }, and its outline as lines of places [x, y, h], the surface on their left. `goesOn` (x, y, h): whether
   * something goes on there; `f`: the field, `down`: so far beneath the surface. */
  surface (goesOn, f = this.field, down = 0) {
    const { cell, wide, tall, heights: h } = this
    const places = []
    const index = []
    const numbers = new Map()
    const next = new Map()
    const number = (key, make) => {
      if (!numbers.has(key)) { numbers.set(key, places.length / 3); places.push(...make()) }
      return numbers.get(key)
    }
    const node = n => [this.x0 + n % wide * cell, this.y0 + Math.floor(n / wide) * cell, h[n] - down]
    const corner = n => number(4 * n, () => node(n))
    // where the outline crosses the side between two corners
    const crossing = (a, b) => {
      const p = Math.min(a, b)
      const q = Math.max(a, b)
      return number(4 * p + (q === p + 1 ? 1 : 2), () => {
        const t = f[p] / (f[p] - f[q])
        const u = node(p)
        const v = node(q)
        return u.map((c, k) => c + t * (v[k] - c))
      })
    }
    // away from the outline and where it is even it needs no cells
    const [across, up] = [wide, tall].map(count => Math.floor((count - 1) / BLOCK))
    const whole = new Uint8Array(across * up)
    for (let k = 0; k < whole.length; k++) whole[k] = this.even(BLOCK * (Math.floor(k / across) * wide + k % across), f) ? 1 : 0
    const isWhole = (i, j) => i >= 0 && j >= 0 && i < across && j < up && whole[j * across + i] === 1
    for (let k = 0; k < whole.length; k++) {
      if (!whole[k]) continue
      const i = k % across
      const j = Math.floor(k / across)
      const ring = []
      // the places between its corners only beside cells, so that no gap opens there
      for (const [u, v, du, dv, beside] of [[0, 0, 1, 0, isWhole(i, j - 1)], [BLOCK, 0, 0, 1, isWhole(i + 1, j)], [BLOCK, BLOCK, -1, 0, isWhole(i, j + 1)], [0, BLOCK, 0, -1, isWhole(i - 1, j)]]) {
        for (let s = 0; s < (beside ? 1 : BLOCK); s++) ring.push(corner((BLOCK * j + v + s * dv) * wide + BLOCK * i + u + s * du))
      }
      const middle = corner((BLOCK * j + BLOCK / 2) * wide + BLOCK * i + BLOCK / 2)
      ring.forEach((p, s) => index.push(middle, p, ring[(s + 1) % ring.length]))
    }
    for (let j = 0; j + 1 < tall; j++) {
      for (let i = 0; i + 1 < wide; i++) {
        if (isWhole(Math.floor(i / BLOCK), Math.floor(j / BLOCK))) continue
        const n = j * wide + i
        const around = [n, n + 1, n + wide + 1, n + wide]
        const within = around.map(m => f[m] < 0)
        if (!within.some(Boolean)) continue
        const ring = []
        const cuts = [] // which of its points lie on the outline
        for (let k = 0; k < 4; k++) {
          const l = (k + 1) % 4
          if (within[k]) { ring.push(corner(around[k])); cuts.push(false) }
          if (within[k] !== within[l]) { ring.push(crossing(around[k], around[l])); cuts.push(true) }
        }
        for (let k = 1; k + 1 < ring.length; k++) index.push(ring[0], ring[k], ring[k + 1])
        ring.forEach((p, k) => {
          const l = (k + 1) % ring.length
          // from where the surface is left to where it is entered again
          if (cuts[k] && cuts[l] && ring.length > 2 && this.leaves(around, within, k, cuts)) next.set(p, ring[l])
        })
      }
    }
    return { places, index, sides: this.lines(places, next, goesOn) }
  }

  // Whether a block of cells lies within the field and nearly as the four triangles from its middle to its sides.
  even (n, f) {
    const { wide, heights: h } = this
    const a = h[n]
    const b = h[n + BLOCK]
    const c = h[n + BLOCK * wide + BLOCK]
    const d = h[n + BLOCK * wide]
    const middle = h[n + BLOCK / 2 * wide + BLOCK / 2]
    for (let v = 0; v <= BLOCK; v++) {
      for (let u = 0; u <= BLOCK; u++) {
        const at = n + v * wide + u
        if (!(f[at] < 0)) return false
        const x = 2 * u / BLOCK - 1
        const y = 2 * v / BLOCK - 1
        const flat = Math.abs(x) > Math.abs(y)
          ? middle + (x > 0 ? x * ((b + c) / 2 - middle) + y * (c - b) / 2 : -x * ((a + d) / 2 - middle) + y * (d - a) / 2)
          : middle + (y > 0 ? y * ((c + d) / 2 - middle) + x * (c - d) / 2 : -y * ((a + b) / 2 - middle) + x * (b - a) / 2)
        if (Math.abs(h[at] - flat) > PLATE.even) return false
      }
    }
    return true
  }

  // Whether the k-th point of a ring lies where the outline leaves the surface: the corner before it is within, the one after is not.
  leaves (around, within, k, cuts) {
    let at = 0
    for (let c = 0; c < 4; c++) {
      if (within[c] && at++ === k) return false
      if (within[c] !== within[(c + 1) % 4] && at++ === k) return within[c]
    }
    return false
  }

  // The outline: { places: numbers of its points one after another, bare: per edge whether a side and a railing stand there }.
  lines (places, next, goesOn) {
    const out = []
    const starts = new Set(next.values())
    const left = new Map(next)
    const walkFrom = first => {
      const line = [first]
      for (let p = first; left.has(p);) {
        const q = left.get(p)
        left.delete(p)
        line.push(q)
        p = q
      }
      return line
    }
    for (const p of next.keys()) if (!starts.has(p)) out.push(walkFrom(p))
    for (const p of next.keys()) if (left.has(p)) out.push(walkFrom(p))
    return out.map(line => ({ line, bare: this.bare(places, line, goesOn) }))
  }

  bare (places, line, goesOn) {
    const bare = []
    const long = []
    for (let k = 0; k + 1 < line.length; k++) {
      const ax = places[3 * line[k]]
      const ay = places[3 * line[k] + 1]
      const bx = places[3 * line[k + 1]]
      const by = places[3 * line[k + 1] + 1]
      const dx = bx - ax
      const dy = by - ay
      const d = Math.hypot(dx, dy) || 1e-9
      const x = (ax + bx) / 2 + dy / d * PLATE.beyond
      const y = (ay + by) / 2 - dx / d * PLATE.beyond
      bare.push(!goesOn(x, y, (places[3 * line[k] + 2] + places[3 * line[k + 1] + 2]) / 2))
      long.push(d)
    }
    // no piece of railing by itself, and no gap in one
    for (const [is, least] of [[false, 1], [true, PLATE.least]]) {
      for (let from = 0; from < bare.length;) {
        let to = from
        let sum = 0
        while (to < bare.length && bare[to] === bare[from]) sum += long[to++]
        if (bare[from] === is && sum < least && (from > 0 || to < bare.length)) bare.fill(!is, from, to)
        from = to
      }
    }
    return bare
  }
}
