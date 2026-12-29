// The ground that streets, houses and water agree on, worked out from the heights of a terrain file when a map is
// opened (drape.js `Ground`). The file stays as it is; its heights in memory are changed: beneath a street the ground
// takes the street's height over its width. Water is given a level of its own, or one that falls along its course. Then
// the mesh that is drawn is laid through the streets, with its points in the water at the level of that, and where it
// cannot follow a street or a bank its squares are cut finer.
//
// A grid here is { heights, pointsX, pointsY, cell, unit, x0, y0 }: whole numbers of `unit` metres, south row first, a
// point every `cell` metres from x0 (east), y0 (north). Layers are the reader's, `unit` metres to one of theirs. Pure
// functions over arrays, without three.js, tested under Node.

import { Ground } from './drape.js'
import { free } from './free.js'
import { Grow } from './grow.js'
import { lengthOf } from './lists.js'
import { edgeStates, halfWidth, roomInTurns, segmentStyle, vertexHeights } from './segments.js'

/** Starting values. */
export const SHAPE = {
  square: 2000, // m, of the squares it is looked at in whether the ground is flat
  flat: 16, // m: where 96 of 100 heights of such a square lie within so much, only the water is shaped
  still: 2, // m: a water whose levels differ by less is level
  even: 20, // m each way over which the height of a street is evened out
  lies: 0.15, // m: where the ground differs by less from the street's height on both sides, it is left as it is
  beside: 2.5, // m beside a street that lie at its height too, for its walks
  blend: 6, // m farther out over which the ground goes back to its own height
  side: 0.2, // m in one: no street has a hump or a pit with both sides so steep,
  deep: 1.5, // m so high or deep
  far: 160, // m and as wide at most: near a bridge the elevation model has kept a part of it, or left a hole
  across: 0.5, // the sine of the angle from which on a way crosses another and does not run along it
  rim: 0.1, // m in one: up to where the ground beside it is steeper than this the hump goes
  near: 150, // m from where a deck begins
  under: 10, // m beside a deck that lie beneath it too
  brink: 25, // m before a deck: a way that falls by more than `rim` within them, and not before, does so from the edge of what the deck crosses on
  bankLow: 1, // m so far below that edge the end of the way lies at least
  step: 10, // m at most between the places of a street or a shore
  off: 0.3, // m the mesh may leave a street by before its squares are cut finer
  bank: 1, // m a bank stands above its water where they are cut finer too
  shore: 5, // m from the water on over which a bank lies at the level of that
  slope: 10, // m farther out over which it rises to its own height
  fine: 10 // m between the points of a finer square
}

/** The heights of a terrain (what readTerrain or mergeTerrainTiles returns) as a grid; `origin`: of the scene, in metres. */
export function gridOf (terrain, origin = [0, 0]) {
  const { cell_m: cell, height_unit_m: unit, first_point: [i0, j0] } = terrain.header
  return { heights: terrain.heights, pointsX: terrain.pointsX, pointsY: terrain.pointsY, cell, unit, x0: i0 * cell - origin[0], y0: j0 * cell - origin[1], origin }
}

/** The height of a grid at a place in metres, bilinear, clamped at its edges. */
export function heightOn ({ heights, pointsX, pointsY, cell, unit, x0, y0 }, x, y) {
  const gx = Math.max(0, Math.min((x - x0) / cell, pointsX - 1))
  const gy = Math.max(0, Math.min((y - y0) / cell, pointsY - 1))
  const i = Math.min(Math.floor(gx), Math.max(0, pointsX - 2))
  const j = Math.min(Math.floor(gy), Math.max(0, pointsY - 2))
  const fx = gx - i
  const fy = gy - j
  const at = j * pointsX + i
  const east = pointsX > 1 ? 1 : 0
  const north = pointsY > 1 ? pointsX : 0
  const south = heights[at] * (1 - fx) + heights[at + east] * fx
  return unit * (south * (1 - fy) + (heights[at + north] * (1 - fx) + heights[at + north + east] * fx) * fy)
}

// Some numbers for each point of a grid, with room only for the parts of it, 16 points each way, that are asked for.
class Sheet {
  constructor ({ pointsX, pointsY }, each, start = 0, List = Float32Array) {
    this.wide = Math.ceil(pointsX / 16)
    this.blocks = new Int32Array(this.wide * Math.ceil(pointsY / 16)).fill(-1)
    this.size = 256 * each
    Object.assign(this, { each, start, made: 0, list: filled(List, 64 * this.size, start) })
  }

  /** Where the numbers of a point begin in `list`, below 0 where none were asked for. */
  find (i, j) {
    const from = this.blocks[(j >> 4) * this.wide + (i >> 4)]
    return from < 0 ? -1 : from + this.each * ((j & 15) << 4 | i & 15)
  }

  /** The same, making room. */
  at (i, j) {
    const b = (j >> 4) * this.wide + (i >> 4)
    if (this.blocks[b] < 0) {
      this.blocks[b] = this.size * this.made++
      if (this.list.length < this.size * this.made) {
        const more = filled(this.list.constructor, 4 * this.list.length, this.start)
        more.set(this.list)
        free(this.list)
        this.list = more
      }
    }
    return this.blocks[b] + this.each * ((j & 15) << 4 | i & 15)
  }

  /** each (i, j, where its numbers begin) for every point there is room for. */
  visit (each) {
    this.blocks.forEach((from, b) => {
      if (from < 0) return
      const i0 = b % this.wide * 16
      const j0 = Math.floor(b / this.wide) * 16
      for (let n = 0; n < 256; n++) each(i0 + (n & 15), j0 + (n >> 4), from + this.each * n)
    })
  }

  letGo () { free(this.list, this.blocks) }
}

/** A sheet as it comes out of another thread. */
const sheetOf = held => Object.assign(Object.create(Sheet.prototype), held)
// a new list is full of zeros already
const filled = (List, count, value) => (value ? new List(count).fill(value) : new List(count))

// ------------------------------------------------------------------ water

const POOL = 8
/** The level of a point that lies in no water (`layWater`), and what the level 0 is written as. */
export const DRY = 0
export const SEA = 2 ** 20

// The points of a grid that lie in the water, a 1 for each, and the rows that hold any.
function wetPoints ({ pointsX, pointsY, cell, x0, y0 }, water, unit) {
  const wet = new Uint8Array(pointsX * pointsY)
  const rows = new Uint8Array(pointsY)
  // where an outline crosses a row, what lies to the east of it changes sides: pieces of one water that share an
  // edge change twice there, so that they are one
  const { x, y, vertexOffsets } = water
  const parts = water.partOffsets[water.featureCount]
  for (let p = 0; p < parts; p++) {
    const end = vertexOffsets[p + 1]
    for (let v = vertexOffsets[p], w = end - 1; v < end; w = v++) {
      const ay = (y[w] * unit - y0) / cell
      const by = (y[v] * unit - y0) / cell
      if (ay === by) continue
      const ax = (x[w] * unit - x0) / cell
      const bx = (x[v] * unit - x0) / cell
      const to = Math.min(pointsY, Math.ceil(Math.max(ay, by)))
      for (let j = Math.max(0, Math.ceil(Math.min(ay, by))); j < to; j++) {
        const i = Math.max(0, Math.ceil(ax + (j - ay) / (by - ay) * (bx - ax)))
        if (i >= pointsX) continue
        wet[j * pointsX + i] ^= 1
        rows[j] = 1
      }
    }
  }
  for (let j = 0; j < pointsY; j++) if (rows[j]) for (let k = j * pointsX, end = k + pointsX, on = 0; k < end; k++) wet[k] = on ^= wet[k]
  return [wet, rows]
}

/**
 * The level of the water at every point of a grid, in its units and SEA more, or DRY; null without water. The points of a
 * square of POOL each way that lie together in the water are a pool, and its height is one that a quarter of them lie
 * below: the outline runs over banks and quays, and what a model has kept of a bridge stands above. Each connected water
 * is looked at by itself. One that no water line runs in is level, at such a height of all its points. In any other the
 * level is looked for front by front from its lowest pool on, a front being the pools that lie together and equally far
 * from there: it is the lowest of theirs, and none lies above one farther up, so that the water falls along its course
 * and never climbs. `lows`: of `streetsOf`, or null: water that would stand over a bridge as low as its road lies AIR_M beneath it.
 */
export function layWater (grid, water, lines, unit, lows = null) {
  if (!water) return null
  const [wet, rows] = wetPoints(grid, water, unit)
  const { heights, pointsX, pointsY, cell, x0, y0 } = grid
  const out = new Int32Array(wet.length) // DRY
  const wide = Math.ceil(pointsX / POOL)
  const high = Math.ceil(pointsY / POOL)
  // The number of the first pool of every square; which of those of its square a point lies in stands in `wet`, from 1 on.
  const firsts = new Int32Array(wide * high + 1)
  const quarters = new Grow(Int32Array)
  const squares = new Grow(Int32Array)
  const own = new Int32Array(POOL * POOL)
  const stack = new Int32Array(POOL * POOL)
  const NEW = 255
  for (let b = 0; b < wide * high; b++) {
    firsts[b] = quarters.length
    const i0 = b % wide * POOL
    const j0 = Math.floor(b / wide) * POOL
    const i1 = Math.min(i0 + POOL, pointsX)
    const j1 = Math.min(j0 + POOL, pointsY)
    let any = 0
    for (let j = j0; j < j1; j++) if (rows[j]) for (let k = j * pointsX + i0, end = j * pointsX + i1; k < end; k++) if (wet[k]) { wet[k] = NEW; any++ }
    for (let j = j0, label = 1; any && j < j1; j++) {
      for (let k = j * pointsX + i0, end = j * pointsX + i1; k < end; k++) {
        if (wet[k] !== NEW) continue
        // the points that lie together with this one, their heights in order
        let n = 0
        let left = 0
        stack[left++] = k
        wet[k] = label
        while (left) {
          const at = stack[--left]
          let m = n++
          for (const h = heights[at]; m > 0 && own[m - 1] > h; m--) own[m] = own[m - 1]
          own[m] = heights[at]
          const i = at % pointsX
          for (const next of [i > i0 ? at - 1 : -1, i < i1 - 1 ? at + 1 : -1, at >= (j0 + 1) * pointsX ? at - pointsX : -1, at < (j1 - 1) * pointsX ? at + pointsX : -1]) {
            if (next < 0 || wet[next] !== NEW) continue
            wet[next] = label
            stack[left++] = next
          }
        }
        any -= n
        quarters.push(own[Math.floor(n / 4)])
        squares.push(b)
        label++
      }
    }
  }
  const count = firsts[wide * high] = quarters.length
  const poolAt = (i, j) => (i < 0 || j < 0 || i >= pointsX || j >= pointsY || !wet[j * pointsX + i] ? -1 : firsts[Math.floor(j / POOL) * wide + Math.floor(i / POOL)] + wet[j * pointsX + i] - 1)
  // which pools touch, across the sides and the corners of their squares
  const pairs = new Grow(Int32Array)
  const touch = (p, q) => {
    if (p < 0 || q < 0 || (pairs.length && pairs.list[pairs.length - 2] === p && pairs.list[pairs.length - 1] === q)) return
    pairs.push2(p, q)
  }
  for (let b = 0; b < wide * high; b++) {
    if (firsts[b] === firsts[b + 1]) continue
    const i0 = b % wide * POOL
    const j0 = Math.floor(b / wide) * POOL
    const i1 = i0 + POOL
    const j1 = j0 + POOL
    for (let n = 0; n < POOL; n++) touch(poolAt(i1 - 1, j0 + n), poolAt(i1, j0 + n))
    for (let n = 0; n < POOL; n++) touch(poolAt(i0 + n, j1 - 1), poolAt(i0 + n, j1))
    touch(poolAt(i1 - 1, j1 - 1), poolAt(i1, j1))
    touch(poolAt(i0, j1 - 1), poolAt(i0 - 1, j1))
  }
  const starts = new Int32Array(count + 1)
  for (let n = 0; n < pairs.length; n++) starts[pairs.list[n] + 1]++
  for (let p = 0; p < count; p++) starts[p + 1] += starts[p]
  const next = starts.slice()
  const beside = new Int32Array(pairs.length)
  for (let n = 0; n < pairs.length; n += 2) {
    const p = pairs.list[n]
    const q = pairs.list[n + 1]
    beside[next[p]++] = q
    beside[next[q]++] = p
  }
  // where water runs
  const runs = new Uint8Array(count)
  for (let p = 0; lines && p < lines.partOffsets[lines.featureCount]; p++) {
    for (let v = lines.vertexOffsets[p]; v < lines.vertexOffsets[p + 1] - 1; v++) {
      const ax = lines.x[v] * unit
      const ay = lines.y[v] * unit
      const dx = lines.x[v + 1] * unit - ax
      const dy = lines.y[v + 1] * unit - ay
      const pieces = Math.ceil(Math.hypot(dx, dy) / cell) || 1
      for (let k = 0; k < pieces; k++) {
        const pool = poolAt(Math.round((ax + dx * k / pieces - x0) / cell), Math.round((ay + dy * k / pieces - y0) / cell))
        if (pool >= 0) runs[pool] = 1
      }
    }
  }
  const most = new Int32Array(count).fill(2 ** 30) // the height of the lowest bridge over a pool
  const beneath = (level, bridge) => (level > bridge ? bridge - Math.round(AIR_M / grid.unit) : level)
  if (lows) underLows(grid, lows, (i, j) => i >= 0 && j >= 0 && i < pointsX && j < pointsY && wet[j * pointsX + i], (i, j, height) => {
    const p = poolAt(i, j)
    most[p] = Math.min(most[p], height)
  })
  // Visits the points of a pool: visit (point, east and north in its square).
  const pointsOf = (p, visit) => {
    const b = squares.list[p]
    const label = p - firsts[b] + 1
    const i0 = b % wide * POOL
    const j0 = Math.floor(b / wide) * POOL
    for (let j = j0; j < Math.min(j0 + POOL, pointsY); j++) for (let i = i0; i < Math.min(i0 + POOL, pointsX); i++) if (wet[j * pointsX + i] === label) visit(j * pointsX + i, i - i0, j - j0)
  }
  const levels = new Int32Array(count) // of every pool
  const far = new Int32Array(count).fill(-1) // how many pools it is from the lowest of its water
  const front = new Int32Array(count).fill(-1)
  const seen = new Uint8Array(count)
  const order = new Int32Array(count)
  for (let first = 0; first < count; first++) {
    if (seen[first]) continue
    let n = 0
    order[n++] = first
    seen[first] = 1
    let running = 0
    let low = Infinity
    let highest = -Infinity
    let start = first
    let under = 2 ** 30
    for (let m = 0; m < n; m++) {
      const p = order[m]
      running |= runs[p]
      if (quarters.list[p] < quarters.list[start]) start = p
      under = Math.min(under, most[p])
      pointsOf(p, k => {
        if (heights[k] < low) low = heights[k]
        if (heights[k] > highest) highest = heights[k]
      })
      for (let e = starts[p]; e < starts[p + 1]; e++) {
        if (seen[beside[e]]) continue
        seen[beside[e]] = 1
        order[n++] = beside[e]
      }
    }
    const tally = new Int32Array(highest - low + 1)
    let points = 0
    for (let m = 0; m < n; m++) pointsOf(order[m], k => { tally[heights[k] - low]++; points++ })
    const lowest = share => {
      let h = 0
      for (let left = Math.floor(share * points) - tally[0]; left >= 0; left -= tally[++h]);
      return low + h
    }
    const level = beneath(lowest(0.25), under)
    let still = !running
    if (running) {
      const least = lowest(0.05)
      let m = 0
      order[m++] = start
      far[start] = 0
      for (let done = 0; done < m; done++) {
        for (let e = starts[order[done]]; e < starts[order[done] + 1]; e++) {
          if (far[beside[e]] >= 0) continue
          far[beside[e]] = far[order[done]] + 1
          order[m++] = beside[e]
        }
      }
      const fronts = [] // their levels
      const from = [] // pairs: a front and one it comes from
      const members = []
      for (let m = 0; m < n; m++) {
        if (front[order[m]] >= 0) continue
        members.length = 0
        members.push(order[m])
        front[order[m]] = fronts.length
        let lowest = Infinity
        let under = 2 ** 30
        for (let q = 0; q < members.length; q++) {
          const p = members[q]
          lowest = Math.min(lowest, quarters.list[p])
          under = Math.min(under, most[p])
          for (let e = starts[p]; e < starts[p + 1]; e++) {
            const other = beside[e]
            if (far[other] < far[p]) from.push(fronts.length, front[other])
            if (far[other] !== far[p] || front[other] >= 0) continue
            front[other] = fronts.length
            members.push(other)
          }
        }
        // a dock pumped dry lies lower than the water it opens to
        fronts.push(beneath(Math.max(least, lowest), under))
      }
      for (let e = from.length - 2; e >= 0; e -= 2) fronts[from[e + 1]] = Math.min(fronts[from[e + 1]], fronts[from[e]])
      let low = Infinity
      let high = -Infinity
      for (const level of fronts) {
        low = Math.min(low, level)
        high = Math.max(high, level)
      }
      still = (high - low) * grid.unit <= SHAPE.still
      for (let m = 0; m < n; m++) levels[order[m]] = fronts[front[order[m]]]
    }
    for (let m = 0; m < n; m++) {
      const p = order[m]
      if (still) {
        pointsOf(p, k => { out[k] = SEA + level })
        continue
      }
      // between the middles of the squares around
      const around = new Array(9).fill(levels[p])
      let even = true
      for (let e = starts[p]; e < starts[p + 1]; e++) {
        const by = squares.list[beside[e]] - squares.list[p]
        const v = by > 1 ? 1 : by < -1 ? -1 : 0
        around[4 + 3 * v + by - v * wide] = levels[beside[e]]
        even &&= levels[beside[e]] === levels[p]
      }
      pointsOf(p, (k, i, j) => {
        if (even) {
          out[k] = SEA + levels[p]
          return
        }
        const u = (i + 0.5) / POOL - 0.5
        const v = (j + 0.5) / POOL - 0.5
        const a = u < 0 ? -1 : 1
        const b = v < 0 ? -1 : 1
        const fx = Math.abs(u)
        const fy = Math.abs(v)
        out[k] = SEA + Math.round((around[4] * (1 - fx) + around[4 + a] * fx) * (1 - fy) + (around[4 + 3 * b] * (1 - fx) + around[4 + 3 * b + a] * fx) * fy)
      })
    }
  }
  return out
}

// Goes along the bridges as low as their road and tells how high they lie, in units of the grid, over the points of the water: under
// (i, j, height). A bridge runs straight from bank to bank, a bank being the first dry ground beyond its end, up to
// SHAPE.brink away, and on as far as it climbs steeply: an end is seldom mapped to the metre. One in the midst of the water tells nothing.
function underLows (grid, { x, y, ends }, wet, under) {
  const { cell, x0, y0, unit } = grid
  const pointOf = (px, py) => [Math.round((px - x0) / cell), Math.round((py - y0) / cell)]
  const bankOf = (from, back) => {
    const dx = x[from] - x[back]
    const dy = y[from] - y[back]
    const long = Math.hypot(dx, dy) || 1
    let height = -Infinity
    for (let way = 0; way <= SHAPE.brink; way += cell) {
      const px = x[from] + dx / long * way
      const py = y[from] + dy / long * way
      if (wet(...pointOf(px, py))) continue
      const h = heightOn(grid, px, py)
      if (h - height < SHAPE.rim * cell) break
      height = h
    }
    return height
  }
  for (let s = 0, a = 0; s < ends.length; a = ends[s++]) {
    const b = ends[s] - 1
    let from = bankOf(a, a + 1)
    let to = bankOf(b, b - 1)
    if (from === -Infinity) from = to
    if (to === -Infinity) to = from
    if (from === -Infinity) continue
    let all = 0
    let way = 0
    for (let k = a; k < b; k++) all += Math.hypot(x[k + 1] - x[k], y[k + 1] - y[k])
    for (let k = a; k < b; k++) {
      const dx = x[k + 1] - x[k]
      const dy = y[k + 1] - y[k]
      const long = Math.hypot(dx, dy)
      const pieces = Math.ceil(long / cell) || 1
      for (let n = 0; n <= pieces; n++) {
        const [i, j] = pointOf(x[k] + dx * n / pieces, y[k] + dy * n / pieces)
        if (wet(i, j)) under(i, j, Math.floor((from + (to - from) * (way + long * n / pieces) / (all || 1)) / unit))
      }
      way += long
    }
  }
}

/**
 * How far the dry points of a grid around a water lie from its outline, in metres, and the level it has there, as a Sheet
 * of two numbers a point. `levels`: of `layWater`. Not in flat places, whose banks are low.
 */
export function shoresOf (grid, water, levels, unit, flat) {
  const { pointsX, pointsY, cell, x0, y0 } = grid
  const out = new Sheet(grid, 2, Infinity)
  const reach = SHAPE.shore + SHAPE.slope
  const { x, y, partOffsets, vertexOffsets } = water
  // the level of the water next to a place
  const levelNear = (x, y) => {
    const i = Math.floor((x - x0) / cell)
    const j = Math.floor((y - y0) / cell)
    let level = DRY
    for (let v = Math.max(0, j - 1); v <= Math.min(pointsY - 1, j + 2); v++) for (let u = Math.max(0, i - 1); u <= Math.min(pointsX - 1, i + 2); u++) level = Math.max(level, levels[v * pointsX + u])
    return level
  }
  for (let p = 0; p < partOffsets[water.featureCount]; p++) {
    const end = vertexOffsets[p + 1]
    for (let v = vertexOffsets[p], w = end - 1; v < end; w = v++) {
      const wx = x[w] * unit
      const wy = y[w] * unit
      const pieces = Math.max(1, Math.ceil(Math.hypot(x[v] * unit - wx, y[v] * unit - wy) / SHAPE.step))
      const dx = (x[v] * unit - wx) / pieces
      const dy = (y[v] * unit - wy) / pieces
      for (let k = 0; k < pieces; k++) {
        const ax = wx + k * dx
        const ay = wy + k * dy
        if (flat(ax, ay)) continue
        const level = levelNear(ax + dx / 2, ay + dy / 2)
        if (level === DRY) continue
        const i1 = Math.min(pointsX - 1, Math.floor((Math.max(ax, ax + dx) + reach - x0) / cell))
        const j1 = Math.min(pointsY - 1, Math.floor((Math.max(ay, ay + dy) + reach - y0) / cell))
        for (let j = Math.max(0, Math.ceil((Math.min(ay, ay + dy) - reach - y0) / cell)); j <= j1; j++) {
          for (let i = Math.max(0, Math.ceil((Math.min(ax, ax + dx) - reach - x0) / cell)); i <= i1; i++) {
            if (levels[j * pointsX + i] !== DRY) continue
            const px = x0 + i * cell - ax
            const py = y0 + j * cell - ay
            const t = Math.max(0, Math.min(1, (px * dx + py * dy) / (dx * dx + dy * dy || 1)))
            const d = Math.hypot(px - t * dx, py - t * dy)
            const at = out.at(i, j)
            if (d >= out.list[at] || d > reach) continue
            out.list[at] = d
            out.list[at + 1] = level
          }
        }
      }
    }
  }
  return out
}

// ------------------------------------------------------------------ flat places

/**
 * Whether the ground of a place is flat, by the squares of 2 km from the system's origin on it lies in: what bumps a flat
 * city has come from the elevation model, and nothing but its water is shaped. (x, y in metres) -> a boolean.
 */
export function flatGround ({ heights, pointsX, pointsY, cell, unit, x0, y0, origin = [0, 0] }) {
  const per = Math.max(1, Math.round(SHAPE.square / cell))
  const i0 = Math.round((x0 + origin[0]) / cell)
  const j0 = Math.round((y0 + origin[1]) / cell)
  const a = Math.floor(i0 / per)
  const b = Math.floor(j0 / per)
  const wide = Math.floor((i0 + pointsX - 1) / per) - a + 1
  const flat = new Uint8Array(wide * (Math.floor((j0 + pointsY - 1) / per) - b + 1))
  for (let s = 0; s < flat.length; s++) {
    const list = []
    // every fourth point says as much
    const from = Math.max(0, (a + s % wide) * per - i0)
    for (let j = Math.max(0, (b + Math.floor(s / wide)) * per - j0), to = Math.min(pointsY, (b + Math.floor(s / wide) + 1) * per - j0 + 1); j < to; j += 4) {
      for (let i = from; i < Math.min(pointsX, (a + s % wide + 1) * per - i0 + 1); i += 4) list.push(heights[j * pointsX + i])
    }
    const sorted = Int32Array.from(list).sort()
    const n = sorted.length - 1
    flat[s] = Number((sorted[Math.floor(0.98 * n)] - sorted[Math.floor(0.02 * n)]) * unit < SHAPE.flat)
  }
  return (x, y) => {
    const i = Math.floor(((x - x0) / cell + i0) / per) - a
    const j = Math.floor(((y - y0) / cell + j0) / per) - b
    return flat[Math.max(0, Math.min(flat.length / wide - 1, j)) * wide + Math.max(0, Math.min(wide - 1, i))] === 1
  }
}

// ------------------------------------------------------------------ streets

/**
 * The ways on the ground that shape it, streets and rails, as places SHAPE.step apart at most, whatever the ground is:
 * { x, y, halves, ends }, in metres, half the width of the way from a place to the next, and per stretch where its places
 * end. Walks along a street lie on the ground of that; stairs and paths shape nothing, nor does what lies off the ground.
 * `decks`: x, y and how far around it a place counts as beside a deck, and `starts`, x, y of the places where a way leaves
 * the ground. `lows`: the bridges that lie as low as their road, as the ways: { x, y, halves, ends }; `feet`: places of the last metres
 * of a ramp, four numbers each: x, y and the way to the left edge.
 */
export function streetsOf (roads, unit) {
  const [xs, ys, halves] = [0, 1, 2].map(() => new Grow(Float64Array))
  const ends = new Grow(Uint32Array)
  const [decks, starts, brinks, feet] = [0, 1, 2, 3].map(() => new Grow(Float64Array))
  const lows = { x: new Grow(Float64Array), y: new Grow(Float64Array), halves: new Grow(Float64Array), ends: new Grow(Uint32Array) }
  const ramps = { x: new Grow(Float64Array), y: new Grow(Float64Array), halves: new Grow(Float64Array), ends: new Grow(Uint32Array) }
  let first = 0
  const stop = () => {
    if (xs.length > first) ends.push(first = xs.length)
  }
  const put = (x, y, half) => {
    xs.push(x)
    ys.push(y)
    halves.push(half)
  }
  const { x, y, columns, partOffsets, vertexOffsets } = roads
  const styles = new Map()
  // where a line runs on a deck, and where it leaves the ground
  const decksOf = (f, v0, zs, states, style, oneway) => {
    for (let p = partOffsets[f]; p < partOffsets[f + 1]; p++) {
      const a = vertexOffsets[p]
      const b = vertexOffsets[p + 1] - 1
      const lies = v => v >= a && v < b && !states[v - v0].tunnel && !zs[v - v0] && !zs[v + 1 - v0]
      const high = v => v >= a && v < b && !states[v - v0].tunnel && (zs[v - v0] > 0 || zs[v + 1 - v0] > 0)
      const deck = v => high(v) && !onGround(zs, v - v0, states[v - v0])
      const foot = v => high(v) && !states[v - v0].bridge && Math.min(zs[v - v0], zs[v + 1 - v0]) >= 0 && Math.min(zs[v - v0], zs[v + 1 - v0]) < FOOT_M
      // (what leads to a low bridge is no ramp: that has its height from the bank there)
      const ramp = v => foot(v) && Math.max(zs[v - v0], zs[v + 1 - v0]) > LOW_M
      const low = v => high(v) && states[v - v0].bridge && [v, v + 1].every(w => zs[w - v0] >= 0 && zs[w - v0] <= LOW_M)
      for (let v = a; v <= b; v++) {
        // (where the line itself ends another one goes on along the ground)
        if (!zs[v - v0] && ((v > a && !lies(v - 1)) || (v < b && !lies(v)))) starts.push2(x[v] * unit, y[v] * unit)
        if (zs[v - v0] >= 0 && zs[v - v0] <= LOW_M && (deck(v - 1) || deck(v))) brinks.push2(x[v] * unit, y[v] * unit)
        if (!style.light && !zs[v - v0] && (high(v - 1) || high(v))) decks.push3(x[v] * unit, y[v] * unit, SHAPE.near)
        if (!high(v)) continue
        const dx = (x[v + 1] - x[v]) * unit
        const dy = (y[v + 1] - y[v]) * unit
        const pieces = Math.max(1, Math.ceil(Math.hypot(dx, dy) / SHAPE.step))
        if (low(v)) {
          const half = halfWidth(style, states[v - v0], oneway)
          if (low(v - 1)) lows.halves.list[lows.halves.length - 1] = half
          for (const w of low(v - 1) ? [v + 1] : [v, v + 1]) {
            lows.x.push(x[w] * unit)
            lows.y.push(y[w] * unit)
            lows.halves.push(half)
          }
          if (!low(v + 1)) lows.ends.push(lows.x.length)
        }
        const za = zs[v - v0]
        const zb = zs[v + 1 - v0]
        if (ramp(v)) {
          const half = halfWidth(style, states[v - v0], oneway)
          if (ramp(v - 1)) ramps.halves.list[ramps.halves.length - 1] = half
          for (const w of ramp(v - 1) ? [v + 1] : [v, v + 1]) {
            ramps.x.push(x[w] * unit)
            ramps.y.push(y[w] * unit)
            ramps.halves.push(half)
          }
          if (!ramp(v + 1)) ramps.ends.push(ramps.x.length)
        }
        if (foot(v)) {
          const ax = x[v] * unit
          const ay = y[v] * unit
          const ox = x[v + 1] * unit - ax
          const oy = y[v + 1] * unit - ay
          const long = Math.hypot(ox, oy)
          const by = halfWidth(style, states[v - v0], oneway) / (long || 1)
          const steps = Math.max(1, Math.ceil(long / SHAPE.step))
          for (let k = 0; k <= steps; k++) {
            if (za + (zb - za) * k / steps >= FOOT_M) continue
            feet.push2(ax + ox * k / steps, ay + oy * k / steps)
            feet.push2(-oy * by, ox * by)
          }
        }
        const wide = halfWidth(style, states[v - v0], oneway) + SHAPE.under
        for (let k = 0; k <= pieces; k++) decks.push3(x[v] * unit + dx * k / pieces, y[v] * unit + dy * k / pieces, wide)
      }
    }
  }
  for (let f = 0; f < roads.featureCount; f++) {
    const code = 256 * roads.kind[f] + (columns.class ? columns.class[f] : 0)
    if (!styles.has(code)) styles.set(code, segmentStyle(roads.kind[f], code & 255))
    const style = styles.get(code)
    const v0 = vertexOffsets[partOffsets[f]]
    const zs = columns.zs && lengthOf(columns.zs, f) ? vertexHeights(roads, f) : null
    if (style.light && !zs) continue
    const states = edgeStates(roads, f)
    const oneway = Boolean(columns.oneway && columns.oneway[f])
    if (zs) decksOf(f, v0, zs, states, style, oneway)
    if (style.light) continue
    const lies = v => { const s = states[v - v0]; return !s.bridge && !s.tunnel && !s.enclosed && !(zs && (zs[v - v0] || zs[v + 1 - v0])) }
    // the bake leaves it no more in its turns
    const most = Math.max(roomInTurns(roads, f, unit, lies), halfWidth(style, { width: 0 }, oneway)) / 2
    for (let p = partOffsets[f]; p < partOffsets[f + 1]; p++) {
      for (let v = vertexOffsets[p]; v < vertexOffsets[p + 1] - 1; v++) {
        const state = states[v - v0]
        if (state.enclosed || !onGround(zs, v - v0, state)) {
          stop()
          continue
        }
        const half = Math.min(halfWidth(style, state, oneway), state.bridge ? Infinity : most)
        const ax = x[v] * unit
        const ay = y[v] * unit
        const dx = x[v + 1] * unit - ax
        const dy = y[v + 1] * unit - ay
        const pieces = Math.max(1, Math.ceil(Math.hypot(dx, dy) / SHAPE.step))
        if (xs.length === first) put(ax, ay, half)
        halves.list[halves.length - 1] = half
        for (let k = 1; k <= pieces; k++) put(ax + dx * k / pieces, ay + dy * k / pieces, half)
      }
      stop()
    }
  }
  const out = { x: xs.take(), y: ys.take(), halves: halves.take(), ends: ends.take(), decks: decks.take(), starts: starts.take(), brinks: brinks.take(), feet: feet.take(), lows: { x: lows.x.take(), y: lows.y.take(), halves: lows.halves.take(), ends: lows.ends.take() }, ramps: { x: ramps.x.take(), y: ramps.y.take(), halves: ramps.halves.take(), ends: ramps.ends.take() } }
  return { ...out, walks: walksBefore(roads, unit, out.brinks, styles) }
}

// Whether an edge between two heights over the ground belongs to the street on it: also the step onto a bridge that lies as low as its
// road (`LOW_M`), up to where that begins.
const LOW_M = 0.15
const LOW_STEP_M = 3
const FOOT_M = 1.5 - 1e-6 // so low a ramp is beside its foot, where the ground drawn too high would cover it (no tie hangs on rounding)
const AIR_M = 0.3
const onGround = (zs, k, state) => !state.tunnel && (!zs || (!zs[k] && !zs[k + 1]) || (zs[k] >= 0 && zs[k + 1] >= 0 && zs[k] <= LOW_M && zs[k + 1] <= LOW_M && !state.bridge))

const placeOf = (x, y) => Math.round(x * 50) * 2 ** 26 + Math.round(y * 50) // two places of one number are the same

// The last metres on the ground of the walks that go onto a deck, as `streetsOf` has the streets; the deck may be of another line, and
// the walk without heights of its own.
function walksBefore (roads, unit, brinks, styles) {
  const known = new Set()
  for (let k = 0; k < brinks.length; k += 2) known.add(placeOf(brinks[k], brinks[k + 1]))
  const [xs, ys, halves] = [0, 1, 2].map(() => new Grow(Float64Array))
  const ends = new Grow(Uint32Array)
  const { x, y, columns, partOffsets, vertexOffsets } = roads
  for (let f = 0; known.size && f < roads.featureCount; f++) {
    const style = styles.get(256 * roads.kind[f] + (columns.class ? columns.class[f] : 0))
    if (!style.light) continue
    const v0 = vertexOffsets[partOffsets[f]]
    let zs = null
    let states = null
    for (let p = partOffsets[f]; p < partOffsets[f + 1]; p++) {
      const a = vertexOffsets[p]
      const b = vertexOffsets[p + 1] - 1
      const high = columns.zs && lengthOf(columns.zs, f)
      for (let v = a; v <= b; v += high || v === b ? 1 : b - a) {
        if (!known.has(placeOf(x[v] * unit, y[v] * unit))) continue
        zs ??= vertexHeights(roads, f)
        states ??= edgeStates(roads, f)
        for (const by of [-1, 1]) {
          // from the deck back, and put in the other way round
          const way = [[x[v] * unit, y[v] * unit]]
          let long = 0
          for (let w = v; long <= SHAPE.brink + SHAPE.step && w + by >= a && w + by <= b && onGround(zs, Math.min(w, w + by) - v0, states[Math.min(w, w + by) - v0]); w += by) {
            const ax = x[w] * unit
            const ay = y[w] * unit
            const dx = x[w + by] * unit - ax
            const dy = y[w + by] * unit - ay
            const pieces = Math.max(1, Math.ceil(Math.hypot(dx, dy) / SHAPE.step))
            for (let k = 1; k <= pieces; k++) way.push([ax + dx * k / pieces, ay + dy * k / pieces])
            long += Math.hypot(dx, dy)
          }
          if (way.length < 2) continue
          for (const [px, py] of way.reverse()) { xs.push(px); ys.push(py); halves.push(halfWidth(style, { width: 0 }, false)) }
          ends.push(xs.length)
        }
      }
    }
  }
  return { x: xs.take(), y: ys.take(), halves: halves.take(), ends: ends.take() }
}

// Puts into a sheet the ground between two places of a street, each at its height.
const laying = ({ pointsX, pointsY, cell, x0, y0 }, sheet) => (ax, ay, ha, bx, by, hb, half) => {
  const inner = half + SHAPE.beside
  const reach = inner + SHAPE.blend
  const dx = bx - ax
  const dy = by - ay
  const length2 = dx * dx + dy * dy || 1
  const i0 = Math.max(0, Math.ceil((Math.min(ax, bx) - reach - x0) / cell))
  const i1 = Math.min(pointsX - 1, Math.floor((Math.max(ax, bx) + reach - x0) / cell))
  const j1 = Math.min(pointsY - 1, Math.floor((Math.max(ay, by) + reach - y0) / cell))
  for (let j = Math.max(0, Math.ceil((Math.min(ay, by) - reach - y0) / cell)); j <= j1; j++) {
    const py = y0 + j * cell - ay
    for (let i = i0; i <= i1; i++) {
      const px = x0 + i * cell - ax
      const t = Math.max(0, Math.min(1, (px * dx + py * dy) / length2))
      const ox = px - t * dx
      const oy = py - t * dy
      const d2 = ox * ox + oy * oy
      if (d2 >= reach * reach) continue
      const share = d2 <= inner * inner ? 1 : (reach - Math.sqrt(d2)) / SHAPE.blend
      const at = sheet.at(i, j)
      const sums = sheet.list
      // of two streets close above one another the nearer one counts
      const weight = share * share / (1 + d2)
      sums[at] += weight
      sums[at + 1] += weight * (ha + t * (hb - ha))
      if (share > sums[at + 2]) sums[at + 2] = share
    }
  }
}

/**
 * Gives the ground beneath the streets of a grid their height, level across and evened out along, and beside them goes
 * back to its own. `streets`: of `streetsOf`. Gives the places of those that do not lie in flat country, four numbers
 * each: x, y and the way to the left edge, in metres.
 */
export function layStreets (grid, { x, y, halves, ends }, flat) {
  const places = new Grow(Float64Array)
  // for every point the weights and the weighted heights of the streets around, and how much of it is theirs; in 64 bits,
  // so that the order the streets come in changes nothing
  const sheet = new Sheet(grid, 3, 0, Float64Array)
  const lay = laying(grid, sheet)
  let h = new Float64Array(64)
  const most = Math.round(SHAPE.even / SHAPE.step)
  for (let s = 0, a = 0; s < ends.length; a = ends[s++]) {
    const n = ends[s] - a
    // one that lies in flat country as a whole stays as it is
    let level = 0
    while (level < n && flat(x[a + level], y[a + level])) level++
    if (level === n) continue
    if (h.length < n) h = new Float64Array(2 * n)
    // (of one that leaves it all heights count, or its first places on the hill would be evened out with none)
    for (let i = 0; i < n; i++) h[i] = heightOn(grid, x[a + i], y[a + i])
    let before = true // whether the ground lies as the street does at the place before
    let last = 0 // and the height of the street there
    for (let i = 0; i < n; i++) {
      const k = Math.min(i, n - 1 - i, most)
      // evened out over as many places on both sides, fewer near an end, which keeps its height for what goes on there
      let sum = 0
      for (let m = i - k; m <= i + k; m++) sum += h[m]
      const e = sum / (2 * k + 1)
      const px = x[a + i]
      const py = y[a + i]
      let lies = flat(px, py)
      if (!lies) {
        const from = a + Math.min(i, n - 2)
        const dx = x[from + 1] - x[from]
        const dy = y[from + 1] - y[from]
        const half = halves[from]
        const by = 1 / (Math.hypot(dx, dy) || 1)
        places.push2(px, py)
        places.push2(-dy * by * half, dx * by * half)
        const ox = -dy * by * (half + SHAPE.beside)
        const oy = dx * by * (half + SHAPE.beside)
        lies = Math.abs(h[i] - e) < SHAPE.lies && Math.abs(heightOn(grid, px + ox, py + oy) - e) < SHAPE.lies && Math.abs(heightOn(grid, px - ox, py - oy) - e) < SHAPE.lies
      }
      if (i && !(lies && before)) lay(x[a + i - 1], y[a + i - 1], last, px, py, e, halves[a + i - 1])
      before = lies
      last = e
    }
  }
  settled(grid, sheet, (k, height) => { grid.heights[k] = height })
  return places.take()
}

// set (point of the grid, height) for every point a street lies over. The sheet is let go of: a city's are fifty megabytes, which would lie in the
// thread until its collector comes.
const settled = ({ heights, pointsX, unit }, sheet, set) => {
  const sums = sheet.list
  sheet.visit((i, j, at) => {
    if (!sums[at]) return
    const k = j * pointsX + i
    set(k, Math.round(heights[k] + sums[at + 2] * (sums[at + 1] / sums[at] / unit - heights[k]) + TIE))
  })
  sheet.letGo()
}

/**
 * Takes out of the ground beneath the streets the humps and pits beside and beneath the bridges, where the elevation model has
 * kept a part of a bridge or of what was there before: both sides so steep as no street is, and within a short way of
 * one another. From one rim to the other the street goes straight on. One that another way runs over evenly stays: where
 * a railway crosses on its bank the file has both on the ground, and the tracks would drop into the street. Gives { places, before }: those of streets that
 * had none in flat country, as `layStreets` gives them, and { points, heights } of the points that changed as they were, on which
 * the decks that end above them go on standing (drape.js `anchorAt`).
 */
export function evenHumps (grid, streets, flat) {
  const { x, y, halves, ends, decks, starts } = streets
  const places = new Grow(Float64Array)
  const sheet = new Sheet(grid, 3, 0, Float64Array)
  const lay = laying(grid, sheet)
  // where a deck is near: the decks by the squares of the grid they reach into, those beyond its edge by the square there
  const squares = new Squares(grid, SHAPE.near)
  const at0 = new Uint32Array(squares.count + 1)
  const eachDeck = put => { for (let k = 0; k < decks.length; k += 3) squares.visit(decks[k], decks[k + 1], decks[k + 2], put, k) }
  eachDeck(c => { at0[c + 1]++ })
  for (let c = 0; c < squares.count; c++) at0[c + 1] += at0[c]
  const here = new Uint32Array(at0[squares.count])
  const next = at0.slice()
  eachDeck((c, k) => { here[next[c]++] = k })
  const maybe = (px, py) => { const c = squares.of(px, py); return at0[c + 1] > at0[c] }
  const near = (px, py) => {
    const c = squares.of(px, py)
    for (let n = at0[c]; n < at0[c + 1]; n++) {
      const k = here[n]
      if (Math.hypot(decks[k] - px, decks[k + 1] - py) <= decks[k + 2]) return true
    }
    return false
  }
  const runs = [] // { from, to } in the places of all, their `heights` from one to the other, and the places they move
  const inRun = new Set()
  let [h, at] = [0, 1].map(() => new Float64Array(64))
  for (let s = 0, a = 0; s < ends.length; a = ends[s++]) {
    const n = ends[s] - a
    // all between the two rims lies beside a deck, so also the place after a first steep step
    let first = 1
    while (first + 1 < n && !maybe(x[a + first], y[a + first])) first++
    if (first + 1 >= n) continue
    if (h.length < n) [h, at] = [0, 1].map(() => new Float64Array(2 * n))
    for (let i = 0; i < n; i++) {
      h[i] = heightOn(grid, x[a + i], y[a + i])
      at[i] = i ? at[i - 1] + Math.hypot(x[a + i] - x[a + i - 1], y[a + i] - y[a + i - 1]) : 0
    }
    for (let i = first - 1; i + 2 < n; i++) {
      const found = maybe(x[a + i + 1], y[a + i + 1]) ? humpFrom(h, at, i, n) : null
      if (!found) continue
      const [from, to] = found
      let beside = true
      for (let k = from + 1; k < to && beside; k++) beside = near(x[a + k], y[a + k])
      if (!beside) continue
      const run = { from: a + from, to: a + to, heights: [], moved: [] }
      for (let k = from; k <= to; k++) {
        const height = h[from] + (h[to] - h[from]) * (at[k] - at[from]) / (at[to] - at[from])
        run.heights.push(height)
        inRun.add(a + k)
        if (Math.abs(height - h[k]) > 1) run.moved.push(a + k)
      }
      runs.push(run)
      i = to - 1
    }
  }
  const crossed = runs.length ? crossedEvenly(grid, { x, y, halves, ends }, runs, inRun) : null
  runs.forEach(({ from, heights }, r) => {
    if (crossed.has(r)) return
    for (let n = 1; n < heights.length; n++) {
      const k = from + n
      lay(x[k - 1], y[k - 1], heights[n - 1], x[k], y[k], heights[n], halves[k - 1])
      if (!flat(x[k], y[k])) continue
      const dx = x[k] - x[k - 1]
      const dy = y[k] - y[k - 1]
      const by = halves[k - 1] / (Math.hypot(dx, dy) || 1)
      places.push2(x[k], y[k])
      places.push2(-dy * by, dx * by)
    }
  })
  // where a way leaves the ground both keep its height
  const kept = new Set()
  if (sheet.made) {
    for (let k = 0; k < starts.length; k += 2) {
      const i = Math.floor((starts[k] - grid.x0) / grid.cell)
      const j = Math.floor((starts[k + 1] - grid.y0) / grid.cell)
      for (const v of [j, j + 1]) for (const u of [i, i + 1]) kept.add(v * grid.pointsX + u)
    }
  }
  const points = new Grow(Uint32Array)
  const was = new Grow(Int32Array)
  const changed = []
  settled(grid, sheet, (k, height) => { if (!kept.has(k) && height !== grid.heights[k]) changed.push([k, height]) })
  changed.sort((p, q) => p[0] - q[0])
  for (const [k, height] of changed) {
    points.push(k)
    was.push(grid.heights[k])
    grid.heights[k] = height
  }
  const list = places.take()
  const { places: more, held } = holdBrinks(grid, streets, flat)
  const all = new Float64Array(list.length + more.length)
  all.set(list)
  all.set(more, list.length)
  return { places: all, before: { points: points.take(), heights: was.take() }, held }
}

/**
 * Carries the banks of what a deck crosses up to the deck: a way that falls steeply over its last metres before one goes on level from
 * where it begins to. The end of a bridge is seldom mapped to the metre, and elevation data have no walls but slopes: tied to
 * the ground there the deck would hang down at that end, and the way before it with it. Not where another street lies
 * lower beside it. Gives { places, held }: those of the streets before a deck that had none in flat country, and the points of the grid
 * beneath these streets.
 */
function holdBrinks (grid, { x, y, halves, ends, brinks, feet, lows, ramps, walks }, flat) {
  const places = new Grow(Float64Array)
  for (let k = 0; k < feet.length; k += 4) {
    if (flat(feet[k], feet[k + 1])) continue
    places.push2(feet[k], feet[k + 1])
    places.push2(feet[k + 2], feet[k + 3])
  }
  // low bridges, over a brook too narrow for the drawn ground to show
  for (let s = 0, a = 0; s < lows.ends.length; a = lows.ends[s++]) {
    for (let k = a; k + 1 < lows.ends[s]; k++) {
      const dx = lows.x[k + 1] - lows.x[k]
      const dy = lows.y[k + 1] - lows.y[k]
      const long = Math.hypot(dx, dy)
      const pieces = Math.max(1, Math.ceil(long / LOW_STEP_M))
      const by = lows.halves[k] / (long || 1)
      for (let n = 0; n <= pieces; n++) {
        places.push2(lows.x[k] + dx * n / pieces, lows.y[k] + dy * n / pieces)
        places.push2(-dy * by, dx * by)
      }
    }
  }
  const known = new Set()
  for (let k = 0; k < brinks.length; k += 2) known.add(placeOf(brinks[k], brinks[k + 1]))
  if (!known.size) return { places: places.take(), held: new Uint32Array(0) }
  // the ground is drawn through a street up to its deck: also in flat country, where no other place of one counts, and
  // beside the water, where a bank is drawn low
  const banks = new Sheet(grid, 3, 0, Float64Array)
  const bank = laying(grid, banks)
  const show = (list, k, m) => {
    if (list === walks) return
    const dx = list.x[m] - list.x[k]
    const dy = list.y[m] - list.y[k]
    const half = list.halves[Math.min(k, m)]
    bank(list.x[k], list.y[k], 0, list.x[m], list.y[m], 0, half)
    if (!flat(list.x[m], list.y[m])) return
    const by = half / (Math.hypot(dx, dy) || 1)
    places.push2(list.x[m], list.y[m])
    places.push2(-dy * by, dx * by)
  }
  const runs = [] // { list, at: the places from the edge to the deck, height }
  const inRun = new Set()
  for (const list of [{ x, y, halves, ends }, walks]) {
    for (let s = 0, a = 0; s < list.ends.length; a = list.ends[s++]) {
      const b = list.ends[s] - 1
      for (const [from, by] of [[b, -1], [a, 1]]) {
        if (b === a || !known.has(placeOf(list.x[from], list.y[from]))) continue
        for (let k = from, way = 0; k + by >= a && k + by <= b && way < SHAPE.brink; k += by) {
          show(list, k + by, k)
          way += Math.hypot(list.x[k + by] - list.x[k], list.y[k + by] - list.y[k])
        }
        const low = heightOn(grid, list.x[from], list.y[from])
        const at = [from]
        let height = low
        let long = 0
        let edge = false
        for (let k = from + by; k >= a && k <= b; k += by) {
          const step = Math.hypot(list.x[k] - list.x[k - by], list.y[k] - list.y[k - by])
          const h = heightOn(grid, list.x[k], list.y[k])
          if (step && h - height < SHAPE.rim * step) { edge = true; break }
          long += step
          if (long > SHAPE.brink) break
          height = h
          at.push(k)
        }
        // (a way that ends at the edge itself goes on level too)
        edge ||= long <= SHAPE.brink
        if (!edge || height - low < SHAPE.bankLow) continue
        runs.push({ list, at: at.reverse(), height })
        if (list !== walks) for (const k of at) inRun.add(k)
      }
    }
  }
  const beside = runs.length ? besideLower(grid, { x, y }, runs, inRun) : null
  const sheet = new Sheet(grid, 3, 0, Float64Array)
  const lay = laying(grid, sheet)
  runs.forEach(({ list, at, height }, r) => {
    if (beside.has(r)) return
    for (let n = 1; n < at.length; n++) {
      const k = at[n - 1]
      const m = at[n]
      const half = list.halves[Math.min(k, m)]
      lay(list.x[k], list.y[k], height, list.x[m], list.y[m], height, half)
    }
  })
  const changed = []
  settled(grid, sheet, (k, height) => { if (height > grid.heights[k]) changed.push([k, height]) })
  for (const [k, height] of changed) grid.heights[k] = height
  // and no ground stands over a low bridge, where the elevation model has kept a wall or trees
  const under = new Sheet(grid, 3, 0, Float64Array)
  const lower = laying(grid, under)
  for (let s = 0, a = 0; s < lows.ends.length; a = lows.ends[s++]) {
    const b = lows.ends[s] - 1
    const [from, to] = [a, b].map(k => heightOn(grid, lows.x[k], lows.y[k]))
    const long = k => Math.hypot(lows.x[k + 1] - lows.x[k], lows.y[k + 1] - lows.y[k])
    let all = 0
    let way = 0
    for (let k = a; k < b; k++) all += long(k)
    for (let k = a; k < b; k++) {
      const height = from + (to - from) * way / (all || 1)
      way += long(k)
      lower(lows.x[k], lows.y[k], height, lows.x[k + 1], lows.y[k + 1], from + (to - from) * way / (all || 1), lows.halves[k])
    }
  }
  // Nor is it higher beside the foot of a ramp than straight on from one of its points to the next: where the land beneath the
  // bridge is a cut it lies no higher than the streets (deck-ground.js), whatever the file has. Where a bank falls between the
  // two the ground is only as high on either side as in the middle.
  for (let s = 0, a = 0; s < ramps.ends.length; a = ramps.ends[s++]) {
    for (let k = a; k + 1 < ramps.ends[s]; k++) {
      const ax = ramps.x[k]
      const ay = ramps.y[k]
      const dx = ramps.x[k + 1] - ax
      const dy = ramps.y[k + 1] - ay
      const long = Math.hypot(dx, dy)
      const pieces = Math.max(1, Math.ceil(long / LOW_STEP_M))
      const heights = Array.from({ length: pieces + 1 }, (_, n) => heightOn(grid, ax + dx * n / pieces, ay + dy * n / pieces))
      // (a centimetre more: no tie hangs on rounding)
      if (heights.some((h, n) => n && Math.abs(h - heights[n - 1]) > SHAPE.rim * long / pieces + 0.01)) {
        for (let n = 0; n < pieces; n++) lower(ax + dx * n / pieces, ay + dy * n / pieces, heights[n], ax + dx * (n + 1) / pieces, ay + dy * (n + 1) / pieces, heights[n + 1], ramps.halves[k])
      } else lower(ax, ay, heights[0], ramps.x[k + 1], ramps.y[k + 1], heights[pieces], ramps.halves[k])
    }
  }
  const lowered = new Map()
  settled(grid, under, (k, height) => { if (height < grid.heights[k]) lowered.set(k, height) })
  // but for the ends and the streets beyond them, whose height the bridge has
  for (const [ways, by] of [[lows, -1.5 * grid.cell], [ramps, 0]]) {
    for (let s = 0, a = 0; s < ways.ends.length; a = ways.ends[s++]) {
      const b = ways.ends[s] - 1
      for (const [k, back] of [[a, a + 1], [b, b - 1]]) {
        const dx = ways.x[k] - ways.x[back]
        const dy = ways.y[k] - ways.y[back]
        const long = Math.hypot(dx, dy) || 1
        const reach = ways.halves[k] + SHAPE.beside + SHAPE.blend
        const span = (v, by) => Math.floor((v + by) / grid.cell)
        for (let j = span(ways.y[k] - grid.y0, -reach); j <= span(ways.y[k] - grid.y0, reach) + 1; j++) {
          for (let i = span(ways.x[k] - grid.x0, -reach); i <= span(ways.x[k] - grid.x0, reach) + 1; i++) {
            const ox = grid.x0 + i * grid.cell - ways.x[k]
            const oy = grid.y0 + j * grid.cell - ways.y[k]
            if (i >= 0 && i < grid.pointsX && (ox * dx + oy * dy) / long > by) lowered.delete(j * grid.pointsX + i)
          }
        }
      }
    }
  }
  for (const [k, height] of lowered) grid.heights[k] = height
  const held = new Grow(Uint32Array)
  if (banks.made) banks.visit((i, j, at) => { if (banks.list[at + 2] === 1) held.push(j * grid.pointsX + i) })
  banks.letGo()
  return { places: places.take(), held: held.take() }
}

// Those of such runs beside which another street lies lower than they would, by their numbers: the ground would rise over it.
function besideLower (grid, { x, y }, runs, inRun) {
  const cell = 2 * SHAPE.step
  const cells = new Map()
  runs.forEach(({ list, at, height }, r) => {
    for (const k of at) {
      const reach = list.halves[k] + SHAPE.beside
      const span = (v, by) => Math.floor((v + by) / cell)
      for (let i = span(list.x[k], -reach); i <= span(list.x[k], reach); i++) {
        for (let j = span(list.y[k], -reach); j <= span(list.y[k], reach); j++) {
          const key = i * 1000003 + j
          if (!cells.has(key)) cells.set(key, [])
          cells.get(key).push([r, list.x[k], list.y[k], reach, height])
        }
      }
    }
  })
  const out = new Set()
  for (let k = 0; k < x.length; k++) {
    const near = cells.get(Math.floor(x[k] / cell) * 1000003 + Math.floor(y[k] / cell))
    if (!near || inRun.has(k)) continue
    const h = heightOn(grid, x[k], y[k])
    for (const [r, px, py, reach, height] of near) if (height - h > SHAPE.bankLow && Math.hypot(px - x[k], py - y[k]) <= reach) out.add(r)
  }
  return out
}

// The squares of so many metres over a grid, by their numbers; what lies beyond its edge is counted to the square there.
class Squares {
  constructor ({ pointsX, pointsY, cell, x0, y0 }, size) {
    const [wide, high] = [pointsX, pointsY].map(n => Math.floor((n - 1) * cell / size) + 1)
    Object.assign(this, { x0, y0, size, wide, high, count: wide * high })
  }

  column (x) { return Math.max(0, Math.min(this.wide - 1, Math.floor((x - this.x0) / this.size))) }

  row (y) { return Math.max(0, Math.min(this.high - 1, Math.floor((y - this.y0) / this.size))) }

  of (x, y) { return this.row(y) * this.wide + this.column(x) }

  /** put (number, k) for every square that a circle's box touches. */
  visit (x, y, r, put, k) {
    const i1 = this.column(x + r)
    const j1 = this.row(y + r)
    for (let j = this.row(y - r); j <= j1; j++) for (let i = this.column(x - r); i <= i1; i++) put(j * this.wide + i, k)
  }
}

// Those of the runs that another way crosses evenly on what they would move, by their numbers. A track beside another,
// whose line begins on the same hump, does not cross it.
function crossedEvenly (grid, { x, y, halves, ends }, runs, inRun) {
  const cell = 2 * SHAPE.step
  const cells = new Map()
  // most places lie far from all of them
  const squares = new Squares(grid, SHAPE.near)
  const some = new Uint8Array(squares.count)
  runs.forEach(({ moved }, r) => {
    for (const k of moved) {
      const reach = halves[k] + SHAPE.beside
      squares.visit(x[k], y[k], reach + cell, c => { some[c] = 1 })
      const span = (v, by) => Math.floor((v + by) / cell)
      for (let i = span(x[k], -reach); i <= span(x[k], reach); i++) {
        for (let j = span(y[k], -reach); j <= span(y[k], reach); j++) {
          const key = i * 1000003 + j
          if (!cells.has(key)) cells.set(key, [])
          cells.get(key).push([r, k, reach])
        }
      }
    }
  })
  const out = new Set()
  for (let s = 0, a = 0; s < ends.length; a = ends[s++]) {
    // a way that ends there comes in from the side
    for (let k = a + 2; k < ends[s] - 2; k++) {
      if (!some[squares.of(x[k], y[k])]) continue
      const near = cells.get(Math.floor(x[k] / cell) * 1000003 + Math.floor(y[k] / cell))
      if (!near || inRun.has(k)) continue
      const height = heightOn(grid, x[k], y[k])
      const even = n => Math.abs(heightOn(grid, x[n], y[n]) - height) <= SHAPE.rim * Math.hypot(x[n] - x[k], y[n] - y[k]) + 0.3
      const ax = x[k + 1] - x[k - 1]
      const ay = y[k + 1] - y[k - 1]
      for (const [r, m, reach] of near) {
        const bx = x[m + 1] - x[m - 1]
        const by = y[m + 1] - y[m - 1]
        if (Math.abs(ax * by - ay * bx) < SHAPE.across * Math.hypot(ax, ay) * Math.hypot(bx, by)) continue
        if (!out.has(r) && Math.hypot(x[m] - x[k], y[m] - y[k]) <= reach && even(k - 2) && even(k + 2)) out.add(r)
      }
    }
  }
  return out
}

// The rims [from, to] of a hump or a pit whose first steep step begins at the place i of a street, by its heights `h` and the ways
// `at` to them, or null.
function humpFrom (h, at, i, n) {
  const grade = k => (h[k + 1] - h[k]) / (at[k + 1] - at[k] || 1)
  const first = grade(i)
  if (!(Math.abs(first) >= SHAPE.side)) return null
  const sign = Math.sign(first)
  let to = 0
  let fell = false
  for (let j = i + 2; j < n && at[j] - at[i] <= SHAPE.far && !to; j++) {
    // back at the height of the street, and no farther down; on the top of a wide one nothing has gone down yet
    fell ||= -sign * grade(j - 1) >= SHAPE.side
    if (fell && sign * (h[j] - h[i]) <= SHAPE.rim * (at[j] - at[i]) + 0.5 && (j + 1 === n || -sign * grade(j) < SHAPE.side)) to = j
  }
  if (!to) return null
  let from = i
  while (from > 0 && sign * grade(from - 1) > SHAPE.rim) from--
  while (to + 1 < n && -sign * grade(to) > SHAPE.rim) to++
  if (Math.abs(h[to] - h[from]) > SHAPE.rim * (at[to] - at[from]) + 0.5) return null
  let deep = 0
  let steep = 0
  for (let k = from + 1; k < to; k++) {
    deep = Math.max(deep, sign * (h[k] - h[from] - (h[to] - h[from]) * (at[k] - at[from]) / (at[to] - at[from])))
    steep = Math.max(steep, -sign * grade(k))
  }
  return deep >= SHAPE.deep && steep >= SHAPE.side ? [from, to] : null
}

const TIE = 1e-6 // what lies between two units to the last bit goes up, whatever the sums end in

// ------------------------------------------------------------------ the mesh

/**
 * Lays the mesh of a ground through the streets: its points give way until it lies at the height of the grid beneath
 * them, and the squares in which it still leaves one, at its middle or at an edge, by more than SHAPE.off are cut finer
 * (`fine` of Ground), with the grid's own heights. So are those along a bank higher than SHAPE.bank. Its points in the
 * water lie at the level of that, and in a finer square those near it do too, so that all of the water does and the bank
 * rises along its outline. A side of a finer square is straight where a square beyond is not, and along the borders of
 * the blocks, so that nothing opens there. `places`: of `layStreets`, `water`: of `layWater`, `shores`: of `shoresOf`, `held`: the
 * points of the grid beneath the streets that go onto a bridge.
 */
export function fitMesh (ground, grid, places, water, shores, { fine = SHAPE.fine, blocks = 32, held = null } = {}) {
  const { h, nx, ny, x0, y0, step } = ground
  const wide = nx - 1
  const high = ny - 1
  const parts = Math.round(step / fine)
  if (wide < 1 || high < 1) return ground
  const { pointsX, pointsY, cell, unit } = grid
  const levelAt = (i, j) => (i < 0 || j < 0 || i >= pointsX || j >= pointsY ? DRY : water[j * pointsX + i])
  const metres = level => (level - SEA) * unit
  // the points of the mesh that lie in water, which no street moves
  const wet = new Uint8Array(h.length)
  if (water) {
    for (let j = 0; j < ny; j++) {
      for (let i = 0; i < nx; i++) {
        const level = levelAt(Math.round(i * step / cell), Math.round(j * step / cell))
        if (level === DRY) continue
        h[j * nx + i] = metres(level)
        wet[j * nx + i] = 1
      }
    }
  }
  const start = h.slice()
  const cut = new Uint8Array(wide * high)
  const squareOf = (x, y) => Math.max(0, Math.min(high - 1, Math.floor((y - y0) / step))) * wide + Math.max(0, Math.min(wide - 1, Math.floor((x - x0) / step)))
  // for every place the height it wants, its square, whether it lies in the southern triangle of it, and how far
  // toward the corners of that
  const count = places.length / 4
  const list = new Uint32Array(count) // of those in the squares the mesh leaves a street in
  let some = 0
  const [wanted, us, vs] = [0, 1, 2].map(() => new Float32Array(count))
  const squares = new Uint32Array(count)
  const seconds = new Uint32Array(count)
  for (let n = 0; n < count; n++) {
    const x = places[4 * n]
    const y = places[4 * n + 1]
    const s = squares[n] = squareOf(x, y)
    const i = s % wide
    const j = (s - i) / wide
    const fx = (x - x0) / step - i
    const fy = (y - y0) / step - j
    wanted[n] = heightOn(grid, x, y)
    us[n] = Math.max(fx, fy)
    vs[n] = Math.min(fx, fy)
    seconds[n] = j * nx + i + (fx >= fy ? 1 : nx)
  }
  const sum = new Float32Array(h.length)
  const weight = new Float32Array(h.length)
  // the squares in which the mesh leaves a street at all, and those around them: the others stay as they are
  const moved = new Uint8Array(cut.length)
  for (let n = 0; n < count; n++) {
    if (Math.abs(wanted[n] - ground.heightAt(places[4 * n], places[4 * n + 1])) < NEAR_M) continue
    const i = squares[n] % wide
    const j = (squares[n] - i) / wide
    for (let v = Math.max(0, j - 1); v <= Math.min(high - 1, j + 1); v++) for (let u = Math.max(0, i - 1); u <= Math.min(wide - 1, i + 1); u++) moved[v * wide + u] = 1
  }
  for (let n = 0; n < count; n++) if (moved[squares[n]]) list[some++] = n
  const settle = () => {
    for (let round = 0; round < ROUNDS; round++) {
      sum.fill(0)
      weight.fill(0)
      for (let m = 0; m < some; m++) {
        const n = list[m]
        const s = squares[n]
        if (cut[s]) continue
        const a = s + Math.floor(s / wide) // the mesh has a point more to a row than squares
        const b = seconds[n]
        const c = a + nx + 1
        const wa = 1 - us[n]
        const wb = us[n] - vs[n]
        const wc = vs[n]
        const off = (wanted[n] - wa * h[a] - wb * h[b] - wc * h[c]) / (wa * wa + wb * wb + wc * wc)
        sum[a] += wa * wa * off
        sum[b] += wb * wb * off
        sum[c] += wc * wc * off
        weight[a] += wa
        weight[b] += wb
        weight[c] += wc
      }
      for (let k = 0; k < h.length; k++) if (weight[k] && !wet[k]) h[k] += sum[k] / weight[k]
    }
  }
  // the squares along a bank, and those the mesh leaves a street in
  const leave = () => {
    let more = 0
    const across = step / cell
    shores?.visit((i, j, at) => {
      if (!(shores.list[at] < Infinity) || grid.heights[j * pointsX + i] * unit - metres(shores.list[at + 1]) <= SHAPE.bank) return
      // the squares it is a corner of or lies in
      for (const u of [-1, 0]) {
        for (const v of [-1, 0]) {
          const s = Math.max(0, Math.min(high - 1, Math.floor((j + v / 2) * cell / step))) * wide + Math.max(0, Math.min(wide - 1, Math.floor((i + u / 2) * cell / step)))
          if (!cut[s]) more++
          cut[s] = 1
        }
      }
    })
    // most squares are so even that no place of them can lie off
    const even = new Uint8Array(cut.length)
    const isEven = s => {
      const i = s % wide
      const j = (s - i) / wide
      const a = h[j * nx + i]
      const b = h[j * nx + i + 1]
      const c = h[(j + 1) * nx + i + 1]
      const d = h[(j + 1) * nx + i]
      const i1 = Math.min(Math.floor((i + 1) * across), pointsX - 1)
      const j1 = Math.min(Math.floor((j + 1) * across), pointsY - 1)
      for (let q = Math.ceil(j * across); q <= j1; q++) {
        const v = q / across - j
        for (let p = Math.ceil(i * across); p <= i1; p++) {
          const u = p / across - i
          const height = u >= v ? a + u * (b - a) + v * (c - b) : a + u * (c - d) + v * (d - a)
          const off = height - grid.heights[q * pointsX + p] * unit
          if (off > SHAPE.off || off < -SHAPE.off) return 1
        }
      }
      return 2
    }
    for (let n = 0; n < count; n++) {
      for (let side = -1; side <= 1; side++) {
        const px = places[4 * n] + side * places[4 * n + 2]
        const py = places[4 * n + 1] + side * places[4 * n + 3]
        const s = squareOf(px, py)
        if (cut[s] || (even[s] ||= isEven(s)) === 2 || !(Math.abs(ground.heightAt(px, py) - (side ? heightOn(grid, px, py) : wanted[n])) > SHAPE.off)) continue
        cut[s] = 1
        more++
      }
    }
    return more
  }
  settle()
  if (parts < 2 || !leave()) return ground
  h.set(start)
  settle()
  // the height of a finer point: that of the water it lies in, or of the bank, which is high beneath a street that goes onto a bridge
  const abutments = new Set(held)
  const heightBeside = (x, y) => {
    const own = heightOn(grid, x, y)
    if (!water) return own
    const i = Math.round((x - x0) / cell)
    const j = Math.round((y - y0) / cell)
    if (levelAt(i, j) !== DRY) return metres(levelAt(i, j))
    const at = shores ? shores.find(Math.min(i, pointsX - 1), Math.min(j, pointsY - 1)) : -1
    if (at < 0 || !(shores.list[at] < Infinity) || abutments.has(j * pointsX + i)) return own
    const level = metres(shores.list[at + 1])
    return Math.min(own, level + (own - level) * Math.max(0, Math.min(1, (shores.list[at] - SHAPE.shore) / SHAPE.slope)))
  }
  // the finer squares
  const at = new Int32Array(wide * high).fill(-1)
  const points = parts + 1
  let made = 0
  for (let s = 0; s < at.length; s++) if (cut[s]) at[s] = points * points * made++
  const heights = new Float32Array(points * points * made)
  const isCut = (i, j) => i >= 0 && j >= 0 && i < wide && j < high && cut[j * wide + i] > 0
  // the corners of finer squares alone, and those by the water, have the heights of these
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const around = isCut(i - 1, j - 1) + isCut(i, j - 1) + isCut(i - 1, j) + isCut(i, j)
      const height = around && heightBeside(x0 + i * step, y0 + j * step)
      if (around === 4 || (around && height < start[j * nx + i])) h[j * nx + i] = height
    }
  }
  for (let s = 0; s < at.length; s++) {
    if (at[s] < 0) continue
    const i = s % wide
    const j = Math.floor(s / wide)
    const corners = [h[j * nx + i], h[j * nx + i + 1], h[(j + 1) * nx + i], h[(j + 1) * nx + i + 1]]
    // whether the south, the north, the west and the east side bend
    const bent = [j % blocks > 0 && isCut(i, j - 1), (j + 1) % blocks > 0 && isCut(i, j + 1), i % blocks > 0 && isCut(i - 1, j), (i + 1) % blocks > 0 && isCut(i + 1, j)]
    for (let v = 0; v <= parts; v++) {
      for (let u = 0; u <= parts; u++) {
        const side = v === 0 ? 0 : v === parts ? 1 : u === 0 ? 2 : u === parts ? 3 : -1
        let y
        if ((u % parts === 0 && v % parts === 0) || (side >= 0 && !bent[side])) {
          const fx = u / parts
          const fy = v / parts
          y = (corners[0] * (1 - fx) + corners[1] * fx) * (1 - fy) + (corners[2] * (1 - fx) + corners[3] * fx) * fy
        } else y = heightBeside(x0 + (i + u / parts) * step, y0 + (j + v / parts) * step)
        heights[at[s] + v * points + u] = y
      }
    }
  }
  ground.fine = { parts, at, h: heights }
  return ground
}
const ROUNDS = 6
const NEAR_M = 0.1

/** The water of a grid: { levels, shores }, of `layWater` and `shoresOf`, or null. `water`, `lines`: layers of the reader or
 * null, with places in units of `unit` metres from the scene origin; `lows`: of `streetsOf`, or null. */
export function watersOf (grid, water, lines, unit, lows = null) {
  if (!water) return null
  const levels = layWater(grid, water, lines, unit, lows)
  return { levels, shores: shoresOf(grid, water, levels, unit, flatGround(grid)) }
}

/** A grid with the heights its streets give it, `grid` itself staying as it is, their places, and what `evenHumps` changed of it as it
 * was: { grid, places, before }. `streets`: of `streetsOf`, or null. */
export function streetGround (grid, streets) {
  if (!streets) return { grid, places: new Float64Array(0) }
  const own = { ...grid, heights: grid.heights.slice() }
  const flat = flatGround(grid)
  const places = layStreets(own, streets, flat)
  const { places: more, before, held } = evenHumps(own, streets, flat)
  const all = new Float64Array(places.length + more.length)
  all.set(places)
  all.set(more, places.length)
  return { grid: own, places: all, before, held }
}

/**
 * The shaped ground of a terrain: the drawn mesh (drape.js `Ground`) with a point every `step` metres, on the heights of
 * `grid`. `grid`, `places`: of `streetGround`, `waters`: of `watersOf`. `fine`: metres between the points of the finer squares,
 * 0 for none.
 */
export function groundOf (terrain, step, origin, { grid, places, before = null, held = null }, waters, fine = SHAPE.fine) {
  const ground = new Ground({ ...terrain, heights: grid.heights }, step, origin)
  ground.before = before
  return fitMesh(ground, grid, places, waters?.levels ?? null, waters && sheetOf(waters.shores), { fine: fine || Infinity, held })
}

/** All of it in one go. `layers`: { water, lines, streets }. */
export function shapedGround (terrain, step, origin, unit, { water = null, lines = null, streets = null }, fine = SHAPE.fine) {
  const grid = gridOf(terrain, origin)
  return groundOf(terrain, step, origin, streetGround(grid, streets), watersOf(grid, water, lines, unit, streets?.lows), fine)
}
