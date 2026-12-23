// Tests of the snow line: node --test "viewer/**/*.test.mjs"
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { FULL_M, LOWEST_M, SHARE, autoSnowLine, snowRange } from './snow-line.js'

const slope = (low, high, n = 10001) => Float32Array.from({ length: n }, (_, k) => low + (high - low) * k / (n - 1))

test('low tops have no snow, and few high ones keep the lowest line', () => {
  assert.equal(autoSnowLine(slope(0, 800)), LOWEST_M)
  assert.equal(autoSnowLine(slope(1200, LOWEST_M + 100)), LOWEST_M)
  assert.equal(autoSnowLine([]), LOWEST_M)
})

test('a high area has its line where a small part of it is higher', () => {
  const heights = slope(2400, 4900)
  const line = autoSnowLine(heights)
  const part = heights.filter(h => h >= line).length / heights.length
  assert.ok(part <= SHARE && part > SHARE - 0.01, `${part}`)
  assert.equal(line % 10, 0)
})

test('heights that are not known count for nothing', () => {
  const heights = [...slope(2400, 4900), ...new Array(5000).fill(NaN)]
  assert.equal(autoSnowLine(heights), autoSnowLine(slope(2400, 4900)))
})

test('the slider reaches from snow everywhere to snow nowhere', () => {
  const range = snowRange(slope(1197, 3184))
  assert.ok(range.min + FULL_M < 1197 && range.max >= 3184)
  assert.deepEqual([range.min % range.step, range.max % range.step], [0, 0])
  assert.equal(snowRange(slope(-10, 300)).min, 0)
  assert.ok(snowRange([]).max > snowRange([]).min)
})

