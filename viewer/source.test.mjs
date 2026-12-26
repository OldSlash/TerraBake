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
