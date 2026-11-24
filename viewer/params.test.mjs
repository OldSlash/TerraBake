// Tests of viewer/params.js: node --test "viewer/**/*.test.mjs"
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { parseParams, parseCamera, findView, cameraPose, ParamError } from './params.js'

const here = dirname(fileURLToPath(import.meta.url))
const views = JSON.parse(readFileSync(join(here, 'views.json'), 'utf8'))

test('defaults when nothing is given', () => {
  assert.deepEqual(parseParams(''), { file: null, view: null, cam: null, layers: null, colour: 'default', hide: [], tunnels: false, indoor: false, still: false })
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
