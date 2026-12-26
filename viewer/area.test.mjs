// Tests of viewer/area.js: node --test "viewer/**/*.test.mjs"
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { newArea, areaFromEntry, areaFile, polygonFromGeoJSON, runOutputs, endedIn, runCommands, viewerLink, AreaError } from './area.js'
import './tools/words.mjs'

const TOKYO_ENTRY = {
  folder: 'areas',
  index: 0,
  key: 'tokyo',
  writable: false,
  name: 'Tokyo, around the Imperial Palace',
  file: { name: 'Tokyo, around the Imperial Palace', box: [139.6978, 35.6399, 139.8082, 35.7301], anchor: [139.753, 35.685], size_m: [10000, 10000] },
  anchor: [139.753, 35.685],
  box: [139.6978, 35.6399, 139.8082, 35.7301]
}

test('Default rectangle around a point', () => {
  const area = newArea({ lat: 42.36, lon: -71.06 })
  assert.deepEqual(areaFile(area, 'Boston'), { name: 'Boston', anchor: [-71.06, 42.36], size_m: [10000, 10000] })
  assert.throws(() => areaFile(newArea(), 'Nowhere'), /Set a point first/)
  assert.throws(() => areaFile(area, ''), /needs a name/)
})

test('Test area copied: the file as it was under the new name', () => {
  const area = areaFromEntry(TOKYO_ENTRY)
  assert.equal(area.writable, false)
  assert.deepEqual(area.point, { lon: 139.753, lat: 35.685 })
  assert.deepEqual(area.outline, { kind: 'rect', size_m: [10000, 10000] })
  assert.deepEqual(areaFile(area, 'Tokyo wide'), { ...TOKYO_ENTRY.file, name: 'Tokyo wide' })
  // once the outline changes, the box is no longer the file's: it is left out
  const edited = { ...area, edited: true, outline: { kind: 'rect', size_m: [20000, 20000] } }
  assert.deepEqual(areaFile(edited, 'Tokyo wide'), { name: 'Tokyo wide', anchor: [139.753, 35.685], size_m: [20000, 20000] })
})

test('GeoJSON polygon pasted: its ring, the point its anchor', () => {
  const ring = [[-9.15, 38.70], [-9.13, 38.70], [-9.13, 38.72], [-9.15, 38.72], [-9.15, 38.70]]
  const polygon = { type: 'Polygon', coordinates: [ring] }
  for (const text of [JSON.stringify(polygon), JSON.stringify({ type: 'Feature', properties: {}, geometry: polygon }), JSON.stringify({ type: 'FeatureCollection', features: [{ type: 'Feature', geometry: polygon }] })]) {
    assert.deepEqual(polygonFromGeoJSON(text), ring.slice(0, 4))
  }
  const area = { ...newArea({ lat: 38.71, lon: -9.14 }), outline: { kind: 'polygon', polygon: polygonFromGeoJSON(JSON.stringify(polygon)) } }
  assert.deepEqual(areaFile(area, 'Lisbon'), { name: 'Lisbon', polygon: ring.slice(0, 4), anchor: [-9.14, 38.71] })
  assert.throws(() => polygonFromGeoJSON('{"type":"LineString","coordinates":[[0,0],[1,1]]}'), AreaError)
  assert.throws(() => polygonFromGeoJSON('not json'), /cannot be read/)
  assert.throws(() => polygonFromGeoJSON(JSON.stringify({ type: 'Polygon', coordinates: [[[0, 0], [1, 1], [0, 0]]] })), /three points/)
  assert.throws(() => polygonFromGeoJSON(JSON.stringify({ type: 'Polygon', coordinates: [[[200, 0], [1, 1], [0, 1]]] })), /in range/)
})

test('a box outline sends the box alone', () => {
  const area = { ...newArea(null), outline: { kind: 'box', box: [139.7, 35.6, 139.8, 35.7] } }
  assert.deepEqual(areaFile(area, 'Box'), { name: 'Box', box: [139.7, 35.6, 139.8, 35.7] })
})

const KAMIKOCHI_RUN = {
  name: '20261128-101500-1',
  state: 'done',
  steps: [
    { step: 'bake', area: 'kamikochi', state: 'done', command: 'terrabake bake kamikochi --settings data/runs/20261128-101500-1/bake.toml', outputs: ['data/baked/kamikochi/set.json'] },
    { step: 'bake-terrain', area: 'kamikochi', state: 'done', command: 'terrabake bake-terrain kamikochi --settings data/runs/20261128-101500-1/terrain.toml --bake-settings data/runs/20261128-101500-1/bake.toml', outputs: ['data/baked/kamikochi/set.json'] },
    { step: 'join', area: 'kamikochi', state: 'done', command: 'terrabake join kamikochi --settings data/runs/20261128-101500-1/bake.toml --terrain-settings data/runs/20261128-101500-1/terrain.toml', outputs: ['data/baked/kamikochi.city.parquet', 'data/baked/kamikochi.terrain.parquet'] }
  ]
}

test('Joined Kamikochi with terrain: a link with terrain=1', () => {
  const outputs = runOutputs(KAMIKOCHI_RUN)
  const joined = outputs.find(o => o.kind === 'joined')
  assert.equal(joined.link, '?file=/data/baked/kamikochi.city.parquet')
  assert.equal(joined.terrainLink, '?file=/data/baked/kamikochi.city.parquet&terrain=1')
  const set = outputs.find(o => o.kind === 'set')
  assert.equal(set.terrainLink, '?file=/data/baked/kamikochi/set.json&terrain=1')
  assert.equal(outputs.length, 2)
  assert.equal(set.link, '?file=/data/baked/kamikochi/set.json')
})

test('a strip of the grid: a link to the grid\'s set.json with the strip, terrain from the run or beside it', () => {
  const strips = runOutputs({ steps: [{ step: 'bake', state: 'done', outputs: ['data/baked/grid/139', 'data/baked/grid/140'] }, { step: 'bake-terrain', state: 'done', outputs: ['data/baked/grid/140'] }] })
  assert.deepEqual(strips.map(o => [o.kind, o.path, o.terrain]), [['strip', 'data/baked/grid/139', false], ['strip', 'data/baked/grid/140', true]])
  assert.equal(strips[0].link, '?file=/data/baked/grid/set.json&strip=139')
  assert.equal(strips[0].terrainLink, null)
  assert.equal(strips[1].terrainLink, '?file=/data/baked/grid/set.json&strip=140&terrain=1')
  const known = runOutputs({ steps: [{ step: 'bake', state: 'done', outputs: ['data/baked-api/grid/-3'] }] }, path => path === 'data/baked-api/grid/-3')
  assert.equal(known[0].terrainLink, '?file=/data/baked-api/grid/set.json&strip=-3&terrain=1')
  assert.equal(viewerLink('data/baked-api/tokyo/set.json'), '?file=/data/baked-api/tokyo/set.json')
})

test('Commands of a run and where a stopped run ended', () => {
  assert.equal(runCommands(KAMIKOCHI_RUN).split('\n').length, 4)
  assert.ok(runCommands(KAMIKOCHI_RUN).startsWith('terrabake bake kamikochi --settings'))
  assert.equal(endedIn(KAMIKOCHI_RUN), null)
  const stopped = { steps: [{ step: 'fetch', area: 'tokyo', state: 'done' }, { step: 'bake', area: 'tokyo', state: 'stopped' }, { step: 'join', area: 'tokyo', state: 'skipped' }] }
  assert.deepEqual(endedIn(stopped), { step: 'bake', area: 'tokyo', state: 'stopped' })
})
