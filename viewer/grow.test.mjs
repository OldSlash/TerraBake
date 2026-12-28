import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Ends, Grow, Kept, Recent } from './grow.js'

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

test('of what was worked out last no more than a few values are held, each under its own number', () => {
  const recent = new Recent()
  for (let k = 0; k < 5000; k++) {
    assert.equal(recent.get(k), undefined)
    recent.set(k, { k })
    assert.equal(recent.get(k).k, k)
    assert.equal(recent.get(k + 64), undefined) // of another number in the same slot
  }
  assert.equal(recent.values.length, 64)
  recent.delete(4999)
  recent.delete(4998 - 64) // gone long ago: what lies there now stays
  assert.deepEqual([recent.get(4999), recent.get(4998).k], [undefined, 4998])
})

test('values that come and go take the slots of those that went', () => {
  const ends = new Ends(1000)
  for (let n = 0; n < 1000; n++) {
    ends.set(n, `end ${n}`)
    if (n >= 3) ends.delete(n - 3)
  }
  assert.deepEqual([ends.has(996), ends.has(997), ends.get(996), ends.get(999)], [false, true, undefined, 'end 999'])
  assert.ok(ends.values.length <= 4, String(ends.values.length))
  ends.set(999, 'another')
  assert.equal(ends.get(999), 'another')
  ends.clear()
  assert.deepEqual([ends.has(999), ends.get(998), ends.values.length], [false, undefined, 0])
  ends.set(5, 'again')
  assert.equal(ends.get(5), 'again')
})

test('no more than four kinds of lists share their code, for the engine writes to a fifth kind some twenty times as slowly', () => {
  const kinds = [Float64Array, Float32Array, Int32Array, Int16Array, Uint32Array, Uint16Array, Uint8Array]
  for (const method of ['push', 'push2', 'push3', 'more']) {
    const shared = new Map()
    for (const List of kinds) { const code = new Grow(List)[method].toString() + Object.getPrototypeOf(new Grow(List)).constructor.name; shared.set(code, (shared.get(code) ?? 0) + 1) }
    assert.ok(Math.max(...shared.values()) <= 4, method)
  }
})
