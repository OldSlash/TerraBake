// Tests of viewer/water.js: node --test "viewer/**/*.test.mjs"
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { readCity } from './reader.js'
import { waterAreaGeometry, waterLineGeometry, waterTest, waterTriangles, WATER_LINE_WIDTH } from './water.js'

const here = dirname(fileURLToPath(import.meta.url))

async function golden () {
  const data = await readFile(join(here, '..', 'testdata', 'golden', 'water.city.parquet'))
  const city = await readCity(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength))
  return Object.fromEntries(city.layers.map(l => [l.name, l]))
}

function triangles (g) {
  const out = []
  for (let i = 0; i < g.index.length; i += 3) {
    out.push([0, 1, 2].map(k => {
      const v = g.index[i + k]
      return [g.positions[3 * v], g.positions[3 * v + 1], g.positions[3 * v + 2]]
    }))
  }
  return out
}

const area = t => Math.abs((t[1][0] - t[0][0]) * (t[2][2] - t[0][2]) - (t[2][0] - t[0][0]) * (t[1][2] - t[0][2])) / 2

test('a moat keeps its island open', async () => {
  const { water_areas: layer } = await golden()
  const g = waterAreaGeometry(layer, [0], 0.1)
  const all = triangles(g)
  // a 100 m square with a 60 m square island
  assert.equal(all.length, 8)
  assert.ok(Math.abs(all.reduce((s, t) => s + area(t), 0) - (10000 - 3600)) < 1e-3)
  for (const t of all) {
    const cx = (t[0][0] + t[1][0] + t[2][0]) / 3
    const cz = (t[0][2] + t[1][2] + t[2][2]) / 3
    assert.ok(!(cx > 20 && cx < 80 && cz < -20 && cz > -80), `water over the island at ${cx}, ${cz}`)
    for (const v of t) assert.equal(v[1], 0)
  }
})

test('water lines are as wide as their kind', async () => {
  const { water_lines: layer } = await golden()
  for (let f = 0; f < layer.featureCount; f++) {
    const g = waterLineGeometry(layer, [f], 0.1)
    const p = g.positions
    const width = Math.hypot(p[0] - p[3], p[2] - p[5])
    const kind = ['unknown', 'river', 'stream', 'canal', 'drain', 'ditch', 'other'][layer.kind[f]]
    assert.ok(Math.abs(width - WATER_LINE_WIDTH[kind]) < 1e-4, `${kind}: ${width}`) // float32 positions
    assert.equal(g.triangles, 2)
  }
})

// a lake with an island, and a pond that lies in two parts
const waters = () => {
  const rings = [[[0, 0], [1000, 0], [1000, 1000], [0, 1000]], [[400, 400], [400, 600], [600, 600], [600, 400]], [[2000, 0], [2100, 0], [2100, 100], [2000, 100]], [[2300, 0], [2400, 0], [2400, 100], [2300, 100]]]
  return { featureCount: 2, partOffsets: [0, 2, 4], vertexOffsets: rings.map((_, k) => 4 * k).concat(16), roles: [0, 1, 0, 0], x: rings.flat().map(p => p[0]), y: rings.flat().map(p => p[1]) }
}

test('a place is asked whether it lies in the water: islands do not, nor does what is between two parts', () => {
  const isWet = waterTest(waters(), 0.1)
  assert.deepEqual([[10, 10], [50, 50], [39, 50], [205, 5], [235, 5], [220, 5], [-1, 5], [150, 5]].map(([x, y]) => isWet(x, y)), [true, false, true, true, true, false, false, false])
  assert.equal(waterTest({ featureCount: 0, partOffsets: [0], vertexOffsets: [0], x: [], y: [] }, 0.1)(0, 0), false)
})

test('the triangles of the waters cover them, islands left out, in metres east and north', () => {
  const triangles = waterTriangles(waters(), 0.1)
  assert.ok(triangles instanceof Float32Array)
  let area = 0
  for (let k = 0; k < triangles.length; k += 6) {
    const [ax, ay, bx, by, cx, cy] = triangles.subarray(k, k + 6)
    area += Math.abs((bx - ax) * (cy - ay) - (cx - ax) * (by - ay)) / 2
  }
  assert.ok(Math.abs(area - (10000 - 400 + 200)) < 0.01, `${area}`)
  assert.deepEqual([Math.min(...triangles), Math.max(...triangles)], [0, 240])
})
