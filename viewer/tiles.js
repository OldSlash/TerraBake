// Tile sets in the viewer: the set.json of a set, the tiles named by its folder listing and
// chosen for the camera, the scene origin, the check of each tile by its own
// header, the layers of the loaded tiles merged into one layer per name (the pieces of cut
// lines joined as the join of the bake joins them), one order of drawing, the credit of the
// loaded tiles and the lines of their borders. No browser API is used, so the same code is
// tested under Node.
//
// A set is opened by the link of its set.json in ?file= (a strip of the grid with &strip=);
// its tiles are the files `<i>_<j>.city.parquet` of its tile folder, `tiles/` beside a point
// set's set.json, the strip's folder beside the grid's. Coordinates stay integers in units
// from the system's origin until the merge, which takes one scene origin (a tile corner)
// off every vertex: the GPU never sees a strip's millions of metres, and a point two tiles
// share gets the same scene coordinates, bit for bit.

import { Told, say } from './language.js'
import { Flags, Lists, Nulls, Some, listOf, mostly } from './lists.js'
import { DRAWN, drawnOfPieces } from './road-room.js'
export class SetError extends Told {}
const refuse = (what, values) => { throw new SetError(say(`set.${what}`, values)) }

export const DEFAULT_WINDOW_M = 10000
/** The same drawn light: a telephone holds a third of the tiles. From up to 1 km above the ground nothing of what is left out would be
 * seen, for the haze lies before it; from 3 km the far corner of the window is. */
export const LIGHT_WINDOW_M = 6000

/** The window (metres) of an address: what it asks for, or that of a map drawn in full or light. */
export const windowOf = (search, asked, light) => (light && !new URLSearchParams(search).has('window') ? LIGHT_WINDOW_M : asked)
const SPAN_FIELDS = 4
const PART_DISTANCE_DM = 1 // how far a next part's distance may fall short of the end before

/** Whether a link names a set's set.json rather than a city file. */
export function isSetLink (link) {
  return /(^|[/\\])set\.json([?#].*)?$/.test(String(link))
}

/** The name of the folder that holds a set's set.json: a point set is named after its area. */
export function setName (link) {
  const path = String(link).split(/[?#]/)[0].split('/').filter(Boolean)
  return path.length >= 2 ? decodeURIComponent(path[path.length - 2]) : ''
}

const finite = value => typeof value === 'number' && Number.isFinite(value)

/**
 * The fields of a set's set.json the viewer uses, checked: { mode, strip, sizeM, unitM, edge
 * (the tile edge in units), system (a point set's; null for the grid, whose tiles say it),
 * enhanced (whether the data of its tiles are), hasTerrain }. A set.json without a city part is refused, a grid's without a strip too.
 */
export function readSet (json, link = 'set.json', strip = null) {
  const wrong = field => refuse('not_a_set', { file: link, field })
  if (!json || typeof json !== 'object') wrong('mode')
  const mode = json.mode
  if (mode !== 'point' && mode !== 'grid') wrong('mode')
  if (!json.city || typeof json.city !== 'object') refuse('no_city', { file: link })
  if (!finite(json.size_m) || json.size_m <= 0) wrong('size_m')
  if (!finite(json.unit_m) || json.unit_m <= 0) wrong('unit_m')
  if (mode === 'point' && (!json.system || typeof json.system !== 'object')) wrong('system')
  if (mode === 'grid' && (strip === null || strip === undefined)) refuse('needs_strip', { file: link })
  if (mode === 'point' && strip !== null && strip !== undefined) refuse('no_strips', { file: link })
  const edge = Math.round(json.size_m / json.unit_m)
  if (Math.abs(edge * json.unit_m - json.size_m) > 1e-9 * json.size_m) wrong('size_m')
  return {
    mode,
    strip: mode === 'grid' ? String(strip) : null,
    sizeM: json.size_m,
    unitM: json.unit_m,
    edge,
    system: mode === 'point' ? json.system : null,
    enhanced: json.data_enhancement === true,
    hasTerrain: Boolean(json.terrain && typeof json.terrain === 'object')
  }
}

/** The folder of a link, with its trailing `/`, in the link's own form. */
function linkFolder (link) {
  const path = String(link).split(/[?#]/)[0]
  const cut = path.lastIndexOf('/')
  return cut < 0 ? '' : path.slice(0, cut + 1)
}

/** The link of a set's tile folder, in the form of the set.json's link: `tiles/` beside a
 * point set's set.json, the strip's folder beside the grid's. */
export function tileFolder (setLink, set) {
  return `${linkFolder(setLink)}${set.mode === 'grid' ? `${encodeURIComponent(set.strip)}/` : 'tiles/'}`
}

/** The tile of a name `<i>_<j>` of a listing, or null for any other name. */
function tileOfName (name) {
  const match = /^(-?\d+)_(-?\d+)$/.exec(name)
  return match ? { i: Number(match[1]), j: Number(match[2]) } : null
}

/**
 * The tiles a folder listing names (the maps of `readListing`, each `<i>_<j>`), by j, then i:
 * [{ i, j, file, terrainFile }]. Any other name is left out; none at all is an error.
 */
export function tilesOfListing (listing, folder = 'tiles/') {
  const tiles = []
  for (const map of listing.maps) {
    const place = tileOfName(map.name)
    if (place) tiles.push({ ...place, file: map.file, terrainFile: `${map.name}.terrain.parquet` })
  }
  if (!tiles.length) refuse('no_tiles', { folder })
  return tiles.sort((a, b) => a.j - b.j || a.i - b.i)
}

/** The range of tiles: [i0, i1, j0, j1]. */
export function tileRange (tiles) {
  let i0 = Infinity; let i1 = -Infinity; let j0 = Infinity; let j1 = -Infinity
  for (const t of tiles) {
    i0 = Math.min(i0, t.i); i1 = Math.max(i1, t.i)
    j0 = Math.min(j0, t.j); j1 = Math.max(j1, t.j)
  }
  return [i0, i1, j0, j1]
}

/** Whether a set's tiles span no more than the window east to west and south to north. */
export function loadedWhole (tiles, sizeM, windowM) {
  const [i0, i1, j0, j1] = tileRange(tiles)
  return (i1 - i0 + 1) * sizeM <= windowM + 1e-9 && (j1 - j0 + 1) * sizeM <= windowM + 1e-9
}

/**
 * The tiles to load: every tile of a set the window holds whole; otherwise the tiles whose
 * centres lie within half the window of the target (x, y in metres from the system's
 * origin) east to west and south to north.
 */
export function chooseTiles (tiles, sizeM, windowM, target) {
  if (loadedWhole(tiles, sizeM, windowM)) return tiles.slice()
  const half = windowM / 2
  return tiles.filter(t => Math.abs((t.i + 0.5) * sizeM - target[0]) <= half + 1e-9 && Math.abs((t.j + 0.5) * sizeM - target[1]) <= half + 1e-9)
}

/** Whether the target has moved more than a quarter of the window from where the tiles
 * were chosen. */
export function windowMoved (chosenAt, target, windowM) {
  return Math.abs(target[0] - chosenAt[0]) > windowM / 4 || Math.abs(target[1] - chosenAt[1]) > windowM / 4
}

/** The scene origin in units for tiles i0..i1, j0..j1 of edge N units: the corner
 * (N times floor((i0 + i1 + 1) / 2), N times floor((j0 + j1 + 1) / 2)). */
export function originOfRange (i0, i1, j0, j1, edge) {
  return [edge * Math.floor((i0 + i1 + 1) / 2), edge * Math.floor((j0 + j1 + 1) / 2)]
}

/** The scene origin of loaded tiles. */
export function sceneOrigin (tiles, edge) {
  const [i0, i1, j0, j1] = tileRange(tiles)
  return originOfRange(i0, i1, j0, j1, edge)
}

/** The scene origin of a city file: over the tiles of a joined file's `extent_m` and
 * `tile_grid`, over a tile file's one tile, and the system's origin for any other file. */
export function fileOrigin (header) {
  const unit = header.unit_m
  if (header.tile && Number.isInteger(header.tile.i)) {
    const edge = Math.round(header.tile.size_m / unit)
    return originOfRange(header.tile.i, header.tile.i, header.tile.j, header.tile.j, edge)
  }
  if (header.tile_grid && Array.isArray(header.extent_m)) {
    const size = header.tile_grid.size_m
    const edge = Math.round(size / unit)
    const [west, south, east, north] = header.extent_m
    return originOfRange(Math.round(west / size), Math.round(east / size) - 1, Math.round(south / size), Math.round(north / size) - 1, edge)
  }
  return [0, 0]
}

function canonical (value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`
  if (value && typeof value === 'object') return `{${Object.keys(value).sort().map(k => `${JSON.stringify(k)}:${canonical(value[k])}`).join(',')}}`
  return JSON.stringify(value)
}

/** The error for a tile whose header differs from its place in the set in `field`: it names
 * the tile and the field. */
export function tileError (tile, setLink, field) {
  return new SetError(say('set.other_tile', { file: tile, set: setLink, field }))
}

/**
 * The first field in which a loaded tile's header differs from what its file name, its
 * folder and the set say, or null: `tile` (its mode, strip, edge, i or j), `unit_m`, or
 * `system` (the set's `system` when it has one: a point set's from its set.json, a strip's
 * that of its first tile read, so that all loaded tiles share one).
 */
export function tileProblem (header, entry, set) {
  const tile = header.tile
  if (!tile || tile.mode !== set.mode || tile.i !== entry.i || tile.j !== entry.j || !finite(tile.size_m) || Math.abs(tile.size_m - set.sizeM) > 1e-9) return 'tile'
  if (set.mode === 'grid' && String(tile.strip) !== set.strip) return 'tile'
  if (!finite(header.unit_m) || Math.abs(header.unit_m - set.unitM) > 1e-12) return 'unit_m'
  if (set.system && canonical(header.system) !== canonical(set.system)) return 'system'
  return null
}

// ---------------------------------------------------------------------------- the merge

const LINE_LAYERS = new Set(['segments', 'water_lines', 'walls'])
const PIECE_NAMES = ['line_key', 'piece_start_dm', 'cut_start', 'cut_end']
// The road graph's columns: the viewer draws nothing from them, so the merge leaves them out
// (its node numbers are per file, and a set's pieces would carry the numbers of their tiles).
const GRAPH_NAMES = ['node_vertex', 'node']

// One feature of a layer as plain arrays: its parts as [xs, ys], roles, kind and columns
// (without the road graph's).
function featureOf (layer, f, origin) {
  const parts = []
  const roles = []
  for (let p = layer.partOffsets[f]; p < layer.partOffsets[f + 1]; p++) {
    const a = layer.vertexOffsets[p]
    const b = layer.vertexOffsets[p + 1]
    const xs = new Array(b - a)
    const ys = new Array(b - a)
    for (let v = a; v < b; v++) {
      xs[v - a] = layer.x[v] - origin[0]
      ys[v - a] = layer.y[v] - origin[1]
    }
    parts.push([xs, ys])
    roles.push(layer.roles[p])
  }
  const columns = {}
  for (const name of Object.keys(layer.columns)) {
    if (!GRAPH_NAMES.includes(name)) columns[name] = layer.columns[name] instanceof Flags ? Boolean(layer.columns[name][f]) : listOf(layer.columns[name], f)
  }
  // the anchors the file holds beyond the row's cut ends off the ground (reader.js)
  const anchorStart = layer.anchorStart ? layer.anchorStart[f] : null
  const anchorEnd = layer.anchorEnd ? layer.anchorEnd[f] : null
  // a row whose line has no ground anchor: its own ends are its anchors
  const anchorless = Boolean(layer.anchorless && layer.anchorless[f])
  return { kind: layer.kind[f], block: layer.block[f], parts, roles, columns, anchorStart, anchorEnd, anchorless }
}

/** Spans (rows of kind, value, first, last) with those of one kind and value that overlap
 * or meet merged into one, sorted by kind, value and first vertex (as the bake does). */
export function mergeSpans (spans) {
  const rows = []
  for (let k = 0; k + SPAN_FIELDS <= spans.length; k += SPAN_FIELDS) rows.push(spans.slice(k, k + SPAN_FIELDS))
  rows.sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2] || a[3] - b[3])
  const merged = []
  for (const [kind, value, first, last] of rows) {
    const top = merged[merged.length - 1]
    if (top && top[0] === kind && top[1] === value && first <= top[3]) top[3] = Math.max(top[3], last)
    else merged.push([kind, value, first, last])
  }
  return merged.flat()
}

// The drawn length of a piece in decimetres, its edges added one after the other.
function lengthDm (xs, ys, unit) {
  let total = 0
  for (let i = 0; i < xs.length - 1; i++) {
    const dx = xs[i + 1] - xs[i]
    const dy = ys[i + 1] - ys[i]
    total += Math.sqrt(dx * dx + dy * dy)
  }
  return total * unit * 10
}

/**
 * The pieces of one key joined into rows, as the join of the bake joins them: in order of
 * distance, pieces of equal distance in the order that continues the row; a piece ending on
 * a cut and the next starting on it at the same point and height are joined (a point the
 * cut added dropped, a vertex on the border kept once); a piece ending at its part's own
 * end and the next starting at its own start, its distance at least the end of the piece
 * before less 1 dm, become two parts of one row. Each row: the features it holds, its
 * parts, spans and heights, and its cut codes at its first and last vertex.
 */
export function joinPieces (pieces, unit) {
  const order = pieces.slice().sort((a, b) => a.columns.piece_start_dm - b.columns.piece_start_dm || a.at - b.at)
  const points = piece => {
    const [xs, ys] = piece.parts[0]
    const zs = piece.columns.zs && piece.columns.zs.length ? piece.columns.zs : new Array(xs.length).fill(0)
    return [xs, ys, zs]
  }
  const runs = []
  let run = null
  let last = null
  let lastLength = 0
  const continues = (piece) => {
    const code = last.columns.cut_end
    if (code === 0 || piece.columns.cut_start !== code) return false
    const [xs, ys, zs] = points(piece)
    const part = run.parts[run.parts.length - 1]
    const n = part.xs.length - 1
    return xs[0] === part.xs[n] && ys[0] === part.ys[n] && zs[0] === part.zs[n]
  }
  for (let n = 0; n < order.length; n++) {
    let piece = order[n]
    if (run && !continues(piece)) {
      for (let m = n + 1; m < order.length && order[m].columns.piece_start_dm === piece.columns.piece_start_dm; m++) {
        if (continues(order[m])) {
          [order[n], order[m]] = [order[m], order[n]]
          piece = order[n]
          break
        }
      }
    }
    const [xs, ys, zs] = points(piece)
    const spans = piece.columns.spans ? piece.columns.spans.slice() : []
    let offset
    if (run && continues(piece)) {
      const part = run.parts[run.parts.length - 1]
      offset = run.count - 1
      if (piece.columns.cut_start === 1) run.dropped.add(offset)
      else run.joints.add(offset)
      part.xs.push(...xs.slice(1)); part.ys.push(...ys.slice(1)); part.zs.push(...zs.slice(1))
      run.count += xs.length - 1
    } else if (run && last.columns.cut_end === 0 && piece.columns.cut_start === 0 &&
        piece.columns.piece_start_dm >= last.columns.piece_start_dm + lastLength - PART_DISTANCE_DM - 1e-6) {
      offset = run.count
      run.parts.push({ xs: xs.slice(), ys: ys.slice(), zs: zs.slice() })
      run.count += xs.length
    } else {
      if (run) runs.push(run)
      offset = 0
      run = { pieces: [], parts: [{ xs: xs.slice(), ys: ys.slice(), zs: zs.slice() }], spans: [], count: xs.length, dropped: new Set(), joints: new Set() }
    }
    for (let k = 0; k + SPAN_FIELDS <= spans.length; k += SPAN_FIELDS) run.spans.push(spans[k], spans[k + 1], spans[k + 2] + offset, spans[k + 3] + offset)
    run.pieces.push(piece)
    last = piece
    lastLength = lengthDm(xs, ys, unit)
  }
  if (run) runs.push(run)
  return runs.map(r => {
    let spans = mergeSpans(r.spans)
    if (r.joints.size) {
      const kept = []
      for (let k = 0; k < spans.length; k += SPAN_FIELDS) {
        if (spans[k + 2] === spans[k + 3] && r.joints.has(spans[k + 2])) continue
        kept.push(...spans.slice(k, k + SPAN_FIELDS))
      }
      spans = kept
    }
    // the new number of every point once the points the cut added are dropped
    const newIndex = []
    let kept = -1
    for (let v = 0; v < r.count; v++) {
      if (!r.dropped.has(v)) kept++
      newIndex.push(kept)
    }
    for (let k = 0; k < spans.length; k += SPAN_FIELDS) {
      if (r.dropped.has(spans[k + 2]) || r.dropped.has(spans[k + 3])) throw Object.assign(new Error('a span ends at a point a cut added'), { damaged: true })
      spans[k + 2] = newIndex[spans[k + 2]]
      spans[k + 3] = newIndex[spans[k + 3]]
    }
    const parts = []
    const zsAll = []
    let v = 0
    for (const part of r.parts) {
      const xs = []; const ys = []
      for (let k = 0; k < part.xs.length; k++, v++) {
        if (r.dropped.has(v)) continue
        xs.push(part.xs[k]); ys.push(part.ys[k]); zsAll.push(part.zs[k])
      }
      parts.push([xs, ys])
    }
    const first = r.pieces[0]
    const end = r.pieces[r.pieces.length - 1]
    const whole = runs.length === 1 && first.columns.piece_start_dm === 0 && first.columns.cut_start === 0 && end.columns.cut_end === 0
    return {
      first,
      pieces: r.pieces,
      parts,
      spans,
      zs: zsAll.some(z => z !== 0) ? zsAll : [],
      cutStart: whole ? 0 : first.columns.cut_start,
      cutEnd: whole ? 0 : end.columns.cut_end,
      // a cut end the join leaves open keeps the anchor its piece holds; one it closes has none
      anchorStart: whole ? null : (first.anchorStart || null),
      anchorEnd: whole ? null : (end.anchorEnd || null),
      // listed, as the join lists it, when one of its pieces was and it has a cut end and an
      // end of its own: its line has no ground anchor
      anchorless: !whole && Boolean(first.columns.cut_start) !== Boolean(end.columns.cut_end) && r.pieces.some(piece => piece.anchorless),
      whole
    }
  })
}

// Order of features by their content: the vertices in order, then the parts (sizes and
// roles), the kind and the columns by name.
function compareValues (a, b) {
  if (a === b) return 0
  if (a === null || a === undefined) return -1
  if (b === null || b === undefined) return 1
  if (Array.isArray(a)) {
    for (let k = 0; k < Math.min(a.length, b.length); k++) {
      const d = compareValues(a[k], b[k])
      if (d) return d
    }
    return a.length - b.length
  }
  if (typeof a === 'bigint' || typeof b === 'bigint') return BigInt(a) < BigInt(b) ? -1 : BigInt(a) > BigInt(b) ? 1 : 0
  if (typeof a === 'boolean') return Number(a) - Number(b)
  return a < b ? -1 : a > b ? 1 : 0
}

export function compareFeatures (p, q) {
  // Most comparisons finish at the first vertex. Only flatten multipart ties.
  const a = p.parts[0]; const b = q.parts[0]
  if (a?.[0].length && b?.[0].length) {
    const first = a[0][0] - b[0][0] || a[1][0] - b[1][0]
    if (first) return first
  }
  const flat = f => {
    if (f.parts.length === 1) return f.parts[0]
    const xs = []; const ys = []
    for (const [px, py] of f.parts) { xs.push(...px); ys.push(...py) }
    return [xs, ys]
  }
  const [ax, ay] = p.flat || (p.flat = flat(p))
  const [bx, by] = q.flat || (q.flat = flat(q))
  for (let k = 0; k < Math.min(ax.length, bx.length); k++) {
    if (ax[k] !== bx[k]) return ax[k] - bx[k]
    if (ay[k] !== by[k]) return ay[k] - by[k]
  }
  if (ax.length !== bx.length) return ax.length - bx.length
  if (p.parts.length !== q.parts.length) return p.parts.length - q.parts.length
  for (let k = 0; k < p.parts.length; k++) {
    const d = p.parts[k][0].length - q.parts[k][0].length || p.roles[k] - q.roles[k]
    if (d) return d
  }
  if (p.kind !== q.kind) return p.kind - q.kind
  // (what is drawn of a line last, for a map without corrections has its lines in the same order)
  const names = [...new Set([...Object.keys(p.columns), ...Object.keys(q.columns)])].sort((a, b) => (a === DRAWN) - (b === DRAWN) || (a < b ? -1 : 1))
  for (const name of names) {
    const d = compareValues(p.columns[name], q.columns[name])
    if (d) return d
  }
  return 0
}

/**
 * The layers of the given cities (each { header, layers }, in the order of the tiles) merged
 * into one layer per name, in order of their code, coordinates less `origin` (units): the
 * pieces of cut lines joined, every layer in one order of its features' content, and per
 * part its cut codes at its first and last vertex (`cutStart`, `cutEnd`). A single city
 * goes through the same steps, so a set loaded whole and its joined file give equal layers.
 */
export function mergeLayers (cities, origin = [0, 0]) {
  const byName = new Map()
  for (const city of cities) {
    const unit = city.header.unit_m
    for (const layer of city.layers) {
      if (!byName.has(layer.name)) byName.set(layer.name, { code: layer.code, unit, layers: [], columns: new Set() })
      const entry = byName.get(layer.name)
      for (const c of Object.keys(layer.columns)) if (!GRAPH_NAMES.includes(c)) entry.columns.add(c)
      entry.layers.push(layer)
    }
  }
  const out = []
  for (const [name, entry] of [...byName.entries()].sort((a, b) => a[1].code - b[1].code)) {
    if (!entry.columns.has('line_key')) {
      out.push(sortedLayer(name, entry, origin))
      continue
    }
    out.push(lineLayer(name, entry, origin))
  }
  return out
}

// The features in one order of their content: most are told apart by their first vertex.
// A layer whose lines may be cut: the pieces of a cut line joined, all rows sorted. Only the cut
// lines become objects; the other rows are copied from where they lie, since a city has a
// hundred thousand of them.
function lineLayer (name, { code, unit, layers, columns }, origin) {
  const pieces = []
  const all = layers.reduce((n, l) => n + l.featureCount, 0)
  const from = new Uint32Array(all)
  const row = new Uint32Array(all)
  let whole = 0 // the rows from here on are the joined lines
  let at = 0
  layers.forEach((layer, k) => {
    const keys = LINE_LAYERS.has(name) ? layer.columns.line_key : null
    for (let f = 0; f < layer.featureCount; f++, at++) {
      if (keys && (listOf(keys, f) ?? null) !== null) {
        const piece = featureOf(layer, f, origin)
        piece.at = at
        pieces.push(piece)
      } else {
        from[whole] = k
        row[whole++] = f
      }
    }
  })
  const lines = joinLayer(pieces, unit)
  const count = whole + lines.length
  const feature = k => (k >= whole ? lines[k - whole] : featureOf(layers[from[k]], row[k], origin))
  const xs = new Float64Array(count).fill(NaN)
  const ys = new Float64Array(count).fill(NaN)
  let parts = 0
  let vertices = 0
  for (let k = 0; k < whole; k++) {
    const layer = layers[from[k]]
    const [p, q] = [layer.partOffsets[row[k]], layer.partOffsets[row[k] + 1]]
    parts += q - p
    vertices += layer.vertexOffsets[q] - layer.vertexOffsets[p]
    if (q > p && layer.vertexOffsets[p + 1] > layer.vertexOffsets[p]) {
      xs[k] = layer.x[layer.vertexOffsets[p]] - origin[0]
      ys[k] = layer.y[layer.vertexOffsets[p]] - origin[1]
    }
  }
  lines.forEach((f, k) => {
    parts += f.parts.length
    for (const [px] of f.parts) vertices += px.length
    xs[whole + k] = f.parts[0]?.[0][0] ?? NaN
    ys[whole + k] = f.parts[0]?.[1][0] ?? NaN
  })
  const rows = order(xs, ys, (a, b) => (a < whole && b < whole && compareVertices(layers[from[a]], row[a], layers[from[b]], row[b])) || compareFeatures(feature(a), feature(b)))
  const names = [...[...columns].filter(c => !PIECE_NAMES.includes(c)), ...PIECE_NAMES].sort()
  const out = {
    code,
    name,
    featureCount: count,
    block: new Int32Array(count),
    kind: new Int32Array(count),
    partOffsets: new Float64Array(count + 1),
    vertexOffsets: new Float64Array(parts + 1),
    x: new Float64Array(vertices),
    y: new Float64Array(vertices),
    roles: new Uint8Array(parts),
    cutStart: new Uint8Array(parts),
    cutEnd: new Uint8Array(parts),
    // per part the stored anchor beyond its first and last vertex, [distance dm, dx, dy]
    anchorStart: mostly(parts, null),
    anchorEnd: mostly(parts, null),
    // per feature: its line has no ground anchor, so its own ends are anchors
    anchorless: mostly(count, false),
    columns: Object.fromEntries(names.map(c => [c, columnOf(layers.map(layer => layer.columns[c]), rows, from, row, whole, lines.map(line => line.columns[c]))]))
  }
  let p = 0
  let v = 0
  rows.forEach((k, f) => {
    out.partOffsets[f] = p
    if (k < whole ? layers[from[k]].anchorless?.[row[k]] : lines[k - whole].anchorless) out.anchorless[f] = true
    if (k < whole) {
      const layer = layers[from[k]]
      out.kind[f] = layer.kind[row[k]]
      for (let q = layer.partOffsets[row[k]]; q < layer.partOffsets[row[k] + 1]; q++, p++) {
        out.vertexOffsets[p] = v
        out.roles[p] = layer.roles[q]
        for (let w = layer.vertexOffsets[q]; w < layer.vertexOffsets[q + 1]; w++, v++) {
          out.x[v] = layer.x[w] - origin[0]
          out.y[v] = layer.y[w] - origin[1]
        }
      }
      return
    }
    const line = lines[k - whole]
    out.kind[f] = line.kind
    line.parts.forEach(([px, py], i) => {
      out.vertexOffsets[p] = v
      out.roles[p] = line.roles[i]
      out.cutStart[p] = line.cutStarts[i]
      out.cutEnd[p] = line.cutEnds[i]
      if (line.anchorStarts[i]) out.anchorStart[p] = line.anchorStarts[i]
      if (line.anchorEnds[i]) out.anchorEnd[p] = line.anchorEnds[i]
      out.x.set(px, v)
      out.y.set(py, v)
      v += px.length
      p++
    })
  })
  out.partOffsets[count] = p
  out.vertexOffsets[parts] = v
  return out
}

// Two features that begin at the same vertex by all their others, as compareFeatures does but from where
// they lie; 0 leaves it to that.
function compareVertices (p, f, q, g) {
  let a = p.vertexOffsets[p.partOffsets[f]]
  let b = q.vertexOffsets[q.partOffsets[g]]
  const [end, stop] = [p.vertexOffsets[p.partOffsets[f + 1]], q.vertexOffsets[q.partOffsets[g + 1]]]
  const d = (end - a) - (stop - b)
  for (; a < end && b < stop; a++, b++) {
    if (p.x[a] !== q.x[b]) return p.x[a] - q.x[b]
    if (p.y[a] !== q.y[b]) return p.y[a] - q.y[b]
  }
  return d
}

// One column of the merged layer, of `columns`, one for each layer: its rows in the order of `rows`, row k being
// `row[k]` of the layer `from[k]`, and from `whole` on one of `values`.
function columnOf (columns, rows, from, row, whole = Infinity, values = []) {
  const count = rows.length
  if (!values.length && columns.every(column => column instanceof Nulls)) return new Nulls(count)
  const Kind = [Int32Array, Flags].find(Kind => columns.every(column => column instanceof Kind) && values.every(value => (Kind === Flags ? typeof value === 'boolean' : value === (value | 0))))
  if (Kind) {
    const out = new Kind(count)
    for (let n = 0; n < count; n++) out[n] = rows[n] < whole ? columns[from[rows[n]]][row[rows[n]]] : values[rows[n] - whole]
    return out
  }
  if (columns.every(column => column instanceof Some || column instanceof Nulls)) return Some.of(count, (n, out) => out(rows[n] < whole ? columns[from[rows[n]]].get?.(row[rows[n]]) : values[rows[n] - whole]))
  if (columns.every(column => column instanceof Lists) && values.every(value => Array.isArray(value))) return Lists.joined(columns, rows, from, row, whole, values)
  const out = new Array(count)
  for (let n = 0; n < count; n++) {
    const k = rows[n]
    const column = k < whole ? columns[from[k]] : null
    const own = k >= whole ? values[k - whole] : column === undefined ? undefined : listOf(column, row[k])
    out[n] = (column instanceof Flags ? Boolean(own) : own) ?? null
  }
  return out
}

function order (xs, ys, compare) {
  return new Uint32Array(xs.length).map((_, k) => k).sort((a, b) => (xs[a] - xs[b]) || (ys[a] - ys[b]) || compare(a, b))
}

// A layer without cut lines, whose features stay as they are: sorted and copied from array to
// array, a feature taken apart only where two begin at the same vertex.
function sortedLayer (name, { code, layers, columns }, origin) {
  const count = layers.reduce((n, l) => n + l.featureCount, 0)
  const from = new Uint32Array(count)
  const row = new Uint32Array(count)
  const xs = new Float64Array(count)
  const ys = new Float64Array(count)
  let parts = 0
  let vertices = 0
  let n = 0
  layers.forEach((layer, k) => {
    parts += layer.partOffsets[layer.featureCount]
    vertices += layer.vertexOffsets[layer.partOffsets[layer.featureCount]]
    for (let f = 0; f < layer.featureCount; f++, n++) {
      const v = layer.vertexOffsets[layer.partOffsets[f]]
      from[n] = k
      row[n] = f
      xs[n] = layer.x[v]
      ys[n] = layer.y[v]
    }
  })
  const feature = k => featureOf(layers[from[k]], row[k], origin)
  const rows = order(xs, ys, (a, b) => compareVertices(layers[from[a]], row[a], layers[from[b]], row[b]) || compareFeatures(feature(a), feature(b)))
  const own = [...columns].filter(c => !PIECE_NAMES.includes(c)).sort()
  const out = {
    code,
    name,
    featureCount: count,
    block: new Int32Array(count),
    kind: new Int32Array(count),
    partOffsets: new Float64Array(count + 1),
    vertexOffsets: new Float64Array(parts + 1),
    x: new Float64Array(vertices),
    y: new Float64Array(vertices),
    roles: new Uint8Array(parts),
    cutStart: new Uint8Array(parts),
    cutEnd: new Uint8Array(parts),
    // no line of it is cut, so there are no anchors beyond the cuts
    ...(layers.some(layer => layer.anchorless) && { anchorless: Array.from(rows, k => Boolean(layers[from[k]].anchorless?.[row[k]])) }),
    columns: Object.fromEntries(own.map(c => [c, columnOf(layers.map(layer => layer.columns[c]), rows, from, row)]))
  }
  let p = 0
  let v = 0
  rows.forEach((k, f) => {
    const layer = layers[from[k]]
    out.kind[f] = layer.kind[row[k]]
    out.partOffsets[f] = p
    for (let q = layer.partOffsets[row[k]]; q < layer.partOffsets[row[k] + 1]; q++, p++) {
      out.vertexOffsets[p] = v
      out.roles[p] = layer.roles[q]
      for (let w = layer.vertexOffsets[q]; w < layer.vertexOffsets[q + 1]; w++, v++) {
        out.x[v] = layer.x[w] - origin[0]
        out.y[v] = layer.y[w] - origin[1]
      }
    }
  })
  out.partOffsets[count] = p
  out.vertexOffsets[parts] = v
  return out
}

// A line layer's features with the pieces of each key joined, and per part its cut codes.
function joinLayer (features, unit) {
  const out = []
  const byKey = new Map()
  for (const f of features) {
    const key = f.columns.line_key
    if (key === null || key === undefined) {
      const parts = f.parts.length
      f.cutStarts = new Array(parts).fill(0)
      f.cutEnds = new Array(parts).fill(0)
      out.push(f)
      continue
    }
    const k = String(key)
    if (!byKey.has(k)) byKey.set(k, [])
    byKey.get(k).push(f)
  }
  const keyed = [...byKey].map(([k, pieces]) => [BigInt(k), pieces]).sort((a, b) => (a[0] < b[0] ? -1 : 1))
  for (const [k, pieces] of keyed) {
    for (const row of joinPieces(pieces, unit)) {
      const first = row.first
      const columns = { ...first.columns, spans: first.columns.spans ? row.spans : first.columns.spans, zs: first.columns.zs ? row.zs : first.columns.zs }
      // and what the bake has corrected of the pieces is that of the line
      if (columns[DRAWN] !== undefined && row.pieces.length > 1) columns[DRAWN] = drawnOfPieces(row.pieces.map(({ parts, columns: { spans, zs, [DRAWN]: drawn } }) => ({ parts, spans, zs, drawn })), row, unit)
      columns.line_key = row.whole ? null : k
      columns.piece_start_dm = row.whole ? null : first.columns.piece_start_dm
      columns.cut_start = row.cutStart
      columns.cut_end = row.cutEnd
      const parts = row.parts.length
      const cutStarts = new Array(parts).fill(0)
      const cutEnds = new Array(parts).fill(0)
      const anchorStarts = new Array(parts).fill(null)
      const anchorEnds = new Array(parts).fill(null)
      cutStarts[0] = row.cutStart
      cutEnds[parts - 1] = row.cutEnd
      anchorStarts[0] = row.anchorStart
      anchorEnds[parts - 1] = row.anchorEnd
      out.push({ kind: first.kind, block: 0, parts: row.parts, roles: new Array(parts).fill(0), columns, at: first.at, cutStarts, cutEnds, anchorStarts, anchorEnds, anchorless: row.anchorless })
    }
  }
  return out
}

/**
 * The credit of the loaded tiles from their attribution lines (in the order of the tiles,
 * by j, then i), split at "; ": the first credit (Overture with its release) once, then
 * every other credit once, in an order that keeps the order of every line; credits no line
 * orders keep the order in which the lines name them.
 */
export function setCredit (lines) {
  const parts = lines.filter(Boolean).map(line => line.split('; '))
  if (!parts.length) return ''
  const first = parts[0][0]
  const lists = parts.map(p => p.filter(c => c !== first))
  // every credit, in the order of its first appearance; an edge a -> b when a line names a
  // before b; a stable topological order by first appearance
  const seen = []
  const index = new Map()
  for (const list of lists) for (const c of list) if (!index.has(c)) { index.set(c, seen.length); seen.push(c) }
  const after = seen.map(() => new Set())
  const indegree = seen.map(() => 0)
  for (const list of lists) {
    for (let k = 0; k + 1 < list.length; k++) {
      const a = index.get(list[k])
      const b = index.get(list[k + 1])
      if (!after[a].has(b)) { after[a].add(b); indegree[b]++ }
    }
  }
  const order = []
  const ready = seen.map((_, n) => n).filter(n => indegree[n] === 0)
  while (ready.length) {
    ready.sort((a, b) => a - b)
    const n = ready.shift()
    order.push(seen[n])
    for (const m of after[n]) if (--indegree[m] === 0) ready.push(m)
  }
  // a contradiction between lines (a cycle) leaves the rest in order of first appearance
  for (const c of seen) if (!order.includes(c)) order.push(c)
  return [first, ...order].join('; ')
}

/**
 * The borders of the given tiles, each shared border once, as segments
 * [x0, y0, x1, y1] in units less `origin`.
 */
export function borderLines (tiles, edge, origin = [0, 0]) {
  const set = new Set(tiles.map(t => `${t.i},${t.j}`))
  const out = []
  for (const { i, j } of tiles) {
    const x0 = i * edge - origin[0]; const y0 = j * edge - origin[1]
    const x1 = x0 + edge; const y1 = y0 + edge
    out.push([x0, y0, x1, y0], [x0, y0, x0, y1]) // south and west: always this tile's
    if (!set.has(`${i + 1},${j}`)) out.push([x1, y0, x1, y1]) // east, unless a neighbour draws it
    if (!set.has(`${i},${j + 1}`)) out.push([x0, y1, x1, y1]) // north
  }
  return out
}

/** The tiles of a joined file's grid over its extent: [{ i, j }]. */
export function gridTiles (header) {
  const size = header.tile_grid.size_m
  const [west, south, east, north] = header.extent_m
  const out = []
  for (let j = Math.round(south / size); j < Math.round(north / size); j++) {
    for (let i = Math.round(west / size); i < Math.round(east / size); i++) out.push({ i, j })
  }
  return out
}

/**
 * The area whose named views a set takes: a point set the area its folder is named after; a
 * strip none, and `?view=` on a strip is refused with an error naming `cam`.
 */
export function setArea (set, link, view = null) {
  if (set.mode === 'point') return setName(link)
  if (view) refuse('strip_views')
  return null
}

/** A camera (target in degrees, `lon`/`lat`, or in metres from the system's origin, `x`/`y`)
 * with its target in the scene: metres less the scene origin (metres). */
export function sceneCamera (cam, forward, originM) {
  const [x, y] = cam.x !== undefined ? [cam.x, cam.y] : forward(cam.lon, cam.lat)
  return { ...cam, x: x - originM[0], y: y - originM[1] }
}

/**
 * The terrain credit of a set's loaded terrain tiles: the credits of their attributions
 * (given in the order of the tiles, by j, then i), each once, in order of first appearance.
 */
export function terrainCredit (tileAttributions) {
  return [...new Set(tileAttributions.flatMap(a => String(a || '').split('; ').filter(Boolean)))].join('; ')
}
