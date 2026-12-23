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
   * { plane, from }, no visit where the squared distance is from[plane[cell]] or more. */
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
          if (d2 <= reach * reach && !(skip && d2 >= skip.from[skip.plane[j * w + i]])) visit(j * w + i, Math.sqrt(d2))
        }
      }
    }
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

/**
 * How open the water is around every place, from 0 on land over a half at a straight shore to
 * 255 in the middle of a wide water: the share of water within some 200 m, over cells of about
 * 16 m. `wet`: 1 per cell of `raster` that is water. Returns { pixels, w, h, cell, x0, y0 }.
 */
export function openWater (wet, raster) {
  const n = Math.max(1, Math.round(16 / raster.cell))
  const w = Math.ceil(raster.w / n)
  const h = Math.ceil(raster.h / n)
  const share = new Float32Array(w * h)
  const inside = new Float32Array(w * h)
  for (let j = 0, k = 0; j < raster.h; j++) {
    for (let c = Math.floor(j / n) * w, i = 0; i < raster.w; c++) {
      const end = Math.min(raster.w, i + n)
      let sum = 0
      inside[c] += end - i
      for (; i < end; i++, k++) sum += wet[k]
      share[c] += sum
    }
  }
  blur(share, w, h, 5, 2)
  blur(inside, w, h, 5, 2)
  return { pixels: Uint8Array.from(share, (v, k) => Math.round(255 * v / inside[k])), w, h, cell: raster.cell * n, x0: raster.x0, y0: raster.y0 }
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
 * How far every cell lies from the nearest shore of the given water polygons, as bytes
 * (0: SHORE_LAND metres or more on land, the most: SHORE_WATER metres or more out), exact at the
 * centres of the cells. Water polygons that touch share no shore, and the edges along the
 * map's own cut are none either.
 */
export function shoreField (layer, unit, raster, extent) {
  const wet = new Uint8Array(raster.length)
  for (let f = 0; f < layer.featureCount; f++) raster.scan(layer, f, unit, (a, b) => wet.fill(1, a, b))
  const far = new Uint8Array(raster.length).fill(255)
  const touch = (cell, d) => {
    const v = Math.min(255, Math.round(d * 5))
    if (v < far[cell]) far[cell] = v
  }
  // a little over the squared distance from which a cell of that value is not lowered
  const skip = { plane: far, from: Float64Array.from({ length: 256 }, (_, v) => (v === 255 ? Infinity : Math.max(0, (v - 0.5) / 5) ** 2 * (1 + 1e-9))) }
  const [west, south, east, north] = extent
  const isWet = (x, y) => {
    const k = raster.at(x, y)
    return k < 0 || wet[k] === 1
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
        if (isWet(mx + nx, my + ny) && isWet(mx - nx, my - ny)) continue
        raster.near(x1 + (x2 - x1) * k / pieces, y1 + (y2 - y1) * k / pieces, x1 + (x2 - x1) * (k + 1) / pieces, y1 + (y2 - y1) * (k + 1) / pieces, SHORE_WATER, touch, skip)
      }
    }
  }
  for (let k = 0; k < far.length; k++) {
    const d = far[k] / 5
    const signed = wet[k] ? d : -d
    far[k] = Math.max(0, Math.min(255, Math.round((signed + SHORE_LAND) * SHORE_STEPS)))
  }
  return { field: far, wet }
}
