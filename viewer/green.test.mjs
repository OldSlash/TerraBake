// Tests of viewer/green.js: node --test "viewer/**/*.test.mjs"
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { readCity } from './reader.js'
import { Standing, greenGeometry, placeTrees, ribbonClearance, polygonClearance, treeCandidate, mix32, FOREST_COLOUR, PARK_COLOUR } from './green.js'
import { ribbonPieces } from './segments.js'

const here = dirname(fileURLToPath(import.meta.url))

async function golden () {
  const data = await readFile(join(here, '..', 'testdata', 'golden', 'green.city.parquet'))
  return readCity(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength))
}

const all = layer => Array.from({ length: layer.featureCount }, (_, f) => f)

test('mix32 is the MurmurHash3 finaliser', () => {
  assert.equal(mix32(0), 0)
  assert.equal(mix32(1), 0x514e28b7)
  const c = treeCandidate(3, 5, 200)
  assert.ok(c.x >= 600 && c.x < 800 && c.y >= 1000 && c.y < 1200)
  assert.ok(c.size >= 0.8 && c.size < 1.2)
})

// The candidates the rule gave before the grid became the viewer's (computed on 2026-11-25
// with the rule's earlier second implementation): cell, step, x, y, size factor.
const PINNED = [
  [0, 0, 200, 0, 0, 0.8],
  [3, 5, 200, 728, 1060, 1.1199218750000002],
  [-1, 0, 200, -200, 20, 1.08515625],
  [-1, -1, 200, -143, -127, 0.873046875],
  [-7, 12, 200, -1392, 2442, 0.892578125],
  [100, -100, 200, 20144, -19924, 0.940625],
  [0, 0, 37, 0, 0, 0.8],
  [3, 5, 37, 134, 196, 1.1199218750000002],
  [-1, 0, 37, -37, 3, 1.08515625],
  [-1, -1, 37, -27, -24, 0.873046875],
  [-7, 12, 37, -258, 451, 0.892578125],
  [100, -100, 37, 3726, -3686, 0.940625]
]

test('pinned candidates: the rule places the cells where it placed them before', () => {
  for (const [i, j, step, x, y, size] of PINNED) {
    assert.deepEqual(treeCandidate(i, j, step), { x, y, size }, `cell (${i}, ${j}) at ${step}`)
  }
})

test('a cell west of the origin has its candidate in [-S, 0)', () => {
  for (const step of [200, 37, 400]) {
    for (let j = -50; j <= 50; j++) {
      const { x } = treeCandidate(-1, j, step)
      assert.ok(x >= -step && x < 0, `cell (-1, ${j}) at ${step}: ${x}`)
    }
  }
})

test('a forest clearing stays open, forest and park in their colours', async () => {
  const city = await golden()
  const layer = city.layers.find(l => l.name === 'green_areas')
  const forest = greenGeometry(layer, all(layer), 0.1, true)
  assert.equal(forest.triangles, 8) // the square with its square clearing
  for (let i = 0; i < forest.index.length; i += 3) {
    const v = [0, 1, 2].map(k => forest.index[i + k])
    const cx = v.reduce((s, n) => s + forest.positions[3 * n], 0) / 3
    const cz = v.reduce((s, n) => s + forest.positions[3 * n + 2], 0) / 3
    assert.ok(!(cx > 60 && cx < 140 && cz < -60 && cz > -140), 'forest over the clearing')
  }
  assert.deepEqual([...forest.colours.subarray(0, 3)], FOREST_COLOUR)
  const lawn = greenGeometry(layer, all(layer), 0.1, false)
  assert.equal(lawn.triangles, 2 + 1)
  assert.deepEqual([...lawn.colours.subarray(0, 3)], PARK_COLOUR)
  const trees = placeTrees(layer, all(layer), 200)
  assert.ok(trees.length > 50)
  assert.equal(trees.filter(t => t.x > 600 && t.x < 1400 && t.y > 600 && t.y < 1400).length, 0)
  assert.equal(trees.filter(t => t.x > 2000).length, 0) // none in the park or the grass
})

test('two loads place the same trees', async () => {
  const a = await golden()
  const b = await golden()
  const la = a.layers.find(l => l.name === 'green_areas')
  const lb = b.layers.find(l => l.name === 'green_areas')
  assert.deepEqual(placeTrees(la, all(la), 200), placeTrees(lb, all(lb), 200))
})

test('no tree stands on a trail, trees on both sides', async () => {
  const city = await golden()
  const layer = city.layers.find(l => l.name === 'green_areas')
  // a path (1.5 m wide) across the forest at y = 30 m, as the reader returns a segment layer
  const trail = {
    featureCount: 1,
    kind: [1],
    block: [0],
    partOffsets: [0, 1],
    vertexOffsets: [0, 2],
    x: [0, 2000],
    y: [300, 300],
    roles: [0],
    columns: { class: [13], subclass: [0], spans: [[4, 30, 0, 1]] } // widened to 3 m
  }
  const pieces = ribbonPieces(trail, [0], 0.1)
  assert.deepEqual(pieces, [[0, 300, 2000, 300, 15]])
  const clear = ribbonClearance(pieces)
  const trees = placeTrees(layer, all(layer), 200, clear)
  const every = placeTrees(layer, all(layer), 200)
  assert.ok(every.some(t => Math.abs(t.y - 300) <= 15), 'the grid puts candidates on the trail')
  assert.equal(trees.filter(t => Math.abs(t.y - 300) <= 15).length, 0)
  assert.ok(trees.some(t => t.y < 285) && trees.some(t => t.y > 315))
})

test('trees are kept off water and buildings', async () => {
  const city = await golden()
  const layer = city.layers.find(l => l.name === 'green_areas')
  const pond = { featureCount: 1, partOffsets: [0, 1], vertexOffsets: [0, 4], x: [0, 600, 600, 0], y: [0, 0, 600, 600], roles: [0] }
  const trees = placeTrees(layer, all(layer), 200, polygonClearance(pond, [0]))
  assert.equal(trees.filter(t => t.x < 600 && t.y < 600).length, 0)
})

// A green layer of forest polygons, rings of [x, y] in units.
function forests (rings) {
  const x = []; const y = []; const vertexOffsets = [0]
  for (const ring of rings) {
    for (const [px, py] of ring) { x.push(px); y.push(py) }
    vertexOffsets.push(x.length)
  }
  return { featureCount: rings.length, kind: rings.map(() => 3), block: rings.map(() => 0), partOffsets: rings.map((_, i) => i).concat(rings.length), vertexOffsets, x, y, roles: rings.map(() => 0), columns: {} }
}

const key = t => `${t.i},${t.j},${t.x},${t.y}`

test('Forest across a border', () => {
  // one forest, and the same forest cut by x = 1 000 into two pieces
  const whole = forests([[[0, 0], [2000, 0], [2000, 1500], [0, 1500]]])
  const pieces = forests([[[0, 0], [1000, 0], [1000, 1500], [0, 1500]], [[1000, 0], [2000, 0], [2000, 1500], [1000, 1500]]])
  const a = placeTrees(whole, [0], 37)
  const b = placeTrees(pieces, [0, 1], 37)
  assert.deepEqual(b.map(key), a.map(key))
  assert.equal(new Set(b.map(key)).size, b.length)
})

test('a candidate exactly on a border is placed once', () => {
  // cell (0, 0) at step 200 has its candidate at (0, 0): pieces meet at x = 0
  const pieces = forests([[[-500, -500], [0, -500], [0, 500], [-500, 500]], [[0, -500], [500, -500], [500, 500], [0, 500]]])
  const trees = placeTrees(pieces, [0, 1], 200).filter(t => t.i === 0 && t.j === 0)
  assert.equal(trees.length, 1)
})

test('Road of the neighbouring tile', () => {
  // a road ribbon 3 m east of the border, from another tile, keeps trees off it
  const forest = forests([[[0, 0], [1000, 0], [1000, 1000], [0, 1000]]])
  const road = ribbonClearance([[1030, -100, 1030, 1100, 40]])
  const trees = placeTrees(forest, [0], 37, road)
  assert.ok(trees.every(t => Math.abs(t.x - 1030) > 40))
})

test('Building reaching into a forest', () => {
  const forest = forests([[[1000, 0], [2000, 0], [2000, 1000], [1000, 1000]]])
  const building = forests([[[800, 200], [1300, 200], [1300, 600], [800, 600]]])
  const trees = placeTrees(forest, [0], 37, polygonClearance(building, [0]))
  assert.ok(trees.length > 0)
  assert.ok(trees.every(t => !(t.x > 800 && t.x < 1300 && t.y > 200 && t.y < 600)))
})

test('the pinned candidates hold with a scene origin other than (0, 0)', () => {
  // the forest given less a scene origin: the same cells, the same candidates, moved
  const origin = [37 * 100, -37 * 100]
  const ring = [[-1000, -1000], [5000, -1000], [5000, 5000], [-1000, 5000]]
  const atOrigin = placeTrees(forests([ring]), [0], 37)
  const moved = placeTrees(forests([ring.map(([x, y]) => [x - origin[0], y - origin[1]])]), [0], 37, () => false, origin)
  assert.deepEqual(moved.map(t => [t.i, t.j, t.x + origin[0], t.y + origin[1], t.size]), atOrigin.map(t => [t.i, t.j, t.x, t.y, t.size]))
  for (const [i, j, step, x, y] of PINNED.filter(p => p[2] === 37)) {
    const found = moved.find(t => t.i === i && t.j === j)
    if (found) assert.deepEqual([found.x + origin[0], found.y + origin[1]], [x, y])
  }
})

test('trees that stand in squares are struck out as the clearances would leave them out', () => {
  const layer = forests([[[0, 0], [9000, 0], [9000, 7000], [0, 7000]]])
  const trees = placeTrees(layer, [0], 90)
  const houses = forests(Array.from({ length: 60 }, (_, k) => { const [x, y] = [(k * 1973) % 9000 - 300, (k * 3571) % 7000 - 200]; return [[x, y], [x + 420, y + 60], [x + 380, y + 500], [x - 20, y + 300]] }))
  const roads = Float64Array.from(Array.from({ length: 40 }, (_, k) => [(k * 2741) % 9000, (k * 1229) % 7000, (k * 4513) % 9000, (k * 3331) % 7000, 20 + k]).flat())
  const [inside, on] = [polygonClearance(houses, all(houses)), ribbonClearance(roads)]
  for (const cell of [250, 1000, 20000]) {
    const standing = new Standing(trees, cell)
    standing.clearPolygons(houses, all(houses))
    standing.clearRibbons(roads)
    const left = standing.left()
    assert.ok(left.length > 1000 && left.length < trees.length - 1000)
    assert.deepEqual(left, trees.filter(({ x, y }) => !inside(x, y) && !on(x, y)))
  }
  assert.ok(new Standing(trees).beside(houses, 5))
  assert.ok(!new Standing(trees).beside(forests([[[20000, 0], [21000, 0], [21000, 900]]]), 0, 600))
  assert.deepEqual(new Standing([]).left(), [])
  const some = new Standing([{ x: 1, y: 2 }, { x: 5, y: 2 }])
  some.clear((x, y) => x < 3 && y === 2)
  assert.deepEqual(some.left(), [{ x: 5, y: 2 }])
})
