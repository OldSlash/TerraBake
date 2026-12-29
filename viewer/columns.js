// The rows of a city file read straight into typed arrays. The reader (reader.js) makes an object of
// every row and a list of every list, and those stay until the last row is read: a hundred megabytes
// for a few of numbers, in each thread that reads. Here a column goes from its pages into the arrays
// a packed layer holds (prepare.js `packLayer`), number for number the same.
//
// It knows only what the bake writes (plain integers and booleans, lists of integers, one level deep)
// and only sound rows. Whatever else it meets, it gives null and the reader reads it, or tells what
// is wrong with it.
import { parquetHeader } from './vendor/hyparquet/src/column.js'
import { free, freeBut } from './free.js'
import { CORRECTED, INFRASTRUCTURE, LAYER_COLUMNS, LAYER_NAMES, SEGMENTS, TERRAIN_POINTS, compressors, correctedListError, isThere, num } from './reader.js'

class Other extends Error {}
const other = () => { throw new Other('left to the reader') }

// Levels of one or two bits, in runs and in packs of eight.
function levels (bytes, at, end, width, out) {
  let n = 0
  while (n < out.length) {
    let head = 0
    let shift = 0
    for (let more = true; more; shift += 7) {
      if (at >= end || shift > 28) other()
      const byte = bytes[at++]
      head |= (byte & 127) << shift
      more = byte > 127
    }
    const count = head >>> 1
    if (head & 1) {
      const mask = (1 << width) - 1
      for (let k = 0; k < count * width; k++) {
        if (at >= end) { if (n < out.length) other(); break }
        const byte = bytes[at++]
        for (let s = 0; s < 8 && n < out.length; s += width) out[n++] = (byte >> s) & mask
      }
    } else {
      if (at >= end) other()
      const to = Math.min(out.length, n + count)
      out.fill(bytes[at++], n, to)
      if (!count) other()
      n = to
    }
  }
}

const SIZE = { INT32: 4, INT64: 8 }
const ARRAY = { INT32: Int32Array, INT64: BigUint64Array }

/** Where the columns of a file lie in its schema: name -> { type, optional, list }, those only that
 * can be read here. */
export function columnsOf ({ schema }) {
  const out = new Map()
  let leaf = 0
  const REQUIRED = 'REQUIRED'
  for (let k = 1; k < schema.length; k++) {
    const { name, type, repetition_type: repeat, num_children: children, converted_type: kind } = schema[k]
    if (children) {
      const [list, element] = [schema[k + 1], schema[k + 2]]
      if (children !== 1 || list?.repetition_type !== 'REPEATED' || list.num_children !== 1 || element?.num_children || element.repetition_type !== REQUIRED || element.type !== 'INT32') return null
      out.set(name, { leaf, type: 'INT32', optional: repeat !== REQUIRED, list: true })
      k += 2
    } else {
      if (kind && !/^U?INT_/.test(kind)) return null
      out.set(name, { leaf, type, optional: repeat !== REQUIRED, list: false })
    }
    leaf++
  }
  return out
}

/**
 * One column of a row group: { values, given, ends }, `given` 1 or 0 per row where rows may be null (null when all
 * are there), `ends` per row the end of its list among the values, for a list.
 */
function column (buffer, group, { leaf, type, optional, list }, rows) {
  const [start, size, total, zstd] = group.subarray(4 * leaf, 4 * leaf + 4)
  if (size < 0) other()
  const reader = { view: new DataView(buffer, start, size), offset: 0 }
  const rep = list ? new Uint8Array(total) : null
  const def = optional || list ? new Uint8Array(total) : null
  const full = (optional ? 1 : 0) + (list ? 1 : 0)
  const parts = []
  let seen = 0
  while (seen < total) {
    if (reader.offset >= reader.view.byteLength) other()
    const { type: page, data_page_header: head, compressed_page_size: long, uncompressed_page_size: wide } = parquetHeader(reader)
    if (page !== 'DATA_PAGE' || !head || head.encoding !== 'PLAIN') other()
    const packed = new Uint8Array(buffer, start + reader.offset, long)
    reader.offset += long
    const bytes = zstd ? compressors.ZSTD(packed, wide) : packed
    if (bytes.length !== wide) other()
    const count = head.num_values
    if (!(count >= 0) || seen + count > total) other()
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    let at = 0
    let there = count
    for (const [out, width] of [[rep, 1], [def, full]]) {
      if (!out) continue
      const length = view.getUint32(at, true)
      levels(bytes, at + 4, at + 4 + length, width, out.subarray(seen, seen + count))
      at += 4 + length
    }
    if (def) {
      there = 0
      for (let k = seen; k < seen + count; k++) if (def[k] === full) there++
    }
    seen += count
    if (type === 'BOOLEAN') {
      if (at + Math.ceil(there / 8) > bytes.length) other()
      const flags = new Uint8Array(there)
      for (let k = 0; k < there; k++) flags[k] = (bytes[at + (k >> 3)] >> (k & 7)) & 1
      parts.push(flags)
    } else {
      const bits = SIZE[type] ?? other()
      if (at + bits * there > bytes.length) other()
      const from = bytes.byteOffset + at
      parts.push(new ARRAY[type](bytes.buffer.slice(from, from + bits * there)))
    }
    if (zstd) free(bytes)
  }
  const values = parts.length === 1 ? parts[0] : joined(parts, type === 'BOOLEAN' ? Uint8Array : ARRAY[type])
  if (parts.length > 1) free(...parts)
  if (!list) {
    if (total !== rows) other()
    let some = 0
    if (def) for (let k = 0; k < rows; k++) some += def[k]
    return { values, given: !def || some === rows ? null : def }
  }
  // a row begins where the repetition is 0
  const ends = new Uint32Array(rows)
  let row = -1
  let n = 0
  for (let k = 0; k < total; k++) {
    if (!rep[k]) {
      if (row >= 0) ends[row] = n
      row++
    }
    if (def[k] === full) n++
    else if (full - def[k] > 1 || rep[k]) other() // a list that is missing
  }
  if (row !== rows - 1) other()
  if (rows) ends[row] = n
  free(rep, def)
  return { values, ends }
}

function joined (parts, List) {
  const out = new List(parts.reduce((n, p) => n + p.length, 0))
  let at = 0
  for (const part of parts) { out.set(part, at); at += part.length }
  return out
}

const PIECE = ['line_key', 'piece_start_dm']

function groupOf (buffer, group, info, columns, known) {
  const { rows } = info
  const read = name => (columns.has(name) ? column(buffer, group, columns.get(name), rows) : other())
  const out = { rows, columns: {} }
  for (const [name, value] of [['layer', info.layer], ['block', info.block]]) if (read(name).values.some(v => v !== value)) other()
  const [kind, x0, y0] = ['kind', 'x0', 'y0'].map(name => read(name).values)
  const [sizes, roles, xs, ys] = ['part_sizes', 'part_roles', 'xs', 'ys'].map(read)
  if (sizes.values.length !== roles.values.length || xs.values.length !== ys.values.length) other()
  const x = new Float64Array(xs.values.length)
  const y = new Float64Array(x.length)
  let [part, vertex] = [0, 0]
  for (let f = 0; f < rows; f++) {
    const to = sizes.ends[f]
    if (roles.ends[f] !== to || xs.ends[f] !== ys.ends[f] || to <= part) other()
    let end = vertex
    let shapes = 0 // rings 1, lines 2, points 4
    for (const first = part; part < to; part++) {
      const [size, role] = [sizes.values[part], roles.values[part]]
      if (size < 1 || role < 0 || role > (info.layer === INFRASTRUCTURE ? 3 : 1)) other()
      if ((role === 2 && size < 2) || (role === 3 && (size !== 1 || part > first))) other()
      shapes |= role < 2 ? 1 : role === 2 ? 2 : 4
      end += size
    }
    if (shapes !== 1 && shapes !== 2 && shapes !== 4) other()
    if (end !== xs.ends[f] || xs.values[vertex] !== 0 || ys.values[vertex] !== 0) other()
    for (; vertex < end; vertex++) {
      x[vertex] = xs.values[vertex] + x0[f]
      y[vertex] = ys.values[vertex] + y0[f]
    }
  }
  Object.assign(out, { kind, sizes, roles: roles.values, x, y, ends: xs.ends })
  free(xs.values, ys.values, ys.ends, roles.ends, x0, y0)
  for (const name of known) {
    const type = LAYER_COLUMNS[info.layer][name]
    const own = out.columns[name] = read(name)
    if ((type === 'list') !== Boolean(own.ends) || (type === 'u64') !== (own.values instanceof BigUint64Array) || (type === 'bool') !== (own.values instanceof Uint8Array)) other()
    if (own.given && !PIECE.includes(name)) other()
    if (type === 'u32' && own.values.some(v => v < 0)) other()
    if (type !== 'list') continue
    let from = 0
    let before = 0
    for (let f = 0; f < rows; f++) {
      const n = own.ends[f] - from
      const vertices = xs.ends[f] - before
      if (name === 'spans' && info.layer !== SEGMENTS) {
        if (correctedListError(info.layer, own.values, from, own.ends[f])) other()
      } else if (name === 'spans') {
        if (n % 4) other()
        for (let k = from; k < own.ends[f]; k += 4) if (own.values[k + 2] < 0 || own.values[k + 2] > own.values[k + 3] || (own.values[k + 3] >= vertices && own.values[k] < CORRECTED.first)) other()
      } else if (name === 'zs' && n && (n !== vertices || (info.layer === TERRAIN_POINTS && n > 1))) other()
      from = own.ends[f]
      before = xs.ends[f]
    }
  }
  const nodes = [out.columns.node_vertex, out.columns.node]
  if (nodes[0]) {
    let [from, before] = [0, 0]
    for (let f = 0; f < rows; f++) {
      const end = nodes[0].ends[f]
      if (nodes[1].ends[f] !== end) other()
      for (let k = from; k < end; k++) if (nodes[0].values[k] < 0 || nodes[0].values[k] >= xs.ends[f] - before || (k > from && nodes[0].values[k] <= nodes[0].values[k - 1]) || nodes[1].values[k] < 0) other()
      from = end
      before = xs.ends[f]
    }
  }
  const [key, first] = PIECE.map(name => out.columns[name])
  if (Boolean(key) !== Boolean(first)) other()
  if (key) for (let f = 0; f < rows; f++) if ((key.given ? key.given[f] : 1) !== (first.given ? first.given[f] : 1)) other()
  return out
}

const float = (parts, start) => {
  const out = new Float64Array(parts.reduce((n, p) => n + p.length, 0) + 1)
  let at = 0
  for (const part of parts) for (let k = 0; k < part.length; k++, at++) out[at + 1] = out[at] + part[k]
  return out
}

// Of every column of every row group where it begins, its bytes, its values and whether it is packed
// with zstd; -1 bytes: not to be read here.
export function chunksOf (groups) {
  const out = new Float64Array(groups.reduce((n, g) => n + 4 * g.columns.length, 0))
  let at = 0
  for (const { columns } of groups) {
    for (const { meta_data: meta } of columns) {
      const known = (meta.codec === 'ZSTD' || meta.codec === 'UNCOMPRESSED') && (meta.dictionary_page_offset === undefined || meta.dictionary_page_offset === null)
      out.set([num(meta.data_page_offset), known ? num(meta.total_compressed_size) : -1, num(meta.num_values), Number(meta.codec === 'ZSTD')], at)
      at += 4
    }
  }
  return out
}

/** What `readPacked` has to know of an opened city file. A footer is a hundred times larger: with this
 * no thread opens one. */
export function tableOf (city) {
  if (city.table) return city.table
  const { metadata, header, groups } = city
  city.table = { corrections: Boolean(header.corrections), columns: columnsOf(metadata), chunks: chunksOf(metadata.row_groups), groups: groups.map(({ layer, block, rows }) => ({ layer, block, rows })) }
  return city.table
}

/** The layers of the row groups `from` to before `to` of a city file, packed (`pack` packs whole
 * numbers), or null when the reader has to read them. */
export function readPacked (buffer, { corrections, columns, chunks, groups }, from, to, pack) {
  try {
    if (!columns) return null
    const leaves = chunks.length / groups.length
    const byLayer = new Map()
    for (let n = from; n < to; n++) {
      const info = groups[n]
      if (!info.rows) other()
      const known = Object.keys(LAYER_COLUMNS[info.layer] || {}).filter(name => columns.has(name) && isThere(info.layer, name, corrections))
      if (['line_key', 'piece_start_dm', 'cut_end', 'cut_start'].filter(name => known.includes(name)).length % 4 || ['node_vertex', 'node'].filter(name => known.includes(name)).length % 2) other()
      if (!byLayer.has(info.layer)) byLayer.set(info.layer, { known, parts: [] })
      byLayer.get(info.layer).parts.push([info, groupOf(buffer, chunks.subarray(leaves * n, leaves * (n + 1)), info, columns, known)])
    }
    const layers = [...byLayer.keys()].sort((a, b) => a - b).map(code => {
      const { known, parts } = byLayer.get(code)
      const list = parts.map(([, part]) => part)
      const count = list.reduce((n, p) => n + p.rows, 0)
      const block = new Int32Array(count)
      let at = 0
      for (const [info] of parts) block.fill(info.block, at, at += info.rows)
      const counts = list.map(({ sizes: { ends } }) => ends.map((end, f) => end - (f ? ends[f - 1] : 0)))
      const out = {
        code,
        name: LAYER_NAMES[code] || `layer${code}`,
        featureCount: count,
        block,
        kind: joined(list.map(p => p.kind), Int32Array),
        partOffsets: pack(float(counts)),
        vertexOffsets: pack(float(list.map(p => p.sizes.values))),
        x: pack(joined(list.map(p => p.x), Float64Array)),
        y: pack(joined(list.map(p => p.y), Float64Array)),
        roles: joined(list.map(p => p.roles), Uint8Array),
        columns: {},
        packed: true
      }
      for (const name of known) {
        const own = list.map(p => p.columns[name])
        const type = LAYER_COLUMNS[code][name]
        if (type === 'list') {
          const ends = new Uint32Array(count)
          let [f, sum] = [0, 0]
          for (const part of own) {
            for (const end of part.ends) ends[f++] = sum + end
            sum += part.values.length
          }
          out.columns[name] = { ends, values: joined(own.map(p => p.values), Int32Array) }
        } else if (type === 'bool') out.columns[name] = { flags: joined(own.map(p => p.values), Uint8Array) }
        else if (type !== 'u64' && own.every(p => !p.given)) out.columns[name] = pack(joined(own.map(p => p.values), Int32Array))
        else {
          const given = new Uint8Array(count)
          const big = type === 'u64' && own.some(p => p.values.length)
          const some = new (big ? BigUint64Array : Int32Array)(count)
          let f = 0
          own.forEach((part, k) => {
            let n = 0
            for (let r = 0; r < list[k].rows; r++, f++) {
              if (part.given && !part.given[r]) continue
              given[f] = 1
              some[f] = part.values[n++]
            }
          })
          out.columns[name] = { given, some }
        }
      }
      return out
    })
    freeBut(layers, [...byLayer.values()].map(({ parts }) => parts.map(([, part]) => part)))
    return layers
  } catch {
    return null // the reader says what is wrong
  }
}

/** The list of integers a row group holds in its one row, or null when the reader has to read it. */
export function readList ({ buffer, metadata }, index, name) {
  try {
    const { values, ends } = column(buffer, chunksOf([metadata.row_groups[index]]), (columnsOf(metadata) ?? other()).get(name) ?? other(), 1)
    return ends ? values : null
  } catch {
    return null
  }
}
