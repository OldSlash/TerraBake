// A column whose rows are lists of whole numbers, held as one array of all of them and where each
// ends. A list of its own for every row of a city are a hundred thousand small objects in every thread
// that reads the layer; here the list of a row is made when it is asked for and is gone after.

const start = (ends, f) => (f ? ends[f - 1] : 0)

export class Lists {
  /** `ends`: per row the end of its list among `values`; `own`: row -> a list in its place. */
  constructor (ends, values, own = null) {
    Object.assign(this, { ends, values, own, length: ends.length })
  }

  get (f) {
    if (this.own?.has(f)) return this.own.get(f)
    const from = start(this.ends, f)
    const out = new Array(this.ends[f] - from)
    for (let k = 0; k < out.length; k++) out[k] = this.values[from + k]
    return out
  }

  set (f, list) { (this.own ??= new Map()).set(f, list) }

  /** The same with every list among `values`. */
  flat () {
    if (!this.own?.size) return this
    const rows = new Uint32Array(this.length)
    for (let f = 0; f < rows.length; f++) rows[f] = f
    return Lists.joined([this], rows, new Uint8Array(rows.length), rows, Infinity, [])
  }

  * [Symbol.iterator] () { for (let f = 0; f < this.length; f++) yield this.get(f) }

  /** The lists of the rows `rows` one after the other: row k is `row[k]` of `columns[from[k]]`, each a Lists, and from
   * `whole` on the list `values[k - whole]`. */
  static joined (columns, rows, from, row, whole, values) {
    const count = rows.length
    const ends = new Uint32Array(count)
    let n = 0
    for (let i = 0; i < count; i++) {
      const k = rows[i]
      if (k >= whole) n += values[k - whole].length
      else {
        const { ends: own, own: other } = columns[from[k]]
        const f = row[k]
        n += other?.has(f) ? other.get(f).length : own[f] - (f ? own[f - 1] : 0)
      }
      ends[i] = n
    }
    const out = new Float64Array(n)
    n = 0
    for (let i = 0; i < count; i++) {
      const k = rows[i]
      const lists = k < whole ? columns[from[k]] : null
      const f = row[k]
      const list = lists ? lists.own?.get(f) : values[k - whole]
      if (list) for (let j = 0; j < list.length; j++) out[n++] = list[j]
      else for (let j = f ? lists.ends[f - 1] : 0, end = lists.ends[f]; j < end; j++) out[n++] = lists.values[j]
    }
    return new Lists(ends, out)
  }

  /** The lists `read(k)` gives for each of `count` rows: a list, or [Lists, row] of them. */
  static of (count, read) {
    const ends = new Uint32Array(count)
    let n = 0
    for (let k = 0; k < count; k++) {
      let [lists, f] = read(k)
      if (lists instanceof Lists && !lists.own?.has(f)) n += lists.ends[f] - start(lists.ends, f)
      else n += (lists instanceof Lists ? lists.own.get(f) : read(k)).length
      ends[k] = n
    }
    const values = new Float64Array(n)
    let at = 0
    for (let k = 0; k < count; k++) {
      const [lists, f] = read(k)
      if (lists instanceof Lists && !lists.own?.has(f)) for (let i = start(lists.ends, f); i < lists.ends[f]; i++) values[at++] = lists.values[i]
      else for (const v of lists instanceof Lists ? lists.own.get(f) : read(k)) values[at++] = v
    }
    return new Lists(ends, values)
  }
}

/** A column of yes and no, a byte a row. */
export class Flags extends Uint8Array {}

/** A column in which no row has a value, as the keys of cut lines are where no line was cut. */
export class Nulls {
  constructor (length) { this.length = length }
}

/** The columns `parts` one after the other as an array of numbers like them, or null where they are not all
 * of one kind of it. */
export function joinNumbers (parts) {
  if (parts.every(p => p instanceof Nulls)) return new Nulls(parts.reduce((n, p) => n + p.length, 0))
  const Kind = [Int32Array, Flags].find(Kind => parts.every(p => p instanceof Kind))
  if (!Kind) return null
  const out = new Kind(parts.reduce((n, p) => n + p.length, 0))
  parts.reduce((at, p) => { out.set(p, at); return at + p.length }, 0)
  return out
}

/** The rows `features` of a column, in their order, as a column of its kind. */
export function pickRows (column, features) {
  if (column instanceof Lists) return Lists.of(features.length, k => (column.own?.has(features[k]) ? column.own.get(features[k]) : [column, features[k]]))
  if (column instanceof Nulls) return new Nulls(features.length)
  // a list too: `Array.from` makes an object for every row on the way
  const out = new column.constructor(features.length)
  for (let k = 0; k < out.length; k++) out[k] = column[features[k]]
  return out
}

/** The list of row `f` of a column, however it is held. */
export const listOf = (column, f) => (column instanceof Lists ? column.get(f) : column instanceof Nulls ? null : column[f])

/** How long that list is, 0 where there is none. */
export const lengthOf = (column, f) => (column instanceof Lists && !column.own?.has(f) ? column.ends[f] - start(column.ends, f) : column ? listOf(column, f)?.length ?? 0 : 0)

/** A column whose rows can be given other lists without the given one changing. */
export const ownLists = column => (column instanceof Lists ? new Lists(column.ends, column.values, column.own && new Map(column.own)) : [...column])

export function setList (column, f, list) {
  if (column instanceof Lists) column.set(f, list)
  else column[f] = list
}
