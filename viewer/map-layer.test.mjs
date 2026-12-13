import test from 'node:test'
import assert from 'node:assert/strict'
import { makeView, panBy, screenOf, worldView, zoomAt } from './basemap.js'
import { MapLayer, coversView, matchesView, screenRect } from './map-layer.js'
import { Region, projectedStrips, strokeRegion } from './regions.js'

test('cached imagery stays anchored to projected coordinates during pan and zoom', () => {
  const source = makeView(0.65, 0.39, 8000, 1200, 900)
  const view = zoomAt(panBy(source, -101, 32), 257, 402, 1.75)
  const [x, y, w, h] = screenRect(source, view)
  for (const coord of [[60, 38], [58, 22], [48, 34]]) {
    const [sx, sy] = screenOf(source, ...coord)
    const [tx, ty] = screenOf(view, ...coord)
    assert.ok(Math.abs(tx - (x + w * sx / source.width)) < 1e-8)
    assert.ok(Math.abs(ty - (y + h * sy / source.height)) < 1e-8)
  }
})

test('overscan covers small pans and never substitutes a different scale or device resolution', () => {
  const view = makeView(0.56, 0.6, 24000, 800, 600)
  const frame = { view: { ...view, width: 1000, height: 800 }, scale: '10m', dpr: 1.5 }
  assert.ok(matchesView(frame, panBy(view, 90, 95), '10m', 1.5))
  assert.ok(!coversView(frame, panBy(view, -102, 95)))
  assert.ok(!matchesView(frame, view, '50m', 1.5))
  assert.ok(!matchesView(frame, view, '10m', 2))
  assert.ok(!matchesView(frame, zoomAt(view, 300, 330, 2), '10m', 1.5))
  const world = worldView(1800, 600)
  const square = makeView(0.5, 0.5, world.scale, world.scale, world.scale)
  assert.ok(coversView({ view: square }, world))
})

test('an obsolete worker result is released and does not displace the last useful frame', async () => {
  let refresh = 0
  let closed = 0
  const layer = new MapLayer(() => refresh++, assert.fail)
  const { promise, resolve } = Promise.withResolvers()
  layer.engine = { run: () => promise }
  const previous = { image: {} }
  layer.detail = previous
  const view = makeView(0.5, 0.5, 4000, 800, 600)
  layer.current = { view, scale: '50m', dpr: 1 }
  const pending = layer.render()
  layer.request(zoomAt(view, 0, 0, 20), '10m', 1)
  resolve({ view, scale: '50m', dpr: 1, image: { close: () => closed++ } })
  await pending
  assert.equal(closed, 1)
  assert.equal(refresh, 1)
  assert.equal(layer.busy, false)
  assert.equal(layer.detail, previous)
})

test('repeated selection updates do not schedule any geographic work', () => {
  const layer = new MapLayer(assert.fail, assert.fail)
  const view = worldView(1000, 800)
  layer.world = { view, scale: '50m', dpr: 1, counts: { land: 1 }, image: {} }
  const ctx = { fillRect () {}, drawImage () {} }
  for (let i = 0; i < 24; i++) assert.ok(layer.draw(ctx, view, '50m', 1).settled)
  assert.equal(layer.renders, 0)
  assert.equal(layer.timer, undefined)
})

test('cached brush projection agrees with sampling every stamp, including stationary clicks', () => {
  const view = makeView(0.5, 0.5, 162000, 960, 640)
  const cells = new Map()
  for (let i = -12; i <= 12; i++) {
    for (let j = -8; j <= 8; j++) {
      const id = [i < 0 ? -1 : 0, i, j]
      const corners = [[0, 0], [1, 0], [1, 1], [0, 1]].map(([x, y]) => [(i + x) / 16, (j + y) / 16])
      cells.set(id.join(), { id, corners })
    }
  }
  const cache = projectedStrips(cells, view)
  assert.equal(projectedStrips(cells, view), cache)
  const grid = { cells, zoom: false, brush: 48, selection: new Map(), omit: new Map(), mask: new Region() }
  const expected = new Set()
  for (const [a, b, erase] of [[[110, 137], [805, 522], false], [[280, 287], [626, 287], false], [[475, 310], [475, 310], true]]) {
    const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 12))
    for (let step = 0; step <= n; step++) {
      const p = a.map((v, i) => v + (b[i] - v) * step / n)
      for (const [key, { corners }] of cells) {
        const [l, t] = screenOf(view, ...corners[0])
        const [r, d] = screenOf(view, ...corners[2])
        if (Math.hypot((l + r) / 2 - p[0], (t + d) / 2 - p[1]) <= 24) {
          if (erase) expected.delete(key)
          else expected.add(key)
        }
      }
    }
    strokeRegion(grid, view, a, b, erase)
    assert.deepEqual(new Set(grid.selection.keys()), expected)
  }
  assert.notEqual(projectedStrips(cells, panBy(view, 20, 10)), cache)
})
