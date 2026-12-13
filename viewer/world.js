// The service owns the tile inventory. Projection here is only for picking and navigation.
import { forwardOf, inverseOf } from './projection.js'
import { pointAt } from './basemap.js'
import { projectedStrips, regional, selected as includes, toggleTile } from './regions.js'

const system = strip => ({
  projection: 'transverse-mercator', ellipsoid: 'WGS84', scale_factor: 1,
  longitude_of_origin: strip + 0.5, latitude_of_origin: 0
})

export function centre ([strip, i, j], edge) {
  return inverseOf(system(strip))((i + 0.5) * edge, (j + 0.5) * edge)
}

export function cellAt (lon, lat, edge) {
  const strip = Math.floor(lon)
  const [x, y] = forwardOf(system(strip))(lon, lat)
  return [strip, Math.floor(x / edge), Math.floor(y / edge)]
}

export function viewport (view) {
  const [w, n] = pointAt(view, 0, 0)
  const [e, s] = pointAt(view, view.width, view.height)
  return [Math.max(-180, w), Math.max(-85.05112878, s), Math.min(180, e), Math.min(85.05112878, n)]
}

// Sample fast pointer movements between events. The operation stays fixed throughout a stroke.
export function paint (grid, from, to, erase) {
  const steps = Math.max(1, Math.ceil(Math.hypot(to[0] - from[0], to[1] - from[1]) / 3))
  for (let n = 1; n <= steps; n++) {
    const [x, y] = from.map((v, k) => v + (to[k] - v) * n / steps)
    if (x < 0 || y < 0 || x >= grid.view.width || y >= grid.view.height) continue
    const key = cellAt(...pointAt(grid.view, x, y), grid.edge).join()
    const cell = grid.cells.get(key)
    if (!cell) continue
    if (grid.mask) toggleTile(grid, cell, !erase)
    else if (erase) grid.selection.delete(key)
    else grid.selection.set(key, cell)
  }
}

export function worldRequest (grid, form, dir, replace) {
  const body = { ...form.request(), baked_dir: dir.trim(), size_m: grid.edge, replace, world: [...grid.selection.values()].map(cell => cell.id) }
  if (regional(grid)) Object.assign(body, {
    mask: grid.mask.encode(), omit: [...grid.omit.values()].map(c => c.id), again: Boolean(grid.again)
  })
  return body
}

export function progress (run) {
  const tiles = new Map()
  if (run?.state !== 'waiting' && run?.state !== 'running') return tiles
  for (const id of run.progress?.active || []) tiles.set(id.join(), 'active')
  for (const step of run.steps) {
    if (!step.tile) continue
    if (step.state === 'done' && run.state === 'running') tiles.set(step.tile.join(), 'done')
    if (step.state === 'running') tiles.set(step.tile.join(), 'active')
    if (step.state === 'waiting') tiles.set(step.tile.join(), 'queued')
  }
  return tiles
}

export function coverage (cells, stages) {
  let published = 0
  let damaged = 0
  for (const [key, cell] of cells) {
    if (cell.done || stages.get(key) === 'done') published++
    else if (cell.exists) damaged++
  }
  return { published, damaged }
}

const colours = { selected: '#2456db', done: '#058060', active: '#c35b00', queued: '#7652b5', damaged: '#bf3044' }
const signs = { selected: '+', done: '✓', active: '●', queued: '…', damaged: '!' }

const buffers = new WeakMap()

// Keep a transparent layer per live inventory. A brush changes a few squares
// at a time, so repaint only the affected rectangle and its intersecting edges.
export function drawGrid (target, view, grid, stages) {
  if (!grid.cells.size) return
  const strips = projectedStrips(grid.cells, view)
  const dpr = target.getTransform().a
  let buffer = buffers.get(grid.cells)
  const fresh = !buffer || buffer.strips !== strips || buffer.dpr !== dpr
  if (fresh) {
    const canvas = document.createElement('canvas')
    canvas.width = target.canvas.width
    canvas.height = target.canvas.height
    buffer = { strips, dpr, canvas, ctx: canvas.getContext('2d') }
    buffer.ctx.scale(dpr, dpr)
    buffers.set(grid.cells, buffer)
  }
  let x0 = fresh ? 0 : Infinity
  let y0 = fresh ? 0 : Infinity
  let x1 = fresh ? buffer.canvas.width : 0
  let y1 = fresh ? buffer.canvas.height : 0
  for (const { tiles } of strips.values()) {
    for (const tile of tiles) {
      const { key, cell } = tile
      const state = stages.get(key) || (grid.selection.has(key) ? 'selected' : cell.done ? 'done' : cell.exists ? 'damaged'
        : includes(grid, cell, key) ? 'selected' : grid.queued?.covers(cell) && !grid.skipped.has(key) ? 'queued' : null)
      if (!fresh && tile.state === state) continue
      tile.state = state
      x0 = Math.min(x0, Math.floor(tile.minX * dpr))
      y0 = Math.min(y0, Math.floor(tile.minY * dpr))
      x1 = Math.max(x1, Math.ceil(tile.maxX * dpr))
      y1 = Math.max(y1, Math.ceil(tile.maxY * dpr))
    }
  }
  if (x1 > x0 && y1 > y0) {
    const ctx = buffer.ctx
    ctx.save()
    ctx.beginPath()
    ctx.rect(x0 / dpr, y0 / dpr, (x1 - x0) / dpr, (y1 - y0) / dpr)
    ctx.clip()
    ctx.clearRect(0, 0, view.width, view.height)
    paintStrips(ctx, view, strips, x0 / dpr, y0 / dpr, x1 / dpr, y1 / dpr)
    ctx.restore()
  }
  target.save()
  target.resetTransform()
  target.drawImage(buffer.canvas, 0, 0)
  target.restore()
  return { view, image: buffer.canvas }
}

function paintStrips (ctx, view, strips, x0, y0, x1, y1) {
  ctx.save()
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.font = 'bold 16px system-ui'
  // Clip once per longitude strip. Preserve inventory order at shared edges
  // so an incremental repaint composites exactly like a complete repaint.
  for (const { left, right, tiles } of strips.values()) {
    if (right < x0 || left > x1) continue
    ctx.save()
    ctx.beginPath()
    ctx.rect(left, 0, right - left, view.height)
    ctx.clip()
    for (const tile of tiles) {
      if (tile.maxX < x0 || tile.minX > x1 || tile.maxY < y0 || tile.minY > y1) continue
      const { state, cell, points, y } = tile
      const colour = colours[state]
      ctx.beginPath()
      ctx.moveTo(points[0][0], points[0][1])
      for (let i = 1; i < points.length; i++) ctx.lineTo(points[i][0], points[i][1])
      ctx.closePath()
      ctx.strokeStyle = colour || '#23415a70'
      ctx.lineWidth = colour ? 2 : 0.8
      ctx.stroke()
      if (!colour) continue
      ctx.fillStyle = colour + (state === 'active' ? 'c0' : '50')
      ctx.fill()
      const start = Math.max(left, points[0][0])
      const end = Math.min(right, points[2][0])
      if (end - start > 21) {
        ctx.fillStyle = state === 'active' ? 'white' : colour
        ctx.fillText(state === 'selected' && cell.exists ? '↻' : signs[state], (start + end) / 2, y)
      }
    }
    ctx.restore()
  }
  ctx.restore()
}
