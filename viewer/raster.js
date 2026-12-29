// Fields over the map on a regular grid, computed from the layers' outlines: which cells a
// polygon or a line covers, how far a cell lies from a shore, the mean of a field around a
// cell. Rows run south to north, cells west to east, coordinates in scene metres (y north).
// Pure functions over the reader's arrays, so they are tested under Node.

// Where the edges of the outline being scanned cross each row.
const crossings = []

export class Raster {
  /** The grid over `extent` ([west, south, east, north] in metres), at most `limit` cells a
   * side: the cell grows past `cell` metres when the extent needs it. */
  constructor (extent, cell, limit = 4096) {
    const [west, south, east, north] = extent
    this.cell = Math.max(cell, (east - west) / limit, (north - south) / limit)
    this.x0 = west
    this.y0 = south
    this.w = Math.max(1, Math.ceil((east - west) / this.cell - 1e-9))
    this.h = Math.max(1, Math.ceil((north - south) / this.cell - 1e-9))
    this.low = 0
    this.high = this.h - 1
  }

  /** The same grid, `scan` and `near` visiting only the cells of the rows from `low` to `high`. */
  band (low, high) {
    return Object.assign(Object.create(Raster.prototype), this, { low: Math.max(0, low), high: Math.min(this.h - 1, high) })
  }

  get length () { return this.w * this.h }

  /** The first cell of the rows of a band, and how many cells they have: what is only read there is
   * held for them alone, cell k at k - `first`. */
  get first () { return this.low * this.w }
  get size () { return Math.max(0, this.high - this.low + 1) * this.w }

  /** The cell holding a point, or -1 outside the grid. */
  at (x, y) {
    const i = Math.floor((x - this.x0) / this.cell)
    const j = Math.floor((y - this.y0) / this.cell)
    return i < 0 || j < 0 || i >= this.w || j >= this.h ? -1 : j * this.w + i
  }

  /** The cells whose centre lies in feature f of a polygon layer, by the even-odd rule over
   * all its rings, as runs: visit(first, end) over the cells of one row. */
  scan (layer, f, unit, visit) {
    // (`visit` must not scan itself: the lists of crossings are kept between calls)
    const { cell, w } = this
    const parts = layer.partOffsets
    const from = layer.vertexOffsets[parts[f]]
    const to = layer.vertexOffsets[parts[f + 1]]
    let low = Infinity
    let high = -Infinity
    for (let v = from; v < to; v++) {
      if (layer.y[v] < low) low = layer.y[v]
      if (layer.y[v] > high) high = layer.y[v]
    }
    const row = y => (y * unit - this.y0) / cell - 0.5
    const j0 = Math.max(this.low, Math.ceil(row(low)))
    const j1 = Math.min(this.high, Math.ceil(row(high)) - 1)
    if (j1 < j0) return
    const rows = crossings
    while (rows.length < j1 - j0 + 1) rows.push([])
    for (let j = j0; j <= j1; j++) rows[j - j0].length = 0
    for (let p = parts[f]; p < parts[f + 1]; p++) {
      const a = layer.vertexOffsets[p]
      const b = layer.vertexOffsets[p + 1]
      for (let v = a; v < b; v++) {
        const n = v + 1 < b ? v + 1 : a
        let ya = row(layer.y[v])
        let yb = row(layer.y[n])
        if (ya === yb) continue
        let xa = (layer.x[v] * unit - this.x0) / cell - 0.5
        let xb = (layer.x[n] * unit - this.x0) / cell - 0.5
        if (ya > yb) [ya, yb, xa, xb] = [yb, ya, xb, xa]
        const slope = (xb - xa) / (yb - ya)
        const end = Math.min(j1, Math.ceil(yb) - 1)
        for (let j = Math.max(j0, Math.ceil(ya)); j <= end; j++) rows[j - j0].push(xa + (j - ya) * slope)
      }
    }
    for (let j = j0; j <= j1; j++) {
      const xs = rows[j - j0]
      if (xs.length > 2) xs.sort((p, q) => p - q)
      else if (xs[0] > xs[1]) xs.reverse()
      for (let k = 0; k + 1 < xs.length; k += 2) {
        const i0 = Math.max(0, Math.ceil(xs[k]))
        const i1 = Math.min(w, Math.ceil(xs[k + 1]))
        if (i1 > i0) visit(j * w + i0, j * w + i1)
      }
    }
  }

  /** Every cell whose centre lies within `reach` metres of a straight piece of a line:
   * visit(cell, distance). Long pieces are cut so that their boxes stay small. `skip`:
   * { plane, first, from }, no visit where the squared distance is from[plane[cell - first]] or more. */
  near (x1, y1, x2, y2, reach, visit, skip = null) {
    const { cell, w } = this
    if ((Math.max(y1, y2) + reach - this.y0) / cell < this.low || (Math.min(y1, y2) - reach - this.y0) / cell > this.high + 1) return
    const n = Math.max(1, Math.ceil(Math.hypot(x2 - x1, y2 - y1) / Math.max(20, reach)))
    for (let k = 0; k < n; k++) {
      const ax = x1 + (x2 - x1) * k / n
      const ay = y1 + (y2 - y1) * k / n
      const dx = (x2 - x1) / n
      const dy = (y2 - y1) / n
      const length2 = dx * dx + dy * dy
      const i0 = Math.max(0, Math.ceil((Math.min(ax, ax + dx) - reach - this.x0) / cell - 0.5))
      const i1 = Math.min(w - 1, Math.floor((Math.max(ax, ax + dx) + reach - this.x0) / cell - 0.5))
      const j0 = Math.max(this.low, Math.ceil((Math.min(ay, ay + dy) - reach - this.y0) / cell - 0.5))
      const j1 = Math.min(this.high, Math.floor((Math.max(ay, ay + dy) + reach - this.y0) / cell - 0.5))
      for (let j = j0; j <= j1; j++) {
        const py = this.y0 + (j + 0.5) * cell - ay
        for (let i = i0; i <= i1; i++) {
          const px = this.x0 + (i + 0.5) * cell - ax
          const t = length2 > 0 ? Math.max(0, Math.min(1, (px * dx + py * dy) / length2)) : 0
          const ex = px - t * dx
          const ey = py - t * dy
          const d2 = ex * ex + ey * ey
          if (d2 <= reach * reach && !(skip && d2 >= skip.from[skip.plane[j * w + i - skip.first]])) visit(j * w + i, Math.sqrt(d2))
        }
      }
    }
  }
}

/** Every edge of the rings of feature f: visit(x1, y1, x2, y2), in metres. */
export function eachEdge ({ x, y, partOffsets, vertexOffsets }, f, unit, visit) {
  for (let p = partOffsets[f]; p < partOffsets[f + 1]; p++) {
    const to = vertexOffsets[p + 1]
    for (let v = vertexOffsets[p], w = to - 1; v < to; w = v++) visit(x[w] * unit, y[w] * unit, x[v] * unit, y[v] * unit)
  }
}
/** So far from an edge a cell of a grid lies that may hold a trunk on the edge (m): half its diagonal and half a trunk. */
export const edgeReach = cell => cell * Math.SQRT1_2 + 0.4

/** Yes or no for each of `n` cells, eight to a byte. */
export class Bits {
  constructor (n) { this.words = new Uint32Array((n + 31) >>> 5) }

  has (k) { return (this.words[k >>> 5] >>> (k & 31) & 1) === 1 }
  clear (k) { this.words[k >>> 5] &= ~(1 << (k & 31)) }

  /** The cells from `a` up to `b`, that one not among them, all yes or all no. */
  fill (yes, a, b) {
    const { words } = this
    const put = (word, mask) => { words[word] = yes ? words[word] | mask : words[word] & ~mask }
    if (b <= a) return
    const first = a >>> 5
    const last = (b - 1) >>> 5
    const head = -1 << (a & 31)
    const tail = -1 >>> (31 - ((b - 1) & 31))
    if (first === last) return put(first, head & tail)
    put(first, head)
    words.fill(yes ? 0xffffffff : 0, first + 1, last)
    put(last, tail)
  }
}

/** The mean of a field over a square of 2 · radius + 1 cells around every cell, `passes`
 * times over; beyond the edges the field is 0. Writes into the field and returns it. */
export function blur (field, w, h, radius, passes = 2) {
  const scale = 1 / (2 * radius + 1)
  const from = new Float32Array(field.length)
  const line = new Float32Array(w)
  const sums = new Float64Array(w)
  // where a cell leaves the square behind before another comes in ahead, or neither does
  const head = Math.min(radius + 1, w)
  const tail = Math.max(head, w - radius)
  for (let p = 0; p < passes; p++) {
    for (let start = 0; start < w * h; start += w) {
      let sum = 0
      for (let i = 0; i < Math.min(radius, w); i++) sum += field[start + i]
      for (let i = 0; i < head; i++) {
        if (i + radius < w) sum += field[start + i + radius]
        line[i] = sum * scale
      }
      for (let i = head; i < tail; i++) {
        sum += field[start + i + radius]
        sum -= field[start + i - radius - 1]
        line[i] = sum * scale
      }
      for (let i = tail; i < w; i++) {
        sum -= field[start + i - radius - 1]
        line[i] = sum * scale
      }
      from.set(line, start)
    }
    // the same down every column, all columns side by side: memory is read in its order
    sums.fill(0)
    for (let j = 0; j < Math.min(radius, h); j++) for (let i = 0; i < w; i++) sums[i] += from[j * w + i]
    for (let j = 0; j < h; j++) {
      const at = j * w
      const next = (j + radius) * w
      const gone = (j - radius - 1) * w
      const comes = j + radius < h
      if (comes && gone >= 0) {
        for (let i = 0; i < w; i++) {
          const sum = sums[i] + from[next + i] - from[gone + i]
          sums[i] = sum
          field[at + i] = sum * scale
        }
        continue
      }
      if (comes) for (let i = 0; i < w; i++) sums[i] += from[next + i]
      if (gone >= 0) for (let i = 0; i < w; i++) sums[i] -= from[gone + i]
      for (let i = 0; i < w; i++) field[at + i] = sums[i] * scale
    }
  }
  return field
}

/**
 * The patches of a field above `level` smaller than `least` cells lowered below it, and the
 * gaps in larger ones smaller than `gap` cells raised above it, by `off`; in place. Cells
 * touch along their sides.
 */
export function tidy (field, w, h, level, least, gap, off) {
  const seen = new Uint8Array(w * h)
  const stack = new Int32Array(w * h)
  for (const [above, limit] of [[true, least], [false, gap]]) {
    seen.fill(0)
    for (let first = 0; first < field.length; first++) {
      if (seen[first] || field[first] > level !== above) continue
      let n = 0
      let end = 1
      stack[0] = first
      seen[first] = 1
      while (n < end) {
        const k = stack[n++]
        const i = k % w
        for (const q of [i > 0 ? k - 1 : -1, i + 1 < w ? k + 1 : -1, k - w, k + w]) {
          if (q < 0 || q >= field.length || seen[q] || field[q] > level !== above) continue
          seen[q] = 1
          stack[end++] = q
        }
      }
      if (end >= limit) continue
      for (let k = 0; k < end; k++) field[stack[k]] = above ? level - off : level + off
    }
  }
  return field
}

/** The parts of a map, in squares of some 80 m, where something is that others may lie beside: what
 * lies beside none of it need not be looked at. Boxes in metres. */
export class Squares {
  constructor ([west, south, east, north], size = 80) {
    Object.assign(this, { west, south, size, w: Math.max(1, Math.ceil((east - west) / size)), h: Math.max(1, Math.ceil((north - south) / size)) })
    this.there = new Uint8Array(this.w * this.h)
  }

  /** The box of some vertices of a layer, or `false` for none of them: [x1, y1, x2, y2]. */
  static box (layer, from, to, unit) {
    let x1 = Infinity
    let y1 = Infinity
    let x2 = -Infinity
    let y2 = -Infinity
    for (let v = from; v < to; v++) {
      const x = layer.x[v]
      const y = layer.y[v]
      if (x < x1) x1 = x
      if (x > x2) x2 = x
      if (y < y1) y1 = y
      if (y > y2) y2 = y
    }
    return [x1 * unit, y1 * unit, x2 * unit, y2 * unit]
  }

  /** Something lies in this box. */
  add ([x1, y1, x2, y2]) { this.#over(x1, y1, x2, y2, true) }

  /** Whether something may lie within `more` metres of this box. */
  beside ([x1, y1, x2, y2], more = 0) { return this.#over(x1 - more, y1 - more, x2 + more, y2 + more, false) }

  /** The same for feature f of a layer: asked of every house and road of a city, so without a box. */
  besideFeature (layer, f, unit, more = 0) {
    const { x, y, vertexOffsets, partOffsets } = layer
    const to = vertexOffsets[partOffsets[f + 1]]
    let v = vertexOffsets[partOffsets[f]]
    let x1 = x[v]
    let y1 = y[v]
    let x2 = x1
    let y2 = y1
    for (v++; v < to; v++) {
      const a = x[v]
      const b = y[v]
      if (a < x1) x1 = a
      else if (a > x2) x2 = a
      if (b < y1) y1 = b
      else if (b > y2) y2 = b
    }
    return this.#over(x1 * unit - more, y1 * unit - more, x2 * unit + more, y2 * unit + more, false)
  }

  /** Whether something may lie within `more` metres of a piece of a line. */
  besideLine (x1, y1, x2, y2, more) {
    return this.#over(Math.min(x1, x2) - more, Math.min(y1, y2) - more, Math.max(x1, x2) + more, Math.max(y1, y2) + more, false)
  }

  #over (x1, y1, x2, y2, mark) {
    const { west, south, size, w, h, there } = this
    const i0 = Math.max(0, Math.min(w - 1, Math.floor((x1 - west) / size)))
    const i1 = Math.max(0, Math.min(w - 1, Math.floor((x2 - west) / size)))
    const j0 = Math.max(0, Math.min(h - 1, Math.floor((y1 - south) / size)))
    const j1 = Math.max(0, Math.min(h - 1, Math.floor((y2 - south) / size)))
    for (let j = j0; j <= j1; j++) {
      for (let k = j * w + i0, end = j * w + i1; k <= end; k++) {
        if (mark) there[k] = 1
        else if (there[k]) return true
      }
    }
    return false
  }
}

/**
 * The outline of an area as a soft field, from 0 well outside over a half on a straight edge to
 * 255 inside: the share of the area near by, half of it close by and half within a wider reach,
 * so that corners are rounded and a narrow strip still holds its middle. `mask`: 1 per cell of
 * a grid w x h that is covered; `near` and `wide`: the two reaches in cells. The grid's own
 * edges are no outline. `insides`: kept between calls over the same grid with the same reaches,
 * so that what is the same for every mask is worked out once.
 */
export function softCover (mask, w, h, near, wide, insides = new Map()) {
  const out = new Float32Array(w * h)
  for (const reach of [near, wide]) {
    const share = blur(Float32Array.from(mask), w, h, reach, 2)
    let inside = insides.get(reach)
    if (!inside) insides.set(reach, inside = blur(new Float32Array(w * h).fill(1), w, h, reach, 2))
    for (let k = 0; k < out.length; k++) out[k] += share[k] / inside[k] / 2
  }
  const bytes = new Uint8Array(w * h)
  for (let k = 0; k < bytes.length; k++) bytes[k] = Math.round(255 * out[k])
  return bytes
}

// The shore field: metres from the shore, water above 0, in quarter metres from SHORE_LAND.
export const SHORE_LAND = 12
export const SHORE_WATER = 51
export const SHORE_STEPS = 4

/**
 * How far every cell lies from the nearest shore of the given water polygons: { wet, far, first } (the
 * rows of a band alone, cell k at k - `first`), 1 for a cell that is water and the metres in fifths, 255 for more than `reach`, exact at the centres of the
 * cells; `shoreAt` reads them. Water polygons that touch share no shore, and the edges along the
 * map's own cut are none either. Of a band of a raster only its rows are worked out, and with
 * `matters` (Squares) only what lies in them.
 */
export function shoreField (layer, unit, raster, extent, reach = SHORE_WATER, matters = null) {
  // of a band of the grid also the rows from which a shore reaches into it
  const around = Math.ceil((reach + 2 * raster.cell) / raster.cell)
  const wide = raster.band(raster.low - around, raster.high + around)
  const { first } = wide
  const wet = new Uint8Array(wide.size)
  for (let f = 0; f < layer.featureCount; f++) if (!matters || matters.besideFeature(layer, f, unit, reach + 2 * raster.cell)) wide.scan(layer, f, unit, (a, b) => wet.fill(1, a - first, b - first))
  const far = new Uint8Array(wide.size).fill(255)
  const touch = (cell, d) => {
    const v = Math.min(255, Math.round(d * 5))
    if (v < far[cell - first]) far[cell - first] = v
  }
  // a little over the squared distance from which a cell of that value is not lowered
  const skip = { plane: far, first, from: Float64Array.from({ length: 256 }, (_, v) => (v === 255 ? Infinity : Math.max(0, (v - 0.5) / 5) ** 2 * (1 + 1e-9))) }
  const [west, south, east, north] = extent
  const isWet = (x, y) => {
    const k = raster.at(x, y)
    return k < 0 || wet[k - first] === 1
  }
  const off = raster.cell * 0.9
  for (let p = 0; p < layer.partOffsets[layer.featureCount]; p++) {
    const a = layer.vertexOffsets[p]
    const b = layer.vertexOffsets[p + 1]
    for (let v = a; v < b; v++) {
      const n = v + 1 < b ? v + 1 : a
      const x1 = layer.x[v] * unit
      const y1 = layer.y[v] * unit
      const x2 = layer.x[n] * unit
      const y2 = layer.y[n] * unit
      const length = Math.hypot(x2 - x1, y2 - y1)
      if (!(length > 0)) continue
      const pieces = Math.ceil(length / 20)
      const nx = -(y2 - y1) / length * off
      const ny = (x2 - x1) / length * off
      for (let k = 0; k < pieces; k++) {
        const t = (k + 0.5) / pieces
        const mx = x1 + (x2 - x1) * t
        const my = y1 + (y2 - y1) * t
        if (mx - west < 1 || my - south < 1 || east - mx < 1 || north - my < 1) continue
        // too far from the band to reach into it
        const row = (my - raster.y0) / raster.cell
        if (row < raster.low - around || row > raster.high + 1 + around) continue
        if (matters && !matters.besideLine(mx, my, mx, my, reach + 12)) continue
        if (isWet(mx + nx, my + ny) && isWet(mx - nx, my - ny)) continue
        raster.near(x1 + (x2 - x1) * k / pieces, y1 + (y2 - y1) * k / pieces, x1 + (x2 - x1) * (k + 1) / pieces, y1 + (y2 - y1) * (k + 1) / pieces, reach, touch, skip)
      }
    }
  }
  return { wet, far, first }
}

/** How far cell k lies from the shore, as bytes: 0 for SHORE_LAND metres or more on land. */
export const shoreAt = ({ wet, far, first }, k) => Math.max(0, Math.min(255, Math.round(((wet[k - first] ? far[k - first] : -far[k - first]) / 5 + SHORE_LAND) * SHORE_STEPS)))
