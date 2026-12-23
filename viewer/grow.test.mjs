import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Grow, Kept } from './grow.js'

test('a list holds what was pushed, in an exactly sized array of its own', () => {
  for (const List of [Float32Array, Uint8Array, Uint16Array, Uint32Array]) {
    const grown = new Grow(List, 4)
    const plain = []
    for (let k = 0; k < 1000; k++) {
      grown.push(k * 1.1)
      grown.push2(k, k / 3)
      grown.push3(300 + k, k, 7)
      plain.push(k * 1.1, k, k / 3, 300 + k, k, 7)
    }
    assert.equal(grown.length, plain.length)
    const out = grown.take()
    assert.deepEqual(out, new List(plain))
    assert.equal(out.buffer.byteLength, out.byteLength)
    assert.equal(grown.length, 0)
  }
})

test('an emptied list begins again and leaves what it gave alone', () => {
  const grown = new Grow(Uint32Array, 0)
  assert.deepEqual(grown.take(), new Uint32Array(0))
  grown.push3(1, 2, 3)
  const first = grown.take()
  grown.push(9)
  assert.deepEqual(first, new Uint32Array([1, 2, 3]))
  assert.deepEqual(grown.take(), new Uint32Array([9]))
})

test('a kept number is found again under its key, however many there are', () => {
  const kept = new Kept(-1)
  for (const many of [5000, 3, 700, 0, 2]) {
    const seen = new Map()
    for (let k = 0; k < many; k++) {
      const key = k % 3 === 2 ? 2 ** 31 - 1 - k : (k * 7919) % 100003
      const n = kept.at(key)
      assert.equal(kept.values[n], seen.has(key) ? seen.get(key) : -1)
      kept.values[n] = k
      seen.set(key, k)
    }
    assert.equal(kept.count, seen.size)
    for (const [key, k] of seen) assert.equal(kept.values[kept.at(key)], k)
    kept.clear()
  }
})
