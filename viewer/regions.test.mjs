import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { Region, regional, selected, strokeRegion, toggleTile } from './regions.js'
import { screenOf, worldView } from './basemap.js'
import { progress, worldRequest } from './world.js'

function selection () {
  return { mask: new Region(), brush: 18, zoom: true, selection: new Map(), omit: new Map(), limit: 128, edge: 8000 }
}

test('the bundled Natural Earth mask includes land and omits the specified interiors', () => {
  const land = new Region(new Uint8Array(readFileSync(new URL('./world-land.bin', import.meta.url))))
  assert.equal(land.count, 267179)
  for (const p of [[51.4, 35.7], [38, 35], [0, -80], [-140, 0]]) assert.equal(land.contains(...p), false)
  for (const p of [[44.4, 33.3], [2.35, 48.8], [139.75, 35.68], [-71, -33]]) assert.equal(land.contains(...p), true)
  assert.deepEqual(Region.decode(land.encode()).bytes, land.bytes)
})

test('world brush interpolates sparse events, changes diameter and leaves the camera alone', () => {
  const grid = selection()
  const view = Object.freeze(worldView(1200, 700))
  const a = screenOf(view, -70, 0)
  const b = screenOf(view, 70, 0)
  strokeRegion(grid, view, a, b, false)
  for (let x = -70; x <= 70; x += 0.25) assert.ok(grid.mask.contains(x, 0))
  assert.ok(!grid.mask.contains(0, 6))
  grid.brush = 80
  strokeRegion(grid, view, b, a, false)
  assert.ok(grid.mask.contains(0, 6))
  const c = screenOf(view, 0, 0)
  strokeRegion(grid, view, c, c, true)
  assert.ok(!grid.mask.contains(0, 6))
  assert.ok(grid.mask.contains(40, 0))
})

test('all earth can be cut away and edited one tile at a time', () => {
  const grid = selection()
  grid.mask = new Region(new Uint8Array(129600).fill(255))
  assert.equal(grid.mask.count, 1440 * 720)
  assert.ok(Math.abs(grid.mask.area - 510064472) < 1)
  const view = worldView(1200, 700)
  const c = screenOf(view, 44, 35)
  strokeRegion(grid, view, c, c, true)
  const tile = (x, y) => ({ id: [x, 0, 0], corners: [[x, y], [x + 0.1, y + 0.1]] })
  const add = tile(44, 35)
  const omit = tile(-71, -33)
  assert.ok(!selected(grid, add))
  assert.ok(selected(grid, omit))
  toggleTile(grid, add, true)
  toggleTile(grid, omit, false)
  grid.again = true
  const req = worldRequest(grid, { request: () => ({}) }, '', true)
  assert.equal(req.size_m, 8000)
  assert.equal(req.mask.length, 172800)
  assert.equal(req.again, true)
  assert.deepEqual(req.omit, [omit.id])
  assert.deepEqual(req.world, [add.id])
  toggleTile(grid, add, false)
  toggleTile(grid, omit, true)
  assert.equal(grid.omit.size + grid.selection.size, 0)
  assert.ok(regional(grid))
})

test('only nearby small selections use the individual queue', () => {
  const grid = selection()
  for (let i = 0; i < 128; i++) grid.selection.set(i, { id: [0, 0, i], corners: [[0, 0]] })
  assert.ok(!regional(grid))
  grid.selection.set(128, { id: [0, 0, 128], corners: [[0, 0]] })
  assert.ok(regional(grid))
  grid.selection.delete(128)
  grid.selection.get(0).corners.push([20, 30])
  assert.ok(regional(grid))
  const run = { state: 'running', steps: [], progress: { active: [[1, 2, 3]] } }
  assert.equal(progress(run).get('1,2,3'), 'active')
})

test('a new overview stroke only supersedes exact overrides inside the brush', () => {
  const grid = selection()
  for (const lon of [0, 70]) {
    toggleTile(grid, { id: [lon, 0, 0], corners: [[lon, 0], [lon + 0.05, 0.05]] }, true)
  }
  const view = worldView(1200, 700)
  const point = screenOf(view, 0, 0)
  strokeRegion(grid, view, point, point, true)
  assert.deepEqual([...grid.selection.keys()], ['70,0,0'])
})
