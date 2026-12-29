// Moving water (?flow=1 "current", ?flow=2 "drawn") for any look of the viewer. The water
// moves along the water lines of the file; where none runs it only drifts in the wind.
// Simple rules, no simulation. This module knows nothing of the look it is drawn in.
//
// Hooks a look needs:
//   const flow = new WaterFlow(variant)                 once per page, variant 1 or 2
//   const field = flow.field({ extent, offset, unit, areas, lines, heightAt })
//       once per loaded map; metres, x east, y north, from the scene's origin; `offset` that
//       origin in the map's metres; `areas` and `lines` the layers `water_areas` and
//       `water_lines` or null; `heightAt` (x, y) or null; field.texture.dispose() with the map
//   water material: uniforms { ...field.uniforms }, defines { FLOW: variant }, and FLOW_LINE: 1
//       for the ribbons of water lines; `FLOW_GLSL` before the fragment shader's main()
//   in main():  Flow flow = waterFlow(vWorld.xz);       scene position, x east, z south
//       flow.slope   to add to the water's normal: n = normalize(vec3(slope.x, 1., slope.y))
//       flow.white   0 to 1, how much white water or drawn line covers the water's colour
//       flow.grain   0 to 1, an even moving noise, to break the edges of a reflection
//       flow.moving  0 still water to 1 a current; flow.fade 1 near to 0 where motion ends
//   runWater(flow, invalidate, { still })               while the look is shown; it asks for a
//       frame by `invalidate`, at most 60 times a second, and sets window.setWaterTime; stop()
//       when the look is left
import * as THREE from './vendor/three/three.module.js'
import { free } from './free.js'

export const FIELD_CELL_M = 8
const FIELD_MAX = 2048 // cells a side; a larger map gets larger cells
/** The ripples repeat after so many metres along and across the current; those seen from afar
 * are FAR times as large. */
export const PERIOD = [96, 48]
const FAR = 5
/** The drawn water has at most one streak in a cell of so many metres along and across the
 * current, less where it is quick, as such rivers are narrow; the cells repeat after `repeat`
 * metres, a whole number of either. A streak lies along one of LANES sectors. */
export const STREAK = { slow: [210, 24], quick: [120, 12], repeat: [1680, 1536] }
const LANES = 32
const SECTORS = 16
/** Metres a second of the four paces: a lake or canal, a city river, a steep stream, a fall.
 * About twice what real water does, or nobody would see it move from a few hundred metres. */
export const PACES = [1.1, 3, 6, 11]
const FAR_SPEED = 3
const SHORE = { outside: 8, scale: 8 } // a byte holds (metres inside the shore + 8) * 8
export const FRAME_MS = 1000 / 60

const clamp = (v, a, b) => Math.min(b, Math.max(a, v))
const ramp = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t) }
const wrap = (v, n) => ((v % n) + n) % n

// ------------------------------------------------------------------ the lines

const SLACK = new Set([3, 4, 5]) // canal, drain, ditch: slow unless they fall

/**
 * The water lines as polylines that run downstream: [{ x, y, kind, turned }], in metres. The
 * file's order is kept unless the terrain clearly says otherwise. Lines that follow one another
 * without a fork are judged and turned together, so that no joint flows against itself.
 */
export function downstream (layer, unit, heightAt = null) {
  const out = []
  if (!layer) return out
  for (let f = 0; f < layer.featureCount; f++) {
    for (let p = layer.partOffsets[f]; p < layer.partOffsets[f + 1]; p++) {
      const x = []
      const y = []
      for (let v = layer.vertexOffsets[p]; v < layer.vertexOffsets[p + 1]; v++) {
        x.push(layer.x[v] * unit)
        y.push(layer.y[v] * unit)
      }
      if (x.length > 1) out.push({ x, y, kind: layer.kind[f], turned: false })
    }
  }
  if (!heightAt) return out
  // what meets at a point: line ends coming in, line starts going out, lines passing
  const joints = new Map()
  const at = (line, v) => {
    const key = `${Math.round(line.x[v] / unit)},${Math.round(line.y[v] / unit)}`
    if (!joints.has(key)) joints.set(key, { into: [], from: [], by: 0 })
    return joints.get(key)
  }
  for (const line of out) {
    at(line, 0).from.push(line)
    at(line, line.x.length - 1).into.push(line)
    for (let v = 1; v < line.x.length - 1; v++) at(line, v).by++
  }
  const next = new Map()
  const follows = new Set()
  for (const { into, from, by } of joints.values()) {
    if (into.length === 1 && from.length === 1 && !by && into[0] !== from[0]) {
      next.set(into[0], from[0])
      follows.add(from[0])
    }
  }
  const seen = new Set()
  for (const start of [...out.filter(line => !follows.has(line)), ...out]) {
    const chain = []
    for (let line = start; line && !seen.has(line); line = next.get(line)) {
      seen.add(line)
      chain.push(line)
    }
    if (!chain.length) continue
    const last = chain[chain.length - 1]
    const rise = heightAt(last.x[last.x.length - 1], last.y[last.y.length - 1]) - heightAt(chain[0].x[0], chain[0].y[0])
    let length = 0
    for (const { x, y } of chain) for (let v = 1; v < x.length; v++) length += Math.hypot(x[v] - x[v - 1], y[v] - y[v - 1])
    if (rise > 8 && rise > 0.02 * length) {
      for (const line of chain) {
        line.x.reverse()
        line.y.reverse()
        line.turned = true
      }
    }
  }
  return out
}

/** Points about every `step` metres along a line: { x, y, dx, dy, run, fall }; `fall` is the
 * slope of the bed around the point, from a profile that never rises downstream. */
export function samples ({ x, y }, step, heightAt = null) {
  const out = []
  for (let v = 1; v < x.length; v++) {
    const length = Math.hypot(x[v] - x[v - 1], y[v] - y[v - 1])
    if (!length) continue
    const dx = (x[v] - x[v - 1]) / length
    const dy = (y[v] - y[v - 1]) / length
    const n = Math.max(1, Math.round(length / step))
    for (let k = 0; k < n; k++) {
      const t = length * (k + 0.5) / n
      out.push({ x: x[v - 1] + dx * t, y: y[v - 1] + dy * t, dx, dy, run: length / n, fall: 0 })
    }
  }
  if (!heightAt) return out
  let low = Infinity
  const h = out.map(p => {
    const v = heightAt(p.x, p.y)
    if (Number.isFinite(v)) low = Math.min(low, v)
    return low
  })
  const reach = Math.ceil(60 / step)
  for (let k = 0; k < out.length; k++) {
    const a = Math.max(0, k - reach)
    const b = Math.min(out.length - 1, k + reach)
    let run = 0
    for (let m = a; m < b; m++) run += out[m].run
    if (run > 20 && Number.isFinite(h[a])) out[k].fall = (h[a] - h[b]) / run
  }
  return out
}

/** How fast water goes, 0 to 3 (an index into PACES): by its fall, half its width, its kind. */
export function paceOf (fall, half, kind) {
  if (SLACK.has(kind) && fall < 0.01) return 0
  return 1 - ramp(80, 250, half) * (1 - ramp(0.004, 0.02, fall)) + ramp(0.004, 0.02, fall) + ramp(0.03, 0.12, fall)
}

// ------------------------------------------------------------------ the field

/**
 * The flow field: { w, h, cell, x0, y0, data }, four bytes a cell from the south-west corner:
 * the direction downstream (east, south), as long as the current is sure, 128 where there is
 * none; the pace (85 a step); the distance to the bank (SHORE). `parted`: a narrow stream does
 * not carry its direction out into the wider river it joins.
 */
export function flowField ({ extent, offset = [0, 0], unit, areas, lines, heightAt = null, parted = false }) {
  const [west, south, east, north] = extent
  const cell = FIELD_CELL_M * Math.max(1, Math.ceil(Math.max(east - west, north - south) / FIELD_CELL_M / FIELD_MAX))
  // cells lie on the map's own grid, so that a moved window finds the same ones
  const x0 = Math.floor((west + offset[0]) / cell) * cell - offset[0]
  const y0 = Math.floor((south + offset[1]) / cell) * cell - offset[1]
  const w = Math.max(1, Math.ceil((east - x0) / cell))
  const h = Math.max(1, Math.ceil((north - y0) / cell))
  const grid = { w, h, cell, x0, y0 }
  const size = w * h
  const area = new Uint8Array(size)
  if (areas) for (let f = 0; f < areas.featureCount; f++) fillArea(area, grid, areas, f, unit)
  const shore = shoreDistance(area, grid, areas, unit)
  const depth = depthOf(area, grid)

  // the cells of a line are the sources its current spreads from
  const wet = area.slice()
  const vx = new Float32Array(size)
  const vy = new Float32Array(size)
  const pace = new Float32Array(size)
  const reach = new Float32Array(size)
  const count = new Uint16Array(size)
  const own = parted ? new Float32Array(size) : null
  const late = []
  const paths = downstream(lines, unit, heightAt)
  for (const line of paths) {
    const points = samples(line, cell / 2, heightAt)
    const place = p => [Math.floor((p.x - x0) / cell), Math.floor((p.y - y0) / cell)]
    const half = points.map(p => {
      const [i, j] = place(p)
      return i >= 0 && j >= 0 && i < w && j < h ? depth[j * w + i] : 0
    })
    const by = Math.ceil(200 / (cell / 2))
    const usual = parted ? 1.25 * [...half].sort((a, b) => a - b)[Math.floor(0.3 * half.length)] + 4 : Infinity
    const put = (p, n) => {
      // the width of the water around, not only where the line comes near a bank
      let wide = half[n]
      for (let m = Math.max(0, n - by); m <= Math.min(half.length - 1, n + by); m += 5) if (half[m] <= usual || half[n] > usual) wide = Math.max(wide, half[m])
      const v = paceOf(p.fall, wide, line.kind)
      const [i, j] = place(p)
      for (let b = Math.max(0, j - 1); b <= Math.min(h - 1, j + 1); b++) {
        for (let a = Math.max(0, i - 1); a <= Math.min(w - 1, i + 1); a++) {
          if (Math.hypot(x0 + (a + 0.5) * cell - p.x, y0 + (b + 0.5) * cell - p.y) > 0.85 * cell) continue
          const k = b * w + a
          wet[k] = 1
          vx[k] += p.dx
          vy[k] += p.dy
          pace[k] += v
          reach[k] = Math.max(reach[k], 2.2 * wide + 30)
          count[k]++
          if (own) own[k] = Math.max(own[k], wide)
        }
      }
    }
    points.forEach((p, n) => {
      if (half[n] <= usual) return put(p, n)
      if (!(n && half[n - 1] > usual)) late.push([])
      late[late.length - 1].push({ p, half: half[n], put: () => put(p, n) })
    })
  }
  // where a line runs on into much wider water, that water's own line decides, if it has one
  const ruled = ({ p, half }) => {
    const r = Math.ceil(1.3 * half / cell)
    const i = Math.floor((p.x - x0) / cell)
    const j = Math.floor((p.y - y0) / cell)
    for (let b = Math.max(0, j - r); b <= Math.min(h - 1, j + r); b++) {
      for (let a = Math.max(0, i - r); a <= Math.min(w - 1, i + r); a++) if (own[b * w + a] > 0.6 * half) return true
    }
    return false
  }
  for (const run of late.filter(run => !run.some(ruled))) for (const point of run) point.put()
  spreadCurrent({ wet, vx, vy, pace, reach, count, own, depth }, grid)
  smoothWide(wet, [vx, vy, pace], depth, grid)
  // a steep stream is calm as soon as it enters a pond or a lake
  for (let k = 0; k < size; k++) {
    if (!area[k] || pace[k] <= 1) continue
    let wide = depth[k]
    for (const d of [-4, 4]) wide = Math.max(wide, depth[k + d] || 0, depth[k + d * w] || 0, depth[k + d * (w + 1)] || 0, depth[k + d * (w - 1)] || 0)
    pace[k] = Math.min(pace[k], 3 - 2 * ramp(20, 40, wide))
  }
  smoothWet(wet, [vx, vy, pace], grid, 24)
  if (parted && heightAt) shortenFolds(wet, vx, vy, grid, heightAt)
  spreadDry(wet, [vx, vy, pace], grid, 2)

  const data = new Uint8Array(4 * size)
  for (let k = 0; k < size; k++) {
    data[4 * k + 3] = shore[k]
    if (!vx[k] && !vy[k] && !pace[k]) {
      data[4 * k] = data[4 * k + 1] = 128
      continue
    }
    data[4 * k] = Math.round(128 + 127 * clamp(vx[k], -1, 1))
    data[4 * k + 1] = Math.round(128 - 127 * clamp(vy[k], -1, 1))
    data[4 * k + 2] = Math.round(85 * clamp(pace[k], 0, 3))
  }
  // (forty megabytes for a city, which would lie in the thread until its collector comes)
  free(area, shore, depth, wet, vx, vy, pace, reach, count, own)
  return { ...grid, data, lines: paths.length, turned: paths.filter(line => line.turned).length }
}

// Cells whose middle lies in the polygons of a feature, holes left out (even-odd).
function fillArea (mask, { w, h, cell, x0, y0 }, layer, f, unit) {
  const rows = new Map()
  for (let p = layer.partOffsets[f]; p < layer.partOffsets[f + 1]; p++) {
    const a = layer.vertexOffsets[p]
    const b = layer.vertexOffsets[p + 1]
    for (let v = a; v < b; v++) {
      const n = v + 1 < b ? v + 1 : a
      const ax = (layer.x[v] * unit - x0) / cell
      const ay = (layer.y[v] * unit - y0) / cell
      const bx = (layer.x[n] * unit - x0) / cell
      const by = (layer.y[n] * unit - y0) / cell
      const first = Math.max(0, Math.ceil(Math.min(ay, by) - 0.5))
      const last = Math.min(h - 1, Math.ceil(Math.max(ay, by) - 0.5) - 1)
      for (let j = first; j <= last; j++) {
        if (!rows.has(j)) rows.set(j, [])
        rows.get(j).push(ax + (j + 0.5 - ay) / (by - ay) * (bx - ax))
      }
    }
  }
  for (const [j, xs] of rows) {
    xs.sort((a, b) => a - b)
    for (let n = 0; n + 1 < xs.length; n += 2) {
      const last = Math.min(w - 1, Math.ceil(xs[n + 1] - 0.5) - 1)
      for (let i = Math.max(0, Math.ceil(xs[n] - 0.5)); i <= last; i++) mask[j * w + i] = 1
    }
  }
}

// Bytes of the distance to the nearest bank, exact near it. An edge with water on both sides,
// where a tile's border or another polygon cuts it, is no bank, nor is the map's own edge.
function shoreDistance (area, { w, h, cell, x0, y0 }, layer, unit) {
  const most = 255 / SHORE.scale - SHORE.outside
  const best = new Float32Array(w * h).fill(most)
  const water = (x, y) => {
    const i = Math.floor((x - x0) / cell)
    const j = Math.floor((y - y0) / cell)
    return i < 0 || j < 0 || i >= w || j >= h || area[j * w + i] > 0
  }
  for (let p = 0; layer && p < layer.partOffsets[layer.featureCount]; p++) {
    const a = layer.vertexOffsets[p]
    const b = layer.vertexOffsets[p + 1]
    for (let v = a; v < b; v++) {
      const n = v + 1 < b ? v + 1 : a
      const ax = layer.x[v] * unit
      const ay = layer.y[v] * unit
      const ex = layer.x[n] * unit - ax
      const ey = layer.y[n] * unit - ay
      const length = Math.hypot(ex, ey)
      if (!length) continue
      const pieces = Math.ceil(length / (2 * cell))
      const nx = ey / length * 1.2 * cell
      const ny = -ex / length * 1.2 * cell
      const [sx, sy] = [ex / pieces, ey / pieces]
      for (let k = 0; k < pieces; k++) {
        const px = ax + sx * k
        const py = ay + sy * k
        const [mx, my] = [px + sx / 2, py + sy / 2]
        if (water(mx + nx, my + ny) && water(mx - nx, my - ny)) continue
        const i0 = Math.max(0, Math.floor((Math.min(px, px + sx) - most - x0) / cell))
        const i1 = Math.min(w - 1, Math.floor((Math.max(px, px + sx) + most - x0) / cell))
        const j0 = Math.max(0, Math.floor((Math.min(py, py + sy) - most - y0) / cell))
        const j1 = Math.min(h - 1, Math.floor((Math.max(py, py + sy) + most - y0) / cell))
        for (let j = j0; j <= j1; j++) {
          for (let i = i0; i <= i1; i++) {
            const cx = x0 + (i + 0.5) * cell - px
            const cy = y0 + (j + 0.5) * cell - py
            const t = clamp((cx * sx + cy * sy) / (sx * sx + sy * sy), 0, 1)
            const dx = cx - t * sx
            const dy = cy - t * sy
            const held = best[j * w + i]
            // the root only where it can matter
            if (dx * dx + dy * dy > 1.0001 * held * held) continue
            const d = Math.hypot(dx, dy)
            if (d < held) best[j * w + i] = d
          }
        }
      }
    }
  }
  const out = new Uint8Array(w * h)
  for (let k = 0; k < out.length; k++) out[k] = Math.round(clamp(((area[k] ? best[k] : -best[k]) + SHORE.outside) * SHORE.scale, 0, 255))
  free(best)
  return out
}

// Metres from each water cell to the nearest dry one, about; the map's edge is no bank.
function depthOf (area, { w, h, cell }) {
  const d = new Float32Array(w * h)
  for (let j = 0, k = 0; j < h; j++) {
    for (let i = 0; i < w; i++, k++) {
      if (!area[k]) continue
      let v = 1e6
      if (i) v = Math.min(v, Math.fround(d[k - 1] + cell))
      if (j) v = Math.min(v, Math.fround(d[k - w] + cell))
      d[k] = v
    }
  }
  for (let j = h - 1, k = w * h - 1; j >= 0; j--) {
    for (let i = w - 1; i >= 0; i--, k--) {
      if (!area[k]) continue
      let v = d[k]
      if (i < w - 1) v = Math.min(v, d[k + 1] + cell)
      if (j < h - 1) v = Math.min(v, d[k + w] + cell)
      d[k] = v
    }
  }
  return d
}

// Water lies on the ground, so its surface folds where the ground does, and a straight streak
// over a fold looks bent: the direction is shortened there, as it is in a bend.
function shortenFolds (wet, vx, vy, { w, cell, x0, y0 }, heightAt) {
  const step = 1.25 * cell
  for (let k = 0; k < wet.length; k++) {
    const length = wet[k] ? Math.hypot(vx[k], vy[k]) : 0
    if (length < 0.7) continue
    const x = x0 + (k % w + 0.5) * cell
    const y = y0 + (Math.floor(k / w) + 0.5) * cell
    const dx = step * vx[k] / length
    const dy = step * vy[k] / length
    const fold = Math.abs(heightAt(x + dx, y + dy) - 2 * heightAt(x, y) + heightAt(x - dx, y - dy)) / step
    const by = 1 - (1 - 0.7 / length) * ramp(0.035, 0.08, fold)
    vx[k] *= by
    vy[k] *= by
  }
}

// From the lines over the water joined to them, never across land, the nearest line first; it
// ends where the water is much wider than the river was: a bay, a lake.
// With `own`, half the width of a line's own water, wider water waits for a line of its size.
function spreadCurrent ({ wet, vx, vy, pace, reach, count, own, depth }, { w, h, cell }) {
  const size = w * h
  const queue = new Int32Array(size)
  const from = new Int32Array(size).fill(-1)
  let tail = 0
  for (let k = 0; k < size; k++) {
    if (!count[k]) continue
    // lines that meet head-on leave still water between them
    const length = Math.hypot(vx[k], vy[k])
    const keep = length > 0.3 * count[k] ? 1 / length : 0
    vx[k] *= keep
    vy[k] *= keep
    pace[k] /= count[k]
    from[k] = k
    queue[tail++] = k
  }
  let waits = Boolean(own)
  const visit = (n, s) => {
    if (!wet[n] || from[n] >= 0 || (waits && depth[n] > 1.25 * own[s] + 8)) return
    from[n] = s
    queue[tail++] = n
  }
  for (let head = 0; head < tail || waits; head++) {
    if (head === tail) {
      // what no line of its size has reached takes what is there
      waits = false
      head = tail = 0
      for (let k = 0; k < size; k++) if (from[k] >= 0) queue[tail++] = k
    }
    const k = queue[head]
    const s = from[k]
    const i = k % w
    if (k !== s) {
      const far = Math.hypot(i - s % w, Math.floor(k / w) - Math.floor(s / w)) * cell
      const strength = 1 - ramp(reach[s], 1.6 * reach[s], far)
      if (!strength) continue
      vx[k] = vx[s] * strength
      vy[k] = vy[s] * strength
      pace[k] = pace[s]
    }
    if (i > 0) visit(k - 1, s)
    if (i < w - 1) visit(k + 1, s)
    if (k >= w) visit(k - w, s)
    if (k + w < size) visit(k + w, s)
  }
  free(queue, from)
}

// Means with the wet neighbours, so that a turn, a fork or two lines side by side flow into
// one another and nothing crosses land.
function smoothWet (wet, planes, { w, h }, times) {
  const cells = []
  for (let k = 0; k < wet.length; k++) if (wet[k]) cells.push(k)
  const near = new Int32Array(4 * cells.length)
  cells.forEach((k, c) => {
    const i = k % w
    near[4 * c] = i > 0 && wet[k - 1] ? k - 1 : k
    near[4 * c + 1] = i < w - 1 && wet[k + 1] ? k + 1 : k
    near[4 * c + 2] = k >= w && wet[k - w] ? k - w : k
    near[4 * c + 3] = k + w < w * h && wet[k + w] ? k + w : k
  })
  const next = new Float32Array(cells.length)
  for (const plane of planes) {
    for (let t = 0; t < times; t++) {
      for (let c = 0; c < cells.length; c++) next[c] = (plane[cells[c]] + plane[near[4 * c]] + plane[near[4 * c + 1]] + plane[near[4 * c + 2]] + plane[near[4 * c + 3]]) / 5
      for (let c = 0; c < cells.length; c++) plane[cells[c]] = next[c]
    }
  }
}

// In wide water the same over a hundred metres and more, on cells four times as large, so that
// a small river does not cut a wedge into the current of the one it joins.
function smoothWide (wet, planes, depth, { w, h, cell }) {
  const W = Math.ceil(w / 4)
  const H = Math.ceil(h / 4)
  const count = new Uint8Array(W * H)
  const means = planes.map(() => new Float32Array(W * H))
  const coarse = k => Math.floor(Math.floor(k / w) / 4) * W + Math.floor((k % w) / 4)
  for (let k = 0; k < wet.length; k++) if (wet[k]) count[coarse(k)]++
  for (let q = 0; q < planes.length; q++) {
    const [plane, mean] = [planes[q], means[q]]
    for (let k = 0; k < wet.length; k++) if (wet[k]) mean[coarse(k)] += plane[k]
  }
  for (let c = 0; c < count.length; c++) if (count[c]) for (const plane of means) plane[c] /= count[c]
  smoothWet(count.map(n => (n >= 8 ? 1 : 0)), means, { w: W, h: H }, 30)
  for (let k = 0; k < wet.length; k++) {
    const part = wet[k] ? ramp(40, 120, depth[k]) : 0
    if (part) planes.forEach((plane, q) => { plane[k] += part * (means[q][coarse(k)] - plane[k]) })
  }
}

// The banks take the values of the water beside them, which the texture's filter reads.
function spreadDry (wet, planes, { w, h }, times) {
  const held = wet.slice()
  for (let t = 0; t < times; t++) {
    const found = []
    for (let j = 0; j < h; j++) {
      for (let i = 0; i < w; i++) {
        const m = j * w + i
        if (held[m]) continue
        // most of the land lies away from the water
        if (i && j && i < w - 1 && j < h - 1 && !(held[m - 1] || held[m + 1] || held[m - w - 1] || held[m - w] || held[m - w + 1] || held[m + w - 1] || held[m + w] || held[m + w + 1])) continue
        let n = 0
        const sums = [0, 0, 0]
        for (let b = Math.max(0, j - 1); b <= Math.min(h - 1, j + 1); b++) {
          for (let a = Math.max(0, i - 1); a <= Math.min(w - 1, i + 1); a++) {
            const k = b * w + a
            if (!held[k]) continue
            n++
            for (let q = 0; q < 3; q++) sums[q] += planes[q][k]
          }
        }
        if (n) found.push(j * w + i, sums[0] / n, sums[1] / n, sums[2] / n)
      }
    }
    for (let m = 0; m < found.length; m += 4) {
      held[found[m]] = 1
      for (let q = 0; q < 3; q++) planes[q][found[m]] = found[m + 1 + q]
    }
  }
}

// ------------------------------------------------------------------ the pattern

function hash (i, j, seed) {
  let v = Math.imul(i, 73856093) ^ Math.imul(j, 19349663) ^ Math.imul(seed + 1, 83492791)
  v = Math.imul(v ^ (v >>> 16), 0x45d9f3b)
  v = Math.imul(v ^ (v >>> 16), 0x45d9f3b)
  return ((v ^ (v >>> 16)) >>> 0) / 4294967296
}

/**
 * The pattern, `n` by `n` texels that repeat, u along the current and v across it: the slope of
 * the waves along and across (128 level), and their height.
 */
export function patternPixels (n = 256) {
  const height = new Float32Array(n * n)
  // waves drawn out along the current: [steps along, steps across, weight]
  const octaves = [[7, 9, 0.7], [13, 19, 1], [26, 37, 0.62], [51, 74, 0.34]]
  octaves.forEach(([a, c, weight], o) => {
    for (let y = 0; y < n; y++) {
      const v = y * c / n
      const j = Math.floor(v)
      const sv = ramp(0, 1, v - j)
      for (let x = 0; x < n; x++) {
        const u = x * a / n
        const i = Math.floor(u)
        const su = ramp(0, 1, u - i)
        const p = (di, dj) => hash((i + di) % a, (j + dj) % c, o)
        const low = p(0, 0) + su * (p(1, 0) - p(0, 0))
        const high = p(0, 1) + su * (p(1, 1) - p(0, 1))
        height[y * n + x] += weight * (low + sv * (high - low))
      }
    }
  })
  let low = Infinity
  let high = -Infinity
  for (const v of height) { low = Math.min(low, v); high = Math.max(high, v) }
  for (let k = 0; k < height.length; k++) height[k] = (height[k] - low) / (high - low)
  const at = (x, y) => height[((y + n) % n) * n + (x + n) % n]
  const slope = d => Math.round(clamp(128 + 127 * d, 0, 255))
  const out = new Uint8Array(4 * n * n)
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const k = 4 * (y * n + x)
      out[k] = slope(7 * (at(x + 1, y) - at(x - 1, y)))
      out[k + 1] = slope(5 * (at(x, y + 1) - at(x, y - 1)))
      out[k + 2] = Math.round(255 * height[y * n + x])
      out[k + 3] = 255
    }
  }
  return out
}

// ------------------------------------------------------------------ the shader

export const FLOW_GLSL = `
uniform sampler2D uFlowField;
uniform sampler2D uFlowPattern;
uniform vec4 uFlowUv;
uniform vec4 uFlowShift[${SECTORS}];
uniform vec4 uFlowPhase[2];
uniform float uFlowBeat;
struct Flow { vec2 slope; float white; float grain; float moving; float fade; };
struct Waves { vec2 slope; float grain; float power; float weight; };
// One layer of the pattern, travelling along one compass sector at one pace. Sectors, paces and
// the two sizes are fixed layers that are only faded into one another, so that nothing is
// stretched, starts again or pulses, however long it runs.
void flowLayer (vec2 xz, vec2 dx, vec2 dy, float sector, int pace, int far, float weight, inout Waves waves) {
  if (weight < .02) return;
  sector = mod(sector, ${SECTORS}.);
  float angle = sector * ${(2 * Math.PI / SECTORS).toFixed(8)};
  vec2 d = vec2(cos(angle), sin(angle));
  mat2 turn = mat2(d.x, -d.y, d.y, d.x);
  vec2 size = vec2(${PERIOD[0]}., ${PERIOD[1]}.) * (far > 0 ? ${FAR}. : 1.);
  vec4 shift = uFlowShift[int(sector)];
  vec2 uv = (turn * xz + shift.xy - vec2(uFlowPhase[far][pace], 0.)) / size + shift.zw;
  vec4 t = textureGrad(uFlowPattern, uv, turn * dx / size, turn * dy / size);
  vec2 s = t.xy * 2. - 1.004;
  waves.slope += weight * (s.x * d + s.y * vec2(-d.y, d.x));
  waves.grain += weight * (t.z - .5);
  waves.power += weight * weight;
  waves.weight += weight;
}
#if FLOW == 2
uniform vec2 uFlowLane[${LANES}];
uniform vec4 uFlowRun;
float flowRandom (vec3 p) {
  p = fract(p * vec3(.1031, .1030, .0973));
  p += dot(p, p.yzx + 33.33);
  return fract((p.x + p.y) * p.z);
}
// The streaks along one sector: at most one in a cell, each of its own length, width and place,
// tapering to its ends. Each is worked out where it lies, in one size: with distance it gets
// thinner to about half a pixel, then only fainter.
float flowStreak (vec2 xz, vec2 dx, vec2 dy, float lane, int pace) {
  lane = mod(lane, ${LANES}.);
  float angle = lane * ${(2 * Math.PI / LANES).toFixed(8)};
  vec2 d = vec2(cos(angle), sin(angle)), side = vec2(-d.y, d.x);
  vec2 size = pace > 0 ? vec2(${STREAK.quick[0]}., ${STREAK.quick[1]}.) : vec2(${STREAK.slow[0]}., ${STREAK.slow[1]}.);
  vec2 repeat = vec2(${STREAK.repeat[0]}., ${STREAK.repeat[1]}.) / size;
  vec2 q = (vec2(dot(xz, d) - uFlowRun[pace], dot(xz, side)) + uFlowLane[int(lane)]) / size;
  float row = mod(floor(q.y), repeat.y);
  q.x += flowRandom(vec3(row, lane, 7.));
  vec3 cell = vec3(mod(floor(q.x), repeat.x), row, lane);
  if (flowRandom(cell + 11.) > (pace > 0 ? .62 : .42)) return 0.;
  float part = flowRandom(cell + 23.);
  float half_ = size.x * mix(.10, .47, part * part); // many short ones, a few long
  float a = ((fract(q.x) - .5) * size.x - (.5 * size.x - half_) * (2. * flowRandom(cell + 37.) - 1.)) / half_;
  if (abs(a) >= 1.) return 0.;
  float taper = 1. - a * a;
  float middle = size.y * .40 * (2. * flowRandom(cell + 53.) - 1.) + (flowRandom(cell + 71.) - .5) * .05 * half_ * taper;
  float wide = mix(.28, .62, flowRandom(cell + 89.)) * taper; // half of it, metres
  float metres = max(length(vec2(dot(side, dx), dot(side, dy))), 1e-3); // of a pixel, across
  float drawn = max(wide, .45 * metres);
  return clamp((drawn - abs((fract(q.y) - .5) * size.y - middle)) / metres + .5, 0., 1.) * (wide / drawn) * smoothstep(0., .35, taper);
}
#endif
Flow waterFlow (vec2 xz) {
  vec2 dx = dFdx(xz), dy = dFdy(xz);
  float metres = sqrt(max(length(dx) * length(dy), 1e-6)); // of a pixel
  vec4 field = texture2D(uFlowField, xz * uFlowUv.xy + uFlowUv.zw);
  vec2 to = field.xy * 2. - 1.004;
  Flow flow;
  flow.moving = smoothstep(.12, .5, length(to));
  flow.fade = 1. - smoothstep(4., 10., metres);
  float still = 1. - flow.moving;
  // long reaches go at one pace, so that two layers are rarely needed for it
  float level = field.z * 3.;
  float pace = floor(level) + smoothstep(.3, .7, fract(level));
  int slow = int(min(floor(pace), 2.));
  float quick = pace - float(slow);
  float sector = atan(to.y, to.x + 1e-6) * ${(SECTORS / (2 * Math.PI)).toFixed(8)};
  float k = floor(sector), turn = smoothstep(.15, .85, sector - k);
  float far = smoothstep(.7, 1.7, metres);
  Waves waves = Waves(vec2(0.), 0., 1e-4, 1e-4);
  for (int f = 0; f < 2; f++) {
    float size = f == 0 ? 1. - far : far;
    if (size < .02) continue;
    float current = size * flow.moving;
    flowLayer(xz, dx, dy, k, slow, f, current * (1. - turn) * (1. - quick), waves);
    flowLayer(xz, dx, dy, k, slow + 1, f, current * (1. - turn) * quick, waves);
    flowLayer(xz, dx, dy, k + 1., slow, f, current * turn * (1. - quick), waves);
    flowLayer(xz, dx, dy, k + 1., slow + 1, f, current * turn * quick, waves);
    // the wind: waves that cross one another, a little of them on a river too
    flowLayer(xz, dx, dy, 5., 0, f, size * still, waves);
    #if FLOW == 1
    flowLayer(xz, dx, dy, 2., 1, f, size * (.30 + .35 * still), waves);
    #endif
  }
  // as strong where layers are blended as where there is one
  float even = 1. / sqrt(waves.power);
  flow.slope = .16 * flow.fade * even * waves.slope;
  flow.grain = clamp(.5 + 1.25 * even * waves.grain, 0., 1.);
  float shore = field.w * ${(255 / SHORE.scale).toFixed(4)} - ${SHORE.outside}.;
  #ifdef FLOW_LINE
  if (shore < 0.) shore = 12.; // a ribbon outside the areas has no banks of its own
  #endif
  #if FLOW == 1
  // white water where the bed falls, broken by the waves, the more the steeper
  float rapid = flow.moving * smoothstep(1.02, 2.4, level);
  flow.white = flow.fade * smoothstep(0., .25, rapid) * mix(.50, .85, rapid) * smoothstep(.74 - .40 * rapid, .98 - .26 * rapid, flow.grain + 1.6 * (flow.slope.x + flow.slope.y));
  #else
  flow.slope *= .35; // calm, so that the shapes are what one sees
  // A streak lies straight, so it fades out before its water turns into the next sector or to
  // another pace, and where the current bends, folds, forks or ends, which shortens its direction.
  float sure = smoothstep(.82, .93, length(to));
  float lane = atan(to.y, to.x + 1e-6) * ${(LANES / (2 * Math.PI)).toFixed(8)} + .5;
  float off = abs(fract(lane) - .5);
  sure *= 1. - smoothstep(.41, .49, off);
  float streak = 0.;
  if (sure > 0.) {
    if (quick < .5) streak = sure * (1. - smoothstep(.3, .5, quick)) * flowStreak(xz, dx, dy, floor(lane), slow);
    else streak = sure * smoothstep(.5, .7, quick) * flowStreak(xz, dx, dy, floor(lane), slow + 1);
  }
  // on still water a few faint ones drift in the wind
  if (flow.moving < .1) streak = .40 * (1. - flow.moving * 10.) * flowStreak(xz, dx, dy, 10., 0);
  streak *= .55 * smoothstep(1., 6., shore);
  // a line along the bank that breathes, never thinner than a pixel
  float place = sin(dot(xz, vec2(.031, .023)) + 2. * sin(dot(xz, vec2(-.017, .029))));
  float reach = 4.2 + 1.6 * sin(uFlowBeat + 1.7 * place);
  float wide = max(.55 + .25 * place, .6 * metres);
  float line = smoothstep(wide + max(metres, .5), wide, abs(shore - reach)) * min(1., 1.6 / max(metres, .01));
  flow.white = flow.fade * max(streak, .45 * line);
  #endif
  return flow;
}
`

// ------------------------------------------------------------------ on the page

/** The moving water of a page: its pattern, its time, and the fields of the loaded maps. */
export class WaterFlow {
  constructor (variant, pattern = patternPixels(256)) {
    this.variant = variant
    this.pattern = new THREE.DataTexture(pattern, 256, 256)
    this.pattern.wrapS = this.pattern.wrapT = THREE.RepeatWrapping
    this.pattern.magFilter = THREE.LinearFilter
    this.pattern.minFilter = THREE.LinearMipmapLinearFilter
    this.pattern.generateMipmaps = true
    this.pattern.anisotropy = 4
    this.pattern.needsUpdate = true
    this.phase = { value: [new THREE.Vector4(), new THREE.Vector4()] }
    this.run = { value: new THREE.Vector4() }
    this.beat = { value: 0 }
    this.setTime(0)
  }

  /** The water as it is at that time; draws nothing. */
  setTime (seconds) {
    this.time = seconds
    // from afar larger waves are seen, and larger waves are faster
    PACES.forEach((speed, k) => {
      this.phase.value[0].setComponent(k, wrap(speed * seconds, PERIOD[0]))
      this.phase.value[1].setComponent(k, wrap(FAR_SPEED * speed * seconds, FAR * PERIOD[0]))
      this.run.value.setComponent(k, wrap(1.4 * speed * seconds, STREAK.repeat[0]))
    })
    this.beat.value = wrap(0.9 * seconds, 2 * Math.PI)
  }

  /** The field of a loaded map; `ready`: what flowField gives for it, `parted` for variant 2. */
  field (map, ready = null) {
    const field = ready ?? flowField({ ...map, parted: this.variant === 2 })
    const texture = new THREE.DataTexture(field.data, field.w, field.h)
    texture.magFilter = texture.minFilter = THREE.LinearFilter
    texture.needsUpdate = true
    const w = field.w * field.cell
    const h = field.h * field.cell
    // the pattern is fixed to the map, whatever the scene's origin
    const [x, y] = map.offset || [0, 0]
    const shift = Array.from({ length: SECTORS }, (_, k) => {
      const a = 2 * Math.PI * k / SECTORS
      return new THREE.Vector4(wrap(x * Math.cos(a) - y * Math.sin(a), FAR * PERIOD[0]), wrap(-x * Math.sin(a) - y * Math.cos(a), FAR * PERIOD[1]), hash(k, 0, 50), hash(k, 1, 50))
    })
    const lanes = Array.from({ length: LANES }, (_, k) => {
      const a = 2 * Math.PI * k / LANES
      return new THREE.Vector2(wrap(x * Math.cos(a) - y * Math.sin(a), STREAK.repeat[0]), wrap(-x * Math.sin(a) - y * Math.cos(a), STREAK.repeat[1]))
    })
    return {
      ...field,
      texture,
      uniforms: {
        uFlowField: { value: texture },
        uFlowPattern: { value: this.pattern },
        uFlowUv: { value: new THREE.Vector4(1 / w, -1 / h, -field.x0 / w, -field.y0 / h) },
        uFlowShift: { value: shift },
        uFlowPhase: this.phase,
        uFlowBeat: this.beat,
        ...(this.variant === 2 ? { uFlowLane: { value: lanes }, uFlowRun: this.run } : {})
      }
    }
  }
}

/**
 * The clock: while the page is seen it moves the water and asks for a frame, at most every
 * `every` milliseconds. It stands still with `still`, on a hidden page, and where the system asks for
 * reduced motion. `setWaterTime(seconds)` on the page stops it for good at that time, without
 * drawing. `stop()` ends the clock and lets go of the page; the water keeps its time, and
 * another call sets it going again. `page` is given by tests.
 */
export function runWater (flow, invalidate, { still = false, page = globalThis, every = FRAME_MS } = {}) {
  const reduced = page.matchMedia?.('(prefers-reduced-motion: reduce)')
  let timer = null
  let last = 0
  let frozen = still
  const step = () => {
    const now = page.performance.now()
    // a sleep or a slow frame moves the water on by a tenth of a second at most
    flow.setTime(flow.time + Math.min(100, now - last) / 1000)
    last = now
    timer = page.setTimeout(step, every)
    invalidate()
  }
  const update = () => {
    const run = !frozen && !page.document.hidden && !reduced?.matches
    if (run && timer === null) {
      last = page.performance.now()
      timer = page.setTimeout(step, every)
    } else if (!run && timer !== null) {
      page.clearTimeout(timer)
      timer = null
    }
  }
  page.document.addEventListener('visibilitychange', update)
  reduced?.addEventListener?.('change', update)
  const setWaterTime = page.setWaterTime = seconds => {
    frozen = true
    update()
    flow.setTime(seconds)
  }
  const stop = () => {
    frozen = true
    update()
    page.document.removeEventListener('visibilitychange', update)
    reduced?.removeEventListener?.('change', update)
    if (page.setWaterTime === setWaterTime) delete page.setWaterTime
  }
  update()
  return { running: () => timer !== null, stop }
}
