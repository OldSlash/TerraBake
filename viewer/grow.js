// Lists of numbers that grow while geometry is worked out, in typed arrays. A plain array of
// millions of numbers takes twice to three times the memory of what it ends up in, and every
// time it grows the old one waits for the collector; here the old block is given back at once,
// where the browser can do that.

const moves = typeof ArrayBuffer.prototype.transfer === 'function'

/** A typed array that grows: `List` is its kind, `room` for how many numbers it begins with. */
export class Grow {
  constructor (List, room = 64) {
    this.list = new List(room)
    this.length = 0
  }

  push (a) {
    const n = this.length
    if (n + 1 > this.list.length) this.#to(2 * n + 2)
    this.list[n] = a
    this.length = n + 1
  }

  push2 (a, b) {
    const n = this.length
    if (n + 2 > this.list.length) this.#to(2 * n + 2)
    const list = this.list
    list[n] = a
    list[n + 1] = b
    this.length = n + 2
  }

  push3 (a, b, c) {
    const n = this.length
    if (n + 3 > this.list.length) this.#to(2 * n + 3)
    const list = this.list
    list[n] = a
    list[n + 1] = b
    list[n + 2] = c
    this.length = n + 3
  }

  /** What was pushed, in an array of its own that is exactly as long; the list is empty after. */
  take () {
    if (this.length !== this.list.length) this.#to(this.length)
    const out = this.list
    this.list = new out.constructor(0)
    this.length = 0
    return out
  }

  #to (room) {
    const { list } = this
    const List = list.constructor
    if (moves) {
      this.list = new List(list.buffer.transfer(room * List.BYTES_PER_ELEMENT))
    } else {
      this.list = new List(room)
      this.list.set(room < list.length ? list.subarray(0, room) : list)
    }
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
