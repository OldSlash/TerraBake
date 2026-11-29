// Tests of viewer/basemap.js: node --test "viewer/**/*.test.mjs"
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  toMercator, fromMercator, makeView, fitBox, worldView, screenOf, pointAt, pixelMetres, viewWidthMetres,
  scaleFor, zoomAt, panBy, prepareKind, cull, viewRect, keptLabels, drawBasemap, FINE_BELOW_M
} from './basemap.js'

const PALACE = [139.7528, 35.6852]
const M_LAT = 110950
const metresBetween = ([lon1, lat1], [lon2, lat2]) => Math.hypot((lon1 - lon2) * 111320 * Math.cos(lat1 * Math.PI / 180), (lat1 - lat2) * M_LAT)

test('Web Mercator both ways', () => {
  assert.deepEqual(toMercator(-180, 0), [0, 0.5])
  assert.deepEqual(toMercator(0, 0), [0.5, 0.5])
  for (const [lon, lat] of [PALACE, [-71.06, 42.36], [-9.14, 38.71], [151.2, -33.86], [0, 80]]) {
    const [x, y] = toMercator(lon, lat)
    const [blon, blat] = fromMercator(x, y)
    assert.ok(Math.abs(blon - lon) < 1e-9 && Math.abs(blat - lat) < 1e-9)
  }
  // the poles are cut where Web Mercator is
  assert.ok(Math.abs(toMercator(0, 90)[1]) < 1e-12)
})

test('Click near the palace: within one pixel at three zooms', () => {
  for (const widthKm of [4000, 200, 8]) {
    const at = makeView(...toMercator(...PALACE), 1, 1600, 1000)
    const view = { ...at, scale: at.scale * viewWidthMetres(at) / (widthKm * 1000) }
    assert.ok(Math.abs(viewWidthMetres(view) / 1000 - widthKm) < widthKm * 0.01)
    // the click lands on a whole pixel
    const [sx, sy] = screenOf(view, ...PALACE)
    const clicked = pointAt(view, Math.round(sx), Math.round(sy))
    const pixel = pixelMetres(view, sy)
    assert.ok(metresBetween(clicked, PALACE) <= pixel, `${widthKm} km: ${metresBetween(clicked, PALACE)} m against a pixel of ${pixel} m`)
    // and the point clicked is drawn at that pixel
    const [bx, by] = screenOf(view, ...clicked)
    assert.ok(Math.abs(bx - Math.round(sx)) < 1e-6 && Math.abs(by - Math.round(sy)) < 1e-6)
  }
})

test('the scale switches at the threshold', () => {
  const base = makeView(...toMercator(...PALACE), 1, 1600, 1000)
  const at = w => ({ ...base, scale: base.scale * viewWidthMetres(base) / w })
  assert.equal(scaleFor(at(FINE_BELOW_M * 1.01)), '50m')
  assert.equal(scaleFor(at(FINE_BELOW_M)), '50m')
  assert.equal(scaleFor(at(FINE_BELOW_M * 0.99)), '10m')
  assert.equal(scaleFor(worldView(1600, 1000)), '50m')
  assert.equal(scaleFor(fitBox([139.6978, 35.6399, 139.8082, 35.7301], 1600, 1000)), '10m')
})

test('zoom keeps the point under the cursor; pan moves the view', () => {
  const view = fitBox([139, 35, 141, 36.5], 1600, 1000)
  const before = pointAt(view, 400, 300)
  const zoomed = zoomAt(view, 400, 300, 3)
  const after = pointAt(zoomed, 400, 300)
  assert.ok(Math.abs(before[0] - after[0]) < 1e-9 && Math.abs(before[1] - after[1]) < 1e-9)
  const moved = panBy(zoomed, 100, 0)
  const [x0] = pointAt(zoomed, 500, 300)
  const [x1] = pointAt(moved, 600, 300)
  assert.ok(Math.abs(x0 - x1) < 1e-9)
  // never smaller than the world
  const out = zoomAt(worldView(1600, 1000), 800, 500, 0.01)
  assert.ok(out.scale >= 1000 * 0.9 - 1e-9)
})

const COLLECTION = {
  type: 'FeatureCollection',
  features: [
    { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [[[139, 35], [140, 35], [140, 36], [139, 36], [139, 35]]] } },
    { type: 'Feature', properties: {}, geometry: { type: 'MultiPolygon', coordinates: [[[[-72, 42], [-70, 42], [-70, 43], [-72, 42]]], [[[10, 50], [11, 50], [11, 51], [10, 50]]]] } },
    { type: 'Feature', properties: {}, geometry: null }
  ]
}

test('features projected once, a part each, culled by their boxes', () => {
  const items = prepareKind(COLLECTION, 'land')
  assert.equal(items.length, 3)
  assert.ok(items[0].rings[0] instanceof Float64Array)
  const tokyo = fitBox([139.5, 35.4, 139.9, 35.8], 800, 600)
  assert.equal(cull(items, viewRect(tokyo)).length, 1)
  assert.equal(cull(items, viewRect(worldView(800, 600))).length, 3)
  const lines = prepareKind({ type: 'FeatureCollection', features: [{ type: 'Feature', geometry: { type: 'MultiLineString', coordinates: [[[0, 0], [1, 1]], [[5, 5], [6, 6]]] } }] }, 'rivers')
  assert.equal(lines.length, 2)
})

function places () {
  // a fixed set: a dense cluster around Tokyo and a few cities, ranks and populations mixed
  const out = []
  let seed = 7
  const next = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648 }
  for (let k = 0; k < 120; k++) {
    const lon = 139.2 + next() * 1.2
    const lat = 35.2 + next() * 0.9
    out.push({ ...Object.fromEntries([['x', toMercator(lon, lat)[0]], ['y', toMercator(lon, lat)[1]]]), lon, lat, name: `Place ${k}`, rank: Math.floor(next() * 11), pop: Math.floor(next() * 1e6) })
  }
  return out
}

test('no two kept labels overlap', () => {
  const all = places()
  for (const box of [[138, 34, 142, 37], [139.2, 35.2, 140.4, 36.1], [139.6, 35.5, 139.9, 35.8]]) {
    const view = fitBox(box, 1600, 1000)
    const kept = keptLabels(all, view)
    assert.ok(kept.length > 0)
    for (let a = 0; a < kept.length; a++) {
      for (let b = a + 1; b < kept.length; b++) {
        const p = kept[a].box
        const q = kept[b].box
        assert.ok(!(p[0] < q[2] && q[0] < p[2] && p[1] < q[3] && q[1] < p[3]), `${kept[a].place.name} and ${kept[b].place.name}`)
      }
    }
    // the first kept is the highest-ranked, most populous place in view
    const ranks = kept.map(k => k.place.rank)
    assert.equal(ranks[0], Math.min(...ranks))
  }
})

test('the drawing calls a canvas 2D context and counts what it drew', () => {
  const calls = []
  const ctx = new Proxy({}, {
    get: (target, name) => name in target ? target[name] : (...args) => calls.push([name, args]),
    set: (target, name, value) => { target[name] = value; return true }
  })
  const view = fitBox([139.5, 35.4, 140.2, 36.1], 800, 600)
  const counts = drawBasemap(ctx, view, { land: prepareKind(COLLECTION, 'land'), places: places() }, {
    outline: [[139.7, 35.64], [139.8, 35.64], [139.8, 35.73], [139.7, 35.73], [139.7, 35.64]],
    squares: [[[139.7, 35.64], [139.71, 35.64], [139.71, 35.65], [139.7, 35.65]]],
    fetch: [[[139.6, 35.6], [139.9, 35.6], [139.9, 35.8], [139.6, 35.8]]],
    others: [[139.0, 35.0, 139.2, 35.2]],
    point: { lon: 139.75, lat: 35.68 }
  })
  assert.equal(counts.land, 1)
  assert.ok(counts.labels > 0)
  assert.ok(calls.some(([name]) => name === 'fillText'))
})
