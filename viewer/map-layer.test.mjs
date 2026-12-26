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

// A layer whose drawings take `ms` of a clock that the test moves.
function drawn (t, ms = 40) {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const world = { now: 0, runs: [], closed: 0, most: 0 }
  let running = 0
  const layer = new MapLayer(() => {}, assert.fail, '', () => world.now)
  layer.engine = {
    worker: {},
    run: task => new Promise(resolve => {
      world.most = Math.max(world.most, ++running)
      world.runs.push(task)
      setTimeout(() => { running--; resolve({ ...task, counts: {}, image: { close: () => world.closed++ } }) }, ms)
    })
  }
  const image = { close: assert.fail }
  layer.world = { view: worldView(1000, 800), scale: '50m', dpr: 1, counts: {}, image }
  const pass = async time => {
    for (let k = 0; k < time; k += 4) {
      world.now += 4
      t.mock.timers.tick(4)
      for (let turn = 0; turn < 4; turn++) await Promise.resolve()
    }
  }
  return { layer, world, pass, ctx: { fillRect () {}, drawImage () {} } }
}

test('a wheel that turns without a rest has the map drawn again and again, the last view at the end', async t => {
  const { layer, world, pass, ctx } = drawn(t)
  let view = makeView(0.888, 0.39, 40000, 800, 600)
  const nearer = []
  for (let ms = 0; ms < 3000; ms += 16) {
    view = zoomAt(view, 200, 250, 1.02)
    layer.draw(ctx, view, '10m', 1)
    await pass(16)
    if (layer.detail) nearer.push(view.scale / layer.detail.view.scale)
  }
  assert.ok(layer.renders >= 5, `${layer.renders} drawings`)
  // what is on the screen is never far behind
  assert.ok(Math.max(...nearer) < 1.5, String(Math.max(...nearer)))
  assert.equal(world.most, 1)
  await pass(400)
  assert.ok(layer.draw(ctx, view, '10m', 1).settled)
  assert.equal(layer.detail.view.scale, view.scale)
  assert.equal(world.closed, layer.renders - 1)
  const { renders } = layer
  await pass(1000)
  assert.equal(layer.renders, renders)
})

test('the page is left time of its own where it draws the map itself', async t => {
  const { layer, pass, ctx } = drawn(t, 100)
  layer.engine.worker = undefined
  let view = makeView(0.888, 0.39, 40000, 800, 600)
  for (let ms = 0; ms < 3000; ms += 16) {
    view = zoomAt(view, 200, 250, 1.02)
    layer.draw(ctx, view, '10m', 1)
    await pass(16)
  }
  assert.ok(layer.renders >= 5 && layer.renders <= 10, `${layer.renders} drawings`)
})

test('a drawing that comes too late does not take the place of a better one', () => {
  const layer = new MapLayer(() => {}, assert.fail)
  const view = makeView(0.5, 0.5, 4000, 800, 600)
  const frame = (from, pad = 200) => ({ view: { ...from, width: from.width + pad, height: from.height + pad } })
  layer.current = { view }
  layer.detail = frame(view)
  // farther off in scale, or beside the view
  assert.ok(!layer.isBetter(frame(zoomAt(view, 0, 0, 0.5))))
  assert.ok(!layer.isBetter(frame(panBy(view, 700, 0))))
  // the same again, as when a tile has come
  assert.ok(layer.isBetter(frame(view)))
  layer.detail = frame(zoomAt(view, 400, 300, 0.25))
  assert.ok(layer.isBetter(frame(zoomAt(view, 400, 300, 0.5))))
  layer.detail = frame(panBy(view, 700, 0))
  assert.ok(layer.isBetter(frame(zoomAt(view, 400, 300, 0.5))))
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
