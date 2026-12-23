// Tests of the "model" look (raster.js, model-paint.js, model-trees.js, model.js and what the
// geometry modules do for it): node --test "viewer/**/*.test.mjs"
import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from './vendor/three/three.module.js'
import { Raster, blur, openWater, shoreField, softCover, tidy, SHORE_LAND, SHORE_STEPS, SHORE_WATER } from './raster.js'
import { linear, paintTable, repaint, buildingPaint, isShaft, PARK, LAND, ROADS } from './model-paint.js'
import { CELL_M, CONIFER, LEADER, TreeField, crownCells, forestCrowns, forestShare, mappedCrowns, swell } from './model-trees.js'
import { SUN, ModelLighting, haze, hazeAll, modelRange, rockPixels, terrainPixels } from './model.js'
import { crownPart, isMountain, joinCrowns, modelBuildingPart, modelLand, modelRoadWidth, plinthData, shoreFields } from './model-fields.js'
import { BAY_STEPS, CUTS, EDGE_STEPS, ROOF, cutOf, modelBuildings, ringBays } from './model-buildings.js'
import { parseParams, toolDefault, ParamError } from './params.js'
import { buildingGeometry } from './mesh.js'
import { combineParts } from './visibility.js'
import { batchTiles } from './assembly.js'
import { PARK_COLOUR } from './green.js'
import { LAND_USE_COLOURS } from './landuse.js'
import { ROAD_CLASSES } from './reader.js'
import { segmentStyle, bridgeTint } from './segments.js'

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
  const { field, wet } = shoreField(polygons([[square(500, 0, 1000, 2000)], [square(1000, 0, 2000, 2000)]]), 0.1, r, extent)
  const metres = (x, y) => field[r.at(x, y)] / SHORE_STEPS - SHORE_LAND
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

test('a building keeps its colours; large and high ones never take a clay roof', () => {
  assert.deepEqual(buildingPaint(1234, -567, 9, 0, 12), buildingPaint(1234, -567, 9, 0, 12))
  const clay = c => c[0] > 1.7 * c[2]
  let small = 0
  for (let k = 0; k < 2000; k++) {
    if (clay(buildingPaint(k * 137, k * 91, 8, 0, 12).roof)) small++
    assert.ok(!clay(buildingPaint(k * 137, k * 91, 8, 0, 60).roof))
    assert.ok(!clay(buildingPaint(k * 137, k * 91, 90, 0, 12).roof))
  }
  assert.ok(small > 200 && small < 700, `${small} clay roofs of 2000`)
})

test('a long low roof over a platform keeps to the tone of the ground', () => {
  const light = c => c[0] + c[1] + c[2]
  const shed = buildingPaint(5, 6, 6, 0, 200, 1500)
  assert.deepEqual(shed, buildingPaint(700, 90, 6, 2, 200, 1500))
  assert.ok(light(shed.roof) < light(buildingPaint(5, 6, 6, 0, 200, 20000).roof))
  assert.notDeepEqual(buildingPaint(5, 6, 40, 0, 200, 1500), shed)
})

test('about half of the buildings of a known use take a board of their own, housing none', () => {
  const other = kind => {
    let n = 0
    for (let k = 0; k < 1000; k++) if (String(buildingPaint(k * 137, k * 91, 40, kind, 50).wall) !== String(buildingPaint(k * 137, k * 91, 40, 0, 50).wall)) n++
    return n / 1000
  }
  assert.equal(other(1), 0)
  for (const kind of [2, 3, 4, 5, 6, 7]) assert.ok(other(kind) > 0.4 && other(kind) < 0.6, `kind ${kind}`)
})

test('open water: none on land, about a half at a straight shore, all in the middle, the map edge no shore', () => {
  const r = new Raster([0, 0, 3200, 3200], 4)
  const wet = new Uint8Array(r.length)
  for (let k = 0; k < wet.length; k++) if (k % r.w >= r.w / 2) wet[k] = 1
  const o = openWater(wet, r)
  assert.equal(o.cell, 16)
  const at = x => o.pixels[Math.floor(1600 / o.cell) * o.w + Math.floor(x / o.cell)]
  assert.equal(at(800), 0)
  assert.ok(Math.abs(at(1600) - 128) < 16)
  assert.equal(at(2400), 255)
  assert.equal(at(3190), 255)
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

test('mapped trees stand where the data has them, but for those covered', () => {
  const layer = polygons([[[[100, 200]]], [[[300, 400]]]])
  const list = mappedCrowns(layer, 0.1, [0, 0], x => x > 20, () => 7)
  assert.equal(list.length, 4)
  assert.deepEqual([...list.subarray(0, 3)], [10, 7, -20])
  assert.ok(list[3] < 0, 'a mapped tree never stands for others')
})

test('cells hold every tree once, the leaders and the mapped trees first', () => {
  const forest = forestCrowns([0, 0, 600, 600], 0.1, 100, [0, 0], () => true, () => 0)
  const mapped = mappedCrowns(polygons([[[[100, 200]]]]), 0.1, [0, 0], () => false, () => 0)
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

test('a tower of a bridge is a shaft, a slim house on land is not', () => {
  assert.equal(isShaft(31.3, 40, true), true)
  assert.equal(isShaft(31.3, 40, false), false)
  assert.equal(isShaft(90, 100, false), true)
  assert.equal(isShaft(8, 40, true), false)
  assert.equal(isShaft(90, 900, true), false)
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
const painted = (kind = 0, area = 100) => () => ({ wall: [1, 2, 3], roof: [4, 5, 6], kind, area, seed: 7, narrow: false })

test('a building of the look: its walls carry heights and bays, its roof the way to its edges', () => {
  // 10 m by 20 m, 12 m high, 3 m above the ground
  const layer = block([square(0, 0, 100, 200)], { height_dm: [120], min_height_dm: [30] })
  const plain = buildingGeometry(layer, [0], 0.1, 'default', [50])
  const data = modelBuildings(layer, [0], 0.1, [50], painted(0, 200))
  assert.equal(data.triangles, plain.triangles)
  assert.equal(data.colours.length, data.positions.length / 3 * 4)
  assert.equal(data.rises.length, data.positions.length / 3 * 4)
  const row = v => [...data.rises.subarray(4 * v, 4 * v + 4)]
  assert.deepEqual(row(0).slice(0, 2), [30, 90])
  assert.deepEqual(row(1).slice(0, 2), [120, 0])
  // the walls close on a second pair of vertices, whole bays counted all along
  const bays = Array.from({ length: 5 }, (_, i) => row(2 * i)[2] / BAY_STEPS)
  assert.ok(bays.every(Number.isInteger))
  assert.equal(bays[4], 2 * bays[1] + 2 * (bays[2] - bays[1]))
  assert.deepEqual([...data.positions.subarray(0, 6)], [...data.positions.subarray(24, 30)])
  // the roof: four corners, each on two edges and 10 m and 20 m off the others
  assert.deepEqual(Array.from({ length: 4 }, (_, k) => row(10 + k).map(d => d / EDGE_STEPS)), [[0, 10, 20, 0], [0, 0, 20, 10], [20, 0, 0, 10], [20, 10, 0, 0]])
  assert.equal(data.colours[4 * 10 + 3] & 31, ROOF.low)
  assert.ok(data.colours[3] < 16)
  const two = combineParts([data, data])
  assert.deepEqual([...two.rises], [...data.rises, ...data.rises])
  assert.deepEqual([...two.colours], [...data.colours, ...data.colours])
  assert.equal(two.index[data.index.length], data.positions.length / 3)
})

test('a roof of many corners: no point lies past an edge it is measured from, holes included', () => {
  const layer = block([[[0, 0], [300, 0], [300, 100], [100, 100], [100, 300], [0, 300]], [[30, 30], [30, 60], [60, 60], [60, 30]]], { height_dm: [80] })
  const plain = buildingGeometry(layer, [0], 0.1)
  const data = modelBuildings(layer, [0], 0.1, null, painted(0, 200))
  assert.equal(data.triangles, plain.triangles)
  const area = d => { let a = 0; for (let k = 0; k < d.index.length; k += 3) { const [p, q, r] = [0, 1, 2].map(n => 3 * d.index[k + n]); const x = d.positions; a += Math.abs((x[q] - x[p]) * (x[r + 2] - x[p + 2]) - (x[r] - x[p]) * (x[q + 2] - x[p + 2])) / 2 } return a }
  assert.ok(Math.abs(area(data) - 491) < 0.01)
  const large = modelBuildings(layer, [0], 0.1, null, painted(0, 500))
  assert.equal(large.colours.at(-1) & 31, ROOF.seams)
})

test('bays are whole at every corner; a round tower is one wall', () => {
  const p = (x, y) => ({ x, y })
  const { from, at } = ringBays([p(5, 0), p(10, 0), p(10, 7), p(0, 7), p(0, 0)], 3)
  assert.equal(from, 1)
  assert.deepEqual(at.map((v, i) => (i === 4 ? 0.5 : v - Math.round(v))).filter(v => v !== 0).length, 1)
  assert.equal(at.at(-1), 2 + 3 + 2 + 3)
  const round = Array.from({ length: 24 }, (_, k) => p(10 * Math.cos(k * Math.PI / 12), 10 * Math.sin(k * Math.PI / 12)))
  const whole = ringBays(round, 3)
  assert.equal(whole.at.at(-1), 21)
  assert.ok(Math.abs(whole.at[12] - 10.5) < 1e-9)
  assert.ok(ringBays(round, 0).at.every(v => v === 0))
})

test('the cut of a wall follows use and size', () => {
  const name = (...a) => CUTS[cutOf(...a)].name
  assert.equal(name(0, 2.5, 400, 0), 'blank')
  assert.equal(name(8, 4, 40, 0), 'blank')
  assert.equal(name(3, 12, 2000, 1), 'hall')
  assert.equal(name(4, 15, 900, 1), 'civic')
  assert.equal(name(0, 7, 90, 3), 'house')
  assert.ok(['piers', 'bands', 'grid', 'frame'].includes(name(6, 140, 900, 2)))
  assert.ok(CUTS.length < 16)
})

test('moving tiles keep the buildings of a look apart from the other solids', () => {
  const box = rise => {
    const geometry = new THREE.BoxGeometry()
    if (rise) geometry.setAttribute('rise', new THREE.BufferAttribute(new Uint16Array(96), 4))
    return new THREE.Mesh(geometry, new THREE.MeshLambertMaterial())
  }
  const parts = [0, 1].map(() => new THREE.Group().add(box(true), box(false)))
  const { group, update } = batchTiles(parts)
  update()
  assert.equal(group.children.length, 2)
  assert.deepEqual(group.children.map(b => 'rise' in b.geometry.attributes).sort(), [false, true])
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
  const mapped = polygons([[[[5000, 5500]]], [[[5000, 100]]], [[[1100, 1100]]], [[[5000, 3000]]]])
  const input = { ...site, green: wood, mapped, buildings: house, cover: [[0, 3000, 4000, 3000, 20]], spacing: 80, shore: shoreFields({ ...site }) }
  const whole = joinCrowns([crownPart(input)])
  const parts = Array.from({ length: 5 }, (_, k) => structuredClone(crownPart(input, k, 5)))
  assert.deepEqual(joinCrowns(parts), whole)
  assert.deepEqual(parts.flatMap(p => [...p.which]).sort(), [0, 1, 3], 'the tree in the house is left out')
  assert.ok(whole.trees.length / 4 > 2000)
  for (let k = 0; k < whole.trees.length; k += 4) {
    if (whole.trees[k + 3] < 0) continue
    const [x, y] = [whole.trees[k], -whole.trees[k + 2]]
    assert.ok(Math.abs(y - 300) > 4 && !(x > 100 && x < 120 && y > 100 && y < 120))
  }
})

test('the shore fields: none without water, else with their place on the map', () => {
  assert.deepEqual(shoreFields({ ...site }), { wet: null, bank: null, damp: null, shore: null, open: null })
  const s = shoreFields({ ...site, areas: polygons([[square(1000, 1000, 3000, 3000)]]), mountain: true })
  assert.deepEqual(s.shore.at.slice(0, 2), [1 / 600, -1 / 600])
  assert.equal(s.wet.length, s.shore.w * s.shore.h)
  assert.ok(s.bank.reduce((a, b) => a + b) > s.wet.reduce((a, b) => a + b))
  assert.equal(s.damp.w, 60)
  assert.doesNotThrow(() => structuredClone(s))
})

test('a slim tower in the water is a shaft; without water it is a house like any other', () => {
  const tower = { ...block([square(1000, 1000, 1060, 1060)], { height_dm: [300] }), kind: [0] }
  const { wet } = shoreFields({ ...site, areas: polygons([[square(500, 500, 3000, 3000)]]) })
  const [dry, inWater] = [null, wet].map(w => modelBuildingPart({ layer: tower, features: [0], bases: null, wet: w, ...site }))
  assert.deepEqual([...inWater.colours.subarray(0, 3)], linear('#bfb8a9'))
  assert.notDeepEqual([...dry.colours.subarray(0, 3)], linear('#bfb8a9'))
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
  const compiled = m => { const s = { vertexShader: '#include <fog_vertex>', fragmentShader: lines }; m.onBeforeCompile(s); return s }
  assert.ok(compiled(a).vertexShader.includes('vHaze') && compiled(a).fragmentShader.includes('hazeAmount()'))
  assert.ok(compiled(b).fragmentShader.includes('// edited'))
  assert.equal(compiled(c).fragmentShader, lines)
  assert.equal(new Set([a, b, c].map(m => m.customProgramCacheKey())).size, 3)
  assert.equal(THREE.ShaderChunk.fog_fragment, chunk)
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
