// Lists of numbers that grow while geometry is worked out, in typed arrays. A plain array of
// millions of numbers takes twice to three times the memory of what it ends up in, and every
// time it grows the old one waits for the collector; here the old block is given back at once,
// where the browser can do that.

import { free } from './free.js'

const moves = typeof ArrayBuffer.prototype.transfer === 'function'

// The code of a list, written out twice. The engine makes one code of a line for all the kinds of arrays that ever come by it in a
// thread, whoever made the lists: it is fast for up to four kinds and some twenty times as slow from the fifth on, for all of them.
class Reals {
  constructor (list) {
    this.list = list
    this.length = 0
  }

  push (a) {
    const n = this.length
    if (n + 1 > this.list.length) this.list = resized(this.list, 2 * n + 2)
    this.list[n] = a
    this.length = n + 1
  }

  push2 (a, b) {
    const n = this.length
    if (n + 2 > this.list.length) this.list = resized(this.list, 2 * n + 2)
    const list = this.list
    list[n] = a
    list[n + 1] = b
    this.length = n + 2
  }

  push3 (a, b, c) {
    const n = this.length
    if (n + 3 > this.list.length) this.list = resized(this.list, 2 * n + 3)
    const list = this.list
    list[n] = a
    list[n + 1] = b
    list[n + 2] = c
    this.length = n + 3
  }

  /** Room for so many numbers more, 0 until they are written straight into `list`: where they begin. */
  more (count) {
    const n = this.length
    if (n + count > this.list.length) this.list = resized(this.list, 2 * n + count)
    this.length = n + count
    return n
  }

  /** What was pushed, in an array of its own that is exactly as long; the list is empty after. */
  take () {
    const out = this.length === this.list.length ? this.list : resized(this.list, this.length)
    this.list = new out.constructor(0)
    this.length = 0
    return out
  }
}

class Wholes {
  constructor (list) {
    this.list = list
    this.length = 0
  }

  push (a) {
    const n = this.length
    if (n + 1 > this.list.length) this.list = resized(this.list, 2 * n + 2)
    this.list[n] = a
    this.length = n + 1
  }

  push2 (a, b) {
    const n = this.length
    if (n + 2 > this.list.length) this.list = resized(this.list, 2 * n + 2)
    const list = this.list
    list[n] = a
    list[n + 1] = b
    this.length = n + 2
  }

  push3 (a, b, c) {
    const n = this.length
    if (n + 3 > this.list.length) this.list = resized(this.list, 2 * n + 3)
    const list = this.list
    list[n] = a
    list[n + 1] = b
    list[n + 2] = c
    this.length = n + 3
  }

  /** Room for so many numbers more, 0 until they are written straight into `list`: where they begin. */
  more (count) {
    const n = this.length
    if (n + count > this.list.length) this.list = resized(this.list, 2 * n + count)
    this.length = n + count
    return n
  }

  /** What was pushed, in an array of its own that is exactly as long; the list is empty after. */
  take () {
    const out = this.length === this.list.length ? this.list : resized(this.list, this.length)
    this.list = new out.constructor(0)
    this.length = 0
    return out
  }
}

function resized (list, room) {
  const List = list.constructor
  if (moves) return new List(list.buffer.transfer(room * List.BYTES_PER_ELEMENT))
  const out = new List(room)
  out.set(room < list.length ? list.subarray(0, room) : list)
  return out
}

const codes = new Map([...[Float64Array, Float32Array, Int32Array, Int16Array].map(List => [List, Reals]), ...[Uint32Array, Uint16Array, Uint8Array].map(List => [List, Wholes])])
/** A typed array that grows: `List` is its kind, `room` for how many numbers it begins with. */
export class Grow {
  constructor (List, room = 64) {
    return new (codes.get(List))(new List(room))
  }
}

/**
 * A number kept for each of many keys, whole numbers from 0 to 2^31 - 1: `at(key)` gives the
 * key's place in `values`, which holds `start` when the key is new. Read `values` again after
 * every `at`: it is another array once the table has grown.
 */
export class Kept {
  constructor (start = 0) {
    this.start = start
    this.clear()
  }

  clear () {
    // a table that was large for few keys is not swept again for every few
    if (this.places && this.places.length <= 1024 + 32 * this.count) this.places.fill(0)
    else {
      this.places = new Int32Array(1024) // the key's place in the lists, and 1; 0: none
      this.keys = new Int32Array(512)
      this.values = new Float64Array(512)
    }
    this.count = 0
  }

  at (key) {
    const { places, keys } = this
    const mask = places.length - 1
    let k = Math.imul(key, 0x9e3779b1)
    k = (k ^ (k >>> 15)) & mask
    for (let n = places[k]; n; n = places[k = (k + 1) & mask]) if (keys[n - 1] === key) return n - 1
    if (this.count === keys.length) {
      this.#grow()
      return this.at(key)
    }
    const n = this.count++
    places[k] = n + 1
    keys[n] = key
    this.values[n] = this.start
    return n
  }

  #grow () {
    const { keys, values } = this
    const mask = 4 * keys.length - 1
    const places = this.places = new Int32Array(mask + 1)
    this.keys = new Int32Array(2 * keys.length)
    this.keys.set(keys)
    this.values = new Float64Array(2 * keys.length)
    this.values.set(values)
    for (let n = 0; n < keys.length; n++) {
      let k = Math.imul(keys[n], 0x9e3779b1)
      k = (k ^ (k >>> 15)) & mask
      while (places[k]) k = (k + 1) & mask
      places[k] = n + 1
    }
  }
}

/** Keys, any whole numbers, numbered 0, 1, 2 in the order they first come. A Map of a hundred thousand of them
 * takes several megabytes of the garbage heap, and as much again each time it grows. */
export class Ids {
  constructor () {
    this.places = new Int32Array(1024) // the number of the key there, and 1; 0: none
    this.keys = new Float64Array(512)
    this.size = 0
  }

  /** The number of a key, -1 where it is not known. */
  find (key) {
    const { places, keys } = this
    const mask = places.length - 1
    let k = Math.imul(key | 0, 0x9e3779b1)
    for (k = (k ^ (k >>> 15)) & mask; places[k]; k = (k + 1) & mask) if (keys[places[k] - 1] === key) return places[k] - 1
    return -1
  }

  /** The number of a key, which is known from then on. */
  of (key) {
    const found = this.find(key)
    if (found >= 0) return found
    if (this.size === this.keys.length) this.#grow()
    this.keys[this.size] = key
    this.#put(this.size)
    return this.size++
  }

  #put (id) {
    const { places, keys } = this
    const mask = places.length - 1
    let k = Math.imul(keys[id] | 0, 0x9e3779b1)
    k = (k ^ (k >>> 15)) & mask
    while (places[k]) k = (k + 1) & mask
    places[k] = id + 1
  }

  #grow () {
    const { keys, places } = this
    this.keys = new Float64Array(2 * keys.length)
    this.keys.set(keys)
    this.places = new Int32Array(2 * places.length)
    free(keys, places)
    for (let id = 0; id < this.size; id++) this.#put(id)
  }
}

/**
 * Whole numbers sorted into the squares of a map they lie in. `visit(take)` calls take(key, value) for
 * every one of them, the same each time it is called; they come back in that order.
 */
export class Buckets {
  constructor (visit) {
    const ids = this.ids = new Ids()
    const ends = new Grow(Uint32Array)
    visit(key => {
      const id = ids.of(key)
      if (id === ends.length) ends.push(0)
      ends.list[id]++
    })
    let sum = 0
    for (let id = 0; id < ids.size; id++) ends.list[id] = sum += ends.list[id]
    this.ends = ends.take()
    this.values = new Uint32Array(sum)
    const next = this.ends.map((_, id) => (id ? this.ends[id - 1] : 0))
    visit((key, value) => { this.values[next[ids.find(key)]++] = value })
  }

  /** What lies in a square, in `values` from `from` to before `to`; sets both. */
  at (key) {
    const id = this.ids.find(key)
    this.from = id > 0 ? this.ends[id - 1] : 0
    this.to = id < 0 ? 0 : this.ends[id]
    return id >= 0
  }
}

const KNOWN = 64 // values `Recent` holds: a power of two
/** Values by a number below `count`, of which few are there at a time, in the slots of those that went. */
export class Ends {
  constructor (count) { Object.assign(this, { places: new Int32Array(count), keys: [], values: [], left: [] }) }

  has (n) { return this.places[n] > 0 }

  get (n) { return this.places[n] ? this.values[this.places[n] - 1] : undefined }

  set (n, value) {
    if (!this.places[n]) this.places[n] = this.left.length ? this.left.pop() : this.values.length + 1
    this.keys[this.places[n] - 1] = n
    this.values[this.places[n] - 1] = value
  }

  delete (n) {
    if (!this.places[n]) return
    this.values[this.places[n] - 1] = undefined
    this.keys[this.places[n] - 1] = -1
    this.left.push(this.places[n])
    this.places[n] = 0
  }

  clear () {
    for (const n of this.keys) if (n >= 0) this.places[n] = 0
    this.keys.length = this.values.length = this.left.length = 0
  }
}

/** What was worked out last, a few values by their numbers: of a whole layer they would lie in every thread to its end.
 * (Not a Map whose oldest entry is taken out: what a Map leaves behind when it is laid out anew keeps the next alive.) */
export class Recent {
  constructor () { Object.assign(this, { keys: new Int32Array(KNOWN).fill(-1), values: new Array(KNOWN).fill(undefined) }) }

  get (k) { return this.keys[k & (KNOWN - 1)] === k ? this.values[k & (KNOWN - 1)] : undefined }

  set (k, value) {
    this.keys[k & (KNOWN - 1)] = k
    this.values[k & (KNOWN - 1)] = value
  }

  delete (k) { if (this.get(k) !== undefined) this.set(k, undefined) }
}

/** A function of a number up to `count` that gives an array of 64-bit numbers, worked out once by `make`: all of
 * them lie one after another in one list, since an array of its own takes a hundred bytes and more for two or three. */
export function kept (count, make) {
  const starts = new Int32Array(count).fill(-1)
  const sizes = new Uint32Array(count)
  const all = new Grow(Float64Array)
  const last = new Recent()
  return k => {
    let own = last.get(k)
    if (own) return own
    if (starts[k] >= 0) own = all.list.slice(starts[k], starts[k] + sizes[k])
    else {
      own = make(k)
      const at = all.more(own.length)
      all.list.set(own, at)
      starts[k] = at
      sizes[k] = own.length
    }
    last.set(k, own)
    return own
  }
}
