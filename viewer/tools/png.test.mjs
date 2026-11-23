// Tests of the screenshot checks on stored small PNG files: node --test "viewer/**/*.test.mjs"
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { decodePng, encodePng, isBlank, creditStripFilled, pixelDifference, colourStats, contactSheet, PngError } from './png.mjs'
import { pattern } from './testdata/make-pngs.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const load = name => decodePng(readFileSync(join(here, 'testdata', name)))

test('all five row filters of an RGB file are decoded', () => {
  const image = load('filters.png')
  assert.equal(image.width, 37)
  assert.equal(image.height, 23)
  for (let y = 0; y < image.height; y++) {
    for (let x = 0; x < image.width; x++) {
      const i = (y * image.width + x) * 4
      assert.deepEqual([...image.rgba.subarray(i, i + 4)], [...pattern(x, y), 255], `pixel ${x},${y}`)
    }
  }
})

test('a one-colour image is blank', () => {
  const image = load('blank.png')
  assert.equal(isBlank(image), true)
  assert.deepEqual(colourStats(image), { distinct: 1, background: (201 << 16) | (214 << 8) | 227, backgroundShare: 1 })
  assert.equal(creditStripFilled(image), false)
})

test('a picture with a credit strip passes both checks', () => {
  const image = load('frame.png')
  assert.equal(isBlank(image), false)
  assert.equal(creditStripFilled(image), true)
})

test('an empty credit strip is found', () => {
  const image = load('frame-nostrip.png')
  assert.equal(isBlank(image), false)
  assert.equal(creditStripFilled(image), false)
})

test('pixel differences are counted', () => {
  const a = load('frame.png')
  assert.equal(pixelDifference(a, load('frame.png')), 0)
  assert.equal(pixelDifference(a, load('frame-altered.png')), 7)
  assert.equal(pixelDifference(a, load('blank.png')), 120 * 80)
  // frame-altered changes pixels 0, 13, 26, ... 78: all seven lie in row 0
  assert.equal(pixelDifference(a, load('frame-altered.png'), 1), 7)
  assert.equal(pixelDifference(a, load('frame-altered.png'), 0), 0)
})

test('encode then decode gives the same pixels', () => {
  const a = load('frame.png')
  assert.equal(pixelDifference(a, decodePng(encodePng(a))), 0)
})

test('a contact sheet tiles scaled-down images', () => {
  const a = load('frame.png')
  const sheet = contactSheet([a, a, a], 2, 4)
  assert.equal(sheet.width, 60)
  assert.equal(sheet.height, 40)
})

test('damaged files are refused', () => {
  const bytes = readFileSync(join(here, 'testdata', 'frame.png'))
  assert.throws(() => decodePng(bytes.subarray(1)), PngError)
  assert.throws(() => decodePng(bytes.subarray(0, 40)), PngError)
})
