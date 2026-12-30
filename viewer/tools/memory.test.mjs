// Tests of the memory tool's options, of what it reads and of what it tells, without a browser.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { addressOf, fileOf, greater, line, middle, parseArgs, peakOf, privateOf, ramOf, sampleOf, since } from './memory.mjs'

const m = (graphics, page, browser = 0) => ({ graphics, page, browser })
const round = (opening, looks, openingRam = opening, looksRam = looks) => ({ opening, looks, openingRam, looksRam, rest: m(300, 200), restRam: m(100, 200) })

test('options are read and checked', () => {
  const args = parseArgs(['--area', 'tokyo,boston', '--light', '--gpu', 'high', '--rounds', '3', '--limit', '800'])
  assert.deepEqual([args.area, args.light, args.gpu, args.rounds, args.limit], ['tokyo,boston', true, 'high', 3, 800])
  assert.equal(parseArgs(['--area', 'tokyo']).gpu, 'low')
  assert.throws(() => parseArgs([]), /--area/)
  assert.throws(() => parseArgs(['--area']), /needs a value/)
  assert.throws(() => parseArgs(['--wat']), /unknown option --wat/)
  assert.throws(() => parseArgs(['--area', 'tokyo', '--gpu', 'both']), /high or low/)
  assert.throws(() => parseArgs(['--area', 'tokyo', '--look', 'grey']), /look must be/)
  assert.throws(() => parseArgs(['--area', 'tokyo', '--rounds', 'x']), /rounds/)
})

test('the address of a map, full and light', () => {
  const full = new URL(addressOf('tokyo', parseArgs(['--area', 'tokyo'])))
  assert.equal(full.searchParams.get('file'), '/data/baked/tokyo.city.parquet')
  assert.equal(full.searchParams.get('style'), 'natural')
  assert.equal(full.searchParams.get('light'), null)
  const light = new URL(addressOf('tokyo', parseArgs(['--area', 'tokyo', '--light', '--look', 'plain', '--query', 'layers=buildings'])))
  assert.equal(light.searchParams.get('light'), '1')
  assert.equal(light.searchParams.get('style'), null)
  assert.equal(light.searchParams.get('layers'), 'buildings')
})

test('the address of a set of tiles, with terrain and without', () => {
  const args = parseArgs(['--area', 'bangkok', '--set', '/data/baked/enhanced/'])
  assert.equal(fileOf('bangkok', args.set), '/data/baked/enhanced/bangkok/set.json')
  const given = terrain => ['file', 'terrain'].map(name => new URL(addressOf('bangkok', args, terrain)).searchParams.get(name))
  assert.deepEqual(given(true), ['/data/baked/enhanced/bangkok/set.json', '1'])
  assert.deepEqual(given(false), ['/data/baked/enhanced/bangkok/set.json', '0'])
})

test('a line of the sampler is read, and one cut off is left out', () => {
  const sample = sampleOf('1 2 3 4 5 6 7 8 9 10 11 12 13 14\r')
  assert.deepEqual(sample.peak, m(1, 2, 3))
  assert.deepEqual(sample.ramPeak, m(4, 5, 6))
  assert.deepEqual(sample.now, m(7, 8, 9))
  assert.deepEqual(sample.ram, m(10, 11, 12))
  assert.deepEqual(sample.own, { graphics: 13, page: 14 })
  assert.equal(sampleOf('1 2 3 4'), null)
  assert.equal(sampleOf('1 2 3 4 5 6 7 8 9 10 11 12 13 x'), null)
})

test('of the browser itself only what it has grown by counts', () => {
  assert.deepEqual(since(m(500, 300, 340), m(120, 17, 290)), m(500, 300, 50))
  assert.deepEqual(since(m(500, 300, 280), m(120, 17, 290)), m(500, 300, 0))
  assert.deepEqual(greater(m(500, 300, 0), m(490, 300, 40)), m(490, 300, 40))
})

test('the peak is that of all processes at one moment, not the sum of the peak of each', () => {
  const moments = [m(100, 900), m(700, 200), m(500, 600)]
  assert.deepEqual(moments.reduce(greater, null), m(500, 600))
})

test('the peak counts opening, the flight and the looks, and by the card what is held against the limit', () => {
  const flown = { ...round(m(600, 400), m(500, 300), m(100, 400), m(200, 500)), flight: m(700, 400), flightRam: m(300, 450) }
  assert.deepEqual([peakOf(flown, 'low'), peakOf(flown, 'high')], [1100, 750])
  assert.match(line('tokyo', [flown], { light: false, gpu: 'low' }), /^peak 1100 MB .* \| flight 1100 /)
  const one = round(m(600, 400), m(500, 300), m(100, 400), m(200, 500))
  assert.deepEqual(privateOf(one), m(600, 400))
  assert.deepEqual(ramOf(one), m(200, 500))
  assert.equal(peakOf(one, 'low'), 1000)
  assert.equal(peakOf(one, 'high'), 700)
})

test('a move to another window is told beside the rest, and its peak counts', () => {
  const move = (name, now, read) => ({ name, private: now, ram: now, ms: 2345, read, tiles: 100 })
  const moved = { ...round(m(600, 400), m(500, 300)), moves: [move('half a window on', m(600, 500), 50), move('another window', m(500, 500), 100)] }
  assert.equal(peakOf(moved, 'low'), 1100)
  assert.match(line('bangkok', [moved], { light: true, gpu: 'low' }), / \| half a window on 1100 \(graphics 600, page 500, browser 0\) in 2\.3 s, 50 of 100 tiles read \| another window 1000 .* 100 of 100 tiles read \| at rest /)
})

test('the line gives the peak first, of the round in the middle', () => {
  const rounds = [round(m(600, 400), m(0, 0)), round(m(500, 300), m(0, 0)), round(m(400, 500), m(0, 0))]
  assert.equal(middle(rounds, 'low'), rounds[2])
  assert.match(line('tokyo', rounds, { light: true, gpu: 'low' }), /^peak 900 MB \| tokyo, light, built-in graphics \| opening 900 \(graphics 400, page 500, browser 0\).*rounds 1000, 800, 900$/)
})
