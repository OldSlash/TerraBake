// The tiled materials of the "natural" look (?style=natural), made in code from integer
// hashes: the same on every machine. All are layers of one texture array, so that a surface
// chooses its material without another sampler. Four bytes a texel: the slope of the
// surface in x and y (128 is flat), how light it is, and its height.
import { free } from './free.js'
import { mix32 } from './green.js'

export const SIZE = 512

export const hash01 = (i, j, k) => mix32((Math.imul(i, 73856093) ^ Math.imul(j, 19349663) ^ Math.imul(k, 83492791)) >>> 0) / 4294967296
const TAU = 2 * Math.PI
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v))
const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t) }
const modulo = (i, n) => ((i % n) + n) % n

// The hashes of a grid of cx by cy points, held while textures are made: every texel asks for
// several.
const grids = new Map()
let planes = null // those of the layer that is made, two megabytes each
function gridOf (cx, cy, seed) {
  const key = seed + 4096 * (cx + 4096 * cy)
  let grid = grids.get(key)
  if (!grid) {
    grid = new Float64Array(cx * cy)
    for (let j = 0; j < cy; j++) for (let i = 0; i < cx; i++) grid[j * cx + i] = hash01(i, j, seed)
    grids.set(key, grid)
  }
  return grid
}

// Value noise that repeats after `cx` by `cy` steps, 0 to 1, as rough noise of several octaves,
// still 0 to 1 and about .5 in the middle: at any place (x, y) in tiles, less than a tile
// outside it.
function rough (cx, cy, octaves, seed, keep = 0.5) {
  const list = []
  let total = 0
  let weight = 1
  for (let o = 0; o < octaves; o++, cx *= 2, cy *= 2, weight *= keep) {
    list.push({ cx, cy, weight, grid: gridOf(cx, cy, seed + o) })
    total += weight
  }
  return (x, y) => {
    let sum = 0
    for (let o = 0; o < octaves; o++) {
      const { cx, cy, weight, grid } = list[o]
      const u = x * cx; const v = y * cy
      const i = Math.floor(u); const j = Math.floor(v)
      const a = u - i; const b = v - j
      const s = a * a * (3 - 2 * a); const t = b * b * (3 - 2 * b)
      const i0 = wrapped(i, cx); const i1 = wrapped(i + 1, cx)
      const r0 = cx * wrapped(j, cy); const r1 = cx * wrapped(j + 1, cy)
      const low = grid[r0 + i0] + s * (grid[r0 + i1] - grid[r0 + i0])
      sum += weight * (low + t * (grid[r1 + i0] + s * (grid[r1 + i1] - grid[r1 + i0]) - low))
    }
    return sum / total
  }
}
const wrapped = (i, n) => (i < 0 ? i + n : i >= n ? i - n : i)

// The same noise at every texel of the tile, row by row.
function roughPlane (cx, cy, octaves, seed, keep = 0.5) {
  const out = new Float64Array(SIZE * SIZE)
  planes?.push(out)
  let total = 0
  let weight = 1
  const i0 = new Int32Array(SIZE); const i1 = new Int32Array(SIZE); const s = new Float64Array(SIZE)
  for (let o = 0; o < octaves; o++, cx *= 2, cy *= 2, weight *= keep) {
    const grid = gridOf(cx, cy, seed + o)
    for (let x = 0; x < SIZE; x++) {
      const u = (x + 0.5) / SIZE * cx
      const i = Math.floor(u)
      const a = u - i
      i0[x] = i
      i1[x] = wrapped(i + 1, cx)
      s[x] = a * a * (3 - 2 * a)
    }
    for (let y = 0; y < SIZE; y++) {
      const v = (y + 0.5) / SIZE * cy
      const j = Math.floor(v)
      const b = v - j
      const t = b * b * (3 - 2 * b)
      const r0 = cx * j; const r1 = cx * wrapped(j + 1, cy)
      for (let x = 0, k = y * SIZE; x < SIZE; x++, k++) {
        const a = grid[r0 + i0[x]]; const c = grid[r1 + i0[x]]
        const low = a + s[x] * (grid[r0 + i1[x]] - a)
        out[k] += weight * (low + t * (c + s[x] * (grid[r1 + i1[x]] - c) - low))
      }
    }
    total += weight
  }
  for (let k = 0; k < out.length; k++) out[k] /= total
  return out
}

/** Ridges: 1 on a sharp crest, falling to 0. */
const ridged = v => 1 - Math.abs(2 * v - 1)

// The two nearest points of a jittered grid of n × n to a place: distance, second distance, their
// cell, the way to the nearer one. The points are laid out a little beyond the tile, so that
// none is looked up around its edge.
function cells (n, seed, jitter = 0.8) {
  const across = gridOf(n, n, seed); const down = gridOf(n, n, seed + 1)
  const m = n + 6
  const px = new Float64Array(m * m); const py = new Float64Array(m * m); const ids = new Int32Array(m * m)
  for (let j = -3; j < n + 3; j++) {
    for (let i = -3; i < n + 3; i++) {
      const id = modulo(j, n) * n + modulo(i, n)
      const k = (j + 3) * m + i + 3
      px[k] = i + 0.5 + jitter * (across[id] - 0.5)
      py[k] = j + 0.5 + jitter * (down[id] - 0.5)
      ids[k] = id
    }
  }
  const found = { d1: 0, d2: 0, id: 0, x: 0, y: 0 }
  return (x, y) => {
    const u = x * n; const v = y * n
    const start = (Math.floor(v) + 2) * m + Math.floor(u) + 2
    let s1 = 81; let s2 = 81; let at = 0
    for (let q = 0; q < 3; q++) {
      for (let p = 0; p < 3; p++) {
        const k = start + q * m + p
        const dx = px[k] - u; const dy = py[k] - v
        const s = dx * dx + dy * dy
        if (s < s1) { s2 = s1; s1 = s; at = k } else if (s < s2) s2 = s
      }
    }
    found.d1 = Math.sqrt(s1); found.d2 = Math.sqrt(s2)
    found.id = ids[at]; found.x = u - px[at]; found.y = v - py[at]
    return found
  }
}

/** A tiling box blur over 2r + 1 texels, twice. */
export function blurTile (plane, r, n = SIZE) {
  let from = plane
  const width = 2 * r + 1
  const sums = new Float64Array(n)
  for (let pass = 0; pass < 2; pass++) {
    const rows = new Float32Array(from.length)
    for (let base = 0; base < n * n; base += n) {
      let sum = 0
      for (let k = -r; k <= r; k++) sum += from[base + modulo(k, n)]
      for (let k = 0; k < n; k++) {
        rows[base + k] = sum / width
        sum += from[base + modulo(k + r + 1, n)] - from[base + modulo(k - r, n)]
      }
    }
    // down the columns, all of them row by row
    const to = new Float32Array(from.length)
    sums.fill(0)
    for (let k = -r; k <= r; k++) {
      const row = modulo(k, n) * n
      for (let x = 0; x < n; x++) sums[x] += rows[row + x]
    }
    for (let k = 0; k < n; k++) {
      const into = modulo(k + r + 1, n) * n; const out = modulo(k - r, n) * n
      for (let x = 0; x < n; x++) {
        to[k * n + x] = sums[x] / width
        sums[x] += rows[into + x] - rows[out + x]
      }
    }
    from = to
  }
  return from
}

/**
 * The bytes of one layer from a height field (in texels) and its tone, 0 to 1. What lies
 * lower than its surroundings is darkened by `hollow`, over two widths.
 */
function pack (height, tone, { hollow = 0.06, relief = 1, high = null } = {}, n = SIZE) {
  const wide = blurTile(height, 18, n)
  const near = blurTile(height, 4, n)
  let low = Infinity; let top = -Infinity
  for (let k = 0; k < height.length; k++) { low = Math.min(low, height[k]); top = Math.max(top, height[k]) }
  const out = new Uint8Array(4 * n * n)
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const k = y * n + x
      const dx = (height[y * n + (x + 1) % n] - height[y * n + (x + n - 1) % n]) / 2
      const dy = (height[((y + 1) % n) * n + x] - height[((y + n - 1) % n) * n + x]) / 2
      const open = clamp(1 + hollow * (height[k] - wide[k]) + 1.6 * hollow * (height[k] - near[k]), 0.25, 1.35)
      out[4 * k] = clamp(128 + 64 * relief * dx, 0, 255)
      out[4 * k + 1] = clamp(128 + 64 * relief * dy, 0, 255)
      out[4 * k + 2] = clamp(255 * tone[k] * open, 0, 255)
      out[4 * k + 3] = 255 * (high ? clamp(high[k]) : (height[k] - low) / (top - low || 1))
    }
  }
  return out
}

/**
 * A rock face, x along it and y up it: broken blocks of three sizes, ledges along the height
 * lines that come and go, and gullies that run down the face.
 */
export function rockPixels () {
  const big = facets(7, 5, 361)
  const blocks = facets(19, 14, 371)
  const chips = facets(47, 37, 381)
  const bendX = roughPlane(4, 4, 5, 311, 0.55); const bendY = roughPlane(4, 4, 5, 317, 0.55)
  const gullies = rough(4, 1, 4, 321); const chutes = rough(9, 2, 3, 331)
  const places = roughPlane(2, 3, 3, 341); const ledges = roughPlane(5, 3, 3, 351)
  const grains = roughPlane(64, 64, 3, 391, 0.6)
  const stains = rough(5, 8, 4, 393); const streaks = rough(24, 2, 2, 397)
  const tone = new Float32Array(SIZE * SIZE)
  const height = new Float32Array(SIZE * SIZE)
  for (let k = 0; k < height.length; k++) {
    const x = (k % SIZE + 0.5) / SIZE; const y = (Math.floor(k / SIZE) + 0.5) / SIZE
    const wx = x + 0.05 * (bendX[k] - 0.5)
    const wy = y + 0.05 * (bendY[k] - 0.5)
    // buttresses and the gullies between them run down the face
    const gully = Math.pow(ridged(gullies(wx, y)), 4)
    const chute = Math.pow(ridged(chutes(wx, y)), 4)
    // ledges along the height lines: they come and go, and are nowhere even
    const place = 7 * wy + 1.6 * (places[k] - 0.5)
    const step = place - Math.floor(place)
    const ledge = (step < 0.8 ? step / 0.8 : (1 - step) / 0.2) * smooth(0.36, 0.62, ledges[k])
    // broken faces of three sizes, higher than wide
    const large = big(wx, wy)
    const middle = blocks(wx, wy)
    const small = chips(wx, wy)
    const grain = grains[k]
    tone[k] = 0.53 + 0.22 * (stains(wx, wy) - 0.5) + 0.20 * (grain - 0.5) +
      0.10 * (streaks(wx, y) - 0.5) - 0.10 * gully
    height[k] = 75 * large + 26 * middle + 7 * small + 9 * ledge + 1.6 * grain - 7 * gully - 7 * chute
  }
  return pack(height, tone, { hollow: 0.03, relief: 0.62 })
}

/** Broken rock: the highest of many blocks, each a tilted plane that falls off at 4 flat sides. */
function facets (nx, ny, seed) {
  // the blocks of the tile and of a rim around it, ten numbers each: their place, height, tilt,
  // turn and how steep their sides are
  const m = nx + 10
  const own = new Float64Array(10 * m * (ny + 10))
  const hash = (a, b, k) => Math.fround(hash01(a, b, seed + k))
  for (let j = -5; j < ny + 5; j++) {
    for (let i = -5; i < nx + 5; i++) {
      const a = modulo(i, nx); const b = modulo(j, ny)
      own.set([
        i + 0.1 + 0.8 * hash(a, b, 0), j + 0.1 + 0.8 * hash(a, b, 1), 0.55 * hash(a, b, 2), 0.5 * (hash(a, b, 3) - 0.5), 0.4 * (hash(a, b, 4) - 0.5),
        0.9 * (hash(a, b, 5) - 0.5), 0.5 + hash(a, b, 6), 0.5 + hash(a, b, 7), 0.45 + 0.6 * hash(a, b, 8), 0.9 + hash(a, b, 9)
      ], 10 * ((j + 5) * m + i + 5))
    }
  }
  // the nearest blocks first: most of the others then lie too low to be worked out
  const around = Int32Array.from([0, -1, 1, -2, 2].flatMap(q => [0, -1, 1, -2, 2].map(p => [p, q])).sort((a, b) => Math.hypot(...a) - Math.hypot(...b)), ([p, q]) => 10 * (q * m + p))
  return (x, y) => {
    const u = x * nx; const v = y * ny
    const middle = 10 * ((Math.floor(v) + 5) * m + Math.floor(u) + 5)
    let top = -9
    for (let n = 0; n < 25; n++) {
      const k = middle + around[n]
      const dx = u - own[k]; const dy = v - own[k + 1]
      // its plane, which its sides only lower
      const plane = own[k + 2] + own[k + 3] * dx + own[k + 4] * dy
      if (plane <= top) continue
      const turn = own[k + 5]
      const ex = dx + turn * dy; const ey = dy - turn * dx
      const side = Math.max(ex > 0 ? ex * own[k + 6] : -ex * own[k + 7], ey > 0 ? ey * own[k + 8] : -ey * own[k + 9])
      const h = plane - Math.max(0, side - 0.12)
      if (h > top) top = h
    }
    return top
  }
}

/** Loose stones from above, of four sizes, the large ones on top. */
export function screePixels () {
  const tone = new Float32Array(SIZE * SIZE).fill(0.40)
  const height = new Float32Array(SIZE * SIZE)
  for (const [n, share, size, seed] of [[128, 1, 0.9, 401], [64, 0.6, 1.8, 411], [36, 0.28, 3.2, 421], [18, 0.10, 6, 431]]) {
    const near = cells(n, seed, 0.7)
    const own = [1, 2, 3, 4].map(k => ownOf(n, k, seed))
    for (let y = 0; y < SIZE; y++) {
      for (let x = 0; x < SIZE; x++) {
        const c = near((x + 0.5) / SIZE, (y + 0.5) / SIZE)
        if (own[0][c.id] > share) continue
        // edges between two stones, and flat faces rather than domes
        const edge = clamp((c.d2 - c.d1) * 1.7)
        const face = Math.min(edge * 2.2, 0.75 + (own[1][c.id] - 0.5) * 1.1 * c.x + (own[2][c.id] - 0.5) * 1.1 * c.y)
        if (edge < 0.10) continue
        const k = y * SIZE + x
        const h = size * (0.4 + 1.5 * face) + 0.55 * size
        if (h > height[k]) { height[k] = h; tone[k] = 0.42 + 0.34 * own[3][c.id] }
      }
    }
  }
  return pack(height, tone, { hollow: 0.11, relief: 0.9 })
}

// The `k`th hash of every point of a grid of n × n.
const ownOf = (n, k, seed) => Float64Array.from({ length: n * n }, (_, id) => hash01(id, k, seed))

/** Low scrub and tufts from above: bushes of every size with grass between them. */
export function scrubPixels () {
  const tone = new Float32Array(SIZE * SIZE)
  const mask = new Float32Array(SIZE * SIZE)
  const height = new Float32Array(SIZE * SIZE)
  const bendX = roughPlane(20, 20, 3, 501); const bendY = roughPlane(20, 20, 3, 505)
  const grass = roughPlane(48, 48, 3, 511, 0.6); const leaves = roughPlane(64, 64, 2, 541)
  const patches = roughPlane(12, 12, 3, 551); const light = roughPlane(80, 80, 2, 561)
  const sizes = [[52, 0.6, 3.5, 521], [26, 0.5, 6, 531]].map(([n, share, r, seed]) => ({ share, r, near: cells(n, seed, 0.7), own: [1, 2, 3].map(k => ownOf(n, k, seed)) }))
  for (let k = 0; k < height.length; k++) {
    const x = (k % SIZE + 0.5) / SIZE; const y = (Math.floor(k / SIZE) + 0.5) / SIZE
    const wx = x + 0.012 * (bendX[k] - 0.5); const wy = y + 0.012 * (bendY[k] - 0.5)
    let h = 2.2 * grass[k]
    let bush = 0
    let own = 0.5
    for (const size of sizes) {
      const c = size.near(wx, wy)
      if (size.own[0][c.id] > size.share) continue
      // never as wide as its cell, so that no bush is cut off straight
      const wide = Math.min(0.30 + 0.26 * size.own[1][c.id], (c.d1 + c.d2) / 2)
      const q = c.d1 / wide
      if (q >= 1) continue
      const dome = size.r * Math.sqrt(1 - q * q) * (0.75 + 0.5 * leaves[k])
      if (dome > h) { h = dome; bush = 1; own = size.own[2][c.id] }
    }
    mask[k] = bush ? 0.6 + 0.4 * own : 0.45 * patches[k]
    tone[k] = (bush ? 0.50 : 0.62) + 0.30 * (light[k] - 0.5) + (bush ? 0.18 * (own - 0.5) : 0)
    height[k] = h
  }
  return pack(height, tone, { hollow: 0.075, relief: 0.7, high: mask })
}

/**
 * Fir boughs side by side, tiling in x: from the trunk (y = 0) to their tips (y = 1). Four
 * bytes: how light, unused, unused, and where there is a bough at all.
 */
export function boughPixels (n = 256) {
  const out = new Uint8Array(4 * n * n)
  const count = 6
  // a lower, darker row between the boughs of the upper one
  const rows = [{ shift: 0.5, long: 0.80, wide: 0.10, light: 0.50, seed: 601 }, { shift: 0, long: 1, wide: 0.088, light: 0.80, seed: 611 }]
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const u = (x + 0.5) / n; const v = (y + 0.5) / n
      let light = 0.3; let alpha = 0
      for (const row of rows) {
        for (let i = 0; i < count; i++) {
          let du = u - (i + 0.5 + row.shift + 0.35 * (hash01(i, 0, row.seed) - 0.5)) / count
          du = Math.abs(du - Math.round(du) + 0.05 * (hash01(i, 1, row.seed) - 0.5) * v)
          const s = v / (row.long * (0.78 + 0.22 * hash01(i, 2, row.seed)))
          if (s >= 1) continue
          // twigs point outward: a herringbone whose teeth cut the outline
          const tooth = (v - 0.9 * du) * 11 + hash01(i, 3, row.seed)
          const saw = tooth - Math.floor(tooth)
          const wide = row.wide * Math.pow(1 - s, 0.55) * Math.min(1, 0.5 + 2.2 * s) * (0.62 + 0.55 * saw)
          const a = clamp((wide - du) * n / 3)
          if (a <= 0) continue
          const own = row.light * (0.55 + 0.45 * s) * (0.72 + 0.36 * saw) * (1 - 0.25 * du / row.wide)
          light = light + (own - light) * a
          alpha = Math.max(alpha, a)
        }
      }
      out.set([255 * clamp(light), 0, 0, 255 * alpha], 4 * (y * n + x))
    }
  }
  return out
}

/** A spray of leaves, lighter toward the viewer, with a ragged outline; bytes as above. */
export function sprayPixels (n = 256, count = 340) {
  const out = new Uint8Array(4 * n * n)
  for (let k = 0; k < n * n; k++) out[4 * k] = 90
  for (let l = 0; l < count; l++) {
    const depth = l / count // painted from the back
    const turn = TAU * hash01(l, 1, 701)
    // closed in the middle, thinning out to single leaves, so that the edge is no outline
    const lobe = 0.86 + 0.10 * Math.sin(3 * turn + 1) * Math.sin(2 * turn)
    const r = lobe * Math.pow(hash01(l, 2, 701), 0.62) * (1 - 0.18 * depth)
    const cx = 0.5 + 0.5 * r * Math.cos(turn); const cy = 0.5 + 0.5 * r * Math.sin(turn)
    const lie = turn + 2.4 * (hash01(l, 3, 701) - 0.5)
    const long = 0.044 + 0.030 * hash01(l, 4, 701); const wide = 0.5 * long * (0.8 + 0.5 * hash01(l, 5, 701))
    const light = (0.40 + 0.54 * depth) * (0.80 + 0.40 * hash01(l, 6, 701))
    const c = Math.cos(lie); const s = Math.sin(lie)
    const x0 = Math.max(0, Math.floor((cx - long) * n)); const x1 = Math.min(n - 1, Math.ceil((cx + long) * n))
    const y0 = Math.max(0, Math.floor((cy - long) * n)); const y1 = Math.min(n - 1, Math.ceil((cy + long) * n))
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const dx = (x + 0.5) / n - cx; const dy = (y + 0.5) / n - cy
        const p = (dx * c + dy * s) / long; const q = (dy * c - dx * s) / wide
        const inside = 1 - Math.abs(p) ** 1.6 - Math.abs(q) ** 1.8
        if (inside <= 0) continue
        const a = clamp(inside * 5)
        const k = 4 * (y * n + x)
        out[k] = out[k] + (255 * clamp(light * (0.86 + 0.2 * p)) - out[k]) * a
        out[k + 3] = Math.max(out[k + 3], 255 * a)
      }
    }
  }
  return out
}

// The flat materials of a city hold only two things a texel, in the last two bytes: how light
// the material is, about a half on the whole, and a fine grain. `at(x, y, grain, k)` gives the
// first for a place in the tile, its texel k.
function flatPixels (seed, at) {
  const out = new Uint8Array(4 * SIZE * SIZE)
  const coarse = roughPlane(48, 48, 1, seed); const fine = roughPlane(128, 128, 1, seed + 1)
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const u = (x + 0.5) / SIZE; const v = (y + 0.5) / SIZE
      const texel = y * SIZE + x
      const grain = clamp(0.5 + 1.5 * (0.6 * coarse[texel] + 0.4 * fine[texel] - 0.5))
      const k = 4 * texel
      out[k] = out[k + 1] = 128
      out[k + 2] = 255 * clamp(at(u, v, grain, texel))
      out[k + 3] = 255 * grain
    }
  }
  return out
}

/** How much a place is touched by the last of `n` patches that cover it, -1 to 1, 0 for none. */
function patches (n, seed, size) {
  const all = Array.from({ length: n }, (_, k) => [hash01(k, 0, seed), hash01(k, 1, seed), size * (0.4 + hash01(k, 2, seed)), size * (0.2 + 0.7 * hash01(k, 3, seed)), 2 * hash01(k, 4, seed) - 1])
  return (x, y) => {
    let tone = 0
    for (const [px, py, w, h, own] of all) if ((x - px + 1) % 1 < w && (y - py + 1) % 1 < h) tone = own
    return tone
  }
}
// 1 on a line of width `w` at the start of every `n`th of the tile
const line = (v, n, w) => (v * n - Math.floor(v * n)) < w * n ? 1 : 0

/** Roofing in strips two metres wide, mended here and there, stained where water stands: 16 m. */
export function membranePixels () {
  const mended = patches(9, 901, 0.16)
  const stains = roughPlane(4, 4, 3, 905)
  return flatPixels(903, (x, y, grain, k) => 0.52 + 0.14 * (stains[k] - 0.5) * 2 + 0.05 * (grain - 0.5) + 0.05 * (hash01(Math.floor(y * 8), 0, 907) - 0.5) -
    0.13 * line(y, 8, 0.006) - 0.08 * line(x + hash01(Math.floor(y * 8), 1, 907), 2, 0.006) + 0.07 * mended(x, y))
}
/** Gravel, thinner in places: 16 m. */
export function gravelPixels () {
  const thin = roughPlane(5, 5, 4, 913)
  return flatPixels(911, (x, y, grain, k) => 0.50 + 0.30 * (grain - 0.5) + 0.30 * (thin[k] - 0.5))
}
/** Metal sheet, its ribs along y half a metre apart, sheet by sheet a little lighter or darker: 16 m. */
export function metalPixels () {
  const wear = roughPlane(24, 2, 3, 927)
  return flatPixels(921, (x, y, grain, k) => 0.54 + 0.06 * (hash01(Math.floor(x * 8), Math.floor(y * 2 + hash01(Math.floor(x * 8), 2, 923)) % 2, 925) - 0.5) + 0.03 * (grain - 0.5) +
    0.20 * (wear[k] - 0.5) - 0.15 * line(x, 32, 0.008) + 0.09 * line(x + 0.024, 32, 0.008))
}
/** Roof tiles in courses along x: 8 m. */
export function tilePixels () {
  const wear = roughPlane(5, 5, 3, 935)
  return flatPixels(931, (x, y, grain, k) => {
    const row = Math.floor(y * 24)
    const up = y * 24 - row
    const across = x * 32 + 0.5 * (row % 2)
    const mid = across - Math.floor(across)
    return 0.50 + 0.12 * (hash01(Math.floor(across) % 32, row, 933) - 0.5) + 0.05 * (grain - 0.5) + 0.20 * (wear[k] - 0.5) - 0.26 * smooth(0.72, 1, up) + 0.10 * Math.sin(Math.PI * mid)
  })
}
/** Slabs a metre wide, within bays of four with a wider joint: 16 m. */
export function pavingPixels () {
  const wear = roughPlane(4, 4, 3, 947)
  return flatPixels(941, (x, y, grain, k) => 0.53 + 0.09 * (hash01(Math.floor(x * 16), Math.floor(y * 16), 943) - 0.5) + 0.08 * (hash01(Math.floor(x * 4), Math.floor(y * 4), 945) - 0.5) + 0.06 * (grain - 0.5) +
    0.16 * (wear[k] - 0.5) - 0.11 * Math.max(line(x, 16, 0.004), line(y, 16, 0.004)) - 0.10 * Math.max(line(x, 4, 0.006), line(y, 4, 0.006)))
}
/** Asphalt that was dug up and mended, with cracks: 16 m. */
export function asphaltPixels () {
  const mended = patches(7, 951, 0.3)
  const wear = roughPlane(3, 3, 4, 955); const cracks = roughPlane(4, 4, 4, 957)
  return flatPixels(953, (x, y, grain, k) => 0.50 + 0.10 * (grain - 0.5) + 0.24 * (wear[k] - 0.5) + 0.09 * mended(x, y) - 0.12 * smooth(0.965, 0.995, ridged(cracks[k])))
}

/** The layers of mountain ground and of a city, in the order the shaders name them. */
export const MOUNTAIN = [rockPixels, screePixels, scrubPixels]
export const CITY = [membranePixels, gravelPixels, metalPixels, tilePixels, pavingPixels, asphaltPixels]

export function materialPixels (layers) {
  const out = new Uint8Array(4 * SIZE * SIZE * layers.length)
  layers.forEach((make, k) => out.set(make(), 4 * SIZE * SIZE * k))
  grids.clear()
  return out
}

/** Layers as the shaders read them. Those of mountain ground (`high`) as they are. Of a city's only the last two
 * numbers say something, light and grain: two layers lie in one, the first in its first two numbers. Gives
 * { high, count, pixels }. */
export function laidTogether (pixels, high) {
  const layer = 4 * SIZE * SIZE
  if (high) return { high, count: pixels.length / layer, pixels }
  const count = Math.ceil(pixels.length / layer / 2)
  const out = new Uint8Array(count * layer)
  for (let k = 0; k < count; k++) {
    for (const [second, from] of [2 * k * layer, (2 * k + 1) * layer].entries()) {
      for (let i = from + 2, to = k * layer + 2 * second; i < from + layer; i += 4, to += 4) {
        out[to] = pixels[i]
        out[to + 1] = pixels[i + 1]
      }
    }
  }
  return { high, count, pixels: out }
}

/** The number of layers of mountain ground (`high`) or of a city, and one of them, for making
 * them apart: laid one after the other they are what `materialPixels` gives. */
export const materialLayers = high => (high ? MOUNTAIN : CITY).length
export function materialLayer (high, k) {
  planes = []
  const out = (high ? MOUNTAIN : CITY)[k]()
  grids.clear()
  free(...planes)
  planes = null
  return out
}
