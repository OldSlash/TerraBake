// Tests of viewer/mesh.js on the golden city files: node --test "viewer/**/*.test.mjs"
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { readCity } from './reader.js'
import { buildingGeometry, featuresByBlock, polygonsOf, SOURCE_COLOURS } from './mesh.js'

const here = dirname(fileURLToPath(import.meta.url))
const golden = join(here, '..', 'testdata', 'golden')

async function buildings (name) {
  const data = await readFile(join(golden, `${name}.city.parquet`))
  const city = await readCity(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength))
  return { layer: city.layers.find(l => l.name === 'buildings'), unit: city.header.unit_m }
}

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

test('height-source colouring gives each source its colour', async () => {
  const { layer, unit } = await buildings('buildings')
  for (let f = 0; f < layer.featureCount; f++) {
    const source = layer.columns.height_source[f]
    const geometry = buildingGeometry(layer, [f], unit, 'height-source')
    // the first vertex is a wall vertex
    assert.deepEqual([...geometry.colours.subarray(0, 3)], SOURCE_COLOURS[source], `feature ${f} source ${source}`)
  }
  const seen = new Set()
  for (let f = 0; f < layer.featureCount; f++) seen.add(layer.columns.height_source[f])
  assert.deepEqual([...seen].sort(), [0, 1, 2, 3, 4])
})

test('default colouring does not depend on the height source', async () => {
  const { layer, unit } = await buildings('buildings')
  const a = buildingGeometry(layer, [1], unit) // 12.0 m, floors
  const b = buildingGeometry(layer, [0], unit, 'default') // 12.5 m, measured
  assert.notDeepEqual([...a.colours.subarray(0, 3)], SOURCE_COLOURS[2])
  assert.ok(Math.abs(a.colours[0] - b.colours[0]) <= 1)
})

test('features are grouped by block in file order', async () => {
  const { layer } = await buildings('full')
  assert.deepEqual([...featuresByBlock(layer)], [[0, [0, 1]], [1, [2]], [-1, [3]]])
})
