import test from 'node:test'
import assert from 'node:assert/strict'
import { Levels, blockCounts, blockGrid, blockOf, boxDistance, cellAt, distanceOf, focalOf, isFar } from './detail.js'

test('a simpler shape stands in where its error is at most a pixel, farther out on a larger picture', () => {
  const small = focalOf(860)
  const large = focalOf(1720)
  assert.ok(Math.abs(large - 2 * small) < 1e-9)
  // an error of one metre at that distance covers one pixel
  const at = distanceOf(1, small)
  assert.ok(Math.abs(small / at - 1) < 1e-9)
  assert.equal(isFar(1.01 * at, 1, small), true)
  assert.equal(isFar(1.01 * at, 1, large), false)
})

test('it does not flicker at the bound', () => {
  const focal = focalOf(1000)
  const at = distanceOf(2, focal)
  assert.equal(isFar(0.95 * at, 2, focal, false), false)
  assert.equal(isFar(0.95 * at, 2, focal, true), true)
  assert.equal(isFar(0.85 * at, 2, focal, true), false)
})

test('the distance to a map is that to its nearest place', () => {
  const box = [-10, -Infinity, -10, 10, 5, 10]
  assert.equal(boxDistance({ x: 0, y: 25, z: 0 }, box), 20)
  assert.equal(boxDistance({ x: 0, y: 1, z: 0 }, box), 0)
  assert.equal(boxDistance({ x: 13, y: 9, z: 0 }, box), 5)
})

test('blocks near the eye are drawn in full, those beyond the distance of their own error simpler', () => {
  const grid = blockGrid({ x0: 0, y0: 0, nx: 257, ny: 257, step: 20 }) // 5120 m: 8 by 8 blocks of 640 m
  assert.deepEqual([grid.size, grid.nx, blockCounts(grid)], [320, 16, [8, 8]])
  const levels = new Levels(grid)
  const focal = 1000 // an error of a metre is a pixel at 1000 m
  assert.equal(levels.look({ x: 0, y: 0, z: 0 }, focal), false) // nothing measured yet: all in full
  levels.measure({ errors: new Float32Array(64).fill(1), lows: new Float32Array(64), highs: new Float32Array(64) })
  assert.equal(levels.look({ x: 0, y: 10, z: 0 }, focal), true)
  assert.deepEqual([levels.far[0], levels.far[1], levels.far[2], levels.far[63]], [0, 0, 1, 1]) // from 0, 640, 1280 m
  // a block that bends more stays in full farther out
  levels.measure({ errors: levels.errors.map((v, b) => (b === 2 ? 3 : v)), lows: levels.lows, highs: levels.highs })
  levels.look({ x: 0, y: 10, z: 0 }, focal)
  assert.equal(levels.far[2], 0)
  // looked at again only once the eye has moved
  assert.equal(levels.look({ x: 5, y: 10, z: 0 }, focal, 100), false)
  assert.equal(blockOf(grid, cellAt(grid, 650, 10)), 1)
  assert.equal(blockOf(grid, cellAt(grid, -50, 9999)), 56) // beyond the rim: the nearest
})
