import * as THREE from './vendor/three/three.module.js'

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
const STRIDE = 9
function writeRun (runs, i, box, start, end) {
  box.min.toArray(runs, i)
  box.max.toArray(runs, i + 3)
  runs[i + 6] = start
  runs[i + 7] = end
}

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

// Keep triangles in their original order. Ground layers depend on it for
// overlaps, including the class ordering of level roads. Use the bounds of
// actual vertices, never just the cell of the centre of a polygon.
function triangleRuns (geometry, span) {
  const index = geometry.index.array
  const position = geometry.attributes.position
  const point = new THREE.Vector3()
  const runs = new Float64Array(STRIDE * Math.ceil(index.length / span))
  const box = new THREE.Box3()
  for (let start = 0; start < index.length; start += span) {
    const end = Math.min(start + span, index.length)
    box.makeEmpty()
    for (let i = start; i < end; i++) {
      box.expandByPoint(point.fromBufferAttribute(position, index[i]))
    }
    writeRun(runs, STRIDE * (start / span), box, start, end)
  }
  return { source: index, runs }
}

// Opaque instances can be grouped spatially. Transform the entire template
// box so a tree crown or a rotated pier crossing the edge is still included.
function instanceRuns (mesh) {
  const cells = new Map()
  const matrix = new THREE.Matrix4()
  const bounds = new THREE.Box3()
  mesh.geometry.computeBoundingBox()
  for (let i = 0; i < mesh.count; i++) {
    mesh.getMatrixAt(i, matrix)
    const x = Math.floor(matrix.elements[12] / 128)
    const z = Math.floor(matrix.elements[14] / 128)
    const key = x + ',' + z
    let cell = cells.get(key)
    if (!cell) {
      cell = { box: new THREE.Box3(), members: [] }
      cells.set(key, cell)
    }
    cell.box.union(bounds.copy(mesh.geometry.boundingBox).applyMatrix4(matrix))
    cell.members.push(i)
  }
  const source = new Float32Array(mesh.count * 16)
  const runs = new Float64Array(STRIDE * cells.size)
  let cursor = 0
  let end = 0
  for (const { box, members } of cells.values()) {
    const start = end
    for (const i of members) {
      mesh.getMatrixAt(i, matrix)
      matrix.toArray(source, end)
      end += 16
    }
    writeRun(runs, cursor, box, start, end)
    cursor += STRIDE
  }
  return { source, runs }
}

// Every range below is measured in array components. Keep an immutable CPU
// source and a single GPU buffer. Only selection changes need a new prefix.
function compact (batch, attribute, view, shadow) {
  const { source, runs } = batch
  let first = runs.length
  for (let i = 0; i < runs.length; i += STRIDE) {
    const keep = intersects(view.planes, runs, i) || (shadow !== null && intersects(shadow.planes, runs, i))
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
    attribute.array.set(source.subarray(start, end), length)
    length += end - start
  }
  if (length > unchanged) {
    attribute.addUpdateRange(unchanged, length - unchanged)
    attribute.needsUpdate = true
  }
  batch.length = length
  return length
}

const batches = new WeakMap()

// The pier matrix attribute is reused after a change to the enabled classes.
// Triangle indices are replaced outright, so their new key handles this.
export function resetInstances (mesh) {
  batches.delete(mesh.instanceMatrix)
  mesh.instanceMatrix.clearUpdateRanges()
}

export function selectMesh (mesh, view, shadow = null) {
  const instances = mesh.isInstancedMesh
  const geometry = mesh.geometry
  const attribute = instances ? mesh.instanceMatrix : geometry.index
  if (!attribute) return
  let batch = batches.get(attribute)
  if (!batch) {
    if (instances ? mesh.count < 64 : attribute.count < 3 * 4096) {
      if (!instances) geometry.setDrawRange(0, Infinity)
      return
    }
    batch = instances ? instanceRuns(mesh) : triangleRuns(geometry, mesh.userData.packed ? 3 * 64 : 3 * 256)
    batch.length = 0
    if (!instances) attribute.array = new batch.source.constructor(batch.source.length)
    attribute.setUsage(THREE.StreamDrawUsage)
    batches.set(attribute, batch)
  }
  const count = compact(batch, attribute, view, mesh.castShadow ? shadow : null)
  if (instances) mesh.count = count / 16
  else geometry.setDrawRange(0, count)
}

const frustum = new THREE.Frustum()
const projection = new THREE.Matrix4()

// Only the merged map has identity transforms. The temporary assembly moves
// whole tile groups and renders them using the renderer's normal object tests.
export function selectView (map, camera, shadow) {
  if (!map.group.visible) return
  camera.updateMatrixWorld()
  frustum.setFromProjectionMatrix(projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse))
  for (const mesh of map.group.children) {
    // A shadow receiver shares the selected ground index and draw range.
    if (!mesh.visible || !mesh.isMesh || mesh.material.isShadowMaterial) continue
    selectMesh(mesh, frustum, shadow)
  }
}
