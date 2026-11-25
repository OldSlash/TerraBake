// Tests of viewer/params.js: node --test "viewer/**/*.test.mjs"
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { parseParams, parseCamera, findView, cameraPose, ParamError, checkTerrainStep, terrainMismatch, treeGrid } from './params.js'

const here = dirname(fileURLToPath(import.meta.url))
const views = JSON.parse(readFileSync(join(here, 'views.json'), 'utf8'))

test('defaults when nothing is given', () => {
  assert.deepEqual(parseParams(''), { file: null, dir: null, view: null, cam: null, layers: null, colour: 'default', hide: [], tunnels: false, indoor: false, still: false, terrain: null, terrainStep: 20, treeStep: 20, markings: false })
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
    assert.match(error.message, /view "nowhere" not found/)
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
  const origin = [10, 50]
  const mPerDegree = [100000, 100000]
  // target 1 km east and 2 km north of the origin; looking north, tilted 45 degrees
  const north = cameraPose({ lon: 10.01, lat: 50.02, distance: 1000 * Math.SQRT2, heading: 0, tilt: 45 }, origin, mPerDegree)
  assert.ok(close(north.target, [1000, 0, -2000]))
  assert.ok(close(north.position, [1000, 1000, -1000]), north.position.join())
  // looking east: the camera stands west of the target
  const east = cameraPose({ lon: 10.01, lat: 50.02, distance: 1000, heading: 90, tilt: 90 - 1e-9 }, origin, mPerDegree)
  assert.ok(Math.abs(east.position[0] - 0) < 1e-3 && Math.abs(east.position[2] + 2000) < 1e-3)
  // straight down
  const down = cameraPose({ lon: 10, lat: 50, distance: 500, heading: 123, tilt: 0 }, origin, mPerDegree)
  assert.ok(close(down.position, [0, 500, 0]))
})

test('terrain next to the city file, or named', () => {
  assert.equal(parseParams('?file=/data/baked/tokyo.city.parquet&terrain=1').terrain, '/data/baked/tokyo.terrain.parquet')
  assert.equal(parseParams('?file=/data/baked/tokyo.city.parquet&terrain=/x/osaka.terrain.parquet').terrain, '/x/osaka.terrain.parquet')
  assert.equal(parseParams('?file=/data/baked/tokyo.city.parquet').terrain, null)
  assert.equal(parseParams('?file=/data/baked/tokyo.city.parquet&terrain=0').terrain, null)
  assert.throws(() => parseParams('?terrain=1'), ParamError)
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
  const tokyo = { origin: [139.6978, 35.6399], m_per_degree: [90520.9, 110953.2], box: [139.6978, 35.6399, 139.8082, 35.7301] }
  const osaka = { origin: [135.4504, 34.6409], m_per_degree: [91700.1, 110930.5], box: [135.4504, 34.6409, 135.5596, 34.7311] }
  assert.equal(terrainMismatch(tokyo, { ...tokyo }), null)
  assert.equal(terrainMismatch(tokyo, osaka), 'origin')
  assert.equal(terrainMismatch(tokyo, { ...tokyo, box: [0, 0, 1, 1] }), 'box')
})

test('view in the mountains: the camera looks at the ground', () => {
  const cam = { lon: 137.64, lat: 36.26, distance: 1000, heading: 0, tilt: 45 }
  const origin = [137.5844, 36.2149]
  const mpd = [90000, 111000]
  const flat = cameraPose(cam, origin, mpd)
  const ground = cameraPose(cam, origin, mpd, () => 1500)
  assert.equal(ground.target[1], 1500)
  assert.ok(Math.abs(ground.position[1] - flat.position[1] - 1500) < 1e-9)
  assert.deepEqual([ground.target[0], ground.target[2]], [flat.target[0], flat.target[2]])
})

test('markings on request', () => {
  assert.equal(parseParams('?markings=1').markings, true)
  assert.equal(parseParams('?markings=0').markings, false)
  assert.equal(parseParams('').markings, false)
})
