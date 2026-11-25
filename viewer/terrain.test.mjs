// Tests of viewer/terrain.js: node --test "viewer/**/*.test.mjs"
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { CityFileError } from './reader.js'
import { readTerrain, dumpTerrain, decodeBlock, blockPoints, terrainBlocks, blockGrid, gridOver, isTerrainFile } from './terrain.js'

const here = dirname(fileURLToPath(import.meta.url))
const golden = join(here, '..', 'testdata', 'golden')
const NAMES = ['handmade', 'full']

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
