// The service owns the tile inventory. Projection here is only for picking and navigation.
import { forwardOf, inverseOf } from './projection.js'
import { pointAt, screenOf } from './basemap.js'
import { regional, selected as includes, toggleTile } from './regions.js'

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

export function drawGrid (ctx, view, grid, stages) {
  ctx.save()
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.font = 'bold 16px system-ui'
  for (const [key, cell] of grid.cells) {
    const selected = includes(grid, cell)
    const state = stages.get(key) || (grid.selection.has(key) ? 'selected' : cell.done ? 'done' : cell.exists ? 'damaged' : selected ? 'selected' : grid.queued?.covers(cell) && !grid.skipped.has(key) ? 'queued' : null)
    const colour = colours[state]
    const points = cell.corners.map(p => screenOf(view, ...p))
    const strip = cell.id[0]
    const left = screenOf(view, strip, 0)[0]
    const right = screenOf(view, strip + 1, 0)[0]
    ctx.save()
    ctx.beginPath()
    ctx.rect(left, 0, right - left, view.height)
    ctx.clip()
    ctx.beginPath()
    points.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))
    ctx.closePath()
    ctx.strokeStyle = colour || '#23415a70'
    ctx.lineWidth = colour ? 2 : 0.8
    ctx.stroke()
    if (colour) {
      ctx.fillStyle = colour + (state === 'active' ? 'c0' : '50')
      ctx.fill()
      const x1 = Math.max(left, points[0][0])
      const x2 = Math.min(right, points[2][0])
      if (x2 - x1 > 21) {
        ctx.fillStyle = state === 'active' ? 'white' : colour
        ctx.fillText(state === 'selected' && cell.exists ? '↻' : signs[state], (x1 + x2) / 2, (points[0][1] + points[2][1]) / 2)
      }
    }
    ctx.restore()
  }
  ctx.restore()
}
