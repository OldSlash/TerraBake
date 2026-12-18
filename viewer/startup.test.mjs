import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { discoverTiles } from './folders.js'
import { CityFileError, crc32, readCity } from './reader.js'
import { segmentGeometry, visibleIndex } from './segments.js'
import { compareFeatures, tilesOfIndex } from './tiles.js'
import { parquetMetadata } from './vendor/hyparquet/src/index.js'

test('a signed tile index replaces the listing and supplies only canonical names', async () => {
  const requests = []
  const tiles = await discoverTiles('grid/135/', async (url, options) => {
    requests.push([url, options])
    return Response.json([[1, 0], [-1, 0], [2, -1]])
  })
  assert.deepEqual(requests, [['grid/135/tile-index.json', { cache: 'no-store' }]])
  assert.deepEqual(tiles.map(t => t.file), ['2_-1.city.parquet', '-1_0.city.parquet', '1_0.city.parquet'])
  assert.equal(tiles[1].terrainFile, '-1_0.terrain.parquet')
  for (const bad of [[], {}, [null], [[1]], [[0, 1, 2]], [[1, 2], [1, 2]], [['../x', 0]], [[0, 1.2]], [[0, 2 ** 31]], [[-2147483649, 0]]]) {
    assert.equal(tilesOfIndex(bad), null)
  }
})

test('old, unreadable and malformed indexes fall back to the folder and propagate listing errors', async () => {
  for (const request of [() => Response.error(), () => { throw Error('offline') }, () => new Response('<html>'), () => Response.json([[1, 2], [3]])]) {
    const tiles = await discoverTiles('tiles/', async url => url === 'tiles/'
      ? new Response('<a href="-1_2.city.parquet">file</a>') : request())
    assert.deepEqual(tiles, [{ i: -1, j: 2, file: '-1_2.city.parquet', terrainFile: '-1_2.terrain.parquet' }])
  }
  await assert.rejects(discoverTiles('tiles/', async () => new Response('', { status: 403 })), /HTTP 403/)
})

test('two corrupt columns in a correctly checksummed group reject together', async () => {
  const bytes = Uint8Array.from(await readFile(new URL('../testdata/golden/buildings.city.parquet', import.meta.url)))
  const [group] = (await readCity(bytes.buffer)).rowGroups
  const columns = parquetMetadata(bytes.buffer).row_groups[0].columns
  for (const column of columns.slice(0, 2)) bytes[Number(column.meta_data.data_page_offset)] = 0
  const footer = Buffer.from(bytes.buffer)
  const offset = footer.indexOf(String(group.crc32), group.start + group.length)
  assert.ok(offset > 0)
  const checksum = crc32(bytes.subarray(group.start, group.start + group.length))
  footer.write(String(checksum).padStart(String(group.crc32).length), offset)
  await assert.rejects(readCity(bytes.buffer), error => error instanceof CityFileError && !/checksum/.test(error.message))
  // Let the Node test runner detect a late unhandled rejection from the second column.
  await new Promise(resolve => setImmediate(resolve))
})

test('the leading vertex shortcut preserves multipart and attribute tie breaks', () => {
  const feature = (parts, kind = 1, value = 0) => ({ parts, roles: parts.map(() => 0), kind, columns: { value } })
  const a = feature([[[1, 2], [0, 3]]])
  const b = feature([[[1], [0]], [[2], [3]]])
  assert.ok(compareFeatures(a, b) < 0)
  assert.ok(compareFeatures(b, feature([[[1, 2], [0, 4]]])) < 0)
  assert.ok(compareFeatures(a, feature(a.parts, 2)) < 0)
  assert.ok(compareFeatures(a, feature(a.parts, 1, 7)) < 0)
  assert.ok(compareFeatures(feature([]), a) < 0)
})

test('tunnel strips are available on demand and reused across class filters', () => {
  const layer = {
    featureCount: 1, kind: [1], block: [0], partOffsets: [0, 1], vertexOffsets: [0, 3],
    x: [0, 100, 200], y: [0, 0, 100], roles: [0],
    columns: { class: [3], subclass: [0], spans: [[2, 0, 0, 2]], zs: [[-70, -70, -70]] }
  }
  const data = segmentGeometry(layer, [0], 0.1)
  assert.equal(data.counts.tunnels, 1)
  assert.equal(data.ground.triangles, 0)
  const ghosts = data.ghosts
  assert.equal(ghosts.triangles, 4)
  assert.equal(visibleIndex(ghosts, new Set([0])).length, 0)
  assert.equal(visibleIndex(data.ghosts, new Set()), ghosts.index)
  assert.equal(data.ghosts, ghosts)
})
