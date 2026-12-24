// How far the nearest thing drawn is from the eye, so that the near plane of the camera goes as far
// out as it may: the depth buffer tells two far surfaces apart by its distance. Kept is the greatest
// height of the ground and of all that stands on it in small squares of the map.

/** The metres of a square; twice as many, and twice again, for a map of more than MOST squares. */
const CELL_M = 20
const MOST = 2 ** 20
// squares of a block, along each side
const BLOCK = 16
/** The most a tree of any look is high, in metres. */
export const TREE_M = 28

/** The greatest heights over [west, south, east, north] in scene metres (north is -z). */
export class Skyline {
  constructor ([west, south, east, north], cell = Skyline.cellOf([west, south, east, north])) {
    const [i0, j0] = [Math.floor(west / cell), Math.floor(-north / cell)]
    const [w, h] = [Math.floor(east / cell) + 1 - i0, Math.floor(-south / cell) + 1 - j0]
    const [bw, bh] = [Math.ceil(w / BLOCK), Math.ceil(h / BLOCK)]
    Object.assign(this, { cell, i0, j0, w, h, bw, bh, highs: new Float32Array(w * h).fill(-Infinity), blocks: new Float32Array(bw * bh).fill(-Infinity) })
  }

  static cellOf ([west, south, east, north]) {
    let cell = CELL_M
    while ((east - west) * (north - south) / cell ** 2 > MOST) cell *= 2
    return cell
  }

  /** Something from (x0, z0) to (x1, z1) reaches up to `top`; `over`: that high over these heights of
   * the squares, the `highs` of the bare ground. */
  raise (x0, z0, x1, z1, top, over = null) {
    const { cell, i0, j0, w, h, bw, highs, blocks } = this
    const [ia, ib] = [Math.max(0, Math.floor(x0 / cell) - i0), Math.min(w - 1, Math.floor(x1 / cell) - i0)]
    const [ja, jb] = [Math.max(0, Math.floor(z0 / cell) - j0), Math.min(h - 1, Math.floor(z1 / cell) - j0)]
    for (let j = ja; j <= jb; j++) {
      for (let i = ia; i <= ib; i++) {
        const k = j * w + i
        const y = over ? over[k] + top : top
        if (y > highs[k]) highs[k] = y
        const b = Math.floor(j / BLOCK) * bw + Math.floor(i / BLOCK)
        if (y > blocks[b]) blocks[b] = y
      }
    }
  }

  /** The ground: `nx` by `ny` points `step` apart from (x0, y0), y to the north, of the heights `h`. */
  ground ({ x0, y0, nx, ny, step, h }) {
    for (let j = 0; j + 1 < ny; j++) {
      for (let i = 0; i + 1 < nx; i++) {
        const k = j * nx + i
        this.raise(x0 + i * step, -(y0 + (j + 1) * step), x0 + (i + 1) * step, -(y0 + j * step), Math.max(h[k], h[k + 1], h[k + nx], h[k + nx + 1]))
      }
    }
  }

  /** One of the plain data `other`, as another thread sends it. */
  static of (other) { return Object.assign(Object.create(Skyline.prototype), other) }

  /** Several as one, as plain data; null of none. */
  static join (list) {
    if (!list.length) return null
    const { cell } = list[0]
    const [i0, j0] = ['i0', 'j0'].map(key => Math.min(...list.map(s => s[key])))
    const [i1, j1] = [Math.max(...list.map(s => s.i0 + s.w)), Math.max(...list.map(s => s.j0 + s.h))]
    const all = new Skyline([(i0 + 0.5) * cell, -(j1 - 0.5) * cell, (i1 - 0.5) * cell, -(j0 + 0.5) * cell], cell)
    for (const one of list) all.add(one)
    return { ...all }
  }

  /** What `other`, of squares as wide, holds. */
  add (other) {
    const { i0, j0, w, h, bw, highs, blocks } = this
    const [di, dj] = [other.i0 - i0, other.j0 - j0]
    for (let j = Math.max(0, -dj); j < Math.min(other.h, h - dj); j++) {
      for (let i = Math.max(0, -di), k = (j + dj) * w + i + di; i < Math.min(other.w, w - di); i++, k++) {
        const top = other.highs[j * other.w + i]
        if (!(top > highs[k])) continue
        highs[k] = top
        const b = Math.floor((j + dj) / BLOCK) * bw + Math.floor((i + di) / BLOCK)
        if (top > blocks[b]) blocks[b] = top
      }
    }
  }

  /** No less than nine tenths of the distance from the eye to the nearest thing, and no more than
   * all of it; 0 within something. `enough`: how far off all is far enough, so that less will do. */
  nearest ({ x, y, z }, enough = Infinity) {
    const { cell, i0, j0, w, h, bw, bh, highs, blocks } = this
    // Math.hypot makes garbage, and this is asked thousands of times a frame
    const far = (i, j, size, top) => {
      const west = i0 * cell + i * size
      const north = j0 * cell + j * size
      const dx = west > x ? west - x : x > west + size ? x - west - size : 0
      const dy = y > top ? y - top : 0
      const dz = north > z ? north - z : z > north + size ? z - north - size : 0
      return Math.sqrt(dx * dx + dy * dy + dz * dz)
    }
    const wide = BLOCK * cell
    const away = this.away ??= new Float32Array(blocks.length)
    for (let b = 0; b < blocks.length; b++) away[b] = far(b % bw, Math.floor(b / bw), wide, blocks[b])
    let best = Infinity
    for (;;) {
      let next = 0
      for (let b = 1; b < bw * bh; b++) if (away[b] < away[next]) next = b
      if (!(away[next] < Math.min(enough, 0.9 * best))) return Math.min(best, away[next])
      const [bi, bj] = [BLOCK * (next % bw), BLOCK * Math.floor(next / bw)]
      for (let j = bj; j < Math.min(h, bj + BLOCK); j++) {
        for (let i = bi; i < Math.min(w, bi + BLOCK); i++) best = Math.min(best, far(i, j, cell, highs[j * w + i]))
      }
      away[next] = Infinity
    }
  }
}

// The part of the way to the target beyond which the near plane does not go: farther out the depth would
// be finer than the places of vertices are.
const MOST_OUT = 1 / 16
/**
 * The near plane of a camera at `eye`, `distance` from its target, with a picture whose corner lies
 * `corner` (the tangent) from its middle: before the nearest thing of the skyline.
 */
export function nearPlane (skyline, eye, distance, corner) {
  const out = 0.95 / Math.hypot(1, corner)
  return Math.max(1, Math.min(out * skyline.nearest(eye, distance * MOST_OUT / out), distance * MOST_OUT))
}
