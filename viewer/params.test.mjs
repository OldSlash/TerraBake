// Tests of viewer/params.js: node --test "viewer/**/*.test.mjs"
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { OWN_TERRAIN, parseParams, parseCamera, findView, cameraPose, ParamError, checkTerrainStep, checkTileStep, terrainStepOf, terrainMismatch, treeGrid, panelSearch } from './params.js'
import { forwardOf } from './projection.js'
import './tools/words.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const views = JSON.parse(readFileSync(join(here, 'views.json'), 'utf8'))

test('defaults when nothing is given', () => {
  assert.deepEqual(parseParams(''), { file: null, dir: null, view: null, cam: null, layers: null, colour: 'default', hide: [], tunnels: false, indoor: false, still: false, shadows: false, relief: false, water: false, trees: true, terrain: null, terrainStep: null, light: null, treeStep: 20, asis: false, shapes: false, markings: false, style: null, flow: 0, snow: null, fog: 100, set: false, strip: null, window: 10000, tiles: false, bake: false, area: null, anchor: null, run: null })
})

test('the look is one of the known ones', () => {
  assert.equal(parseParams('?style=natural').style, 'natural')
  assert.equal(parseParams('?style=model').style, 'model')
  // a look is made with shadows, relief and water detail
  const on = parseParams('?style=natural&shadows=0')
  assert.deepEqual([on.shadows, on.relief, on.water, on.trees], [false, true, true, true])
  assert.deepEqual([parseParams('?style=model').treeStep, parseParams('?style=natural').treeStep], [8, 20])
  assert.equal(parseParams('?style=').style, null)
  assert.throws(() => parseParams('?style=neon'), /style must be one of/)
})

test('the fog is told in percent, 0 for none, in every look; a map drawn as it is has none unless told', () => {
  assert.deepEqual(['?fog=50', '?style=natural&fog=12.5', '?fog=0', '?fog=', '?asis=1', '?asis=1&fog=20'].map(search => parseParams(search).fog), [50, 12.5, 0, 100, 0, 20])
  for (const bad of ['-5', '101', 'far']) assert.throws(() => parseParams('?fog=' + bad), ParamError)
})

test('moving water and the snow line belong to a style; the plain look ignores them', () => {
  const both = parseParams('?style=natural&flow=2&snow=1500')
  assert.deepEqual([both.flow, both.snow], [2, 1500])
  assert.equal(parseParams('?style=natural&snow=0').snow, 0)
  const plain = parseParams('?flow=2&snow=1500')
  assert.deepEqual([plain.flow, plain.snow], [0, null])
  assert.deepEqual([parseParams('?style=natural&flow=0').flow, parseParams('?style=natural&snow=').snow], [0, null])
  assert.throws(() => parseParams('?style=natural&flow=3'), /flow must be one of/)
  for (const bad of ['-5', 'low', '99999']) assert.throws(() => parseParams('?style=natural&snow=' + bad), /snow must be a height/)
})

test('Addresses of the panel parse and are written back unchanged', () => {
  const addresses = [
    '?bake=1',
    '?bake=1&area=areas/tokyo',
    '?bake=1&area=data/areas-extra/tokyo-wide',
    '?bake=1&anchor=139.753,35.685',
    '?bake=1&anchor=-71.06,42.36',
    '?bake=1&run=20261127-153012-1',
    '?bake=1&area=areas/kamikochi&run=20261127-153012-12',
    '?bake=1&anchor=-9.1427,38.7106&run=20261128-101500-2'
  ]
  for (const address of addresses) {
    const p = parseParams(address)
    assert.equal(p.bake, true)
    assert.equal(panelSearch(p), address, address)
  }
  const p = parseParams('?bake=1&area=data/areas-extra/tokyo-wide&run=20261127-153012-1')
  assert.deepEqual(p.area, { folder: 'data/areas-extra', key: 'tokyo-wide' })
  assert.equal(p.run, '20261127-153012-1')
  assert.deepEqual(parseParams('?bake=1&anchor=139.753,35.685').anchor, { lon: 139.753, lat: 35.685 })
  // an escaped address reads the same
  assert.deepEqual(parseParams('?bake=1&area=data%2Fareas-extra%2Ftokyo-wide').area, { folder: 'data/areas-extra', key: 'tokyo-wide' })
})

test('wrong addresses of the panel are refused', () => {
  assert.throws(() => parseParams('?area=areas/tokyo'), /give bake=1/)
  assert.throws(() => parseParams('?bake=1&file=/data/baked/tokyo.city.parquet'), /not both/)
  assert.throws(() => parseParams('?bake=1&area=tokyo'), /<folder>\/<key>/)
  assert.throws(() => parseParams('?bake=1&area=areas/Tokyo'), /lower-case/)
  assert.throws(() => parseParams('?bake=1&area=../x/tokyo'), /<folder>\/<key>/)
  assert.throws(() => parseParams('?bake=1&anchor=35.685'), /<longitude>,<latitude>/)
  // latitude first is refused, not swapped
  assert.throws(() => parseParams('?bake=1&anchor=35.685,139.753'), /longitude comes first/)
  assert.throws(() => parseParams('?bake=1&run=latest'), /run must name a run/)
})

test('a folder to list is read with its trailing slash, its link kept as given', () => {
  assert.equal(parseParams('?dir=../data').dir, '../data/')
  assert.equal(parseParams('?dir=../data/baked/').dir, '../data/baked/')
  assert.equal(parseParams('?dir=https://maps.example.org/baked/').dir, 'https://maps.example.org/baked/')
  assert.equal(parseParams('?dir=https%3A%2F%2Fmaps.example.org%2Fbaked').dir, 'https://maps.example.org/baked/')
  assert.equal(parseParams('?dir=').dir, null)
})

test('tunnels and indoor stretches are drawn on request', () => {
  const p = parseParams('?tunnels=1&indoor=1')
  assert.equal(p.tunnels, true)
  assert.equal(p.indoor, true)
  assert.equal(parseParams('?tunnels=0').tunnels, false)
})

test('file, view, layers, colour and still are read', () => {
  const p = parseParams('?file=/data/baked/tokyo.city.parquet&view=palace-moats&layers=buildings,%20water&colour=height-source&still=1')
  assert.equal(p.file, '/data/baked/tokyo.city.parquet')
  assert.equal(p.view, 'palace-moats')
  assert.deepEqual(p.layers, ['buildings', 'water'])
  assert.equal(p.colour, 'height-source')
  assert.equal(p.still, true)
})

test('hidden classes are read', () => {
  assert.deepEqual(parseParams('?hide=footway,%20path').hide, ['footway', 'path'])
})

test('an empty layers list draws nothing', () => {
  assert.deepEqual(parseParams('?layers=').layers, [])
})

test('cam is five numbers', () => {
  assert.deepEqual(parseParams('?cam=139.75,35.68,2600,0,45').cam, { lon: 139.75, lat: 35.68, distance: 2600, heading: 0, tilt: 45 })
  for (const bad of ['1,2,3,4', '1,2,3,4,x', '1,2,0,0,45', '1,2,100,0,90', '1,2,100,0,-1', '1,,100,0,45']) {
    assert.throws(() => parseCamera(bad), ParamError, bad)
  }
})

test('an unknown colour mode and view with cam are errors', () => {
  assert.throws(() => parseParams('?colour=rainbow'), /colour must be one of default, height-source/)
  assert.throws(() => parseParams('?view=a&cam=1,2,3,4,5'), /view or cam/)
})

test('an unknown view names the views that exist', () => {
  assert.throws(() => findView(views, 'tokyo', 'nowhere'), error => {
    assert.ok(error instanceof ParamError)
    assert.match(error.message, /view "nowhere" was not found/)
    assert.match(error.message, /palace-moats/)
    assert.match(error.message, /overview/)
    return true
  })
  assert.throws(() => findView(views, 'atlantis', 'overview'), /no views for area "atlantis"/)
})

test('every area has an overview and every named view a camera', () => {
  for (const [area, entry] of Object.entries(views)) {
    assert.ok(entry.views.overview, `${area} has no overview`)
    for (const [name, view] of Object.entries(entry.views)) {
      const cam = findView(views, area, name).cam
      assert.equal(parseCamera(`${cam.lon},${cam.lat},${cam.distance},${cam.heading},${cam.tilt}`).distance, cam.distance)
    }
  }
})

const close = (a, b) => a.every((v, i) => Math.abs(v - b[i]) < 1e-6)

test('the camera looks along its heading at the target', () => {
  // a projection that is 100 km per degree from (10, 50), standing in for the file's
  const forward = (lon, lat) => [(lon - 10) * 100000, (lat - 50) * 100000]
  // target 1 km east and 2 km north of the origin; looking north, tilted 45 degrees
  const north = cameraPose({ lon: 10.01, lat: 50.02, distance: 1000 * Math.SQRT2, heading: 0, tilt: 45 }, forward)
  assert.ok(close(north.target, [1000, 0, -2000]))
  assert.ok(close(north.position, [1000, 1000, -1000]), north.position.join())
  // looking east: the camera stands west of the target
  const east = cameraPose({ lon: 10.01, lat: 50.02, distance: 1000, heading: 90, tilt: 90 - 1e-9 }, forward)
  assert.ok(Math.abs(east.position[0] - 0) < 1e-3 && Math.abs(east.position[2] + 2000) < 1e-3)
  // straight down
  const down = cameraPose({ lon: 10, lat: 50, distance: 500, heading: 123, tilt: 0 }, forward)
  assert.ok(close(down.position, [0, 500, 0]))
})

test('terrain next to the city file, or named', () => {
  assert.equal(parseParams('?file=/data/baked/tokyo.city.parquet&terrain=1').terrain, '/data/baked/tokyo.terrain.parquet')
  assert.equal(parseParams('?file=/data/baked/tokyo.city.parquet&terrain=/x/osaka.terrain.parquet').terrain, '/x/osaka.terrain.parquet')
  assert.equal(parseParams('?file=/data/baked/tokyo.city.parquet').terrain, null)
  assert.equal(parseParams('?file=/data/baked/tokyo.city.parquet&terrain=0').terrain, null)
  assert.throws(() => parseParams('?file=/data/baked/tokyo.parquet&terrain=1'), ParamError)
  // a map dropped onto the page has no address: its terrain is the file dropped with it, and that of a GLB lies in it
  assert.equal(parseParams('?terrain=1').terrain, OWN_TERRAIN)
  assert.deepEqual(['', '&terrain=1', '&terrain=0'].map(more => parseParams(`?file=/data/baked/tokyo.glb${more}`).terrain), [OWN_TERRAIN, OWN_TERRAIN, null])
})

test('terrain step parsed and checked against the spacing', () => {
  assert.equal(parseParams('?terrainstep=10').terrainStep, 10)
  assert.throws(() => parseParams('?terrainstep=-5'), ParamError)
  assert.throws(() => parseParams('?terrainstep=abc'), ParamError)
  assert.equal(checkTerrainStep(20, 5), 20)
  assert.throws(() => checkTerrainStep(12, 5), /not a whole multiple/)
  assert.throws(() => checkTerrainStep(2, 5), /not a whole multiple/)
})

test('tree step: 20 m by default, a whole number of the file units', () => {
  const header = { unit_m: 0.1 }
  assert.equal(parseParams('').treeStep, 20)
  assert.equal(treeGrid(parseParams('').treeStep, header), 200)
  assert.equal(treeGrid(parseParams('?treestep=40').treeStep, header), 400)
  for (const bad of ['0', '-5', 'abc', '']) {
    assert.throws(() => parseParams(`?treestep=${bad}`), /treestep/, bad)
  }
  assert.throws(() => treeGrid(parseParams('?treestep=0.25').treeStep, header), /treestep/)
  assert.equal(treeGrid(10, header), 100)
})

test('a file that still holds a tree spacing: the field is not used', () => {
  assert.equal(treeGrid(parseParams('').treeStep, { unit_m: 0.1, tree_spacing: 100 }), 200)
})

test('terrain of another area is refused by its first differing field', () => {
  const system = (lon, lat) => ({ projection: 'transverse-mercator', ellipsoid: 'WGS84', longitude_of_origin: lon, latitude_of_origin: lat, scale_factor: 1 })
  const tokyo = { system: system(139.753, 35.685), extent_m: [-5000, -5000, 5000, 5000], box: [139.6978, 35.6399, 139.8082, 35.7301] }
  const osaka = { system: system(135.505, 34.686), extent_m: [-5000, -5000, 5000, 5000], box: [135.4504, 34.6409, 135.5596, 34.7311] }
  assert.equal(terrainMismatch(tokyo, { ...tokyo }), null)
  // the same system with its keys in another order belongs
  const reordered = { scale_factor: 1, latitude_of_origin: 35.685, longitude_of_origin: 139.753, ellipsoid: 'WGS84', projection: 'transverse-mercator' }
  assert.equal(terrainMismatch(tokyo, { ...tokyo, system: reordered }), null)
  assert.equal(terrainMismatch(tokyo, osaka), 'system')
  assert.equal(terrainMismatch(tokyo, { ...tokyo, extent_m: [-5000, -5000, 5000, 6000] }), 'extent_m')
  // the box the tiles were fetched for may differ
  assert.equal(terrainMismatch(tokyo, { ...tokyo, box: [0, 0, 1, 1] }), null)
})

test('a camera at the anchor and the default camera in metres', () => {
  const forward = forwardOf({ projection: 'transverse-mercator', ellipsoid: 'WGS84', longitude_of_origin: 139.753, latitude_of_origin: 35.685, scale_factor: 1 })
  const pose = cameraPose({ lon: 139.753, lat: 35.685, distance: 500, heading: 0, tilt: 0 }, forward)
  assert.ok(Math.abs(pose.target[0]) < 1e-9 && Math.abs(pose.target[2]) < 1e-9)
  const centre = cameraPose({ x: 250, y: -100, distance: 500, heading: 0, tilt: 0 }, forward)
  assert.deepEqual(centre.target, [250, 0, 100])
})

test('view in the mountains: the camera looks at the ground', () => {
  const cam = { lon: 137.64, lat: 36.26, distance: 1000, heading: 0, tilt: 45 }
  const forward = forwardOf({ projection: 'transverse-mercator', ellipsoid: 'WGS84', longitude_of_origin: 137.64, latitude_of_origin: 36.26, scale_factor: 1 })
  const flat = cameraPose(cam, forward)
  const ground = cameraPose(cam, forward, () => 1500)
  assert.equal(ground.target[1], 1500)
  assert.ok(Math.abs(ground.position[1] - flat.position[1] - 1500) < 1e-9)
  assert.deepEqual([ground.target[0], ground.target[2]], [flat.target[0], flat.target[2]])
})

test('markings on request', () => {
  assert.equal(parseParams('?markings=1').markings, true)
  assert.equal(parseParams('?markings=0').markings, false)
  assert.equal(parseParams('').markings, false)
})

test('same place as the bake: Tokyo box corners within 1 mm of the bake\'s projection', () => {
  const forward = forwardOf({ projection: 'transverse-mercator', ellipsoid: 'WGS84', longitude_of_origin: 139.753, latitude_of_origin: 35.685, scale_factor: 1 })
  // the bake's transverse Mercator of origin (139.753, 35.685), recorded on 2026-11-25
  const corners = [
    [139.6978, 35.6399, -4999.563805830056, -5002.565967897885],
    [139.8082, 35.6399, 4999.563805832629, -5002.565967897885],
    [139.6978, 35.7301, -4993.939406802068, 5005.411662847269],
    [139.8082, 35.7301, 4993.9394068046395, 5005.411662847269]
  ]
  for (const [lon, lat, x, y] of corners) {
    const [px, py] = forward(lon, lat)
    assert.ok(Math.abs(px - x) < 1e-3 && Math.abs(py - y) < 1e-3, `${lon}, ${lat}: ${px}, ${py}`)
  }
})

test('a strip of the grid opened by the grid\'s set.json with &strip=', () => {
  const p = parseParams('?file=/data/baked/grid/set.json&strip=139&terrain=1')
  assert.equal(p.set, true)
  assert.equal(p.strip, '139')
  assert.equal(p.terrain, 'tiles')
  assert.equal(parseParams('?file=/data/baked/grid/set.json&strip=-3').strip, '-3')
  assert.equal(parseParams('?file=../data/baked/tokyo/set.json').strip, null)
  assert.throws(() => parseParams('?file=/data/baked/grid/set.json&strip=abc'), e => e instanceof ParamError && /strip/.test(e.message))
  assert.throws(() => parseParams('?file=../data/baked/tokyo.city.parquet&strip=1'), e => e instanceof ParamError && /strip/.test(e.message))
})

test('a tile set opened by its set.json, with the window and tile borders', () => {
  const p = parseParams('?file=../data/baked/tokyo/set.json&window=5000&tiles=1')
  assert.equal(p.set, true)
  assert.equal(p.window, 5000)
  assert.equal(p.tiles, true)
  const q = parseParams('?file=../data/baked/tokyo.city.parquet')
  assert.equal(q.set, false)
  assert.equal(q.window, 10000)
  assert.equal(q.tiles, false)
})

test('a window that is not a number of metres above 0 is refused, naming window', () => {
  for (const value of ['0', '-5', 'abc', '']) {
    assert.throws(() => parseParams(`?file=../data/baked/tokyo/set.json&window=${value}`), e => e instanceof ParamError && /window/.test(e.message), value)
  }
})

test('Terrain asked for on a tile set: its terrain tiles, not a path', () => {
  assert.equal(parseParams('?file=../data/baked/tokyo/set.json&terrain=1').terrain, 'tiles')
  assert.throws(() => parseParams('?file=../data/baked/tokyo/set.json&terrain=/data/baked/tokyo.terrain.parquet'), e => e instanceof ParamError && /terrain/.test(e.message) && /terrain tiles/.test(e.message))
  assert.equal(parseParams('?file=../data/baked/tokyo/set.json&terrain=0').terrain, null)
})

test('Step that does not divide the tile', () => {
  assert.throws(() => checkTileStep(30, 1000), e => e instanceof ParamError && /terrainstep/.test(e.message) && /tile edge 1000/.test(e.message))
  checkTileStep(20, 1000)
  checkTileStep(25, 1000)
})

test('the step of the ground: asked for, or by itself, coarser where the map is drawn light', () => {
  assert.equal(terrainStepOf(parseParams(''), 5), 20)
  assert.equal(terrainStepOf(parseParams('?light=1'), 5), 40)
  assert.equal(terrainStepOf(parseParams('?light=1&terrainstep=10'), 5), 10)
  assert.equal(terrainStepOf(parseParams('?light=1'), 5, 1000), 40)
  assert.equal(terrainStepOf(parseParams('?light=1'), 5, 500), 20) // 40 m do not divide the tile
  assert.throws(() => terrainStepOf(parseParams('?terrainstep=12'), 5), ParamError)
  assert.equal(parseParams('?light=0').light, false)
})
