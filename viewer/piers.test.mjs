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
// a track with the step of rails
const track = more => ({ ...deck({ half: 3, rail: true, ...more }), spacing: PIER_SPACING_M.rail })
// what lies on the ground: [x1, y1, x2, y2, half] in metres
const ribbons = list => () => Float64Array.from(list.flat(), v => v / UNIT)
function piersOf (decks, { roads = [], isWet = null, inHouse = null } = {}) {
  const out = []
  placeAll(decks, ribbons(roads), UNIT, () => 0, isWet, (x, y, angle, height, bottom, kind, across) => out.push({ x, y, height, bottom, across, kind }), { inHouse })
  return out.sort((p, q) => p.x - q.x || p.y - q.y || p.bottom - q.bottom)
}
// a ramp or a trench with its lanes `top` metres up, or the tunnel it goes on as
const lanes = ({ y = 0, half = 3.5, top = -6, from = 0, to = 200, tunnel = false, ...more }) => ({ ...deck({ y, half, from, to }), points: [{ y: top, b: 0 }, { y: top, b: 0 }], spacing: tunnel ? -1 : 0, ...more })
const columnsOf = piers => piers.filter(p => p.bottom === 0)
const hanging = piers => piers.filter(p => p.bottom > 0)
const frames = piers => piers.filter(p => p.kind === 2)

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
test('a column on land has a head out to both edges of its deck, a walk and what stands in the water have none', () => {
  const piers = piersOf([deck({ high: 14, half: 5 })])
  const [columns, heads] = [columnsOf(piers), hanging(piers)]
  assert.ok(columns.length >= 3 && heads.length === columns.length)
  heads.forEach((head, k) => {
    // its top is the underside of the deck, and the column ends beneath it
    assert.ok(Math.abs(head.bottom + head.height - 13) < 1e-9 && head.across === 10 && columns[k].across < 10)
    assert.ok(Math.abs(columns[k].height - head.bottom) < 1e-9 && head.x === columns[k].x)
  })
  assert.equal(hanging(piersOf([deck({ high: 14, half: 2, light: true })])).length, 0)
  assert.ok(piersOf([deck({ to: 700, high: 14 })], { isWet: x => x > 100 && x < 380 }).every(p => p.bottom === 0 || p.x <= 101 || p.x >= 379))
})

test('a head leaves room above a roadway and lies under no lower line of its deck', () => {
  // lanes along beneath both edges of the deck: a lower head, then one that ends before them
  for (const high of [8, 6.2, 6, 5.8, 5]) {
    const piers = piersOf([deck({ high })], { roads: [[0, 7, 200, 7, 2.5], [0, -7, 200, -7, 2.5]] })
    assert.ok(columnsOf(piers).length >= 3)
    for (const head of hanging(piers)) assert.ok(head.bottom >= 4.5 - 1e-9 || head.across / 2 <= 4.5, JSON.stringify(head))
    assert.equal(hanging(piers).some(head => head.across === 16), high >= 6)
  }
  // a track beside it a metre lower takes the head no farther than to its own edge
  const [low, high] = [deck({ y: 8, high: 13, half: 3, rail: true }), deck({ high: 14, half: 5.5, rail: true })]
  for (const head of hanging(piersOf([high, low])).filter(p => p.bottom + p.height > 12.5)) assert.ok(head.y + head.across / 2 <= 5 + 1e-9, JSON.stringify(head))
})

test('rails above a street whose very middle is a trench stand on a row of frames over the whole street', () => {
  const rails = deck({ high: 20, half: 3, rail: true, to: 300 })
  const street = { roads: [[0, 13, 300, 13, 3.5], [0, -13, 300, -13, 3.5]] }
  const trench = (more = {}) => [lanes({ y: 4, to: 300, ...more }), lanes({ y: -4, to: 300, ...more })]
  const piers = piersOf([rails, ...trench()], street)
  const row = frames(piers)
  const [columns, beams] = [columnsOf(row), hanging(row)]
  assert.ok(beams.length >= 9 && columns.length === 2 * beams.length && row.length === piers.length, JSON.stringify(piers))
  // right behind the kerbs, on both sides alike, at even steps
  for (const p of columns) assert.ok(Math.abs(Math.abs(p.y) - p.across / 2 - 16.5) < 1.1 && Math.abs(p.y) - p.across / 2 > 16.5, JSON.stringify(p))
  const steps = beams.slice(1).map((p, i) => p.x - beams[i].x)
  assert.ok(steps.every(s => Math.abs(s - 30) < 2.1), steps.join())
  // one beam over both columns, wholly beneath the deck that lies on it
  for (const p of beams) assert.ok(Math.abs(p.bottom + p.height - 19) < 1e-9 && p.across > 2 * 18.4 && p.height > 3 && columns.every(c => Math.abs(c.height - p.bottom) < 1e-9))
  // tracks on either side of the middle, one of them higher, lie on the same beams, the higher one on blocks
  const two = piersOf([deck({ y: -4, high: 20, half: 3, rail: true, to: 300 }), deck({ y: 4, high: 22, half: 3, rail: true, to: 300 }), ...trench()], street)
  assert.equal(hanging(two).filter(p => p.across > 30).length, beams.length)
  assert.ok(hanging(two).filter(p => p.across < 30).every(p => Math.abs(p.bottom - 19) < 1e-9 && Math.abs(p.height - 2) < 1e-9 && p.y > 0))
  // it goes on where the trench does as a tunnel
  const on = [...trench({ to: 150 }), ...trench({ from: 150, tunnel: true })]
  assert.equal(hanging(frames(piersOf([rails, ...on], street))).length, beams.length)
})

test('there is no frame under a road, at a ramp beside a deck, over a short trench, with one carriageway alone or before a house', () => {
  const rails = deck({ high: 20, half: 3, rail: true })
  const both = [[0, 13, 200, 13, 3.5], [0, -13, 200, -13, 3.5]]
  const trench = [lanes({ y: 4 }), lanes({ y: -4 })]
  const none = (decks, more) => assert.equal(frames(piersOf(decks, more)).length, 0)
  assert.ok(frames(piersOf([rails, ...trench], { roads: both })).length > 0)
  none([deck({ high: 20, half: 3 }), ...trench], { roads: both })
  none([rails, lanes({ y: 9, top: 4 })], { roads: both })
  none([rails, ...trench.map(t => ({ ...t, points: [{ y: -0.5 }, { y: -0.5 }] }))], { roads: both })
  none([rails, lanes({ y: 4, to: 50 }), lanes({ y: -4, to: 50 })], { roads: both })
  none([rails, ...trench], { roads: both.slice(1) })
  none([rails, ...trench], { roads: both, inHouse: (x, y) => y > 18 })
  // a tunnel alone, over which columns can stand
  none([rails, lanes({ y: 4, tunnel: true }), lanes({ y: -4, tunnel: true })], { roads: both })
})

test('rails above a street stand as far apart as a road does, on their own ground closer', () => {
  const rails = track({ high: 14, to: 300 })
  const steps = piers => columnsOf(piers).map(p => p.x).slice(1).map((x, i) => Math.round(x - columnsOf(piers)[i].x))
  const street = [[0, 6, 300, 6, 3.5], [0, -6, 300, -6, 3.5]]
  assert.deepEqual(new Set(steps(piersOf([rails], { roads: street }))), new Set([30]))
  // over their own ground, beside a street that does not reach beneath them, above a track or a path, or across a street
  for (const roads of [[], [[0, 10, 300, 10, 3.5]], [[0, 5, 300, 5, 2.4]], [[0, 3.5, 300, 3.5, 1]], [[150, -60, 150, 60, 3.5]]]) assert.ok(steps(piersOf([rails], { roads })).every(s => s === 12 || s === 24), JSON.stringify(roads))
  // the street along half the way
  const half = columnsOf(piersOf([rails], { roads: street.map(([a, y, , , w]) => [a, y, 150, y, w]) }))
  assert.ok(half.filter(p => p.x < 120).length <= 4 && half.filter(p => p.x > 210).length >= 7, JSON.stringify(half.map(p => p.x)))
  // one column missing in the row is looked for a little farther along, and the span passes over a crossing whole
  const crossed = columnsOf(piersOf([rails], { roads: [...street, [130, -60, 130, 60, 3.5], [145, -60, 145, 60, 3.5]] })).map(p => p.x)
  assert.ok(!crossed.some(x => x > 126 && x < 149) && crossed.slice(1).every((x, i) => x - crossed[i] <= 50), JSON.stringify(crossed))
})

test('the piers of tracks side by side above a street stand at the same places', () => {
  const roads = [[0, 10, 300, 10, 3.5], [0, -10, 300, -10, 3.5]]
  const tracks = [track({ y: -3.6, high: 14, to: 300 }), track({ y: 3.6, high: 15.2, from: 8, to: 300 })]
  const columns = columnsOf(piersOf(tracks, { roads: roads.map(([a, y, b, , w]) => [a, 0.9 * y, b, 0.9 * y, w]) }))
  const [one, two] = [columns.filter(p => p.y < 0), columns.filter(p => p.y > 0)]
  assert.ok(one.length > 6 && two.length > 6, JSON.stringify(columns))
  for (const p of two) assert.ok(one.some(q => Math.abs(q.x - p.x) < 1e-6), `alone at ${p.x}`)
})

test('between two carriageways that leave no strip the columns stand on the line between them', () => {
  const rails = deck({ high: 14, half: 5, rail: true })
  const piers = piersOf([rails], { roads: [[0, 3.4, 200, 3.4, 3.5], [0, -3.4, 200, -3.4, 3.5]] })
  const columns = columnsOf(piers)
  assert.ok(columns.length > 3 && columns.every(p => Math.abs(p.y) < 0.01 && p.across === 1.5), JSON.stringify(columns))
  // but not in the middle of one carriageway, nor where a street crosses, nor between two tracks
  assert.equal(piersOf([rails], { roads: [[0, 0, 200, 0, 7]] }).length, 0)
  const crossed = piersOf([rails], { roads: [[0, 3.4, 200, 3.4, 3.5], [0, -3.4, 200, -3.4, 3.5], [100, -60, 100, 60, 6]] })
  assert.ok(crossed.length && crossed.every(p => Math.abs(p.x - 100) >= 6))
  assert.equal(piersOf([deck({ high: 14, half: 3, rail: true })], { roads: [[0, 2.5, 200, 2.5, 2.9], [0, -2.5, 200, -2.5, 2.9]] }).length, 0)
})

test('where a ramp runs along beneath a deck the piers stand a little farther on, and no deck hangs long because of one', () => {
  const high = deck({ high: 14, half: 5 })
  const [first] = piersOf([high])
  // a short one, on which the first of them would stand
  const beside = piersOf([high, lanes({ half: 1.5, top: 4, xs: [first.x, first.x], ys: [-30, 30] })])
  assert.equal(beside.length, piersOf([high]).length)
  assert.equal(Math.abs(beside[0].x - first.x), 4)
  const spans = piers => [0, ...columnsOf(piers).map(p => p.x), 200].map((x, i, all) => (i ? x - all[i - 1] : 0))
  // one as wide as the deck all the way: columns at the edge of its lanes, no more of them than it takes, and no frame
  const over = piersOf([high, lanes({ half: 4.5, top: 4 })])
  assert.ok(columnsOf(over).length && columnsOf(over).length < columnsOf(piersOf([high])).length && Math.max(...spans(over)) <= 60 + 16, JSON.stringify(over))
  for (const p of columnsOf(over)) assert.ok(Math.abs(p.y) >= 4.5 - 0.8 - 0.26, `a column at ${p.y}`)
  assert.ok(hanging(over).every(p => p.across <= 10 && p.kind !== 2))
  // a ramp the file gives the width of the whole street: a pier stands beside the lanes its class has
  const wide = piersOf([high, lanes({ half: 30, y: 9, top: 4, lanes: 4 })])
  assert.ok(columnsOf(wide).length && Math.max(...spans(wide)) <= 60 + 16, JSON.stringify(wide))
  for (const p of columnsOf(wide)) assert.ok(p.y + p.across / 2 < 9 - 4, `a pier in the lanes, at ${p.y}, ${p.across} wide`)
  // its lanes as wide as the street: some of those that stand there without it, no more than it takes
  const before = piersOf([high])
  const kept = columnsOf(piersOf([high, lanes({ half: 30, y: 9, top: 4 })]))
  assert.ok(kept.length && kept.length < columnsOf(before).length)
  for (const p of kept) assert.ok(before.some(q => Math.abs(q.x - p.x) < 1e-6 && Math.abs(q.y - p.y) < 1e-6 && Math.abs(q.across - p.across) < 1e-6))
  // a short bridge from bank to bank goes over it in one span, and a walk may hang
  const short = { ...high, xs: [0, 10, 50, 60], ys: [0, 0, 0, 0], points: [1, 8, 8, 1].map(y => ({ y, b: 0 })) }
  assert.ok(columnsOf(piersOf([short])).length === 1 && piersOf([short, lanes({ half: 30, y: 9, top: 4, lanes: 4 })]).length === 0)
  assert.equal(piersOf([deck({ high: 14, half: 1, light: true }), lanes({ half: 30, y: 9, top: 4, lanes: 4 })]).length, 0)
})

test('where a deck would hang long a pier stands before a crossing sooner than on the island in the middle of it', () => {
  const street = deck({ high: 14, half: 4 })
  const roads = [[90, -50, 90, 50, 3.5], [105, -50, 105, 50, 3.5]]
  const until = house => columnsOf(piersOf([street], { roads, inHouse: x => x > 10 && x < house })).map(p => Math.round(p.x))
  assert.deepEqual(until(75), [84, 120, 150, 180])
  // but where a house takes that place, the island is better than a deck that hangs
  assert.deepEqual(until(85), [96, 120, 150, 180])
})

test('a deck that would hang long gets a column off its middle, but none before a house and none beside another', () => {
  // a street under most of the deck leaves two metres free at one edge
  const wide = deck({ high: 14, half: 5, to: 300 })
  const roads = [[0, 2.5, 300, 2.5, 4]]
  const columns = columnsOf(piersOf([wide], { roads }))
  assert.ok(columns.length >= 4 && columns.every(p => p.y < -2.5), JSON.stringify(columns))
  assert.ok(columns.slice(1).every((p, i) => p.x - columns[i].x >= 15))
  assert.equal(piersOf([wide], { roads, inHouse: (x, y) => y < -6 }).length, 0)
})
