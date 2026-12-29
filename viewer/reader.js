// The city file reader of the viewer: an ES module that runs unchanged in a browser and
// under Node. Written from the city file format spec (openspec/specs/city-file-format);
// it shares no code with the native reader. Parquet is read with hyparquet, zstd pages
// with fzstd. Any damage raises CityFileError, naming the row group where it can.

import { Flags, Lists, Nulls, joinNumbers, listOf, mostly } from './lists.js'
import { parquetMetadata, parquetRead } from './vendor/hyparquet/src/index.js'
import { deserializeTCompactProtocol } from './vendor/hyparquet/src/thrift.js'
import { decompress } from './vendor/fzstd/index.mjs'

export const FORMAT = 'citymap'
/** The version of the files the bake writes, and the oldest that is read. From 1 on the header says whether the data are enhanced (`isEnhanced`). */
export const [FORMAT_VERSION, OLDEST_VERSION] = [1, 0]
export const LAYER_NAMES = { 1: 'buildings', 2: 'segments', 3: 'water_areas', 4: 'water_lines', 5: 'green_areas', 6: 'trees', 7: 'walls', 8: 'land_use', 9: 'road_points', 10: 'terrain_points', 11: 'infrastructure' }
export const TERRAIN_POINTS = 10
export const INFRASTRUCTURE = 11
export const SEGMENTS = 2
const TREES = 6
// Part roles: 0 outer and 1 hole in every layer; 2 line and 3 point in the infrastructure layer only
export const ROLE_NAMES = { 0: 'outer', 1: 'hole', 2: 'line', 3: 'point' }
// The line piece columns the segment, water line and wall layers may add, all four or none
// (a tile file holds them in every line layer; a line layer without them holds lines that
// were not cut). `line_key` is an unsigned 64-bit key, read as a BigInt; it and
// `piece_start_dm` (decimetres from the line's start) are null on a line that was not cut,
// and null together. `cut_start` and `cut_end` code what ends at the piece's first and last
// vertex (CUT_CODES).
const PIECE = { cut_end: 'int', cut_start: 'int', line_key: 'u64', piece_start_dm: 'u32' }
export const PIECE_COLUMNS = Object.keys(PIECE)
const NULLABLE = new Set(['line_key', 'piece_start_dm'])
export const CUT_CODES = { 0: 'line end', 1: 'cut at an added point', 2: 'cut at a vertex of the line' }
// Columns each layer adds, by layer code: name -> 'int', 'bool', 'list' (of integers),
// 'u32' (an unsigned 32-bit Number) or 'u64' (an unsigned 64-bit BigInt).
// Buildings and trees have `spans` in a file with enhanced data alone (`correctedListError`).
export const LAYER_COLUMNS = {
  1: { height_dm: 'int', min_height_dm: 'int', height_source: 'int', has_parts: 'bool', spans: 'list' },
  2: { class: 'int', subclass: 'int', spans: 'list', zs: 'list', oneway: 'bool', ...PIECE, node_vertex: 'list', node: 'list' },
  4: { ...PIECE },
  6: { spans: 'list' },
  7: { height_dm: 'int', height_source: 'int', ...PIECE },
  9: { marking: 'int' },
  // terrain points: the stated elevation in decimetres above sea level, one value or none
  10: { zs: 'list' },
  // infrastructure: the stated height in decimetres, 0 when not stated
  11: { height_dm: 'int' }
}
// The infrastructure class table, written from the spec: per type (Overture's subtype, in the
// order of the codes) its classes; codes run from 1, a type's first code its "other", then its
// classes as listed.
const INFRASTRUCTURE_TABLE = [
  ['aerialway', ['aerialway_station', 'cable_car', 'chair_lift', 'pylon', 'zip_line']],
  ['airport', ['airport', 'airport_gate', 'apron', 'helipad', 'heliport', 'international_airport', 'runway', 'seaplane_airport', 'stopway', 'taxilane', 'taxiway']],
  ['barrier', ['barrier', 'block', 'bollard', 'bump_gate', 'cable_barrier', 'chain', 'cycle_barrier', 'ditch', 'entrance', 'fence', 'full-height_turnstile', 'gate', 'guard_rail', 'hampshire_gate', 'handrail', 'hedge', 'height_restrictor', 'jersey_barrier', 'kerb', 'lift_gate', 'planter', 'sally_port', 'stile', 'swing_gate', 'toll_booth']],
  ['bridge', ['aqueduct', 'boardwalk', 'bridge', 'bridge_support', 'cantilever', 'covered', 'movable', 'trestle', 'viaduct']],
  ['communication', ['communication_line', 'communication_tower', 'mobile_phone_tower']],
  ['emergency', ['fire_hydrant']],
  ['manhole', ['drain', 'manhole', 'sewer']],
  ['pedestrian', ['artwork', 'atm', 'bench', 'information', 'pedestrian_crossing', 'post_box', 'toilets', 'vending_machine', 'viewpoint']],
  ['pier', ['pier']],
  ['power', ['cable', 'catenary_mast', 'connection', 'generator', 'insulator', 'minor_line', 'plant', 'portal', 'power_line', 'power_pole', 'power_tower', 'substation', 'switch', 'terminal', 'transformer']],
  ['quay', ['quay']],
  ['recreation', ['camp_site', 'roller_coaster']],
  ['tower', ['bell_tower', 'defensive', 'lighting', 'minaret', 'observation', 'siren', 'watchtower']],
  ['transit', ['bicycle_parking', 'bicycle_rental', 'bus_station', 'bus_stop', 'ferry_terminal', 'motorcycle_parking', 'parking', 'parking_entrance', 'parking_space', 'platform', 'railway_halt', 'railway_station', 'stop_position', 'subway_station']],
  ['transportation', ['charging_station', 'milestone', 'motorway_junction', 'street_cabinet', 'street_lamp', 'traffic_signals']],
  ['utility', ['gasometer', 'pipeline', 'reservoir_covered', 'silo', 'storage_tank', 'utility_pole', 'water_tower']],
  ['waste_management', ['recycling', 'waste_basket', 'waste_disposal']],
  ['water', ['breakwater', 'dam', 'drinking_water', 'fountain', 'weir']]
]
export const INFRASTRUCTURE_TYPES = INFRASTRUCTURE_TABLE.map(([type]) => type)
// code -> [type, class]; every code belongs to one type; a code past the table is returned as it is
export const INFRASTRUCTURE_CLASSES = {}
for (const [type, classes] of INFRASTRUCTURE_TABLE) {
  for (const name of ['other', ...classes]) INFRASTRUCTURE_CLASSES[Object.keys(INFRASTRUCTURE_CLASSES).length + 1] = [type, name]
}
export const HEIGHT_SOURCES = { 0: 'unknown', 1: 'measured', 2: 'floors', 3: 'class default', 4: 'fallback' }
export const SEGMENT_KINDS = { 0: 'unknown', 1: 'road', 2: 'rail' }
export const ROAD_CLASSES = {
  0: 'unknown', 1: 'motorway', 2: 'trunk', 3: 'primary', 4: 'secondary', 5: 'tertiary', 6: 'residential', 7: 'living_street', 8: 'unclassified', 9: 'service', 10: 'pedestrian', 11: 'footway', 12: 'steps', 13: 'path', 14: 'track', 15: 'cycleway', 16: 'bridleway'
}
export const RAIL_CLASSES = { 0: 'unknown', 1: 'standard_gauge', 2: 'narrow_gauge', 3: 'subway', 4: 'light_rail', 5: 'monorail', 6: 'tram', 7: 'funicular' }
export const SUBCLASSES = { 0: 'none', 1: 'link', 2: 'sidewalk', 3: 'crosswalk', 4: 'parking_aisle', 5: 'driveway', 6: 'alley', 7: 'cycle_crossing' }
export const SPAN_KINDS = { 1: 'bridge', 2: 'tunnel', 3: 'order', 4: 'width', 5: 'indoor', 6: 'covered', 7: 'structure', 8: 'beside', 9: 'corrected width', 10: 'shift', 11: 'east', 12: 'north' }
/** The spans of what the bake has corrected of a road, in a file whose data are enhanced (`isEnhanced`). Their kinds come after those of the data, `first` on. `beside`:
 * what goes on beside an edge of a deck, in bits, beyond the `left` and the `right` edge, and `up`, 4 and 8 for the two, a walk or rails, which lie a
 * step above the carriageway. `width`: the corrected width, in decimetres. `shift`: how far the vertices from the first to the last lie to the left of
 * their places in the data; `east` and `north`: how far one vertex lies off that place besides, all three in units of `unitM` metres. Of the first three
 * a range from 0 to 0 is the whole line. They count the vertices with the points along the edges of decks (road-room.js). */
export const CORRECTED = { first: 8, beside: 8, width: 9, shift: 10, east: 11, north: 12, unitM: 0.01, left: 1, right: 2, up: 4 }
/** The numbers of a mouth before its points: how many of these it has, its height over the ground and how high it is (dm), the class of the
 * way (that of rails with `rail` added) and which way it goes in, two thousandths. Its points are counted from the first corner of the house, in
 * units of `unitM` metres. */
export const MOUTH = { fields: 6, rail: 100, unitM: 0.001 }
/** What a bridge is built as: the values of a span of kind 7. */
export const STRUCTURES = { 1: 'arch', 2: 'humpback', 3: 'beam', 4: 'truss', 5: 'suspension', 6: 'cable-stayed', 7: 'masonry arch', 8: 'steel arch' }
export const GREEN_KINDS = { 0: 'unknown', 1: 'park', 2: 'grass', 3: 'forest' }
export const LAND_USE_KINDS = {
  0: 'other', 1: 'residential', 2: 'commercial', 3: 'industrial', 4: 'education', 5: 'medical', 6: 'religious', 7: 'cemetery', 8: 'sport', 9: 'playground', 10: 'plaza', 11: 'parking', 12: 'construction', 13: 'garden', 14: 'transport', 15: 'military', 16: 'entertainment', 17: 'agriculture', 18: 'shrub', 19: 'sand', 20: 'wetland', 21: 'rock', 22: 'scree', 23: 'glacier'
}
export const TERRAIN_POINT_KINDS = { 0: 'other', 1: 'peak', 2: 'saddle', 3: 'volcano', 4: 'hill', 5: 'cliff', 6: 'cave_entrance', 7: 'rock' }
export const ROAD_POINT_KINDS = { 0: 'unknown', 1: 'crossing', 2: 'stop', 3: 'give_way', 4: 'bridge_support', 5: 'bridge_pylon' }
export const MARKINGS = { 0: 'unknown', 1: 'none', 2: 'marked', 3: 'zebra', 4: 'ladder', 5: 'lines', 6: 'dashes', 7: 'dots', 8: 'surface', 9: 'other' }
export const WALL_KINDS = { 0: 'unknown', 1: 'wall', 2: 'retaining_wall', 3: 'city_wall', 4: 'cliff' }
export const WATER_LINE_KINDS = { 0: 'unknown', 1: 'river', 2: 'stream', 3: 'canal', 4: 'drain', 5: 'ditch', 6: 'other' }
export const SPAN_FIELDS = 4
// The road graph's columns of the segment layer, both or neither: per row the vertex of each
// of its nodes (strictly increasing) and the node's number, from 0 in the order the nodes
// first appear in the file.
export const GRAPH_COLUMNS = ['node_vertex', 'node']

export const MAX_HEADER_BYTES = 1 << 20
export const MAX_ROW_GROUPS = 1000000
const MAX_ROWS_PER_GROUP = 10000000
const MAX_LIST_VALUES_PER_GROUP = 100000000
export const MAX_GROUP_BYTES = 2 ** 30
const COMMON = ['layer', 'block', 'kind', 'x0', 'y0', 'part_sizes', 'part_roles', 'xs', 'ys']
const LISTS = ['part_sizes', 'part_roles', 'xs', 'ys']
const GROUP_FIELDS = ['layer', 'block', 'rows', 'start', 'length', 'crc32']

export class CityFileError extends Error {
  constructor (message, where) {
    super(where ? `${where}: ${message}` : message)
    this.name = 'CityFileError'
    this.where = where || null
    this.damaged = true // how a page tells it (language.js)
  }
}

export function layerName (code) {
  return LAYER_NAMES[code] || `layer${code}`
}

const noNumber = () => NaN
export const compressors = {
  ZSTD: (input, outputLength) => {
    // fzstd compares the room it is given with 1, and an array compared with a number is first written
    // out as text, all of it: it is told what to say instead
    const room = new Uint8Array(outputLength)
    room[Symbol.toPrimitive] = noNumber
    const out = decompress(input, room)
    if (out.length !== outputLength) throw new Error('zstd page has the wrong size')
    return out
  }
}

let crcTable = null
export function crc32 (bytes) {
  if (!crcTable) {
    crcTable = new Uint32Array(256)
    for (let n = 0; n < 256; n++) {
      let c = n
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1
      crcTable[n] = c >>> 0
    }
  }
  let crc = 0xFFFFFFFF
  for (let i = 0; i < bytes.length; i++) crc = crcTable[(crc ^ bytes[i]) & 0xFF] ^ (crc >>> 8)
  return (crc ^ 0xFFFFFFFF) >>> 0
}

export const num = value => (typeof value === 'bigint' ? Number(value) : value)
export const isInt = value => typeof value === 'number' && Number.isInteger(value)

export function readHeader (metadata) {
  const entry = (metadata.key_value_metadata || []).find(kv => kv.key === 'citymap')
  if (!entry || typeof entry.value !== 'string') throw new CityFileError("no city file header (key 'citymap') in the file's metadata")
  const size = new TextEncoder().encode(entry.value).length
  if (size > MAX_HEADER_BYTES) throw new CityFileError(`header of ${size} bytes is over the limit of ${MAX_HEADER_BYTES}`)
  let header
  try {
    header = JSON.parse(entry.value)
  } catch (error) {
    throw new CityFileError(`header is not valid JSON: ${error.message}`)
  }
  if (!header || typeof header !== 'object' || Array.isArray(header)) throw new CityFileError('header is not a JSON object')
  if (header.format !== FORMAT) throw new CityFileError(`not a city file: format is ${JSON.stringify(header.format)}`)
  if (!isInt(header.format_version) || header.format_version < OLDEST_VERSION || header.format_version > FORMAT_VERSION) throw new CityFileError(`format version ${JSON.stringify(header.format_version)} is not supported`)
  const problem = placeError(header) || enhancementError(header) || tileGridError(header) || tileError(header) || cutAnchorsError(header) || anchorlessRowsError(header)
  if (problem) throw new CityFileError(problem)
  return header
}

const finite = v => typeof v === 'number' && Number.isFinite(v)
const whole = v => Number.isInteger(v)

/** Whether the data of a file are enhanced: those of version 0 never are. */
export const isEnhanced = header => header.format_version > 0 && header.data_enhancement === true

/** What is wrong with the header's `data_enhancement`, which says that from version 1 on, or null. */
export const enhancementError = header => (!(header.format_version > 0) || typeof header.data_enhancement === 'boolean' ? null : 'data_enhancement is neither true nor false')

/** Whether a layer has a column in a file: `enhanced`, whether its data are. */
export const isThere = (layer, name, enhanced) => name !== 'spans' || layer === SEGMENTS || enhanced

/** What is wrong with the list the column `spans` holds for a building or a tree, or null. Of a building: nothing where the bake left it as it is, else 1
 * where it stands over a street or ends under a deck, 2 a station, 0 neither, and after it its mouths, each `MOUTH.fields` numbers and two for
 * each of its two and more points. Of a tree nothing, or the way to the place it is mapped at, in units. The list lies in `values` from `from` to
 * before `end`. */
export function correctedListError (layer, values, from, end) {
  if (from === end) return null
  if (layer === TREES) return end - from === 2 ? null : 'the place a tree is mapped at is not two numbers'
  if (values[from] < 0 || values[from] > 2) return 'a building stands neither over a street nor beside it'
  for (from++; from < end && values[from] >= 2;) from += MOUTH.fields + 2 * values[from]
  return from === end ? null : "a building's mouths are not whole"
}

export const CUT_ANCHORS = 'cut_anchors'
export const ANCHORLESS_ROWS = 'anchorless_rows'

/** What is wrong with the shape of a header's `cut_anchors`, or null (also when it is
 * absent): a list of integers, three per cut end off the ground (the distance in
 * centimetres to the ground anchor at or beyond the cut, its x and y less the cut point's),
 * a distance of -1 or more, and -1 only with the point 0, 0. The same checks as the native
 * reader. */
export function cutAnchorsError (header) {
  if (!(CUT_ANCHORS in header)) return null
  const values = header[CUT_ANCHORS]
  if (!Array.isArray(values) || !values.length || !values.every(whole)) return 'cut_anchors is not a list of integers'
  if (values.length % 3) return 'cut_anchors does not hold three integers per cut end'
  for (let k = 0; k < values.length; k += 3) {
    if (values[k] < -1) return `cut_anchors holds the distance ${values[k]}, below -1`
    if (values[k] === -1 && (values[k + 1] !== 0 || values[k + 2] !== 0)) return 'cut_anchors holds -1 (no anchor beyond) with a point other than 0, 0'
  }
  return null
}

/** The cut ends (code 1 or 2) of a segment layer whose vertex has a height other than 0, as
 * [row, 0 for its start or 1 for its end], in file order, the start before the end: the
 * order of `cut_anchors`. */
export function offGroundCutEnds (layer) {
  const out = []
  const starts = layer.columns.cut_start
  const ends = layer.columns.cut_end
  const zs = layer.columns.zs
  if (!starts || !ends || !zs) return out
  for (let f = 0; f < layer.featureCount; f++) {
    if (!num(starts[f]) && !num(ends[f])) continue
    const z = listOf(zs, f)
    if (!z || !z.length) continue
    if (num(starts[f]) && Number(z[0]) !== 0) out.push([f, 0])
    if (num(ends[f]) && Number(z[z.length - 1]) !== 0) out.push([f, 1])
  }
  return out
}

/** The header's `cut_anchors` against the segment layer's cut ends off the ground; a file
 * without the field reads as one baked before it existed. */
export function cutAnchorsCountError (header, offGround) {
  const values = header[CUT_ANCHORS]
  if (values === undefined) return null
  if (offGround === 0) return 'cut_anchors is given in a file without a cut end off the ground'
  if (values.length / 3 !== offGround) return `cut_anchors holds ${values.length / 3} cut ends, the segment layer ${offGround} off the ground`
  return null
}

/** What is wrong with the shape of a header's `anchorless_rows`, or null (also when it is
 * absent): row numbers from 0, ascending without repeats. */
export function anchorlessRowsError (header) {
  if (!(ANCHORLESS_ROWS in header)) return null
  const rows = header[ANCHORLESS_ROWS]
  if (!Array.isArray(rows) || !rows.length || !rows.every(whole)) return 'anchorless_rows is not a list of integers'
  if (rows[0] < 0) return `anchorless_rows holds the row ${rows[0]}, below 0`
  for (let k = 1; k < rows.length; k++) {
    if (rows[k] <= rows[k - 1]) return 'anchorless_rows is not in ascending order without repeats'
  }
  return null
}

/** `anchorless_rows` against the segment layer: every listed row held by it, with a cut end
 * and an end of its own. */
export function anchorlessRowsCountError (header, layer) {
  const rows = header[ANCHORLESS_ROWS]
  if (rows === undefined) return null
  const count = layer ? layer.featureCount : 0
  const starts = layer && layer.columns.cut_start
  const ends = layer && layer.columns.cut_end
  for (const row of rows) {
    if (row >= count || !starts || !ends) return `anchorless_rows names row ${row}, and the segment layer holds ${count}`
    const s = num(starts[row])
    const e = num(ends[row])
    if (!s && !e) return `anchorless_rows names row ${row}, which has no cut end`
    if (s && e) return `anchorless_rows names row ${row}, which is cut at both ends`
  }
  return null
}

/** Each segment row's anchor beyond its start and its end, [distance cm, dx, dy] or null
 * (`layer.anchorStart`, `layer.anchorEnd`), and whether its line has no ground anchor, so
 * that its own ends are anchors (`layer.anchorless`). */
export function attachCutAnchors (layer, header) {
  layer.anchorStart = mostly(layer.featureCount, null)
  layer.anchorEnd = mostly(layer.featureCount, null)
  layer.anchorless = mostly(layer.featureCount, false)
  for (const row of header[ANCHORLESS_ROWS] || []) layer.anchorless[row] = true
  const values = header[CUT_ANCHORS]
  if (!values) return layer
  offGroundCutEnds(layer).forEach(([f, side], n) => {
    const triple = values.slice(3 * n, 3 * n + 3)
    if (side === 0) layer.anchorStart[f] = triple
    else layer.anchorEnd[f] = triple
  })
  return layer
}

/** What is wrong with the header's coordinate system, extent or block grid, naming the
 * field, or null; the same checks as the native reader. A file baked before the anchored
 * system has no `system`. */
export function placeError (header) {
  const system = header.system
  if (!system || typeof system !== 'object' || Array.isArray(system)) return "header has no system (the file's coordinate system)"
  if (system.projection !== 'transverse-mercator' || system.ellipsoid !== 'WGS84') return 'system is not the transverse-mercator on WGS84'
  for (const name of ['longitude_of_origin', 'latitude_of_origin', 'scale_factor']) {
    if (!finite(system[name])) return `system.${name} is not a number`
  }
  const extent = header.extent_m
  if (!Array.isArray(extent) || extent.length !== 4 || !extent.every(finite)) return 'header has no extent_m of four numbers'
  if (!(extent[0] < extent[2] && extent[1] < extent[3])) return 'extent_m is empty or inverted'
  const first = header.block_min
  if (!Array.isArray(first) || first.length !== 2 || !first.every(whole)) return 'header has no block_min of two whole numbers'
  if (!whole(header.blocks_x) || header.blocks_x < 1) return 'header has no blocks_x of at least 1'
  return null
}

const has = (object, key) => Object.prototype.hasOwnProperty.call(object, key)
const isObject = value => Boolean(value) && typeof value === 'object' && !Array.isArray(value)

/** What is wrong with a tile file's `tile` object or its `extent_m`, or null; null too for a
 * file without one, which is not a tile file. The same checks as the native reader: the edge
 * in units is `size_m` times 1 / `unit_m` and must be a whole number; the corner must be i
 * and j times it; `extent_m` must be the tile's square in metres, [i·n, j·n, (i+1)·n,
 * (j+1)·n] for the edge n in metres. */
export function tileError (header) {
  if (!has(header, 'tile')) return null
  const tile = header.tile
  if (!isObject(tile)) return 'tile is not an object'
  const problem = gridFieldsError(header, tile, 'tile')
  if (problem) return problem
  const edge = tile.size_m * (1 / header.unit_m)
  if (!whole(tile.i) || !whole(tile.j)) return 'tile.i and tile.j are not whole numbers'
  const corner = tile.corner
  if (!Array.isArray(corner) || corner.length !== 2 || !corner.every(whole) || corner[0] !== tile.i * edge || corner[1] !== tile.j * edge) {
    return 'tile.corner is not i and j times the edge in units'
  }
  const size = tile.size_m
  const square = [tile.i * size, tile.j * size, (tile.i + 1) * size, (tile.j + 1) * size]
  const extent = header.extent_m
  if (!Array.isArray(extent) || extent.length !== 4 || !extent.every(finite) || extent.some((v, k) => v !== square[k])) {
    return "extent_m is not the tile's square"
  }
  return null
}

/** What is wrong with a joined file's `tile_grid` object, or null; null too for a file
 * without one, which is not a joined file. The same checks as the native reader: no `tile`
 * beside it; the tile edge a whole number of units as a tile's is; every value of
 * `extent_m` on a tile border (a whole multiple of the edge in metres); `block_m` a whole
 * number of edges. */
export function tileGridError (header) {
  if (!has(header, 'tile_grid')) return null
  if (has(header, 'tile')) return 'the header holds both tile and tile_grid'
  const grid = header.tile_grid
  if (!isObject(grid)) return 'tile_grid is not an object'
  const problem = gridFieldsError(header, grid, 'tile_grid')
  if (problem) return problem
  const size = grid.size_m
  const extent = header.extent_m
  if (!Array.isArray(extent) || extent.length !== 4 || !extent.every(finite) || !extent.every(v => multiple(v, size))) {
    return 'extent_m does not lie on tile borders'
  }
  const block = header.block_m
  if (!(finite(block) && block > 0 && multiple(block, size))) return 'block_m is not a whole number of tile edges'
  return null
}

// The checks a `tile` and a `tile_grid` object share: the mode, the strip of grid mode, and
// an edge `size_m` that is a whole number of units of `unit_m`.
function gridFieldsError (header, fields, name) {
  if (fields.mode !== 'point' && fields.mode !== 'grid') return `${name}.mode is neither point nor grid`
  if (fields.mode === 'grid' && !whole(fields.strip)) return `a grid ${name} has no integer strip`
  if (!(finite(header.unit_m) && header.unit_m > 0)) return 'unit_m is not a number above 0'
  if (!(finite(fields.size_m) && fields.size_m > 0)) return `${name}.size_m is not a number above 0`
  const edge = fields.size_m * (1 / header.unit_m)
  if (!(edge >= 1 && whole(edge))) return 'the tile edge is not a whole number of units'
  return null
}

// Whether `value` is k times `step` for a whole k: k the nearest whole number to
// value / step, and k · step giving value exactly; the same operations as the native reader.
function multiple (value, step) {
  const quotient = value / step
  return Number.isFinite(quotient) && Math.floor(quotient + 0.5) * step === value
}

export function chunkRange (rowGroup) {
  let start = Infinity
  let total = 0
  for (const column of rowGroup.columns) {
    const meta = column.meta_data
    if (!meta) throw new CityFileError('column chunk without metadata')
    let first = num(meta.data_page_offset)
    if (meta.dictionary_page_offset !== undefined && meta.dictionary_page_offset !== null) {
      first = Math.min(first, num(meta.dictionary_page_offset))
    }
    start = Math.min(start, first)
    total += num(meta.total_compressed_size)
  }
  return [start, total]
}

// The row groups of a file, given one after another, checked against its header: `take(group, index)`, and
// `out`, the list of them.
export function groupsOf (header, count, bytes, footerStart) {
  if (count > MAX_ROW_GROUPS) throw new CityFileError(`${count} row groups are over the limit of ${MAX_ROW_GROUPS}`)
  const listed = header.row_groups
  if (!Array.isArray(listed) || listed.length !== count) throw new CityFileError("the header's row group list does not match the file's row groups")
  const out = []
  const firstFeature = {}
  let rowStart = 0
  const take = (group, index) => {
    const entry = listed[index]
    if (!entry || typeof entry !== 'object' || !GROUP_FIELDS.every(k => isInt(entry[k]))) {
      throw new CityFileError(`row group ${index}: header entry is incomplete`)
    }
    const where = `row group ${index} (layer ${layerName(entry.layer)}, block ${entry.block})`
    const rows = num(group.num_rows)
    if (entry.rows !== rows) throw new CityFileError('row count differs from the header', where)
    if (rows > MAX_ROWS_PER_GROUP) throw new CityFileError(`${rows} rows are over the limit`, where)
    if (num(group.total_byte_size) > MAX_GROUP_BYTES) throw new CityFileError(`${num(group.total_byte_size)} bytes are over the limit`, where)
    for (const column of group.columns) {
      if (num(column.meta_data.num_values) > MAX_LIST_VALUES_PER_GROUP) throw new CityFileError('a column holds more values than the limit', where)
    }
    const [start, length] = chunkRange(group)
    if (start !== entry.start || length !== entry.length) throw new CityFileError("byte range differs from the file's metadata", where)
    if (start < 4 || start + length > footerStart) throw new CityFileError('byte range lies outside the data', where)
    if (crc32(bytes.subarray(start, start + length)) !== entry.crc32) throw new CityFileError('checksum mismatch', where)
    const previous = out[out.length - 1]
    if (previous && previous.layer === entry.layer && previous.block === entry.block) throw new CityFileError('the same layer and block twice in a row', where)
    if (previous && entry.layer < previous.layer) throw new CityFileError('layers out of order', where)
    out.push({ layer: entry.layer, block: entry.block, rows, start, length, crc32: entry.crc32, firstFeature: firstFeature[entry.layer] || 0, rowStart, where })
    firstFeature[entry.layer] = (firstFeature[entry.layer] || 0) + rows
    rowStart += rows
  }
  return { take, out }
}

// The raw footer, parsed by hyparquet's Thrift reader alone, checked before hyparquet
// builds its metadata from it: on some damaged schemas (a negative child count) that step
// does not finish. The same rules as the native reader: a consistent schema tree, leaves
// with a known type, and as many column chunks per row group as leaves.
export function checkRawFooter (buffer, footerStart, size) {
  const reader = { view: new DataView(buffer, 0, size - 8), offset: footerStart }
  const raw = deserializeTCompactProtocol(reader)
  if (reader.offset !== size - 8) throw new CityFileError('footer has bytes after its end')
  const schema = raw.field_2
  if (!Array.isArray(schema) || !schema.length) throw new CityFileError('footer holds no schema')
  let position = 0
  let leaves = 0
  function element (depth) {
    if (depth > 5) throw new CityFileError('schema nests too deep')
    const item = schema[position++]
    if (!item || typeof item !== 'object' || !(item.field_4 instanceof Uint8Array)) throw new CityFileError('schema is cut short')
    const children = item.field_5
    if (children !== undefined) {
      if (!Number.isInteger(children) || children < 1 || children > schema.length) throw new CityFileError(`schema element ${position - 1}: bad number of children`)
      for (let i = 0; i < children; i++) element(depth + 1)
    } else {
      if (!Number.isInteger(item.field_1) || item.field_1 < 0 || item.field_1 > 7) throw new CityFileError(`schema element ${position - 1}: leaf without a known type`)
      leaves++
    }
    if (item.field_3 !== undefined && ![0, 1, 2].includes(item.field_3)) throw new CityFileError(`schema element ${position - 1}: unknown repetition`)
  }
  element(0)
  if (position !== schema.length) throw new CityFileError('schema holds elements outside its tree')
  const groups = raw.field_4
  if (!Array.isArray(groups)) throw new CityFileError('footer holds no row groups')
  groups.forEach((group, index) => {
    if (!group || !Array.isArray(group.field_1) || group.field_1.length !== leaves) throw new CityFileError(`row group ${index}: wrong number of columns`)
    for (const chunk of group.field_1) {
      if (!chunk || typeof chunk.field_3 !== 'object' || !Array.isArray(chunk.field_3.field_3)) throw new CityFileError(`row group ${index}: column chunk without metadata`)
    }
  })
}

const CODECS = new Set(['UNCOMPRESSED', 'SNAPPY', 'GZIP', 'LZO', 'BROTLI', 'LZ4', 'ZSTD', 'LZ4_RAW'])

// Leaf columns of the flat schema list, with their dotted paths (the root's name left out).
export function schemaLeaves (schema) {
  const leaves = []
  let position = 1
  function walk (prefix, children, depth) {
    if (depth > 4) throw new CityFileError('schema nests too deep')
    for (let i = 0; i < children; i++) {
      const element = schema[position++]
      if (!element || typeof element.name !== 'string') throw new CityFileError('schema is cut short')
      if (element.num_children > 0) walk([...prefix, element.name], element.num_children, depth + 1)
      else leaves.push({ path: [...prefix, element.name].join('.'), type: element.type })
    }
  }
  if (!schema.length || !(schema[0].num_children > 0)) throw new CityFileError('schema root has no columns')
  walk([], schema[0].num_children, 0)
  if (position !== schema.length) throw new CityFileError('schema holds elements outside its tree')
  return leaves
}

// The footer's column chunk metadata checked against the schema before anything is read.
export function checkFooter (metadata) {
  const total = rowsOf(metadata)
  if (total !== num(metadata.num_rows)) throw new CityFileError("row groups do not add up to the file's row count")
}

/** The rows of the row groups of a footer, each checked against the schema. */
export function rowsOf (metadata) {
  const leaves = schemaLeaves(metadata.schema)
  let total = 0
  metadata.row_groups.forEach((group, index) => {
    const where = `row group ${index}`
    if (!Array.isArray(group.columns) || group.columns.length !== leaves.length) throw new CityFileError(`${where}: wrong number of columns`)
    const rows = num(group.num_rows)
    if (!isInt(rows) || rows < 0) throw new CityFileError(`${where}: no row count`)
    total += rows
    group.columns.forEach((column, j) => {
      const leaf = leaves[j]
      const at = `${where}, column ${leaf.path}`
      const meta = column.meta_data
      if (!meta || column.file_path) throw new CityFileError(`${at}: column chunk without metadata or in another file`)
      if (!Array.isArray(meta.path_in_schema) || meta.path_in_schema.join('.') !== leaf.path) throw new CityFileError(`${at}: path differs from the schema`)
      if (meta.type !== leaf.type) throw new CityFileError(`${at}: type differs from the schema`)
      if (!CODECS.has(meta.codec)) throw new CityFileError(`${at}: unknown compression`)
      if (!Array.isArray(meta.encodings) || !meta.encodings.length || meta.encodings.some(e => e === undefined)) throw new CityFileError(`${at}: unknown encoding`)
      if (!leaf.path.includes('.') && num(meta.num_values) !== rows) throw new CityFileError(`${at}: value count differs from the row count`)
    })
  })
  return total
}

export function checkSchema (metadata) {
  const names = new Set(metadata.schema.map(element => element.name))
  for (const name of COMMON) if (!names.has(name)) throw new CityFileError(`column ${name} is missing`)
  // a layer column is a list exactly when the format says so
  const leaves = new Set(schemaLeaves(metadata.schema).map(leaf => leaf.path))
  for (const columns of Object.values(LAYER_COLUMNS)) {
    for (const [name, type] of Object.entries(columns)) {
      if (!names.has(name)) continue
      if ((type === 'list') !== leaves.has(`${name}.list.element`)) throw new CityFileError(`column ${name} has the wrong type`)
    }
  }
}

function newPieces () {
  return { block: [], kind: [], partCounts: [], sizes: [], roles: [], x: [], y: [], columns: {} }
}

async function readColumn (buffer, metadata, info, name) {
  let values = null
  await parquetRead({
    file: buffer,
    metadata,
    compressors,
    rowStart: info.rowStart,
    rowEnd: info.rowStart + info.rows,
    columns: [name],
    rowFormat: 'array',
    onComplete: rows => { values = rows.map(row => row[0]) }
  })
  if (!values || values.length !== info.rows) throw new CityFileError(`column ${name}: row count differs from the data`, info.where)
  return values
}

async function readGroup (buffer, metadata, info, known, pieces) {
  const { where } = info
  // The vendored reader settles all sibling column reads before returning rows
  // or propagating an error. Plan and transpose only once per group.
  const columns = [...COMMON, ...known]
  let rows
  await parquetRead({
    file: buffer,
    metadata,
    compressors,
    rowStart: info.rowStart,
    rowEnd: info.rowStart + info.rows,
    columns,
    rowFormat: 'object',
    onComplete: data => { rows = data }
  })
  if (rows?.length !== info.rows) throw new CityFileError('row count differs from the data', where)
  // Object output can omit a column that was not assembled, even if nullable.
  for (const name of columns) {
    if (rows.length && !Object.hasOwn(rows[0], name)) throw new CityFileError(`column ${name} is missing`, where)
  }
  const pieceColumns = known.filter(name => PIECE_COLUMNS.includes(name))
  if (pieceColumns.length && pieceColumns.length !== PIECE_COLUMNS.length) throw new CityFileError('the line piece columns are not all four', where)
  const graphColumns = known.filter(name => GRAPH_COLUMNS.includes(name))
  if (graphColumns.length && graphColumns.length !== GRAPH_COLUMNS.length) throw new CityFileError("the road graph's columns are not both there", where)
  for (const row of rows) {
    if (row.layer !== info.layer || row.block !== info.block) throw new CityFileError('rows of another layer or block', where)
    if (row.kind == null || row.x0 == null || row.y0 == null) throw new CityFileError('missing feature kind or origin', where)
    for (const name of LISTS) {
      if (!Array.isArray(row[name])) throw new CityFileError(`column ${name} is not a list`, where)
    }
    const { part_sizes: sizes, part_roles: roles, xs, ys } = row
    if (sizes.length !== roles.length) throw new CityFileError('part sizes and roles differ in length', where)
    if (xs.length !== ys.length) throw new CityFileError('xs and ys differ in length', where)
    if (sizes.length < 1 || sizes.some(s => !isInt(s) || s < 1)) throw new CityFileError('a feature without parts or a part without vertices', where)
    if (info.layer === INFRASTRUCTURE) {
      if (roles.some(r => !(r in ROLE_NAMES))) throw new CityFileError('a part role other than 0, 1, 2 or 3', where)
      checkInfrastructure(roles, sizes, where)
    } else if (roles.some(r => r !== 0 && r !== 1)) {
      throw new CityFileError('a part role other than 0 or 1', where)
    }
    if (sizes.reduce((a, b) => a + b, 0) !== xs.length) throw new CityFileError('part sizes do not add up to the vertices', where)
    if (xs[0] !== 0 || ys[0] !== 0) throw new CityFileError("a feature's first vertex is not at (x0, y0)", where)
    pieces.block.push(row.block)
    pieces.kind.push(row.kind)
    pieces.partCounts.push(sizes.length)
    for (const s of sizes) pieces.sizes.push(s)
    for (const r of roles) pieces.roles.push(r)
    for (let i = 0; i < xs.length; i++) {
      pieces.x.push(xs[i] + row.x0)
      pieces.y.push(ys[i] + row.y0)
    }
    for (const name of known) {
      const value = row[name]
      const type = LAYER_COLUMNS[info.layer][name]
      if (value === null || value === undefined) {
        if (!NULLABLE.has(name)) throw new CityFileError(`column ${name} is null in its own layer`, where)
        ;(pieces.columns[name] ||= []).push(null)
      } else if (type === 'list') {
        if (!Array.isArray(value) || value.some(v => !isInt(num(v)))) throw new CityFileError(`column ${name} is not a list of integers`, where)
        const list = value.map(num)
        if (name === 'spans' && info.layer === SEGMENTS) checkSpans(list, xs.length, where)
        const problem = name === 'spans' && info.layer !== SEGMENTS ? correctedListError(info.layer, list, 0, list.length) : null
        if (problem) throw new CityFileError(problem, where)
        if (name === 'zs' && info.layer === TERRAIN_POINTS && list.length > 1) throw new CityFileError('a terrain point holds more than one elevation', where)
        if (name === 'zs' && list.length !== 0 && list.length !== xs.length) throw new CityFileError("a feature's heights are neither empty nor one per vertex", where)
        ;(pieces.columns[name] ||= []).push(list)
      } else if (type === 'u64') {
        // never through a Number: the key is kept as an unsigned 64-bit BigInt
        if (typeof value !== 'bigint') throw new CityFileError(`column ${name} is not a 64-bit integer`, where)
        ;(pieces.columns[name] ||= []).push(BigInt.asUintN(64, value))
      } else if (type === 'u32') {
        if (!isInt(num(value))) throw new CityFileError(`column ${name} is not an integer`, where)
        ;(pieces.columns[name] ||= []).push(num(value) >>> 0)
      } else {
        ;(pieces.columns[name] ||= []).push(typeof value === 'bigint' ? Number(value) : value)
      }
    }
    if (pieceColumns.length && (row.line_key === null || row.line_key === undefined) !== (row.piece_start_dm === null || row.piece_start_dm === undefined)) {
      throw new CityFileError('a line piece has a key without a distance or a distance without a key', where)
    }
    if (graphColumns.length) checkNodes(row.node_vertex.map(num), row.node.map(num), xs.length, where)
  }
}

// One geometry per infrastructure row: a point (one part of role point with one vertex), lines
// (every part of role line with two or more vertices) or rings (roles outer and hole).
function checkInfrastructure (roles, sizes, where) {
  const points = roles.filter(r => r === 3).length
  const lines = roles.filter(r => r === 2).length
  const rings = roles.length - points - lines
  if ((points > 0) + (lines > 0) + (rings > 0) > 1) throw new CityFileError('an infrastructure row mixes point, line and ring parts', where)
  if (points > 1 || sizes.some((s, i) => roles[i] === 3 && s !== 1)) throw new CityFileError('an infrastructure point is not one part of one vertex', where)
  if (sizes.some((s, i) => roles[i] === 2 && s < 2)) throw new CityFileError('an infrastructure line part has fewer than two vertices', where)
}

// Per feature as many node numbers as node vertices; the vertices strictly increasing and
// each a vertex of the feature; no negative number.
function checkNodes (vertices, numbers, count, where) {
  if (vertices.length !== numbers.length) throw new CityFileError("a feature's node vertices and node numbers differ in length", where)
  for (let i = 0; i < vertices.length; i++) {
    if (vertices[i] < 0 || vertices[i] >= count) throw new CityFileError("a node lies outside its feature's vertices", where)
    if (i > 0 && vertices[i] <= vertices[i - 1]) throw new CityFileError("a feature's node vertices are not in increasing order", where)
  }
  if (numbers.some(n => n < 0)) throw new CityFileError('a node number is negative', where)
}

// The node numbers of a file, row by row in file order, first appear as 0, 1, 2 and so on.
function checkNumbering (layer) {
  const numbers = layer.columns.node
  if (!numbers) return
  let next = 0 // all below it have appeared
  const see = n => {
    if (n < next) return
    if (n !== next) throw new CityFileError("the road graph's node numbers do not first appear as 0, 1, 2 and so on")
    next++
  }
  if (numbers instanceof Lists) numbers.values.forEach(see)
  else for (const list of numbers) list.forEach(see)
}

// Spans come in fields of four (kind, value, first, last), with first and last vertex inside
// the feature and first not after last. Those of the corrections count other vertices.
function checkSpans (list, vertices, where) {
  if (list.length % SPAN_FIELDS) throw new CityFileError("a feature's spans are not whole (four values per span)", where)
  for (let i = 0; i < list.length; i += SPAN_FIELDS) {
    const first = list[i + 2]
    const last = list[i + 3]
    if (first < 0 || first > last || (last >= vertices && list[i] < CORRECTED.first)) throw new CityFileError("a span lies outside its feature's vertices", where)
  }
}

function offsets (counts) {
  const out = new Float64Array(counts.length + 1)
  for (let i = 0; i < counts.length; i++) out[i + 1] = out[i] + counts[i]
  return out
}

function assemble (code, pieces) {
  return {
    code,
    name: layerName(code),
    featureCount: pieces.block.length,
    block: Int32Array.from(pieces.block),
    kind: Int32Array.from(pieces.kind),
    partOffsets: offsets(pieces.partCounts),
    vertexOffsets: offsets(pieces.sizes),
    x: Float64Array.from(pieces.x),
    y: Float64Array.from(pieces.y),
    roles: Uint8Array.from(pieces.roles),
    columns: pieces.columns
  }
}

/**
 * Read a whole city file from an ArrayBuffer. Returns { header, layers, rowGroups }, with
 * layers in order of their code. In a layer's `columns`, `line_key` holds a BigInt or null
 * and `piece_start_dm` a Number or null per feature; a line layer without them holds lines
 * that were not cut. Throws CityFileError for any damage.
 */
export async function readCity (buffer) {
  try {
    return await read(buffer)
  } catch (error) {
    throw asCityFileError(error)
  }
}

// Damage under any name as a CityFileError.
export function asCityFileError (error) {
  return error instanceof CityFileError ? error : new CityFileError(`damaged file (${error && error.message ? error.message : error})`)
}

/** A city file opened: its footer, header and row group list read and checked, no row yet.
 * Its row groups can then be read apart (`readCityGroups`), and the layers they give put
 * together again (`joinLayers`, `finishCity`). */
export function openCity (buffer) {
  try {
    return open(buffer)
  } catch (error) {
    throw asCityFileError(error)
  }
}

/** Where the footer of a file begins, { bytes, size, footerStart }. */
export function footerOf (buffer) {
  if (!(buffer instanceof ArrayBuffer)) throw new CityFileError('expected an ArrayBuffer')
  const bytes = new Uint8Array(buffer)
  const size = bytes.length
  const magic = [0x50, 0x41, 0x52, 0x31]
  if (size < 12 || magic.some((m, i) => bytes[i] !== m || bytes[size - 4 + i] !== m)) throw new CityFileError('not a Parquet file')
  const footer = new DataView(buffer).getUint32(size - 8, true)
  if (footer > size - 12) throw new CityFileError('footer length exceeds the file')
  return { bytes, size, footerStart: size - 8 - footer }
}

function open (buffer) {
  const { bytes, size, footerStart } = footerOf(buffer)
  checkRawFooter(buffer, footerStart, size)
  const metadata = parquetMetadata(buffer)
  checkFooter(metadata)
  const header = readHeader(metadata)
  const { take, out: groups } = groupsOf(header, metadata.row_groups.length, bytes, footerStart)
  metadata.row_groups.forEach(take)
  checkSchema(metadata)
  return { buffer, metadata, header, groups }
}

async function read (buffer) {
  const city = open(buffer)
  const layers = await readCityGroups(city)
  finishCity(city.header, layers)
  return { header: city.header, layers, rowGroups: city.groups }
}

/** The layers of some of an opened file's row groups (all without `groups`), in order of
 * their code, each with the rows those groups hold. */
export async function readCityGroups ({ buffer, metadata, header, groups: all }, groups = all) {
  const names = new Set(metadata.schema.map(element => element.name))
  const byLayer = new Map()
  for (const info of groups) {
    const known = Object.keys(LAYER_COLUMNS[info.layer] || {}).filter(name => names.has(name) && isThere(info.layer, name, isEnhanced(header)))
    if (!byLayer.has(info.layer)) byLayer.set(info.layer, { known, pieces: newPieces() })
    await readGroup(buffer, metadata, info, known, byLayer.get(info.layer).pieces)
  }
  return [...byLayer.keys()].sort((a, b) => a - b).map(code => assemble(code, byLayer.get(code).pieces))
}

const plain = column => (column instanceof Flags ? Array.from(column, Boolean) : column instanceof Nulls ? new Array(column.length).fill(null) : Array.from(column))
const joinLists = columns => {
  const count = columns.reduce((n, c) => n + c.length, 0)
  const [rows, from, row] = [new Uint32Array(count), new Uint16Array(count), new Uint32Array(count)]
  let n = 0
  columns.forEach((column, k) => { for (let f = 0; f < column.length; f++, n++) { rows[n] = n; from[n] = k; row[n] = f } })
  return Lists.joined(columns, rows, from, row, Infinity, [])
}

/** One layer from the parts of it that were read apart, in the order of the file. */
export function joinLayers (parts) {
  if (parts.length === 1) return parts[0]
  const sum = key => parts.reduce((n, p) => n + p[key].length, 0)
  const out = { code: parts[0].code, name: parts[0].name, featureCount: parts.reduce((n, p) => n + p.featureCount, 0) }
  for (const [key, Type] of [['block', Int32Array], ['kind', Int32Array], ['x', Float64Array], ['y', Float64Array], ['roles', Uint8Array]]) {
    out[key] = new Type(sum(key))
    let at = 0
    for (const part of parts) { out[key].set(part[key], at); at += part[key].length }
  }
  for (const key of ['partOffsets', 'vertexOffsets']) {
    out[key] = new Float64Array(sum(key) - parts.length + 1)
    let at = 0
    for (const part of parts) {
      const before = out[key][at]
      for (let k = 1; k < part[key].length; k++) out[key][at + k] = before + part[key][k]
      at += part[key].length - 1
    }
  }
  out.columns = {}
  for (const name of new Set(parts.flatMap(p => Object.keys(p.columns)))) out.columns[name] = parts.every(p => p.columns[name] instanceof Lists) ? joinLists(parts.map(p => p.columns[name])) : joinNumbers(parts.map(p => p.columns[name])) ?? [].concat(...parts.map(p => (p.columns[name] ? plain(p.columns[name]) : new Array(p.featureCount))))
  return out
}

/** The checks that need a whole file's layers, and the segment layer given the anchors its
 * header holds (`attachCutAnchors`). A file without the segment layer is checked too. */
export function finishCity (header, layers) {
  for (const layer of layers) checkNumbering(layer)
  const segments = layers.find(layer => layer.code === 2)
  const problem = cutAnchorsCountError(header, segments ? offGroundCutEnds(segments).length : 0) || anchorlessRowsCountError(header, segments)
  if (problem) throw new CityFileError(problem)
  if (segments) attachCutAnchors(segments, header)
}

// ----------------------------------------------------------------------- canonical dump

export function dumpString (text) {
  let out = '"'
  for (const char of text) {
    const code = char.codePointAt(0)
    if (char === '"') out += '\\"'
    else if (char === '\\') out += '\\\\'
    else if (char === '\b') out += '\\b'
    else if (char === '\f') out += '\\f'
    else if (char === '\n') out += '\\n'
    else if (char === '\r') out += '\\r'
    else if (char === '\t') out += '\\t'
    else if (code < 0x20) out += '\\u' + code.toString(16).padStart(4, '0')
    else out += char
  }
  return out + '"'
}

export function dumpValue (value) {
  if (value === null || value === undefined) return 'null'
  if (typeof value === 'boolean') return value ? 'true' : 'false'
  if (typeof value === 'bigint') value = Number(value)
  if (typeof value === 'number') {
    if (Number.isInteger(value) && Math.abs(value) < 2 ** 53) return String(value === 0 ? 0 : value)
    const view = new DataView(new ArrayBuffer(8))
    view.setFloat64(0, value, false)
    let hex = ''
    for (let i = 0; i < 8; i++) hex += view.getUint8(i).toString(16).padStart(2, '0')
    return 'f64:' + hex
  }
  if (typeof value === 'string') return dumpString(value)
  throw new Error(`no dump notation for ${typeof value}`)
}

export function leaves (value, path, out) {
  if (Array.isArray(value)) {
    if (value.length === 0) out.push([path, '[]'])
    value.forEach((item, i) => leaves(item, path ? `${path}.${i}` : String(i), out))
  } else if (value !== null && typeof value === 'object') {
    const keys = Object.keys(value)
    if (keys.length === 0) out.push([path, '{}'])
    for (const key of keys) leaves(value[key], path ? `${path}.${key}` : key, out)
  } else {
    out.push([path, dumpValue(value)])
  }
  return out
}

export const byCodePoint = (a, b) => {
  const x = [...a]
  const y = [...b]
  for (let i = 0; i < Math.min(x.length, y.length); i++) {
    const d = x[i].codePointAt(0) - y[i].codePointAt(0)
    if (d) return d
  }
  return x.length - y.length
}

/** The canonical dump of a city, as text with a newline after every line. */
export function dumpCity (city) {
  const lines = ['citymap-dump 0']
  for (const [path, value] of leaves(city.header, '', []).sort((a, b) => byCodePoint(a[0], b[0]))) {
    lines.push(`header ${path} ${value}`)
  }
  for (const layer of city.layers) {
    const known = Object.keys(layer.columns).sort(byCodePoint)
    lines.push(`layer ${layer.name} ${layer.code} ${layer.featureCount}`)
    for (let f = 0; f < layer.featureCount; f++) {
      lines.push(`feature ${f} block ${layer.block[f]} kind ${layer.kind[f]}`)
      for (const name of known) {
        const value = layer.columns[name][f]
        if (Array.isArray(value)) lines.push(['attr', name, ...value.map(dumpValue)].join(' '))
        // the 64-bit key in decimal at any size, where `f64:` would not be exact
        else if (name === 'line_key' && typeof value === 'bigint') lines.push(`attr ${name} ${value.toString()}`)
        else lines.push(`attr ${name} ${dumpValue(value)}`)
      }
      for (let p = layer.partOffsets[f]; p < layer.partOffsets[f + 1]; p++) {
        const first = layer.vertexOffsets[p]
        const last = layer.vertexOffsets[p + 1]
        lines.push(`part ${ROLE_NAMES[layer.roles[p]] || 'outer'} ${last - first}`)
        for (let v = first; v < last; v++) lines.push(`vertex ${layer.x[v]} ${layer.y[v]}`)
      }
    }
  }
  return lines.join('\n') + '\n'
}

// Optional companions are addressed by field and final ordinal within a layer.
export const EXTRA_FIELDS = ['street_names', 'places', 'roof_shape', 'facade_material', 'num_floors',
  'building_names', 'speed_limits', 'prohibited_transitions', 'operating_status']

function sameIdentity (a, b) {
  if (a === b) return true
  return a && b && typeof a === 'object' && typeof b === 'object' &&
    Object.keys(a).length === Object.keys(b).length && Object.keys(a).every(k => sameIdentity(a[k], b[k]))
}

function validateExtra (header, group, data) {
  const k = group.field
  const count = layer => header.row_groups.reduce((n, g) => n + (g.layer === layer ? g.rows : 0), 0)
  const string = s => typeof s === 'string'
  const text = s => string(s) && s.trim().length > 0
  const ordered = (s, prev) => text(s) && (!prev || compareUtf8(prev, s) < 0)
  if (k === 'street_names') {
    const [names, refs] = data
    if (data.length !== 2 || !names.every((s, i) => ordered(s, names[i - 1])) ||
        refs.length !== count(2) || refs.some(v => v !== null && !(Number.isInteger(v) && v >= 0 && v < names.length))) {
      throw new CityFileError('invalid street reference')
    }
    data = refs
  } else if (k === 'speed_limits' || k === 'prohibited_transitions') {
    const validRule = r => r && typeof r === 'object' && !Array.isArray(r) &&
      (k !== 'prohibited_transitions' || (Array.isArray(r.sequence) && r.sequence.length &&
       r.sequence.every(s => string(s.segment_id) && string(s.connector_id))))
    if (data.length !== count(2) || data.some(v => v !== null &&
        !(text(v.segment_id) && Array.isArray(v.rules) && v.rules.length && v.rules.every(validRule)))) {
      throw new CityFileError('invalid segment restriction')
    }
  } else if (k === 'operating_status') {
    let previous
    for (const p of data) {
      if (p === null) continue
      if (p.length !== 3 || !ordered(p[0], previous) || !text(p[1]) ||
          !p[2].every(s => s.length === 3 && text(s[0]) && s.every(string))) throw new CityFileError('invalid place status')
      previous = p[0]
    }
  } else if (k === 'places') {
    const edge = Math.round(header.tile.size_m / header.unit_m)
    const inside = (v, i) => Number.isInteger(v) && v >= header.tile.corner[i] && v < header.tile.corner[i] + edge
    for (const [i, p] of data.entries()) {
      if (p.length !== 6 || !ordered(p[0], data[i - 1]?.[0]) || !inside(p[1], 0) || !inside(p[2], 1) ||
          !p.slice(3, 5).every(v => v === null || string(v)) ||
          !p[5].every(s => s.length === 3 && text(s[0]) && s.every(string))) throw new CityFileError('invalid place')
    }
  } else if (data.length !== count(1) || data.some(v => v !== null &&
    !(k === 'num_floors' ? Number.isInteger(v) && v > 0 && v <= 2147483647 : text(v)))) {
    throw new CityFileError('invalid building data')
  }
  if (group.total !== data.length || group.known !== data.filter(v => v !== null).length) throw new CityFileError('extra coverage')
}

function compareUtf8 (a, b) {
  const x = Array.from(a)
  const y = Array.from(b)
  for (let i = 0; i < Math.min(x.length, y.length); i++) {
    const d = x[i].codePointAt(0) - y[i].codePointAt(0)
    if (d) return d
  }
  return x.length - y.length
}

export async function readExtras (header, buffer, fields = EXTRA_FIELDS) {
  if (fields.some(f => !EXTRA_FIELDS.includes(f))) throw new CityFileError('invalid extra field')
  const metadata = parquetMetadata(buffer)
  const entry = metadata.key_value_metadata?.find(kv => kv.key === 'cityextras')
  const h = JSON.parse(entry?.value || '{}')
  if (h.version !== 1 || !['tile', 'unit_m', 'system', 'release', 'row_groups'].every(k => sameIdentity(h.base[k], header[k]))) {
    throw new CityFileError('mismatched extras tile, release or row directory')
  }
  const available = h.groups.map(g => g.field)
  if (!available.length || available.length !== metadata.row_groups.length ||
      !sameIdentity(available, EXTRA_FIELDS.filter(k => available.includes(k)))) throw new CityFileError('invalid extra directory')
  const values = {}
  const bytes = new Uint8Array(buffer)
  const end = bytes.length - 8 - new DataView(buffer).getUint32(bytes.length - 8, true)
  let pos = 4
  for (const [i, g] of h.groups.entries()) {
    const rg = metadata.row_groups[i]
    const [start, length] = chunkRange(rg)
    if (num(rg.num_rows) !== 1 || rg.columns.length !== 1 || start !== pos || g.start !== start ||
        g.length !== length || start + length > end) throw new CityFileError('invalid extras range')
    pos += length
    if (fields.includes(g.field)) {
      if (crc32(bytes.subarray(start, pos)) !== g.crc32) throw new CityFileError('extras checksum mismatch')
      const [payload] = await readColumn(buffer, metadata, { rowStart: i, rows: 1 }, 'payload')
      const data = JSON.parse(typeof payload === 'string' ? payload : new TextDecoder('utf-8', { fatal: true }).decode(payload))
      validateExtra(header, g, data)
      values[g.field] = data
    }
  }
  if (pos !== end) throw new CityFileError('invalid extras length')
  if (values.places && values.operating_status &&
      (values.places.length !== values.operating_status.length || values.operating_status.some((s, i) =>
        s !== null && (s[0] !== values.places[i][0] || !sameIdentity(s[2], values.places[i][5]))))) {
    throw new CityFileError('mismatched place statuses')
  }
  if (values.places || (values.operating_status && !available.includes('places'))) {
    const sources = new Set((values.places || values.operating_status).filter(Boolean).flatMap(p =>
      p.at(-1).map(([d, l]) => d + ' (' + (l || 'license unspecified') + ')')))
    const expected = ['Overture Maps Foundation (release ' + header.release + ') - Places', ...Array.from(sources).sort(compareUtf8)]
    if (!sameIdentity(h.notices, expected)) throw new CityFileError('incorrect Places credits')
  }
  return { available, values, groups: h.groups, notices: h.notices || [] }
}
