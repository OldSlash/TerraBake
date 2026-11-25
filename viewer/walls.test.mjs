// Tests of viewer/walls.js: node --test "viewer/**/*.test.mjs"
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { readCity } from './reader.js'
import { wallGeometry, wallStyle, STONE } from './walls.js'
import { CONCRETE } from './segments.js'
import { layerDrawn } from './params.js'

const here = dirname(fileURLToPath(import.meta.url))

async function goldenWalls () {
  const data = await readFile(join(here, '..', 'testdata', 'golden', 'walls.city.parquet'))
  const city = await readCity(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength))
  return { layer: city.layers.find(l => l.name === 'walls'), unit: city.header.unit_m }
}

function vertices (packed) {
  const out = []
  for (let i = 0; i < packed.positions.length / 3; i++) {
    out.push({ p: Array.from(packed.positions.subarray(3 * i, 3 * i + 3)), c: Array.from(packed.colours.subarray(3 * i, 3 * i + 3)) })
  }
  return out
}

const near = (a, b, eps = 1e-4) => Math.abs(a - b) < eps

test('the golden walls: widths and colours by kind alone', async () => {
  const { layer } = await goldenWalls()
  assert.deepEqual(wallStyle(layer, 0), { width: 0.4, colour: CONCRETE })
  assert.deepEqual(wallStyle(layer, 1), { width: 0.8, colour: CONCRETE })
  assert.deepEqual(wallStyle(layer, 2), { width: 2.5, colour: STONE })
  assert.deepEqual(wallStyle(layer, 3), { width: 0.8, colour: CONCRETE })
})

test('a retaining wall in two parts: 1 m tall, 0.8 m wide, each part a closed body', async () => {
  const { layer, unit } = await goldenWalls()
  const packed = wallGeometry(layer, [1], unit)
  // per part of two vertices: a top (2 triangles), two sides (4), two end faces (4)
  assert.equal(packed.triangles, 20)
  const all = vertices(packed)
  assert.ok(all.every(v => v.c.join() === CONCRETE.join()))
  assert.deepEqual([...new Set(all.map(v => v.p[1]))].sort((a, b) => a - b), [0, 1])
  // part one along y = 0 from x 20 to 30 m, part two along y = 10 m; 0.4 m to each side
  const zs = [...new Set(all.map(v => Math.round(-v.p[2] * 100) / 100))].sort((a, b) => a - b)
  assert.deepEqual(zs, [-0.4, 0.4, 9.6, 10.4])
  const xs = all.map(v => v.p[0])
  assert.ok(near(Math.min(...xs), 20) && near(Math.max(...xs), 30))
})

test('a city wall: stone, 6 m tall; closed, it joins at its first vertex without end faces', async () => {
  const { layer, unit } = await goldenWalls()
  const packed = wallGeometry(layer, [2], unit)
  // four edges: a top (8 triangles) and two sides (16)
  assert.equal(packed.triangles, 24)
  assert.ok(vertices(packed).every(v => v.c.join() === STONE.join()))
  const top = vertices(packed).filter(v => v.p[1] === 6)
  // the corner at (40, 0): the inner edge 1.25 m in along both edges, the outer 1.25 m out
  const at = (x, y) => top.some(v => near(v.p[0], x) && near(-v.p[2], y))
  assert.ok(at(41.25, 1.25) && at(38.75, -1.25))
})

test('a garden wall with a bend: its height from the file, a miter at the bend', async () => {
  const { layer, unit } = await goldenWalls()
  const packed = wallGeometry(layer, [0], unit)
  assert.equal(packed.triangles, 16)
  const all = vertices(packed)
  assert.ok(near(Math.max(...all.map(v => v.p[1])), 1.8))
  // the bend at (10, 0) turning north: the outer corner 0.2 m out on both axes
  assert.ok(all.some(v => near(v.p[0], 10.2) && near(-v.p[2], -0.2)))
})

test('every wall of the golden file, and none without a height', async () => {
  const { layer, unit } = await goldenWalls()
  const all = Array.from({ length: layer.featureCount }, (_, f) => f)
  const packed = wallGeometry(layer, all, unit)
  assert.equal(packed.walls, 4)
  assert.equal(packed.triangles, 16 + 20 + 24 + 10)
  const flat = { ...layer, columns: { ...layer.columns, height_dm: layer.columns.height_dm.map(() => 0) } }
  assert.equal(wallGeometry(flat, all, unit).triangles, 0)
})

test('walls are drawn unless ?layers= leaves them out', () => {
  assert.equal(layerDrawn(null, 'walls'), true)
  assert.equal(layerDrawn(['walls'], 'walls'), true)
  assert.equal(layerDrawn(['buildings', 'segments', 'water', 'green'], 'walls'), false)
  assert.equal(layerDrawn(['water'], 'water_lines'), true)
  assert.equal(layerDrawn(['green'], 'green_areas'), true)
})

test('Wall cut by a border', () => {
  // a wall from x = 100 m (a cut end) to x = 130 m (its own end): one end face, at its own end
  const layer = {
    featureCount: 1,
    kind: [1],
    block: [0],
    partOffsets: [0, 1],
    vertexOffsets: [0, 2],
    x: [1000, 1300],
    y: [0, 0],
    roles: [0],
    columns: { height_dm: [20] },
    cutStart: Uint8Array.from([1]),
    cutEnd: Uint8Array.from([0])
  }
  const cut = wallGeometry(layer, [0], 0.1)
  const own = wallGeometry({ ...layer, cutStart: Uint8Array.from([0]) }, [0], 0.1)
  // an end face is a quad of 2 triangles
  assert.equal(own.triangles - cut.triangles, 2)
  const faceAt = x => vertices(cut).filter(v => near(v.p[0], x)).length
  assert.ok(faceAt(130) > faceAt(100))
})
