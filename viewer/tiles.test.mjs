// Tests of viewer/tiles.js: node --test "viewer/**/*.test.mjs"
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  readSet, tileFolder, tileError, tilesOfListing, chooseTiles, windowMoved, sceneOrigin, fileOrigin, tileProblem, mergeLayers,
  joinPieces, setCredit, borderLines, gridTiles, loadedWhole, SetError, DEFAULT_WINDOW_M, LIGHT_WINDOW_M, windowOf, setArea, sceneCamera, setName, isSetLink
} from './tiles.js'
import { readListing } from './folders.js'
import { cameraPose } from './params.js'
import { forwardOf } from './projection.js'
import { Ground, segmentBases } from './drape.js'
import './tools/words.mjs'

const SYSTEM = { ellipsoid: 'WGS84', latitude_of_origin: 35.685, longitude_of_origin: 139.753, projection: 'transverse-mercator', scale_factor: 1 }
const UNIT = 0.1
const N = 10000 // 1 km tiles in units

// A point set's set.json as the bake writes it: no list of tiles.
function setJson (extra = {}) {
  return {
    mode: 'point',
    anchor: [139.753, 35.685],
    size_m: 1000,
    unit_m: UNIT,
    system: SYSTEM,
    city: { release: 'r', layers: [] },
    ...extra
  }
}

function square (i0, i1, j0, j1) {
  const out = []
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) out.push([i, j])
  return out
}

// The page a static file server writes for a folder: one link per entry.
function listingOf (names) {
  return readListing(['<ul>', ...names.map(n => `<li><a href="${encodeURIComponent(n)}">${n}</a></li>`), '</ul>'].join('\n'))
}

// The tiles of a set read as the viewer reads them: from the listing of its tile folder.
function tilesOf (cells, set = readSet(setJson())) {
  return tilesOfListing(listingOf(cells.map(([i, j]) => `${i}_${j}.city.parquet`)), tileFolder('/data/baked/tokyo/set.json', set))
}

// ------------------------------------------------------------------------ set.json

test('a set.json without a city part is refused, naming terrabake bake', () => {
  const { city, ...bare } = setJson()
  assert.ok(city)
  assert.throws(() => readSet(bare), e => e instanceof SetError && /no city tiles/.test(e.message) && /terrabake bake/.test(e.message))
})

test('the fields of a point set\'s set.json, with the edge in units and the terrain part noted', () => {
  const set = readSet(setJson())
  assert.equal(set.edge, 10000)
  assert.equal(set.mode, 'point')
  assert.equal(set.strip, null)
  assert.deepEqual(set.system, SYSTEM)
  assert.equal(set.hasTerrain, false)
  assert.equal(readSet(setJson({ terrain: { cell_m: 5 } })).hasTerrain, true)
})

test('the grid\'s set.json is opened by a strip and holds no system', () => {
  const grid = { mode: 'grid', size_m: 1000, unit_m: UNIT, city: { releases: [] } }
  assert.throws(() => readSet(grid, '/data/baked/grid/set.json'), e => e instanceof SetError && /&strip=/.test(e.message))
  const strip = readSet(grid, '/data/baked/grid/set.json', '139')
  assert.equal(strip.strip, '139')
  assert.equal(strip.system, null)
  assert.throws(() => readSet(setJson(), 'set.json', '139'), e => e instanceof SetError && /point set/.test(e.message))
})

test('links of set.json', () => {
  assert.ok(isSetLink('../data/baked/tokyo/set.json'))
  assert.ok(isSetLink('set.json'))
  assert.ok(!isSetLink('../data/baked/tokyo.city.parquet'))
  assert.ok(!isSetLink('../data/baked/tokyo/tiles/0_0.city.parquet'))
})

test('a tile folder is beside the set.json, in the link\'s form', () => {
  const point = readSet(setJson())
  assert.equal(tileFolder('../data/baked/tokyo/set.json', point), '../data/baked/tokyo/tiles/')
  assert.equal(tileFolder('https://maps.example.org/baked/boston/set.json', point), 'https://maps.example.org/baked/boston/tiles/')
  const strip = readSet({ mode: 'grid', size_m: 1000, unit_m: UNIT, city: {} }, 'x', '139')
  assert.equal(tileFolder('/data/baked/grid/set.json', strip), '/data/baked/grid/139/')
  assert.equal(tileFolder('set.json', point), 'tiles/')
})

// ------------------------------------------------------------- tiles from a listing

test('the tile names come from the listing of the folder, by j, then i', () => {
  const tiles = tilesOfListing(listingOf(['1_0.city.parquet', '0_0.city.parquet', '-1_2.city.parquet', '0_-1.city.parquet', '0_0.terrain.parquet', '0_0.sources.parquet', '0_0.ids.tsv', 'NOTICE.txt', 'notes.city.parquet']))
  assert.deepEqual(tiles.map(t => [t.i, t.j, t.file, t.terrainFile]), [
    [0, -1, '0_-1.city.parquet', '0_-1.terrain.parquet'],
    [0, 0, '0_0.city.parquet', '0_0.terrain.parquet'],
    [1, 0, '1_0.city.parquet', '1_0.terrain.parquet'],
    [-1, 2, '-1_2.city.parquet', '-1_2.terrain.parquet']
  ])
})

test('a folder without city tiles is an error naming terrabake bake', () => {
  assert.throws(() => tilesOfListing(listingOf(['0_0.terrain.parquet', 'NOTICE.txt']), '../data/baked/tokyo/tiles/'),
    e => e instanceof SetError && /holds no city tiles/.test(e.message) && /terrabake bake/.test(e.message) && /tokyo\/tiles/.test(e.message))
})

// ------------------------------------------------------------------- choosing tiles

test('Test area loaded whole', () => {
  const set = readSet(setJson())
  const tiles = tilesOf(square(-5, 4, -5, 4))
  assert.equal(tiles.length, 100)
  assert.ok(loadedWhole(tiles, set.sizeM, DEFAULT_WINDOW_M))
  assert.equal(chooseTiles(tiles, set.sizeM, DEFAULT_WINDOW_M, [0, 0]).length, 100)
})

test('Smaller window', () => {
  const set = readSet(setJson())
  const tiles = tilesOf(square(-5, 4, -5, 4))
  assert.ok(!loadedWhole(tiles, set.sizeM, 5000))
  const chosen = chooseTiles(tiles, set.sizeM, 5000, [0, 0])
  // centres within 2.5 km of the anchor: -2.5 .. 2.5 km, five or six a side
  assert.ok(chosen.length < 100)
  assert.ok(chosen.every(t => Math.abs((t.i + 0.5) * 1000) <= 2500 && Math.abs((t.j + 0.5) * 1000) <= 2500))
})

test('a set of 100 x 100 tiles holds at most 121 tiles for any target', () => {
  const set = readSet(setJson())
  const tiles = tilesOf(square(-50, 49, -50, 49))
  let most = 0
  for (const x of [-50000, -12345, 0, 499, 500, 501, 7777, 49999]) {
    for (const y of [-50000, -3000, 0, 500, 2500.5, 49000]) {
      const chosen = chooseTiles(tiles, set.sizeM, DEFAULT_WINDOW_M, [x, y])
      most = Math.max(most, chosen.length)
    }
  }
  assert.ok(most <= 121, `${most} tiles`)
  assert.equal(chooseTiles(tiles, set.sizeM, DEFAULT_WINDOW_M, [500, 500]).length, 121)
})

test('Moving east', () => {
  const set = readSet(setJson())
  const tiles = tilesOf(square(-50, 49, -50, 49))
  const before = chooseTiles(tiles, set.sizeM, DEFAULT_WINDOW_M, [0, 0])
  assert.ok(!windowMoved([0, 0], [2400, 0], DEFAULT_WINDOW_M))
  assert.ok(windowMoved([0, 0], [20000, 0], DEFAULT_WINDOW_M))
  const after = chooseTiles(tiles, set.sizeM, DEFAULT_WINDOW_M, [20000, 0])
  const old = new Set(before.map(t => `${t.i},${t.j}`))
  assert.ok(after.length > 0 && after.every(t => !old.has(`${t.i},${t.j}`)))
  assert.ok(after.every(t => Math.abs((t.i + 0.5) * 1000 - 20000) <= 5000))
})

// ---------------------------------------------------------------------- scene origin

test('Set and joined file share it', () => {
  const set = readSet(setJson())
  assert.deepEqual(sceneOrigin(tilesOf(square(-5, 4, -5, 4)), set.edge), [0, 0])
  const header = { unit_m: UNIT, tile_grid: { mode: 'point', size_m: 1000 }, extent_m: [-5000, -5000, 5000, 5000] }
  assert.deepEqual(fileOrigin(header), [0, 0])
  // a strip far from the equator: a tile corner among the tiles, not the system's origin
  const strip = [[0, 3950], [1, 3950], [0, 3951]].map(([i, j]) => ({ i, j }))
  assert.deepEqual(sceneOrigin(strip, N), [N, 3951 * N])
  assert.deepEqual(fileOrigin({ unit_m: UNIT }), [0, 0])
  assert.deepEqual(fileOrigin({ unit_m: UNIT, tile: { mode: 'point', i: 3, j: -2, size_m: 1000 } }), [3 * N, -2 * N])
})

// -------------------------------------------------------------------- tiles checked

test('a tile is checked by its own header against its file name and the set', () => {
  const set = readSet(setJson())
  const [entry] = tilesOf([[0, 0]])
  const header = { tile: { mode: 'point', i: 0, j: 0, size_m: 1000 }, system: SYSTEM, unit_m: UNIT }
  assert.equal(tileProblem(header, entry, set), null)
  assert.equal(tileProblem({ ...header, unit_m: 0.05 }, entry, set), 'unit_m')
  assert.equal(tileProblem({ ...header, tile: { ...header.tile, size_m: 2000 } }, entry, set), 'tile')
  assert.equal(tileProblem({ ...header, tile: { ...header.tile, mode: 'grid' } }, entry, set), 'tile')
  assert.equal(tileProblem({ unit_m: UNIT, system: SYSTEM }, entry, set), 'tile')
})

test('Tile of another set', () => {
  const set = readSet(setJson())
  const [entry] = tilesOf([[0, 0]])
  const osaka = { ...SYSTEM, latitude_of_origin: 34.69, longitude_of_origin: 135.5 }
  const header = { tile: { mode: 'point', i: 0, j: 0, size_m: 1000 }, system: osaka, unit_m: UNIT }
  assert.equal(tileProblem(header, entry, set), 'system')
  assert.equal(tileProblem({ ...header, system: SYSTEM, tile: { ...header.tile, i: 1 } }, entry, set), 'tile')
  // the page's error names the tile and the field
  const error = tileError('../data/baked/tokyo/tiles/0_0.city.parquet', '../data/baked/tokyo/set.json', 'system')
  assert.ok(error instanceof SetError && error.message.includes('tiles/0_0.city.parquet') && error.message.includes('system'))
})

test('a strip\'s tiles are checked against the strip and the system of its first tile', () => {
  const grid = { mode: 'grid', size_m: 1000, unit_m: UNIT, city: {} }
  const strip = readSet(grid, 'set.json', '139')
  const [entry] = tilesOfListing(listingOf(['0_3950.city.parquet']))
  const header = { tile: { mode: 'grid', strip: 139, i: 0, j: 3950, size_m: 1000 }, system: SYSTEM, unit_m: UNIT }
  assert.equal(tileProblem(header, entry, strip), null)
  strip.system = SYSTEM // the system of the first tile read
  assert.equal(tileProblem(header, entry, strip), null)
  assert.equal(tileProblem({ ...header, tile: { ...header.tile, strip: 140 } }, entry, strip), 'tile')
  assert.equal(tileProblem({ ...header, system: { ...SYSTEM, longitude_of_origin: 140 } }, entry, strip), 'system')
})

// ---------------------------------------------------------------- merging the layers

// A segment layer of one tile in the reader's form, from rows { parts: [[x, y], ...],
// key, start, cs, ce, spans, zs }.
function segmentTile (rows, header = { unit_m: UNIT }) {
  const layer = { code: 2, name: 'segments', featureCount: rows.length, block: new Int32Array(rows.length), kind: new Int32Array(rows.length).fill(1), roles: [], columns: { class: [], subclass: [], oneway: [], spans: [], zs: [], line_key: [], piece_start_dm: [], cut_start: [], cut_end: [] } }
  const po = [0]; const vo = [0]; const xs = []; const ys = []
  for (const r of rows) {
    for (const part of r.parts) {
      for (const [x, y] of part) { xs.push(x); ys.push(y) }
      vo.push(xs.length)
      layer.roles.push(0)
    }
    po.push(vo.length - 1)
    layer.columns.class.push(5); layer.columns.subclass.push(0); layer.columns.oneway.push(false)
    layer.columns.spans.push(r.spans || []); layer.columns.zs.push(r.zs || [])
    layer.columns.line_key.push(r.key === undefined ? null : BigInt(r.key))
    layer.columns.piece_start_dm.push(r.key === undefined ? null : r.start)
    layer.columns.cut_start.push(r.cs || 0); layer.columns.cut_end.push(r.ce || 0)
  }
  Object.assign(layer, { partOffsets: Float64Array.from(po), vertexOffsets: Float64Array.from(vo), x: Float64Array.from(xs), y: Float64Array.from(ys), roles: Uint8Array.from(layer.roles) })
  return { header, layers: [layer] }
}

const verticesOf = (layer, f) => {
  const out = []
  for (let p = layer.partOffsets[f]; p < layer.partOffsets[f + 1]; p++) {
    const part = []
    for (let v = layer.vertexOffsets[p]; v < layer.vertexOffsets[p + 1]; v++) part.push([layer.x[v], layer.y[v]])
    out.push(part)
  }
  return out
}

test('Road across three tiles', () => {
  // a road from x = 5 000 to 25 000 units cut at 10 000 (an added point) and 20 000 (a vertex)
  const tiles = [
    segmentTile([{ parts: [[[5000, 100], [8000, 300], [10000, 400]]], key: 7, start: 0, cs: 0, ce: 1, spans: [1, 0, 1, 2], zs: [0, 30, 30] }]),
    segmentTile([{ parts: [[[10000, 400], [15000, 400], [20000, 500]]], key: 7, start: 5000, cs: 1, ce: 2, spans: [1, 0, 0, 1], zs: [30, 30, 0] }]),
    segmentTile([{ parts: [[[20000, 500], [25000, 600]]], key: 7, start: 15100, cs: 2, ce: 0 }])
  ]
  const [layer] = mergeLayers(tiles)
  assert.equal(layer.featureCount, 1)
  assert.deepEqual(verticesOf(layer, 0), [[[5000, 100], [8000, 300], [15000, 400], [20000, 500], [25000, 600]]])
  assert.deepEqual(layer.columns.spans[0], [1, 0, 1, 2])
  assert.deepEqual(layer.columns.zs[0], [0, 30, 30, 0, 0])
  assert.equal(layer.columns.line_key[0], null)
  assert.equal(layer.columns.piece_start_dm[0], null)
  assert.deepEqual([layer.cutStart[0], layer.cutEnd[0]], [0, 0])
})

// A deck across x = 10 000 units (1 km) as the bake cuts it: from the ground at x = 5 000 up
// to 15 m at x = 7 000, on the deck to x = 13 000, down to the ground at x = 16 000; each
// piece's cut end at the added point (10 000, 5 000) holds the anchor beyond it.
function deckTiles () {
  const west = segmentTile([{ parts: [[[5000, 5000], [7000, 5000], [10000, 5000]]], key: 8, start: 0, cs: 0, ce: 1, spans: [1, 0, 0, 2], zs: [0, 150, 150] }])
  const east = segmentTile([{ parts: [[[10000, 5000], [13000, 5000], [16000, 5000]]], key: 8, start: 5000, cs: 1, ce: 0, spans: [1, 0, 0, 2], zs: [150, 150, 0] }])
  west.layers[0].anchorStart = [null]
  west.layers[0].anchorEnd = [[60000, 6000, 0]]
  east.layers[0].anchorStart = [[50000, -5000, 0]]
  east.layers[0].anchorEnd = [null]
  return [west, east]
}

test('the merge keeps the anchor of a cut end it leaves open and drops it at a joint', () => {
  const [west, east] = deckTiles()
  const [alone] = mergeLayers([west])
  assert.deepEqual([alone.anchorStart[0], alone.anchorEnd[0]], [null, [60000, 6000, 0]])
  const [both] = mergeLayers([west, east])
  assert.equal(both.featureCount, 1)
  assert.deepEqual(verticesOf(both, 0), [[[5000, 5000], [7000, 5000], [13000, 5000], [16000, 5000]]])
  assert.deepEqual([both.anchorStart[0], both.anchorEnd[0]], [null, null])
})

test('a merged row is listed as the join lists it: a listed piece, a cut end and an own end', () => {
  const [west, east] = deckTiles()
  west.layers[0].anchorless = [true]
  east.layers[0].anchorless = [false]
  const [alone] = mergeLayers([west])
  assert.deepEqual(alone.anchorless, [true])
  // joined with its neighbour the row is the whole line: no cut end, not listed
  const [both] = mergeLayers([west, east])
  assert.deepEqual(both.anchorless, [false])
  const [other] = mergeLayers([east])
  assert.deepEqual(other.anchorless, [false])
})

test('Deck without its neighbour: its base takes the anchor its tile holds, as with the neighbour loaded', () => {
  // ground rising 1 m per 100 m east, with a valley 20 m deep at the tile border
  const ground = x => 30 + 0.01 * x - 20 * Math.max(0, 1 - Math.abs(x - 1000) / 250)
  const k = 401 // a grid of 5 m over x and y from 0 to 2 km
  const heights = new Int32Array(k * k)
  for (let j = 0; j < k; j++) for (let i = 0; i < k; i++) heights[j * k + i] = Math.round(ground(i * 5) * 10)
  const grid = { header: { cell_m: 5, height_unit_m: 0.1, first_point: [0, 0] }, pointsX: k, pointsY: k, heights }
  const loaded = new Ground(grid, 20)
  const [west, east] = deckTiles()
  // with the west tile alone, its terrain holds the four points of the landing's cell (320, 100)
  const cell = [Math.floor(16000 / 50), Math.floor(5000 / 50)]
  const alone = new Ground({ ...grid, header: { ...grid.header, anchor_cells: cell, anchor_heights: [[0, 0], [1, 0], [0, 1], [1, 1]].map(([di, dj]) => heights[(cell[1] + dj) * k + cell[0] + di]) } }, 20)
  const [one] = mergeLayers([west])
  const [two] = mergeLayers([west, east])
  const bases = segmentBases(one, 0, UNIT, alone)
  const joined = segmentBases(two, 0, UNIT, loaded)
  assert.ok(Math.abs(bases[0] - joined[0]) < 0.01 && Math.abs(bases[1] - joined[1]) < 0.01)
  // the cut point, 500 m along the whole line of 1 100 m
  const atCut = joined[0] + (500 / 1100) * (joined[3] - joined[0])
  assert.ok(Math.abs(bases[2] - atCut) < 0.01, `base at the cut ${bases[2]}, not ${atCut}`)
  assert.ok(bases[2] > ground(1000) + 10, 'not on the valley floor at the border')
})

test('the merge leaves the road graph columns out', () => {
  const tiles = [
    segmentTile([{ parts: [[[5000, 0], [10000, 0]]], key: 4, start: 0, cs: 0, ce: 2 }]),
    segmentTile([{ parts: [[[10000, 0], [14000, 0]]], key: 4, start: 5000, cs: 2, ce: 0 }])
  ]
  tiles[0].layers[0].columns.node_vertex = [[0, 1]]
  tiles[0].layers[0].columns.node = [[0, 1]]
  tiles[1].layers[0].columns.node_vertex = [[0, 1]]
  tiles[1].layers[0].columns.node = [[0, 1]]
  const [layer] = mergeLayers(tiles)
  assert.equal(layer.featureCount, 1)
  assert.equal(layer.columns.node, undefined)
  assert.equal(layer.columns.node_vertex, undefined)
})

test('Bridge starting on a border', () => {
  const tiles = [
    segmentTile([{ parts: [[[5000, 0], [10000, 0]]], key: 3, start: 0, cs: 0, ce: 2, spans: [1, 0, 1, 1], zs: [0, 65] }]),
    segmentTile([{ parts: [[[10000, 0], [12000, 0], [14000, 0]]], key: 3, start: 5000, cs: 2, ce: 0, spans: [1, 0, 0, 0, 1, 0, 0, 2], zs: [65, 65, 65] }])
  ]
  const [layer] = mergeLayers(tiles)
  assert.deepEqual(verticesOf(layer, 0), [[[5000, 0], [10000, 0], [12000, 0], [14000, 0]]])
  // the vertex on the border once, the bridge span from it, no span of one vertex
  assert.deepEqual(layer.columns.spans[0], [1, 0, 1, 3])
})

test('Water line of two parts', () => {
  const water = (rows) => {
    const city = segmentTile(rows)
    const layer = city.layers[0]
    layer.code = 4; layer.name = 'water_lines'
    delete layer.columns.spans; delete layer.columns.zs; delete layer.columns.class; delete layer.columns.subclass; delete layer.columns.oneway
    return city
  }
  const tiles = [
    water([{ parts: [[[1000, 0], [10000, 0]]], key: 9, start: 0, cs: 0, ce: 1 }, { parts: [[[15000, 5000], [20000, 5000]]], key: 9, start: 15000, cs: 1, ce: 0 }]),
    water([{ parts: [[[10000, 0], [12000, 0]]], key: 9, start: 9000, cs: 1, ce: 0 }, { parts: [[[11000, 5000], [15000, 5000]]], key: 9, start: 11000, cs: 0, ce: 1 }])
  ]
  const [layer] = mergeLayers(tiles)
  assert.equal(layer.featureCount, 1)
  assert.deepEqual(verticesOf(layer, 0), [[[1000, 0], [12000, 0]], [[11000, 5000], [20000, 5000]]])
  assert.deepEqual([layer.cutStart[0], layer.cutEnd[0], layer.cutStart[1], layer.cutEnd[1]], [0, 0, 0, 0])
})

test('a line that leaves the loaded tiles and comes back gives two rows of one key', () => {
  const tiles = [
    segmentTile([{ parts: [[[1000, 0], [10000, 0]]], key: 5, start: 0, cs: 0, ce: 1 }]),
    segmentTile([{ parts: [[[10000, 9000], [3000, 9000]]], key: 5, start: 40000, cs: 1, ce: 0 }])
  ]
  const [layer] = mergeLayers(tiles)
  assert.equal(layer.featureCount, 2)
  assert.ok(layer.columns.line_key.every(k => k === 5n))
  // the cut ends stay: one row ends on a cut, the other starts on one
  const codes = [0, 1].map(f => [layer.cutStart[layer.partOffsets[f]], layer.cutEnd[layer.partOffsets[f]]])
  assert.deepEqual(codes.sort(), [[0, 1], [1, 0]])
})

test('a closed wall ring cut into two pieces is closed again', () => {
  const walls = rows => {
    const city = segmentTile(rows)
    const layer = city.layers[0]
    layer.code = 7; layer.name = 'walls'
    layer.columns = { height_dm: rows.map(() => 20), line_key: layer.columns.line_key, piece_start_dm: layer.columns.piece_start_dm, cut_start: layer.columns.cut_start, cut_end: layer.columns.cut_end }
    return city
  }
  const tiles = [
    walls([{ parts: [[[9000, 0], [10000, 0]]], key: 1, start: 0, cs: 0, ce: 1 }, { parts: [[[10000, 1000], [9000, 1000], [9000, 0]]], key: 1, start: 4000, cs: 1, ce: 0 }]),
    walls([{ parts: [[[10000, 0], [11000, 0], [11000, 1000], [10000, 1000]]], key: 1, start: 1000, cs: 1, ce: 1 }])
  ]
  const [layer] = mergeLayers(tiles)
  assert.equal(layer.featureCount, 1)
  const [part] = verticesOf(layer, 0)
  assert.deepEqual(part[0], part[part.length - 1])
  // the two points the cuts added are dropped
  assert.equal(part.length, 5)
})

test('heights at a code-1 joint are kept from the first piece', () => {
  const tiles = [
    segmentTile([{ parts: [[[0, 0], [10000, 0]]], key: 2, start: 0, cs: 0, ce: 1, zs: [0, 40] }]),
    segmentTile([{ parts: [[[10000, 0], [20000, 0]]], key: 2, start: 1000, cs: 1, ce: 0, zs: [40, 80] }])
  ]
  const [layer] = mergeLayers(tiles)
  // the point the cut added is dropped, with its height
  assert.deepEqual(verticesOf(layer, 0), [[[0, 0], [20000, 0]]])
  assert.deepEqual(layer.columns.zs[0], [0, 80])
})

test('pieces of equal distance are taken in the order that continues the row', () => {
  // two tiny pieces near a corner with the same distance, given in the wrong order
  const rows = joinPieces([
    { at: 0, parts: [[[0, 10000], [0, 0]]], columns: { piece_start_dm: 0, cut_start: 0, cut_end: 1, spans: [], zs: [] } },
    { at: 1, parts: [[[10001, 10002], [0, 0]]], columns: { piece_start_dm: 1000, cut_start: 1, cut_end: 0, spans: [], zs: [] } },
    { at: 2, parts: [[[10000, 10001], [0, 0]]], columns: { piece_start_dm: 1000, cut_start: 1, cut_end: 1, spans: [], zs: [] } }
  ], UNIT)
  assert.equal(rows.length, 1)
  assert.deepEqual(rows[0].parts, [[[0, 10002], [0, 0]]])
})

test('Shared border point', () => {
  // a lake cut by x = 10 000: the same border points in both tiles, the same scene coordinates
  const lake = (ring) => {
    const n = ring.length
    return { header: { unit_m: UNIT }, layers: [{ code: 3, name: 'water_areas', featureCount: 1, block: new Int32Array(1), kind: new Int32Array(1), partOffsets: Float64Array.from([0, 1]), vertexOffsets: Float64Array.from([0, n]), x: Float64Array.from(ring.map(p => p[0])), y: Float64Array.from(ring.map(p => p[1])), roles: new Uint8Array(1), columns: {} }] }
  }
  const origin = [123450000, 39510000]
  const [layer] = mergeLayers([lake([[123455000, 39512000], [123460000, 39511000], [123460000, 39515000]]), lake([[123460000, 39511000], [123464000, 39513000], [123460000, 39515000]])], origin)
  const points = new Map()
  for (let v = 0; v < layer.x.length; v++) {
    const key = `${layer.x[v] + origin[0]},${layer.y[v] + origin[1]}`
    const scene = [Math.fround(layer.x[v] * UNIT), Math.fround(layer.y[v] * UNIT)]
    if (points.has(key)) assert.deepEqual(points.get(key), scene)
    points.set(key, scene)
  }
  assert.equal(points.size, 4)
})

test('Same features in another order', () => {
  const rows = [
    { parts: [[[0, 0], [100, 0]]] },
    { parts: [[[5, 5], [6, 6], [7, 9]]] },
    { parts: [[[0, 0], [50, 50]]] }
  ]
  const a = mergeLayers([segmentTile(rows)])[0]
  const b = mergeLayers([segmentTile([rows[2]]), segmentTile([rows[1], rows[0]])])[0]
  assert.deepEqual(Array.from(a.x), Array.from(b.x))
  assert.deepEqual(Array.from(a.y), Array.from(b.y))
  assert.deepEqual(Array.from(a.vertexOffsets), Array.from(b.vertexOffsets))
  // by content: the first vertex, then the next
  assert.deepEqual(verticesOf(a, 0), [[[0, 0], [50, 50]]])
})

// --------------------------------------------------------------------------- credit

test('Two datasets', () => {
  const credit = setCredit([
    '© Overture Maps Foundation (release 2026-11-18.0); © OpenStreetMap contributors; Google Open Buildings',
    '© Overture Maps Foundation (release 2026-11-18.0); © OpenStreetMap contributors; Microsoft ML Buildings; Google Open Buildings'
  ])
  assert.equal(credit, '© Overture Maps Foundation (release 2026-11-18.0); © OpenStreetMap contributors; Microsoft ML Buildings; Google Open Buildings')
})

test('Credit after moving', () => {
  const before = setCredit(['© Overture (release r); © OpenStreetMap contributors; Esri Community Maps'])
  const after = setCredit(['© Overture (release r); © OpenStreetMap contributors; USGS Lidar'])
  assert.ok(before.includes('Esri') && !after.includes('Esri') && after.includes('USGS Lidar'))
})

// --------------------------------------------------------------------------- borders

test('the borders of 3 x 2 tiles, each shared border once', () => {
  const tiles = square(0, 2, 0, 1).map(([i, j]) => ({ i, j }))
  const lines = borderLines(tiles, N)
  const keys = lines.map(l => l.join(','))
  assert.equal(new Set(keys).size, keys.length)
  // 3 x 2 tiles: 4 vertical lines of 2 tiles and 3 horizontal lines of 3 tiles
  assert.equal(lines.length, 4 * 2 + 3 * 3)
  assert.deepEqual(gridTiles({ tile_grid: { size_m: 1000 }, extent_m: [-1000, 0, 1000, 1000] }), [{ i: -1, j: 0 }, { i: 0, j: 0 }])
})

test('Named view on a set', () => {
  // a set and its joined file share the scene origin, so the camera stands at one place;
  // with another origin it stands at the same place less that origin
  const forward = forwardOf(SYSTEM)
  const cam = { lon: 139.7528, lat: 35.6852, distance: 1200, heading: 30, tilt: 50 }
  const a = cameraPose(sceneCamera(cam, forward, [0, 0]), forward)
  const b = cameraPose(sceneCamera(cam, forward, [1000, -2000]), forward)
  assert.deepEqual(a.position.map((v, k) => v - b.position[k]).map(v => Math.round(v * 1e6) / 1e6), [1000, 0, 2000])
  assert.equal(setArea(readSet(setJson()), '../data/baked/tokyo/set.json', 'palace-moats'), 'tokyo')
  assert.equal(setName('../data/baked/tokyo/set.json'), 'tokyo')
})

test('View on a strip', () => {
  const strip = readSet({ mode: 'grid', size_m: 1000, unit_m: UNIT, city: {} }, '../data/baked/grid/set.json', '139')
  assert.throws(() => setArea(strip, '../data/baked/grid/set.json', 'overview'), e => e instanceof SetError && /^cam/.test(e.message))
  assert.equal(setArea(strip, '../data/baked/grid/set.json', null), null)
})

test('Two levels over the loaded tiles: each credit once, in the order of the tiles', async () => {
  const { terrainCredit } = await import('./tiles.js')
  const dem1a = 'credit of DEM1A'
  const dem5a = 'credit of DEM5A'
  assert.equal(terrainCredit([dem1a, `${dem1a}; ${dem5a}`, dem1a]), `${dem1a}; ${dem5a}`)
  assert.equal(terrainCredit([dem5a, dem1a]), `${dem5a}; ${dem1a}`)
  assert.equal(terrainCredit([dem1a]), dem1a)
})

test('drawn light a set has a smaller window, unless the address says which', () => {
  const file = '?file=/data/baked/tokyo/set.json'
  assert.equal(windowOf(file, DEFAULT_WINDOW_M, false), DEFAULT_WINDOW_M)
  assert.equal(windowOf(file, DEFAULT_WINDOW_M, true), LIGHT_WINDOW_M)
  assert.equal(windowOf(file + '&window=10000', 10000, true), 10000)
})
