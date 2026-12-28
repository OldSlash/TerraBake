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
function piersOf (decks, { roads = [], isWet = null, inHouse = null } = {}) {
  const out = []
  placeAll(decks, ribbons(roads), UNIT, () => 0, isWet, (x, y, angle, height, bottom, kind, across) => out.push({ x, y, height, bottom, across }), { inHouse })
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

test('no pier stands in a house beneath, nor touches its wall with a corner', () => {
  for (let x = 20; x <= 60; x += 0.25) {
    // a house across the whole deck
    const inHouse = px => px > x && px < x + 12
    for (const p of piersOf([deck({})], { inHouse })) assert.ok(p.x + 0.75 <= x + 1e-9 || p.x - 0.75 >= x + 12 - 1e-9, `a pier at ${p.x}, the house from ${x}`)
  }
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
test('where a ramp runs along beneath a deck the piers stand a little farther on, or a frame over it', () => {
  const under = (half, y = 0, from = 0, to = 200) => ({ ...deck({ half, high: 0, y, from, to }), points: [{ y: 4, b: 0 }, { y: 4, b: 0 }], spacing: 0 })
  const high = deck({ high: 14, half: 5 })
  const [first] = piersOf([high])
  // a short one, on which the first of them would stand
  const beside = piersOf([high, { ...under(1.5), xs: [first.x, first.x], ys: [-30, 30] }])
  assert.equal(beside.length, piersOf([high]).length)
  assert.equal(Math.abs(beside[0].x - first.x), 4)
  // one as wide as the deck all the way: every other place has two columns beside it and a beam on them
  const frames = piersOf([high, under(6)])
  const columns = frames.filter(p => p.bottom === 0)
  const beams = frames.filter(p => p.bottom > 0)
  assert.ok(beams.length >= 2 && columns.length === 2 * beams.length, JSON.stringify(frames))
  for (const p of columns) assert.ok(Math.abs(p.y) - p.across / 2 > 6, `a column at ${p.y}`)
  // room for what passes below, and the beam reaches from one column to the other
  for (const p of beams) assert.ok(p.bottom > 8 && p.across >= 12 + 2 * 1.5, JSON.stringify(p))
  // with a row of houses along one side there is a column on the other alone, and the beam goes on to the edge of the deck
  const half = []
  placeAll([high, under(6)], ribbons([]), UNIT, () => 0, null, (x, y, angle, height, bottom, kind, across) => half.push({ y, bottom, across }), { inHouse: (x, y) => y > 6 })
  assert.ok(half.length >= 4 && half.filter(p => p.bottom === 0).length === half.length / 2)
  for (const p of half) assert.ok(p.bottom ? Math.abs(p.y + p.across / 2 - 5) < 1e-6 : p.y + p.across / 2 < -6, JSON.stringify(p))
  // none over a street on the ground, where the deck goes on as it did
  assert.ok(piersOf([high], { roads: [[0, 0, 200, 0, 6]] }).length === 0)
  // nor where the deck lies so low that nobody passes beneath a beam
  assert.ok(piersOf([deck({ high: 7, half: 5 }), under(6)]).every(p => p.bottom === 0))
})

test('no road hangs long because the ramp beneath is as wide as a street: a pier stands beside its lanes, or where it would without it', () => {
  const high = deck({ high: 14, half: 5 })
  // a ramp the file gives the width of the whole street, so that no frame reaches over it
  const ramp = more => ({ ...deck({ half: 30, high: 0, y: 9 }), points: [{ y: 4, b: 0 }, { y: 4, b: 0 }], spacing: 0, ...more })
  const before = piersOf([high])
  const spans = piers => [0, ...piers.map(p => p.x), 200].map((x, i, all) => (i ? x - all[i - 1] : 0))
  const beside = piersOf([high, ramp({ lanes: 4 })])
  assert.ok(beside.length && beside.length < before.length && Math.max(...spans(beside)) <= 60 + 8, JSON.stringify(beside))
  for (const p of beside) assert.ok(p.y + p.across / 2 < 9 - 4, `a pier in the lanes, at ${p.y}, ${p.across} wide`)
  // its lanes as wide as the street: some of those that stand there without it, no more than it takes
  const kept = piersOf([high, ramp({})])
  assert.ok(kept.length && kept.length < before.length && Math.max(...spans(kept)) <= 60 + 8, JSON.stringify(kept))
  for (const p of kept) assert.ok(before.some(q => Math.abs(q.x - p.x) < 1e-6 && Math.abs(q.y - p.y) < 1e-6 && Math.abs(q.across - p.across) < 1e-6))
  // a short bridge from bank to bank goes over it in one span, and a walk may hang
  const short = { ...high, xs: [0, 10, 50, 60], ys: [0, 0, 0, 0], points: [1, 8, 8, 1].map(y => ({ y, b: 0 })) }
  assert.ok(piersOf([short]).length === 1 && piersOf([short, ramp({ lanes: 4 })]).length === 0)
  assert.equal(piersOf([deck({ high: 14, half: 1, light: true }), ramp({ lanes: 4 })]).length, 0)
})
