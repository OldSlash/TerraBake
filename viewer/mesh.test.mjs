// Tests of viewer/mesh.js on the golden city files: node --test "viewer/**/*.test.mjs"
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { readCity } from './reader.js'
import { alongLongestEdge, buildingGeometry as blocksOf, factsOf, featuresByBlock, housesSkyline, plainHouses, polygonsOf, ranksOf, SOURCE_COLOURS } from './mesh.js'
import { Skyline } from './skyline.js'
import { FACTS } from './blocks.js'
import { corners } from './blocks-corners.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const golden = join(here, '..', 'testdata', 'golden')

async function buildings (name) {
  const data = await readFile(join(golden, `${name}.city.parquet`))
  const city = await readCity(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength))
  return { layer: city.layers.find(l => l.name === 'buildings'), unit: city.header.unit_m }
}

const buildingGeometry = (layer, features, unit) => corners(blocksOf(layer, features, unit))

// Triangles of an indexed geometry as [[x, y, z] x 3], in metres.
function triangles (geometry) {
  const out = []
  const p = geometry.positions
  for (let i = 0; i < geometry.index.length; i += 3) {
    out.push([0, 1, 2].map(k => {
      const v = geometry.index[i + k]
      return [p[3 * v], p[3 * v + 1], p[3 * v + 2]]
    }))
  }
  return out
}

const flat = t => t.every(v => Math.abs(v[1] - t[0][1]) < 1e-6)
const area = t => Math.abs((t[1][0] - t[0][0]) * (t[2][2] - t[0][2]) - (t[2][0] - t[0][0]) * (t[1][2] - t[0][2])) / 2

test('a courtyard: walls on both rings, a roof with the hole left open', async () => {
  const { layer, unit } = await buildings('full')
  // feature 0: a 100 m square with a 60 m square hole; the file has no heights (10 m drawn)
  assert.deepEqual(polygonsOf(layer, 0), [{ outer: 0, holes: [1] }])
  const geometry = buildingGeometry(layer, [0], unit)
  const all = triangles(geometry)
  const roofs = all.filter(t => flat(t) && t[0][1] === 10)
  const walls = all.filter(t => !flat(t))
  // 8 ring edges with two triangles each; 8 vertices and one hole give 8 roof triangles
  assert.equal(geometry.triangles, 24)
  assert.equal(walls.length, 16)
  assert.equal(roofs.length, 8)
  // the roof covers the ring minus the hole: 100 m x 100 m - 60 m x 60 m
  const roofArea = roofs.reduce((sum, t) => sum + area(t), 0)
  assert.ok(Math.abs(roofArea - (10000 - 3600)) < 1e-3, `roof area ${roofArea}`)
  // no roof triangle lies inside the hole (x 20..80 m, z -80..-20 m)
  for (const t of roofs) {
    const cx = (t[0][0] + t[1][0] + t[2][0]) / 3
    const cz = (t[0][2] + t[1][2] + t[2][2]) / 3
    assert.ok(!(cx > 20 && cx < 80 && cz < -20 && cz > -80), `roof triangle in the hole at ${cx}, ${cz}`)
  }
  // the inner walls stand on the hole's corners, from the ground to the top
  const inner = walls.filter(t => t.every(v => v[0] >= 20 - 1e-4 && v[0] <= 80 + 1e-4 && v[2] <= -20 + 1e-4 && v[2] >= -80 - 1e-4))
  assert.equal(inner.length, 8)
  assert.ok(inner.some(t => t.some(v => v[1] === 0)) && inner.some(t => t.some(v => v[1] === 10)))
})

test('every outer ring of a multipolygon gets walls and a roof', async () => {
  const { layer, unit } = await buildings('full')
  assert.equal(polygonsOf(layer, 2).length, 2)
  const geometry = buildingGeometry(layer, [2], unit)
  assert.equal(geometry.triangles, 2 * (8 + 2))
})

test('walls run from the lower height to the height', async () => {
  const { layer, unit } = await buildings('buildings')
  const geometry = buildingGeometry(layer, [0], unit)
  const heights = new Set()
  for (let i = 1; i < geometry.positions.length; i += 3) heights.add(Math.round(geometry.positions[i] * 1000) / 1000)
  assert.deepEqual([...heights].sort((a, b) => a - b), [4, 12.5])
})

// What the bits of FACTS say of one building: a ring in whole metres.
const known = (ring, columns = {}, more = {}, isWet = null) => {
  const layer = { featureCount: 1, partOffsets: [0, 1], vertexOffsets: [0, ring.length], roles: [0], x: ring.map(p => p[0]), y: ring.map(p => p[1]), columns: { height_dm: [100], ...columns }, ...more }
  const facts = factsOf(layer, 0, 1, [0, 0], isWet)
  const read = (bit, size = 1) => facts[3] >>> bit & (2 ** size - 1)
  return { facts, kind: read(FACTS.kind, 4), source: read(FACTS.source, 3), slim: read(FACTS.slim), natural: read(FACTS.natural, 2), model: read(FACTS.model, 3), long: read(FACTS.long), wide: read(FACTS.wide), wider: read(FACTS.wider), wet: read(FACTS.wet) }
}
const box = (w, h) => [[0, 0], [w, 0], [w, h], [0, h]]

test('what is known of a building: its kind, and where its height comes from', async () => {
  const { layer, unit } = await buildings('buildings')
  const seen = new Set()
  for (let f = 0; f < layer.featureCount; f++) {
    const [, , , flags] = factsOf(layer, f, unit)
    assert.deepEqual([flags >>> FACTS.kind & 15, flags >>> FACTS.source & 7], [layer.kind[f], layer.columns.height_source[f]])
    seen.add(layer.columns.height_source[f])
  }
  assert.deepEqual([...seen].sort(), [0, 1, 2, 3, 4])
  for (let kind = 0; kind < 16; kind++) assert.equal(known(box(9, 9), {}, { kind: [kind] }).kind, kind)
  assert.deepEqual([known(box(9, 9)).kind, known(box(9, 9)).source], [0, 0], 'a layer that says neither')
})

test('what is known of a building: how much ground it covers and how far it reaches', () => {
  const steps = (name, areas) => areas.map(area => known(box(area, 1))[name])
  assert.deepEqual(steps('natural', [89, 90, 259, 260, 2200, 2201]), [0, 1, 1, 2, 2, 3])
  assert.deepEqual(steps('model', [13, 14, 159, 160, 259, 260, 320, 321, 900, 901, 1500, 1501]), [0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6])
  // of more than one outline the first counts for the one, all of them for the other
  const two = known([...box(50, 1), ...box(50, 1)], {}, { partOffsets: [0, 2], vertexOffsets: [0, 4, 8], roles: [0, 0] })
  assert.deepEqual([two.natural, two.model], [1, 1])
  // a strip covers little of the square around it: 100 m by 6 m does, by 7 m not
  assert.deepEqual([known(box(100, 6)).long, known(box(100, 7)).long], [1, 0])
  // from its first corner to the farthest: 34 m and 60 m to the metre
  assert.deepEqual([known(box(16, 30)).wide, known(box(16, 31)).wide, known(box(36, 48)).wider, known(box(36, 49)).wider], [0, 1, 0, 1])
})

test('what is known of a building: whether it is slim, its heights and its place', () => {
  const high = dm => ({ height_dm: [dm] })
  assert.deepEqual([400, 401].map(dm => known(box(10, 10), high(dm)).slim), [0, 1])
  assert.deepEqual([known(box(10, 10), { height_dm: [125], min_height_dm: [40] }).facts[2], known(box(10, 10), { height_dm: [125], min_height_dm: [900] }).facts[2]], [125 | 40 << 16, 125 | 125 << 16])
  assert.equal(known(box(10, 10), { height_dm: undefined }).facts[2], 100)
  // places west and south of the origin come back from whole numbers of 32 bits
  const layer = { featureCount: 1, partOffsets: [0, 1], vertexOffsets: [0, 4], roles: [0], x: [-5, 5, 5, -5], y: [-7, -7, 7, 7], columns: {} }
  assert.deepEqual(factsOf(layer, 0, 0.1, [-10, 3]).slice(0, 2), [-15, -4])
  const { facts } = blocksOf(layer, [0], 0.1, null, { origin: [-10, 3] })
  assert.deepEqual([...new Int32Array(facts.buffer, facts.byteOffset, 2)], [-15, -4])
  assert.equal(facts[0], 2 ** 32 - 15)
})

test('only towers are asked whether they stand in the water, by the middle of their outline', () => {
  const asked = []
  const isWet = (x, y) => { asked.push([x, y]); return true }
  const wet = (ring, dm) => known(ring, { height_dm: [dm] }, {}, isWet).wet
  assert.deepEqual([wet(box(10, 8), 120), wet(box(16, 10), 300), wet(box(10, 8), 80)], [0, 0, 0])
  assert.equal(asked.length, 0)
  assert.deepEqual([wet(box(10, 8), 121), wet(box(159, 1), 121)], [1, 1])
  assert.deepEqual(asked, [[5, 4], [79.5, 0.5]])
  assert.equal(known(box(10, 8), { height_dm: [300] }, {}, () => false).wet, 0)
})

test('the rectangle along the longest edge', () => {
  const box = alongLongestEdge([{ x: 1, y: 1 }, { x: 11, y: 1 }, { x: 11, y: 5 }, { x: 1, y: 5 }])
  assert.deepEqual([box.w, box.d, box.s0, box.t0], [10, 4, 1, 1])
})

test('the plain look tells the shader the colour of every source, or that of a height', () => {
  const { house, lists, bays, key } = plainHouses('height-source')
  for (const [source, colour] of Object.entries(SOURCE_COLOURS)) assert.deepEqual(lists.colours.slice(3 * source, 3 * source + 3), colour)
  assert.ok(house.includes('uniform vec3 colours[8];'))
  assert.equal(lists.colours.length, 3 * 8, 'a colour for each number a source may have')
  assert.equal(bays, null)
  const plain = plainHouses()
  assert.notEqual(plain.key, key)
  for (const text of [house, plain.house]) assert.ok(/uvec2 houseLook\(ivec2 at, uint height, uint flags\)/.test(text) && !/undefined|NaN/.test(text))
})

test('features are grouped by block in file order', async () => {
  const { layer } = await buildings('full')
  assert.deepEqual([...featuresByBlock(layer)], [[0, [0, 1]], [1, [2]], [-1, [3]]])
})

test('Building past its tile', async () => {
  const { featuresBySquare } = await import('./mesh.js')
  // a building whose box centre lies in the square (0, 0) reaches 120 m east past 2 000 m:
  // it stays in one group, drawn whole
  const layer = { featureCount: 1, kind: [0], block: [0], partOffsets: [0, 1], vertexOffsets: [0, 4], x: [15000, 21200, 21200, 15000], y: [0, 0, 500, 500], roles: [0], columns: {} }
  assert.deepEqual(featuresBySquare(layer, 0.1), [[[0, 0], Uint32Array.of(0)]])
  // with a scene origin of (10 000, 0) units the same building in the scene coordinates
  const moved = { ...layer, x: layer.x.map(x => x - 10000) }
  assert.deepEqual(featuresBySquare(moved, 0.1, [10000, 0]), [[[0, 0], Uint32Array.of(0)]])
})

test('Same building meshes', async () => {
  const { featuresBySquare } = await import('./mesh.js')
  const { mergeLayers } = await import('./tiles.js')
  const box = (x, y) => [[x, y], [x + 100, y], [x + 100, y + 100], [x, y + 100]]
  const tile = (boxes) => {
    const x = []; const y = []; const vo = [0]
    for (const b of boxes) { for (const [px, py] of b) { x.push(px); y.push(py) } vo.push(x.length) }
    return { header: { unit_m: 0.1 }, layers: [{ code: 1, name: 'buildings', featureCount: boxes.length, kind: new Int32Array(boxes.length), block: new Int32Array(boxes.length), partOffsets: Float64Array.from(boxes.map((_, i) => i).concat(boxes.length)), vertexOffsets: Float64Array.from(vo), x: Float64Array.from(x), y: Float64Array.from(y), roles: new Uint8Array(boxes.length), columns: { height_dm: boxes.map(() => 90), height_source: boxes.map(() => 1), class: boxes.map(() => 0), min_height_dm: boxes.map(() => 0), has_parts: boxes.map(() => false), layer: boxes.map(() => 0) } }] }
  }
  const boxes = [box(100, 100), box(25000, 300), box(9950, 5000), box(-30000, 100)]
  const [set] = mergeLayers([tile([boxes[1], boxes[3]]), tile([boxes[2], boxes[0]])])
  const [joined] = mergeLayers([tile(boxes)])
  const meshes = layer => featuresBySquare(layer, 0.1).map(([square, features]) => [square, Array.from(buildingGeometry(layer, features, 0.1).positions)])
  assert.deepEqual(meshes(set), meshes(joined))
})

// ---- ranks and the skyline

// boxes as a layer of buildings: [west, south, east, north] in units, and heights in decimetres
const boxLayer = (boxes, heights = boxes.map(() => 100)) => ({
  featureCount: boxes.length,
  partOffsets: Uint32Array.from({ length: boxes.length + 1 }, (_, k) => k),
  vertexOffsets: Uint32Array.from({ length: boxes.length + 1 }, (_, k) => 4 * k),
  roles: new Uint8Array(boxes.length),
  x: Float64Array.from(boxes.flatMap(([w, , e]) => [w, e, e, w])),
  y: Float64Array.from(boxes.flatMap(([, s, , n]) => [s, s, n, n])),
  columns: { height_dm: heights }
})

test('no two buildings that touch have the same rank', () => {
  // a row of houses wall to wall, one over them all, and one apart
  const row = Array.from({ length: 12 }, (_, k) => [100 * k, 0, 100 * k + 100, 200])
  const ranks = ranksOf(boxLayer([...row, [0, 0, 1200, 200], [5000, 5000, 5100, 5100]]), 0.1)
  for (let k = 1; k < 12; k++) assert.notEqual(ranks[k], ranks[k - 1])
  for (let k = 0; k < 12; k++) assert.notEqual(ranks[k], ranks[12])
  assert.equal(ranks[13], 0)
  assert.ok(Math.max(...ranks) <= 2)
  // a rank is kept in the four bits of what is known of a house
  const shapes = blocksOf(boxLayer(row), row.map((_, k) => k), 0.1, null, { ranks })
  assert.deepEqual([...row.keys()].map(k => shapes.facts[4 * k + 3] >>> FACTS.rank & 15), [...ranks.slice(0, 12)])
})

test('the skyline of houses is as high as their roofs over their ground', () => {
  const skyline = Skyline.of(housesSkyline(boxLayer([[0, 0, 100, 100], [4000, 0, 4100, 100]], [100, 300]), [0, 1], 0.1, { bases: [5, 0], lifts: [0, 10] }, 20))
  assert.equal(skyline.nearest({ x: 5, y: 115, z: -5 }), 100)
  assert.ok(Math.abs(skyline.nearest({ x: 405, y: 131, z: -5 }) - 100) < 1e-3)
  assert.equal(housesSkyline(boxLayer([]), [], 0.1, null, 20), null)
})
