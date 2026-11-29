// Tests of the screenshot tool's options and plan, without a browser.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseArgs, plan, shotName, shotUrl, terrainFileOf } from './shoot.mjs'

const views = {
  tokyo: { file: '/data/baked/tokyo.city.parquet', views: { overview: {}, 'palace-moats': {} } },
  boston: { file: '/data/baked/boston.city.parquet', views: { overview: {}, 'back-bay': {} } }
}

test('options are read and checked', () => {
  const args = parseArgs(['--area', 'tokyo', '--view', 'palace-moats', '--colour', 'height-source', '--base', 'http://localhost:9000/', '--no-repeat'])
  assert.equal(args.area, 'tokyo')
  assert.equal(args.view, 'palace-moats')
  assert.equal(args.base, 'http://localhost:9000')
  assert.equal(args.repeat, false)
  assert.throws(() => parseArgs([]), /--all or --area/)
  assert.throws(() => parseArgs(['--all', '--wat']), /unknown option --wat/)
  assert.throws(() => parseArgs(['--area']), /needs a value/)
})

test('the plan takes every view of every area with a baked file', () => {
  const all = plan(views, parseArgs(['--all']), () => true)
  assert.deepEqual(all.map(s => `${s.area}/${s.view}`), ['tokyo/overview', 'tokyo/palace-moats', 'boston/overview', 'boston/back-bay'])
  const baked = plan(views, parseArgs(['--all']), file => file.includes('boston'))
  assert.deepEqual(baked.map(s => s.area), ['boston', 'boston'])
  const one = plan(views, parseArgs(['--area', 'tokyo', '--view', 'palace-moats']), () => true)
  assert.equal(one.length, 1)
})

test('names and addresses of a shot', () => {
  const shot = { area: 'tokyo', view: 'palace-moats', file: '/data/baked/tokyo.city.parquet' }
  assert.equal(shotName(shot, parseArgs(['--all'])), 'tokyo-palace-moats.png')
  const coloured = parseArgs(['--all', '--colour', 'height-source', '--layers', 'buildings'])
  assert.equal(shotName(shot, coloured), 'tokyo-palace-moats-height-source.png')
  const url = new URL(shotUrl(shot, coloured))
  assert.equal(url.pathname, '/viewer/index.html')
  assert.equal(url.searchParams.get('file'), '/data/baked/tokyo.city.parquet')
  assert.equal(url.searchParams.get('view'), 'palace-moats')
  assert.equal(url.searchParams.get('still'), '1')
  assert.equal(url.searchParams.get('colour'), 'height-source')
  assert.equal(url.searchParams.get('layers'), 'buildings')
})

test('--terrain asks the viewer for the terrain next to the city file', () => {
  const args = parseArgs(['--all', '--terrain'])
  assert.equal(args.terrain, true)
  assert.equal(parseArgs(['--all']).terrain, false)
  const shot = { area: 'kamikochi', view: 'overview', file: '/data/baked/kamikochi.city.parquet' }
  const url = new URL(shotUrl(shot, args))
  assert.equal(url.searchParams.get('terrain'), '1')
  assert.equal(url.searchParams.get('file'), '/data/baked/kamikochi.city.parquet')
  assert.equal(new URL(shotUrl(shot, parseArgs(['--all']))).searchParams.get('terrain'), null)
  assert.equal(terrainFileOf(shot), '/data/baked/kamikochi.terrain.parquet')
})

test('--markings asks the viewer for road markings', () => {
  const args = parseArgs(['--all', '--markings'])
  assert.equal(args.markings, true)
  assert.equal(parseArgs(['--all']).markings, false)
  const shot = { area: 'tokyo', view: 'markings', file: '/data/baked/tokyo.city.parquet' }
  assert.equal(new URL(shotUrl(shot, args)).searchParams.get('markings'), '1')
  assert.equal(new URL(shotUrl(shot, parseArgs(['--all']))).searchParams.get('markings'), null)
})

test('Views of the sets', () => {
  const withSets = {
    tokyo: { file: '/data/baked/tokyo.city.parquet', set: '/data/baked/tokyo/index.json', views: { overview: {}, 'palace-moats': {} } },
    boston: { file: '/data/baked/boston.city.parquet', set: '/data/baked/boston/index.json', views: { overview: {} } }
  }
  const args = parseArgs(['--all', '--set', '--tiles'])
  assert.equal(args.set, true)
  assert.equal(args.tiles, true)
  const shots = plan(withSets, args, file => file.includes('tokyo'))
  assert.deepEqual(shots.map(s => [s.area, s.view, s.file]), [['tokyo', 'overview', '/data/baked/tokyo/index.json'], ['tokyo', 'palace-moats', '/data/baked/tokyo/index.json']])
  // the same picture names as the joined files' shots
  assert.equal(shotName(shots[1], args), 'tokyo-palace-moats.png')
  const url = new URL(shotUrl(shots[1], args))
  assert.equal(url.searchParams.get('file'), '/data/baked/tokyo/index.json')
  assert.equal(url.searchParams.get('tiles'), '1')
})

test('a tile shot alone: --file with the view\'s camera, its terrain tile beside it', () => {
  const cam = { lon: 139.77145, lat: 35.73006, distance: 600, heading: 0, tilt: 60 }
  const tokyo = { tokyo: { file: '/data/baked/tokyo.city.parquet', views: { 'viaduct-edge': { cam } } } }
  const args = parseArgs(['--area', 'tokyo', '--view', 'viaduct-edge', '--terrain', '--file', '/data/baked/tokyo/tiles/1_4.city.parquet'])
  const [shot] = plan(tokyo, args, () => true)
  assert.equal(shot.file, '/data/baked/tokyo/tiles/1_4.city.parquet')
  const url = new URL(shotUrl(shot, args))
  assert.equal(url.searchParams.get('cam'), '139.77145,35.73006,600,0,60')
  assert.equal(url.searchParams.get('view'), null)
  assert.equal(url.searchParams.get('terrain'), '1')
  assert.equal(terrainFileOf(shot), '/data/baked/tokyo/tiles/1_4.terrain.parquet')
  assert.throws(() => parseArgs(['--all', '--file', 'x.city.parquet']), /--file needs --area/)
})

test('Set with terrain shot: the index of the set with terrain=1', () => {
  const args = parseArgs(['--area', 'kamikochi', '--set', '--terrain'])
  assert.equal(args.set, true)
  assert.equal(args.terrain, true)
  const url = new URL(shotUrl({ area: 'kamikochi', view: 'overview', file: '/data/baked/kamikochi/index.json' }, args))
  assert.equal(url.searchParams.get('file'), '/data/baked/kamikochi/index.json')
  assert.equal(url.searchParams.get('terrain'), '1')
})
