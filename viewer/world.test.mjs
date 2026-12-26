import test from 'node:test'
import assert from 'node:assert/strict'
import { cellAt, centre, coverage, paint, progress, worldRequest, viewport } from './world.js'
import { fitBox, screenOf, worldView } from './basemap.js'
import { newArea, quickArea } from './area.js'
import './tools/words.mjs'

test('one-click defaults and edits produce a fresh area, named areas are reused', () => {
  const folders = [{ writable: false }, { path: 'data/extra', index: 1, writable: true }]
  const area = newArea({ lat: 35.68, lon: 139.75 })
  const ref = quickArea(area, folders, 'test')
  assert.deepEqual(ref.inline.anchor, [139.75, 35.68])
  assert.deepEqual(ref.inline.size_m, [10000, 10000])
  assert.equal(ref.key, 'map-test')
  assert.equal(ref.index, 1)
  Object.assign(area, { key: 'original', folder: 'areas' })
  assert.deepEqual(quickArea(area, folders), { key: 'original', folder: 'areas' })
  area.edited = true
  area.outline.size_m = [2000, 3000]
  assert.deepEqual(quickArea(area, folders, 'copy').inline.size_m, [2000, 3000])
  assert.throws(() => quickArea(area, [], 'copy'), /writable/)
})

test('strip-aware picking including negative coordinates and the meridian', () => {
  for (const id of [[139, 4, 982], [-72, -3, 1170], [-1, 0, -1], [0, -1, -1]]) {
    assert.deepEqual(cellAt(...centre(id, 4000), 4000), id)
  }
  assert.equal(cellAt(-0.00001, 0, 4000)[0], -1)
  assert.equal(cellAt(0, 0, 4000)[0], 0)
  assert.equal(viewport(worldView(1600, 600))[0], -180)
})

test('a fast stroke paints once per tile, erases a hole and retains changed settings', () => {
  const view = fitBox([139.48, 35.4, 139.75, 35.8], 800, 600)
  const ids = [0, 1, 2, 3].map(i => [139, i, 982])
  const cells = new Map(ids.map(id => [id.join(), { id }]))
  const grid = { view, cells, selection: new Map(), limit: 4, edge: 4000 }
  const [a, b, , d] = ids.map(id => screenOf(view, ...centre(id, grid.edge)))
  paint(grid, a, d, false)
  paint(grid, d, a, false)
  assert.equal(grid.selection.size, 4)
  paint(grid, b, b, true)
  const form = { request: () => ({ changes: { 'bake.tiles.chunk': 4 } }) }
  assert.deepEqual(worldRequest(grid, form, ' data/out ', true), {
    world: [ids[0], ids[2], ids[3]], size_m: 4000, changes: { 'bake.tiles.chunk': 4 }, baked_dir: 'data/out', replace: true
  })
})

test('a stopped run cannot paint new coverage over the on-disk result', () => {
  const steps = ['done', 'running', 'waiting'].map((state, i) => ({ tile: [1, 0, i], state }))
  assert.deepEqual([...progress({ steps, state: 'running' }).values()], ['done', 'active', 'queued'])
  assert.equal(progress({ state: 'stopped', steps }).size, 0)
})

test('coverage reflects newly published tiles before the next inventory request', () => {
  const cells = new Map([['1,0,0', {}], ['1,0,1', { done: true, exists: true }], ['1,0,2', { exists: true }]])
  const steps = [0, 1, 2].map(i => ({ tile: [1, 0, i], state: i === 2 ? 'running' : 'done' }))
  assert.deepEqual(coverage(cells, progress({ state: 'running', steps })), { published: 2, damaged: 1 })
  assert.deepEqual(coverage(cells, progress({ state: 'done', steps })), { published: 1, damaged: 1 })
})
