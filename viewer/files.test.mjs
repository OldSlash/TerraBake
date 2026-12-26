import test from 'node:test'
import assert from 'node:assert/strict'
import { mapOf } from './files.js'
import { readWithin } from './source.js'
import './tools/words.mjs'

const files = (...names) => names.map(name => ({ name }))
const named = map => [map.file.name, map.terrain && map.terrain.name]

test('a city file is taken with the terrain that came with it, in any order', () => {
  assert.deepEqual(named(mapOf(files('boston.city.parquet'))), ['boston.city.parquet', null])
  assert.deepEqual(named(mapOf(files('boston.terrain.parquet', 'boston.city.parquet'))), ['boston.city.parquet', 'boston.terrain.parquet'])
  assert.deepEqual(named(mapOf(files('boston-new.city.parquet', 'boston.terrain.parquet'))), ['boston-new.city.parquet', 'boston.terrain.parquet'])
  assert.deepEqual(named(mapOf(files('osaka.city.parquet', 'boston.terrain.parquet', 'osaka.terrain.parquet'))), ['osaka.city.parquet', 'osaka.terrain.parquet'])
})

test('a GLB has its ground in it, and what lies beside a map is passed over', () => {
  assert.deepEqual(named(mapOf(files('boston.glb', 'boston.terrain.parquet'))), ['boston.glb', null])
  assert.deepEqual(named(mapOf(files('boston.NOTICE.txt', 'boston.report.json', 'boston.city.parquet'))), ['boston.city.parquet', null])
})

test('a single file of another name is left to its reader', () => {
  assert.deepEqual(named(mapOf(files('map.parquet'))), ['map.parquet', null])
})

test('what cannot be opened is told', () => {
  assert.throws(() => mapOf(files('set.json')), /opened by its link/)
  assert.throws(() => mapOf(files('boston.terrain.parquet')), /its \.city\.parquet file with it/)
  assert.throws(() => mapOf(files('boston.glb', 'osaka.city.parquet')), /one map is opened at a time, and these are 2: boston\.glb, osaka\.city\.parquet/)
  assert.throws(() => mapOf(files('a.txt', 'b.txt')), /None of these files is a map/)
})

// a GLB as the export writes it: the files it was made from lie before all shapes
function glbWith (files, more = 0) {
  const bin = []
  const bufferViews = []
  let at = 0
  for (const bytes of files) {
    bufferViews.push({ buffer: 0, byteLength: bytes.length, byteOffset: at })
    const pad = -bytes.length & 3
    bin.push(bytes, new Uint8Array(pad))
    at += bytes.length + pad
  }
  bin.push(new Uint8Array(more))
  const source = files.length ? { source: { city: 0, ...(files.length > 1 && { terrain: 1 }) } } : {}
  let json = JSON.stringify({ asset: { version: '2.0', extras: { terrabake: { area: 'x', ...source } } }, bufferViews })
  json = json.padEnd(json.length + (-json.length & 3))
  const head = new Uint32Array([0x46546C67, 2, 28 + json.length + at + more, json.length, 0x4E4F534A])
  const between = new Uint32Array([at + more, 0x004E4942])
  return new Blob([head, json, between, ...bin])
}
const bytesOf = buffer => buffer && [...new Uint8Array(buffer)]

test('of a GLB only the files it was made from are read', async () => {
  const [city, terrain] = [Uint8Array.of(1, 2, 3, 4, 5), Uint8Array.of(9, 8)]
  const blob = glbWith([city, terrain], 4000)
  let read = 0
  // in pieces that end anywhere
  const stream = new ReadableStream({
    async pull (to) {
      const part = new Uint8Array(await blob.slice(read, read + 7).arrayBuffer())
      if (!part.length) return to.close()
      read += part.length
      to.enqueue(part)
    }
  })
  const found = await readWithin(stream)
  assert.deepEqual([bytesOf(found.city), bytesOf(found.terrain), found.bytes], [[1, 2, 3, 4, 5], [9, 8], undefined])
  assert.ok(read < 1000, String(read))
  const flat = await readWithin(glbWith([city]).stream())
  assert.deepEqual([bytesOf(flat.city), flat.terrain], [[1, 2, 3, 4, 5], null])
})

test('a GLB is given whole where it is wanted so or holds no such files, and so is any other file', async () => {
  const [full, bare, other] = [glbWith([Uint8Array.of(1, 2, 3)], 40), glbWith([], 40), new Blob([Uint8Array.of(80, 65, 82, 49, 1, 2, 3)])]
  for (const [blob, shapes] of [[full, true], [bare, false], [other, false], [full.slice(0, 30), false], [full.slice(0, full.size - 42), false]]) {
    const { bytes, city } = await readWithin(blob.stream(), shapes)
    assert.equal(city, undefined)
    assert.deepEqual(bytesOf(bytes), bytesOf(await blob.arrayBuffer()))
  }
})

test('where a server gives parts, only those are asked for that are needed', async () => {
  const blob = glbWith([new Uint8Array(3000).fill(7), Uint8Array.of(9)], 90000)
  const asked = []
  const more = async (from, to) => {
    asked.push([from, to])
    return blob.slice(from, to).stream()
  }
  const found = await readWithin(blob.slice(0, 1000).stream(), false, more, blob.size)
  assert.equal(bytesOf(found.city).length, 3000)
  assert.deepEqual(bytesOf(found.terrain), [9])
  assert.deepEqual([asked.length, asked[0][0], asked[0][1] < 4000], [1, 1000, true])
  const { bytes } = await readWithin(blob.slice(0, 1000).stream(), true, more, blob.size)
  assert.deepEqual([bytes.byteLength, asked.at(-1)], [blob.size, [1000, blob.size]])
})
