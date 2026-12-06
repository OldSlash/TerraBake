// Tests of viewer/infrastructure.js: node --test "viewer/**/*.test.mjs"
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { readCity } from './reader.js'
import {
  AREA_COLOURS, LINE_COLOURS, LINE_HEIGHT_M, LINE_WIDTH_M, TOWER_COLOUR, TOWER_HEIGHT_M, TOWER_WIDTH_M,
  classOf, drawnAs, infrastructureGeometry
} from './infrastructure.js'
import { layerDrawn } from './params.js'
import { ORDER } from './order.js'

const here = dirname(fileURLToPath(import.meta.url))

async function golden () {
  const data = await readFile(join(here, '..', 'testdata', 'golden', 'infrastructure.city.parquet'))
  const city = await readCity(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength))
  return { layer: city.layers.find(l => l.name === 'infrastructure'), unit: city.header.unit_m }
}

const bounds = (packed, axis) => {
  const values = []
  for (let i = axis; i < packed.positions.length; i += 3) values.push(packed.positions[i])
  return [Math.min(...values), Math.max(...values)]
}

test('the golden file: kinds read as type and class, what is drawn per feature', async () => {
  const { layer } = await golden()
  assert.deepEqual([0, 1, 2].map(f => classOf(layer, f)), [['power', 'power_tower'], ['power', 'power_line'], ['bridge', 'bridge']])
  assert.deepEqual([0, 1, 2].map(f => drawnAs(layer, f)), ['tower', 'line', 'area'])
  // a point and a line of types nothing is drawn for
  assert.equal(drawnAs(layer, 3), null)
  assert.equal(drawnAs(layer, 4), null)
})

test('the golden file: counts, a column 42 m high, a ribbon at the line height, an area with its hole', async () => {
  const { layer, unit } = await golden()
  const built = infrastructureGeometry(layer, unit)
  assert.deepEqual(built.counts, { read: 5, areas: 1, lines: 1, towers: 1, not_drawn: 2 })
  // the tower: four sides (8 triangles) and a top (2), 42 m high, TOWER_WIDTH_M wide, grey
  assert.equal(built.towers.triangles, 10)
  assert.deepEqual(bounds(built.towers, 1), [0, 42])
  const [west, east] = bounds(built.towers, 0)
  assert.ok(Math.abs(east - west - TOWER_WIDTH_M) < 1e-4)
  assert.deepEqual(Array.from(built.towers.colours.subarray(0, 3)), TOWER_COLOUR)
  // the two parts of the line: a ribbon each, hanging at the power height
  assert.equal(built.lines.triangles, 6)
  assert.deepEqual(bounds(built.lines, 1), [LINE_HEIGHT_M.power, LINE_HEIGHT_M.power])
  assert.deepEqual(Array.from(built.lines.colours.subarray(0, 3)), LINE_COLOURS.power)
  assert.ok(LINE_WIDTH_M.power < 1)
  // the bridge outline: flat at 0, its hole open (a ring of triangles, none inside the hole)
  assert.ok(built.flat.triangles >= 8)
  assert.deepEqual(bounds(built.flat, 1), [0, 0])
  assert.deepEqual(Array.from(built.flat.colours.subarray(0, 3)), AREA_COLOURS.bridge)
  for (let t = 0; t < built.flat.triangles; t++) {
    let cx = 0
    let cz = 0
    for (let k = 0; k < 3; k++) {
      const v = built.flat.index[3 * t + k]
      cx += built.flat.positions[3 * v] / 3
      cz += -built.flat.positions[3 * v + 2] / 3
    }
    const inHole = cx > 150 && cx < 250 && cz > 150 && cz < 200
    assert.ok(!inHole, `triangle ${t} centred in the hole`)
  }
})

test('a tower with no stated height takes the height of its class', async () => {
  const { layer, unit } = await golden()
  const bare = { ...layer, columns: { ...layer.columns, height_dm: layer.columns.height_dm.map(() => 0) } }
  const built = infrastructureGeometry(bare, unit)
  assert.deepEqual(bounds(built.towers, 1), [0, TOWER_HEIGHT_M.power_tower])
})

test('a layer of street furniture only draws nothing and counts what it read', async () => {
  const { layer, unit } = await golden()
  // the golden's last two features (a point and a line of undrawn types) as a layer of their own
  const furniture = {
    featureCount: 2,
    kind: layer.kind.slice(3),
    partOffsets: Uint32Array.from([0, 1, 2]),
    vertexOffsets: Uint32Array.from([0, 1, 3]),
    roles: layer.roles.slice(layer.partOffsets[3]),
    x: layer.x.slice(layer.vertexOffsets[layer.partOffsets[3]]),
    y: layer.y.slice(layer.vertexOffsets[layer.partOffsets[3]]),
    columns: { height_dm: layer.columns.height_dm.slice(3) }
  }
  const built = infrastructureGeometry(furniture, unit)
  assert.deepEqual(built.counts, { read: 2, areas: 0, lines: 0, towers: 0, not_drawn: 2 })
  assert.equal(built.flat.triangles + built.lines.triangles + built.towers.triangles, 0)
})

test('?layers= names the layer to draw it; the order puts the flat structures over water', () => {
  assert.equal(layerDrawn(null, 'infrastructure'), true)
  assert.equal(layerDrawn(['buildings'], 'infrastructure'), false)
  assert.equal(layerDrawn(['buildings', 'infrastructure'], 'infrastructure'), true)
  assert.ok(ORDER.infrastructure > ORDER.water && ORDER.infrastructure < ORDER.ribbons)
})
