// The trees of the "model" look: round crowns and conifers with few faces, dense in the forests and one
// for every tree mapped in the data. Where they stand is worked out once from grids over the
// map (pure functions, tested under Node); which are drawn, and with how many faces, is
// chosen per 200 m square of the map as the camera moves. Far away a third of a forest's
// crowns grow and stand for all, farther still the colour of the ground does.

import { THREE } from './three-of-page.js'
import { treeCandidate, mix32 } from './green.js'
import { farthest } from './detail.js'
import { Grow } from './grow.js'

export const CELL_M = 200
// A tree is four floats: x, height, z of its foot, and its size in 64ths, 256 more for a
// conifer, plus its seed (0 to 1) as a fraction; negative for a mapped tree, which never
// stands for others.
export const LEADER = 0.34

export const CONIFER = 256

const packed = (size, seed, conifer, single) => (Math.min(255, Math.floor(size * 64)) + (conifer ? CONIFER : 0) + Math.min(seed, 0.999)) * (single ? -1 : 1)

/** Smooth noise from 0 to 1 over the plane, a hill about every two units; the same on every
 * machine. */
export function swell (x, y) {
  const i = Math.floor(x)
  const j = Math.floor(y)
  const at = (a, b) => (mix32((Math.imul(a, 73856093) ^ Math.imul(b, 19349663)) >>> 0) & 1023) / 1023
  const ease = t => t * t * (3 - 2 * t)
  const u = ease(x - i)
  const v = ease(y - j)
  return (at(i, j) * (1 - u) + at(i + 1, j) * u) * (1 - v) + (at(i, j + 1) * (1 - u) + at(i + 1, j + 1) * u) * v
}

/**
 * The crowns of the forests: candidate trees of the viewer's grid (green.js) `spacing` units
 * apart, kept where `stands(x, y, seed)` (scene metres) says so. `origin`: the scene origin in
 * units; `conifers(x, y)`: their share there, 0 to 1. The trees stand in clumps: tall and
 * close here, low and loose there. Returns [x, h, z, tree] fours in a Float32Array.
 */
export function forestCrowns (extent, unit, spacing, origin, stands, heightAt, conifers = () => 0) {
  const row = y => Math.floor((y + origin[1] * unit) / (spacing * unit))
  return forestRows(extent, unit, spacing, origin, stands, heightAt, conifers, row(extent[1]), row(extent[3]) + 1)
}

/** `forestCrowns` of the grid's rows from `from` up to `to`, that one not among them;
 * `conifers` is given the height of the ground too. */
export function forestRows (extent, unit, spacing, origin, stands, heightAt, conifers, from, to) {
  const [west, , east] = extent
  const out = new Grow(Float32Array) // four numbers a tree, of which a mountain has a million
  const step = spacing * unit
  const ox = origin[0] * unit
  const oy = origin[1] * unit
  for (let j = from; j < to; j++) {
    for (let i = Math.floor((west + ox) / step); i <= Math.floor((east + ox) / step); i++) {
      const c = treeCandidate(i, j, spacing)
      const x = c.x * unit - ox
      const y = c.y * unit - oy
      const seed = (mix32(Math.imul(i, 40503) ^ j) & 1023) / 1024
      if (!stands(x, y, seed)) continue
      const clump = swell(c.x * unit / 34, c.y * unit / 34)
      const kind = (mix32(Math.imul(j, 40503) ^ i) & 1023) / 1024
      // the kinds keep together: a stand of conifers, a patch of round crowns
      const height = heightAt(x, y)
      const conifer = kind * 0.5 + swell(c.x * unit / 85 + 40, c.y * unit / 85) * 0.5 < conifers(x, y, height)
      out.push2(x, height)
      out.push2(-y, packed(c.size * (0.5 + 0.7 * clump) * (kind > 0.95 ? 1.35 : 1), seed, conifer, false))
    }
  }
  return out.take()
}

/** The share of a mountain forest's trees that stand at a place: fewer toward rock (`rock` above
 * 0) and toward the tree line, a tree here and there on rock. `high`: the height in metres
 * where the snow line lies at its lowest (snow-line.js); it counts from there. */
export function forestShare (rock, high) {
  return Math.max(Math.min((0.016 - rock) / 0.026, (2330 - high) / 260), rock < 0.06 && high < 2250 ? 0.12 : rock < 0.1 ? 0.03 : 0)
}

/** The trees of the `trees` layer, each where the data has it, except where `taken`. */
export function mappedCrowns (layer, unit, origin, taken, heightAt) {
  const free = Array.from({ length: layer.featureCount }, (_, f) => f).filter(f => {
    const v = layer.vertexOffsets[layer.partOffsets[f]]
    return !taken(layer.x[v] * unit, layer.y[v] * unit)
  })
  return crownsOf(layer, free, unit, origin, heightAt)
}

/** The crowns of the given trees of the `trees` layer. */
export function crownsOf (layer, features, unit, origin, heightAt) {
  const out = new Grow(Float32Array)
  for (const f of features) {
    const v = layer.vertexOffsets[layer.partOffsets[f]]
    const x = layer.x[v] * unit
    const y = layer.y[v] * unit
    const h = mix32((Math.imul(layer.x[v] + origin[0], 73856093) ^ Math.imul(layer.y[v] + origin[1], 19349663)) >>> 0)
    out.push2(x, heightAt(x, y))
    out.push2(-y, packed(0.62 + 0.5 * (h & 255) / 255, ((h >>> 8) & 1023) / 1024, (h >>> 18) % 12 === 0, true))
  }
  return out.take()
}

/** The trees sorted into squares of the map: { trees, cells }, each cell { start, lead, end,
 * box }, its mapped trees and leaders first (start to lead); `box`: what its crowns fill, the
 * least x, y, z and the greatest. */
export function crownCells (list) {
  const total = list.reduce((n, t) => n + t.length, 0)
  const trees = new Float32Array(total)
  const cellOf = new Uint32Array(total / 4)
  const leads = w => w < 0 || w - Math.floor(w) < LEADER
  const numbers = new Map()
  const cells = []
  let n = 0
  for (const part of list) {
    for (let k = 0; k < part.length; k += 4) {
      const id = Math.floor(part[k] / CELL_M) * 0x1000000 + Math.floor(part[k + 2] / CELL_M)
      let c = numbers.get(id)
      if (c === undefined) {
        numbers.set(id, c = cells.length)
        cells.push({ start: 0, lead: 0, end: 0, box: [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity] })
      }
      cellOf[n++] = c
      const cell = cells[c]
      cell.end++
      if (leads(part[k + 3])) cell.lead++
      const { box } = cell
      for (let q = 0; q < 3; q++) {
        const v = part[k + q]
        if (v < box[q]) box[q] = v
        if (v > box[q + 3]) box[q + 3] = v
      }
    }
  }
  let at = 0
  for (const cell of cells) {
    cell.start = at
    at = cell.end = at + 4 * cell.end
    cell.lead = cell.start + 4 * cell.lead
    for (let q = 0; q < 3; q++) {
      cell.box[q] -= 10
      cell.box[q + 3] += 16
    }
  }
  // every tree into its square, in the order they come
  const first = Uint32Array.from(cells, c => c.start)
  const rest = Uint32Array.from(cells, c => c.lead)
  n = 0
  for (const part of list) {
    for (let k = 0; k < part.length; k += 4) {
      const c = cellOf[n++]
      const to = leads(part[k + 3]) ? first : rest
      for (let q = 0; q < 4; q++) trees[to[c] + q] = part[k + q]
      to[c] += 4
    }
  }
  return { trees, cells }
}

// The crown of a near round tree: a few faceted lobes grown together, each a stretched
// icosahedron [x, height, z, reach, half its height], its corners pushed a little in or out.
const LOBES = [[0, 0.64, 0, 0.7, 0.35], [0.5, 0.43, 0.14, 0.55, 0.28], [-0.32, 0.4, 0.45, 0.58, 0.28], [-0.24, 0.47, -0.47, 0.54, 0.27]]
function lobes () {
  const t = (1 + Math.sqrt(5)) / 2
  const points = [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]]
  const faces = [0, 11, 5, 0, 5, 1, 0, 1, 7, 0, 7, 10, 0, 10, 11, 1, 5, 9, 5, 11, 4, 11, 10, 2, 10, 7, 6, 7, 1, 8, 3, 9, 4, 3, 4, 2, 3, 2, 6, 3, 6, 8, 3, 8, 9, 4, 9, 5, 2, 4, 11, 6, 2, 10, 8, 6, 7, 9, 8, 1]
  const out = []
  LOBES.forEach(([x, y, z, reach, high], n) => {
    for (const f of faces) {
      const k = (1 + 0.14 * Math.sin(f * 2.7 + n * 1.9)) / Math.hypot(1, t)
      const [a, b, c] = points[f]
      out.push(x + a * reach * k, y + b * high * k, z + c * reach * k)
    }
  })
  return out
}

// A crown as rings of points [height, radius] from its tip down, turned against each other,
// with faces between. The attribute `position` holds the round crown, `cone` the conifer that
// the same corners take the shape of instead; a plain trunk stands under the full one.
function crown (round, cone, trunk) {
  const geometry = new THREE.InstancedBufferGeometry()
  // the shape of fewer faces keeps the rest of its corners in one point
  const n = Math.max(round.length, cone.length)
  const whole = points => new THREE.BufferAttribute(Float32Array.from([...points, ...new Array(n - points.length).fill(0), ...trunk]), 3)
  geometry.setAttribute('position', whole(round))
  geometry.setAttribute('cone', whole(cone))
  return geometry
}

function shape (rings, sides) {
  const at = ([y, r], ring, side) => {
    const k = side % sides
    const a = (k + (ring % 2) / 2) / sides * Math.PI * 2
    const wobble = 1 + 0.13 * Math.sin(k * 2.4 + ring * 1.7)
    return [Math.cos(a) * r * wobble, y * (1 + 0.04 * Math.sin(k * 3.1 + ring)), Math.sin(a) * r * wobble]
  }
  const out = []
  const tip = [0.05, 1, 0.03]
  for (let k = 0; k < sides; k++) out.push(...tip, ...at(rings[0], 0, k + 1), ...at(rings[0], 0, k))
  for (let n = 0; n + 1 < rings.length; n++) {
    for (let k = 0; k < sides; k++) {
      const a = at(rings[n], n, k)
      const b = at(rings[n], n, k + 1)
      const c = n % 2 ? at(rings[n + 1], n + 1, k + 1) : at(rings[n + 1], n + 1, k)
      const d = n % 2 ? at(rings[n + 1], n + 1, k + 2) : at(rings[n + 1], n + 1, k + 1)
      out.push(...a, ...b, ...c, ...b, ...d, ...c)
    }
  }
  return out
}

function trunk () {
  const out = []
  const p = k => [Math.cos(k * 2.094) * 0.095, Math.sin(k * 2.094) * 0.095]
  for (let k = 0; k < 3; k++) {
    const [ax, az] = p(k)
    const [bx, bz] = p(k + 1)
    out.push(ax, 0, az, ax, 0.3, az, bx, 0.3, bz, ax, 0, az, bx, 0.3, bz, bx, 0, bz)
  }
  return out
}

// Which of the two shapes, near (0) and far (1), the trees of a cell are drawn in, by its state: not
// drawn, its leaders alone, far, some near and some far, near.
const SHAPES = [[], [1], [1], [0, 1], [0]]

// Numbers there is room for at first in a shape, of trees drawn at once: more is made when more are drawn.
const FIRST = 4 * 2 ** 16

// Room for so many numbers of the trees that stand in a shape.
function makeRoom (geometry, room) {
  geometry.setAttribute('tree', new THREE.InstancedBufferAttribute(new Float32Array(room), 4).setUsage(THREE.DynamicDrawUsage))
}

/** The near and the far shape of a crown, for a field of `numbers` (four a tree). */
export function crownShapes (numbers) {
  const shapes = [
    crown(lobes(), shape([[0.74, 0.36], [0.71, 0.2], [0.51, 0.6], [0.48, 0.36], [0.28, 0.84], [0.25, 0.56], [0.06, 1]], 6), trunk()),
    crown(shape([[0.72, 0.85], [0.26, 0.92]], 5), shape([[0.45, 0.6], [0.1, 1]], 5), [])
  ]
  for (const geometry of shapes) makeRoom(geometry, Math.min(numbers, FIRST))
  return shapes
}

/** The two meshes of the trees, near and far, over one set of cells. `material(far)` gives
 * { draw, depth } materials, for the far shape or the near one. `reach.cross`: over so many metres
 * before `reach.near` both shapes stand there, and one grows out of the other. */
export class TreeField {
  constructor ({ trees, cells }, material, reach, geometries = null) {
    this.trees = trees
    this.cells = cells.map(({ start, lead, end, box: b }) => ({ start, lead, end, state: 0, box: new THREE.Box3(new THREE.Vector3(b[0], b[1], b[2]), new THREE.Vector3(b[3], b[4], b[5])) }))
    this.reach = reach
    this.total = trees.length / 4
    this.count = 0
    this.eye = new THREE.Vector3()
    this.meshes = (geometries ?? crownShapes(trees.length)).map((geometry, n) => {
      geometry.instanceCount = 0
      const { draw, depth } = material(n > 0)
      const mesh = new THREE.Mesh(geometry, draw)
      mesh.customDepthMaterial = depth
      mesh.frustumCulled = false
      return mesh
    })
  }

  /** Bytes held for the drawn trees: the instance buffers. */
  get bytes () { return this.meshes.reduce((n, { geometry }) => n + geometry.attributes.tree.array.byteLength, 0) }

  /** Choose the cells for this frame: those in view (or in the volume of a shadow about to
   * be drawn), the near ones with the fuller crown, the far ones by their leaders alone. */
  select (camera, frustum, shadow) {
    const { reach, cells } = this
    this.eye.copy(camera.position)
    let changed = false
    for (const cell of cells) {
      const d = cell.box.distanceToPoint(this.eye)
      let state = 0
      if (d < reach.end && (frustum.intersectsBox(cell.box) || (shadow && shadow.intersectsBox(cell.box)))) {
        state = d > reach.lead[1] ? 1 : d > reach.near ? 2 : farthest(cell.box, this.eye) > reach.near - reach.cross ? 3 : 4
      }
      if (state !== cell.state) {
        cell.state = state
        changed = true
      }
    }
    if (!changed) return
    // as much room as is drawn, half as much again when it grows, and at most for all
    const need = [0, 0]
    for (const cell of cells) for (const n of SHAPES[cell.state]) need[n] += (cell.state === 1 ? cell.lead : cell.end) - cell.start
    this.meshes.forEach(({ geometry }, n) => {
      if (need[n] <= geometry.attributes.tree.array.length) return
      // its buffer on the card goes with the attribute; all of it is written anew below
      geometry.dispose()
      makeRoom(geometry, Math.min(this.trees.length, 4 * Math.ceil(1.5 * need[n] / 4)))
    })
    const used = [0, 0]
    this.count = 0
    for (const cell of cells) {
      if (!cell.state) continue
      const part = this.trees.subarray(cell.start, cell.state === 1 ? cell.lead : cell.end)
      for (const n of SHAPES[cell.state]) {
        this.meshes[n].geometry.attributes.tree.array.set(part, used[n])
        used[n] += part.length
      }
      this.count += part.length / 4
    }
    this.meshes.forEach((mesh, n) => {
      const { tree } = mesh.geometry.attributes
      tree.clearUpdateRanges()
      tree.addUpdateRange(0, used[n])
      tree.needsUpdate = used[n] > 0
      mesh.geometry.instanceCount = used[n] / 4
      mesh.visible = used[n] > 0
    })
  }
}
