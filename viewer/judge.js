// Whether a point off the ground is better joined, by what is really drawn there: its lines are laid out twice, each by
// itself and joined, on a small grid, and the two are compared by what one sees of them (tested under Node).

const CELL = 0.5 // m
const MOST = 144 // cells on a side
const ARMS = 8
const THICK = [[0.2, 0.2], [-0.2, 0.2], [0.2, -0.2], [-0.2, -0.2]] // m, so far around a place that is gone
const EVEN = 0.03 // m, two surfaces in one plane
const SEEN = 0.12 // m, a step one sees
const APART = 2.5 // m, more than this apart they are two decks, one over the other
const BESIDE = 0.7 // m along an edge from the end of a parapet
const GUARD = 3 // m, so near an edge a parapet guards it that stands within the deck
const MOVED = 0.4 // m, so far beside the old one an edge is another one
const OVER = 2.5 // m, so far from a surface that is gone another one covers its place
/** The most a joint may add of each: deck or road that is gone, in m2, lines over themselves, in m2, steps, in m2 of their
 * faces, and deck edges without a parapet, in m. */
export const LEAST = { gone: 0.25, self: 0.5, step: 0.75, open: 0.75 }

// The four corners of a piece of a line, left and right at its beginning and at its end, each x, y and height, one piece
// after another.
class Laid {
  constructor () { Object.assign(this, { list: new Float64Array(12 * 32), along: [], length: 0 }) }

  empty () { this.length = this.along.length = 0 }

  // from s0 to s1 metres along the way
  put (s0, s1, ...numbers) {
    this.along.push(s0, s1)
    if (this.length + 12 > this.list.length) { const more = new Float64Array(2 * this.list.length); more.set(this.list); this.list = more }
    this.list.set(numbers, this.length)
    this.length += 12
  }
}

const between = (a, b, t) => a + t * (b - a)

// Where the way from (px, py) to (qx, qy) crosses the row j; NaN where it does not, or lies in it (the two others end there).
const crossing = (px, py, qx, qy, j) => (py === qy || (py < j && qy < j) || (py > j && qy > j) ? NaN : px + (qx - px) * (j - py) / (qy - py))

// The pieces of a way as joints.js `quads` has them.
function plain (quads, out) {
  out.empty()
  for (const { corners: c, s0, s1, z0, z1 } of quads) out.put(s0, s1, c[0], c[1], z0, c[6], c[7], z0, c[2], c[3], z1, c[4], c[5], z1)
}

// Those of an end that ends at others (joints.js `meeting`), of the same way drawn by itself: as segments.js `pointsOf`.
function cutOff (quads, cut, out) {
  out.empty()
  if (!quads.length) return
  const { looks: [corners], from, climb, heights, keep, clear } = cut
  const long = quads[quads.length - 1].s1
  const border = corners.border
  const stations = [from]
  // what lies on the ground goes straight from its corners to the first cross-section behind them
  for (const { s1 } of quads) if (keep || s1 > clear + 0.05) stations.push(s1)
  for (const s of keep ? [corners.sl, corners.sr, cut.guard ? clear : NaN, climb ? climb.to : NaN] : [clear]) stations.push(s)
  if (border) for (const [s] of border) stations.push(s)
  const own = stations.filter(s => s >= from && s <= long).sort((a, b) => a - b)
  let q = 0
  const at = (s, side, first) => {
    const { corners: c, s0, s1, z0, z1 } = quads[q]
    const t = s1 > s0 ? (s - s0) / (s1 - s0) : 0
    const i = side ? 6 : 0
    const j = side ? 4 : 2
    if (t > 0.001 && t < 0.999) {
      // a cross-section between two vertices stands square to the way, as it is drawn
      const mx = (c[0] + c[6]) / 2
      const my = (c[1] + c[7]) / 2
      const nx = (c[2] + c[4]) / 2
      const ny = (c[3] + c[5]) / 2
      const long = Math.hypot(nx - mx, ny - my) || 1
      const dx = (nx - mx) / long
      const dy = (ny - my) / long
      const w = between((c[0] - mx) * -dy + (c[1] - my) * dx, (c[2] - nx) * -dy + (c[3] - ny) * dx, t) * (side ? -1 : 1)
      AT[0] = between(mx, nx, t) - w * dy
      AT[1] = between(my, ny, t) + w * dx
    } else {
      AT[0] = between(c[i], c[j], t)
      AT[1] = between(c[i + 1], c[j + 1], t)
    }
    AT[2] = between(z0, z1, t) + (climb ? climb.by * Math.max(0, Math.min(1, (climb.to - s) / Math.max(0.01, climb.to - climb.from))) : 0)
    if (!first && (!keep || s > (side ? corners.sr : corners.sl))) return
    if (border && cut.far === (side ? 'r' : 'l')) {
      const beyond = border.findIndex(([at]) => at >= s - 1e-6)
      const n = beyond < 0 ? border.length - 1 : Math.max(1, beyond)
      const a = border[n - 1]
      const b = border[n]
      const t = Math.max(0, Math.min(1, (s - a[0]) / (b[0] - a[0] || 1)))
      for (let k = 0; k < 3; k++) AT[k] = between(a[k + 1], b[k + 1], t)
      return
    }
    const place = side ? corners.r : corners.l
    AT[0] = place[0]
    AT[1] = place[1]
    if (heights) AT[2] = heights[side]
  }
  for (let n = 0; n + 1 < own.length; n++) {
    const a = own[n]
    const b = own[n + 1]
    if (b - a < 1e-3) continue
    while (q + 1 < quads.length && quads[q].s1 <= (a + b) / 2) q++
    PIECE.length = 0
    for (const [s, side, first] of [[a, 0, !n], [a, 1, !n], [b, 0, false], [b, 1, false]]) {
      at(s, side, first)
      PIECE.push(AT[0], AT[1], AT[2])
    }
    out.put(a, b, ...PIECE)
  }
}
const AT = [0, 0, 0]
const PIECE = []

// The heights of the surfaces of one drawing over the cells of a grid, each way's in a layer of its own, and how much of a way
// lies over itself in one plane.
class Drawn {
  constructor () { Object.assign(this, { z: new Float32Array(0), laid: [], self: 0 }) }

  // `other`: another drawing, which has the ways that are not in `changes` as this one has them
  lay (ways, grid, changes, other = null) {
    const { x0, y0, nx, ny } = grid
    const size = nx * ny
    if (this.z.length < ways * size) this.z = new Float32Array(2 * ways * size)
    const { z } = this
    z.fill(NaN, 0, ways * size)
    this.self = 0
    for (let a = 0; a < ways; a++) {
      if (other && !changes[a]) {
        z.set(other.z.subarray(a * size, (a + 1) * size), a * size)
        continue
      }
      const { list, length } = this.laid[a]
      const self = this.self
      for (let k = 0; k < length; k += 12) {
        this.face(list, k, k + 3, k + 6, a * size, x0, y0, nx, ny)
        this.face(list, k + 3, k + 9, k + 6, a * size, x0, y0, nx, ny)
      }
      if (!changes[a]) this.self = self
    }
  }

  // one triangle of a way
  face (P, a, b, c, first, x0, y0, nx, ny) {
    const { z } = this
    const ax = (P[a] - x0) / CELL - 0.5
    const ay = (P[a + 1] - y0) / CELL - 0.5
    const bx = (P[b] - x0) / CELL - 0.5
    const by = (P[b + 1] - y0) / CELL - 0.5
    const cx = (P[c] - x0) / CELL - 0.5
    const cy = (P[c + 1] - y0) / CELL - 0.5
    const d = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay)
    if (Math.abs(d) < 1e-7) return
    const i0 = Math.max(0, Math.ceil(Math.min(ax, bx, cx)))
    const i1 = Math.min(nx - 1, Math.floor(Math.max(ax, bx, cx)))
    const j0 = Math.max(0, Math.ceil(Math.min(ay, by, cy)))
    const j1 = Math.min(ny - 1, Math.floor(Math.max(ay, by, cy)))
    for (let j = j0; j <= j1; j++) {
      // the row between the two sides it crosses, and one more on either end
      const p = crossing(ax, ay, bx, by, j)
      const q = crossing(bx, by, cx, cy, j)
      const r = crossing(cx, cy, ax, ay, j)
      let from = Infinity
      let to = -Infinity
      if (p === p) { from = p; to = p }
      if (q === q) { if (q < from) from = q; if (q > to) to = q }
      if (r === r) { if (r < from) from = r; if (r > to) to = r }
      const last = Math.min(i1, Math.floor(to) + 1)
      for (let i = Math.max(i0, Math.ceil(from) - 1); i <= last; i++) {
        const u = ((i - ax) * (cy - ay) - (cx - ax) * (j - ay)) / d
        const v = ((bx - ax) * (j - ay) - (i - ax) * (by - ay)) / d
        if (u < 0 || v < 0 || u + v >= 1) continue
        const at = first + j * nx + i
        const h = P[a + 2] + u * (P[b + 2] - P[a + 2]) + v * (P[c + 2] - P[a + 2])
        if (z[at] === z[at]) {
          if (Math.abs(z[at] - h) < EVEN) this.self += CELL * CELL
          if (h <= z[at]) continue
        }
        z[at] = h
      }
    }
  }

  // the faces of the steps between different ways beside the `count` first of `cells`, which are marked in `changed`, in m2
  steps (ways, nx, ny, cells, changed, count) {
    let sum = 0
    for (let n = 0; n < count; n++) {
      const c = cells[n]
      const i = c % nx
      if (i + 1 < nx) sum += this.step(ways, nx * ny, c, 1)
      if (c + nx < nx * ny) sum += this.step(ways, nx * ny, c, nx)
      if (i && !changed[c - 1]) sum += this.step(ways, nx * ny, c - 1, 1)
      if (c >= nx && !changed[c - nx]) sum += this.step(ways, nx * ny, c - nx, nx)
    }
    return sum
  }

  // those between a cell and the one `by` farther on
  step (ways, size, c, by) {
    const { z } = this
    let sum = 0
    for (let a = 0; a < ways; a++) {
      const here = z[a * size + c]
      if (here !== here) continue
      let least = Infinity
      let who = -1
      for (let b = 0; b < ways; b++) {
        const d = Math.abs(z[b * size + c + by] - here)
        if (d < least) {
          least = d
          who = b
        }
      }
      if (who < 0 || who === a || least < SEEN || least > APART) continue
      const there = z[who * size + c + by]
      let back = Infinity
      for (let b = 0; b < ways; b++) {
        const d = Math.abs(z[b * size + c] - there)
        if (d < back) back = d
      }
      if (back >= SEEN) sum += CELL * least
    }
    return sum
  }
}
// Whether a surface of another way than `but` lies at a place within `most` metres of a height; of the ways `of` those that do not
// lie on the ground only above it, `ground` high there.
function covered (laid, ways, but, x, y, z, most = 1, of = null, ground = 0) {
  for (let a = 0; a < ways; a++) {
    if (a === but) continue
    const least = of && !of[a].lies ? ground : -Infinity
    const { list: P, length } = laid[a]
    for (let k = 0; k < length; k += 12) {
      for (const [p, q, r] of [[k, k + 3, k + 6], [k + 3, k + 9, k + 6]]) {
        const d = (P[q] - P[p]) * (P[r + 1] - P[p + 1]) - (P[r] - P[p]) * (P[q + 1] - P[p + 1])
        if (Math.abs(d) < 1e-7) continue
        const u = ((x - P[p]) * (P[r + 1] - P[p + 1]) - (P[r] - P[p]) * (y - P[p + 1])) / d
        const v = ((P[q] - P[p]) * (y - P[p + 1]) - (x - P[p]) * (P[q + 1] - P[p + 1])) / d
        if (!(u >= -1e-6 && v >= -1e-6 && u + v <= 1 + 1e-6)) continue
        const h = P[p + 2] + u * (P[q + 2] - P[p + 2]) + v * (P[r + 2] - P[p + 2])
        if (Math.abs(h - z) <= most && h >= least) return true
      }
    }
  }
  return false
}

// How far a place lies from the way between two of the corners in P.
function beside (P, p, q, x, y) {
  const dx = P[q] - P[p]
  const dy = P[q + 1] - P[p + 1]
  const t = Math.max(0, Math.min(1, ((x - P[p]) * dx + (y - P[p + 1]) * dy) / (dx * dx + dy * dy || 1)))
  return Math.hypot(P[p] + t * dx - x, P[p + 1] + t * dy - y)
}

// Whether a place, (ux, uy) from the joint, lies beyond the line of another way as one sees it from the line of the way `own`: what
// stood out there was the corner of a square end, which is cut off on purpose.
function beyond (ways, count, own, ux, uy) {
  const { dx, dy } = ways[own]
  const t = Math.max(0, ux * dx + uy * dy)
  const ex = t * dx - ux
  const ey = t * dy - uy
  for (let b = 0; b < count; b++) {
    if (b === own) continue
    const by = ways[b]
    const across = by.dx * ey - by.dy * ex
    if (Math.abs(across) < 1e-9) continue
    const k = -(by.dx * uy - by.dy * ux) / across
    if (k > 0 && k < 1 && (ux + k * ex) * by.dx + (uy + k * ey) * by.dy > 0) return true
  }
  return false
}

// Marks the cells where a way is drawn otherwise; how many there are then. (The loops over cells are functions of their own: a long
// function is slow for long before the browser has compiled it.)
function marked (A, B, first, size, changed, cells, count) {
  for (let c = 0; c < size; c++) {
    const before = A[first + c]
    const after = B[first + c]
    // (a line that hangs on another lies a little higher or lower all along)
    if (Math.abs(before - after) < EVEN || (before !== before && after !== after) || changed[c]) continue
    changed[c] = 1
    cells[count++] = c
  }
  return count
}

/** Compares joints one after another; it holds the grids they are drawn on, which grow with the widest. */
export class Judge {
  constructor () { Object.assign(this, { alone: new Drawn(), joined: new Drawn(), changes: [], changed: new Uint8Array(0), cells: new Uint16Array(0) }) }

  /**
   * What the joint of a point changes: { gone, self, step, open }. `ways`: of each { dx, dy, lies, quads, own, cut, open, kerbs }: its direction, whether it lies on the ground, on which
   * sides another deck goes on beside it, its pieces drawn by
   * itself and, for one that goes on, as joined (joints.js `quads`), or for one that ends its `cut`; and `open`, a list of [side,
   * from, to] in metres along it: where it has no parapet when it is joined, but had one. The joint lies at (x, y) and is looked at as far as `reach`.
   * `groundAt`: how high the ground is drawn at a place. What lies on it is always seen, since it is pulled toward the eye (drape.js), what
   * stands only above it: the first metres of a ramp often lie under a bulge of the ground.
   */
  of (ways, x, y, reach, groundAt = null) {
    const { alone, joined, changes } = this
    const n = Math.min(ways.length, ARMS)
    let x0 = Infinity
    let y0 = Infinity
    let x1 = -Infinity
    let y1 = -Infinity
    for (let a = 0; a < n; a++) {
      const { quads, own, cut } = ways[a]
      changes[a] = Boolean(cut) || own !== quads
      alone.laid[a] ??= new Laid()
      joined.laid[a] ??= new Laid()
      plain(quads, alone.laid[a])
      if (cut) cutOff(own, cut, joined.laid[a])
      else plain(own, joined.laid[a])
      for (const { list, length } of [alone.laid[a], joined.laid[a]]) {
        for (let k = 0; k < length; k += 3) {
          if (list[k] < x0) x0 = list[k]
          if (list[k] > x1) x1 = list[k]
          if (list[k + 1] < y0) y0 = list[k + 1]
          if (list[k + 1] > y1) y1 = list[k + 1]
        }
      }
    }
    // no farther than the joint reaches
    ;[x0, y0, x1, y1] = [Math.max(x0, x - reach), Math.max(y0, y - reach), Math.min(x1, x + reach), Math.min(y1, y + reach)]
    const nx = Math.min(MOST, Math.ceil((x1 - x0) / CELL))
    const ny = Math.min(MOST, Math.ceil((y1 - y0) / CELL))
    const grid = { x0, y0, nx, ny }
    alone.lay(n, grid, changes)
    joined.lay(n, grid, changes, alone)
    const size = nx * ny
    let gone = 0
    // the most of it is drawn as before
    if (this.changed.length < size) Object.assign(this, { changed: new Uint8Array(2 * size), cells: new Uint16Array(2 * size) })
    const { changed, cells } = this
    changed.fill(0, 0, size)
    let count = 0
    const A = alone.z
    const B = joined.z
    for (let a = 0; a < n; a++) {
      if (changes[a]) count = marked(A, B, a * size, size, changed, cells, count)
    }
    const goneAt = c => {
      const px = x0 + (c % nx + 0.5) * CELL
      const py = y0 + (Math.floor(c / nx) + 0.5) * CELL
      const ground = groundAt ? groundAt(px, py) : -Infinity
      for (let a = 0; a < n; a++) {
        const h = alone.z[a * size + c]
        if (h !== h || (!ways[a].lies && h < ground)) continue
        let there = false
        for (let b = 0; b < n && !there; b++) there = Math.abs(joined.z[b * size + c] - h) <= OVER && (ways[b].lies || joined.z[b * size + c] >= ground)
        // nor is a seam as thin as a hair a hole
        if (there || beyond(ways, n, a, px - x, py - y) || THICK.some(([ox, oy]) => covered(joined.laid, n, -1, px + ox, py + oy, h, OVER, ways, ground))) continue
        return CELL * CELL
      }
      return 0
    }
    for (let k = 0; k < count; k++) gone += goneAt(cells[k])
    let open = 0
    for (let a = 0; a < n; a++) {
      for (const [side, from, to] of ways[a].open ?? []) {
        const { list: P, along, length } = joined.laid[a]
        for (let k = 0, n2 = 0; k < length; k += 12, n2 += 2) {
          // by the parapet that goes on from its ends nothing looks open
          const s0 = Math.max(from > 0 ? from + BESIDE : 0, along[n2])
          const s1 = Math.min(to - BESIDE, along[n2 + 1])
          if (s1 - s0 < 0.05) continue
          const [p, q] = side ? [k + 3, k + 9] : [k, k + 6]
          const long = Math.hypot(P[q] - P[p], P[q + 1] - P[p + 1])
          if (long < 1e-3) continue
          const ox = (P[q + 1] - P[p + 1]) / long * (side ? 1 : -1)
          const oy = -(P[q] - P[p]) / long * (side ? 1 : -1)
          const parts = Math.ceil((s1 - s0) / CELL)
          for (let i = 0; i < parts; i++) {
            const t = (s0 + (i + 0.5) * (s1 - s0) / parts - along[n2]) / (along[n2 + 1] - along[n2])
            const x = between(P[p], P[q], t)
            const y = between(P[p + 1], P[q + 1], t)
            const z = between(P[p + 2], P[q + 2], t)
            if (!covered(joined.laid, n, a, x + 0.15 * ox, y + 0.15 * oy, z) && !covered(joined.laid, n, a, x + 0.4 * ox, y + 0.4 * oy, z)) open += (s1 - s0) / parts
          }
        }
      }
    }
    // The parapets that are left out now, by places on them: one that ran within another deck guarded the edge of that, which has a kerb
    // alone because of the deck that comes in.
    const left = []
    for (let a = 0; a < n; a++) {
      for (const [side, from, to] of ways[a].open ?? []) {
        const { list: Q, along, length } = alone.laid[a]
        for (let k = 0, m = 0; k < length; k += 12, m += 2) {
          for (let s = Math.max(from, along[m]) + CELL / 2; s < Math.min(to, along[m + 1], reach); s += CELL) {
            const t = (s - along[m]) / (along[m + 1] - along[m])
            const [p, q] = side ? [k + 3, k + 9] : [k, k + 6]
            left.push(between(Q[p], Q[q], t), between(Q[p + 1], Q[q + 1], t))
          }
        }
      }
    }
    const guarded = (x, y) => { for (let k = 0; k < left.length; k += 2) if (Math.hypot(left[k] - x, left[k + 1] - y) < GUARD) return true; return false }
    // An edge that had only a kerb, or nothing, since another deck goes on beside it: it is open where it has moved away from that, or
    // where such a parapet guarded it.
    for (let a = 0; a < n; a++) {
      for (let side = 0; side < 2; side++) {
        if (!ways[a].kerbs?.[side] || (!changes[a] && !left.length)) continue
        const { list: P, along, length } = joined.laid[a]
        const { list: Q, length: before } = alone.laid[a]
        for (let k = 0, m = 0; k < length && along[m] < reach; k += 12, m += 2) {
          const [p, q] = side ? [k + 3, k + 9] : [k, k + 6]
          const long = Math.hypot(P[q] - P[p], P[q + 1] - P[p + 1])
          if (long < 1e-3) continue
          const ox = (P[q + 1] - P[p + 1]) / long * (side ? 1 : -1)
          const oy = -(P[q] - P[p]) / long * (side ? 1 : -1)
          const parts = Math.ceil(long / CELL)
          for (let i = 0; i < parts; i++) {
            const t = (i + 0.5) / parts
            if (between(along[m], along[m + 1], t) > reach) break
            const x = between(P[p], P[q], t)
            const y = between(P[p + 1], P[q + 1], t)
            const z = between(P[p + 2], P[q + 2], t)
            let moved = true
            for (let b = 0; b < before && moved; b += 12) moved = beside(Q, side ? b + 3 : b, side ? b + 9 : b + 6, x, y) > MOVED
            if ((moved || guarded(x, y)) && !covered(joined.laid, n, a, x + 0.15 * ox, y + 0.15 * oy, z) && !covered(joined.laid, n, a, x + 0.4 * ox, y + 0.4 * oy, z)) open += long / parts
          }
        }
      }
    }
    return { gone, self: joined.self - alone.self, step: count ? joined.steps(n, nx, ny, cells, changed, count) - alone.steps(n, nx, ny, cells, changed, count) : 0, open }
  }
}
