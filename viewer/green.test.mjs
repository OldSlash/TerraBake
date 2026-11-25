// Tests of viewer/green.js: node --test "viewer/**/*.test.mjs"
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { readCity } from './reader.js'
import { greenGeometry, placeTrees, ribbonClearance, polygonClearance, treeCandidate, mix32, FOREST_COLOUR, PARK_COLOUR } from './green.js'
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
