import { test } from 'node:test'
import assert from 'node:assert/strict'
import { hasLevels, levelsOf, withLevels } from './levels.js'

test('every level is the mean of four texels of the one before, layer by layer', () => {
  const n = 8
  const pixels = Uint8Array.from({ length: 2 * 4 * n * n }, (_, k) => k * 2654435761 >>> 24)
  const all = withLevels(pixels, n, 2)
  assert.ok(hasLevels(all, n, 2) && !hasLevels(pixels, n, 2))
  const levels = levelsOf(all, n, 2)
  assert.deepEqual(levels.map(({ width, height, data }) => [width, height, data.length]), [[8, 8, 512], [4, 4, 128], [2, 2, 32], [1, 1, 8]])
  assert.deepEqual([...levels[0].data], [...pixels])
  for (let l = 1; l < levels.length; l++) {
    const { data, width: s } = levels[l]
    const before = levels[l - 1].data
    for (let layer = 0; layer < 2; layer++) {
      for (let y = 0; y < s; y++) {
        for (let x = 0; x < s; x++) {
          for (let k = 0; k < 4; k++) {
            const at = (i, j) => before[4 * (4 * s * s * layer + (2 * y + j) * 2 * s + 2 * x + i) + k]
            const mean = (at(0, 0) + at(1, 0) + at(0, 1) + at(1, 1)) / 4
            assert.equal(data[4 * (s * s * layer + y * s + x) + k], mean === 127.5 ? 128 : Math.ceil(mean - 0.5))
          }
        }
      }
    }
  }
})
