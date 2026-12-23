// The noise and the tree crowns that the shaders of the "natural" look (?style=natural) read, as
// plain bytes made from integer hashes, without materials, so that any thread can make them.
import { hash01 } from './natural-textures.js'

// a clear late afternoon, the sun 36 degrees up: shadows a third longer than what casts them
const LOW_SUN = [-0.83, 0.69, 0.47]
const inverse = 1 / Math.sqrt(LOW_SUN[0] * LOW_SUN[0] + LOW_SUN[1] * LOW_SUN[1] + LOW_SUN[2] * LOW_SUN[2])
/** The way to the sun in the scene: x east, y up, z south. */
export const SUN_WAY = LOW_SUN.map(v => v * inverse)

// Tiling value noise of `n` × `n` texels, `cells` steps a side, summed over octaves.
function tilingNoise (n, cells, octaves, seed) {
  const out = new Float32Array(n * n)
  let weight = 1
  let total = 0
  for (let o = 0; o < octaves; o++, cells *= 2, weight *= 0.5) {
    const grid = new Float32Array(cells * cells)
    for (let j = 0; j < cells; j++) for (let i = 0; i < cells; i++) grid[j * cells + i] = hash01(i, j, seed + o)
    total += weight
    for (let y = 0; y < n; y++) {
      const v = y * cells / n
      const j = Math.floor(v)
      const fv = v - j
      const sv = fv * fv * (3 - 2 * fv)
      const r0 = (j % cells) * cells
      const r1 = ((j + 1) % cells) * cells
      for (let x = 0; x < n; x++) {
        const u = x * cells / n
        const i = Math.floor(u)
        const fu = u - i
        const su = fu * fu * (3 - 2 * fu)
        const i0 = i % cells
        const i1 = (i + 1) % cells
        const a = grid[r0 + i0] + su * (grid[r0 + i1] - grid[r0 + i0])
        const b = grid[r1 + i0] + su * (grid[r1 + i1] - grid[r1 + i0])
        out[y * n + x] += weight * (a + sv * (b - a))
      }
    }
  }
  for (let k = 0; k < out.length; k++) out[k] /= total
  return out
}

// Spread a field to the whole of 0 to 1.
function stretch (field) {
  let low = Infinity
  let high = -Infinity
  for (const v of field) { if (v < low) low = v; if (v > high) high = v }
  return field.map(v => (v - low) / (high - low || 1))
}

/** Broad noise, fine noise, and the slopes of a third one for ripples: four bytes a texel. */
export function noisePixels (n = 256) {
  const broad = stretch(tilingNoise(n, 4, 5, 11))
  const fine = stretch(tilingNoise(n, 32, 3, 37))
  const wave = stretch(tilingNoise(n, 12, 4, 71))
  const out = new Uint8Array(4 * n * n)
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const k = y * n + x
      const dx = wave[y * n + (x + 1) % n] - wave[y * n + (x + n - 1) % n]
      const dy = wave[((y + 1) % n) * n + x] - wave[((y + n - 1) % n) * n + x]
      out.set([255 * broad[k], 255 * fine[k], Math.min(255, Math.max(0, 128 + 900 * dx)), Math.min(255, Math.max(0, 128 + 900 * dy))], 4 * k)
    }
  }
  return out
}

/**
 * Tree crowns from above, tiling over `cells` crowns a side: how light a crown is under the
 * sun, its own tone, and its height. The dark between crowns is part of the light.
 */
export function canopyPixels (n = 512, cells = 18) {
  const out = new Uint8Array(4 * n * n)
  const size = n / cells
  const [east, up, south] = SUN_WAY
  const crowns = []
  for (let j = 0; j < cells; j++) {
    for (let i = 0; i < cells; i++) {
      crowns.push({ x: (i + 0.15 + 0.7 * hash01(i, j, 5)) * size, y: (j + 0.15 + 0.7 * hash01(i, j, 6)) * size, r: size * (0.55 + 0.3 * hash01(i, j, 7)), tone: hash01(i, j, 8) })
    }
  }
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const ci = Math.floor(x / size)
      const cj = Math.floor(y / size)
      let top = 0
      let light = 0.16
      let tone = 0.5
      for (let b = -1; b <= 1; b++) {
        for (let a = -1; a <= 1; a++) {
          const crown = crowns[((cj + b + cells) % cells) * cells + (ci + a + cells) % cells]
          let dx = x - crown.x; let dy = y - crown.y
          dx -= n * Math.round(dx / n); dy -= n * Math.round(dy / n)
          const q = (dx * dx + dy * dy) / (crown.r * crown.r)
          if (q >= 1) continue
          const h = Math.sqrt(1 - q) * crown.r * (0.8 + 0.4 * crown.tone)
          if (h <= top) continue
          top = h
          tone = crown.tone
          // the texture's y runs south, as the scene's z
          const nx = dx / crown.r; const ny = dy / crown.r; const nz = Math.sqrt(1 - q)
          const sun = Math.max(0, nx * east + ny * south + nz * up)
          light = (0.24 + 0.76 * sun) * (0.45 + 0.55 * nz)
        }
      }
      out.set([255 * Math.min(1, light), 255 * tone, 255 * Math.min(1, top / size), 255], 4 * (y * n + x))
    }
  }
  return out
}
