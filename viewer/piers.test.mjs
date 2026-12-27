// Tests of viewer/piers.js: node --test "viewer/**/*.test.mjs"
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { PIER_SPAN_M, placeAll } from './piers.js'
import { PIER_SPACING_M } from './segments.js'

const UNIT = 0.1
// a deck along x at `y`, its top `high` metres up
const deck = ({ y = 0, from = 0, to = 200, high = 8, half = 8, light = false, rail = false }) => ({
  points: [{ y: high, b: 0 }, { y: high, b: 0 }], xs: [from, to], ys: [y, y], deckThickness: 1, half, cls: 3, spacing: light ? PIER_SPACING_M.light : PIER_SPACING_M.road ?? 30, rail, bare: [0, 0]
})
// what lies on the ground: [x1, y1, x2, y2, half] in metres
const ribbons = list => () => Float64Array.from(list.flat(), v => v / UNIT)
function piersOf (decks, { roads = [], isWet = null } = {}) {
  const out = []
  placeAll(decks, ribbons(roads), UNIT, () => 0, isWet, (x, y, angle, height, bottom, kind, across) => out.push({ x, y, height, bottom, across }))
  return out.sort((p, q) => p.x - q.x || p.y - q.y)
}

test('a bridge of a roadway and two walks has one row of piers', () => {
  const alone = piersOf([deck({})])
  const three = piersOf([deck({}), deck({ y: 9, half: 1, light: true }), deck({ y: -9, half: 1, light: true })])
  assert.ok(alone.length >= 3)
  assert.equal(three.length, alone.length)
  assert.ok(three.every(p => Math.abs(p.y) < 0.1), JSON.stringify(three))
})

test('the piers of a line go on at their step where its width changes', () => {
  const parts = Array.from({ length: 10 }, (_, k) => deck({ from: 20 * k, to: 20 * k + 20, half: 8 + 0.3 * (k % 2) }))
  assert.deepEqual(piersOf(parts).map(p => Math.round(p.x)), piersOf([deck({})]).map(p => Math.round(p.x)))
})

test('two bridges with a gap between them, and two at other heights, have piers of their own', () => {
  const one = piersOf([deck({})]).length
  assert.equal(piersOf([deck({}), deck({ y: 25 })]).length, 2 * one)
  const over = piersOf([deck({}), deck({ y: 14, high: 16 })])
  assert.ok(over.length > one)
})

test('no pier stands on a road beneath', () => {
  for (let x = 20; x <= 180; x += 8) {
    const road = [x, -60, x, 60, 6]
    for (const p of piersOf([deck({})], { roads: [road] })) assert.ok(Math.abs(p.x - x) >= 6, `a pier at ${p.x}, the road at ${x}`)
  }
  // nor on a lower deck
  for (const p of piersOf([deck({ high: 16 }), { ...deck({}), xs: [100, 100], ys: [-60, 60] }])) assert.ok(p.height < 8 || Math.abs(p.x - 100) >= 8, `a pier at ${p.x}, ${p.y}`)
})

test('over a river the piers stand at the banks, over a wide one at equal parts too', () => {
  const at = (from, to) => piersOf([deck({ to: 700 })], { isWet: x => x > from && x < to }).map(p => p.x)
  // the narrow one is crossed by one span
  assert.ok(at(100, 180).every(x => x <= 101 || x >= 179), at(100, 180).join())
  // a wider one by several of one length, none longer than the longest
  const wet = [100, ...at(100, 280).filter(x => x > 102 && x < 278), 280]
  assert.ok(wet.length > 2)
  const spans = wet.slice(1).map((x, i) => x - wet[i])
  assert.ok(Math.max(...spans) <= PIER_SPAN_M.road + 3, spans.join())
  assert.ok(Math.max(...spans) - Math.min(...spans) < 6, spans.join())
})

test('a path narrower than the rims of a pier has none', () => {
  assert.equal(piersOf([deck({ half: 0.25, light: true })]).length, 0)
})

test('the same piers whatever the order of the decks', () => {
  const decks = [deck({}), deck({ y: 9, half: 1, light: true }), deck({ y: 40, half: 4 })]
  const text = list => JSON.stringify(list.map(p => [p.x, p.y, p.height, p.across].map(v => Math.round(100 * v))))
  assert.equal(text(piersOf(decks)), text(piersOf([...decks].reverse())))
})
