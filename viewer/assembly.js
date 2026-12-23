import * as THREE from './vendor/three/three.module.js'

// Only flat assembly parts go here. Water lines and infrastructure share a
// render order but use different materials. At order 100 the opaque solids
// share a material layout, but tree and pier templates use separate batches.
export function batchTiles (parts) {
  const layers = new Map()
  const group = new THREE.Group()
  const moves = []
  for (const part of parts) {
    // the corners of buildings are not in buffers that could be put together: they move themselves
    for (const mesh of part.children.filter(mesh => mesh.userData.blocks && mesh.visible)) {
      group.add(mesh)
      mesh.frustumCulled = false
      moves.push(() => mesh.position.copy(part.position))
    }
    for (const mesh of part.children) {
      if (!mesh.visible || !mesh.geometry.index?.count || mesh.count === 0) continue
      const template = mesh.isInstancedMesh ? mesh.geometry.type : 'surface'
      const { type, color, userData } = mesh.material
      const key = [mesh.renderOrder, template, type, color?.getHex(), userData.effect, userData.detail, userData.paint].join('/')
      if (!layers.has(key)) layers.set(key, [])
      layers.get(key).push({ mesh, position: part.position })
    }
  }
  for (const entries of layers.values()) {
    const first = entries[0].mesh
    const batch = first.isInstancedMesh ? instances(entries, moves) : surfaces(entries, moves)
    batch.renderOrder = first.renderOrder
    // A fixed aggregate sphere becomes stale while tiles move. BatchedMesh
    // still tests the individual parts after applying their current matrices.
    batch.frustumCulled = false
    group.add(batch)
  }
  for (const part of parts) part.clear()
  return { group, update () { for (const move of moves) move() } }
}

function surfaces (entries, moves) {
  let vertices = 0
  let indices = 0
  for (const { mesh } of entries) {
    vertices += mesh.geometry.attributes.position.count
    indices += mesh.geometry.index.count
  }
  const batch = new THREE.BatchedMesh(entries.length, vertices, indices, entries[0].mesh.material)
  batch.sortObjects = batch.material.transparent
  const tiles = entries.map(({ mesh, position }) => ({
    id: batch.addInstance(batch.addGeometry(mesh.geometry)), position
  }))
  const transform = new THREE.Matrix4()
  moves.push(() => {
    for (const { id, position } of tiles) batch.setMatrixAt(id, transform.makeTranslation(position))
  })
  return batch
}

function instances (entries, moves) {
  const first = entries[0].mesh
  const count = entries.reduce((n, item) => n + item.mesh.count, 0)
  const batch = new THREE.InstancedMesh(first.geometry, first.material, count)
  const buffer = batch.instanceMatrix.setUsage(THREE.StreamDrawUsage)
  let start = 0
  const tiles = entries.map(({ mesh, position }) => {
    const range = { start, end: start + mesh.count * 16, position }
    buffer.array.set(mesh.instanceMatrix.array.subarray(0, mesh.count * 16), start)
    start = range.end
    return range
  })
  const base = buffer.array.slice()
  moves.push(() => {
    for (const { start, end, position } of tiles) {
      for (let i = start + 12; i < end; i += 16) {
        buffer.array[i] = base[i] + position.x
        buffer.array[i + 1] = base[i + 1] + position.y
        buffer.array[i + 2] = base[i + 2] + position.z
      }
    }
    buffer.needsUpdate = true
  })
  return batch
}
