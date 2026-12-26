import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { discoverTiles } from './folders.js'
import { CityFileError, crc32, readCity } from './reader.js'
import { segmentGeometry, visibleIndex } from './segments.js'
import { compareFeatures } from './tiles.js'
import './tools/words.mjs'
import { parquetMetadata } from './vendor/hyparquet/src/index.js'

test('a folder is opened with every tile of its listing, whatever a tile-index.json in it names', async () => {
  const names = []
  for (let k = 0; k < 10; k++) names.push(`${k - 3}_${k % 2}.city.parquet`)
  const listing = [...names, 'tile-index.json'].map(n => `<a href="${n}">${n}</a>`).join('\n')
  const requests = []
  const tiles = await discoverTiles('grid/135/', async url => {
    requests.push(url)
    // an index naming three of the ten tiles, as an earlier native bake wrote one
    if (url.endsWith('tile-index.json')) return Response.json([[-3, 0], [-2, 1], [-1, 0]])
    return new Response(listing)
  })
  assert.deepEqual(requests, ['grid/135/'])
  assert.equal(tiles.length, 10)
  assert.deepEqual(tiles.map(t => t.file).sort(), [...names].sort())
  assert.equal(tiles.find(t => t.i === -1).terrainFile, '-1_0.terrain.parquet')
  await assert.rejects(discoverTiles('tiles/', async () => new Response('', { status: 403 })), /tiles\/ cannot be read: the server answers 403/)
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
