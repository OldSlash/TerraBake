import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from './vendor/three/three.module.js'
import { combineParts, leaveOut, partsOf, layMatrices, lendInstances, placesOf, prepareInstances, prepareMesh, resetInstances, selectMesh, selectView, usePrepared, usePreparedInstances, usePreparedPlaces } from './visibility.js'
import { CityLighting } from './lighting.js'
import { batchTiles } from './assembly.js'

const box = (low, high) => new THREE.Frustum().setFromProjectionMatrix(
  new THREE.Matrix4().makeOrthographic(low, high, 10, -10, -10, 10)
)
const attr = data => new THREE.BufferAttribute(data, 1)
// the part of its index a geometry is drawn by
const drawnOf = geometry => {
  const { array } = geometry.index
  const parts = partsOf(geometry)
  if (!parts) return array
  const out = parts.flatMap(([from, count]) => [...array.subarray(from, from + count)])
  assert.equal(geometry.drawRange.count, out.length)
  return Uint32Array.from(out)
}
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
  const gl = { framebufferTexture2D () {}, deleteTexture () {} }
  const light = new CityLighting(new THREE.Scene(), { shadowMap: {}, capabilities: { maxTextureSize: 2048 }, initRenderTarget () {}, getContext: () => gl, properties: { get: () => ({}) }, state: { bindFramebuffer () {} } })
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(6000, 6000))
  light.attach({ group: new THREE.Group(), solids: [mesh], grounds: [ground] }, true)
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
  assert.deepEqual(partsOf(g), [[0, 3 * 2048], [2 * 3 * 2048, 3 * 2048]])
  assert.deepEqual(data.index, source)
  const parts = partsOf(g)
  selectMesh(mesh, box(-4, 6))
  assert.deepEqual(partsOf(g), parts)
  selectMesh(mesh, box(100, 112))
  assert.equal(g.drawRange.count, 0)
  selectMesh(mesh, box(-5, 310))
  assert.deepEqual(drawnOf(g), source)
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

test('ranges with little out of sight between them are drawn as one, but not over what another level draws', () => {
  const near = combineParts([part(0, 2048), part(300, 256), part(2, 2048), part(300, 2048)])
  const mesh = new THREE.Mesh(geometry(near))
  selectMesh(mesh, box(-1, 5))
  assert.deepEqual(partsOf(mesh.geometry), [[0, 3 * (2048 + 256 + 2048)]])
})

test('classes that are off are left out of whatever is selected, and come back', () => {
  for (const n of [10, 5000, 20000]) {
    const data = field(n)
    const cls = Uint16Array.from({ length: n }, (_, t) => t % 7)
    const mesh = meshOf(data)
    const seen = () => { selectMesh(mesh, tall(300, 700)); return [...drawnOf(mesh.geometry)] }
    const all = seen()
    leaveOut(mesh.geometry, cls, new Set([2, 3]))
    assert.deepEqual(seen(), all.filter(v => ![2, 3].includes(cls[Math.floor(v / 3)])))
    leaveOut(mesh.geometry, cls, new Set())
    assert.deepEqual(seen(), all)
  }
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

test('spatial selection preserves order across mask words, partial updates and shadow changes', () => {
  const xs = Array.from({ length: 131 }, (_, i) => i * 640)
  // Revisit cells in reverse order. The last word is only partly filled.
  const order = xs.concat(xs.slice(0, -1).reverse())
  const parts = order.map((x, i) => part(x, 65 + i % 7))
  const data = combineParts(parts)
  const mesh = new THREE.Mesh(geometry(data))
  mesh.castShadow = true
  mesh.userData.packed = data
  const window = ([a, b]) => box(640 * a - 2, 640 * b + 2)
  function check (visible, shadow = null) {
    selectMesh(mesh, window(visible), shadow && window(shadow))
    const drawn = drawnOf(mesh.geometry)
    // all that is wanted, in its order; between them may lie short stretches out of sight
    let n = 0
    for (let i = 0; i < order.length; i++) {
      const x = order[i] / 640
      if (!(visible[0] <= x && x <= visible[1]) && !(shadow && shadow[0] <= x && x <= shadow[1])) continue
      while (n < drawn.length && drawn[n] !== 3 * i) n++
      for (let j = 0; j < parts[i].index.length; j++) assert.equal(drawn[n++], 3 * i + j % 3)
    }
    if (visible[1] < 0 && !shadow) assert.equal(drawn.length, 0)
  }
  check([0, 130])
  check([0, 30])
  check([0, 31])
  check([0, 32])
  check([0, 64])
  check([0, 64], [95, 128])
  check([33, 90], [3, 41])
  check([33, 90])
  check([33, 90])
  check([-2, -1])
  check([130, 130])
  check([0, 130])
  assert.deepEqual(drawnOf(mesh.geometry), data.index)
})

test('the bounds of a spatial cell include distant second and third vertices', () => {
  const data = part(-1200, 16384)
  data.positions[3] = 420
  data.positions[6] = -2400
  const mesh = new THREE.Mesh(geometry(data))
  for (const x of [419, -2399]) {
    selectMesh(mesh, box(x, x + 1))
    assert.equal(mesh.geometry.drawRange.count, data.index.length)
  }
  selectMesh(mesh, box(421, 450))
  assert.equal(mesh.geometry.drawRange.count, 0)
  mesh.geometry.setIndex(attr(new Uint32Array([0, 1, 2])))
  selectMesh(mesh, box(0, 1))
  assert.equal(mesh.geometry.drawRange.count, Infinity)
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

test('a held view: a small move changes nothing, a larger one is due in turns, no visible part is ever missing', () => {
  const strip = (x0, order) => {
    const positions = []
    const n = 16384
    for (let k = 0; k < n; k++) { const x = x0 + (k % 1024) * 8 - 4096; const z = Math.floor(k / 1024) * 40; positions.push(x, 0, -z, x + 4, 0, -z, x, 0, -z - 4) }
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
    geometry.setIndex(new THREE.BufferAttribute(Uint32Array.from({ length: 3 * n }, (_, k) => k), 1))
    const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial())
    mesh.renderOrder = order
    return mesh
  }
  const map = { group: new THREE.Group().add(strip(0, 1), strip(2, 2)) }
  const camera = new THREE.PerspectiveCamera(40, 1.5, 1, 20000)
  const look = (x, turn) => {
    camera.position.set(x, 300, 600)
    camera.lookAt(x + 670 * Math.sin(turn), 0, 600 - 670 * Math.cos(turn))
    return selectView(map, camera, null, 670)
  }
  const versions = () => map.group.children.map(m => JSON.stringify(partsOf(m.geometry)))
  const point = new THREE.Vector3()
  const complete = () => {
    const tight = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse))
    for (const { geometry } of map.group.children) {
      const drawn = new Set(drawnOf(geometry))
      const { position } = geometry.attributes
      for (let k = 0; k < position.count; k += 3) if (tight.containsPoint(point.fromBufferAttribute(position, k))) assert.ok(drawn.has(k), `vertex ${k} is seen and not drawn`)
    }
  }
  look(0, 0)
  const first = versions()
  look(10, 0.005)
  assert.deepEqual(versions(), first)
  let changed = 0
  for (let k = 0; k <= 40; k++) {
    const before = versions()
    look(10 * k, 0.012 * k)
    complete()
    changed = Math.max(changed, versions().filter((v, i) => v !== before[i]).length)
  }
  assert.equal(changed, 1, 'the meshes take turns')
  look(-3000, 1)
  complete()
})

// `n` triangles from one side of a field two kilometres wide to the other
function field (n) {
  const positions = new Float32Array(9 * n)
  for (let k = 0; k < n; k++) positions.set([0, 0, 0, 9, 1, 0, 0, 2, 9].map((v, c) => v + [Math.floor(2000 * k / n), k % 5, k * 11 % 1700][c % 3]), 9 * k)
  return { positions, index: Uint32Array.from({ length: 3 * n }, (_, i) => i) }
}
const meshOf = data => {
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.BufferAttribute(data.positions, 3))
  g.setIndex(attr(data.index))
  return new THREE.Mesh(g, new THREE.MeshBasicMaterial())
}
const drawn = mesh => drawnOf(mesh.geometry)
const tall = (low, high) => new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().makeOrthographic(low, high, 100, -100, -5000, 5000))

test('a prepared mesh has the volumes three.js gives and is selected like any other', () => {
  for (const n of [10, 5000, 20000]) {
    const data = field(n)
    const ready = structuredClone(prepareMesh(data))
    assert.equal(ready.batch === null, n < 4096)
    const [plain, one, two] = [0, 1, 2].map(() => meshOf(data))
    plain.geometry.computeBoundingBox()
    plain.geometry.computeBoundingSphere()
    for (const mesh of [one, two]) {
      usePrepared(mesh.geometry, ready)
      assert.deepEqual(mesh.geometry.boundingBox, plain.geometry.boundingBox)
      assert.deepEqual(mesh.geometry.boundingSphere, plain.geometry.boundingSphere)
    }
    if (n < 4096) continue
    // two meshes of one source are selected each on its own
    for (const mesh of [plain, one]) selectMesh(mesh, tall(300, 700))
    selectMesh(two, tall(0, 100))
    const kept = drawn(one)
    assert.ok(kept.length > 0 && kept.length < 3 * n)
    assert.deepEqual(kept, drawn(plain))
    assert.notDeepEqual(drawn(two), kept)
    assert.deepEqual(data.index, field(n).index)
  }
})

test('upright things say all by four numbers, and their matrices are held only until they are sent', () => {
  const [plain, lent] = [grove(), grove()]
  const { min, max } = new THREE.Box3().setFromBufferAttribute(lent.geometry.attributes.position)
  const { source, runs } = prepareInstances(lent.instanceMatrix.array.slice(), [...min.toArray(), ...max.toArray()])
  const places = placesOf(source)
  assert.equal(places.length, source.length / 4)
  const back = new Float32Array(source.length).fill(7)
  assert.equal(layMatrices(places, back), source.length)
  assert.deepEqual(back, source)
  usePreparedInstances(lent, { places, runs })
  lendInstances(lent)
  const { instanceMatrix } = lent
  // as three.js does when it has sent them
  const sent = () => { const all = instanceMatrix.array.slice(0, 16 * lent.count); instanceMatrix.onUploadCallback(); return all }
  sent()
  assert.equal(instanceMatrix.array.length, 0)
  for (const [from, to] of [[799, 801], [-10, 900], [-10, 0]]) {
    for (const mesh of [plain, lent]) selectMesh(mesh, box(from, to))
    assert.equal(lent.count, plain.count)
    // the last choice is the beginning of the one before: nothing is sent, nothing borrowed
    assert.equal(instanceMatrix.array.length > 0, from !== -10 || to !== 0)
    const ranges = instanceMatrix.updateRanges.map(range => ({ ...range }))
    const all = instanceMatrix.array
    for (const { start, count } of ranges) assert.deepEqual(all.slice(start, start + count), plain.instanceMatrix.array.slice(start, start + count))
    if (all.length) sent()
    assert.equal(instanceMatrix.array.length, 0)
  }
})

test('trees whose buffer holds their places alone are chosen as those with matrices', () => {
  const plain = grove()
  const { min, max } = new THREE.Box3().setFromBufferAttribute(plain.geometry.attributes.position)
  const { source, runs } = prepareInstances(plain.instanceMatrix.array.slice(), [...min.toArray(), ...max.toArray()])
  const places = placesOf(source)
  const geometry = new THREE.InstancedBufferGeometry().copy(plain.geometry)
  const treeAt = new THREE.InstancedBufferAttribute(places.slice(), 4)
  geometry.setAttribute('treeAt', treeAt)
  usePreparedPlaces(treeAt, { places, runs })
  const mesh = new THREE.Mesh(geometry)
  for (const [from, to] of [[799, 801], [-10, 900], [100, 300]]) {
    for (const one of [plain, mesh]) selectMesh(one, box(from, to))
    assert.equal(geometry.instanceCount, plain.count)
    assert.deepEqual(treeAt.array.slice(0, 4 * plain.count), placesOf(plain.instanceMatrix.array.slice(0, 16 * plain.count)))
  }
})

test('prepared instances are selected like any other, and a reset lets go of them', () => {
  const [plain, ready] = [grove(), grove()]
  const { min, max } = new THREE.Box3().setFromBufferAttribute(ready.geometry.attributes.position)
  const box6 = [...min.toArray(), ...max.toArray()]
  assert.equal(prepareInstances(ready.instanceMatrix.array.slice(0, 16 * 9), box6), null)
  usePreparedInstances(ready, prepareInstances(ready.instanceMatrix.array.slice(), box6))
  for (const mesh of [plain, ready]) selectMesh(mesh, box(799, 801))
  assert.equal(ready.count, 64)
  assert.deepEqual(ready.instanceMatrix.array, plain.instanceMatrix.array)
  resetInstances(ready)
  ready.count = 3
  selectMesh(ready, box(-1, 1))
  assert.equal(ready.count, 3)
})

test('of two levels of a ground every place is drawn once, whatever blocks are in which', async () => {
  const { Ground } = await import('./drape.js')
  const { measureBlocks, withSkirts } = await import('./prepare.js')
  const { Levels, blockGrid } = await import('./detail.js')
  const { prepareMesh, usePrepared, selectMesh } = await import('./visibility.js')
  const side = 257
  const heights = Int32Array.from({ length: side * side }, (_, k) => Math.round(80 * Math.sin(k % side / 9) + 60 * Math.cos(Math.floor(k / side) / 7)))
  const terrain = { header: { cell_m: 5, height_unit_m: 0.1, first_point: [0, 0], anchor_cells: [], anchor_heights: [], anchor_sources: [] }, heights, sources: new Uint8Array(side * side), pointsX: side, pointsY: side }
  const full = new Ground(terrain, 5)
  const far = new Ground(terrain, 10)
  full.blocks = far.blocks = blockGrid(full)
  const levels = new Levels(full.blocks)
  levels.measure(measureBlocks(full, far, full.blocks))
  const meshes = [[full, null], [far, far]].map(([ground, simpler], level) => {
    const mesh = withSkirts(ground.mesh(), ground, full, simpler)
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.BufferAttribute(mesh.positions, 3))
    geometry.setIndex(new THREE.BufferAttribute(mesh.index, 1))
    usePrepared(geometry, prepareMesh({ positions: mesh.positions, index: mesh.index, grid: full.blocks, cells: mesh.cells }))
    Object.assign(geometry.userData, { levels, level })
    return new THREE.Mesh(geometry)
  })
  assert.ok(meshes[0].geometry.index.count > full.mesh().index.length) // there are skirts
  for (const pattern of [() => 0, () => 1, b => b % 2, b => Number(b % 5 < 2)]) {
    levels.far.forEach((_, b) => { levels.far[b] = pattern(b) })
    let area = 0
    for (const { geometry } of meshes.map(mesh => { selectMesh(mesh, { planes: [] }); return mesh })) {
      const p = geometry.attributes.position.array
      const index = drawnOf(geometry)
      for (let i = 0; i < index.length; i += 3) {
        const [a, b, c] = [0, 1, 2].map(k => 3 * index[i + k])
        area += Math.abs((p[b] - p[a]) * (p[c + 2] - p[a + 2]) - (p[c] - p[a]) * (p[b + 2] - p[a + 2])) / 2
      }
    }
    assert.ok(Math.abs(area - 1280 * 1280) < 1, String(area))
  }
})
