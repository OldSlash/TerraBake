// Tests of viewer/vector-tile.js: node --test "viewer/**/*.test.mjs"
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { TileError, readTile } from './vector-tile.js'
import { bytesField, encodeTile, varint } from './tools/encode-tile.mjs'

const SQUARE = [[0, 0], [100, 0], [100, 100], [0, 100]]
const HOLE = [[20, 20], [20, 40], [40, 40], [40, 20]]

test('points, lines and rings with their holes, back as they were written', () => {
  const layers = readTile(encodeTile([
    { name: 'place', features: [{ type: 1, props: { class: 'city', rank: 2 }, parts: [[[7, 9]]] }] },
    { name: 'road', extent: 512, features: [{ type: 2, props: { class: 'minor' }, parts: [[[-64, 3], [10, -8], [4200, 5000]], [[1, 1], [2, 2]]] }] },
    { name: 'water', features: [{ type: 3, props: {}, parts: [SQUARE, HOLE] }] }
  ]), { place: ['class', 'rank'], road: ['class'], water: [] })
  assert.deepEqual(layers.place, { extent: 4096, features: [{ type: 1, props: { class: 'city', rank: 2 }, parts: [[7, 9]] }] })
  // steps back and places outside the square
  assert.deepEqual(layers.road, { extent: 512, features: [{ type: 2, props: { class: 'minor' }, parts: [[-64, 3, 10, -8, 4200, 5000], [1, 1, 2, 2]] }] })
  assert.deepEqual(layers.water.features[0].parts, [SQUARE.flat(), HOLE.flat()])
})

test('every kind of value, text longer than a byte can count, and only what is asked for', () => {
  const long = 'ถนน'.repeat(60)
  const props = { name: long, rank: 300, share: 0.25, below: -7, open: true, more: 'x' }
  const [feature] = readTile(encodeTile([{ name: 'a', features: [{ type: 1, props, parts: [[[0, 0]]] }] }]), { a: ['name', 'rank', 'share', 'below', 'open'] }).a.features
  const { more, ...asked } = props
  assert.deepEqual(feature.props, asked)
})

test('layers not asked for are passed over, and an empty tile holds none', () => {
  const bytes = encodeTile([{ name: 'poi', features: [{ type: 1, props: {}, parts: [[[1, 1]]] }] }, { name: 'water', features: [] }])
  assert.deepEqual(readTile(bytes, { water: [] }), { water: { extent: 4096, features: [] } })
  assert.deepEqual(readTile(new Uint8Array(0), { water: [] }), {})
})

test('a tile read out of the middle of a larger buffer', () => {
  const tile = encodeTile([{ name: 'a', features: [{ type: 1, props: { share: 1.5 }, parts: [[[3, 4]]] }] }])
  const large = new Uint8Array(tile.length + 20).fill(255)
  large.set(tile, 7)
  assert.equal(readTile(large.subarray(7, 7 + tile.length), { a: ['share'] }).a.features[0].props.share, 1.5)
})

test('a tile cut off or pointing outside itself is refused as a whole', () => {
  const tile = encodeTile([{ name: 'water', features: [{ type: 3, props: { class: 'lake' }, parts: [SQUARE] }] }])
  for (let end = 1; end < tile.length; end++) assert.throws(() => readTile(tile.subarray(0, end), { water: ['class'] }), TileError, `${end} bytes`)
  // an attribute the layer has no name for; a line that goes on from nowhere; a layer longer than the tile
  const layer = feature => Uint8Array.from(bytesField(3, [...bytesField(1, [97]), ...bytesField(2, feature)]))
  assert.throws(() => readTile(layer(bytesField(2, [5, 5])), { a: [] }), TileError)
  assert.throws(() => readTile(layer(bytesField(4, [10, 2, 2])), { a: [] }), TileError)
  assert.throws(() => readTile(Uint8Array.from([26, ...varint(1000), 1]), { a: [] }), TileError)
  // a page of a server in the place of a tile
  assert.throws(() => readTile(new TextEncoder().encode('<!doctype html><title>Not found</title>'), { a: [] }), TileError)
})
