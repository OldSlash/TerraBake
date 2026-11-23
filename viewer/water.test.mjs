// Tests of viewer/water.js: node --test "viewer/**/*.test.mjs"
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { readCity } from './reader.js'
import { waterAreaGeometry, waterLineGeometry, WATER_LINE_WIDTH } from './water.js'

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
