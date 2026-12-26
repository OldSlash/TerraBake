// Tests of viewer/point.js: node --test "viewer/**/*.test.mjs"
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parsePoint, parseLatitude, parseLongitude, formatPoint, checkLink, anchorOf, PointError } from './point.js'
import './tools/words.mjs'

const near = (a, b, eps = 1e-9) => Math.abs(a - b) < eps

function point (text) {
  const p = parsePoint(text)
  return [p.lat, p.lon]
}

test('Boston typed: the two fields, and the area file\'s anchor longitude first', () => {
  const lat = parseLatitude('42.36')
  const lon = parseLongitude('-71.06')
  assert.deepEqual(anchorOf({ lat, lon }), [-71.06, 42.36])
  // a minus sign copied from a page is read as one
  assert.equal(parseLongitude('−71.06'), -71.06)
})

test('a field refuses any other value, in the field it was typed into', () => {
  assert.throws(() => parseLatitude('91'), e => e instanceof PointError && /latitude 91 lies outside/.test(e.message))
  assert.throws(() => parseLatitude('-90.5'), /latitude/)
  assert.throws(() => parseLongitude('181'), e => e instanceof PointError && /longitude 181 lies outside/.test(e.message))
  assert.throws(() => parseLatitude('35.685 N'), /latitude "35.685 N" is not a number/)
  assert.throws(() => parseLongitude(''), /longitude "" is not a number/)
  assert.equal(parseLatitude('-90'), -90)
  assert.equal(parseLongitude('180'), 180)
})

test('Pair copied from a map site', () => {
  assert.deepEqual(point('35.685, 139.753'), [35.685, 139.753])
  assert.deepEqual(point('35.685 139.753'), [35.685, 139.753])
  assert.deepEqual(point('35.685,139.753'), [35.685, 139.753])
  assert.deepEqual(point('42.36, -71.06'), [42.36, -71.06])
  assert.deepEqual(point('-33.8568, 151.2153'), [-33.8568, 151.2153])
  assert.deepEqual(point('35.685°, 139.753°'), [35.685, 139.753])
  assert.deepEqual(point('35.685° N, 139.753° E'), [35.685, 139.753])
})

test('Degrees, minutes and seconds', () => {
  const [lat, lon] = point('35°41′06″N 139°45′11″E')
  assert.ok(near(lat, 35.685), String(lat))
  assert.ok(near(lon, 139 + 45 / 60 + 11 / 3600) && near(lon, 139.75306, 1e-5), String(lon))
  // ASCII marks, two primes for seconds, letters before the numbers, spaces
  const [a, b] = point("N 35° 41' 06'' , E 139° 45' 11''")
  assert.ok(near(a, 35.685) && near(b, lon))
  const [c, d] = point('42°21′36″N 71°03′36″W')
  assert.ok(near(c, 42.36) && near(d, -71.06))
  // minutes only
  const [e, f] = point("35°41.1'N 139°45.18'E")
  assert.ok(near(e, 35.685) && near(f, 139.753))
})

test('hemisphere letters on both numbers decide, in either order', () => {
  for (const text of ['35.685 N, 139.753 E', '139.753 E, 35.685 N', 'N35.685 E139.753', 'E139.753 N35.685', '139.753E 35.685N', '35.685n 139.753e']) {
    assert.deepEqual(point(text), [35.685, 139.753], text)
  }
  for (const text of ['42.36 N, 71.06 W', '71.06 W, 42.36 N', 'W 71.06 N 42.36']) {
    assert.deepEqual(point(text), [42.36, -71.06], text)
  }
  for (const text of ['33.8568 S, 151.2153 E', '151.2153E 33.8568S']) {
    assert.deepEqual(point(text), [-33.8568, 151.2153], text)
  }
  assert.throws(() => parsePoint('35.685 N, 39.753 N'), /Both numbers carry a letter of N or S/)
  assert.throws(() => parsePoint('35.685 E, 139.753 W'), /Both numbers carry a letter of E or W/)
  assert.throws(() => parsePoint('-35.685 S, 139.753 E'), /minus sign or the letter S, not both/)
})

test('Link of openstreetmap.org', () => {
  assert.deepEqual(point('https://www.openstreetmap.org/#map=16/35.68500/139.75300'), [35.685, 139.753])
  assert.deepEqual(point('https://www.openstreetmap.org/?mlat=35.685&mlon=139.753#map=16/35.6/139.7'), [35.685, 139.753])
  assert.deepEqual(point('https://www.openstreetmap.org/#map=12/42.3600/-71.0600&layers=C'), [42.36, -71.06])
  assert.deepEqual(point('https://openstreetmap.org/node/1#map=19/38.7106/-9.1427'), [38.7106, -9.1427])
  assert.throws(() => parsePoint('https://www.openstreetmap.org/about'), /neither #map=/)
})

test('Links of Google Maps and geo:', () => {
  assert.deepEqual(point('https://www.google.com/maps/@35.685,139.753,15z'), [35.685, 139.753])
  assert.deepEqual(point('https://www.google.co.jp/maps/place/Kokyo/@35.6852,139.7528,17z/data=!3m1'), [35.6852, 139.7528])
  assert.deepEqual(point('https://maps.google.com/?q=42.36,-71.06'), [42.36, -71.06])
  assert.deepEqual(point('https://maps.google.com/maps?ll=35.685,139.753&z=15'), [35.685, 139.753])
  assert.deepEqual(point('geo:35.685,139.753'), [35.685, 139.753])
  assert.deepEqual(point('geo:42.36,-71.06;u=35'), [42.36, -71.06])
  assert.deepEqual(point('geo:38.7106,-9.1427?z=16'), [38.7106, -9.1427])
  assert.throws(() => parsePoint('https://www.google.com/maps/search/Tokyo+Station'), /neither @<lat>,<lon> nor q= or ll=/)
  assert.throws(() => parsePoint('https://maps.google.com/?q=Tokyo'), /holds no latitude and longitude/)
})

test('Longitude first: refused, never swapped', () => {
  assert.throws(() => parsePoint('139.753, 35.685'), e => e instanceof PointError && /139\.753 is not a latitude/.test(e.message) && /latitude comes first/.test(e.message))
  assert.throws(() => parsePoint('-122.42 37.77'), /-122\.42 is not a latitude/)
  // a pair whose first number can be a latitude is read as one, even if it was meant the
  // other way round: the panel shows it back for the user to check
  assert.deepEqual(point('-71.06, 42.36'), [-71.06, 42.36])
})

test('Pasted text that is not a point', () => {
  for (const text of ['', 'Tokyo', '35.685', '35.685, 139.753, 12', 'lat 35.685 lon 139.753', '35,685 139,753', 'ftp://example.org/x', 'https://example.org/#map=16/35.685/139.753']) {
    assert.throws(() => parsePoint(text), e => e instanceof PointError, text)
  }
  assert.throws(() => parsePoint('Tokyo'), /openstreetmap\.org.*Google Maps.*geo:/)
  assert.throws(() => parsePoint('35.685, 189.753'), /longitude 189\.753 lies outside/)
  assert.throws(() => parsePoint('35°61′06″N 139°45′11″E'), /minutes lie below 60/)
})

test('Point shown back with a link to check', () => {
  const p = { lat: 35.685, lon: 139.753 }
  assert.equal(formatPoint(p), '35.68500° N, 139.75300° E')
  assert.equal(checkLink(p), 'https://www.openstreetmap.org/?mlat=35.685&mlon=139.753#map=16/35.685/139.753')
  assert.equal(formatPoint({ lat: 42.36, lon: -71.06 }), '42.36000° N, 71.06000° W')
  assert.equal(formatPoint({ lat: -33.8568, lon: 151.2153 }), '33.85680° S, 151.21530° E')
  assert.equal(checkLink({ lat: 42.36, lon: -71.06 }), 'https://www.openstreetmap.org/?mlat=42.36&mlon=-71.06#map=16/42.36/-71.06')
  assert.equal(checkLink({ lat: 35.6852345678, lon: 139.7528 }), 'https://www.openstreetmap.org/?mlat=35.685235&mlon=139.7528#map=16/35.685235/139.7528')
})
