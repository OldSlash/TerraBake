// A reader of vector tiles (Mapbox Vector Tile 2.1): the layers and attributes asked for, all
// else is passed over. The format is a list of numbered fields, each a varint or so many bytes.
// Pure functions, tested under Node.

const text = new TextDecoder()

/** A tile that cannot be read. */
export class TileError extends Error {}

/** Goes through the fields of bytes[at..end). */
class Fields {
  constructor (bytes, at = 0, end = bytes.length) {
    Object.assign(this, { bytes, at, end })
  }

  get more () { return this.at < this.end }

  varint () {
    let value = 0
    let times = 1
    for (let k = 0; k < 10; k++) {
      if (this.at >= this.end) break
      const b = this.bytes[this.at++]
      value += (b & 127) * times
      if (b < 128) return value
      times *= 128
    }
    throw new TileError('a number runs past its end')
  }

  /** The next field: its number, and `value` of a varint or `from` and `to` of its bytes. */
  next () {
    const tag = this.varint()
    const number = Math.floor(tag / 8)
    const kind = tag & 7
    if (kind === 0) return { number, value: this.varint() }
    const size = kind === 2 ? this.varint() : kind === 5 ? 4 : kind === 1 ? 8 : -1
    const from = this.at
    if (size < 0 || from + size > this.end) throw new TileError('a field reaches outside the tile')
    this.at = from + size
    return { number, from, to: this.at }
  }
}

const signed = n => (n % 2 ? -(n + 1) / 2 : n / 2)

// One of the values of a layer: text, a number or yes and no.
function valueOf (bytes, { from, to }) {
  const fields = new Fields(bytes, from, to)
  let value = null
  while (fields.more) {
    const f = fields.next()
    if (f.number === 1) value = text.decode(bytes.subarray(f.from, f.to))
    else if (f.number === 2 || f.number === 3) {
      const view = new DataView(bytes.buffer, bytes.byteOffset + f.from, f.to - f.from)
      value = f.number === 2 ? view.getFloat32(0, true) : view.getFloat64(0, true)
    } else if (f.number === 6) value = signed(f.value)
    else if (f.number === 7) value = Boolean(f.value)
    else value = f.value
  }
  return value
}

// The parts of a geometry, each [x, y, x, y, …]: points, lines, or rings without the first point again.
function partsOf (bytes, { from, to }) {
  const numbers = new Fields(bytes, from, to)
  const parts = []
  let part = null
  let x = 0
  let y = 0
  while (numbers.more) {
    const command = numbers.varint()
    const what = command & 7
    if (what === 7) continue
    if (what !== 1 && what !== 2) throw new TileError(`unknown command ${what} of a geometry`)
    for (let left = command >> 3; left > 0; left--) {
      x += signed(numbers.varint())
      y += signed(numbers.varint())
      if (what === 1) parts.push(part = [])
      if (!part) throw new TileError('a line without a beginning')
      part.push(x, y)
    }
  }
  return parts
}

function featureOf (bytes, field, keys, values, kept) {
  const fields = new Fields(bytes, field.from, field.to)
  const feature = { type: 0, props: {}, parts: [] }
  while (fields.more) {
    const f = fields.next()
    if (f.number === 3) feature.type = f.value
    else if (f.number === 4) feature.parts = partsOf(bytes, f)
    else if (f.number === 2) {
      const tags = new Fields(bytes, f.from, f.to)
      while (tags.more) {
        const key = keys[tags.varint()]
        const value = values[tags.varint()]
        if (key === undefined || value === undefined) throw new TileError('an attribute that the layer does not hold')
        if (kept.has(key)) feature.props[key] = valueOf(bytes, value)
      }
    }
  }
  return feature
}

/**
 * The layers of a tile named in `wanted`, { layer: [attribute, …] }: { layer: { extent, features } },
 * a feature being { type, props, parts } with type 1 for points, 2 for lines and 3 for polygons, the
 * parts in units of `extent` to the edge of the tile, from its north-western corner. Throws a
 * TileError for bytes that are no whole tile.
 */
export function readTile (bytes, wanted) {
  const layers = {}
  const tile = new Fields(bytes)
  while (tile.more) {
    const field = tile.next()
    if (field.number !== 3) continue
    if (field.from === undefined) throw new TileError('a layer without bytes')
    const inside = new Fields(bytes, field.from, field.to)
    const keys = []
    const values = []
    const found = []
    let name = null
    let extent = 4096
    while (inside.more) {
      const f = inside.next()
      if (f.number === 1) name = text.decode(bytes.subarray(f.from, f.to))
      else if (f.number === 2) found.push(f)
      else if (f.number === 3) keys.push(text.decode(bytes.subarray(f.from, f.to)))
      else if (f.number === 4) values.push(f)
      else if (f.number === 5) extent = f.value
    }
    if (name === null || !(extent > 0)) throw new TileError('a layer without a name or an extent')
    if (!Object.hasOwn(wanted, name)) continue
    const kept = new Set(wanted[name])
    layers[name] = { extent, features: found.map(f => featureOf(bytes, f, keys, values, kept)) }
  }
  return layers
}
