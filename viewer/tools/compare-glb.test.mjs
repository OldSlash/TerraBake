// Tests of the comparison of a map's two files, on pictures made in memory and without a browser.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { decodePng, encodePng } from './png.mjs'
import { compare, pairs, parseArgs, table, urls } from './compare-glb.mjs'

const views = {
  tokyo: { file: '/data/baked/tokyo.city.parquet', views: { overview: {}, 'palace-moats': {} } },
  boston: { file: '/data/baked/boston.city.parquet', views: { overview: {} } }
}
function picture (width, height, colour, dots = []) {
  const rgba = new Uint8Array(4 * width * height)
  for (let i = 0; i < rgba.length; i += 4) rgba.set([...colour, 255], i)
  for (const [x, y, ...own] of dots) rgba.set([...own, 255], 4 * (y * width + x))
  return { width, height, rgba }
}

test('a pixel differs by more than 16 in one channel, and not by 16', () => {
  const a = picture(200, 100, [100, 100, 100])
  const b = picture(200, 100, [100, 100, 100], [[3, 4, 116, 84, 100], [150, 10, 100, 100, 117], [151, 10, 83, 100, 100]])
  const found = compare(a, b)
  assert.equal(found.pixels, 2)
  assert.equal(found.share, 2 / 20000)
  assert.deepEqual(found.worst, { x: 100, y: 0, pixels: 2 })
  const red = (x, y) => [...found.where.rgba.subarray(4 * (y * 200 + x), 4 * (y * 200 + x) + 3)].join() === '255,0,0'
  assert.deepEqual([[3, 4], [150, 10], [151, 10]].map(([x, y]) => red(x, y)), [false, true, true])
  assert.equal(compare(a, b, { over: 15 }).pixels, 3)
  assert.equal(compare(a, a).pixels, 0)
})

test('what is left out is not counted, and pictures of two sizes are refused', () => {
  const a = picture(200, 100, [100, 100, 100])
  const b = picture(200, 100, [100, 100, 100], [[3, 4, 0, 0, 0], [150, 10, 0, 0, 0]])
  assert.equal(compare(a, b, { leaveOut: [{ x: 0, y: 0, width: 20.5, height: 20 }] }).pixels, 1)
  assert.throws(() => compare(a, picture(100, 100, [0, 0, 0])), /200 x 100 and 100 x 100/)
})

test('the picture of where can be written and read again', () => {
  const { where } = compare(picture(100, 100, [10, 20, 30]), picture(100, 100, [10, 20, 30], [[1, 1, 90, 90, 90]]))
  assert.deepEqual(decodePng(encodePng(where)).rgba, where.rgba)
})

test('the views are those of the areas that have both files', () => {
  const args = parseArgs(['--glb', 'data\\glb\\{area}.glb', '--all'])
  assert.deepEqual(pairs(views, args, () => true).map(p => p.glb + ' ' + p.view), ['/data/glb/tokyo.glb overview', '/data/glb/tokyo.glb palace-moats', '/data/glb/boston.glb overview'])
  assert.deepEqual(pairs(views, args, file => !/tokyo.glb/.test(file)).map(p => p.area), ['boston'])
  assert.equal(pairs(views, parseArgs(['--glb', 'x.glb', '--area', 'tokyo,boston', '--view', 'overview']), () => true).length, 2)
  assert.throws(() => parseArgs(['--all']), /--glb/)
  assert.throws(() => parseArgs(['--glb', 'x.glb']), /--all or --area/)
  assert.throws(() => parseArgs(['--glb', 'x.glb', '--all', '--wat']), /unknown option --wat/)
  assert.throws(() => parseArgs(['--glb', 'x.glb', '--all', '--limit', 'none']), /--limit/)
})

test('both files are asked for with the same view and options', () => {
  const args = parseArgs(['--glb', '{area}.glb', '--area', 'boston', '--terrain', '--asis', '--layers', 'buildings,walls', '--base', 'http://localhost:9000/'])
  const { city, glb } = urls(pairs(views, args, () => true)[0], args)
  const of = link => Object.fromEntries(new URL(link).searchParams)
  assert.deepEqual(of(city), { file: '/data/baked/boston.city.parquet', trees: '0', terrain: '1', view: 'overview', still: '1', layers: 'buildings,walls', asis: '1' })
  assert.deepEqual(of(glb), { file: '/boston.glb', shapes: '1', trees: '0', hide: 'trees', view: 'overview', still: '1', layers: 'buildings,walls', asis: '1' })
  assert.ok(city.startsWith('http://localhost:9000/viewer/index.html?'))
})

test('the table has a row a view, with what went wrong', () => {
  const text = table([
    { area: 'boston', view: 'overview', share: 0.00123, worst: { x: 100, y: 200, pixels: 7 }, passed: true },
    { area: 'boston', view: 'back-bay', share: null, error: 'timeout', passed: false }
  ])
  assert.match(text, /\| boston \| overview \| 0\.123 \| 100, 200: 7 pixels \| within \|/)
  assert.match(text, /\| boston \| back-bay \| {2}\| {2}\| timeout \|/)
})
