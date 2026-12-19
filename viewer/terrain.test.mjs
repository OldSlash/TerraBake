// Tests of viewer/terrain.js: node --test "viewer/**/*.test.mjs"
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { CityFileError, readCity } from './reader.js'
import { readTerrain, dumpTerrain, decodeBlock, blockPoints, terrainBlocks, blockGrid, gridOver, isTerrainFile, terrainTileProblem, terrainTileMismatch, tilePoints, anchorFieldsError, cityAnchorCells, terrainAnchorProblem, anchorPoints } from './terrain.js'

const here = dirname(fileURLToPath(import.meta.url))
const golden = join(here, '..', 'testdata', 'golden')
const NAMES = ['handmade', 'full', 'tile_point', 'tile_grid', 'tile_west', 'tile_east', 'tile_anchors']

async function load (name) {
  return new Uint8Array(await readFile(join(golden, `${name}.terrain.parquet`)))
}

const buffer = bytes => bytes.slice().buffer

async function outcome (bytes) {
  try {
    await readTerrain(buffer(bytes))
    return 'ok'
  } catch (error) {
    if (error instanceof CityFileError) return 'error'
    throw error
  }
}

function random (seed) {
  return () => {
    seed |= 0
    seed = (seed + 0x6D2B79F5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

test('decoding a block', () => {
  assert.deepEqual([...decodeBlock([100, 2, 5, -1], 2, 2)], [100, 102, 105, 104])
})

test('last block narrower: blocks counted from the origin', () => {
  assert.equal(blockPoints(2000, 5), 400)
  // a 10 km area around its anchor at 5 m: i from -1000 to 1000
  const grid = gridOver([-5000, -5000, 5000, 5000], 5)
  assert.deepEqual(grid, { i0: -1000, j0: -1000, pointsX: 2001, pointsY: 2001 })
  assert.deepEqual(blockGrid(-1000, -1000, 2001, 2001, 400), { first: [-3, -3], blocksX: 6, blocksY: 6 })
  const blocks = terrainBlocks(-1000, -1000, 2001, 3, 400)
  assert.equal(blocks.length, 6)
  assert.deepEqual(blocks[0], { number: 0, x0: 0, y0: 0, nx: 200, ny: 3 })
  assert.deepEqual(blocks[5], { number: 5, x0: 1800, y0: 0, nx: 201, ny: 3 })
  assert.throws(() => blockPoints(2000, 3), CityFileError)
})

test('terrain file read under Node, point over the sea and counts', async () => {
  const terrain = await readTerrain(buffer(await load('full')))
  assert.equal(terrain.header.format, 'cityterrain')
  assert.equal(terrain.pointsX, 5)
  assert.equal(terrain.sources[2 * 5 + 3], 0)
  assert.equal(terrain.heights[2 * 5 + 3], 0)
  assert.equal(terrain.heights[0], -25)
  assert.equal(terrain.heights[2 * 5 + 2], 30020)
  const counted = terrain.header.sources.reduce((a, s) => a + s.points, 0)
  assert.equal(counted + terrain.sources.filter(s => s === 0).length, 20)
})

test('a city file is not a terrain file', async () => {
  const city = new Uint8Array(await readFile(join(golden, 'full.city.parquet')))
  assert.equal(isTerrainFile(buffer(city)), false)
  assert.equal(isTerrainFile(buffer(await load('full'))), true)
  await assert.rejects(readTerrain(buffer(city)), CityFileError)
})

for (const name of NAMES) {
  test(`golden terrain file ${name} reads as written`, async () => {
    const expected = await readFile(join(golden, `${name}.terrain.dump`), 'utf8')
    assert.equal(dumpTerrain(await readTerrain(buffer(await load(name)))), expected)
  })

  test(`golden terrain file ${name} truncated at every byte is refused`, async () => {
    const bytes = await load(name)
    for (let cut = 0; cut < bytes.length; cut++) {
      assert.equal(await outcome(bytes.subarray(0, cut)), 'error', `cut at ${cut}`)
    }
  })

  test(`golden terrain file ${name}: a changed byte in each block names it`, async () => {
    const bytes = await load(name)
    const terrain = await readTerrain(buffer(bytes))
    for (const [index, group] of terrain.rowGroups.entries()) {
      for (const offset of [group.start, group.start + (group.length >> 1), group.start + group.length - 1]) {
        const damaged = bytes.slice()
        damaged[offset] ^= 1
        await assert.rejects(readTerrain(buffer(damaged)), error => error instanceof CityFileError && error.message.includes(`row group ${index} (block ${group.block})`))
      }
    }
  })

  test(`golden terrain file ${name}: random damage gives a value or the format error`, async () => {
    const next = random(1818)
    const bytes = await load(name)
    for (let i = 0; i < 300; i++) {
      const damaged = bytes.slice()
      const changes = 1 + Math.floor(next() * 3)
      for (let c = 0; c < changes; c++) damaged[Math.floor(next() * damaged.length)] = Math.floor(next() * 256)
      await outcome(damaged)
    }
  })
}

test('dump.mjs prints a terrain dump and refuses a damaged terrain file with exit code 1', async () => {
  const { spawnSync } = await import('node:child_process')
  const { mkdtempSync, writeFileSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const tool = join(here, 'tools', 'dump.mjs')
  for (const name of NAMES) {
    const result = spawnSync(process.execPath, [tool, join(golden, `${name}.terrain.parquet`)], { encoding: 'utf8' })
    assert.equal(result.status, 0)
    assert.equal(result.stdout, await readFile(join(golden, `${name}.terrain.dump`), 'utf8'))
  }
  const bytes = await load('full')
  const path = join(mkdtempSync(join(tmpdir(), 'cityterrain-')), 'bad.terrain.parquet')
  writeFileSync(path, bytes.subarray(0, bytes.length - 20))
  const result = spawnSync(process.execPath, [tool, path], { encoding: 'utf8' })
  assert.equal(result.status, 1)
  assert.equal(result.stdout, '')
  assert.equal(result.stderr.split('\n').length, 2)
})

// ------------------------------------------------------------------------ terrain tiles

test('a terrain tile of 10 m at 5 m: its closed square in one block', async () => {
  const terrain = await readTerrain(buffer(await load('tile_point')))
  assert.deepEqual(terrain.header.tile, { mode: 'point', size_m: 10, i: -2, j: 3 })
  assert.deepEqual(terrain.header.first_point, [-4, 6])
  assert.equal(terrain.pointsX, 3)
  assert.equal(terrain.rowGroups.length, 1)
  assert.equal(tilePoints(1000, 5), 200)
  assert.throws(() => tilePoints(1000, 3), /does not divide the tile edge/)
})

test('golden neighbours share their border column', async () => {
  const west = await readTerrain(buffer(await load('tile_west')))
  const east = await readTerrain(buffer(await load('tile_east')))
  for (let row = 0; row < 3; row++) {
    assert.equal(west.heights[row * 3 + 2], east.heights[row * 3])
    assert.equal(west.sources[row * 3 + 2], east.sources[row * 3])
  }
})

test('Tile header checked: the reader refuses what does not fit the tile', () => {
  const good = {
    tile: { mode: 'point', size_m: 10, i: 2, j: 0 },
    extent_m: [20, 0, 30, 10],
    cell_m: 5,
    block_m: 10,
    first_point: [4, 0],
    points_x: 3,
    points_y: 3,
    blocks_x: 1,
    block_min: [2, 0]
  }
  assert.equal(terrainTileProblem(good), null)
  assert.match(terrainTileProblem({ ...good, first_point: [6, 0] }), /first_point/)
  assert.match(terrainTileProblem({ ...good, points_x: 2 }), /points_x/)
  assert.match(terrainTileProblem({ ...good, tile: { mode: 'grid', size_m: 10, i: 2, j: 0 } }), /tile\.strip/)
  assert.match(terrainTileProblem({ ...good, cell_m: 3 }), /does not divide/)
})

test('Tile of the same place; Neighbouring tile', () => {
  const system = { projection: 'transverse-mercator', ellipsoid: 'WGS84', longitude_of_origin: 139.75, latitude_of_origin: 35.68, scale_factor: 1 }
  const city = { system, tile: { mode: 'point', size_m: 1000, i: 3, j: -1, corner: [30000, -10000] } }
  const terrain = { system: { ...system }, tile: { mode: 'point', size_m: 1000, i: 3, j: -1 } }
  assert.equal(terrainTileMismatch(terrain, city), null)
  assert.equal(terrainTileMismatch({ ...terrain, tile: { ...terrain.tile, i: 4 } }, city), 'tile.i')
  assert.equal(terrainTileMismatch({ ...terrain, system: { ...system, longitude_of_origin: 135.5 } }, city), 'system')
})

// -------------------------------------------------------------------- anchor points

const cityTile = async name => readCity(buffer(new Uint8Array(await readFile(join(golden, `${name}.city.parquet`)))))

test('the golden terrain tile answers its city tile\'s anchors; one points are those of the east tile', async () => {
  const city = await cityTile('tile_anchors')
  const terrain = await readTerrain(buffer(await load('tile_anchors')))
  assert.deepEqual(cityAnchorCells(city, terrain.header.cell_m), [[-1, 0], [2, 1], [1, 2], [2, 1]])
  assert.equal(terrainAnchorProblem(city, terrain.header), null)
  const east = await readTerrain(buffer(await load('tile_east')))
  const [i0, j0] = east.header.first_point
  const at = (i, j) => east.heights[(j - j0) * east.pointsX + (i - i0)] * east.header.height_unit_m
  assert.deepEqual(anchorPoints(terrain.header).get('2,1'), [at(2, 1), at(3, 1), at(2, 2), at(3, 2)])
})

test('Anchor where no terrain is known: a cell of sources -1 is null, its known points first', () => {
  const header = { height_unit_m: 0.1, sources: [{}, {}], anchor_cells: [5, 6, 5, 6, 7, 8], anchor_heights: [0, 0, 0, 0, 10, 20, 30, 40, 50, 0, 0, 0], anchor_sources: [-1, -1, -1, -1, 1, 1, 1, 1, 2, 0, 0, 0] }
  assert.equal(anchorFieldsError(header), null)
  const points = anchorPoints(header)
  assert.deepEqual(points.get('5,6'), [1, 2, 3, 4])
  // points without data from the provider (source 0) are heights of 0, as on the grid
  assert.deepEqual(points.get('7,8'), [5, 0, 0, 0])
  const alone = { ...header, anchor_cells: [5, 6], anchor_heights: [0, 0, 0, 0], anchor_sources: [-1, -1, -1, -1] }
  assert.equal(anchorPoints(alone).get('5,6'), null)
  assert.equal(anchorPoints({ ...alone, anchor_sources: [0, 0, 0, 0] }).get('5,6').join(), '0,0,0,0')
  // -1 for some points only, below -1, or with a height: refused
  assert.equal(anchorFieldsError({ ...alone, anchor_sources: [-1, -1, 0, -1] }), 'anchor_sources holds -1 for some but not all four points of an anchor')
  assert.equal(anchorFieldsError({ ...alone, anchor_sources: [-2, -2, -2, -2] }), "anchor_sources holds -2, outside the header's 2 sources")
  assert.equal(anchorFieldsError({ ...alone, anchor_heights: [5, 0, 0, 0] }), 'anchor_heights holds a height for a point of anchor_sources -1')
})

test('Terrain tile older than its city tile: one anchor more in the city tile is caught', async () => {
  const city = await cityTile('tile_anchors')
  const terrain = await readTerrain(buffer(await load('tile_anchors')))
  const older = { ...terrain.header, anchor_cells: terrain.header.anchor_cells.slice(0, 6), anchor_heights: terrain.header.anchor_heights.slice(0, 12), anchor_sources: terrain.header.anchor_sources.slice(0, 12) }
  assert.equal(terrainAnchorProblem(city, older), 'the city file holds 4 anchors beyond its cuts and its terrain file 3')
  const moved = { ...terrain.header, anchor_cells: [-1, 0, 2, 1, 1, 3, 2, 1] }
  assert.equal(terrainAnchorProblem(city, moved), 'anchor 3 lies in the cell 1, 2 and the terrain file holds 1, 3')
  // a terrain tile baked before the anchors, beside a city tile without them: nothing to answer
  assert.equal(terrainAnchorProblem(await cityTile('tile_point'), (await readTerrain(buffer(await load('tile_point')))).header), null)
})

test('every refusal of the anchor points, as the native reader gives it', async () => {
  const header = (await readTerrain(buffer(await load('tile_anchors')))).header
  const without = name => { const h = { ...header }; delete h[name]; return h }
  assert.equal(anchorFieldsError(header), null)
  assert.equal(anchorFieldsError(without('anchor_sources')), 'the header holds anchor_cells, anchor_heights without anchor_sources')
  assert.equal(anchorFieldsError({ ...header, anchor_heights: [...header.anchor_heights, 1, 2, 3, 4] }), 'anchor_heights and anchor_sources differ in length')
  assert.equal(anchorFieldsError({ ...header, anchor_heights: header.anchor_heights.slice(0, -1), anchor_sources: header.anchor_sources.slice(0, -1) }), 'anchor_heights does not hold four points per anchor')
  assert.equal(anchorFieldsError({ ...header, anchor_cells: header.anchor_cells.slice(0, -1) }), 'anchor_cells does not hold two integers per anchor')
  assert.equal(anchorFieldsError({ ...header, anchor_sources: [3, ...header.anchor_sources.slice(1)] }), "anchor_sources holds 3, outside the header's 2 sources")
  const heights = [...header.anchor_heights]
  heights[6] = 5 // its source is 0
  assert.equal(anchorFieldsError({ ...header, anchor_heights: heights }), 'anchor_heights holds a height for a point of anchor_sources 0')
  assert.equal(anchorFieldsError({ ...header, anchor_cells: [] }), 'anchor_cells is not a list of integers')
  assert.equal(anchorFieldsError({ ...header, anchor_heights: header.anchor_heights.map(h => h + 0.5) }), 'anchor_heights is not a list of integers')
})
