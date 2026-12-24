// When a simpler shape stands in for the full one: where what it leaves out, seen from the eye,
// covers no more than a pixel. So a larger picture keeps the full shape farther out.

/** The error a simpler shape may leave on the picture, in pixels. */
export const PIXELS = 1

/** The houses up to this size, in metres, are left out of a map from afar. */
export const SMALL_M = 10

/** How many pixels one metre covers one metre before the eye, on a picture `height` pixels high. */
export const focalOf = (height, fov = 45) => height / (2 * Math.tan(fov * Math.PI / 360))

/** The distance beyond which an error of `metres` is at most PIXELS. */
export const distanceOf = (metres, focal) => metres * focal / PIXELS

/** From how far off on the small houses are not drawn; before that they shrink (blocks.js). */
export const smallReach = focal => 0.9 * distanceOf(SMALL_M, focal)

/** Whether the simpler level is drawn `distance` metres from the map: beyond the distance of its
 * error, and once drawn until a tenth nearer, so that it does not flicker at the bound. */
export const isFar = (distance, metres, focal, now = false) => distance > distanceOf(metres, focal) * (now ? 0.9 : 1)

// ------------------------------------------------ blocks
//
// The ground and what lies on it are drawn block by block, each in full or simpler. A block is
// two cells wide; the triangles are selected by cells. Both levels part along the same lines.

/** The cells and blocks over a ground of nx by ny points `step` apart: a cell is 16 steps wide. */
export function blockGrid ({ x0, y0, nx, ny, step }) {
  const size = 16 * step
  const across = (n) => Math.max(1, Math.ceil((n - 1) * step / size - 1e-9))
  return { x0, y0, size, nx: across(nx), ny: across(ny) }
}

/** The cell a place lies in (x east, y north), of those at the rim the nearest. */
export const cellAt = ({ x0, y0, size, nx, ny }, x, y) => Math.max(0, Math.min(nx - 1, Math.floor((x - x0) / size))) + nx * Math.max(0, Math.min(ny - 1, Math.floor((y - y0) / size)))

export const blockCounts = ({ nx, ny }) => [Math.ceil(nx / 2), Math.ceil(ny / 2)]
export const blockOf = (grid, cell) => (cell % grid.nx >> 1) + blockCounts(grid)[0] * (Math.floor(cell / grid.nx) >> 1)

/** Which level each block of a map is drawn in. */
export class Levels {
  constructor (grid) {
    const [w, h] = blockCounts(grid)
    Object.assign(this, { grid, far: new Uint8Array(w * h), version: 0, errors: null, eye: null, focal: 0 })
  }

  /** What the simpler level leaves out, in metres, and the lowest and highest ground, by block. */
  measure ({ errors, lows, highs }) { Object.assign(this, { errors, lows, highs, eye: null }) }

  /** The levels for an eye there and a focal length in pixels; looked at again once the eye has
   * moved by `room` metres. Whether any changed. */
  look (eye, focal, room = 0) {
    if (!this.errors) return false
    if (this.eye && this.focal === focal && Math.hypot(eye.x - this.eye.x, eye.y - this.eye.y, eye.z - this.eye.z) < room) return false
    this.eye = { x: eye.x, y: eye.y, z: eye.z }
    this.focal = focal
    const { x0, y0, size } = this.grid
    const w = blockCounts(this.grid)[0]
    let changed = false
    for (let b = 0; b < this.far.length; b++) {
      const west = x0 + 2 * size * (b % w)
      const south = y0 + 2 * size * Math.floor(b / w)
      const now = Number(isFar(boxDistance(eye, [west, this.lows[b], -(south + 2 * size), west + 2 * size, this.highs[b], -south]), this.errors[b], focal, Boolean(this.far[b])))
      if (now !== this.far[b]) { this.far[b] = now; changed = true }
    }
    if (changed) this.version++
    return changed
  }
}

/** The distance from a point to the farthest one of a box { min, max }. */
export function farthest ({ min, max }, { x, y, z }) {
  const dx = Math.max(x - min.x, max.x - x)
  const dy = Math.max(y - min.y, max.y - y)
  const dz = Math.max(z - min.z, max.z - z)
  return Math.sqrt(dx * dx + dy * dy + dz * dz)
}

/** The distance of a point from a box [low x, y, z, high x, y, z]. */
export const boxDistance = ({ x, y, z }, [x0, y0, z0, x1, y1, z1]) => Math.hypot(Math.max(x0 - x, 0, x - x1), Math.max(y0 - y, 0, y - y1), Math.max(z0 - z, 0, z - z1))
