// Tests of viewer/projection.js: node --test "viewer/**/*.test.mjs"
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { forwardOf, inverseOf } from './projection.js'

const TOKYO = { projection: 'transverse-mercator', ellipsoid: 'WGS84', longitude_of_origin: 139.753, latitude_of_origin: 35.685, scale_factor: 1 }
// metres per degree near Tokyo, to turn a difference in degrees into metres
const M_LAT = 110950
const M_LON = 90500

test('same place as the bake: the inverse at the corners of Tokyo\'s box within 1 mm', () => {
  const inverse = inverseOf(TOKYO)
  // the bake's inverse transverse Mercator of origin (139.753, 35.685), recorded on 2026-11-28
  const corners = [
    [-5000, -5000, 139.69779516809263, 35.63992312453977],
    [5000, -5000, 139.80820483190735, 35.63992312453977],
    [-5000, 5000, 139.6977330435734, 35.73005119534294],
    [5000, 5000, 139.80826695642656, 35.73005119534294]
  ]
  for (const [x, y, lon, lat] of corners) {
    const [plon, plat] = inverse(x, y)
    const off = Math.hypot((plon - lon) * M_LON, (plat - lat) * M_LAT)
    assert.ok(off < 1e-3, `${x}, ${y}: ${plon}, ${plat} is ${off} m off`)
  }
  // the box corners of the forward test go back to their degrees
  const back = [
    [-4999.563805830056, -5002.565967897885, 139.6978, 35.6399],
    [4993.9394068046395, 5005.411662847269, 139.8082, 35.7301]
  ]
  for (const [x, y, lon, lat] of back) {
    const [plon, plat] = inverse(x, y)
    assert.ok(Math.hypot((plon - lon) * M_LON, (plat - lat) * M_LAT) < 1e-3)
  }
})

test('forward then inverse returns the point', () => {
  for (const system of [TOKYO, { ...TOKYO, longitude_of_origin: -71.06, latitude_of_origin: 42.36 }, { ...TOKYO, longitude_of_origin: 137.64, latitude_of_origin: 36.26 }]) {
    const forward = forwardOf(system)
    const inverse = inverseOf(system)
    for (const [dlon, dlat] of [[0, 0], [0.05, 0.05], [-0.06, 0.04], [0.5, -0.4], [-1.2, 1.1]]) {
      const lon = system.longitude_of_origin + dlon
      const lat = system.latitude_of_origin + dlat
      const [x, y] = forward(lon, lat)
      const [blon, blat] = inverse(x, y)
      assert.ok(Math.abs(blon - lon) < 1e-9 && Math.abs(blat - lat) < 1e-9, `${lon}, ${lat}: ${blon}, ${blat}`)
    }
  }
})

test('the origin goes to the origin', () => {
  const [lon, lat] = inverseOf(TOKYO)(0, 0)
  assert.ok(Math.abs(lon - 139.753) < 1e-12 && Math.abs(lat - 35.685) < 1e-12)
})

test('another system is refused', () => {
  assert.throws(() => inverseOf({ projection: 'mercator', ellipsoid: 'WGS84' }), /transverse Mercator/)
})
