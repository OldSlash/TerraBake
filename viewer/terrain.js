// The viewer's reader of terrain files, written from the terrain file spec
// (openspec/specs/terrain-file-format/spec.md). It runs unchanged in a browser and under
// Node. The footer checks and the Parquet and zstd libraries are those of reader.js.

import { free } from './free.js'
import { readList } from './columns.js'
import { parquetMetadata, parquetRead } from './vendor/hyparquet/src/index.js'
import {
  CityFileError, crc32, compressors, num, isInt, chunkRange, checkRawFooter, checkFooter,
  schemaLeaves, leaves, byCodePoint, dumpValue, placeError, asCityFileError, MAX_HEADER_BYTES, MAX_ROW_GROUPS, MAX_GROUP_BYTES
} from './reader.js'

export const TERRAIN_FORMAT = 'cityterrain'
export const TERRAIN_FORMAT_VERSION = 0
const MAX_HEIGHT = 2 ** 30
const MAX_SOURCES = 127
const MAX_POINTS_PER_SIDE = 2 ** 20
const SOURCE_FIELDS = ['key', 'name', 'producer', 'kind', 'resolution_m', 'datum', 'licence', 'credit', 'points']
const GROUP_FIELDS = ['block', 'rows', 'start', 'length', 'crc32']
// leaf column -> Parquet physical type, all INT32
const LEAVES = { block: 'INT32', 'heights.list.element': 'INT32', 'sources.list.element': 'INT32' }

const isNumber = value => typeof value === 'number' && Number.isFinite(value)

/** Points per block side: block_m / cell_m, a whole number. */
export function blockPoints (blockM, cellM) {
  if (!(isNumber(cellM) && cellM > 0 && isNumber(blockM) && blockM > 0)) throw new CityFileError('spacing and block edge must be numbers above 0')
  const k = Math.round(blockM / cellM)
  if (k < 1 || Math.abs(k * cellM - blockM) > 1e-9 * blockM) throw new CityFileError(`the block edge ${blockM} m is not a whole multiple of the spacing ${cellM} m`)
  return k
}

/** The grid over an extent (west, south, east, north in metres from the origin):
 * { i0, j0, pointsX, pointsY }, its first point on or before the west and south edges at a
 * whole multiple of the spacing, its last on or beyond the east and north edges; the same
 * rule as the bake's writer. */
export function gridOver (extent, cell) {
  const [west, south, east, north] = extent
  const i0 = Math.floor(west / cell + 1e-9)
  const j0 = Math.floor(south / cell + 1e-9)
  return { i0, j0, pointsX: Math.ceil(east / cell - 1e-9) - i0 + 1, pointsY: Math.ceil(north / cell - 1e-9) - j0 + 1 }
}

/** The blocks of k points a side, counted from the origin, that a grid starting at point
 * (i0, j0) touches: { first: [b0, c0], blocksX, blocksY }. */
export function blockGrid (i0, j0, pointsX, pointsY, k) {
  const b0 = Math.floor(i0 / k)
  const c0 = Math.floor(j0 / k)
  return { first: [b0, c0], blocksX: Math.floor((i0 + pointsX - 1) / k) - b0 + 1, blocksY: Math.floor((j0 + pointsY - 1) / k) - c0 + 1 }
}

/** The blocks of a grid in file order: { number, x0, y0, nx, ny }, x0 and y0 the block's
 * first point as an index into the grid's arrays. */
export function terrainBlocks (i0, j0, pointsX, pointsY, k) {
  const { first: [b0, c0], blocksX, blocksY } = blockGrid(i0, j0, pointsX, pointsY, k)
  const out = []
  for (let row = 0; row < blocksY; row++) {
    for (let column = 0; column < blocksX; column++) {
      const x0 = Math.max((b0 + column) * k, i0) - i0
      const y0 = Math.max((c0 + row) * k, j0) - j0
      const x1 = Math.min((b0 + column + 1) * k, i0 + pointsX) - i0
      const y1 = Math.min((c0 + row + 1) * k, j0 + pointsY) - j0
      out.push({ number: row * blocksX + column, x0, y0, nx: x1 - x0, ny: y1 - y0 })
    }
  }
  return out
}

const TILE_MODES = ['point', 'grid']

/** Points per tile edge: size / cell, a whole number, or a format error. */
export function tilePoints (sizeM, cellM) {
  if (!(isNumber(cellM) && cellM > 0 && isNumber(sizeM) && sizeM > 0)) throw new CityFileError(`spacing ${cellM} and tile edge ${sizeM} must be above 0`)
  const k = Math.round(sizeM / cellM)
  if (k < 1 || Math.abs(k * cellM - sizeM) > 1e-9 * sizeM) throw new CityFileError(`the spacing cell_m ${cellM} m does not divide the tile edge ${sizeM} m`)
  return k
}

const sameList = (a, b) => Array.isArray(a) && a.length === b.length && a.every((v, n) => v === b[n])

/**
 * What is wrong with a terrain tile header's `tile` object and the grid and block fields it
 * fixes, or null: the same checks as the native reader. Only for a header with `tile`.
 */
export function terrainTileProblem (header) {
  const tile = header.tile
  if (!tile || typeof tile !== 'object' || Array.isArray(tile)) return 'header field tile is not an object'
  if (!TILE_MODES.includes(tile.mode)) return `header field tile.mode is ${JSON.stringify(tile.mode)}, not point or grid`
  if (tile.mode === 'grid') {
    if (!isInt(tile.strip)) return "a grid tile's header field tile.strip is not a whole number"
  } else if ('strip' in tile) {
    return "a point tile's header holds tile.strip"
  }
  for (const name of ['i', 'j']) if (!isInt(tile[name])) return `header field tile.${name} is not a whole number`
  if (!isNumber(tile.size_m) || tile.size_m <= 0) return 'header field tile.size_m is not a number above 0'
  if (!isNumber(header.cell_m) || header.cell_m <= 0) return 'header field cell_m is not a number above 0'
  let k
  try {
    k = tilePoints(tile.size_m, header.cell_m)
  } catch (error) {
    return error.message
  }
  const { i, j } = tile
  const n = tile.size_m
  if (!sameList(header.extent_m, [i * n, j * n, (i + 1) * n, (j + 1) * n])) return `header field extent_m is not the square of tile (${i}, ${j})`
  if (!sameList(header.first_point, [i * k, j * k])) return `header field first_point is not [${i * k}, ${j * k}], tile (${i}, ${j})'s first point`
  if (header.points_x !== k + 1 || header.points_y !== k + 1) return `header fields points_x and points_y are not ${k + 1}, n / cell_m + 1`
  if (header.block_m !== n) return 'header field block_m is not the tile edge tile.size_m'
  if (header.blocks_x !== 1 || !sameList(header.block_min, [i, j])) return `header fields blocks_x and block_min are not 1 and [${i}, ${j}]`
  return null
}

/** The blocks of a grid in file order ({ number, x0, y0, nx, ny }): one block holding every
 * point for a terrain tile, else the blocks of `block_m` counted from the origin. */
export function terrainLayout (header, pointsX, pointsY) {
  if ('tile' in header) return [{ number: 0, x0: 0, y0: 0, nx: pointsX, ny: pointsY }]
  const k = blockPoints(header.block_m, header.cell_m)
  const [i0, j0] = header.first_point
  return terrainBlocks(i0, j0, pointsX, pointsY, k)
}

const canonical = value => {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`
  if (value && typeof value === 'object') return `{${Object.keys(value).sort().map(k => `${JSON.stringify(k)}:${canonical(value[k])}`).join(',')}}`
  return JSON.stringify(value)
}

/**
 * Whether a terrain tile lies under a city tile: the first differing field of `system` and
 * the `tile` fields mode, strip, size_m, i and j, or null when they are the same tile. The
 * city tile's corner in its units is not compared: a terrain file has no coordinate unit.
 */
export function terrainTileMismatch (terrainHeader, cityHeader) {
  if (canonical(terrainHeader.system) !== canonical(cityHeader.system)) return 'system'
  const a = terrainHeader.tile || {}
  const b = cityHeader.tile || {}
  for (const name of ['mode', 'strip', 'size_m', 'i', 'j']) {
    if (a[name] !== b[name]) return `tile.${name}`
  }
  return null
}

/** A block's stored values back to heights, row by row from the south. */
export function decodeBlock (stored, nx, ny) {
  const out = new Float64Array(nx * ny)
  let first = 0
  for (let j = 0; j < ny; j++) {
    first += stored[j * nx]
    let value = first
    out[j * nx] = value
    for (let i = 1; i < nx; i++) {
      value += stored[j * nx + i]
      out[j * nx + i] = value
    }
  }
  return out
}

function readHeader (metadata) {
  const entry = (metadata.key_value_metadata || []).find(kv => kv.key === 'cityterrain')
  if (!entry || typeof entry.value !== 'string') throw new CityFileError("no terrain header (key 'cityterrain') in the file's metadata")
  const size = new TextEncoder().encode(entry.value).length
  if (size > MAX_HEADER_BYTES) throw new CityFileError(`header of ${size} bytes is over the limit of ${MAX_HEADER_BYTES}`)
  let header
  try {
    header = JSON.parse(entry.value)
  } catch (error) {
    throw new CityFileError(`header is not valid JSON: ${error.message}`)
  }
  if (!header || typeof header !== 'object' || Array.isArray(header)) throw new CityFileError('header is not a JSON object')
  if (header.format !== TERRAIN_FORMAT) throw new CityFileError(`not a terrain file: format is ${JSON.stringify(header.format)}`)
  if (header.format_version !== TERRAIN_FORMAT_VERSION) throw new CityFileError(`format version ${JSON.stringify(header.format_version)} is not supported`)
  for (const name of ['cell_m', 'block_m', 'height_unit_m']) {
    if (!isNumber(header[name]) || header[name] <= 0) throw new CityFileError(`header field ${name} is not a number above 0`)
  }
  for (const name of ['points_x', 'points_y', 'blocks_x']) {
    if (!isInt(header[name]) || header[name] < 1 || header[name] > MAX_POINTS_PER_SIDE) throw new CityFileError(`header field ${name} is out of range`)
  }
  const problem = placeError(header)
  if (problem) throw new CityFileError(problem)
  const first = header.first_point
  if (!Array.isArray(first) || first.length !== 2 || !first.every(isInt)) throw new CityFileError('header field first_point is not two whole numbers')
  const sources = header.sources
  if (!Array.isArray(sources) || sources.length > MAX_SOURCES) throw new CityFileError('header field sources is not a list of at most 127 sources')
  sources.forEach((source, index) => {
    if (!source || typeof source !== 'object' || SOURCE_FIELDS.some(f => !(f in source))) throw new CityFileError(`source ${index + 1} in the header is incomplete`)
    if (!isInt(source.points) || source.points < 0) throw new CityFileError(`source ${index + 1} has no point count`)
  })
  const anchors = anchorFieldsError(header)
  if (anchors) throw new CityFileError(anchors)
  return header
}

export const ANCHOR_FIELDS = ['anchor_cells', 'anchor_heights', 'anchor_sources']
/** The source of an anchor's four points where no terrain is baked, at height 0. */
export const NOT_BAKED = -1

/** What is wrong with a terrain header's anchor points, or null (also when it holds none):
 * `anchor_cells`, `anchor_heights` and `anchor_sources` all or none; lists of integers, four
 * heights and four sources per anchor and two cells; a source within the header's list, or
 * −1 for all four points of an anchor; and a point of source 0 or −1 at height 0. The same
 * checks as the native reader. */
export function anchorFieldsError (header) {
  const given = ANCHOR_FIELDS.filter(name => name in header)
  if (!given.length) return null
  const missing = ANCHOR_FIELDS.filter(name => !(name in header))
  if (missing.length) return `the header holds ${given.join(', ')} without ${missing.join(', ')}`
  for (const name of ANCHOR_FIELDS) {
    const values = header[name]
    if (!Array.isArray(values) || !values.length || !values.every(isInt)) return `${name} is not a list of integers`
  }
  const heights = header.anchor_heights
  const sources = header.anchor_sources
  const cells = header.anchor_cells
  if (heights.length !== sources.length) return 'anchor_heights and anchor_sources differ in length'
  if (heights.length % 4) return 'anchor_heights does not hold four points per anchor'
  if (cells.length !== heights.length / 2) return 'anchor_cells does not hold two integers per anchor'
  const count = Array.isArray(header.sources) ? header.sources.length : 0
  for (let n = 0; n < heights.length; n++) {
    if (sources[n] < NOT_BAKED || sources[n] > count) return `anchor_sources holds ${sources[n]}, outside the header's ${count} sources`
    if ((sources[n] === NOT_BAKED) !== (sources[n - (n % 4)] === NOT_BAKED)) return 'anchor_sources holds -1 for some but not all four points of an anchor'
    if (sources[n] <= 0 && heights[n] !== 0) return `anchor_heights holds a height for a point of anchor_sources ${sources[n]}`
    if (Math.abs(heights[n]) >= 2 ** 30) return 'anchor_heights holds a height beyond ±2^30 units'
  }
  return null
}

/** The grid cells of a city file's anchors beyond its cut ends (what readCity returns), in
 * the order of its `cut_anchors`, leaving out the ends without one: the cut point plus the
 * anchor's offset, in units, over the spacing in units, rounded down. */
export function cityAnchorCells (city, cellM) {
  const out = []
  eachAnchorCell(city, cellM, (i, j) => { out.push([i, j]) })
  return out
}

function eachAnchorCell (city, cellM, take) {
  const segments = city.layers.find(layer => layer.code === 2)
  if (!segments || !segments.anchorStart) return
  const { x, y, partOffsets, vertexOffsets, anchorStart, anchorEnd } = segments
  const per = Math.round(cellM / city.header.unit_m)
  const at = (triple, v) => { if (triple && triple[0] >= 0) take(Math.floor((x[v] + triple[1]) / per), Math.floor((y[v] + triple[2]) / per)) }
  for (let f = 0; f < segments.featureCount; f++) {
    if (anchorStart[f]) at(anchorStart[f], vertexOffsets[partOffsets[f]])
    if (anchorEnd[f]) at(anchorEnd[f], vertexOffsets[partOffsets[f + 1]] - 1)
  }
}

/** Whether a terrain file answers its city file's anchors: the cells it holds, in order,
 * are those of the city file's anchors. A message naming what differs, or null. */
export function terrainAnchorProblem (city, terrainHeader) {
  const cells = terrainHeader.anchor_cells || []
  let count = 0
  let other = null // the first that lies elsewhere
  eachAnchorCell(city, terrainHeader.cell_m, (i, j) => {
    const n = count++
    if (!other && (cells[2 * n] !== i || cells[2 * n + 1] !== j)) other = `anchor ${n + 1} lies in the cell ${i}, ${j} and the terrain file holds ${cells[2 * n]}, ${cells[2 * n + 1]}`
  })
  return cells.length / 2 !== count ? `the city file holds ${count} anchors beyond its cuts and its terrain file ${cells.length / 2}` : other
}

/** The anchor points of a terrain header by cell ("I,J"): the four heights in metres in the
 * order (I, J), (I + 1, J), (I, J + 1), (I + 1, J + 1); null for a cell whose terrain is not
 * baked (its four sources −1). A cell's known points come before those not baked. */
export function anchorPoints (header) {
  const out = new Map()
  const cells = header.anchor_cells || []
  const sources = header.anchor_sources || []
  const unit = header.height_unit_m
  for (let n = 0; n < cells.length / 2; n++) {
    const unbaked = sources[4 * n] === NOT_BAKED
    const heights = unbaked ? null : header.anchor_heights.slice(4 * n, 4 * n + 4).map(h => h * unit)
    const key = `${cells[2 * n]},${cells[2 * n + 1]}`
    if (!out.has(key) || out.get(key) === null) out.set(key, heights)
  }
  return out
}

async function readColumn (buffer, metadata, index, name, where) {
  let values = null
  await parquetRead({
    file: buffer,
    metadata,
    compressors,
    rowStart: index,
    rowEnd: index + 1,
    columns: [name],
    rowFormat: 'array',
    onComplete: rows => { values = rows.map(row => row[0]) }
  })
  if (!values || values.length !== 1) throw new CityFileError(`column ${name}: row count differs from the data`, where)
  return values[0]
}

/**
 * Read a whole terrain file from an ArrayBuffer. Returns { header, heights, sources,
 * rowGroups }: heights (in height units) and sources as flat arrays of points_y rows of
 * points_x points, the south row first. Throws CityFileError for any damage.
 */
export async function readTerrain (buffer) {
  try {
    const file = open(buffer)
    return joinTerrain(file, [await readTerrainBlocks(file)])
  } catch (error) {
    throw asCityFileError(error)
  }
}

/** A terrain file opened: its footer, header and row group list read and checked, no block
 * yet. Its blocks can then be read apart (`readTerrainBlocks`) and put together
 * (`joinTerrain`). */
export function openTerrain (buffer) {
  try {
    return open(buffer)
  } catch (error) {
    throw asCityFileError(error)
  }
}

function open (buffer) {
  if (!(buffer instanceof ArrayBuffer)) throw new CityFileError('expected an ArrayBuffer')
  const bytes = new Uint8Array(buffer)
  const size = bytes.length
  const magic = [0x50, 0x41, 0x52, 0x31]
  if (size < 12 || magic.some((m, i) => bytes[i] !== m || bytes[size - 4 + i] !== m)) throw new CityFileError('not a Parquet file')
  const footer = new DataView(buffer).getUint32(size - 8, true)
  if (footer > size - 12) throw new CityFileError('footer length exceeds the file')
  const footerStart = size - 8 - footer
  checkRawFooter(buffer, footerStart, size)
  const metadata = parquetMetadata(buffer)
  checkFooter(metadata)
  const header = readHeader(metadata)
  const leafTypes = schemaLeaves(metadata.schema)
  if (leafTypes.length !== 3 || leafTypes.some(leaf => LEAVES[leaf.path] !== leaf.type)) throw new CityFileError('the columns are not those of a terrain file')
  const k = blockPoints(header.block_m, header.cell_m)
  const pointsX = header.points_x
  const pointsY = header.points_y
  const [i0, j0] = header.first_point
  const want = gridOver(header.extent_m, header.cell_m)
  if (want.i0 !== i0 || want.j0 !== j0 || want.pointsX !== pointsX || want.pointsY !== pointsY) throw new CityFileError('header fields first_point, points_x and points_y miss the extent')
  if ('tile' in header) {
    const problem = terrainTileProblem(header)
    if (problem) throw new CityFileError(problem)
  } else {
    const grid = blockGrid(i0, j0, pointsX, pointsY, k)
    if (header.blocks_x !== grid.blocksX) throw new CityFileError('header field blocks_x does not match the grid')
    if (!Array.isArray(header.block_min) || header.block_min[0] !== grid.first[0] || header.block_min[1] !== grid.first[1]) throw new CityFileError('header field block_min does not match the grid')
  }
  const blocks = terrainLayout(header, pointsX, pointsY)
  const groups = metadata.row_groups
  if (groups.length > MAX_ROW_GROUPS || groups.length !== blocks.length) throw new CityFileError(`${groups.length} row groups for a grid of ${blocks.length} blocks`)
  const listed = header.row_groups
  if (!Array.isArray(listed) || listed.length !== groups.length) throw new CityFileError("the header's row group list does not match the file's row groups")
  return { buffer, metadata, header, blocks, footerStart, pointsX, pointsY }
}

/** The blocks `from` to before `to` of an opened terrain file: per block its place in the grid,
 * its heights and its sources. */
export async function readTerrainBlocks ({ buffer, metadata, header, blocks, footerStart }, from = 0, to = blocks.length) {
  const bytes = new Uint8Array(buffer)
  const groups = metadata.row_groups
  const listed = header.row_groups
  const nSources = header.sources.length
  const out = []
  for (let index = from; index < to; index++) {
    const { number, x0, y0, nx, ny } = blocks[index]
    const entry = listed[index]
    const where = `row group ${index} (block ${number})`
    if (!entry || typeof entry !== 'object' || !GROUP_FIELDS.every(f => isInt(entry[f]))) throw new CityFileError('header entry is incomplete', where)
    if (entry.block !== number || entry.rows !== 1) throw new CityFileError('blocks out of order or not one row each', where)
    const group = groups[index]
    if (num(group.num_rows) !== 1) throw new CityFileError('a block is not one row', where)
    if (num(group.total_byte_size) > MAX_GROUP_BYTES) throw new CityFileError(`${num(group.total_byte_size)} bytes are over the limit`, where)
    for (const column of group.columns) {
      if (num(column.meta_data.num_values) > Math.max(nx * ny, 1)) throw new CityFileError("a column holds more values than the block's points", where)
    }
    const [start, length] = chunkRange(group)
    if (start !== entry.start || length !== entry.length) throw new CityFileError("byte range differs from the file's metadata", where)
    if (start < 4 || start + length > footerStart) throw new CityFileError('byte range lies outside the data', where)
    if (crc32(bytes.subarray(start, start + length)) !== entry.crc32) throw new CityFileError('checksum mismatch', where)
    const blockNumber = num(await readColumn(buffer, metadata, index, 'block', where))
    if (blockNumber !== number) throw new CityFileError('the row holds another block number', where)
    const stored = readList({ buffer, metadata }, index, 'heights') ?? await readColumn(buffer, metadata, index, 'heights', where)
    const points = readList({ buffer, metadata }, index, 'sources') ?? await readColumn(buffer, metadata, index, 'sources', where)
    const list = value => Array.isArray(value) || value instanceof Int32Array
    if (!list(stored) || !list(points) || stored.length !== nx * ny || points.length !== nx * ny) {
      throw new CityFileError(`${list(stored) ? stored.length : 0} heights for a block of ${nx} x ${ny} points`, where)
    }
    // in place: a block's points are not held several times over
    for (let k = 0; k < stored.length; k++) {
      const value = num(stored[k])
      const owner = num(points[k])
      if (!isInt(value) || !isInt(owner) || owner < 0 || owner > nSources) throw new CityFileError("a point's source is outside the header's list", where)
      stored[k] = value
      points[k] = owner
    }
    const heights = decodeBlock(stored, nx, ny)
    const sources = Uint8Array.from(points)
    for (let k = 0; k < heights.length; k++) {
      if (Math.abs(heights[k]) >= MAX_HEIGHT) throw new CityFileError('a height is beyond ±2^30 units', where)
      if (sources[k] === 0 && heights[k] !== 0) throw new CityFileError('a point without a source has a height', where)
    }
    const own = Int32Array.from(heights)
    free(heights, ...[stored, points].filter(ArrayBuffer.isView))
    out.push({ x0, y0, nx, ny, heights: own, sources, rowGroup: { block: number, rows: 1, start, length, crc32: entry.crc32 } })
  }
  return out
}

/** What `readTerrain` returns, from all blocks of an opened file (lists of them, in order). */
export function joinTerrain ({ header, pointsX, pointsY }, parts) {
  const blocks = parts.flat()
  const nSources = header.sources.length
  const heights = new Int32Array(pointsX * pointsY)
  const sources = new Uint8Array(pointsX * pointsY)
  for (const block of blocks) {
    for (let j = 0; j < block.ny; j++) {
      const at = (block.y0 + j) * pointsX + block.x0
      heights.set(block.heights.subarray(j * block.nx, (j + 1) * block.nx), at)
      sources.set(block.sources.subarray(j * block.nx, (j + 1) * block.nx), at)
    }
  }
  const counts = new Array(nSources + 1).fill(0)
  for (const s of sources) counts[s]++
  header.sources.forEach((source, index) => {
    if (source.points !== counts[index + 1]) throw new CityFileError(`source ${index + 1}: the header's point count is not the grid's`)
  })
  return { header, heights, sources, rowGroups: blocks.map(b => b.rowGroup), pointsX, pointsY }
}

/** Whether a file is a terrain file, by its header key; false for anything that does not
 * pass the footer checks (the city reader then reports the damage). */
export function isTerrainFile (buffer) {
  try {
    const bytes = new Uint8Array(buffer)
    const size = bytes.length
    if (size < 12) return false
    const footer = new DataView(buffer).getUint32(size - 8, true)
    if (footer > size - 12) return false
    checkRawFooter(buffer, size - 8 - footer, size)
    return (parquetMetadata(buffer).key_value_metadata || []).some(kv => kv.key === 'cityterrain')
  } catch {
    return false
  }
}

/** The canonical dump of a terrain file, as text with a newline after every line. */
export function dumpTerrain (terrain) {
  const lines = ['cityterrain-dump 0']
  for (const [path, value] of leaves(terrain.header, '', []).sort((a, b) => byCodePoint(a[0], b[0]))) {
    lines.push(`header ${path} ${value}`)
  }
  for (const { number, x0, y0, nx, ny } of terrainLayout(terrain.header, terrain.pointsX, terrain.pointsY)) {
    const values = new Int32Array(nx * ny)
    const counts = new Map()
    let min = Infinity
    let max = -Infinity
    let sum = 0
    for (let j = 0; j < ny; j++) {
      for (let i = 0; i < nx; i++) {
        const at = (y0 + j) * terrain.pointsX + x0 + i
        const value = terrain.heights[at]
        values[j * nx + i] = value
        min = Math.min(min, value)
        max = Math.max(max, value)
        sum += value
        counts.set(terrain.sources[at], (counts.get(terrain.sources[at]) || 0) + 1)
      }
    }
    const little = new Uint8Array(values.length * 4)
    const view = new DataView(little.buffer)
    values.forEach((v, i) => view.setInt32(i * 4, v, true))
    const perSource = [...counts.keys()].sort((a, b) => a - b).map(s => `${s}:${counts.get(s)}`).join(' ')
    lines.push(`block ${number} points ${nx} ${ny} min ${dumpValue(min)} max ${dumpValue(max)} sum ${dumpValue(sum)} crc32 ${crc32(little)} sources ${perSource}`)
  }
  return lines.join('\n') + '\n'
}
