import * as THREE from './vendor/three/three.module.js'
import { blockOf, cellAt } from './detail.js'
import { free } from './free.js'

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
const partsOf = count => (count < 3 * 4096 ? null : count >= 3 * 16384 ? 'cells' : 'runs')
const FEWEST_INSTANCES = 64

function meshRuns (positions, index, packed) {
  const parts = partsOf(index.length)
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
  const box = []
  const counts = []
  const starts = []
  const owners = []
  const names = []
  let last = -1
  for (let t = 0; t < count; t++) {
    const [a, b, c] = [3 * index[3 * t], 3 * index[3 * t + 1], 3 * index[3 * t + 2]]
    const cell = cells ? cells[t] : cellAt(grid, (positions[a] + positions[b] + positions[c]) / 3, -(positions[a + 2] + positions[b + 2] + positions[c + 2]) / 3)
    if (cell !== last) {
      last = cell
      if (!boxes.has(cell)) {
        boxes.set(cell, names.length)
        names.push(cell)
        counts.push(0)
        box.push(Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity)
      }
      counts[boxes.get(cell)]++
      owners.push(boxes.get(cell))
      starts.push(3 * t)
    }
    const k = 6 * owners[owners.length - 1]
    for (const p of [a, b, c]) {
      for (let n = 0; n < 3; n++) {
        const v = positions[p + n]
        if (v < box[k + n]) box[k + n] = v
        if (v > box[k + n + 3]) box[k + n + 3] = v
      }
    }
  }
  const runs = new Float64Array(STRIDE * names.length)
  const next = new Uint32Array(names.length)
  let end = 0
  names.forEach((cell, k) => {
    for (let n = 0; n < 6; n++) runs[STRIDE * k + n] = box[6 * k + n]
    next[k] = end
    runs[STRIDE * k + 6] = end
    runs[STRIDE * k + 7] = end += counts[k]
    runs[STRIDE * k + 9] = -2 - blockOf(grid, cell)
  })
  const spans = new Uint32Array(owners.length)
  for (let k = 0; k < owners.length; k++) spans[next[owners[k]]++] = k
  starts.push(index.length)
  return { runs, spans, starts: Uint32Array.from(starts) }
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
  const reach = Math.hypot(runs[i + 3] - runs[i], runs[i + 5] - runs[i + 2]) / 2 + (view.room || 0)
  const far = Math.hypot(dx, dz)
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
  const starts = []
  const owners = [] // the cell of each span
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
  for (let k = 0; k < owners.length; k++) spans[next[owners[k]]++] = k
  starts.push(index.length)
  return { runs, spans, starts: Uint32Array.from(starts) }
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

// Index array -> position array -> the runs made for the two beforehand.
const prepared = new WeakMap()

/** The boxes a geometry was prepared with, those of its runs or the one of all of it, each given to
 * `take` as low x, y, z, high x, y, z. */
export function boxesOf (geometry, take) {
  const batch = prepared.get(chosenBy(geometry)?.array)?.get(placesOf(geometry))
  if (batch) for (let i = 0; i < batch.runs.length; i += STRIDE) take(...batch.runs.subarray(i, i + 6))
  else if (geometry.boundingBox) take(...geometry.boundingBox.min.toArray(), ...geometry.boundingBox.max.toArray())
}

// The buffer a mesh is selected by: matrices, the walls of buildings (blocks.js) or an index.
const chosenBy = geometry => geometry.attributes.wallAt ?? geometry.index
// The places its triangles lie at; buildings have them in a texture, not in an array.
const placesOf = geometry => geometry.userData.places ?? geometry.attributes.position?.array ?? chosenBy(geometry).array

/** Gives a geometry what prepareMesh made of its positions and index. The runs are found by the
 * two arrays, so any other geometry of the same arrays finds them too. */
export function usePrepared (geometry, { sphere, box, batch }) {
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(sphere[0], sphere[1], sphere[2]), sphere[3])
  geometry.boundingBox = new THREE.Box3(new THREE.Vector3(box[0], box[1], box[2]), new THREE.Vector3(box[3], box[4], box[5]))
  if (!batch) return
  const index = chosenBy(geometry).array
  if (!prepared.has(index)) prepared.set(index, new WeakMap())
  prepared.get(index).set(placesOf(geometry), batch)
}

// A batch of its own for one buffer: what a selection changes in it is not shared.
function batchFrom ({ source, runs, spans, starts, split = false }, index = null) {
  const batch = { source: source ?? index, runs: runs.slice(), length: 0, split }
  if (!spans) return batch
  const words = Math.ceil(spans.length / 32)
  return Object.assign(batch, { spans, starts, mask: new Uint32Array(words), offsets: new Uint32Array(words) })
}

// What a selection writes is read once more, when it goes to the graphics card. So the meshes
// have no copy of their own to write to but borrow one until then.
const spares = [] // the largest first
const SPARE_BYTES = 8 * 2 ** 20 // kept beside the largest

function lend (source) {
  const fits = spares.findLastIndex(buffer => buffer.byteLength >= source.byteLength)
  const buffer = fits < 0 ? new ArrayBuffer(source.byteLength) : spares.splice(fits, 1)[0]
  return new source.constructor(buffer, 0, source.length)
}

function giveBack ({ buffer }) {
  spares.push(buffer)
  spares.sort((a, b) => b.byteLength - a.byteLength)
  let sum = 0
  for (let i = 1; i < spares.length; i++) if ((sum += spares[i].byteLength) > SPARE_BYTES) return free(...spares.splice(i))
}

// The array a selection is written to.
function room (batch, attribute) {
  if (batch.none && attribute.array === batch.none) attribute.array = lend(batch.source)
  return attribute.array
}

// Each bit corresponds to one source span. A changed cell flips its own
// disjoint set of bits. Read them in source order, including across words.
function selectIndices (batch, attribute, view, shadow) {
  const { source, runs, spans, starts, mask, offsets } = batch
  let first = spans.length
  for (let i = 0; i < runs.length; i += STRIDE) {
    const keep = seen(view, runs, i, batch.levels, batch.level) || (shadow !== null && intersects(shadow.planes, runs, i))
    if (keep === Boolean(runs[i + 8])) continue
    runs[i + 8] = Number(keep)
    const begin = runs[i + 6]
    const end = runs[i + 7]
    first = Math.min(first, spans[begin])
    for (let j = begin; j < end; j++) {
      const span = spans[j]
      mask[span >>> 5] ^= 1 << (span & 31)
    }
  }
  if (first === spans.length) return batch.length

  // Jump to the first changed word. Only count the earlier bits in that
  // word, as all preceding words already have the right output offsets.
  const wordIndex = first >>> 5
  const preceding = 2 ** (first & 31) - 1
  let length = offsets[wordIndex]
  for (let bits = mask[wordIndex] & preceding; bits; bits &= bits - 1) {
    const k = wordIndex * 32 + 31 - Math.clz32(bits & -bits)
    length += starts[k + 1] - starts[k]
  }
  const unchanged = length
  let output = null
  for (let i = wordIndex; i < mask.length; i++) {
    if (i > wordIndex) offsets[i] = length
    let word = i === wordIndex ? mask[i] & ~preceding : mask[i]
    if (word) output ??= room(batch, attribute)
    while (word) {
      const bit = 31 - Math.clz32(word & -word)
      const k = i * 32 + bit
      const start = starts[k]
      // Copy consecutive spans together, without allocating a typed
      // array view for the short stretches common on city streets.
      const gaps = ~(word >>> bit)
      const count = gaps ? 31 - Math.clz32(gaps & -gaps) : 32
      const end = starts[k + count]
      if (end - start < 64) {
        for (let j = start; j < end; j++) output[length++] = source[j]
      } else {
        output.set(source.subarray(start, end), length)
        length += end - start
      }
      word = bit + count === 32 ? 0 : word & (-1 << (bit + count))
    }
  }
  return upload(batch, attribute, unchanged, length)
}

/**
 * The runs an instanced mesh is selected by, as plain data: { source, runs } from its matrices,
 * sixteen numbers each, and the box of its geometry as prepareMesh gives it; null for a few.
 * Opaque instances can be grouped spatially. Transform the entire template
 * box so a tree crown or a rotated pier crossing the edge is still included.
 */
export function prepareInstances (matrices, box, count = matrices.length / 16) {
  return count < FEWEST_INSTANCES ? null : instanceRuns(matrices, box, count)
}

function instanceRuns (matrices, box, count) {
  const size = 128
  const cells = new Map()
  const boxes = []
  const members = []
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
      members.push([])
    }
    const cell = column.get(row)
    members[cell].push(i)
    if (empty) continue
    const k = 6 * cell
    for (let corner = 0; corner < 8; corner++) {
      const x = corner & 4 ? high[0] : low[0]
      const y = corner & 2 ? high[1] : low[1]
      const z = corner & 1 ? high[2] : low[2]
      const w = 1 / (matrices[m + 3] * x + matrices[m + 7] * y + matrices[m + 11] * z + matrices[m + 15])
      for (let n = 0; n < 3; n++) {
        const v = (matrices[m + n] * x + matrices[m + 4 + n] * y + matrices[m + 8 + n] * z + matrices[m + 12 + n]) * w
        boxes[k + n] = Math.min(boxes[k + n], v)
        boxes[k + 3 + n] = Math.max(boxes[k + 3 + n], v)
      }
    }
  }
  const source = new Float32Array(count * 16)
  const runs = new Float64Array(STRIDE * members.length)
  let end = 0
  members.forEach((list, c) => {
    for (let n = 0; n < 6; n++) runs[STRIDE * c + n] = boxes[6 * c + n]
    runs[STRIDE * c + 6] = end
    runs[STRIDE * c + 9] = -1
    for (const i of list) {
      for (let n = 0; n < 16; n++) source[end + n] = matrices[16 * i + n]
      end += 16
    }
    runs[STRIDE * c + 7] = end
  })
  return { source, runs }
}

/** Gives an instanced mesh the runs that prepareInstances made of its matrices. */
export function usePreparedInstances (mesh, runs) {
  if (!runs) return
  mesh.instanceMatrix.setUsage(THREE.StreamDrawUsage)
  batches.set(mesh.instanceMatrix, batchFrom(runs))
}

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
  const { source, runs } = batch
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
    const start = runs[i + 6]
    while (i + STRIDE < runs.length && runs[i + STRIDE + 8]) i += STRIDE
    const end = runs[i + 7]
    room(batch, attribute).set(source.subarray(start, end), length)
    length += end - start
  }
  return upload(batch, attribute, unchanged, length)
}

// While a shadow map is drawn: first what the eye sees, then what only throws a shadow into it,
// such as the walls that face away from the eye. `batch.shown`: the length of the first.
function compactForBoth (batch, attribute, view, shadow) {
  const { source, runs } = batch
  let length = 0
  const lay = i => {
    room(batch, attribute).set(source.subarray(runs[i + 6], runs[i + 7]), length)
    length += runs[i + 7] - runs[i + 6]
  }
  for (let i = 0; i < runs.length; i += STRIDE) {
    runs[i + 8] = Number(seen(view, runs, i))
    if (runs[i + 8]) lay(i)
  }
  batch.shown = length
  for (let i = 0; i < runs.length; i += STRIDE) if (!runs[i + 8] && casts(shadow, runs, i)) lay(i)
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

/** Lets go of what a geometry has on the graphics card. It may be drawn again: what it is
 * selected from is kept. */
/** All the triangles of a geometry, whatever of them is selected now. */
export function wholeIndex (geometry) {
  const attribute = chosenBy(geometry)
  return batches.get(attribute)?.source ?? attribute.array
}

export function unselect (geometry) {
  const attribute = chosenBy(geometry)
  const batch = batches.get(attribute)
  if (batch) {
    if (attribute.array !== batch.none) giveBack(attribute.array)
    attribute.array = batch.source
    attribute.clearUpdateRanges()
    batches.delete(attribute)
  }
  geometry.dispose()
}

export function selectMesh (mesh, view, shadow = null) {
  const instances = mesh.isInstancedMesh
  const geometry = mesh.geometry
  const attribute = attributeOf(mesh)
  if (!attribute) return
  // how many numbers of the buffer are drawn
  const draw = count => { if (geometry.attributes.wallAt) geometry.instanceCount = count; else geometry.setDrawRange(0, count) }
  let batch = batches.get(attribute)
  if (!batch) {
    let runs
    if (instances) {
      geometry.computeBoundingBox()
      const { min, max } = geometry.boundingBox
      runs = prepareInstances(attribute.array, [...min.toArray(), ...max.toArray()], mesh.count)
    } else {
      const positions = placesOf(geometry)
      const { grid, cells } = geometry.userData
      runs = prepared.get(attribute.array)?.get(positions) ?? (grid ? cellRuns(positions, attribute.array, grid, cells) : meshRuns(positions, attribute.array, Boolean(mesh.userData.packed)))
    }
    if (!runs) {
      if (!instances) geometry.setDrawRange(0, Infinity)
      return
    }
    batch = batchFrom(runs, instances ? null : attribute.array)
    if (!instances) {
      // the buffer is made in its whole length
      batch.none = new batch.source.constructor(0)
      attribute.array = lend(batch.source)
      attribute.onUpload(() => {
        // a buffer sent whole, the first time, leaves them: the next one holds only what changes
        attribute.clearUpdateRanges()
        giveBack(attribute.array)
        attribute.array = batch.none
      })
    }
    attribute.setUsage(THREE.StreamDrawUsage)
    batches.set(attribute, batch)
  }
  // the meshes of several looks may draw one buffer
  if (batch.split && !Object.hasOwn(mesh, 'onBeforeShadow')) {
    // the shadow pass takes all that was laid for it, the picture only what the eye sees
    const shown = count => { const now = batches.get(attribute); if (now?.shown !== undefined) draw(now[count]) }
    mesh.onBeforeShadow = () => shown('length')
    mesh.onAfterShadow = () => shown('shown')
  }
  batch.levels = geometry.userData.levels
  batch.level = geometry.userData.level
  const select = batch.mask ? selectIndices : compact
  const count = select(batch, attribute, view, mesh.castShadow ? shadow : null)
  if (instances) mesh.count = count / 16
  else draw(batch.shown ?? count)
}

const frustum = new THREE.Frustum()
const projection = new THREE.Matrix4()

// A selection that changes in every frame of a moving camera is copied and sent to the graphics
// card in every frame. So each mesh is selected for a wider view than the camera's and kept
// until the camera leaves that view; what lies beside the picture is clipped, so the picture is
// the same. The meshes take turns to be selected anew, ahead of time, so that no frame has to
// do them all.
const WIDER = 1.15 // the held view's width and height at a distance, times the camera's
const ROOM = 0.06 // how far the eye may move, of its distance to the target
const EARLY = 0.3 // the part of that used up from which a mesh may be selected anew

const clip = new THREE.Vector3()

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
    const { far } = camera
    this.turn = Math.min(...[x, y].map(v => Math.atan(WIDER * v) - Math.atan(v)))
    this.frustum = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4()
      .makePerspective(-WIDER * x * near, WIDER * x * near, WIDER * y * near, -WIDER * y * near, near, 2 * far)
      .multiply(camera.matrixWorldInverse))
    for (const plane of this.frustum.planes) plane.constant += this.room
    Object.assign(this.frustum, { eye: this.eye, room: this.room })
  }

  /** Whether all that the camera sees lies in this view, and the view is not too wide for it. */
  holds (camera, distance, points) {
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
    if (mesh.isInstancedMesh) {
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
