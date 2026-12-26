// Tests of viewer/walls.js: node --test "viewer/**/*.test.mjs"
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { readCity, WALL_KINDS } from './reader.js'
import { cliffGeometry, parapetWalls, wallGeometry, wallStyle, CLIFF_COLOUR, CLIFF_WIDTH_M, STONE } from './walls.js'
import { CONCRETE } from './segments.js'
import { layerDrawn } from './params.js'
import { Ground, cutToGround } from './drape.js'
import { ORDER } from './order.js'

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

async function goldenCliff () {
  const data = await readFile(join(here, '..', 'testdata', 'golden', 'terrain.city.parquet'))
  const city = await readCity(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength))
  return { layer: city.layers.find(l => l.name === 'walls'), unit: city.header.unit_m }
}

// the cliff of the golden file, in metres: (10, 150), (90, 160), (150, 140)
const CLIFF_LINE = [[10, 150], [90, 160], [150, 140]]

/** The distance in metres from (x, y) to the nearest edge of the cliff line. */
function fromCliff (x, y) {
  let best = Infinity
  for (let i = 0; i < CLIFF_LINE.length - 1; i++) {
    const [ax, ay] = CLIFF_LINE[i]
    const [bx, by] = CLIFF_LINE[i + 1]
    const t = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2)))
    best = Math.min(best, Math.hypot(x - ax - t * (bx - ax), y - ay - t * (by - ay)))
  }
  return best
}

test('a cliff on flat ground: no body, a dark band 2 m wide on the ground along its line', async () => {
  const { layer, unit } = await goldenCliff()
  assert.equal(WALL_KINDS[layer.kind[0]], 'cliff')
  assert.equal(wallGeometry(layer, [0], unit).triangles, 0)
  const band = cliffGeometry(layer, [0], unit)
  assert.equal(band.cliffs, 1)
  // two edges, a quad each
  assert.equal(band.triangles, 4)
  const all = vertices(band)
  assert.ok(all.every(v => v.c.join() === CLIFF_COLOUR.join() && v.p[1] === 0))
  assert.equal(CLIFF_WIDTH_M, 2)
  // the ends 1 m to each side; the bend's miter a little further out
  assert.ok(all.every(v => fromCliff(v.p[0], -v.p[2]) > 0.999 && fromCliff(v.p[0], -v.p[2]) < 1.2))
  // the other walls are not bands
  const { layer: walls, unit: wallUnit } = await goldenWalls()
  assert.equal(cliffGeometry(walls, [0, 1, 2, 3], wallUnit).triangles, 0)
})

test('a cliff on terrain: the band lies on the slope, after the land use surfaces and before water', async () => {
  const { layer, unit } = await goldenCliff()
  const cell = 5
  const size = 200
  const points = size / cell + 1
  const slope = (x, y) => 1500 + 0.6 * y - 0.1 * x
  const heights = new Int32Array(points * points)
  for (let j = 0; j < points; j++) for (let i = 0; i < points; i++) heights[j * points + i] = Math.round(slope(i * cell, j * cell) * 10)
  const ground = new Ground({ header: { cell_m: cell, height_unit_m: 0.1, first_point: [0, 0] }, pointsX: points, pointsY: points, heights }, 20)
  const flat = cliffGeometry(layer, [0], unit)
  const draped = cutToGround(flat, ground)
  assert.ok(draped.triangles >= flat.triangles)
  for (let v = 0; v < draped.positions.length; v += 3) {
    const x = draped.positions[v]
    const y = -draped.positions[v + 2]
    assert.ok(Math.abs(draped.positions[v + 1] - ground.heightAt(x, y)) < 1e-3)
    assert.ok(fromCliff(x, y) < 1.2)
  }
  assert.ok(ORDER.landUseSurface < ORDER.cliffs && ORDER.cliffs < ORDER.water)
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

test('a wall along the edge of a deck and over water is the parapet of its bridge', () => {
  // walls along x at `y` metres, from `from` to `to`
  const walls = list => ({ featureCount: list.length, kind: list.map(() => 1), partOffsets: list.map((_, i) => i).concat(list.length), vertexOffsets: list.map((_, i) => 2 * i).concat(2 * list.length), x: list.flatMap(([, from, to]) => [from * 10, to * 10]), y: list.flatMap(([y]) => [y * 10, y * 10]) })
  const deck = [0, 0, 2000, 0, 80] // 200 m long and 16 m wide, in units
  const layer = walls([[8.5, 0, 200], [30, 0, 200], [8.5, -300, 100], [8.5, 0, 40]])
  const isWet = x => x > 50 && x < 150
  assert.deepEqual([...parapetWalls(layer, 0.1, deck, isWet)], [0])
  assert.equal(parapetWalls(layer, 0.1, deck, () => false).size, 0)
})
