// Tests of viewer/arches.js, through piers.js: node --test "viewer/**/*.test.mjs"
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { placeAll } from './piers.js'
import { newBuffer, pack } from './segments.js'

const [ARCH, BEAM, SUSPENSION, MASONRY, STEEL] = [1, 3, 5, 7, 8]
// a deck along x, its top `high` metres up
const deck = ({ y = 0, from = 0, to = 200, high = 10, half = 5, structure = ARCH, spacing = 30 }) => ({
  points: [{ y: high, b: 0 }, { y: high, b: 0 }], xs: [from, to], ys: [y, y], deckThickness: 1.5, half, cls: 3, spacing, rail: false, bare: [0, 0], structure, tone: [1, 2, 3]
})
function built (decks, { supports = [], isWet = null, inHouse = null } = {}) {
  const buffer = newBuffer()
  const piers = []
  placeAll(decks, () => new Float64Array(0), 0.1, () => 0, isWet, (x, y, angle, height) => piers.push({ x, y, height }), { supports, inHouse, buffer })
  const { positions, triangles } = pack(buffer)
  const corners = Array.from({ length: positions.length / 3 }, (_, k) => [positions[3 * k], positions[3 * k + 1], -positions[3 * k + 2]])
  // where the body stands on the ground, as stretches along x
  const feet = [...new Set(corners.filter(p => p[1] < 0).map(p => Math.round(p[0])))].sort((a, b) => a - b)
  return { corners, triangles, feet: feet.filter((x, i) => !i || x - feet[i - 1] > 6), piers }
}

test('a bridge the data say nothing of has no body, and piers as before', () => {
  const { triangles, piers } = built([deck({ structure: 0 })])
  assert.equal(triangles, 0)
  assert.ok(piers.length > 4)
})

test('a low arch bridge is one body with a row of arches and no piers beside', () => {
  const { corners, feet, piers } = built([deck({}), deck({ y: 6, half: 1 }), deck({ y: -6, half: 1 })])
  assert.equal(piers.length, 0)
  assert.ok(feet.length >= 8 && feet.length <= 12, feet.join())
  // as wide as the whole deck, and beneath it
  assert.ok(corners.every(([, h, y]) => h <= 8.51 && Math.abs(y) <= 7.01))
  assert.ok(corners.some(([, , y]) => Math.abs(y) > 6.9))
})

test('the arches stand on the mapped supports, however the gaps between them are', () => {
  const at = [40, 80, 120, 160]
  const { feet } = built([deck({ high: 12 })], { supports: at.map(x => [x, 1, 4]) })
  assert.ok(at.every(x => feet.some(f => Math.abs(f - x) < 5)), feet.join())
  assert.ok(feet.length <= at.length + 2, feet.join())
})

test('old stone has short arches at any height, a high bridge crosses the river from bank to bank', () => {
  const stone = built([deck({ high: 40, structure: MASONRY })]).feet
  assert.ok(stone.length >= 7, stone.join())
  const iron = built([deck({ high: 40 })], { isWet: x => x > 60 && x < 140 })
  assert.ok(iron.corners.every(([x, h]) => h > -0.5 || x < 63 || x > 137), 'a pier in the river')
})

test('no arch opens below the water, not even at the lower end of a deck that climbs', () => {
  for (const structure of [ARCH, STEEL]) {
    const slope = { ...deck({ to: 120, structure }), points: [{ y: 4, b: 0 }, { y: 14, b: 0 }] }
    const { corners } = built([slope], { isWet: () => true })
    // the feet of the piers alone lie deeper, a metre
    assert.ok(corners.length && corners.every(([, h]) => h > -1e-3 || h < -0.99), String(Math.min(...corners.map(p => p[1]).filter(h => h > -0.99))))
  }
  assert.equal(built([deck({ high: 2.8 })], { isWet: () => true }).triangles, 0, 'an arch without room')
})

test('arches of steel are longer than those of stone, on ribs, and a high one over wide water is of steel', () => {
  const [plain, steel] = [ARCH, STEEL].map(structure => built([deck({ structure })]).feet)
  assert.ok(steel.length < 0.7 * plain.length, `${steel.length} ${plain.length}`)
  const isWet = x => x > 20 && x < 580
  const [high, stone] = [ARCH, MASONRY].map(structure => built([deck({ to: 600, high: 30, structure })], { isWet }).feet)
  assert.ok(high.length < 0.5 * stone.length, `${high.length} ${stone.length}`)
})

test('a bridge with a second storey is of steel, whichever of its ways is followed', () => {
  const upper = deck({ high: 17, half: 3, structure: 0 })
  const count = halves => built([deck({ y: -9, half: halves[0] }), deck({ half: 4 }), deck({ y: 9, half: halves[1] }), upper]).feet.length
  const alone = built([deck({ y: -9 }), deck({ half: 4 }), deck({ y: 9 })]).feet.length
  assert.ok(count([5, 5]) < 0.7 * alone && count([5, 7]) < 0.7 * alone && count([3, 3]) < 0.7 * alone, `${alone} ${count([5, 5])} ${count([5, 7])} ${count([3, 3])}`)
})

test('an upper storey stands on the lower deck', () => {
  const { corners } = built([deck({ high: 10, structure: BEAM }), deck({ high: 17, half: 3 })])
  assert.ok(corners.length > 0 && corners.every(([, h]) => h > 9.9))
})

test('plain decks: piers at the mapped supports alone, none in the river under cables, fewer where a beam is high', () => {
  const mapped = built([deck({ structure: 0 })], { supports: [[50, 0, 4], [100, 0, 4], [150, 0, 4]] }).piers.map(p => Math.round(p.x)).sort((a, b) => a - b)
  assert.equal(mapped.length, 3, mapped.join())
  const cables = built([deck({ to: 400, structure: SUSPENSION, high: 20 })], { isWet: x => x > 50 && x < 350 }).piers
  assert.ok(cables.length && cables.every(p => p.x <= 50 || p.x >= 350))
  assert.ok(built([deck({ structure: BEAM, high: 40 })]).piers.length < built([deck({ structure: BEAM })]).piers.length)
})

test('no pier stands in a house', () => {
  const inHouse = x => x > 50 && x < 100
  assert.ok(built([deck({ structure: 0 })], { inHouse }).piers.every(p => !inHouse(p.x)))
})
