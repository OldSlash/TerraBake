// A bit per quarter-degree cell, west to east and south to north. This matches
// the native streaming planner and stays the same size at global scale.
import { pointAt, screenOf } from './basemap.js'

const W = 1440
const H = 720
const clamp = (n, max) => Math.min(max - 1, Math.max(0, Math.floor(n)))
const col = lon => clamp((lon + 180) * 4, W)
const row = lat => clamp((lat + 90) * 4, H)
const bounds = new WeakMap()

// Inventory entries are immutable. Reuse their geographic extent across strokes.
function cellBounds (cell) {
  let result = bounds.get(cell)
  if (!result) {
    const xs = cell.corners.map(p => p[0])
    const ys = cell.corners.map(p => p[1])
    result = {
      left: col(Math.max(cell.id[0], Math.min(...xs))),
      right: col(Math.min(cell.id[0] + 1 - 1e-10, Math.max(...xs))),
      bottom: row(Math.min(...ys)),
      top: row(Math.max(...ys))
    }
    bounds.set(cell, result)
  }
  return result
}

export class Region {
  constructor (source = new Uint8Array(W * H / 8)) {
    if (source.length !== W * H / 8) throw new Error('Invalid world selection')
    this.bytes = source.slice()
    this.count = 0
    this.area = 0
    // Spherical area for a preview only. Published tiles use the strip projection.
    this.areas = Array.from({ length: H }, (_, y) => {
      const sin = i => Math.sin((i / 4 - 90) * Math.PI / 180)
      return 6371 ** 2 * Math.PI / 720 * (sin(y + 1) - sin(y))
    })
    for (let i = 0; i < this.bytes.length; i++) {
      let b = this.bytes[i]
      while (b) {
        this.count++
        this.area += this.areas[Math.floor(i * 8 / W)]
        b &= b - 1
      }
    }
  }

  static decode (data) {
    return new Region(Uint8Array.from(atob(data), c => c.charCodeAt(0)))
  }

  encode () {
    let binary = ''
    for (let i = 0; i < this.bytes.length; i += 8192) binary += String.fromCharCode(...this.bytes.subarray(i, i + 8192))
    return btoa(binary)
  }

  get (x, y) {
    const bit = y * W + x
    return Boolean(this.bytes[bit >> 3] & (1 << (bit & 7)))
  }

  contains (lon, lat) {
    return this.get(col(lon), row(lat))
  }

  set (x, y, value) {
    if (this.get(x, y) === value) return
    const bit = y * W + x
    this.bytes[bit >> 3] ^= 1 << (bit & 7)
    this.count += value ? 1 : -1
    this.area += this.areas[y] * (value ? 1 : -1)
    if (this.pixels) this.pixels[(H - 1 - y) * W + x] = value ? 0x65db5624 : 0
    this.dirty = true
  }

  // At detail scale a geographic cell selects the grid squares that it meets.
  covers (cell, touched) {
    if ((!touched && !this.count) || !cell.corners) return false
    const { left, right, bottom, top } = cellBounds(cell)
    for (let y = bottom; y <= top; y++) {
      for (let x = left; x <= right; x++) {
        if (touched ? touched.has(y * W + x) : this.get(x, y)) return true
      }
    }
    return false
  }

  stamp (view, [x, y], radius, value, touched) {
    const [lon, lat] = pointAt(view, x, y)
    if (Math.abs(lon) > 180 || Math.abs(lat) > 85.052) return
    const north = pointAt(view, x, y - radius)[1]
    const south = pointAt(view, x, y + radius)[1]
    for (let j = south <= -85.051 ? 0 : row(south); j <= (north >= 85.051 ? H - 1 : row(north)); j++) {
      const dy = screenOf(view, 0, (j + 0.5) / 4 - 90)[1] - y
      if (Math.abs(dy) > radius && j !== row(lat)) continue
      const width = Math.sqrt(Math.max(0, radius ** 2 - dy ** 2)) * 360 / view.scale
      for (let i = col(lon - width); i <= col(lon + width); i++) {
        this.set(i, j, value)
        touched?.add(j * W + i)
      }
    }
  }

  draw (ctx, view, progress = null) {
    if (!this.count) return
    const current = progress?.block
    const key = progress?.phase === 'done' ? 'done' : current?.join() || (progress ? 'queued' : 'selection')
    if (!this.bitmap) {
      this.bitmap = document.createElement('canvas')
      this.bitmap.width = W
      this.bitmap.height = H
      this.image = this.bitmap.getContext('2d').createImageData(W, H)
      this.pixels = new Uint32Array(this.image.data.buffer)
    }
    if (key !== this.key) {
      this.key = key
      // Planner order is longitude strip first, then four-degree bands south to north.
      const band = current ? (current[0] + 180) * 45 + (current[1] + 90) / 4 : -1
      for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
          if (!this.get(x, y)) continue
          const index = Math.floor(x / 4) * 45 + Math.floor(y / 16)
          this.pixels[(H - 1 - y) * W + x] = !progress ? 0x65db5624
            : key === 'done' || index < band ? 0x89608005 : index === band ? 0xd0005bc3 : 0x61b55276
        }
      }
      this.dirty = true
    }
    if (this.dirty) {
      this.bitmap.getContext('2d').putImageData(this.image, 0, 0)
      this.dirty = false
    }
    const left = screenOf(view, -180, 0)[0]
    ctx.save()
    ctx.imageSmoothingEnabled = false
    const last = row(pointAt(view, 0, 0)[1])
    for (let j = row(pointAt(view, 0, view.height)[1]); j <= last; j++) {
      const top = screenOf(view, 0, (j + 1) / 4 - 90)[1]
      const bottom = screenOf(view, 0, j / 4 - 90)[1]
      ctx.drawImage(this.bitmap, 0, H - 1 - j, W, 1, left, top, view.scale, bottom - top)
    }
    ctx.restore()
  }
}

export function selected (grid, cell, key = cell.id.join()) {
  return grid.selection.has(key) || (!grid.omit?.has(key) && Boolean(grid.mask?.covers(cell)))
}

export function toggleTile (grid, cell, add) {
  const key = cell.id.join()
  grid.selection.delete(key)
  grid.omit.delete(key)
  if (Boolean(grid.mask.covers(cell)) !== add) (add ? grid.selection : grid.omit).set(key, cell)
}

export function regional (grid) {
  if (grid.mask?.count || grid.omit?.size || grid.selection.size > grid.limit) return true
  const cells = [...grid.selection.values()]
  if (cells.length < 2 || cells.some(c => !c.corners)) return false
  const points = cells.flatMap(c => c.corners)
  const xs = points.map(p => p[0])
  const ys = points.map(p => p[1])
  return Math.max(...xs) - Math.min(...xs) > 1 || Math.max(...ys) - Math.min(...ys) > 1
}

const projections = new WeakMap()

// A fresh inventory has a fresh Map. Both picking and drawing use these screen coordinates.
export function projectedStrips (cells, view) {
  const previous = projections.get(cells)
  if (previous?.view === view && previous.count === cells.size) return previous.strips
  const strips = new Map()
  for (const [key, cell] of cells) {
    const strip = cell.id[0]
    let group = strips.get(strip)
    if (!group) {
      const left = screenOf(view, strip, 0)[0]
      const right = screenOf(view, strip + 1, 0)[0]
      group = { left, right, tiles: [] }
      strips.set(strip, group)
    }
    const points = cell.corners.map(c => screenOf(view, ...c))
    const x = (points[0][0] + points[2][0]) / 2
    const y = (points[0][1] + points[2][1]) / 2
    const xs = points.map(p => p[0])
    const ys = points.map(p => p[1])
    group.tiles.push({
      key, cell, points, x, y,
      minX: Math.min(...xs) - 3, maxX: Math.max(...xs) + 3,
      minY: Math.min(...ys) - 3, maxY: Math.max(...ys) + 3
    })
  }
  projections.set(cells, { view, count: cells.size, strips })
  return strips
}

function strokeTiles (grid, view, from, to, erase, radius, n) {
  // Test the closest interpolated stamp once, even for a very long pointer jump.
  const dx = to[0] - from[0]
  const dy = to[1] - from[1]
  const length2 = dx * dx + dy * dy
  const left = Math.min(from[0], to[0]) - radius
  const right = Math.max(from[0], to[0]) + radius
  const top = Math.min(from[1], to[1]) - radius
  const bottom = Math.max(from[1], to[1]) + radius
  for (const group of projectedStrips(grid.cells, view).values()) {
    for (const { cell, x, y } of group.tiles) {
      if (x < left || x > right || y < top || y > bottom) continue
      const along = length2 ? ((x - from[0]) * dx + (y - from[1]) * dy) / length2 : 0
      const step = Math.min(n, Math.max(0, Math.round(n * along)))
      if (Math.hypot(x - (from[0] + dx * step / n), y - (from[1] + dy * step / n)) <= radius) {
        toggleTile(grid, cell, !erase)
      }
    }
  }
}

export function strokeRegion (grid, view, from, to, erase) {
  const radius = grid.brush / 2
  const distance = Math.hypot(to[0] - from[0], to[1] - from[1])
  const n = Math.max(1, Math.ceil(distance / Math.max(1, radius / 2)))
  if (!grid.zoom) return strokeTiles(grid, view, from, to, erase, radius, n)
  const touched = grid.omit.size || grid.selection.size ? new Set() : null
  for (let step = 0; step <= n; step++) {
    const p = from.map((v, i) => v + (to[i] - v) * step / n)
    grid.mask.stamp(view, p, radius, !erase, touched)
  }
  if (touched) {
    for (const overrides of [grid.omit, grid.selection]) {
      for (const [key, cell] of overrides) {
        if (grid.mask.covers(cell, touched)) overrides.delete(key)
      }
    }
  }
}
