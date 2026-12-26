import test from 'node:test'
import assert from 'node:assert/strict'
import { offers, roadName } from './controls.js'
import { hasWords, say } from './language.js'
import { RAIL_CLASSES, ROAD_CLASSES } from './reader.js'
import { SNOW_FROM_M } from './snow-line.js'
import './tools/words.mjs'

const road = name => ({ group: 'road', name })
const rail = name => ({ group: 'rail', name })

test('snow is offered in a look, where the ground is high enough', () => {
  const high = Float32Array.of(20, SNOW_FROM_M)
  assert.equal(offers({ style: 'natural', heights: high }).snow, true)
  assert.equal(offers({ style: 'natural', heights: Float32Array.of(20, SNOW_FROM_M - 1) }).snow, false)
  assert.equal(offers({ style: null, heights: high }).snow, false)
  assert.equal(offers({ style: 'model', heights: null }).snow, false)
})

test('a current is offered where a river, a stream or a canal runs', () => {
  for (const [kind, flows] of [[1, true], [2, true], [3, true], [4, false], [5, false], [0, false]]) {
    assert.equal(offers({ style: 'natural', lines: Uint8Array.of(0, kind) }).flow, flows)
  }
  assert.equal(offers({ style: 'natural' }).flow, false)
  assert.equal(offers({ style: null, lines: [1] }).flow, false)
})

test('roads and rail are named and offered as the map has them', () => {
  const only = offers({ classes: [road('path'), road('footway')] }).roads
  assert.deepEqual([say(only.hint), only.groups.length, only.markings, only.tunnels], ['Roads: which are drawn', 1, false, false])
  const both = offers({ classes: [road('primary'), rail('subway')], tunnels: 3 }).roads
  assert.deepEqual([say(both.hint), both.groups.map(g => g.name), both.markings, both.tunnels], ['Roads & rail: which are drawn',['road', 'rail'], true, true])
  assert.equal(offers({ classes: [] }).roads, null)
})

test('nothing is offered that a map does not have', () => {
  const { roads, ...rest } = offers({})
  assert.equal(roads, null)
  assert.ok(Object.values(rest).every(value => value === false))
  assert.equal(offers({ tiles: 4 }).assemble, true)
  assert.equal(offers({ tiles: 4, heights: Float32Array.of(1) }).assemble, false)
  assert.equal(offers({ style: 'natural', heights: Float32Array.of(1) }).relief, false)
  assert.equal(offers({ style: 'model', heights: Float32Array.of(1) }).relief, true)
})

test('road classes have names to read, each of the reader\'s its own', () => {
  for (const name of [...Object.values(ROAD_CLASSES), ...Object.values(RAIL_CLASSES)]) assert.ok(hasWords(`road.${name}`), name)
  assert.deepEqual(['motorway', 'living_street', 'standard_gauge'].map(roadName), ['Motorway', 'Living street', 'Railway'])
})
