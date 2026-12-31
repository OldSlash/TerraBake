import test from 'node:test'
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { isGlb, openSource } from './source.js'
import { Ground } from './drape.js'
import { parseParams } from './params.js'
import * as THREE from './vendor/three/three.module.js'
import './tools/words.mjs'

// the page's import map
registerHooks({ resolve: (name, context, next) => next(name === 'three' ? new URL('./vendor/three/three.module.js', import.meta.url).href : name, context) })
const { cameraOf, drawn, entryOf, glbJson, groundAt, layersOf, styleOf } = await import('./glb.js')
const { GLTFLoader } = await import('./vendor/three/loaders/GLTFLoader.js')

const system = { projection: 'transverse-mercator', ellipsoid: 'WGS84', latitude_of_origin: 42.355, longitude_of_origin: -71.07, scale_factor: 1, false_easting: 0, false_northing: 0 }
const entry = { area: 'boston', system, origin_m: [100, 200], extent_m: [-900, -800, 1100, 1200], terrain: true }
const views = { boston: { views: { overview: { cam: { lon: -71.07, lat: 42.355, distance: 9000, heading: 315, tilt: 45 } }, near: { cam: { lon: -71.07, lat: 42.355, distance: 300, heading: 0, tilt: 50 } } } } }

/** A GLB of squares { name, unlit, y, features, at }, each 100 m wide around the origin, `y` metres high there
 * and `rise` higher a metre further east; `at`: the places [x, y, z] of its copies, each a node of its own. */
function madeGlb (squares, extras = { terrabake: entry }) {
  const places = squares.flatMap(({ y, rise = 0 }) => [[-50, 50], [50, 50], [50, -50], [-50, -50]].flatMap(([x, z]) => [x, y + rise * x, z]))
  const floats = new Uint8Array(Float32Array.from(places).buffer)
  const index = new Uint8Array(Uint16Array.of(0, 1, 2, 0, 2, 3).buffer)
  const copies = squares.flatMap(({ at = [] }, mesh) => at.map(translation => ({ mesh, translation })))
  const childrenOf = k => copies.flatMap(({ mesh }, n) => (mesh === k ? [squares.length + n] : []))
  const json = {
    asset: { version: '2.0', extras },
    extensionsUsed: ['KHR_materials_unlit'],
    scene: 0,
    scenes: [{ nodes: squares.map((_, k) => k) }],
    nodes: [...squares.map(({ name, features, at }, k) => ({ name, ...(at ? { children: childrenOf(k), translation: [0, 5, 0] } : { mesh: k }), extras: { features } })), ...copies],
    meshes: squares.map((_, k) => ({ primitives: [{ attributes: { POSITION: k }, indices: squares.length, material: k }] })),
    materials: squares.map(({ unlit }) => ({ doubleSided: true, pbrMetallicRoughness: { baseColorFactor: [0.5, 0.25, 0.125, 1], metallicFactor: 0 }, ...(unlit && { extensions: { KHR_materials_unlit: {} } }) })),
    accessors: [
      ...squares.map(({ y, rise = 0 }, k) => ({ bufferView: 0, byteOffset: 48 * k, componentType: 5126, count: 4, type: 'VEC3', min: [-50, y - 50 * rise, -50], max: [50, y + 50 * rise, 50] })),
      { bufferView: 1, componentType: 5123, count: 6, type: 'SCALAR' }
    ],
    bufferViews: [{ buffer: 0, byteLength: floats.length }, { buffer: 0, byteOffset: floats.length, byteLength: index.length }],
    buffers: [{ byteLength: floats.length + index.length }]
  }
  const text = new TextEncoder().encode(JSON.stringify(json).padEnd(Math.ceil(JSON.stringify(json).length / 4) * 4))
  const bytes = new Uint8Array(28 + text.length + floats.length + index.length)
  const view = new DataView(bytes.buffer)
  ;[0x46546C67, 2, bytes.length, text.length, 0x4E4F534A].forEach((v, k) => view.setUint32(4 * k, v, true))
  bytes.set(text, 20)
  view.setUint32(20 + text.length, floats.length + index.length, true)
  view.setUint32(24 + text.length, 0x004E4942, true)
  bytes.set(floats, 28 + text.length)
  bytes.set(index, 28 + text.length + floats.length)
  return bytes.buffer
}
const map = madeGlb([
  { name: 'ground', unlit: true, y: 3 },
  { name: 'green_areas', unlit: true, y: 7, features: 12 },
  { name: 'buildings', y: 30, features: 5 },
  { name: 'trees', y: 40, features: 2 }
])

test('a GLB is told from a city file by its first four bytes, named or dropped', async () => {
  assert.equal(isGlb(map), true)
  assert.equal(isGlb(new TextEncoder().encode('PAR1....').buffer), false)
  assert.equal(isGlb(new ArrayBuffer(3)), false)
  assert.deepEqual(await openSource(parseParams(''), { name: 'a.glb', buffer: map }), { glb: true, name: 'a.glb', bytes: map })
  globalThis.early = { '/a': Promise.resolve(new Response(map)) }
  const source = await openSource(parseParams('?file=/a'))
  assert.equal(source.glb, true)
  assert.equal(source.bytes.byteLength, map.byteLength)
})

test('a GLB that is cut off or no GLB of version 2 is refused in words', () => {
  assert.equal(entryOf(glbJson(map)).area, 'boston')
  assert.equal(entryOf(glbJson(madeGlb([{ name: 'a', y: 0 }], undefined))).area, 'boston')
  assert.equal(entryOf(glbJson(madeGlb([{ name: 'a', y: 0 }], {}))), null)
  assert.throws(() => glbJson(map.slice(0, map.byteLength / 2)), /cannot be read: it is cut off, \d+ of its \d+ bytes/)
  assert.throws(() => glbJson(map.slice(0, 16)), /cut off/)
  const old = map.slice()
  new DataView(old).setUint32(4, 1, true)
  assert.throws(() => glbJson(old), /version 1/)
  const long = map.slice()
  new DataView(long).setUint32(12, 1e9, true)
  assert.throws(() => glbJson(long), /longer than the file/)
})

test('the address says which layers are drawn', () => {
  const of = (search, names = ['ground', 'buildings', 'green_areas', 'trees', 'template_trees']) => names.filter(name => drawn(name, parseParams(search))).join()
  assert.equal(of(''), 'ground,buildings,green_areas,trees,template_trees')
  assert.equal(of('?trees=0'), 'ground,buildings,green_areas')
  assert.equal(of('?layers=buildings'), 'ground,buildings')
  assert.equal(of('?layers=green'), 'ground,green_areas,template_trees')
  assert.equal(of('?hide=trees'), 'ground,buildings,green_areas,template_trees')
})

test('the camera is that of the named view, of the address, of the overview, or shows the whole map', () => {
  const near = cameraOf(entry, parseParams('?view=near'), views)
  assert.ok(Math.abs(near.x + 100) < 1e-6 && Math.abs(near.y + 200) < 1e-6)
  assert.equal(near.distance, 300)
  assert.equal(cameraOf(entry, parseParams('?cam=-71.07,42.355,77,0,10'), views).distance, 77)
  assert.equal(cameraOf(entry, parseParams(''), views).distance, 9000)
  const whole = cameraOf({ ...entry, area: null }, parseParams(''), views)
  assert.deepEqual([whole.x, whole.y], [0, 0])
  assert.throws(() => cameraOf(entry, parseParams('?view=nowhere'), views), /"nowhere" was not found/)
})

test('a layer that stands is taken away, one of the ground is painted as bare ground', async () => {
  const { scene } = await new GLTFLoader().parseAsync(map, '')
  scene.updateMatrixWorld(true)
  const layers = layersOf(scene, true)
  assert.deepEqual([...layers].map(([name, { features }]) => [name, features]), [['ground', null], ['green_areas', 12], ['buildings', 5], ['trees', 2]])
  const [green, house] = ['green_areas', 'buildings'].map(name => layers.get(name).meshes[0])
  assert.ok(green.material.isMeshBasicMaterial && green.material.polygonOffset)
  assert.ok(house.material.isMeshLambertMaterial && house.material.flatShading)
  assert.ok(Math.abs(house.material.color.r - 0.5) < 1e-6)
  const own = green.material
  for (const name of ['green_areas', 'buildings']) layers.get(name).show(false)
  assert.equal(house.visible, false)
  assert.equal(green.visible, true)
  assert.notEqual(green.material, own)
  layers.get('green_areas').show(true)
  assert.equal(green.material, own)
})

test('what stands many times is drawn at once, each where its node puts it', async () => {
  const { scene } = await new GLTFLoader().parseAsync(madeGlb([{ name: 'trees', y: 0, features: 3, at: [[100, 1, 0], [200, 2, 0], [300, 3, 0]] }]), '')
  scene.updateMatrixWorld(true)
  const { meshes: [trees, ...others], show } = layersOf(scene, false).get('trees')
  assert.deepEqual([others.length, trees.count], [0, 3])
  scene.updateMatrixWorld(true)
  const second = new THREE.Matrix4()
  trees.getMatrixAt(1, second)
  assert.deepEqual(new THREE.Vector3().setFromMatrixPosition(second.premultiply(trees.matrixWorld)).toArray(), [200, 7, 0])
  show(false)
  assert.equal(trees.visible, false)
})

test('the ground under the camera is that of the mesh, also under a road or over a trench', () => {
  const [nx, ny, step] = [11, 9, 20]
  const h = Float32Array.from({ length: nx * ny }, (_, k) => 50 + 9 * Math.sin(3 * k) + k)
  const ground = Ground.of({ nx, ny, step, x0: -100, y0: -80, h })
  const map = { origin_m: [500, 600], extent_m: [400, 520, 600, 680] }
  // the mesh of drape.js, cut in the middle of every half but where `open` says so
  const layers = open => {
    const places = []
    const put = (...points) => { if (!open(points)) places.push(...points.flatMap(([x, y]) => [x, ground.heightAt(x, y), -y])) }
    for (let j = 0; j < ny - 1; j++) {
      for (let i = 0; i < nx - 1; i++) {
        const [w, s, e, n] = [i * step - 100, j * step - 80, (i + 1) * step - 100, (j + 1) * step - 80]
        for (const [a, b, c] of [[[w, s], [e, s], [e, n]], [[w, s], [e, n], [w, n]]]) {
          const m = [(b[0] + c[0]) / 2, (b[1] + c[1]) / 2]
          put(a, b, m)
          put(a, m, c)
        }
      }
    }
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.BufferAttribute(Float32Array.from(places), 3))
    geometry.setIndex([...places.keys()].slice(0, places.length / 3))
    const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial())
    Object.assign(mesh.userData, { own: mesh.material, lies: true })
    const road = new THREE.Mesh(new THREE.BoxGeometry(50, 1, 50), mesh.material)
    road.position.y = 99
    Object.assign(road.userData, { own: mesh.material, lies: true })
    road.updateMatrixWorld()
    return new Map([['ground', { meshes: [mesh] }], ['segments', { meshes: [road] }]])
  }
  const same = (of, x, y) => {
    const [got, want] = [groundAt(of, map, x, y), ground.heightAt(x, y)]
    assert.ok(Math.abs(got - want) < 1e-3, `${got} at ${x}, ${y}, not ${want}`)
  }
  const whole = layers(() => false)
  const cut = layers(points => points.every(([x, y]) => x > -2 && x < 22 && y > -2 && y < 22))
  for (const [x, y] of [[3, 11], [-37.5, -8], [40, 60], [20, 20], [-99, 79], [104, -83]]) same(whole, x, y)
  for (const [x, y] of [[3, 1], [12, 17], [19.9, 0.1], [-60, 5]]) same(cut, x, y)
  assert.equal(groundAt(new Map(), map, 0, 0), 0)
})

test('the shapes of a file with a look keep its materials', async () => {
  assert.equal(styleOf({ style: 'model' }), 'model')
  for (const entry of [null, {}, { style: 'plain' }, { style: 'toString' }]) assert.equal(styleOf(entry), null)
  const [ground, house] = [{ ground: true }, {}].map(userData => Object.assign(new THREE.MeshStandardMaterial(), { userData }))
  const scene = new THREE.Group()
  for (const [name, material] of [['land_use', ground], ['buildings', house]]) {
    const node = Object.assign(new THREE.Group(), { name })
    scene.add(node.add(new THREE.Mesh(new THREE.BufferGeometry(), material)))
  }
  const layers = layersOf(scene, true, 'natural')
  const [[lying], [standing]] = ['land_use', 'buildings'].map(name => layers.get(name).meshes)
  assert.equal(lying.material, ground)
  assert.equal(standing.material, house)
  for (const layer of layers.values()) layer.show(false)
  assert.notEqual(lying.material, ground) // bare ground in its place
  assert.ok(lying.visible)
  assert.ok(!standing.visible)
  for (const layer of layers.values()) layer.show(true)
  assert.equal(lying.material, ground)
  assert.ok(standing.visible)
})
