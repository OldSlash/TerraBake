import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from './vendor/three/three.module.js'
import { combineParts, resetInstances, selectMesh, selectView } from './visibility.js'
import { CityLighting } from './lighting.js'
import { batchTiles } from './assembly.js'

const box = (low, high) => new THREE.Frustum().setFromProjectionMatrix(
  new THREE.Matrix4().makeOrthographic(low, high, 10, -10, -10, 10)
)
const attr = data => new THREE.BufferAttribute(data, 1)
const matrix = new THREE.Matrix4()

function grove () {
  const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(6, 8, 1), new THREE.MeshBasicMaterial(), 128)
  mesh.frustumCulled = false
  for (let i = 0; i < mesh.count; i++) mesh.setMatrixAt(i, matrix.makeTranslation(i % 2 ? 800 : -5, i, 0))
  return mesh
}

test('instances use transformed bounds and return after a pan without repeated uploads', () => {
  const mesh = grove()
  selectMesh(mesh, box(-3, 2))
  assert.equal(mesh.count, 64)
  const version = mesh.instanceMatrix.version
  selectMesh(mesh, box(-2, 2))
  assert.equal(mesh.instanceMatrix.version, version)
  selectMesh(mesh, box(350, 440))
  assert.equal(mesh.count, 0)
  selectMesh(mesh, box(799, 801))
  assert.equal(mesh.count, 64)
  mesh.getMatrixAt(0, matrix)
  assert.equal(matrix.elements[12], 800)
  selectMesh(mesh, box(-1000, 1000))
  assert.equal(mesh.count, 128)
})

test('a shadow refresh keeps offscreen trees without pinning them on later frames', () => {
  const mesh = grove()
  mesh.castShadow = true
  selectMesh(mesh, box(-10, 0), box(795, 805))
  assert.equal(mesh.count, 128)
  selectMesh(mesh, box(-10, 0))
  assert.equal(mesh.count, 64)
  const light = new CityLighting(new THREE.Scene(), { shadowMap: {}, capabilities: { maxTextureSize: 2048 } })
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(6000, 6000))
  light.attach({ group: new THREE.Group(), solids: [mesh], ground }, true)
  light.update(new THREE.Vector3(3000, 0, 0), 1000)
  assert.ok(light.refreshFrustum().containsPoint(new THREE.Vector3(3000, 0, 0)))
  light.renderer.shadowMap.needsUpdate = false
  assert.equal(light.refreshFrustum(), null)
  light.detach()
})

test('class changes invalidate the reused pier buffer including zero and small counts', () => {
  const mesh = grove()
  selectMesh(mesh, box(-12, 0))
  mesh.count = 0
  resetInstances(mesh)
  selectMesh(mesh, box(-1000, 1000))
  assert.equal(mesh.count, 0)
  for (const count of [3, 70]) {
    for (let i = 0; i < count; i++) mesh.setMatrixAt(i, matrix.makeTranslation(230, 0, 0))
    mesh.count = count
    resetInstances(mesh)
    selectMesh(mesh, box(229, 231))
    assert.equal(mesh.count, count)
    mesh.getMatrixAt(count - 1, matrix)
    assert.equal(matrix.elements[12], 230)
  }
})

function part (x, n = 1) {
  const index = new Uint32Array(3 * n)
  for (let i = 0; i < index.length; i++) index[i] = i % 3
  return { positions: new Float32Array([x, 0, 0, x + 1, 0, 0, x, 1, 0]), colours: new Uint8Array(9).fill(128), index }
}

function geometry (data) {
  return new THREE.BufferGeometry().setIndex(attr(data.index))
    .setAttribute('position', new THREE.BufferAttribute(data.positions, 3))
}

test('batching rebases each index without filling gaps or altering coordinates', () => {
  const data = combineParts([part(-1), part(0), part(20)])
  assert.equal(data.triangles, 3)
  assert.deepEqual([...data.index], [0, 1, 2, 3, 4, 5, 6, 7, 8])
  assert.deepEqual(data.positions.slice(3, 6), data.positions.slice(9, 12))
  assert.deepEqual(data.positions.slice(18), part(20).positions)
  assert.equal(data.colours.length, data.positions.length)
})

test('selected triangle runs retain order, source data, and can be replaced', () => {
  const data = combineParts([part(0, 2048), part(300, 2048), part(2, 2048)])
  const source = data.index.slice()
  const mesh = new THREE.Mesh(geometry(data))
  const g = mesh.geometry
  selectMesh(mesh, box(-5, 5))
  assert.equal(g.drawRange.count, 3 * 4096)
  assert.equal(g.index.array[3 * 2048], 6)
  assert.deepEqual(data.index, source)
  const version = g.index.version
  selectMesh(mesh, box(-4, 6))
  assert.equal(g.index.version, version)
  selectMesh(mesh, box(100, 112))
  assert.equal(g.drawRange.count, 0)
  selectMesh(mesh, box(-5, 310))
  assert.deepEqual(g.index.array, source)
  g.setIndex(attr(new Uint32Array([3, 4, 5])))
  selectMesh(mesh, box(299, 307))
  assert.equal(g.drawRange.count, Infinity)
  assert.deepEqual([...g.index.array], [3, 4, 5])
})

test('camera matrices update before selection, hidden assembly map remains untouched', () => {
  const mesh = grove()
  const map = { group: new THREE.Group().add(mesh) }
  const camera = new THREE.PerspectiveCamera(45, 1, 1, 200)
  camera.position.set(-5, 0, 100)
  selectView(map, camera, null)
  assert.equal(mesh.count, 64)
  camera.position.x = 300
  map.group.visible = false
  selectView(map, camera, null)
  assert.equal(mesh.count, 64)
  map.group.visible = true
  selectView(map, camera, null)
  assert.equal(mesh.count, 0)
})

test('a changed index selection preserves the existing prefix on the GPU', () => {
  const data = combineParts([part(0, 2048), part(300, 2048), part(2, 2048)])
  const mesh = new THREE.Mesh(geometry(data))
  const index = mesh.geometry.index
  selectMesh(mesh, box(-1, 310))
  index.clearUpdateRanges()
  selectMesh(mesh, box(-1, 5))
  assert.deepEqual(index.updateRanges, [{ start: 6144, count: 6144 }])
  assert.equal(index.array[6144], 6)
  index.clearUpdateRanges()
  selectMesh(mesh, box(-1, 1))
  assert.deepEqual(index.updateRanges, [])
  assert.equal(mesh.geometry.drawRange.count, 6144)
  selectMesh(mesh, box(-1, 310))
  assert.deepEqual(index.updateRanges, [{ start: 6144, count: 12288 }])
  assert.deepEqual(index.array, data.index)
})

test('water lines and infrastructure at the same order keep separate materials', () => {
  const parts = [0, 1].map(i => {
    const wet = new THREE.Mesh(geometry(part(i)), new THREE.MeshBasicMaterial())
    wet.material.userData.effect = 'water'
    const dry = new THREE.Mesh(geometry(part(i + 2)), new THREE.MeshBasicMaterial())
    dry.renderOrder = wet.renderOrder = 3.5
    return new THREE.Group().add(wet, dry)
  })
  const { group } = batchTiles(parts)
  assert.deepEqual(group.children.map(m => m.material.userData.effect), ['water', undefined])
  assert.deepEqual(group.children.map(m => m.instanceCount), [2, 2])
})

test('moving tiles share draws, preserve independent translations and skip hidden layers', () => {
  const parts = [0, 1].map(i => {
    const group = new THREE.Group()
    const hidden = new THREE.Mesh(geometry(part(10)))
    hidden.visible = false
    const trees = grove()
    trees.renderOrder = 100
    group.add(new THREE.Mesh(geometry(part(i))), hidden, trees)
    group.position.x = 10 * i
    return group
  })
  const batch = batchTiles(parts)
  assert.equal(batch.group.children.length, 2)
  const [ground, trees] = batch.group.children
  assert.equal(ground.instanceCount, 2)
  assert.equal(trees.count, 256)
  for (const x of [12, 80, 0]) {
    parts[1].position.x = x
    batch.update()
    ground.getMatrixAt(1, matrix)
    assert.equal(matrix.elements[12], x)
    trees.getMatrixAt(128, matrix)
    assert.equal(matrix.elements[12], x - 5)
    trees.getMatrixAt(0, matrix)
    assert.equal(matrix.elements[12], -5)
  }
})
