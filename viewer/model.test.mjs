// Tests of the "model" look (raster.js, model-paint.js, model-trees.js, model.js and what the
// geometry modules do for it): node --test "viewer/**/*.test.mjs"
import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from './vendor/three/three.module.js'
import { Bits, Raster, Squares, blur, shoreAt, shoreField, softCover, tidy, SHORE_LAND, SHORE_STEPS, SHORE_WATER } from './raster.js'
import { linear, modelHouses, paintTable, repaint, PARK, LAND, ROADS } from './model-paint.js'
import { CELL_M, CONIFER, LEADER, TreeField, crownCells, crownShapes, forestCrowns, crownsOf, forestShare, swell } from './model-trees.js'
import { SUN, ModelLighting, ModelLook, haze, hazeAll, modelRange, rockPixels, terrainPixels } from './model.js'
import { crownPart, isMountain, joinCrowns, kerbEdges, modelLand, modelRoadWidth, plinthData, shoreEdges, waterFor } from './model-fields.js'
import { CUTS, modelRoofs } from './model-buildings.js'
import { parseParams, toolDefault, ParamError } from './params.js'
import { buildingGeometry } from './mesh.js'
import { corners } from './blocks-corners.mjs'
import { EDGE_STEPS, PointReader, blockMeshes, cityOf, joinBlocks, joinRoofs } from './blocks.js'
import { batchTiles } from './assembly.js'
import { PARK_COLOUR } from './green.js'
import { LAND_USE_COLOURS } from './landuse.js'
import { LAND_USE_KINDS, ROAD_CLASSES } from './reader.js'
import { segmentStyle, bridgeTint, halfWidth } from './segments.js'

// a polygon layer: features of parts of [x, y] points
function polygons (features, columns = {}) {
  const x = []
  const y = []
  const vertexOffsets = [0]
  const partOffsets = [0]
  for (const parts of features) {
    for (const part of parts) {
      for (const [px, py] of part) { x.push(px); y.push(py) }
      vertexOffsets.push(x.length)
    }
    partOffsets.push(vertexOffsets.length - 1)
  }
  return { featureCount: features.length, x: Int32Array.from(x), y: Int32Array.from(y), vertexOffsets, partOffsets, columns }
}
const square = (x0, y0, x1, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]
const flatSurface = (nx, ny, step, height) => {
  const h = new Float32Array(nx * ny)
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) h[j * nx + i] = height(i, j)
  return { nx, ny, step, h }
}

test('a polygon covers the cells whose centres it holds, and leaves its hole', () => {
  const r = new Raster([0, 0, 10, 10], 1)
  const covered = new Set()
  const layer = polygons([[square(10, 10, 80, 80), square(30, 30, 50, 50)]])
  r.scan(layer, 0, 0.1, (a, b) => { for (let k = a; k < b; k++) covered.add(k) })
  assert.equal(covered.size, 49 - 4)
  assert.ok(covered.has(r.at(1.5, 1.5)) && covered.has(r.at(7.5, 7.5)))
  assert.ok(!covered.has(r.at(3.5, 3.5)) && !covered.has(r.at(8.5, 8.5)))
})

test('neighbours that share an edge cover each cell once; what lies outside is cut', () => {
  const r = new Raster([0, 0, 8, 8], 1)
  const times = new Uint8Array(r.length)
  const layer = polygons([[square(-50, -50, 35, 200)], [square(35, -50, 200, 200)]])
  for (let f = 0; f < 2; f++) r.scan(layer, f, 0.1, (a, b) => { for (let k = a; k < b; k++) times[k]++ })
  assert.ok(times.every(n => n === 1))
  assert.equal(r.at(-0.1, 4), -1)
  assert.equal(r.at(4, 8), -1)
})

test('a grid larger than its limit takes larger cells', () => {
  const r = new Raster([0, 0, 10000, 5000], 1, 1000)
  assert.deepEqual([r.cell, r.w, r.h], [10, 1000, 500])
})

test('the cells near a line come with their distance', () => {
  const r = new Raster([0, 0, 100, 20], 1)
  const least = new Map()
  r.near(10, 10, 90, 10, 3, (k, d) => least.set(k, Math.min(d, least.get(k) ?? Infinity)))
  assert.equal(least.get(r.at(50, 12.5)), 2.5)
  assert.equal(least.get(r.at(50, 13.5)), undefined)
  assert.ok(Math.abs(least.get(r.at(8.5, 10.5)) - Math.hypot(1.5, 0.5)) < 1e-9)
})

test('a blur keeps the sum of a field away from its edges and is even', () => {
  const field = new Float32Array(441)
  field[10 * 21 + 10] = 100
  blur(field, 21, 21, 2, 2)
  assert.ok(Math.abs(field.reduce((a, b) => a + b) - 100) < 1e-3)
  assert.ok(Math.abs(field[10 * 21 + 7] - field[10 * 21 + 13]) < 1e-6)
  assert.ok(field[10 * 21 + 10] > field[10 * 21 + 12])
})

test('the shore field: metres out on the water, none between touching waters or at the cut', () => {
  const extent = [0, 0, 200, 200]
  const r = new Raster(extent, 2.5)
  // two water areas that touch at x = 100 and reach the north, south and east cuts
  const shore = shoreField(polygons([[square(500, 0, 1000, 2000)], [square(1000, 0, 2000, 2000)]]), 0.1, r, extent)
  const { wet } = shore
  const metres = (x, y) => shoreAt(shore, r.at(x, y)) / SHORE_STEPS - SHORE_LAND
  assert.equal(wet[r.at(60, 100)], 1)
  assert.equal(wet[r.at(40, 100)], 0)
  assert.ok(Math.abs(metres(71.25, 101) - 21.25) < 0.3)
  assert.ok(Math.abs(metres(43.75, 101) + 6.25) < 0.3)
  assert.equal(metres(20, 100), -SHORE_LAND)
  // beside the common edge and beside the cut the first shore is the one at x = 50
  assert.ok(metres(98.75, 101) > 45)
  assert.equal(metres(198, 100), SHORE_WATER)
})

test('the palette: linear bytes, every road and land use has a colour of its own', () => {
  assert.deepEqual(linear('#ffffff'), [255, 255, 255])
  assert.deepEqual(linear('#000000'), [0, 0, 0])
  assert.deepEqual(linear('#808080'), [55, 55, 55])
  const table = paintTable()
  const key = c => (c[0] << 16) | (c[1] << 8) | c[2]
  for (const [name, c] of Object.entries(LAND_USE_COLOURS)) {
    assert.ok(LAND[name], `land use ${name}`)
    assert.ok(table.has(key(c)), `land use ${name}`)
  }
  for (const code of Object.keys(ROAD_CLASSES)) {
    const { name, colour } = segmentStyle(1, Number(code))
    assert.ok(ROADS[name], `road ${name}`)
    assert.ok(table.has(key(colour)) && table.has(key(bridgeTint(colour))), `road ${name}`)
  }
})

test('repainting takes known colours from the table and leaves the others', () => {
  const data = { colours: Uint8Array.from([...PARK_COLOUR, 1, 2, 3, ...PARK_COLOUR]) }
  repaint(data, paintTable())
  assert.deepEqual([...data.colours], [...linear(PARK), 1, 2, 3, ...linear(PARK)])
})

test('the shader is told of every house of the look: whole tables, a width for every cut', () => {
  const { house, lists, bays, key } = modelHouses()
  assert.equal(key, 'model')
  assert.deepEqual(bays, CUTS.map(cut => cut.bay))
  assert.ok(!/undefined|NaN/.test(house))
  assert.ok(/uvec2 houseLook\(ivec2 at, uint height, uint flags\)/.test(house))
  // a table holds as many colours as it says, each of three bytes
  let tables = 0
  for (const [, name, count] of house.matchAll(/uniform vec3 (\w+)\[(\d+)\];/g)) {
    assert.equal(lists[name].length, 3 * count)
    assert.ok(lists[name].every(v => v >= 0 && v <= 255))
    tables++
  }
  assert.equal(tables, 4)
  // the boards of a use lie one after another in theirs
  const uses = Array.from({ length: lists.uses.length / 2 }, (_, k) => lists.uses.slice(2 * k, 2 * k + 2))
  assert.equal(uses.length, 16)
  uses.reduce((next, [from, count]) => { assert.equal(from, next); return from + count }, 0)
  assert.equal(uses[1][1], 0, 'housing has none')
  assert.ok([2, 3, 4, 5, 6, 7].every(kind => uses[kind][1] > 0))
})

test('squares tell what lies beside something, and what beside nothing', () => {
  const s = new Squares([0, 0, 1000, 1000])
  s.add([100, 100, 120, 110])
  assert.ok(s.beside([90, 90, 95, 95]) && s.beside([220, 100, 230, 110], 70))
  assert.ok(!s.beside([400, 400, 900, 900]) && !s.beside([220, 100, 230, 110], 5))
  assert.deepEqual(Squares.box({ x: [0, 50, 20], y: [10, 0, 90] }, 0, 3, 0.1), [0, 0, 5, 9])
})

test('a soft cover: whole inside, a half on a straight edge, corners cut, the map edge no outline', () => {
  const w = 60
  const mask = new Uint8Array(w * w)
  for (let j = 0; j < 30; j++) mask.fill(1, j * w, j * w + 30)
  const before = mask.slice()
  const c = softCover(mask, w, w, 2, 6)
  assert.deepEqual(mask, before)
  assert.equal(c[0], 255)
  assert.equal(c[10 * w + 10], 255)
  assert.equal(c[50 * w + 50], 0)
  assert.ok(Math.abs((c[5 * w + 29] + c[5 * w + 30]) / 2 - 127.5) < 2)
  assert.ok(c[29 * w + 29] < 110)
})

test('the forest thins out toward rock and the tree line, and has none far above it', () => {
  assert.ok(forestShare(-0.1, 1500) >= 1)
  assert.ok(forestShare(-0.1, 2200) < 0.6 && forestShare(-0.1, 2200) > 0.4)
  assert.equal(forestShare(0.05, 1500), 0.12)
  assert.equal(forestShare(0.2, 1500), 0)
  assert.ok(forestShare(0.2, 2700) <= 0)
})

test('small patches of a field go to what surrounds them, large ones and their edges stay', () => {
  const w = 20
  const f = new Float32Array(w * w).fill(-1)
  for (let j = 2; j < 12; j++) for (let i = 2; i < 12; i++) f[j * w + i] = 1
  f[6 * w + 6] = -1
  f[16 * w + 16] = f[16 * w + 17] = 1
  tidy(f, w, w, 0, 10, 5, 0.5)
  assert.equal(f[6 * w + 6], 0.5)
  assert.deepEqual([f[16 * w + 16], f[16 * w + 17]], [-0.5, -0.5])
  assert.equal(f.filter(v => v > 0).length, 100)
  assert.equal(f[0], -1)
})

test('the swell is smooth, the same everywhere and between 0 and 1', () => {
  for (let k = 0; k < 500; k++) {
    const v = swell(k * 0.37 - 90, k * 0.11 - 20)
    assert.ok(v >= 0 && v <= 1)
    assert.ok(Math.abs(swell(k * 0.37 - 90 + 0.01, k * 0.11 - 20) - v) < 0.02)
  }
})

test('conifers take the share asked for', () => {
  const share = part => {
    const list = forestCrowns([0, 0, 1500, 1500], 0.1, 100, [0, 0], () => true, () => 0, () => part)
    let n = 0
    for (let k = 3; k < list.length; k += 4) if (list[k] >= CONIFER) n++
    return n / (list.length / 4)
  }
  assert.equal(share(0), 0)
  assert.equal(share(1), 1)
  assert.ok(share(0.2) < 0.15)
  assert.ok(share(0.62) > 0.6 && share(0.62) < 0.9)
})

test('forest crowns stand where they may, the same whatever part of the map is loaded', () => {
  const at = (extent, origin) => {
    const list = forestCrowns(extent, 0.1, 100, origin, () => true, () => 5)
    const out = new Set()
    for (let k = 0; k < list.length; k += 4) out.add([Math.round(list[k] * 10 + origin[0]), Math.round(-list[k + 2] * 10 + origin[1]), list[k + 3]].join())
    return out
  }
  const whole = at([0, 0, 400, 400], [0, 0])
  const part = at([0, 0, 200, 200], [1000, 1000])
  assert.ok(whole.size > 1000)
  assert.ok([...part].filter(t => whole.has(t)).length > part.size * 0.95)
  const none = forestCrowns([0, 0, 400, 400], 0.1, 100, [0, 0], x => x < 0, () => 0)
  assert.equal(none.length, 0)
})

test('mapped trees stand where they are set', () => {
  const list = crownsOf({ places: [30, 40, 10, 20], seeds: [5, 6] }, [1], () => 7)
  assert.equal(list.length, 4)
  assert.deepEqual([...list.subarray(0, 3)], [10, 7, -20])
  assert.ok(list[3] < 0, 'a mapped tree never stands for others')
})

test('cells hold every tree once, the leaders and the mapped trees first', () => {
  const forest = forestCrowns([0, 0, 600, 600], 0.1, 100, [0, 0], () => true, () => 0)
  const mapped = crownsOf({ places: [10, 20], seeds: [5] }, [0], () => 0)
  const { trees, cells } = crownCells([forest, mapped])
  assert.equal(trees.length, forest.length + mapped.length)
  assert.equal(cells.reduce((n, c) => n + c.end - c.start, 0), trees.length)
  const leads = w => w < 0 || w - Math.floor(w) < LEADER
  for (const { start, lead, end, box } of cells) {
    for (let k = start; k < end; k += 4) {
      assert.equal(leads(trees[k + 3]), k < lead)
      for (let q = 0; q < 3; q++) assert.ok(box[q] <= trees[k + q] - 10 && box[q + 3] >= trees[k + q] + 16)
    }
  }
  assert.ok(cells.length >= (600 / CELL_M) ** 2)
})

test('a field makes room for the trees it draws, and draws them as one that has room for all', () => {
  const cells = crownCells([forestCrowns([-100, -100, 5000, 100], 0.1, 60, [0, 0], () => true, () => 0)])
  const of = shapes => new TreeField(cells, () => ({ draw: new THREE.MeshBasicMaterial(), depth: new THREE.MeshBasicMaterial() }), { near: 400, lead: [900, 1500], end: 3000 }, shapes)
  const [all, some] = [of(null), of(crownShapes(8))]
  const every = { intersectsBox: () => true }
  for (const x of [-50, 2500, 4900]) {
    const camera = new THREE.PerspectiveCamera(60, 1, 1, 20000)
    camera.position.set(x, 50, 0)
    for (const field of [all, some]) field.select(camera, every, null)
    some.meshes.forEach(({ geometry }, n) => {
      const other = all.meshes[n].geometry
      assert.equal(geometry.instanceCount, other.instanceCount)
      const [mine, whole] = [geometry, other].map(g => g.attributes.tree.array.slice(0, 4 * g.instanceCount))
      assert.deepEqual(mine, whole)
      assert.ok(geometry.attributes.tree.array.length <= cells.trees.length)
    })
  }
  assert.equal(some.bytes, some.meshes.reduce((n, { geometry }) => n + geometry.attributes.tree.array.byteLength, 0))
})

test('near cells take the fuller crown, far ones their leaders, none lies beyond the reach', () => {
  const forest = forestCrowns([-100, -100, 5000, 100], 0.1, 100, [0, 0], () => true, () => 0)
  const field = new TreeField(crownCells([forest]), () => ({ draw: new THREE.MeshBasicMaterial(), depth: new THREE.MeshBasicMaterial() }), { near: 400, lead: [900, 1500], end: 3000 })
  const camera = new THREE.PerspectiveCamera(60, 1, 1, 20000)
  camera.position.set(-50, 50, 0)
  camera.lookAt(1000, 0, 0)
  camera.updateMatrixWorld()
  const seen = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse))
  field.select(camera, seen, null)
  const [near, far] = field.meshes.map(mesh => mesh.geometry)
  assert.ok(near.instanceCount > 0 && far.instanceCount > 0)
  assert.equal(near.instanceCount + far.instanceCount, field.count)
  for (const [geometry, low, high] of [[near, 0, 400 + 2 * CELL_M], [far, 400 - CELL_M, 3000 + 2 * CELL_M]]) {
    const { array } = geometry.attributes.tree
    for (let k = 0; k < geometry.instanceCount * 4; k += 4) {
      const d = Math.hypot(array[k] + 50, array[k + 2])
      assert.ok(d >= low && d <= high, `${d} m`)
      if (d > 1500 + 2 * CELL_M) assert.ok(array[k + 3] - Math.floor(array[k + 3]) < LEADER)
    }
  }
  const version = far.attributes.tree.version
  field.select(camera, seen, null)
  assert.equal(far.attributes.tree.version, version, 'a still camera uploads nothing')
})

test('where crowns change their shape both stand there, and neither is missing', () => {
  const list = Float32Array.from(Array.from({ length: 200 }, (_, k) => [10 * k, 0, 0, 64.5]).flat())
  const field = new TreeField(crownCells([list]), () => ({ draw: new THREE.MeshBasicMaterial(), depth: new THREE.MeshBasicMaterial() }), { near: 440, cross: 100, lead: [1100, 1900], end: 6500 })
  const camera = new THREE.PerspectiveCamera(60, 1, 1, 20000)
  camera.position.set(-1, 30, 0)
  field.select(camera, { intersectsBox: () => true }, null)
  const [near, far] = field.meshes.map(({ geometry }) => new Set(Array.from({ length: geometry.instanceCount }, (_, k) => geometry.attributes.tree.array[4 * k])))
  for (let x = 0; x < 2000; x += 10) {
    const gone = Math.hypot(x + 1, 30)
    if (gone < 440) assert.ok(near.has(x), `near at ${x}`)
    if (gone > 340) assert.ok(far.has(x), `far at ${x}`)
  }
  assert.ok(!far.has(0) && !near.has(1500))
})

test('the crowns are closed around: every edge of the far crown but its open foot is shared', () => {
  const field = new TreeField(crownCells([]), () => ({ draw: null, depth: null }), { near: 1, lead: [2, 3], end: 4 })
  const p = field.meshes[1].geometry.attributes.position.array
  const edges = new Map()
  const name = k => [0, 1, 2].map(n => p[3 * k + n].toFixed(4)).join()
  for (let k = 0; k < p.length / 3; k += 3) {
    for (const [a, b] of [[k, k + 1], [k + 1, k + 2], [k + 2, k]]) {
      const id = [name(a), name(b)].sort().join('|')
      edges.set(id, (edges.get(id) || 0) + 1)
    }
  }
  assert.equal([...edges.values()].filter(n => n === 1).length, 5)
  assert.ok([...edges.values()].every(n => n <= 2))
})

test('level ground lies open to the sun; behind a ridge there is shadow', () => {
  const level = terrainPixels(flatSurface(20, 20, 20, () => 100))
  assert.deepEqual([...level.subarray(840, 844)], [128, 128, 255, 128])
  // a wall 200 m high across the map; the sun stands in the south-west
  const ridge = terrainPixels(flatSurface(60, 60, 20, i => (i === 30 ? 200 : 0)))
  const sun = i => ridge[4 * (30 * 60 + i) + 2]
  assert.ok(SUN.x < 0 && SUN.z > 0)
  assert.equal(sun(20), 255)
  assert.equal(sun(35), 0)
  assert.equal(sun(55), 255)
})

test('rock: a steep slope is, level ground is not, the high slope sooner than the low', () => {
  const middle = (slope, base = 1950) => rockPixels(flatSurface(80, 80, 20, i => base + (i - 40) * 20 * slope))[40 * 80 + 40]
  assert.ok(middle(0) < 128)
  assert.ok(middle(1.2) > 128)
  assert.ok(middle(0.86, 2500) > 128 && middle(0.86, 1400) < 128)
})

test('the bounds of bare rock move up with the climb of the land', () => {
  const middle = climb => rockPixels(flatSurface(80, 80, 20, i => 2500 + (i - 40) * 20 * 0.86), climb)[40 * 80 + 40]
  assert.ok(middle(0) > 128 && middle(1270) < 128)
})

test('a cliff too small to be a shape of its own stays green', () => {
  const cliff = n => rockPixels(flatSurface(120, 120, 20, (i, j) => 1950 + (Math.abs(j - 60) < n ? Math.max(0, Math.min(n, i - 60)) * 30 : 0)))
  assert.ok(cliff(3).every(v => v <= 128))
  assert.ok(cliff(30).some(v => v > 128))
})

test('the reach of the shadow goes in steps and holds while the view hardly moves', () => {
  assert.equal(modelRange(100), 320)
  const r = modelRange(1000)
  assert.ok(r >= 1600 && r <= 1600 * 2 ** 0.25 + 1)
  assert.equal(modelRange(950, r), r)
  assert.ok(modelRange(5000, r) > r)
  assert.ok(modelRange(200, r) < r)
})

test('?style=model turns the view tools on, each still off by its own parameter', () => {
  const p = parseParams('?style=model')
  assert.deepEqual([p.style, p.shadows, p.relief, p.water, p.trees, p.treeStep], ['model', true, true, true, true, 8])
  assert.equal(parseParams('?style=model&shadows=0').shadows, false)
  assert.equal(toolDefault(null, 'shadows'), false)
  assert.equal(toolDefault('model', 'shadows'), true)
  assert.equal(toolDefault(null, 'trees'), true)
  assert.throws(() => parseParams('?style=other'), ParamError)
  assert.throws(() => parseParams('?style=constructor'), ParamError)
})

const block = (rings, columns = {}) => Object.assign(polygons([rings], columns), { roles: rings.map((_, k) => (k ? 1 : 0)) })
const triangle = ({ positions }, index, k) => [0, 1, 2].map(n => { const v = index[3 * k + n]; return [positions[3 * v], -positions[3 * v + 2]] })
const areaOf = ([a, b, c]) => Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])) / 2

test('a roof of many corners: its corners are points of the shapes, each as far from the edges as it says', () => {
  const small = [[[0, 0], [300, 0], [300, 100], [100, 100], [100, 300], [0, 300]], [[30, 30], [30, 60], [60, 60], [60, 30]]]
  const large = [small[0].map(p => p.map(v => 3 * v)), small[1].map(p => p.map(v => 3 * v))]
  for (const [rings, area] of [[small, 491], [large, 9 * 491]]) {
    const layer = block(rings, { height_dm: [80] })
    const stands = { bases: [50], lifts: [7] }
    const city = buildingGeometry(layer, [0], 0.1, stands)
    const roofs = modelRoofs(layer, [0], 0.1, stands)
    const data = corners(city, roofs)
    assert.equal(data.triangles, city.triangles)
    assert.equal(roofs.count, city.points.length)
    const index = data.index.subarray(6 * city.walls.length)
    const all = Array.from({ length: index.length / 3 }, (_, k) => triangle(data, index, k))
    assert.ok(Math.abs(all.reduce((sum, t) => sum + areaOf(t), 0) - area) < 0.01)
    // every corner lies at the height of the roof
    for (const v of index) assert.ok(Math.abs(data.positions[3 * v + 1] - 58.7) < 1e-4)
    // the ways from the lines of the outline's edges, inwards
    const edges = rings.flatMap(ring => ring.map((p, i) => [p, ring[(i + 1) % ring.length]].map(q => q.map(v => v / 10))))
    const away = ([[ax, ay], [bx, by]], [x, y]) => ((bx - ax) * (y - ay) - (by - ay) * (x - ax)) / Math.hypot(bx - ax, by - ay)
    all.forEach((places, k) => {
      for (let q = 0; q < (area > 320 && rings === large ? 3 : 4); q++) {
        const steps = [0, 1, 2].map(n => data.rises[4 * index[3 * k + n] + q])
        if (steps[0] === 65535) { assert.deepEqual(steps, [65535, 65535, 65535]); continue }
        assert.ok(edges.some(edge => places.every((place, n) => Math.abs(Math.max(0, away(edge, place)) - steps[n] / EDGE_STEPS) <= 0.51 / EDGE_STEPS + 1e-3)), `triangle ${k}, edge ${q}`)
      }
    })
    // on a large one the fourth counts the metres across its panels, from nothing on
    if (rings === large) assert.deepEqual([Math.min(...index.map(v => data.rises[4 * v + 3])), Math.max(...index.map(v => data.rises[4 * v + 3]))], [0, 90 * EDGE_STEPS])
  }
})

test('the roofs of the look name the same points as the shapes, however the houses are cut into parts', () => {
  const rings = [square(0, 0, 100, 100), [[0, 0], [100, 0], [140, 60], [100, 120], [0, 120]], [[0, 0], [6000, 0], [6000, 200], [0, 200]], [[50, -5], [100, 0], [100, 100], [0, 0]], [[0, 0], [60, 0], [0, 60]]]
  const layer = Object.assign(polygons(Array.from({ length: 40 }, (_, k) => [rings[k % 5].map(([x, y]) => [x + 7000 * (k % 8), y + 300 * k])]), { height_dm: Array.from({ length: 40 }, (_, k) => 30 + k) }), { roles: Array(40).fill(0) })
  const all = Array.from({ length: 40 }, (_, f) => f)
  const parts = cuts => cuts.slice(1).map((to, k) => all.slice(cuts[k], to))
  const city = joinBlocks(parts([0, 13, 14, 40]).map(list => buildingGeometry(layer, list, 0.1)), 0.1)
  const reader = new PointReader(city)
  const places = list => Array.from({ length: list.length / 3 }, (_, k) => [0, 1, 2].map(n => { reader.at(list[3 * k + n]); return [reader.x, reader.y, reader.top].join() }).sort().join(' ')).sort()
  for (const cuts of [[0, 40], [0, 1, 7, 22, 40]]) {
    const roofs = joinRoofs(parts(cuts).map(list => modelRoofs(layer, list, 0.1, null)))
    // the triangles of the roofs that have not four corners, and none of the others
    assert.deepEqual(places(roofs.index.map(v => roofs.corners[v])), places(city.index))
  }
  assert.equal(city.squares.length, 6 * 16)
})

test('moving tiles move their buildings themselves and put the other solids together', () => {
  const layer = block([square(0, 0, 100, 200)], { height_dm: [120] })
  const parts = [0, 1].map(() => new THREE.Group().add(
    ...blockMeshes(cityOf(joinBlocks([buildingGeometry(layer, [0], 0.1)], 0.1)), { painted: { looks: null, bays: null }, form: 'model' }, () => new THREE.MeshLambertMaterial()),
    new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshLambertMaterial())))
  const { group, update } = batchTiles(parts)
  parts[1].position.set(5, 6, 7)
  update()
  assert.equal(group.children.length, 5)
  assert.deepEqual(group.children.map(b => [Boolean(b.isBatchedMesh), ...b.position.toArray()]), [[false, 0, 0, 0], [false, 0, 0, 0], [false, 5, 6, 7], [false, 5, 6, 7], [true, 0, 0, 0]])
})

test('a band of a grid visits its own rows alone', () => {
  const r = new Raster([0, 0, 100, 100], 1)
  const layer = polygons([[square(100, 100, 700, 900)]])
  const cells = grid => { const out = new Set(); grid.scan(layer, 0, 0.1, (a, b) => { for (let k = a; k < b; k++) out.add(k) }); grid.near(5, 5, 90, 80, 4, k => out.add(k)); return out }
  const whole = cells(r)
  const parts = [r.band(-3, 29), r.band(30, 61), r.band(62, 400)].map(cells)
  assert.equal(parts.reduce((n, p) => n + p.size, 0), whole.size)
  assert.ok(parts.every(p => [...p].every(k => whole.has(k))))
})

const wood = { ...polygons([[square(0, 0, 4000, 6000)]]), kind: [3] }
const house = { ...block([square(1000, 1000, 1200, 1200)], { height_dm: [90] }), kind: [1] }
const site = { unit: 0.1, extent: [0, 0, 600, 600], origin: [0, 0] }

test('the crowns in bands are the crowns of the whole, mapped trees in the order of their layer', () => {
  const mapped = { places: Float64Array.of(500, 550, 500, 10, 110, 200, 500, 300), seeds: Uint32Array.of(1, 2, 3, 4) }
  const input = { ...site, green: wood, mapped, buildings: house, cover: [[0, 3000, 4000, 3000, 20]], spacing: 80 }
  const whole = joinCrowns([crownPart(input)])
  const parts = Array.from({ length: 5 }, (_, k) => structuredClone(crownPart(input, k, 5)))
  assert.deepEqual(joinCrowns(parts), whole)
  assert.deepEqual(parts.flatMap(p => [...p.which]).sort(), [0, 1, 2, 3])
  assert.ok(whole.trees.length / 4 > 2000)
  for (let k = 0; k < whole.trees.length; k += 4) {
    if (whole.trees[k + 3] < 0) continue
    const [x, y] = [whole.trees[k], -whole.trees[k + 2]]
    assert.ok(Math.abs(y - 300) > 4 && !(x > 100 && x < 120 && y > 100 && y < 120))
  }
})

test('what a tree asks of the water: nothing without water, else cell by cell', () => {
  const r = new Raster(site.extent, 2.5)
  const none = waterFor(r, { ...site })
  assert.deepEqual([none.bank(0), none.damp], [false, null])
  const areas = polygons([[square(1000, 1000, 3000, 3000)]])
  const [city, mountain] = [false, true].map(mountain => waterFor(r, { ...site, areas, mountain }))
  const count = is => Array.from({ length: r.length }, (_, k) => is(k)).filter(Boolean).length
  assert.ok(count(mountain.bank) > count(city.bank) && count(city.bank) > 80 * 80)
  // a crown keeps five metres off a shore, a conifer eight
  const at = x => r.at(x, 200)
  assert.deepEqual([92, 96].map(x => city.bank(at(x))), [false, true])
  assert.deepEqual([90, 94].map(x => mountain.bank(at(x))), [false, true])
  assert.deepEqual([city.damp, mountain.damp.w], [null, 60])
  // asked only of some squares of the map it says the same there
  const places = new Squares(site.extent)
  places.add([80, 180, 110, 220])
  const some = waterFor(r, { ...site, areas, places })
  for (let x = 82; x < 120; x += 2.5) for (const y of [165, 200, 235]) assert.equal(some.bank(r.at(x, y)), city.bank(r.at(x, y)))
  // a river mapped as a line has a bank too
  const lines = { featureCount: 1, kind: [0], partOffsets: [0, 1], vertexOffsets: [0, 2], x: [0, 6000], y: [4000, 4000] }
  const river = waterFor(r, { ...site, lines })
  assert.deepEqual([river.bank(r.at(300, 401)), river.bank(r.at(300, 430))], [true, false])
})

test('no trunk of a forest stands on a paved area, not even at its rim', () => {
  // a plaza in the wood whose edges lie between the middles of the cells
  const plaza = { ...polygons([[square(2010, 2010, 3010, 4010)]]), kind: [Number(Object.keys(LAND_USE_KINDS).find(code => LAND_USE_KINDS[code] === 'plaza'))] }
  const treesOf = landUse => { const { trees } = joinCrowns([crownPart({ ...site, green: wood, landUse, spacing: 40 })]); return Array.from({ length: trees.length / 4 }, (_, n) => [trees[4 * n], -trees[4 * n + 2]]) }
  const inside = ([x, y]) => x > 201 && x < 301 && y > 201 && y < 401
  assert.ok(treesOf(null).filter(inside).length > 500)
  assert.equal(treesOf(plaza).filter(inside).length, 0)
  assert.ok(treesOf(plaza).some(([x, y]) => x > 301 && x < 305 && y > 201 && y < 401), 'the wood goes on right beside it')
})

test('no crown stands in the water or on its bank', () => {
  const areas = polygons([[square(1000, 0, 2000, 6000)]])
  const crowns = joinCrowns([crownPart({ ...site, green: wood, areas, spacing: 80 })]).trees
  let left = 0
  for (let k = 0; k < crowns.length; k += 4) {
    assert.ok(crowns[k] < 95 + 2.5 || crowns[k] > 205 - 2.5, `${crowns[k]}`)
    if (crowns[k] < 100) left++
  }
  assert.ok(left > 100)
})

test('the kerbs: the ways with a pavement that lie on the ground, with half their widths', () => {
  const layer = {
    featureCount: 5,
    kind: [1, 1, 2, 1, 1],
    partOffsets: [0, 1, 2, 3, 4, 5],
    vertexOffsets: [0, 3, 5, 7, 9, 11],
    x: [0, 100, 200, 0, 100, 0, 100, 0, 100, 0, 100],
    y: [0, 0, 50, 900, 900, 800, 800, 700, 700, 600, 600],
    // a residential street, a footway, a railway, a bridge and a road up on a ramp
    columns: { class: [6, 11, 1, 3, 3], oneway: [false, false, false, false, false], spans: [[], [], [], [1, 1, 0, 1], []], zs: [[0, 0, 0], [0, 0], [0, 0], [0, 0], [0, 40]] }
  }
  const edges = kerbEdges({ segments: layer, unit: 0.1 })
  assert.deepEqual([edges.length, ...edges.subarray(0, 4), ...edges.subarray(5, 9)], [10, 0, 0, 10, 0, 10, 0, 20, 5])
  const half = halfWidth(segmentStyle(1, 6), { width: 0 }, false)
  assert.ok(Math.abs(edges[4] - half) < 1e-6 && Math.abs(edges[9] - half) < 1e-6)
})

test('the card is given the shore in pieces, the water in triangles and the rivers with their widths', () => {
  assert.equal(shoreEdges({ unit: 0.1 }), null)
  const { triangles, edges, rivers } = shoreEdges({ unit: 0.1, areas: block([square(1000, 1000, 1500, 1100)]), lines: { featureCount: 1, kind: [0], partOffsets: [0, 1], vertexOffsets: [0, 2], x: [0, 100], y: [0, 0] } })
  assert.equal(triangles.length, 12)
  for (let k = 0; k < edges.length; k += 4) assert.ok(Math.hypot(edges[k + 2] - edges[k], edges[k + 3] - edges[k + 1]) <= 20)
  assert.equal(edges.length / 4, 2 * (3 + 1))
  assert.deepEqual([...rivers.subarray(0, 4)], [0, 0, 10, 0])
  assert.ok(rivers[4] >= 2)
})

test('a mountain begins at 400 m; roads are at least 3 m wide on it', () => {
  assert.equal(isMountain(null), false)
  assert.equal(isMountain(flatSurface(4, 4, 20, () => 400)), false)
  assert.equal(isMountain(flatSurface(4, 4, 20, i => 400 + i)), true)
  assert.deepEqual(modelLand(null), { mountain: false, ownSnow: null, climb: 0 })
  assert.equal(modelRoadWidth({ group: 'road', width: 2 }, true), 3)
  assert.equal(modelRoadWidth({ group: 'road', width: 2 }, false), 2)
})

test('the sides of the model go once around it, down to one base', () => {
  const { positions, index, base, bounds } = plinthData(null, [0, 0, 200, 100])
  assert.deepEqual(bounds, [0, 0, 200, 100])
  assert.equal(positions.length / 3, 2 * index.length / 3)
  assert.ok(Math.abs(Math.min(...positions.filter((_, k) => k % 3 === 1)) - base) < 1e-6)
})

test('the haze goes into the materials of the look alone, once', () => {
  const chunk = THREE.ShaderChunk.fog_fragment
  const lines = '#include <fog_pars_fragment>\n// mark\n#include <fog_fragment>'
  const [a, b, c] = [0, 1, 2].map(() => new THREE.MeshBasicMaterial())
  b.onBeforeCompile = s => { s.fragmentShader = s.fragmentShader.replace('// mark', '// edited') }
  hazeAll(new THREE.Group().add(new THREE.Mesh(new THREE.BufferGeometry(), a), new THREE.Mesh(new THREE.BufferGeometry(), [b, a])))
  const edit = a.onBeforeCompile
  assert.equal(haze(a).onBeforeCompile, edit)
  const compiled = m => { const s = { uniforms: {}, vertexShader: '#include <fog_vertex>', fragmentShader: lines }; m.onBeforeCompile(s); return s }
  assert.ok(compiled(a).vertexShader.includes('vHaze') && compiled(a).fragmentShader.includes('hazeAmount()'))
  assert.ok(compiled(b).fragmentShader.includes('// edited'))
  assert.equal(compiled(c).fragmentShader, lines)
  assert.equal(new Set([a, b, c].map(m => m.customProgramCacheKey())).size, 3)
  assert.equal(THREE.ShaderChunk.fog_fragment, chunk)
})

test('in the model look the storeys of a house on a slope stand on a base', () => {
  const material = new ModelLook({ unit: 0.1, origin: [0, 0], extent: [0, 0, 1000, 1000], fields: {} }).solid(true)
  const shader = { uniforms: {}, vertexShader: 'void main() {\n#include <begin_vertex>\n}', fragmentShader: '' }
  material.onBeforeCompile(shader)
  // the line of the shader, reckoned with here
  const line = /float base = (.+);/.exec(shader.vertexShader)[1].replaceAll('size.y', 'storey')
  const rule = new Function('storey', 'lift', `const mod = (a, b) => a - b * Math.floor(a / b); return ${line}`)
  assert.equal(rule(2.9, 0), 0)
  assert.equal(rule(2.9, 2.2), 2.2)
  assert.ok(Math.abs(rule(2.9, 5.5) - 2.6) < 1e-9)
  // the towers have some storeys to an opening, their base is no higher than that of others
  for (const { storey } of CUTS) for (let lift = 0; lift < 12; lift += 0.1) assert.ok(rule(storey, lift) <= Math.min(lift, 5))
})

test('a look shown again takes the renderer back', () => {
  const renderer = { capabilities: { maxTextureSize: 4096 }, shadowMap: {}, setClearColor (v) { this.clear = v } }
  const light = new ModelLighting(new THREE.Scene(), renderer)
  const own = renderer.clear
  light.attach({ solids: [new THREE.Mesh()], overlays: [] }, true)
  const left = { ...renderer.shadowMap }
  Object.assign(renderer, { clear: 0, shadowMap: { enabled: false, type: THREE.BasicShadowMap, autoUpdate: true, needsUpdate: false } })
  light.resume()
  assert.equal(renderer.clear, own)
  assert.deepEqual(renderer.shadowMap, { ...left, needsUpdate: true })
  light.detach()
  light.resume()
  assert.equal(renderer.shadowMap.enabled, false)
})

test('bits are filled, cleared and read as bytes would be', () => {
  const [bits, bytes] = [new Bits(300), new Uint8Array(300)]
  for (const [yes, a, b] of [[1, 3, 9], [1, 30, 200], [0, 64, 96], [0, 100, 101], [1, 31, 33], [1, 250, 300], [0, 290, 290], [0, 255, 288]]) {
    bits.fill(yes, a, b)
    bytes.fill(yes, a, b)
    assert.deepEqual(Array.from(bytes, (_, k) => Number(bits.has(k))), [...bytes])
  }
  bits.clear(70)
  bits.clear(150)
  assert.deepEqual([149, 150, 151].map(k => bits.has(k)), [true, false, true])
})
