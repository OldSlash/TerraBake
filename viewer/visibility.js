import { THREE } from './three-of-page.js'
import { blockOf, cellAt } from './detail.js'
import { free } from './free.js'
import { Grow } from './grow.js'

// Concatenate independently triangulated pieces. In particular a missing
// terrain tile must stay a hole even though height sampling spans its edges.
export function combineParts (parts) {
  if (parts.length === 1) return parts[0]
  let coords = 0
  let count = 0
  for (const part of parts) {
    coords += part.positions.length
    count += part.index.length
  }
  const positions = new Float32Array(coords)
  const colours = new Uint8Array(coords)
  const index = new Uint32Array(count)
  let offset = 0
  let cursor = 0
  for (const part of parts) {
    positions.set(part.positions, offset)
    colours.set(part.colours, offset)
    const base = offset / 3
    for (const vertex of part.index) index[cursor++] = base + vertex
    offset += part.positions.length
  }
  return { positions, colours, index, triangles: count / 3 }
}

// Many thousands of bounding boxes may be tested per frame. Keep bounds
// and component ranges contiguous, including the previous selection bit.
// A run of walls also holds the way they face, a sixteenth of the circle; any other run -1.
export const STRIDE = 10
const SIDES = 16

// Test the corner farthest along each inward-facing plane normal.
function intersects (planes, runs, i) {
  for (let j = 0; j < planes.length; j++) {
    const plane = planes[j]
    const { x, y, z } = plane.normal
    if (x * runs[i + (x < 0 ? 0 : 3)] +
        y * runs[i + (y < 0 ? 1 : 4)] +
        z * runs[i + (z < 0 ? 2 : 5)] + plane.constant < 0) return false
  }
  return true
}

// How the triangles of a mesh are selected, by the length of its index: 'cells' of the map, 'runs'
// of the index, or null for a mesh too small to be selected in parts.
const waysOf = count => (count < 3 * 4096 ? null : count >= 3 * 16384 ? 'cells' : 'runs')
const FEWEST_INSTANCES = 64

function meshRuns (positions, index, packed) {
  const parts = waysOf(index.length)
  if (!parts) return null
  return parts === 'cells' ? spatialRuns(positions, index) : triangleRuns(positions, index, packed ? 3 * 64 : 3 * 256)
}

// Keep triangles in their original order. Ground layers depend on it for
// overlaps, including the class ordering of level roads. Use the bounds of
// actual vertices, never just the cell of the centre of a polygon.
function triangleRuns (positions, index, span) {
  const runs = new Float64Array(STRIDE * Math.ceil(index.length / span))
  for (let start = 0, k = 0; start < index.length; start += span, k += STRIDE) {
    const end = Math.min(start + span, index.length)
    let x0 = Infinity; let y0 = Infinity; let z0 = Infinity
    let x1 = -Infinity; let y1 = -Infinity; let z1 = -Infinity
    for (let i = start; i < end; i++) {
      const a = 3 * index[i]
      const x = positions[a]; const y = positions[a + 1]; const z = positions[a + 2]
      x0 = Math.min(x0, x); y0 = Math.min(y0, y); z0 = Math.min(z0, z)
      x1 = Math.max(x1, x); y1 = Math.max(y1, y); z1 = Math.max(z1, z)
    }
    runs[k] = x0; runs[k + 1] = y0; runs[k + 2] = z0
    runs[k + 3] = x1; runs[k + 4] = y1; runs[k + 5] = z1
    runs[k + 6] = start; runs[k + 7] = end; runs[k + 9] = -1
  }
  return { runs }
}

// The runs of what lies on the ground in blocks (detail.js): one a cell, which names its block.
// `cells`: the cell of every triangle, else that of its middle.
function cellRuns (positions, index, grid, cells = null) {
  const count = index.length / 3
  const boxes = new Map() // cell -> its number here
  const box = new Grow(Float64Array)
  const counts = new Grow(Uint32Array)
  const starts = new Grow(Uint32Array)
  const owners = new Grow(Uint32Array)
  const names = []
  let last = -1
  let own = 0
  for (let t = 0; t < count; t++) {
    const a = 3 * index[3 * t]
    const b = 3 * index[3 * t + 1]
    const c = 3 * index[3 * t + 2]
    const cell = cells ? cells[t] : cellAt(grid, (positions[a] + positions[b] + positions[c]) / 3, -(positions[a + 2] + positions[b + 2] + positions[c + 2]) / 3)
    if (cell !== last) {
      last = cell
      if (!boxes.has(cell)) {
        boxes.set(cell, names.length)
        names.push(cell)
        counts.push(0)
        box.push3(Infinity, Infinity, Infinity)
        box.push3(-Infinity, -Infinity, -Infinity)
      }
      own = boxes.get(cell)
      counts.list[own]++
      owners.push(own)
      starts.push(3 * t)
    }
    const list = box.list
    for (let n = 0, k = 6 * own; n < 3; n++, k++) {
      const u = positions[a + n]
      const v = positions[b + n]
      const w = positions[c + n]
      const low = u < v ? (u < w ? u : w) : v < w ? v : w
      const high = u > v ? (u > w ? u : w) : v > w ? v : w
      if (low < list[k]) list[k] = low
      if (high > list[k + 3]) list[k + 3] = high
    }
  }
  const runs = new Float64Array(STRIDE * names.length)
  const next = new Uint32Array(names.length)
  let end = 0
  names.forEach((cell, k) => {
    for (let n = 0; n < 6; n++) runs[STRIDE * k + n] = box.list[6 * k + n]
    next[k] = end
    runs[STRIDE * k + 6] = end
    runs[STRIDE * k + 7] = end += counts.list[k]
    runs[STRIDE * k + 9] = -2 - blockOf(grid, cell)
  })
  const spans = new Uint32Array(owners.length)
  for (let k = 0; k < owners.length; k++) spans[next[owners.list[k]]++] = k
  starts.push(index.length)
  free(owners.list, box.list, counts.list)
  return { runs, spans, starts: starts.take() }
}

// Whether a run is seen: its box in the view, and, of walls, that some may face the eye. The view
// may be held while the eye moves within `room`.
function seen (view, runs, i, levels = null, level = 0) {
  const side = runs[i + 9]
  // of a block drawn in the other level nothing
  if (levels && side < -1 && levels.far[-2 - side] !== level) return false
  if (!intersects(view.planes, runs, i)) return false
  if (side < 0 || !view.eye) return true
  const dx = view.eye.x - (runs[i] + runs[i + 3]) / 2
  const dz = view.eye.z - (runs[i + 2] + runs[i + 5]) / 2
  const wide = runs[i + 3] - runs[i]
  const deep = runs[i + 5] - runs[i + 2]
  // Math.hypot makes garbage, and this is asked thousands of times a frame
  const reach = Math.sqrt(wide * wide + deep * deep) / 2 + (view.room || 0)
  const far = Math.sqrt(dx * dx + dz * dz)
  if (far <= reach) return true
  const way = 2 * Math.PI * (side + 0.5) / SIDES
  const slack = Math.PI / SIDES + Math.asin(reach / far)
  return (dx * Math.cos(way) + dz * Math.sin(way)) / far > -Math.sin(slack)
}

/**
 * Things of closed blocks (the walls and roofs of buildings) in the order they are selected by.
 * `read(i, out)` puts the box of thing i into `out` (low x, y, z, high x, y, z), then the x and z it
 * is grouped by, and returns the way a wall faces, an angle from x to z, or null. The walls of a
 * cell of the map that face the same way stand together, so that those facing away from the eye,
 * which the block itself hides, need not be drawn. `width`: the numbers of a buffer a thing takes.
 * Gives { order, prepared }, `prepared` as prepareMesh does.
 */
export function groupRuns (count, width, read) {
  const size = 320
  const groups = new Map()
  const boxes = []
  const sides = []
  const sizes = []
  const of = new Uint32Array(count)
  const now = new Float64Array(8)
  for (let i = 0; i < count; i++) {
    const way = read(i, now)
    const side = way === null ? -1 : Math.floor(((way / (2 * Math.PI) + 1) % 1) * SIDES) % SIDES
    const key = ((Math.floor(now[6] / size) + 2 ** 20) * 2 ** 21 + Math.floor(now[7] / size) + 2 ** 20) * (SIDES + 1) + side + 1
    let group = groups.get(key)
    if (group === undefined) {
      groups.set(key, group = sizes.length)
      boxes.push(Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity)
      sides.push(side)
      sizes.push(0)
    }
    of[i] = group
    sizes[group]++
    const k = 6 * group
    for (let n = 0; n < 3; n++) {
      if (now[n] < boxes[k + n]) boxes[k + n] = now[n]
      if (now[n + 3] > boxes[k + n + 3]) boxes[k + n + 3] = now[n + 3]
    }
  }
  const runs = new Float64Array(STRIDE * sizes.length)
  const next = new Uint32Array(sizes.length)
  const whole = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity]
  let end = 0
  sizes.forEach((n, g) => {
    for (let k = 0; k < 6; k++) {
      const v = runs[STRIDE * g + k] = boxes[6 * g + k]
      whole[k] = k < 3 ? Math.min(whole[k], v) : Math.max(whole[k], v)
    }
    next[g] = end
    runs[STRIDE * g + 6] = width * end
    runs[STRIDE * g + 7] = width * (end += n)
    runs[STRIDE * g + 9] = sides[g]
  })
  const order = new Uint32Array(count)
  for (let i = 0; i < count; i++) order[next[of[i]]++] = i
  const middle = [0, 1, 2].map(k => (count ? (whole[k] + whole[k + 3]) / 2 : 0))
  const radius = count ? Math.hypot(...middle.map((v, k) => whole[k + 3] - v)) : 0
  return { order, prepared: { sphere: [...middle, radius], box: whole, batch: { runs, split: true } } }
}

function keepBox (boxes, cell, x0, y0, z0, x1, y1, z1) {
  const k = 6 * cell
  boxes[k] = x0; boxes[k + 1] = y0; boxes[k + 2] = z0
  boxes[k + 3] = x1; boxes[k + 4] = y1; boxes[k + 5] = z1
}

// Keep spans in source order, but test a cell only once even if it occurs
// thousands of times. Extend each cell's bounds by the actual vertices.
function spatialRuns (positions, index) {
  const size = 320
  const cells = new Map() // column -> row -> cell, in the order the cells are first met
  const boxes = [] // six numbers a cell
  const counts = [] // spans of a cell
  const starts = new Grow(Uint32Array)
  const owners = new Grow(Uint32Array) // the cell of each span
  let cell = -1
  let cx = 0
  let cz = 0
  let x0 = 0; let y0 = 0; let z0 = 0; let x1 = 0; let y1 = 0; let z1 = 0
  for (let i = 0; i < index.length; i += 3) {
    const a = 3 * index[i]
    const b = 3 * index[i + 1]
    const c = 3 * index[i + 2]
    const ax = positions[a]
    const az = positions[a + 2]
    // Allow a narrow overlap so roads beside a boundary stay contiguous.
    if (cell < 0 || Math.abs(ax - cx) > size * 0.625 || Math.abs(az - cz) > size * 0.625) {
      if (cell >= 0) keepBox(boxes, cell, x0, y0, z0, x1, y1, z1)
      const col = Math.floor(ax / size)
      const row = Math.floor(az / size)
      cx = (col + 0.5) * size
      cz = (row + 0.5) * size
      if (!cells.has(col)) cells.set(col, new Map())
      const column = cells.get(col)
      if (!column.has(row)) {
        column.set(row, counts.length)
        boxes.push(Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity)
        counts.push(0)
      }
      cell = column.get(row)
      const k = 6 * cell
      x0 = boxes[k]; y0 = boxes[k + 1]; z0 = boxes[k + 2]
      x1 = boxes[k + 3]; y1 = boxes[k + 4]; z1 = boxes[k + 5]
      counts[cell]++
      owners.push(cell)
      starts.push(i)
    }
    const ay = positions[a + 1]
    const bx = positions[b]; const by = positions[b + 1]; const bz = positions[b + 2]
    const px = positions[c]; const py = positions[c + 1]; const pz = positions[c + 2]
    x0 = Math.min(x0, ax, bx, px); y0 = Math.min(y0, ay, by, py); z0 = Math.min(z0, az, bz, pz)
    x1 = Math.max(x1, ax, bx, px); y1 = Math.max(y1, ay, by, py); z1 = Math.max(z1, az, bz, pz)
  }
  if (cell >= 0) keepBox(boxes, cell, x0, y0, z0, x1, y1, z1)
  const runs = new Float64Array(STRIDE * counts.length)
  const next = new Uint32Array(counts.length)
  for (let c = 0, end = 0; c < counts.length; c++) {
    for (let n = 0; n < 6; n++) runs[STRIDE * c + n] = boxes[6 * c + n]
    next[c] = end
    runs[STRIDE * c + 9] = -1
    runs[STRIDE * c + 6] = end
    runs[STRIDE * c + 7] = end += counts[c]
  }
  const spans = new Uint32Array(owners.length)
  for (let k = 0; k < owners.length; k++) spans[next[owners.list[k]]++] = k
  starts.push(index.length)
  free(owners.list)
  return { runs, spans, starts: starts.take() }
}

/**
 * What a mesh needs before it is first drawn, as plain data: { sphere: [x, y, z, radius], box:
 * [low x, y, z, high x, y, z], batch } from the positions, three numbers a vertex, and the index
 * of its geometry, which may be missing. `batch` holds the runs of triangles it is selected by,
 * null for a small mesh; `grid`, `cells`: the blocks it is drawn in (cellRuns); `packed`: a mesh of the roads, selected in shorter runs.
 */
export function prepareMesh ({ positions, index = null, packed = false, grid = null, cells = null }) {
  let x0 = Infinity; let y0 = Infinity; let z0 = Infinity
  let x1 = -Infinity; let y1 = -Infinity; let z1 = -Infinity
  for (let k = 0; k < positions.length; k += 3) {
    const x = positions[k]; const y = positions[k + 1]; const z = positions[k + 2]
    x0 = Math.min(x0, x); y0 = Math.min(y0, y); z0 = Math.min(z0, z)
    x1 = Math.max(x1, x); y1 = Math.max(y1, y); z1 = Math.max(z1, z)
  }
  const empty = x1 < x0 || y1 < y0 || z1 < z0
  const cx = empty ? 0 : (x0 + x1) * 0.5
  const cy = empty ? 0 : (y0 + y1) * 0.5
  const cz = empty ? 0 : (z0 + z1) * 0.5
  let most = 0
  for (let k = 0; k < positions.length; k += 3) {
    const dx = cx - positions[k]
    const dy = cy - positions[k + 1]
    const dz = cz - positions[k + 2]
    most = Math.max(most, dx * dx + dy * dy + dz * dz)
  }
  return { sphere: [cx, cy, cz, Math.sqrt(most)], box: [x0, y0, z0, x1, y1, z1], batch: index && (grid ? cellRuns(positions, index, grid, cells) : meshRuns(positions, index, packed)) }
}

// The buffer a mesh is selected by -> the runs made for it beforehand, null for a mesh too small.
const prepared = new WeakMap()

/** The boxes a geometry was prepared with, those of its runs or the one of all of it, each given to
 * `take` as low x, y, z, high x, y, z. */
export function boxesOf (geometry, take) {
  const batch = prepared.get(chosenBy(geometry))
  if (batch) for (let i = 0; i < batch.runs.length; i += STRIDE) take(...batch.runs.subarray(i, i + 6))
  else if (geometry.boundingBox) take(...geometry.boundingBox.min.toArray(), ...geometry.boundingBox.max.toArray())
}

// The buffer a mesh is selected by: matrices, the walls of buildings (blocks.js), the places of trees
// (scene.js) or an index.
const chosenBy = geometry => geometry.attributes.wallAt ?? geometry.attributes.treeAt ?? geometry.index

/** Gives a geometry what prepareMesh made of its positions and index, which may leave the page then. */
export function usePrepared (geometry, { sphere, box, batch }) {
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(sphere[0], sphere[1], sphere[2]), sphere[3])
  geometry.boundingBox = new THREE.Box3(new THREE.Vector3(box[0], box[1], box[2]), new THREE.Vector3(box[3], box[4], box[5]))
  prepared.set(chosenBy(geometry), batch)
}

// ---------------------------------------------------------------- indexed meshes
//
// The index of a mesh lies on the graphics card once and still; what is drawn of it is a list of
// ranges, in the order of the index (`parts` of its attribute, which lean.js draws). Two ranges with
// little between them that is out of sight are drawn as one: a draw costs more than a few triangles
// beside the picture.
const GAP = 3 * 256

/** Ranges of an index: `n` of them, `starts` in bytes, `counts` and their sum `total` in indices. */
class Parts {
  constructor (bytes = 4) {
    this.bytes = bytes // of a number of the index
    this.starts = new Int32Array(16)
    this.counts = new Int32Array(16)
    this.clear()
  }

  clear () {
    this.n = this.total = 0
    this.cut = null // the same cut into stretches (lean.js)
    this.from = this.to = -1
  }

  /** The next range; `close`: nothing lies before it that may not be drawn. */
  add (from, to, close, skip) {
    if (this.to >= 0 && close && from - this.to <= GAP) this.to = to
    else {
      this.end(skip)
      this.from = from
      this.to = to
    }
  }

  // Writes down the range that is open; `skip`: { cls, off }, the classes of the triangles that are off.
  end (skip) {
    if (this.to < 0) return
    if (!skip) this.#write(this.from, this.to)
    else {
      const { cls, off } = skip
      const end = this.to / 3
      for (let t = this.from / 3; t < end; t++) {
        if (off[cls[t]]) continue
        const first = t
        while (t < end && !off[cls[t]]) t++
        this.#write(3 * first, 3 * t)
      }
    }
    this.to = -1
  }

  #write (from, to) {
    if (this.n === this.starts.length) {
      for (const name of ['starts', 'counts']) {
        const more = new Int32Array(2 * this.n)
        more.set(this[name])
        this[name] = more
      }
    }
    this.starts[this.n] = this.bytes * from
    this.counts[this.n++] = to - from
    this.total += to - from
  }
}

function partsFrom ({ runs, spans, starts, split = false }, skip, bytes) {
  const batch = { runs: unseen(runs), split, skip, length: 0, parts: new Parts(bytes), first: true }
  if (!spans) return Object.assign(batch, { cast: split ? new Parts(bytes) : null })
  const words = Math.ceil(spans.length / 32)
  // of every span whether it is drawn, and whether it may not be, as its place is drawn in another level
  return Object.assign(batch, { spans, starts, mask: new Uint32Array(words), barred: new Uint32Array(words) })
}

// Ranges of spans that lie in the index in the order things are drawn in, whatever cell they are of.
function selectSpans (batch, view, shadow) {
  const { runs, spans, starts, mask, barred, parts, levels, level } = batch
  let changed = batch.first
  batch.first = false
  for (let i = 0; i < runs.length; i += STRIDE) {
    const side = runs[i + 9]
    const off = Boolean(levels) && side < -1 && levels.far[-2 - side] !== level
    const keep = seen(view, runs, i, levels, level) || (shadow !== null && intersects(shadow.planes, runs, i))
    const now = Number(keep) + 2 * Number(off)
    const change = now ^ runs[i + 8]
    if (!change) continue
    runs[i + 8] = now
    changed = true
    for (let j = runs[i + 6]; j < runs[i + 7]; j++) {
      const word = spans[j] >>> 5
      const bit = 1 << (spans[j] & 31)
      if (change & 1) mask[word] ^= bit
      if (change & 2) barred[word] ^= bit
    }
  }
  if (!changed) return false
  parts.clear()
  let close = true
  for (let i = 0; i < mask.length; i++) {
    const word = mask[i]
    const bar = barred[i]
    if (!word) {
      if (bar) close = false
      continue
    }
    if (word === 0xffffffff) {
      parts.add(starts[32 * i], starts[32 * i + 32], close, batch.skip)
      close = true
      continue
    }
    for (let bit = 0; bit < 32; bit++) {
      if (word >>> bit & 1) {
        const k = 32 * i + bit
        parts.add(starts[k], starts[k + 1], close, batch.skip)
        close = true
      } else if (bar >>> bit & 1) close = false
    }
  }
  parts.end(batch.skip)
  return true
}

// Ranges of runs that lie in the index one after another. While a shadow map is drawn of closed
// blocks, `cast` takes what throws a shadow into it, `parts` only what the eye sees.
function selectRuns (batch, view, shadow) {
  const { runs, parts, cast, skip } = batch
  const both = shadow !== null && cast !== null
  batch.casting = both
  let changed = batch.first || both
  batch.first = false
  for (let i = 0; i < runs.length; i += STRIDE) {
    const keep = Number(seen(view, runs, i) || (shadow !== null && !both && intersects(shadow.planes, runs, i)))
    if (keep !== runs[i + 8]) { runs[i + 8] = keep; changed = true }
  }
  if (!changed) return false
  parts.clear()
  if (both) cast.clear()
  for (let i = 0; i < runs.length; i += STRIDE) {
    if (runs[i + 8]) parts.add(runs[i + 6], runs[i + 7], true, skip)
    if (both && (runs[i + 8] || casts(shadow, runs, i))) cast.add(runs[i + 6], runs[i + 7], true, skip)
  }
  parts.end(skip)
  if (both) cast.end(skip)
  return true
}

const skips = new WeakMap() // index attribute -> { cls, off }

/** Leaves out the triangles of these classes, `cls` the class of each; an empty set brings all back. */
export function leaveOut (geometry, cls, hidden) {
  const { index } = geometry
  if (hidden.size) {
    const off = new Uint8Array(65536)
    for (const id of hidden) off[id] = 1
    skips.set(index, { cls, off })
  } else skips.delete(index)
  batches.delete(index)
  small.delete(index)
  index.parts = null
  geometry.setDrawRange(0, Infinity)
}

function selectParts (mesh, view, shadow) {
  const { geometry } = mesh
  const { index } = geometry
  let batch = batches.get(index)
  if (!batch) {
    const skip = skips.get(index) ?? null
    const bytes = index.stretches ? 2 : 4
    let runs = prepared.get(index)
    if (runs === undefined) {
      const { grid, cells } = geometry.userData
      const positions = geometry.attributes.position?.array // packed ones are prepared
      runs = grid ? cellRuns(positions, index.array, grid, cells) : meshRuns(positions, index.array, Boolean(mesh.userData.packed))
      prepared.set(index, runs)
    }
    if (!runs) {
      geometry.setDrawRange(0, Infinity)
      if (!skip) return
      // too small to be selected: all but the classes that are off
      const parts = index.parts = new Parts(bytes)
      parts.add(0, index.count, true, skip)
      parts.end(skip)
      geometry.setDrawRange(0, parts.total)
      return
    }
    batch = partsFrom(runs, skip, bytes)
    batches.set(index, batch)
  }
  if (batch.split && !Object.hasOwn(mesh, 'onBeforeShadow')) {
    const show = parts => { index.parts = parts; geometry.setDrawRange(0, parts.total) }
    mesh.onBeforeShadow = () => { const now = batches.get(index); if (now?.casting) show(now.cast) }
    mesh.onAfterShadow = () => { const now = batches.get(index); if (now?.casting) show(now.parts) }
  }
  batch.levels = geometry.userData.levels
  batch.level = geometry.userData.level
  if ((batch.mask ? selectSpans : selectRuns)(batch, view, mesh.castShadow ? shadow : null)) batch.changes = (batch.changes ?? 0) + 1
  batch.length = batch.parts.total
  index.parts = batch.parts
  geometry.setDrawRange(0, batch.length)
}

/** The ranges of its index a geometry is drawn by, as [first index, count], or null where it is drawn whole. */
export function partsOf (geometry) {
  const parts = geometry.index.parts
  return parts ? Array.from({ length: parts.n }, (_, k) => [parts.starts[k] / parts.bytes, parts.counts[k]]) : null
}

// ---------------------------------------------------------------- walls and instances

// The runs of one buffer, of which a selection writes down what it chose: nobody else selects by them.
function batchFrom ({ source, places, runs, split = false }) {
  return { source, places, runs: unseen(runs), length: 0, split }
}

// The runs as before the first selection.
function unseen (runs) {
  for (let i = 8; i < runs.length; i += STRIDE) runs[i] = 0
  return runs
}

// The walls of a house and of its square have numbers close together, so of each run its least is written
// down, and of every wall by how much more it is: two bytes for four. Null where a run is wider than that.
function shortened (list, runs) {
  const out = new Uint16Array(list.length)
  const bases = new Uint32Array(runs.length / STRIDE)
  for (let i = 0, r = 0; i < runs.length; i += STRIDE, r++) {
    const end = runs[i + 7]
    let least = Infinity
    let most = 0
    for (let k = runs[i + 6]; k < end; k++) {
      if (list[k] < least) least = list[k]
      if (list[k] > most) most = list[k]
    }
    if (most - least > 65535) return null
    bases[r] = least
    for (let k = runs[i + 6]; k < end; k++) out[k] = list[k] - least
  }
  return { list: out, bases }
}

// Lays the runs from i up to `last` (that one among them) into `into` from `at` on; how long they are.
function layRuns ({ source, places, short, runs }, i, last, into, at) {
  const from = runs[i + 6]
  const to = runs[last + 7]
  if (places) return layMatrices(places.subarray(from / 4, to / 4), into, at)
  if (!short) {
    into.set(source.subarray(from, to), at)
    return to - from
  }
  const { list, bases } = short
  for (; i <= last; i += STRIDE) {
    const base = bases[i / STRIDE]
    for (let k = runs[i + 6], n = at + k - from, end = runs[i + 7]; k < end; k++, n++) into[n] = list[k] + base
  }
  return to - from
}

// What a selection writes is read once more, when it goes to the graphics card. So the meshes
// have no copy of their own to write to but borrow one until then.
const spares = [] // the largest first
const SPARE_BYTES = 8 * 2 ** 20 // kept beside the largest

function lend ({ kind, size }) {
  const bytes = size * kind.BYTES_PER_ELEMENT
  const fits = spares.findLastIndex(buffer => buffer.byteLength >= bytes)
  const buffer = fits < 0 ? new ArrayBuffer(bytes) : spares.splice(fits, 1)[0]
  return new kind(buffer, 0, size)
}

function giveBack ({ buffer }) {
  spares.push(buffer)
  spares.sort((a, b) => b.byteLength - a.byteLength)
  let sum = 0
  for (let i = 1; i < spares.length; i++) if ((sum += spares[i].byteLength) > SPARE_BYTES) return free(...spares.splice(i))
}

// The array a selection is written to.
function room (batch, attribute) {
  if (batch.none && attribute.array === batch.none) attribute.array = lend(batch)
  return attribute.array
}

/** Writes the matrices of upright things into `into` from `at` on, from their `places`: x, y, z and size of
 * each; how many numbers they are. */
export function layMatrices (places, into, at = 0) {
  for (let k = 0, n = at; k < places.length; k += 4, n += 16) {
    into.fill(0, n, n + 16)
    into[n] = into[n + 5] = into[n + 10] = places[k + 3]
    into[n + 12] = places[k]
    into[n + 13] = places[k + 1]
    into[n + 14] = places[k + 2]
    into[n + 15] = 1
  }
  return 4 * places.length
}

/** The x, y, z and size of each of such matrices. */
export function placesOf (matrices) {
  const out = new Float32Array(matrices.length / 4)
  for (let m = 0, k = 0; m < matrices.length; m += 16, k += 4) {
    out[k] = matrices[m + 12]
    out[k + 1] = matrices[m + 13]
    out[k + 2] = matrices[m + 14]
    out[k + 3] = matrices[m]
  }
  return out
}

/**
 * The runs an instanced mesh is selected by, as plain data: { source, runs } from its matrices,
 * sixteen numbers each, and the box of its geometry as prepareMesh gives it; null for a few.
 * Opaque instances can be grouped spatially. Transform the entire template
 * box so a tree crown or a rotated pier crossing the edge is still included. The matrices are affine.
 */
export function prepareInstances (matrices, box, count = matrices.length / 16) {
  return count < FEWEST_INSTANCES ? null : instanceRuns(matrices, box, count)
}

function instanceRuns (matrices, box, count) {
  const size = 128
  const cells = new Map()
  const boxes = []
  const members = [] // how many a cell has
  const cellOf = new Uint32Array(count)
  const [low, high] = [box.slice(0, 3), box.slice(3)]
  const empty = low.some((v, k) => high[k] < v)
  for (let i = 0; i < count; i++) {
    const m = 16 * i
    const col = Math.floor(matrices[m + 12] / size)
    const row = Math.floor(matrices[m + 14] / size)
    if (!cells.has(col)) cells.set(col, new Map())
    const column = cells.get(col)
    if (!column.has(row)) {
      column.set(row, members.length)
      boxes.push(Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity)
      members.push(0)
    }
    const cell = column.get(row)
    cellOf[i] = cell
    members[cell]++
    if (empty) continue
    const k = 6 * cell
    // the box around the box as it lies: of an axis either end is the lower, whatever the others do
    for (let n = 0; n < 3; n++) {
      let least = matrices[m + 12 + n]
      let most = least
      for (let axis = 0; axis < 3; axis++) {
        const one = matrices[m + 4 * axis + n] * low[axis]
        const other = matrices[m + 4 * axis + n] * high[axis]
        least += one < other ? one : other
        most += one < other ? other : one
      }
      if (least < boxes[k + n]) boxes[k + n] = least
      if (most > boxes[k + 3 + n]) boxes[k + 3 + n] = most
    }
  }
  const source = new Float32Array(count * 16)
  const runs = new Float64Array(STRIDE * members.length)
  const next = new Uint32Array(members.length)
  let end = 0
  for (let c = 0; c < members.length; c++) {
    for (let n = 0; n < 6; n++) runs[STRIDE * c + n] = boxes[6 * c + n]
    runs[STRIDE * c + 9] = -1
    next[c] = runs[STRIDE * c + 6] = end
    runs[STRIDE * c + 7] = end += 16 * members[c]
  }
  // in every cell in the order they came
  for (let i = 0; i < count; i++) {
    const to = next[cellOf[i]]
    next[cellOf[i]] = to + 16
    for (let n = 0; n < 16; n++) source[to + n] = matrices[16 * i + n]
  }
  return { source, runs }
}

/** Gives an instanced mesh the runs that prepareInstances made of its matrices, with their `source` or, of
 * upright things, their `places` (`placesOf`). */
export function usePreparedInstances (mesh, runs) {
  if (!runs) return
  mesh.instanceMatrix.setUsage(THREE.StaticDrawUsage)
  batches.set(mesh.instanceMatrix, batchFrom(runs))
}

/** The same of upright things whose buffer `attribute` holds their places alone, four numbers each. */
export function usePreparedPlaces (attribute, prepared) {
  if (!prepared) return
  const runs = Float64Array.from(prepared.runs)
  for (let i = 0; i < runs.length; i += STRIDE) { runs[i + 6] /= 4; runs[i + 7] /= 4 } // they count matrices
  attribute.setUsage(THREE.StaticDrawUsage)
  batches.set(attribute, batchFrom({ source: prepared.places, runs }))
}

/** The matrices of such a mesh leave the page when they are on the card, and are borrowed when others are
 * chosen (`lend`). Before it is drawn. */
export function lendInstances ({ instanceMatrix: attribute }) {
  const batch = batches.get(attribute)
  if (!batch) return
  Object.assign(batch, { kind: Float32Array, size: attribute.array.length, none: new Float32Array(0) })
  let sent = false
  attribute.onUpload(() => {
    attribute.clearUpdateRanges()
    // nothing is chosen before the mesh is shown
    if (sent) giveBack(attribute.array)
    else free(attribute.array)
    sent = true
    attribute.array = batch.none
  })
}

/** Lets go of what is kept for the next choice, when what needed much of it is shown no more. */
export const dropSpares = () => free(...spares.splice(0))

// Every range below is measured in array components. Keep an immutable CPU
// source and a single GPU buffer. Only selection changes need a new prefix.
// Whether a run throws a shadow that counts: its box in the light's volume, and, of walls, that some
// may face the sun (`shadow.sun`, the way to it). A wall that faces away from it lies behind its own
// house as the light sees it, so the shadow map is the same without it.
const AWAY = -Math.sin(Math.PI / SIDES + 1e-3)
function casts (shadow, runs, i) {
  if (!intersects(shadow.planes, runs, i)) return false
  const side = runs[i + 9]
  if (side < 0 || !shadow.sun) return true
  const way = 2 * Math.PI * (side + 0.5) / SIDES
  return (shadow.sun.x * Math.cos(way) + shadow.sun.z * Math.sin(way)) / Math.hypot(shadow.sun.x, shadow.sun.z) > AWAY
}

function compact (batch, attribute, view, shadow) {
  const { runs } = batch
  if (shadow && batch.split) return compactForBoth(batch, attribute, view, shadow)
  if (batch.shown !== undefined) {
    // what follows lies in another order: all of it is laid anew
    for (let i = 8; i < runs.length; i += STRIDE) runs[i] = 0
    batch.shown = undefined
  }
  let first = runs.length
  for (let i = 0; i < runs.length; i += STRIDE) {
    const keep = seen(view, runs, i) || (shadow !== null && intersects(shadow.planes, runs, i))
    if (keep !== Boolean(runs[i + 8])) {
      runs[i + 8] = Number(keep)
      if (i < first) first = i
    }
  }
  if (first === runs.length) return batch.length
  let length = 0
  for (let i = 0; i < first; i += STRIDE) {
    if (runs[i + 8]) length += runs[i + 7] - runs[i + 6]
  }
  const unchanged = length
  for (let i = first; i < runs.length; i += STRIDE) {
    if (!runs[i + 8]) continue
    const start = i
    while (i + STRIDE < runs.length && runs[i + STRIDE + 8]) i += STRIDE
    length += layRuns(batch, start, i, room(batch, attribute), length)
  }
  return upload(batch, attribute, unchanged, length)
}

// While a shadow map is drawn: first what the eye sees, then what only throws a shadow into it,
// such as the walls that face away from the eye. `batch.shown`: the length of the first.
function compactForBoth (batch, attribute, view, shadow) {
  const { runs } = batch
  let length = 0
  // runs that lie one after another are laid as one
  let from = -1
  let last = -1
  const end = () => {
    if (from >= 0) length += layRuns(batch, from, last, room(batch, attribute), length)
    from = -1
  }
  const lay = i => {
    if (from >= 0 && i !== last + STRIDE) end()
    if (from < 0) from = i
    last = i
  }
  for (let i = 0; i < runs.length; i += STRIDE) {
    runs[i + 8] = Number(seen(view, runs, i))
    if (runs[i + 8]) lay(i)
  }
  end()
  batch.shown = length
  for (let i = 0; i < runs.length; i += STRIDE) if (!runs[i + 8] && casts(shadow, runs, i)) lay(i)
  end()
  return upload(batch, attribute, 0, length)
}

function upload (batch, attribute, unchanged, length) {
  if (length > unchanged) {
    attribute.addUpdateRange(unchanged, length - unchanged)
    attribute.needsUpdate = true
  }
  batch.length = length
  return length
}

const batches = new WeakMap()
const small = new WeakSet() // the buffers of meshes too small to be selected in parts

// The pier matrix attribute is reused after a change to the enabled classes.
// Triangle indices are replaced outright, so their new key handles this.
export function resetInstances (mesh) {
  batches.delete(mesh.instanceMatrix)
  small.delete(mesh.instanceMatrix)
  mesh.instanceMatrix.clearUpdateRanges()
}

export function selectMesh (mesh, view, shadow = null) {
  const instances = mesh.isInstancedMesh
  const geometry = mesh.geometry
  const attribute = attributeOf(mesh)
  if (!attribute) return
  if (attribute === geometry.index) return selectParts(mesh, view, shadow)
  let batch = batches.get(attribute)
  if (!batch) {
    let runs
    if (instances) {
      geometry.computeBoundingBox()
      const { min, max } = geometry.boundingBox
      runs = prepareInstances(attribute.array, [...min.toArray(), ...max.toArray()], mesh.count)
    } else runs = prepared.get(attribute)
    if (!runs) return
    batch = batchFrom(runs)
    if (!instances) {
      const { array } = attribute
      batch.short = array instanceof Uint32Array ? shortened(array, runs.runs) : null
      if (!batch.short) batch.source = array
      // the buffer is made in its whole length
      Object.assign(batch, { kind: array.constructor, size: array.length, none: new array.constructor(0) })
      attribute.array = lend(batch)
      attribute.onUpload(() => {
        // a buffer sent whole, the first time, leaves them: the next one holds only what changes
        attribute.clearUpdateRanges()
        giveBack(attribute.array)
        attribute.array = batch.none
      })
    }
    attribute.setUsage(THREE.StaticDrawUsage)
    batches.set(attribute, batch)
  }
  // the meshes of several looks may draw one buffer
  if (batch.split && !Object.hasOwn(mesh, 'onBeforeShadow')) {
    // the shadow pass takes all that was laid for it, the picture only what the eye sees
    const shown = count => { const now = batches.get(attribute); if (now?.shown !== undefined) geometry.instanceCount = now[count] }
    mesh.onBeforeShadow = () => shown('length')
    mesh.onAfterShadow = () => shown('shown')
  }
  const count = compact(batch, attribute, view, mesh.castShadow ? shadow : null)
  if (instances) mesh.count = count / 16
  else geometry.instanceCount = (batch.shown ?? count) / attribute.itemSize
}

// the page's alone, as all below
const frustum = THREE && new THREE.Frustum()
const projection = THREE && new THREE.Matrix4()

// A selection that changes in every frame of a moving camera is copied and sent to the graphics
// card in every frame. So each mesh is selected for a wider view than the camera's and kept
// until the camera leaves that view; what lies beside the picture is clipped, so the picture is
// the same. The meshes take turns to be selected anew, ahead of time, so that no frame has to
// do them all.
const WIDER = 1.15 // the held view's width and height at a distance, times the camera's
const DEEPER = 1.1 // how far the held view reaches, times the camera's far plane
const TOO_DEEP = 1.25 // and how much nearer that plane may come until the view is too deep for it
const ROOM = 0.06 // how far the eye may move, of its distance to the target
const EARLY = 0.3 // the part of that used up from which a mesh may be selected anew

const clip = THREE && new THREE.Vector3()

/** What the camera sees, as five points: its far corners and the eye. */
export function viewPoints (camera) {
  projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).invert()
  return [...[[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => new THREE.Vector3(x, y, 1).applyMatrix4(projection)), camera.position.clone()]
}

/** A view around the camera's, `distance` metres from its target, with room for it to move. */
export class HeldView {
  constructor (camera, distance) {
    this.eye = camera.position.clone()
    this.ahead = camera.getWorldDirection(new THREE.Vector3())
    this.room = ROOM * distance
    // the camera's own corner, so that any aspect and field of view will do
    clip.set(1, 1, 0.5).applyMatrix4(projection.copy(camera.projectionMatrix).invert())
    const x = Math.abs(clip.x / clip.z)
    const y = Math.abs(clip.y / clip.z)
    // the eye itself lies in the view: its near plane is not the camera's
    const near = Math.min(camera.near, distance / 1000)
    const far = this.far = camera.far
    this.turn = Math.min(...[x, y].map(v => Math.atan(WIDER * v) - Math.atan(v)))
    this.frustum = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4()
      .makePerspective(-WIDER * x * near, WIDER * x * near, WIDER * y * near, -WIDER * y * near, near, DEEPER * far)
      .multiply(camera.matrixWorldInverse))
    for (const plane of this.frustum.planes) plane.constant += this.room
    Object.assign(this.frustum, { eye: this.eye, room: this.room })
  }

  /** Whether all that the camera sees lies in this view, and the view is not too wide or too deep for it. */
  holds (camera, distance, points) {
    if (this.far > TOO_DEEP * camera.far) return false
    if (this.eye.distanceTo(camera.position) > Math.min(this.room, ROOM * distance)) return false
    return points.every(p => this.frustum.containsPoint(p))
  }

  /** How much of the room is used up, from 0. */
  wear (camera) {
    const turned = this.ahead.angleTo(camera.getWorldDirection(clip))
    return Math.max(this.eye.distanceTo(camera.position) / this.room, turned / this.turn)
  }
}

// The meshes of a map in the held views they were selected for (batch.view), the most worn
// one selected anew where none has to be; before it what holds more than is seen since a shadow
// map was drawn, the largest first. Instances, trees for the most part, are selected in every
// frame for just what is seen: they are quick to send, and each one more is a whole tree drawn.
function selectHeld (map, camera, shadow, distance) {
  const points = viewPoints(camera)
  const known = new Map() // held view -> how worn it is, Infinity where it no longer holds
  const wearOf = view => {
    if (!view) return Infinity
    if (!known.has(view)) known.set(view, view.holds(camera, distance, points) ? view.wear(camera) : Infinity)
    return known.get(view)
  }
  let fresh = null
  const select = (mesh, cast) => {
    fresh ??= new HeldView(camera, distance)
    selectMesh(mesh, fresh.frustum, cast)
    const batch = batches.get(attributeOf(mesh))
    // what only a shadow map needed is let go at the mesh's next turn
    if (batch) Object.assign(batch, { view: fresh, spare: Boolean(cast), version: batch.levels?.version })
    else small.add(attributeOf(mesh))
  }
  let next = null
  let most = 0
  for (const mesh of map.group.children) {
    if (!selectable(mesh) || small.has(attributeOf(mesh))) continue
    if (mesh.isInstancedMesh || mesh.geometry.attributes.treeAt) {
      selectMesh(mesh, frustum, shadow)
      continue
    }
    const batch = batches.get(attributeOf(mesh))
    const cast = mesh.castShadow ? shadow : null
    const wear = cast || !batch || batch.levels !== mesh.geometry.userData.levels || batch.version !== batch.levels?.version ? Infinity : wearOf(batch.view)
    if (wear === Infinity) select(mesh, cast)
    else {
      const due = batch.spare ? 1 + batch.length : wear > EARLY ? wear : 0
      if (due > most) {
        most = due
        next = mesh
      }
    }
  }
  if (next && !fresh) select(next, null)
}

const attributeOf = mesh => (mesh.isInstancedMesh ? mesh.instanceMatrix : chosenBy(mesh.geometry))
// A shadow receiver shares the selected ground index and draw range.
const selectable = mesh => mesh.visible && mesh.isMesh && !mesh.material.isShadowMaterial && !mesh.userData.unselected && attributeOf(mesh)

// Only the merged map has identity transforms. The temporary assembly moves
// whole tile groups and renders them using the renderer's normal object tests.
// Returns the camera's frustum. With `distance`, from the camera to its target, the selection is
// held for a wider view (selectHeld).
export function selectView (map, camera, shadow, distance = null) {
  if (!map.group.visible) return
  camera.updateMatrixWorld()
  frustum.setFromProjectionMatrix(projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse))
  if (distance !== null) selectHeld(map, camera, shadow, distance)
  else for (const mesh of map.group.children) if (selectable(mesh)) selectMesh(mesh, frustum, shadow)
  return frustum
}
