// Tests of viewer/map-tiles.js: node --test "viewer/**/*.test.mjs"
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { COLOURS, keptLabels, makeView, toMercator, viewRect, viewWidthMetres } from './basemap.js'
import { DETAIL_BELOW_M, creditOf, drawPieces, isDetailed, keyOf, mergePlaces, piecesOf, prepareTile, tilesOf } from './map-tiles.js'
import { MapRaster } from './map-raster.js'
import { encodeTile } from './tools/encode-tile.mjs'

const PALACE = [139.7528, 35.6852]
const across = (metres, at = PALACE, width = 1155, height = 945) => {
  const view = makeView(...toMercator(...at), 1, width, height)
  return { ...view, scale: viewWidthMetres(view) / metres }
}
const recorder = () => {
  const calls = []
  const ctx = new Proxy({}, {
    get: (target, name) => (name in target ? target[name] : (...args) => calls.push([name, args, { ...target }])),
    set: (target, name, value) => { target[name] = value; return true }
  })
  return { ctx, calls }
}
const box = (a, b) => [[a, a], [b, a], [b, b], [a, b]]

test('tiles are taken below 1 000 km across and cover the view', () => {
  assert.equal(isDetailed(across(DETAIL_BELOW_M * 1.001)), false)
  assert.equal(isDetailed(across(DETAIL_BELOW_M * 0.999)), true)
  for (const km of [999, 500, 200, 60, 20, 5, 2.3]) {
    const view = across(km * 1000)
    const tiles = tilesOf(view)
    const n = 2 ** tiles[0][0]
    const [x0, y0, x1, y1] = viewRect(view)
    const [xs, ys] = [1, 2].map(k => tiles.map(t => t[k]))
    assert.ok(Math.min(...xs) / n <= x0 && (Math.max(...xs) + 1) / n >= x1 && Math.min(...ys) / n <= y0 && (Math.max(...ys) + 1) / n >= y1, `${km} km covered`)
    assert.equal(new Set(tiles.map(t => keyOf(...t))).size, tiles.length)
    // each at least 512 pixels wide, and no wider than twice that but at the last zoom
    const side = view.scale / n
    assert.ok(side >= 512 && (side < 1024 || tiles[0][0] === 14), `${km} km: ${side} px`)
  }
  assert.equal(tilesOf(across(3000))[0][0], 14)
  assert.equal(tilesOf(across(3000), 12)[0][0], 12)
})

test('no tile is asked for beyond the edges of the map', () => {
  for (const at of [[179.99, 0], [-179.99, 0], [20, 85], [20, -85]]) {
    const tiles = tilesOf(across(20000, at))
    const n = 2 ** tiles[0][0]
    assert.ok(tiles.length > 0 && tiles.every(([, x, y]) => x >= 0 && x < n && y >= 0 && y < n), String(at))
  }
})

test('a square without its tile takes part of a wider one, else the narrower ones, else stays open', () => {
  const wanted = [[5, 10, 10], [5, 11, 10]]
  const draw = (...keys) => piecesOf(wanted, key => keys.includes(key))
  assert.deepEqual(draw(), { pieces: [], whole: false })
  assert.deepEqual(draw('5/10/10', '5/11/10'), { pieces: wanted.map(t => ({ tile: t, clip: t })), whole: true })
  assert.deepEqual(draw('5/10/10', '3/2/2'), { pieces: [{ tile: [5, 10, 10], clip: [5, 10, 10] }, { tile: [3, 2, 2], clip: [5, 11, 10] }], whole: true })
  const four = ['6/20/20', '6/21/20', '6/20/21', '6/21/21']
  assert.equal(draw('5/11/10', ...four).whole, true)
  const three = draw('5/11/10', ...four.slice(1))
  assert.equal(three.whole, false)
  assert.equal(three.pieces.length, 4)
})

const TILE = [
  { name: 'water', features: [{ type: 3, props: { class: 'lake' }, parts: [box(0, 1000), [[200, 200], [200, 400], [400, 400], [400, 200]]] }, { type: 3, props: { class: 'river', brunnel: 'tunnel' }, parts: [box(0, 10)] }] },
  { name: 'transportation', features: [
    { type: 2, props: { class: 'motorway' }, parts: [[[0, 0], [4096, 4096]]] },
    { type: 2, props: { class: 'motorway_construction' }, parts: [[[0, 9], [9, 9]]] },
    { type: 2, props: { class: 'transit', brunnel: 'tunnel' }, parts: [[[0, 9], [9, 9]]] },
    { type: 2, props: { class: 'minor' }, parts: [[[0, 50], [4096, 50]]] },
    { type: 3, props: { class: 'path' }, parts: [box(0, 10)] }] },
  { name: 'boundary', features: [{ type: 2, props: { admin_level: 2, maritime: 0 }, parts: [[[0, 5], [9, 5]]] }, { type: 2, props: { admin_level: 2, maritime: 1 }, parts: [[[0, 5], [9, 5]]] }, { type: 2, props: { admin_level: 8, maritime: 0 }, parts: [[[0, 5], [9, 5]]] }] },
  { name: 'place', features: [
    { type: 1, props: { class: 'suburb', rank: 11, name: '千代田', 'name:latin': 'Chiyoda' }, parts: [[[2048, 1024]]] },
    { type: 1, props: { class: 'city', rank: 2, name: 'Tokyo' }, parts: [[[1024, 1024]]] },
    { type: 1, props: { class: 'city', rank: 3, name: 'Next door' }, parts: [[[4100, 1024]]] },
    { type: 1, props: { class: 'country', name: 'Japan' }, parts: [[[1024, 1024]]] }] },
  { name: 'poi', features: [{ type: 1, props: { name: 'Shop' }, parts: [[[1, 1]]] }] }
]

test('of a tile only what is drawn is kept, in parts of its edge', () => {
  const { groups, places } = prepareTile(encodeTile(TILE))
  assert.deepEqual(Object.keys(groups).sort(), ['border', 'minor', 'motorway', 'water'])
  assert.deepEqual([...groups.motorway.coords], [0, 0, 1, 1])
  assert.deepEqual([...groups.water.starts], [0, 8, 16])
  assert.equal(groups.border.starts.length, 2)
  // Latin letters where there are any; a place beyond the edge belongs to the next tile
  assert.deepEqual(places.map(p => p.name), ['Chiyoda', 'Tokyo'])
  assert.ok(places[1].rank < places[0].rank)
})

test('a square is drawn whole over the base map, on whole pixels, inside its bounds', () => {
  const tile = prepareTile(encodeTile(TILE))
  const view = across(5000)
  const wanted = tilesOf(view)
  for (const dpr of [1, 1.5]) {
    const { ctx, calls } = recorder()
    drawPieces(ctx, view, wanted.map(t => ({ tile: t, clip: t })), () => tile, dpr)
    const rects = calls.filter(([name]) => name === 'rect').map(([, r]) => r)
    assert.equal(rects.length, wanted.length)
    for (const r of rects) for (const v of [r[0], r[1], r[0] + r[2], r[1] + r[3]]) assert.ok(Math.abs(v * dpr - Math.round(v * dpr)) < 1e-6)
    // two squares side by side share their edge
    const right = rects.find(r => Math.abs(r[0] - (rects[0][0] + rects[0][2])) < 1e-6 && r[1] === rects[0][1])
    assert.ok(right)
    // land first, over all of the square and inside the clip
    const first = calls.findIndex(([name]) => name === 'fillRect')
    assert.equal(calls[first][2].fillStyle, COLOURS.land)
    assert.ok(calls.findIndex(([name]) => name === 'clip') < first)
    assert.equal(calls.filter(([name]) => name === 'save').length, calls.filter(([name]) => name === 'restore').length)
    // the motorway over the minor street, which is seen at this width
    const colours = calls.filter(([name]) => name === 'stroke').map(([, , now]) => now.strokeStyle)
    assert.ok(colours.indexOf(COLOURS.casing) >= 0 && colours.indexOf(COLOURS.minor) < colours.indexOf(COLOURS.motorway))
  }
  // from afar no minor street is drawn
  const { ctx, calls } = recorder()
  const far = across(200000)
  drawPieces(ctx, far, tilesOf(far).map(t => ({ tile: t, clip: t })), () => tile)
  assert.ok(!calls.some(([name, , now]) => name === 'stroke' && now.strokeStyle === COLOURS.casing))
})

test('many houses are drawn a few at a time, each with its holes', () => {
  const yard = [[2, 2], [2, 6], [6, 6], [6, 2]]
  const parts = Array.from({ length: 1000 }, (_, k) => (k % 3 ? [yard, yard] : [])).flatMap(holes => [box(0, 8), ...holes])
  const { groups: { building } } = prepareTile(encodeTile([{ name: 'building', features: [{ type: 3, props: {}, parts }, { type: 3, props: {}, parts: [box(0, 9)] }] }]))
  const { starts, cuts, coords } = building
  assert.equal(starts.length - 1, parts.length + 1)
  assert.deepEqual([cuts[0], cuts.at(-1)], [0, parts.length + 1])
  assert.ok(cuts.length > 10)
  for (let k = 1; k < cuts.length; k++) assert.ok(cuts[k] > cuts[k - 1] && cuts[k] - cuts[k - 1] <= 203)
  // every drawing begins with the wall of a house and not with its yard
  for (const cut of cuts.slice(0, -1)) assert.equal(coords[starts[cut]], 0)
  const { ctx, calls } = recorder()
  const view = across(3000)
  const square = tilesOf(view)[0]
  drawPieces(ctx, view, [{ tile: square, clip: square }], () => ({ groups: { building } }))
  assert.equal(calls.filter(([name]) => name === 'fill').length, cuts.length - 1)
  assert.equal(calls.filter(([name]) => name === 'closePath').length, parts.length + 1)
})

test('all that a tile can hold is drawn in a colour of its own', () => {
  const { ctx, calls } = recorder()
  const line = { coords: Float32Array.of(0, 0, 1, 1), starts: Uint32Array.of(0, 4), cuts: Uint32Array.of(0, 1) }
  const seen = new Set()
  const groups = new Proxy({}, { get: (target, name) => { seen.add(name); return line } })
  const view = across(3000)
  drawPieces(ctx, view, [{ tile: tilesOf(view)[0], clip: tilesOf(view)[0] }], () => ({ groups }))
  assert.ok(seen.has('water') && seen.has('motorway') && seen.size > 15)
  for (const name of seen) assert.match(String(COLOURS[name]), /^#[0-9a-f]{6}$/, name)
  assert.ok(calls.filter(([name]) => name === 'fill' || name === 'stroke').every(([, , now]) => now.fillStyle && (now.strokeStyle || !now.lineWidth)))
})

test('the base map is drawn where a square has no tile, and only there', async () => {
  const { ctx, calls } = recorder()
  const before = globalThis.document
  globalThis.document = { createElement: () => ({ getContext: () => ctx }) }
  try {
    const raster = new MapRaster()
    const land = { type: 'FeatureCollection', features: [{ type: 'Feature', geometry: { type: 'Polygon', coordinates: [[[139, 35], [141, 35], [141, 36], [139, 35]]] } }] }
    await raster.run({ scale: '10m', files: [{ kind: 'land', bytes: new TextEncoder().encode(JSON.stringify(land)), gzip: false }] })
    const view = across(5000)
    const wanted = tilesOf(view)
    for (const t of wanted) assert.equal((await raster.run({ tile: keyOf(...t), bytes: encodeTile(TILE).buffer })).places.length, 2)
    const all = wanted.map(t => ({ tile: t, clip: t }))
    calls.length = 0
    assert.equal((await raster.run({ view, dpr: 1, scale: '10m', pieces: all, whole: true })).counts.land, undefined)
    assert.ok(!calls.some(([name, [rule]]) => name === 'fill' && rule === 'evenodd'))
    calls.length = 0
    const { counts } = await raster.run({ view, dpr: 1, scale: '10m', pieces: all.slice(1), whole: false })
    assert.deepEqual([counts.land, counts.squares], [1, all.length - 1])
    assert.ok(calls.findIndex(([name, [rule]]) => name === 'fill' && rule === 'evenodd') < calls.findIndex(([name]) => name === 'clip'))
    // a tile that was let go
    await raster.run({ drop: [keyOf(...wanted[0])] })
    assert.equal(raster.tiles.size, wanted.length - 1)
    await assert.rejects(raster.run({ tile: '1/0/0', bytes: new TextEncoder().encode('no tile').buffer }))
  } finally {
    globalThis.document = before
  }
})

test('a place of both sources is named once, and no two names overlap', () => {
  const tile = [11, 1819, 806]
  const { places } = prepareTile(encodeTile(TILE))
  const at = (name, x, y, rank = 1) => ({ name, x: x / 2 ** 11, y: y / 2 ** 11, rank, pop: 5 })
  const base = [at('Tokyo', 1819.9, 805.9), at('In the square', 1819.5, 806.5), at('Beside it', 1820.5, 806.5), at('Small', 1820.6, 806.6, 11)]
  const merged = mergePlaces(base, [{ tile, clip: tile }], () => places)
  assert.deepEqual(merged.map(p => p.name), ['Chiyoda', 'Tokyo', 'Beside it', 'Small'])
  assert.ok(Math.abs(merged[1].x * 2 ** 11 - 1819.25) < 1e-6)
  assert.equal(mergePlaces(base, [], () => places), base)
  // of a wider tile only the names in the square it stands in for
  assert.deepEqual(mergePlaces([], [{ tile, clip: [12, 3639, 1612] }], () => places).map(p => p.name), ['Chiyoda'])
  const view = across(40000)
  const kept = keptLabels(merged, view, text => 7 * text.length)
  assert.ok(kept.length)
  for (const a of kept) for (const b of kept) assert.ok(a === b || !(a.box[0] < b.box[2] && b.box[0] < a.box[2] && a.box[1] < b.box[3] && b.box[1] < a.box[3]))
  // the width of the view leaves out small places of the base map, but none of a tile's
  assert.ok(!kept.some(k => k.place.name === 'Small'))
  assert.ok(kept.some(k => k.place.name === 'Chiyoda'))
})

test('of a credit only text and links reach the page', () => {
  assert.deepEqual(creditOf('<a href="https://openfreemap.org" target="_blank">OpenFreeMap</a> <a href="https://www.openmaptiles.org/">&copy; OpenMapTiles</a> Data from <a href=\'https://www.openstreetmap.org/copyright\'>OpenStreetMap</a>'), [
    { text: 'OpenFreeMap', href: 'https://openfreemap.org' }, { text: ' ' }, { text: '© OpenMapTiles', href: 'https://www.openmaptiles.org/' },
    { text: ' Data from ' }, { text: 'OpenStreetMap', href: 'https://www.openstreetmap.org/copyright' }])
  assert.deepEqual(creditOf('<script>steal()</script>A<img src=x onerror=steal()>B<style>*{}</style><!-- C -->'), [{ text: 'A' }, { text: 'B' }])
  assert.deepEqual(creditOf('<a href="javascript:steal()">A</a><a href="&#106;avascript:steal()">B</a><a href="data:text/html,x">C</a>'), [{ text: 'A' }, { text: 'B' }, { text: 'C' }])
  // markup written as text stays text
  assert.deepEqual(creditOf('&lt;b&gt; &#169; &#x41; &unknown;'), [{ text: '<b> © A &unknown;' }])
  assert.deepEqual(creditOf(undefined), [])
  assert.deepEqual(creditOf('open <a href="https://a.example"'), [{ text: 'open ' }])
})
