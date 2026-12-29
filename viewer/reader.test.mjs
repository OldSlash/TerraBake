// Tests of viewer/reader.js: node --test viewer/
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { readCity, dumpCity, dumpValue, crc32, CityFileError, WALL_KINDS, HEIGHT_SOURCES, LAND_USE_KINDS, LAYER_NAMES, LAYER_COLUMNS, TERRAIN_POINT_KINDS, ROLE_NAMES, INFRASTRUCTURE_CLASSES, INFRASTRUCTURE_TYPES, placeError, tileError, tileGridError, PIECE_COLUMNS, cutAnchorsError, cutAnchorsCountError, offGroundCutEnds, anchorlessRowsError, anchorlessRowsCountError } from './reader.js'

const here = dirname(fileURLToPath(import.meta.url))
const golden = join(here, '..', 'testdata', 'golden')
const damagedDir = join(here, '..', 'testdata', 'damaged')
const TILE_NAMES = ['tile_point', 'tile_grid', 'tile_handmade', 'tile_anchors']
const NAMES = ['handmade', 'full', 'buildings', 'former_tool', 'segments', 'water', 'green', 'walls', 'land_use', 'road_points', 'terrain', 'infrastructure', ...TILE_NAMES, 'joined', 'graph', 'tile_graph', 'corrected']

async function load (name) {
  const data = await readFile(join(golden, `${name}.city.parquet`))
  return new Uint8Array(data)
}

const buffer = bytes => bytes.slice().buffer

async function outcome (bytes) {
  try {
    await readCity(buffer(bytes))
    return 'ok'
  } catch (error) {
    if (error instanceof CityFileError) return 'error'
    throw error
  }
}

// mulberry32: a small seeded generator, so every run is the same
function random (seed) {
  return () => {
    seed |= 0
    seed = (seed + 0x6D2B79F5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

test('dump values', () => {
  assert.equal(dumpValue(0.1), 'f64:3fb999999999999a')
  assert.equal(dumpValue(2000), '2000')
  assert.equal(dumpValue(-0), '0')
  assert.equal(dumpValue(2 ** 53), 'f64:4340000000000000')
  assert.equal(dumpValue('a"\\\n\u0001é'), '"a\\"\\\\\\n\\u0001é"')
})

test('crc32 of a known string', () => {
  assert.equal(crc32(new TextEncoder().encode('123456789')), 0xCBF43926)
})

for (const name of NAMES) {
  test(`golden file ${name} dumps as written by hand`, async () => {
    const expected = await readFile(join(golden, `${name}.dump`), 'utf8')
    const city = await readCity(buffer(await load(name)))
    assert.equal(dumpCity(city), expected)
  })

  test(`golden file ${name} truncated at every byte is refused`, async () => {
    const bytes = await load(name)
    for (let cut = 0; cut < bytes.length; cut++) {
      assert.equal(await outcome(bytes.subarray(0, cut)), 'error', `cut at ${cut}`)
    }
  })

  test(`golden file ${name}: a changed byte in each row group names it`, async () => {
    const bytes = await load(name)
    const city = await readCity(buffer(bytes))
    for (const [index, group] of city.rowGroups.entries()) {
      for (const offset of [group.start, group.start + (group.length >> 1), group.start + group.length - 1]) {
        const damaged = bytes.slice()
        damaged[offset] ^= 1
        await assert.rejects(readCity(buffer(damaged)), error => error instanceof CityFileError && error.message.includes(`row group ${index} `))
      }
    }
  })
}

test('a span outside its feature is refused', async () => {
  const data = await readFile(join(here, '..', 'testdata', 'damaged', 'spans-outside.city.parquet'))
  await assert.rejects(readCity(buffer(new Uint8Array(data))), error => error instanceof CityFileError && error.message.includes("a span lies outside its feature's vertices"))
})

test('the road graph reads back: node vertices and numbers per row', async () => {
  const city = await readCity(buffer(await load('graph')))
  const segments = city.layers.find(l => l.name === 'segments')
  assert.deepEqual(segments.columns.node_vertex[0], [0, 1, 2])
  assert.deepEqual(segments.columns.node[2], [2, 4])
  assert.deepEqual(segments.columns.node[3], [5, 5])
  const plain = city.layers.find(l => l.name === 'segments')
  assert.ok(plain.columns.node)
  const without = (await readCity(buffer(await load('segments')))).layers.find(l => l.name === 'segments')
  assert.equal(without.columns.node, undefined)
  assert.equal(without.columns.node_vertex, undefined)
})

const GRAPH_REFUSALS = {
  'node-outside': "a node lies outside its feature's vertices",
  'node-order': 'node vertices are not in increasing order',
  'node-lengths': 'node vertices and node numbers differ in length',
  'node-alone': 'columns are not both there',
  'node-negative': 'a node number is negative',
  'node-gap': 'do not first appear as 0, 1, 2'
}

for (const [variant, message] of Object.entries(GRAPH_REFUSALS)) {
  test(`the damaged graph variant ${variant} is refused`, async () => {
    const data = await readFile(join(damagedDir, `graph-${variant}.city.parquet`))
    await assert.rejects(readCity(buffer(new Uint8Array(data))), error => error instanceof CityFileError && error.message.includes(message))
  })
}

test('heights of the wrong length are refused', async () => {
  const data = await readFile(join(here, '..', 'testdata', 'damaged', 'heights-wrong.city.parquet'))
  await assert.rejects(readCity(buffer(new Uint8Array(data))), error => error instanceof CityFileError && error.message.includes("a feature's heights are neither empty nor one per vertex"))
})

test('heights and the one-way flag read back', async () => {
  const data = await readFile(join(here, '..', 'testdata', 'golden', 'segments.city.parquet'))
  const city = await readCity(buffer(new Uint8Array(data)))
  const segments = city.layers.find(l => l.name === 'segments')
  assert.deepEqual(segments.columns.zs[0], [0, 33, 65, 65, 65, 0])
  assert.deepEqual(segments.columns.zs[2], [])
  assert.deepEqual(segments.columns.oneway, [true, false, true, false, false])
})

test('walls: kinds, heights and height sources read back', async () => {
  const city = await readCity(buffer(await load('walls')))
  const walls = city.layers.find(l => l.name === 'walls')
  assert.equal(walls.code, 7)
  assert.deepEqual(Array.from(walls.kind, k => WALL_KINDS[k]), ['wall', 'retaining_wall', 'city_wall', 'retaining_wall'])
  // a retaining wall with its class default: 1.0 m, source 3
  assert.equal(walls.columns.height_dm[1], 10)
  assert.equal(HEIGHT_SOURCES[walls.columns.height_source[1]], 'class default')
  assert.deepEqual(Object.keys(HEIGHT_SOURCES), ['0', '1', '2', '3', '4'])
  const dump = dumpCity(city).split('feature 2 ')[1].split('feature 3 ')[0].split('\n')
  assert.ok(dump[0].endsWith('kind 3'))
  assert.ok(dump.includes('attr height_dm 60') && dump.includes('attr height_source 3'))
})

test('land use: a cemetery with a hole, a parking lot without attributes', async () => {
  const city = await readCity(buffer(await load('land_use')))
  const landUse = city.layers.find(l => l.name === 'land_use')
  assert.equal(landUse.code, 8)
  assert.deepEqual(Array.from(landUse.kind, k => LAND_USE_KINDS[k]), ['sport', 'playground', 'education', 'cemetery', 'parking', 'other'])
  const cemetery = 3
  assert.deepEqual(Array.from(landUse.roles.slice(landUse.partOffsets[cemetery], landUse.partOffsets[cemetery + 1])), [0, 1])
  const body = dumpCity(city).split('layer land_use 8 6\n')[1]
  assert.ok(body.split('feature 4 ')[1].split('\n')[0].endsWith('kind 11'))
  assert.ok(!body.split('\n').some(line => line.startsWith('attr')))
})

test('random damage gives a value or the format error, never another error', async () => {
  for (const name of NAMES) {
    const bytes = await load(name)
    for (let seed = 0; seed < 10; seed++) {
      const next = random(seed + 100)
      for (let i = 0; i < 40; i++) {
        let damaged = bytes.slice()
        const changes = 1 + Math.floor(next() * 4)
        for (let c = 0; c < changes; c++) damaged[Math.floor(next() * damaged.length)] = Math.floor(next() * 256)
        if (next() < 0.3) damaged = damaged.subarray(0, Math.floor(next() * damaged.length))
        try {
          await outcome(damaged)
        } catch (error) {
          assert.fail(`seed ${seed}, case ${i}: ${error}`)
        }
      }
    }
  }
})

test('arbitrary bytes are refused', async () => {
  const next = random(7)
  for (let i = 0; i < 200; i++) {
    const length = Math.floor(next() * 400)
    const bytes = new Uint8Array(length)
    for (let j = 0; j < length; j++) bytes[j] = Math.floor(next() * 256)
    assert.equal(await outcome(bytes), 'error')
  }
})

test('dump.mjs prints the dump and refuses a damaged file with exit code 1', async () => {
  const { spawnSync } = await import('node:child_process')
  const tool = join(here, 'tools', 'dump.mjs')
  for (const name of NAMES) {
    const result = spawnSync(process.execPath, [tool, join(golden, `${name}.city.parquet`)], { encoding: 'utf8' })
    assert.equal(result.status, 0)
    assert.equal(result.stdout, await readFile(join(golden, `${name}.dump`), 'utf8'))
  }
  const { mkdtempSync, writeFileSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const bytes = await load('full')
  const damaged = bytes.slice()
  damaged[710] ^= 0xFF
  const path = join(mkdtempSync(join(tmpdir(), 'citymap-')), 'bad.city.parquet')
  writeFileSync(path, damaged)
  const result = spawnSync(process.execPath, [tool, path], { encoding: 'utf8' })
  assert.equal(result.status, 1)
  assert.equal(result.stdout, '')
  assert.match(result.stderr, /^dump: error: row group 1 \(layer buildings, block 1\): checksum mismatch\n$/)
})

test('road points read back, zebra and an unknown marking code, layer absent elsewhere', async () => {
  const city = await readCity(buffer(await load('road_points')))
  const points = city.layers.find(l => l.name === 'road_points')
  assert.equal(points.code, 9)
  assert.deepEqual([...points.kind], [1, 1, 1, 1, 2, 3, 0])
  assert.deepEqual(points.columns.marking, [3, 1, 4, 12, 0, 0, 0])
  const text = dumpCity(city)
  assert.ok(text.includes(['layer road_points 9 7', 'feature 0 block 0 kind 1', 'attr marking 3', ''].join('\n')))
  assert.ok(text.includes('attr marking 12\n'))
  const water = await readCity(buffer(await load('water')))
  assert.equal(water.layers.find(l => l.name === 'road_points'), undefined)
})

test('a layer code no table holds is read as layer<code>', async () => {
  const city = await readCity(buffer(await load('full')))
  assert.ok(city.layers.some(l => l.name === 'layer99' && l.code === 99))
})

test('terrain tables match the spec', () => {
  assert.equal(LAYER_NAMES[10], 'terrain_points')
  assert.deepEqual(LAYER_COLUMNS[10], { zs: 'list' })
  assert.deepEqual(TERRAIN_POINT_KINDS, { 0: 'other', 1: 'peak', 2: 'saddle', 3: 'volcano', 4: 'hill', 5: 'cliff', 6: 'cave_entrance', 7: 'rock' })
  assert.deepEqual([21, 22, 23].map(k => LAND_USE_KINDS[k]), ['rock', 'scree', 'glacier'])
  assert.equal(WALL_KINDS[4], 'cliff')
})

test('terrain points read back in the whole-map block, a cliff and rock kinds, layer absent elsewhere', async () => {
  const city = await readCity(buffer(await load('terrain')))
  const points = city.layers.find(l => l.name === 'terrain_points')
  assert.equal(points.code, 10)
  assert.deepEqual([...points.kind], [1, 2])
  assert.deepEqual([points.x[0], points.y[0]], [1200, -300])
  assert.deepEqual(points.columns.zs, [[31900], []])
  assert.deepEqual([...points.block], [-1, -1])
  const walls = city.layers.find(l => l.name === 'walls')
  assert.deepEqual([[...walls.kind], walls.columns.height_dm, walls.columns.height_source], [[4], [0], [0]])
  const landUse = city.layers.find(l => l.name === 'land_use')
  assert.deepEqual(Array.from(landUse.kind, k => LAND_USE_KINDS[k]), ['rock', 'scree', 'glacier'])
  assert.ok(dumpCity(city).includes('feature 1 block -1 kind 2\nattr zs\n'))
  const plain = await readCity(buffer(await load('walls')))
  assert.equal(plain.layers.find(l => l.name === 'terrain_points'), undefined)
})

test('a terrain point with two elevations is refused, naming the row group', async () => {
  const data = await readFile(join(damagedDir, 'terrain-two-elevations.city.parquet'))
  await assert.rejects(readCity(buffer(new Uint8Array(data))), error => error instanceof CityFileError && error.message.includes('more than one elevation') && error.message.includes('row group 4 (layer terrain_points, block -1)'))
})

test('infrastructure tables match the spec', () => {
  assert.equal(LAYER_NAMES[11], 'infrastructure')
  assert.deepEqual(ROLE_NAMES, { 0: 'outer', 1: 'hole', 2: 'line', 3: 'point' })
  assert.deepEqual(LAYER_COLUMNS[11], { height_dm: 'int' })
  assert.equal(INFRASTRUCTURE_TYPES.length, 18)
  assert.deepEqual(Object.keys(INFRASTRUCTURE_CLASSES).map(Number), Array.from({ length: 145 }, (_, i) => i + 1))
  const spec = { 1: ['aerialway', 'other'], 3: ['aerialway', 'cable_car'], 14: ['airport', 'runway'], 29: ['barrier', 'fence'], 44: ['barrier', 'toll_booth'], 48: ['bridge', 'bridge'], 49: ['bridge', 'bridge_support'], 63: ['manhole', 'manhole'], 68: ['pedestrian', 'bench'], 76: ['pier', 'pier'], 86: ['power', 'power_line'], 88: ['power', 'power_tower'], 94: ['quay', 'quay'], 99: ['tower', 'bell_tower'], 110: ['transit', 'bus_stop'], 116: ['transit', 'platform'], 126: ['transportation', 'street_lamp'], 139: ['waste_management', 'waste_disposal'], 145: ['water', 'weir'] }
  for (const [code, pair] of Object.entries(spec)) assert.deepEqual(INFRASTRUCTURE_CLASSES[code], pair)
})

test('infrastructure reads back with its point, lines and rings, and is absent elsewhere', async () => {
  const city = await readCity(buffer(await load('infrastructure')))
  const layer = city.layers.find(l => l.name === 'infrastructure')
  assert.equal(layer.code, 11)
  assert.deepEqual([...layer.kind], [88, 86, 48, 110, 200])
  assert.deepEqual(layer.columns, { height_dm: [420, 0, 0, 0, 0] })
  assert.deepEqual([...layer.roles], [3, 2, 2, 0, 1, 3, 2])
  assert.deepEqual([layer.x[0], layer.y[0]], [500, 700])
  assert.ok(dumpCity(city).includes('feature 0 block 0 kind 88\nattr height_dm 420\npart point 1\nvertex 500 700\n'))
  const plain = await readCity(buffer(await load('walls')))
  assert.equal(plain.layers.find(l => l.name === 'infrastructure'), undefined)
})

test('damaged infrastructure is refused, naming the row group', async () => {
  const mixed = await readFile(join(damagedDir, 'infrastructure-point-and-line.city.parquet'))
  await assert.rejects(readCity(buffer(new Uint8Array(mixed))), error => error instanceof CityFileError && error.message.includes('mixes point, line') && error.message.includes('row group 0 (layer infrastructure, block 0)'))
  const outside = await readFile(join(damagedDir, 'infrastructure-line-in-land-use.city.parquet'))
  await assert.rejects(readCity(buffer(new Uint8Array(outside))), error => error instanceof CityFileError && error.message.includes('role other than 0 or 1') && error.message.includes('row group 0 (layer land_use, block 0)'))
})

test('a file baked before the anchored system is refused, naming system', () => {
  const old = { format: 'citymap', format_version: 0, unit_m: 0.1, block_m: 2000, origin: [139.6978, 35.6399], m_per_degree: [90520.9, 110953.2], box: [139.6978, 35.6399, 139.8082, 35.7301], blocks_x: 5 }
  assert.match(placeError(old), /system/)
  const system = { projection: 'transverse-mercator', ellipsoid: 'WGS84', longitude_of_origin: 139.753, latitude_of_origin: 35.685, scale_factor: 1 }
  const fine = { ...old, system, extent_m: [-5000, -5000, 5000, 5000], block_min: [-3, -3], blocks_x: 6 }
  assert.equal(placeError(fine), null)
  assert.match(placeError({ ...fine, extent_m: undefined }), /extent_m/)
  assert.match(placeError({ ...fine, block_min: [-3] }), /block_min/)
  assert.match(placeError({ ...fine, system: { ...system, projection: 'mercator' } }), /system/)
})

// --------------------------------------------------------------- tile files and line pieces

const city = async name => readCity(buffer(await load(name)))
const layerOf = (c, name) => c.layers.find(l => l.name === name)
const piece = (layer, f) => ['line_key', 'piece_start_dm', 'cut_start', 'cut_end'].map(name => layer.columns[name][f])

// the dump lines of one feature, from its `feature` line to the next feature or layer
function featureLines (text, layerName, feature) {
  const lines = text.split('\n')
  const start = lines.findIndex(line => line.startsWith(`layer ${layerName} `))
  const begin = lines.findIndex((line, n) => n > start && line.startsWith(`feature ${feature} block `))
  let end = lines.findIndex((line, n) => n > begin && (line.startsWith('feature ') || line.startsWith('layer ')))
  if (end < 0) end = lines.length - 1
  return lines.slice(begin, end)
}

// the tile's corner and edge in units, from the header alone
function square (header) {
  const { tile } = header
  return [tile.corner[0], tile.corner[1], tile.size_m * (1 / header.unit_m)]
}

// every polygon edge whose two ends lie on the same border line of the tile
function borderEdges (header, layer) {
  const [x0, y0, edge] = square(header)
  const found = []
  for (let p = 0; p < layer.vertexOffsets.length - 1; p++) {
    const first = layer.vertexOffsets[p]
    const last = layer.vertexOffsets[p + 1]
    for (let v = first; v < last; v++) {
      const w = v + 1 < last ? v + 1 : first
      const a = [layer.x[v], layer.y[v]]
      const b = [layer.x[w], layer.y[w]]
      const onX = a[0] === b[0] && (a[0] === x0 || a[0] === x0 + edge)
      const onY = a[1] === b[1] && (a[1] === y0 || a[1] === y0 + edge)
      if (onX || onY) found.push([a, b])
    }
  }
  return found
}

test('tile header read', async () => {
  const { header } = await city('tile_handmade')
  assert.equal(header.unit_m, 0.1)
  assert.deepEqual(header.tile, { mode: 'point', size_m: 1000, i: -2, j: 3, corner: [-20000, 30000] })
  assert.equal(header.area, undefined)
})

test('grid tile header read', async () => {
  const { header } = await city('tile_grid')
  assert.equal(header.tile.mode, 'grid')
  assert.equal(header.tile.strip, 139)
  assert.equal(header.system.longitude_of_origin, 139.5)
  assert.equal(header.system.latitude_of_origin, 0)
  assert.ok(header.box[3] < 0)
})

test('a tile file holds one block that is the tile', async () => {
  for (const name of TILE_NAMES) {
    const { header, rowGroups } = await city(name)
    const { tile } = header
    assert.equal(header.block_m, tile.size_m)
    assert.deepEqual(header.block_min, [tile.i, tile.j])
    assert.equal(header.blocks_x, 1)
    const west = tile.i * tile.size_m
    const south = tile.j * tile.size_m
    assert.deepEqual(header.extent_m, [west, south, west + tile.size_m, south + tile.size_m])
    assert.ok(rowGroups.every(group => group.block === 0))
  }
})

test('coordinates from the origin', async () => {
  const water = layerOf(await city('tile_handmade'), 'water_areas')
  assert.deepEqual([water.x[0], water.y[0]], [-20000, 30000])
})

test('building wider than the tile', async () => {
  const c = await city('tile_point')
  const [, , edge] = square(c.header)
  const buildings = layerOf(c, 'buildings')
  const xs = Array.from(buildings.x.slice(buildings.vertexOffsets[1], buildings.vertexOffsets[2]))
  assert.ok(Math.max(...xs) - Math.min(...xs) > edge)
  assert.equal(buildings.block[1], 0)
})

test('tileError names each damage', async () => {
  const { header } = await city('tile_point')
  assert.equal(tileError(header), null)
  const { tile: _, ...plain } = header
  assert.equal(tileError(plain), null)
  const changed = tile => ({ ...header, tile: { ...header.tile, ...tile } })
  assert.equal(tileError(changed({ mode: 'block' })), 'tile.mode is neither point nor grid')
  assert.equal(tileError(changed({ mode: 'grid' })), 'a grid tile has no integer strip')
  assert.equal(tileError(changed({ mode: 'grid', strip: 139.5 })), 'a grid tile has no integer strip')
  assert.equal(tileError(changed({ mode: 'grid', strip: 139 })), null)
  assert.equal(tileError(changed({ size_m: 1000.05 })), 'the tile edge is not a whole number of units')
  const corner = 'tile.corner is not i and j times the edge in units'
  assert.equal(tileError(changed({ i: 2 })), corner)
  assert.equal(tileError(changed({ corner: [-20000, -30001] })), corner)
  assert.equal(tileError(changed({ corner: [-20000] })), corner)
  assert.equal(tileError({ ...header, tile: null }), 'tile is not an object')
})

test('columns in a tile', async () => {
  const c = await city('tile_point')
  for (const name of ['segments', 'water_lines', 'walls']) {
    const layer = layerOf(c, name)
    for (const column of PIECE_COLUMNS) assert.equal(layer.columns[column].length, layer.featureCount, `${name} ${column}`)
  }
  const water = layerOf(c, 'water_lines')
  assert.ok(water.columns.cut_start.every(v => v !== null) && water.columns.cut_end.every(v => v !== null))
})

test('area file without the columns', async () => {
  const segments = layerOf(await city('segments'), 'segments')
  for (const column of PIECE_COLUMNS) assert.equal(segments.columns[column], undefined)
  assert.deepEqual(layerOf(await city('water'), 'water_lines').columns, {})
})

test('piece read back', async () => {
  const segments = layerOf(await city('tile_point'), 'segments')
  assert.deepEqual(piece(segments, 0), [15387582661660835866n, 5000, 1, 0])
})

test('uncut line in a tile read back', async () => {
  const walls = layerOf(await city('tile_point'), 'walls')
  assert.deepEqual(piece(walls, 1), [null, null, 0, 0])
})

test('key above 2^63', async () => {
  const segments = layerOf(await city('tile_point'), 'segments')
  assert.equal(segments.columns.line_key[2], 18351268143890333129n)
  assert.equal(segments.columns.line_key[3], 2n ** 63n)
  assert.equal(layerOf(await city('tile_grid'), 'segments').columns.line_key[2], 2n ** 64n - 1n)
  // stored as a signed 64-bit pattern by the hand-assembled file
  assert.equal(layerOf(await city('tile_handmade'), 'water_lines').columns.line_key[1], 12297829382473034410n)
})

for (const name of TILE_NAMES) {
  test(`${name}: a key without a distance is refused, naming the row group`, async () => {
    const data = new Uint8Array(await readFile(join(damagedDir, `${name}-key-without-distance.city.parquet`)))
    await assert.rejects(readCity(buffer(data)), error => error instanceof CityFileError && /^row group \d+ \(layer \w+, block 0\): a line piece has a key without a distance/.test(error.message))
  })

  test(`${name}: a corner that disagrees is refused`, async () => {
    const data = new Uint8Array(await readFile(join(damagedDir, `${name}-corner-disagrees.city.parquet`)))
    await assert.rejects(readCity(buffer(data)), error => error instanceof CityFileError && error.message === 'tile.corner is not i and j times the edge in units')
  })
}

test('tunnel beginning on the border', async () => {
  const segments = layerOf(await city('tile_point'), 'segments')
  const road = 2
  const last = segments.vertexOffsets[segments.partOffsets[road + 1]] - segments.vertexOffsets[segments.partOffsets[road]] - 1
  assert.equal(segments.columns.cut_end[road], 2)
  const spans = segments.columns.spans[road]
  const tunnels = []
  for (let s = 0; s < spans.length; s += 4) if (spans[s] === 2) tunnels.push(spans.slice(s, s + 4))
  assert.ok(tunnels.some(t => t[2] === last && t[3] === last))
  assert.ok(!tunnels.some(t => t[2] < last && last <= t[3]))
})

test('bridge beginning on the border inside the piece', async () => {
  const segments = layerOf(await city('tile_grid'), 'segments')
  assert.equal(segments.columns.cut_start[2], 2)
  assert.deepEqual(segments.columns.spans[2], [1, 0, 0, 0, 1, 0, 0, 2])
})

test('border edge found', async () => {
  const c = await city('tile_point')
  const [x0, , edge] = square(c.header)
  assert.deepEqual(borderEdges(c.header, layerOf(c, 'water_areas')), [[[x0 + edge, -28000], [x0 + edge, -26000]]])
  const handmade = await city('tile_handmade')
  assert.deepEqual(borderEdges(handmade.header, layerOf(handmade, 'water_areas')), [[[-20000, 30000], [-19000, 30000]], [[-20000, 31000], [-20000, 30000]]])
  const grid = await city('tile_grid')
  assert.equal(borderEdges(grid.header, layerOf(grid, 'green_areas')).length, 4)
})

test('piece in the dump', async () => {
  const lines = featureLines(dumpCity(await city('tile_grid')), 'segments', 1)
  assert.deepEqual(lines.filter(line => PIECE_COLUMNS.includes(line.split(' ')[1])), [
    'attr cut_end 0', 'attr cut_start 1', 'attr line_key 4099652992400148496', 'attr piece_start_dm 5000'
  ])
})

test('uncut line in a tile dumped', async () => {
  const lines = featureLines(dumpCity(await city('tile_point')), 'walls', 1)
  assert.ok(lines.includes('attr line_key null') && lines.includes('attr piece_start_dm null'))
})

test('water dump', async () => {
  const lines = featureLines(dumpCity(await city('water')), 'water_lines', 3)
  assert.ok(lines[0].endsWith('kind 3'))
  assert.ok(!lines.some(line => line.startsWith('attr')))
})

test('water line in a tile dumped', async () => {
  const lines = featureLines(dumpCity(await city('tile_point')), 'water_lines', 1)
  assert.ok(lines[0].endsWith('kind 3'))
  assert.deepEqual(lines.filter(line => line.startsWith('attr')).map(line => line.split(' ')[1]), ['cut_end', 'cut_start', 'line_key', 'piece_start_dm'])
})

test('float in the header', async () => {
  assert.ok(dumpCity(await city('tile_point')).split('\n').includes('header unit_m f64:3fb999999999999a'))
})

test('key in the dump', async () => {
  const lines = dumpCity(await city('tile_point')).split('\n')
  assert.ok(lines.includes('attr line_key 18351268143890333129'))
  assert.ok(!lines.some(line => line.startsWith('attr line_key f64:')))
})

// ----------------------------------------------------------- the extent of a tile file

test('extent of a tile', async () => {
  // the point-mode tile (−2, 3) of 1 000 m
  const { header } = await city('tile_handmade')
  assert.deepEqual([header.tile.i, header.tile.j, header.tile.size_m], [-2, 3, 1000])
  assert.deepEqual(header.extent_m, [-2000, 3000, -1000, 4000])
})

test('extent that disagrees: tileError', async () => {
  // tile (0, 0) of 1 000 m with the extent of two tiles
  const { header } = await city('tile_point')
  const tile = { mode: 'point', size_m: 1000, i: 0, j: 0, corner: [0, 0] }
  const extent = "extent_m is not the tile's square"
  assert.equal(tileError({ ...header, tile, extent_m: [0, 0, 2000, 1000] }), extent)
  assert.equal(tileError({ ...header, tile, extent_m: [0, 0, 1000, 1000] }), null)
  assert.equal(tileError({ ...header, extent_m: [-2000, -3000, 0, -2000] }), extent)
  assert.equal(tileError({ ...header, extent_m: null }), extent)
})

for (const name of TILE_NAMES) {
  test(`${name}: an extent that disagrees is refused`, async () => {
    const data = new Uint8Array(await readFile(join(damagedDir, `${name}-extent-disagrees.city.parquet`)))
    await assert.rejects(readCity(buffer(data)), error => error instanceof CityFileError && error.message === "extent_m is not the tile's square")
  })
}

// ------------------------------------------------------------------------- joined files

// each damaged variant of the golden joined file and the format error it gives
const JOINED_VARIANTS = {
  'both-objects': 'the header holds both tile and tile_grid',
  'extent-off-tiles': 'extent_m does not lie on tile borders',
  'blocks-across-tiles': 'block_m is not a whole number of tile edges'
}

// the tile edge in units, and the extent in units, from a joined file's header alone
const gridEdge = header => header.tile_grid.size_m * (1 / header.unit_m)
const extentUnits = header => header.extent_m.map(v => Math.round(v / header.tile_grid.size_m) * gridEdge(header))

function verticesOf (layer, f) {
  const out = []
  for (let v = layer.vertexOffsets[layer.partOffsets[f]]; v < layer.vertexOffsets[layer.partOffsets[f + 1]]; v++) out.push([layer.x[v], layer.y[v]])
  return out
}

// every polygon edge whose two ends lie on the same tile grid line (x or y a whole multiple
// of the tile edge in units): the set's border, by the reader's rule
function gridLineEdges (header, layer) {
  const n = gridEdge(header)
  const found = []
  for (let p = 0; p < layer.vertexOffsets.length - 1; p++) {
    const first = layer.vertexOffsets[p]
    const last = layer.vertexOffsets[p + 1]
    for (let v = first; v < last; v++) {
      const w = v + 1 < last ? v + 1 : first
      const a = [layer.x[v], layer.y[v]]
      const b = [layer.x[w], layer.y[w]]
      if ((a[0] === b[0] && a[0] % n === 0) || (a[1] === b[1] && a[1] % n === 0)) found.push([a, b])
    }
  }
  return found
}

test('joined header read', async () => {
  const { header } = await city('joined')
  assert.deepEqual(header.tile_grid, { mode: 'point', size_m: 1000 })
  assert.equal(Object.prototype.hasOwnProperty.call(header, 'tile'), false)
  assert.deepEqual(header.extent_m, [-5000, -5000, 5000, 5000])
  assert.equal(gridEdge(header), 10000)
})

test('blocks of the joined file: two tile edges, counted from the origin', async () => {
  const { header } = await city('joined')
  assert.equal(header.block_m, 2 * header.tile_grid.size_m)
  assert.deepEqual(header.block_min, [-3, -3])
  assert.equal(header.blocks_x, 6)
})

test('tileGridError names each damage', async () => {
  const { header } = await city('joined')
  assert.equal(tileGridError(header), null)
  const { tile_grid: _, ...plain } = header
  assert.equal(tileGridError(plain), null)
  const changed = grid => ({ ...header, tile_grid: { ...header.tile_grid, ...grid } })
  const tile = { mode: 'point', size_m: 1000, i: 0, j: 0, corner: [0, 0] }
  assert.equal(tileGridError({ ...header, tile }), 'the header holds both tile and tile_grid')
  assert.equal(tileGridError({ ...header, tile_grid: null }), 'tile_grid is not an object')
  assert.equal(tileGridError(changed({ mode: 'tile' })), 'tile_grid.mode is neither point nor grid')
  assert.equal(tileGridError(changed({ mode: 'grid' })), 'a grid tile_grid has no integer strip')
  assert.equal(tileGridError(changed({ mode: 'grid', strip: 139.5 })), 'a grid tile_grid has no integer strip')
  assert.equal(tileGridError(changed({ mode: 'grid', strip: 139 })), null)
  assert.equal(tileGridError(changed({ size_m: 0 })), 'tile_grid.size_m is not a number above 0')
  assert.equal(tileGridError(changed({ size_m: 1000.05 })), 'the tile edge is not a whole number of units')
  const extent = 'extent_m does not lie on tile borders'
  assert.equal(tileGridError({ ...header, extent_m: [-5000, -5000, 5500, 5000] }), extent)
  assert.equal(tileGridError({ ...header, extent_m: [-5000, -5000, 5000] }), extent)
  assert.equal(tileGridError({ ...header, extent_m: [-3000, -1000, 7000, 2000] }), null)
  const blocks = 'block_m is not a whole number of tile edges'
  for (const block of [1500, 500, 0, '2000']) assert.equal(tileGridError({ ...header, block_m: block }), blocks, String(block))
  assert.equal(tileGridError({ ...header, block_m: 1000 }), null)
  assert.equal(tileGridError({ ...header, block_m: 3000 }), null)
  // a strip's tiles of 500 m at a unit of 0.25 m, blocks of four tiles
  const grid = { ...header, unit_m: 0.25, block_m: 2000, extent_m: [1500, -2000, 3000, -1500], tile_grid: { mode: 'grid', strip: 139, size_m: 500 } }
  assert.equal(tileGridError(grid), null)
  assert.equal(tileGridError({ ...grid, extent_m: [1500, -2000, 3100, -1500] }), extent)
})

test('both objects', async () => {
  const data = new Uint8Array(await readFile(join(damagedDir, 'joined-both-objects.city.parquet')))
  await assert.rejects(readCity(buffer(data)), error => error instanceof CityFileError && error.message === 'the header holds both tile and tile_grid')
})

test('blocks across tiles', async () => {
  // a joined file whose tile edge is 1 500 m and whose block edge is 2 000 m
  const { header } = await city('joined')
  const across = { ...header, block_m: 2000, extent_m: [-4500, -4500, 4500, 4500], tile_grid: { mode: 'point', size_m: 1500 } }
  assert.equal(tileGridError(across), 'block_m is not a whole number of tile edges')
  const data = new Uint8Array(await readFile(join(damagedDir, 'joined-blocks-across-tiles.city.parquet')))
  await assert.rejects(readCity(buffer(data)), error => error instanceof CityFileError && error.message === 'block_m is not a whole number of tile edges')
})

for (const [variant, message] of Object.entries(JOINED_VARIANTS)) {
  test(`joined variant ${variant} is rejected with the format error`, async () => {
    const data = new Uint8Array(await readFile(join(damagedDir, `joined-${variant}.city.parquet`)))
    await assert.rejects(readCity(buffer(data)), error => error instanceof CityFileError && error.message === message)
  })
}

test("forest at the set's border", async () => {
  const c = await city('joined')
  assert.equal(gridEdge(c.header), 10000)
  const forest = layerOf(c, 'green_areas')
  assert.equal(forest.kind[0], 3)
  assert.deepEqual(gridLineEdges(c.header, forest), [[[50000, 11000], [50000, 25000]]])
  // the lake on the south-west corner: its edges along the south and the west border
  assert.deepEqual(gridLineEdges(c.header, layerOf(c, 'water_areas')), [[[-50000, -50000], [-25000, -50000]], [[-50000, -36000], [-50000, -50000]]])
  const [west, south, east, north] = extentUnits(c.header)
  for (const name of ['water_areas', 'green_areas']) {
    for (const [a, b] of gridLineEdges(c.header, layerOf(c, name))) {
      assert.ok((a[0] === b[0] && (a[0] === west || a[0] === east)) || (a[1] === b[1] && (a[1] === south || a[1] === north)))
    }
  }
})

test("line cut at the set's border", async () => {
  const c = await city('joined')
  const segments = layerOf(c, 'segments')
  const road = 2
  const [key, distance, start, end] = piece(segments, road)
  assert.deepEqual([key, distance, start], [16045690984503098046n, 0, 0])
  assert.ok(end === 1 || end === 2)
  const [, south, east] = extentUnits(c.header)
  const points = verticesOf(segments, road)
  assert.equal(points[points.length - 1][0], east)
  // a rail line entering at the south border: its key and the distance of its first vertex
  assert.deepEqual(piece(segments, 0), [9223372036854775809n, 25000, 1, 0])
  assert.equal(verticesOf(segments, 0)[0][1], south)
})

test('line joined at every cut', async () => {
  const c = await city('joined')
  const n = gridEdge(c.header)
  for (const [name, feature] of [['segments', 1], ['water_lines', 0]]) {
    const layer = layerOf(c, name)
    assert.deepEqual(piece(layer, feature), [null, null, 0, 0], name)
    // it crossed two inner tile borders of the set
    const points = verticesOf(layer, feature)
    let crossed = 0
    for (const axis of [0, 1]) {
      const values = points.map(p => p[axis])
      for (let line = Math.floor(Math.min(...values) / n) * n + n; line < Math.max(...values); line += n) crossed++
    }
    assert.equal(crossed, 2, name)
  }
  const segments = layerOf(c, 'segments')
  assert.deepEqual(segments.columns.spans[1], [1, 0, 1, 2])
  assert.deepEqual(segments.columns.zs[1], [0, 60, 60])
})

test('line leaving the set and coming back: two rows of one key', async () => {
  const lines = layerOf(await city('joined'), 'water_lines')
  assert.deepEqual(piece(lines, 1), [11400714819323198485n, 0, 0, 1])
  assert.deepEqual(piece(lines, 2), [11400714819323198485n, 11810, 1, 0])
})

// ------------------------------------------------------------------------- cut anchors

const ANCHOR_VARIANTS = {
  'anchors-too-few': /^cut_anchors holds 4 cut ends, the segment layer 5 off the ground$/,
  'distance-below': /^cut_anchors holds the distance -2, below -1$/,
  'none-with-a-point': /^cut_anchors holds -1 \(no anchor beyond\) with a point other than 0, 0$/,
  'field-without-end': /^cut_anchors is given in a file without a cut end off the ground$/,
  'rows-out-of-order': /^anchorless_rows is not in ascending order without repeats$/,
  'row-past-the-layer': /^anchorless_rows names row 9, and the segment layer holds 5$/,
  'row-cut-at-both-ends': /^anchorless_rows names row 0, which is cut at both ends$/
}

test('golden tile with anchors: each cut end off the ground gets its three integers', async () => {
  const segments = layerOf(await city('tile_anchors'), 'segments')
  assert.deepEqual(offGroundCutEnds(segments), [[0, 0], [0, 1], [1, 1], [2, 1], [4, 1]])
  assert.deepEqual(segments.anchorStart, [[300, -30, 0], null, null, null, null])
  assert.deepEqual(segments.anchorEnd, [[547, 30, 40], [300, 0, 30], [-1, 0, 0], null, [400, 40, 0]])
  // the tunnel's row is listed: its line holds no ground anchor
  assert.deepEqual(segments.anchorless, [false, false, false, false, true])
})

test('every refusal of anchorless_rows, as the native reader gives it', () => {
  const shape = v => anchorlessRowsError({ anchorless_rows: v })
  assert.equal(anchorlessRowsError({}), null)
  assert.equal(shape([4]), null)
  for (const bad of ['4', [], [4.5], { 0: 4 }]) assert.equal(shape(bad), 'anchorless_rows is not a list of integers')
  assert.equal(shape([-1]), 'anchorless_rows holds the row -1, below 0')
  assert.equal(shape([4, 4]), 'anchorless_rows is not in ascending order without repeats')
  const layer = { featureCount: 3, columns: { cut_start: [1, 0, 0], cut_end: [1, 1, 0] } }
  assert.equal(anchorlessRowsCountError({ anchorless_rows: [1] }, layer), null)
  assert.equal(anchorlessRowsCountError({ anchorless_rows: [0] }, layer), 'anchorless_rows names row 0, which is cut at both ends')
  assert.equal(anchorlessRowsCountError({ anchorless_rows: [2] }, layer), 'anchorless_rows names row 2, which has no cut end')
  assert.equal(anchorlessRowsCountError({ anchorless_rows: [3] }, layer), 'anchorless_rows names row 3, and the segment layer holds 3')
  assert.equal(anchorlessRowsCountError({ anchorless_rows: [0] }, null), 'anchorless_rows names row 0, and the segment layer holds 0')
})

test('a file without the field reads as before: no anchor beyond any cut end', async () => {
  const c = await city('tile_point')
  assert.equal(c.header.cut_anchors, undefined)
  const segments = layerOf(c, 'segments')
  assert.ok(offGroundCutEnds(segments).length > 0) // a rail deck cut off the ground
  assert.ok(segments.anchorStart.every(a => a === null) && segments.anchorEnd.every(a => a === null))
})

for (const [variant, message] of Object.entries(ANCHOR_VARIANTS)) {
  test(`cut anchor variant ${variant} is refused with the format error`, async () => {
    const data = new Uint8Array(await readFile(join(damagedDir, `tile_anchors-${variant}.city.parquet`)))
    await assert.rejects(readCity(buffer(data)), error => error instanceof CityFileError && message.test(error.message))
  })
}

test('every refusal of cut_anchors, as the native reader gives it', () => {
  const values = [300, -30, 0, 547, 30, 40, 300, 0, 30, -1, 0, 0]
  const shape = v => cutAnchorsError({ cut_anchors: v })
  assert.equal(cutAnchorsError({}), null)
  assert.equal(shape(values), null)
  for (const bad of ['30', [], [30.5, -30, 0], [30, null, 0], { 0: 30 }]) assert.equal(shape(bad), 'cut_anchors is not a list of integers')
  assert.equal(shape(values.slice(0, 11)), 'cut_anchors does not hold three integers per cut end')
  assert.equal(shape([-2, ...values.slice(1)]), 'cut_anchors holds the distance -2, below -1')
  assert.equal(shape([...values.slice(0, 9), -1, 0, 7]), 'cut_anchors holds -1 (no anchor beyond) with a point other than 0, 0')
  const header = { cut_anchors: values }
  assert.equal(cutAnchorsCountError(header, 4), null)
  assert.equal(cutAnchorsCountError(header, 5), 'cut_anchors holds 4 cut ends, the segment layer 5 off the ground')
  assert.equal(cutAnchorsCountError(header, 0), 'cut_anchors is given in a file without a cut end off the ground')
  assert.equal(cutAnchorsCountError({}, 3), null)
})

test('anchors in the dump: a header line per integer', async () => {
  const text = dumpCity(await city('tile_anchors'))
  const lines = text.split('\n').filter(line => line.startsWith('header cut_anchors.'))
  assert.equal(lines.length, 15)
  assert.ok(lines.includes('header cut_anchors.3 547') && lines.includes('header cut_anchors.9 -1'))
  assert.ok(text.split('\n').includes('header anchorless_rows.0 4'))
  assert.equal(text, (await readFile(join(golden, 'tile_anchors.dump'))).toString('utf8'))
})