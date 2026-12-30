import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { ChangedError, markOf, openSource } from './source.js'
import './tools/words.mjs'

const bytesOf = name => {
  const b = readFileSync(new URL(`../testdata/golden/${name}`, import.meta.url))
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)
}

test('a file is known by all it holds', () => {
  const bytes = Uint8Array.from({ length: 1003 }, (_, k) => k * 7)
  const mark = markOf(bytes.buffer)
  assert.equal(markOf(bytes.slice().buffer), mark)
  for (const k of [0, 500, 999, 1002]) {
    const other = bytes.slice()
    other[k] ^= 1
    assert.notEqual(markOf(other.buffer), mark)
  }
  assert.notEqual(markOf(bytes.buffer.slice(0, 1002)), mark)
})

test('the bytes of a map are let go of and read again, and a changed file is told', async () => {
  const links = { '/a.city.parquet': bytesOf('full.city.parquet') }
  const { fetch } = globalThis
  let asked = 0
  globalThis.fetch = async link => {
    asked++
    return { ok: true, arrayBuffer: async () => links[link].slice(0) }
  }
  try {
    const source = await openSource({ file: '/a.city.parquet' })
    const { buffer } = source.city
    await source.refill()
    assert.equal(asked, 1, 'they are there')
    assert.equal(source.letGo(), true)
    assert.deepEqual([source.city.buffer, source.bytes, buffer.byteLength, source.letGo()], [null, null, 0, false])
    // two that ask at once read them once
    await Promise.all([source.refill(), source.refill()])
    assert.equal(asked, 2)
    assert.deepEqual(new Uint8Array(source.city.buffer), new Uint8Array(links['/a.city.parquet']))
    source.letGo()
    new Uint8Array(links['/a.city.parquet'])[100] ^= 1
    await assert.rejects(source.refill(), error => error instanceof ChangedError && !error.dropped)
    assert.equal(source.city.buffer, null)
  } finally {
    globalThis.fetch = fetch
  }
})

test('a dropped file is read from itself again, and one written since must be dropped again', async () => {
  const bytes = bytesOf('full.city.parquet')
  let there = true
  const file = { name: 'a.city.parquet', arrayBuffer: async () => { if (!there) throw new DOMException('gone', 'NotReadableError'); return bytes.slice(0) } }
  const source = await openSource({}, { name: file.name, buffer: await file.arrayBuffer(), file })
  source.letGo()
  await source.refill()
  assert.equal(source.city.buffer.byteLength, bytes.byteLength)
  source.letGo()
  there = false
  await assert.rejects(source.refill(), error => error instanceof ChangedError && error.dropped && /drop it onto the page again/.test(error.message))
})

// A set of 8 x 1 tiles of 1 km, i -9 to -2 and j -3, all of them the bytes of one, each with its own place in its header.
const textOf = buffer => Buffer.from(buffer).toString('latin1')
const bufferOf = text => Uint8Array.from(Buffer.from(text, 'latin1')).buffer
const setOf = () => {
  const text = textOf(bytesOf('tile_point.city.parquet'))
  const bytes = i => {
    return bufferOf(text.replace('[-20000,', `[${i}0000,`).replace('"i": -2,', `"i": ${i},`).replace('[-2000.0, -3000.0, -1000.0,', `[${i}000.0, -3000.0, ${i + 1}000.0,`))
  }
  const tiles = Object.fromEntries([-9, -8, -7, -6, -5, -4, -3, -2].map(i => [`/set/tiles/${i}_-3.city.parquet`, bytes(i)]))
  const system = { ellipsoid: 'WGS84', latitude_of_origin: 50, longitude_of_origin: 10, projection: 'transverse-mercator', scale_factor: 1 }
  const files = { '/set/set.json': new TextEncoder().encode(JSON.stringify({ mode: 'point', city: {}, size_m: 1000, unit_m: 0.1, system })).buffer, ...tiles }
  const asked = []
  const answer = async link => {
    if (link === '/set/tiles/') return new Response(Object.keys(tiles).map(name => `<a href="${name.split('/').pop()}">x</a>`).join('\n'))
    asked.push(link)
    return { ok: true, arrayBuffer: async () => files[link].slice(0) }
  }
  // what was asked for since the last time, tiles by their i
  const read = () => asked.splice(0).map(link => parseInt(link.split('/').pop())).sort((a, b) => a - b)
  return { files, answer, read }
}
const withFetch = async (answer, act) => {
  const { fetch } = globalThis
  globalThis.fetch = answer
  try { await act() } finally { globalThis.fetch = fetch }
}
const buffers = source => [...source.cities.values()].map(({ city }) => city.buffer)

test('the bytes of a set are let go of and read again, and one baked anew is told', async () => {
  const { files, answer, read } = setOf()
  await withFetch(answer, async () => {
    const params = { file: '/set/set.json', set: true, window: 10000 }
    const source = await openSource(params)
    await source.choose(null, params)
    assert.equal(buffers(source).filter(Boolean).length, 8)
    assert.deepEqual([source.letGo(), source.letGo()], [true, false])
    assert.ok(buffers(source).every(buffer => buffer === null) && source.bytes === null)
    read()
    // two that ask at once read them once; the map as it is asked for again has them too
    await Promise.all([source.refill(), source.refill()])
    assert.deepEqual(read(), [-9, -8, -7, -6, -5, -4, -3, -2])
    assert.ok(buffers(source).every(Boolean))
    source.letGo()
    await source.choose(null, params)
    assert.equal(read().length, 8)
    source.letGo()
    new Uint8Array(files['/set/tiles/-4_-3.city.parquet'])[100] ^= 1
    await assert.rejects(source.choose(null, params), error => error instanceof ChangedError && !error.dropped)
    assert.ok(buffers(source).every(buffer => buffer === null), 'none is there beside the others')
  })
})

test('a set that moves on reads the tiles alone that it has not', async () => {
  const { files, answer, read } = setOf()
  await withFetch(answer, async () => {
    const params = { file: '/set/set.json', set: true, window: 4000 }
    const source = await openSource(params)
    const at = x => source.choose([x, -2500], params, true)
    const tiles = part => part.chosen.map(({ i }) => i)
    assert.deepEqual(tiles(await at(-7000)), [-9, -8, -7, -6])
    source.letGo()
    read()
    const part = await at(-5000)
    assert.deepEqual([tiles(part), read()], [[-7, -6, -5, -4], [-5, -4]])
    // and holds nothing of the others
    assert.equal(source.cities.size, 4)
    assert.ok(part.files.every(({ city }) => city.buffer))
    // with another ground all are read, to be known as the same
    source.letGo()
    await source.choose([-5000, -2500], params)
    assert.deepEqual(read(), [-7, -6, -5, -4])
    // a new tile that is of another bake
    files['/set/tiles/-3_-3.city.parquet'] = bufferOf(textOf(files['/set/tiles/-3_-3.city.parquet']).replaceAll('2099-01-01.0', '2099-02-01.0'))
    await assert.rejects(at(-4000), error => error instanceof ChangedError)
  })
})
