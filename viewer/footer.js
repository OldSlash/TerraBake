// The footer of a city file read a few row groups at a time. It tells of every column of every row group:
// half a megabyte that becomes some ten of small objects, twice, when it is read in one piece, and all of
// them live until the last is there; the page's heap grows for them and keeps that size. The threads read
// the rows by three numbers of a column (columns.js `tableOf`), so here only those stay.
//
// The library reads and the reader checks what they always did: each few row groups are given to them as the
// footer of a file that has no others. Whatever is not in order is left to `openCity`, which tells it.
import { parquetMetadata } from './vendor/hyparquet/src/index.js'
import { readVarInt } from './vendor/hyparquet/src/thrift.js'
import { checkRawFooter, checkSchema, footerOf, groupsOf, isEnhanced, num, openCity, readHeader, rowsOf } from './reader.js'
import { chunksOf, columnsOf } from './columns.js'

const AT_ONCE = 4
const [STOP, TRUE, FALSE, BYTE, I64, DOUBLE, BINARY, LIST, STRUCT] = [0, 1, 2, 3, 6, 7, 8, 9, 12]
const ROW_GROUPS = 4 // the field of the footer that lists them
class Other extends Error {}

// Goes past one value of the compact protocol.
function pass (reader, type) {
  if (type === TRUE || type === FALSE) return
  if (type === BYTE) reader.offset++
  else if (type > BYTE && type <= I64) while (reader.view.getUint8(reader.offset++) > 127);
  else if (type === DOUBLE) reader.offset += 8
  else if (type === BINARY) {
    const length = readVarInt(reader)
    reader.offset += length
  } else if (type === LIST) {
    const [count, of] = listAt(reader)
    for (let k = 0; k < count; k++) pass(reader, of === TRUE || of === FALSE ? BYTE : of)
  } else if (type === STRUCT) {
    for (;;) {
      const byte = reader.view.getUint8(reader.offset++)
      if ((byte & 15) === STOP) return
      if (!(byte >> 4)) while (reader.view.getUint8(reader.offset++) > 127);
      pass(reader, byte & 15)
    }
  } else throw new Other()
}

// The length of a list and the kind of what it holds.
function listAt (reader) {
  const byte = reader.view.getUint8(reader.offset++)
  return [byte >> 4 === 15 ? readVarInt(reader) : byte >> 4, byte & 15]
}

// Where the row groups lie: { list, starts, end }, the byte of the list's head, the first of every group and
// the one behind the last.
function groupsAt (buffer, from, to) {
  const reader = { view: new DataView(buffer, 0, to), offset: from }
  let field = 0
  for (;;) {
    const byte = reader.view.getUint8(reader.offset++)
    if (!(byte >> 4) || (byte & 15) === STOP) throw new Other()
    field += byte >> 4
    if (field !== ROW_GROUPS) {
      pass(reader, byte & 15)
      continue
    }
    const list = reader.offset
    const [count, of] = listAt(reader)
    if (of !== STRUCT) throw new Other()
    const starts = new Uint32Array(count + 1)
    for (let k = 0; k < count; k++) {
      starts[k] = reader.offset
      pass(reader, STRUCT)
    }
    starts[count] = reader.offset
    return { list, count, starts }
  }
}

function inParts (buffer) {
  const { bytes, size, footerStart } = footerOf(buffer)
  const { list, count, starts } = groupsAt(buffer, footerStart, size - 8)
  // the footer of a file with the row groups from `a` to before `b` alone
  const some = (a, b) => {
    const parts = [bytes.subarray(footerStart, list), Uint8Array.of((b - a) << 4 | STRUCT), bytes.subarray(starts[a], starts[b]), bytes.subarray(starts[count], size - 8)]
    const length = parts.reduce((n, part) => n + part.length, 0)
    const own = new Uint8Array(length + 8)
    let at = 0
    for (const part of parts) {
      own.set(part, at)
      at += part.length
    }
    new DataView(own.buffer).setUint32(length, length, true)
    own.set(bytes.subarray(size - 4), length + 4)
    checkRawFooter(own.buffer, 0, length + 8)
    return parquetMetadata(own.buffer)
  }
  const none = some(0, 0)
  const header = readHeader(none)
  checkSchema(none)
  // only the schema stands before the row groups that follow
  const { take, out: groups } = groupsOf(header, count, bytes, footerStart)
  const chunks = []
  let rows = 0
  for (let k = 0; k < count; k += AT_ONCE) {
    const few = some(k, Math.min(count, k + AT_ONCE))
    rows += rowsOf(few)
    few.row_groups.forEach((group, n) => take(group, k + n))
    chunks.push(chunksOf(few.row_groups))
  }
  if (rows !== num(none.num_rows)) throw new Other()
  const all = new Float64Array(chunks.reduce((n, part) => n + part.length, 0))
  chunks.reduce((at, part) => { all.set(part, at); return at + part.length }, 0)
  return { buffer, metadata: null, header, groups, table: { enhanced: isEnhanced(header), columns: columnsOf(none), chunks: all, groups: groups.map(({ layer, block, rows }) => ({ layer, block, rows })) } }
}

/** A city file opened as `openCity` does, its rows not yet read, with the table the threads read them by in
 * the place of the library's `metadata`. */
export function openCityInParts (buffer) {
  try {
    return inParts(buffer)
  } catch {
    return openCity(buffer)
  }
}
