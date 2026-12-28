// Tests of viewer/trunks.js: node --test "viewer/**/*.test.mjs"
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { withStreets } from './junctions.js'
import { meetingPoints } from './meets.js'
import { segmentStyle } from './segments.js'
import { TRUNK, inRings, pavedRings, standingTrees, waysOf } from './trunks.js'

const UNIT = 0.1
const codeOf = name => Array.from({ length: 20 }, (_, code) => code).find(code => segmentStyle(1, code).name === name)
const [RESIDENTIAL, FOOTWAY, PATH] = ['residential', 'footway', 'path'].map(codeOf)
const [BRIDGE, TUNNEL] = [1, 2]
const NONE = { ends: new Uint32Array(0), points: new Float64Array(0) }

// lines of points in metres: { points, code, kind, spans, high (metres) }
function linesOf (lines) {
  const layer = { featureCount: lines.length, kind: [], block: [], roles: [], partOffsets: [0], vertexOffsets: [0], x: [], y: [], columns: { class: [], subclass: [], spans: [], zs: [], oneway: [] } }
  for (const { points, code = RESIDENTIAL, kind = 1, spans = [], high = 0 } of lines) {
    layer.kind.push(kind)
    layer.block.push(0)
    layer.roles.push(0)
    for (const [x, y] of points) { layer.x.push(Math.round(x * 10)); layer.y.push(Math.round(y * 10)) }
    layer.vertexOffsets.push(layer.x.length)
    layer.partOffsets.push(layer.vertexOffsets.length - 1)
    layer.columns.class.push(code)
    layer.columns.subclass.push(0)
    layer.columns.spans.push(spans)
    layer.columns.zs.push(high ? points.map(() => high * 10) : [])
    layer.columns.oneway.push(false)
  }
  return layer
}
const treesAt = places => ({ featureCount: places.length, partOffsets: places.map((_, f) => f).concat(places.length), vertexOffsets: places.map((_, f) => f).concat(places.length), x: places.map(p => Math.round(p[0] * 10)), y: places.map(p => Math.round(p[1] * 10)) })
// where trees mapped at some places stand beside some lines: [x, y] each
function stand (places, lines, { taken, rings = NONE, origin = [0, 0] } = {}) {
  const { places: at } = standingTrees(treesAt(places), UNIT, origin, { ways: waysOf(linesOf(lines), UNIT), rings, taken })
  return Array.from({ length: at.length / 2 }, (_, n) => [Math.round(10 * at[2 * n]) / 10, Math.round(10 * at[2 * n + 1]) / 10])
}
const HALF = segmentStyle(1, RESIDENTIAL).width / 2
const street = { points: [[-100, 0], [100, 0]] }

test('a tree mapped in a roadway stands at its nearer edge, one beside it where it is mapped, though its crown hangs over', () => {
  const beside = HALF + TRUNK.half + 0.1
  const [north, south, close, far] = stand([[0, 1], [10, -2], [20, HALF + 0.5], [30, 40]], [street])
  assert.deepEqual(north, [0, beside])
  assert.deepEqual(south, [10, -beside])
  assert.deepEqual(close, [20, HALF + 0.5])
  assert.deepEqual(far, [30, 40])
})

test('no trunk stands on a walk, a trail or on rails either', () => {
  for (const line of [{ code: FOOTWAY }, { code: PATH }, { kind: 2, code: 1 }]) {
    const [[x, y]] = stand([[0, 0.2]], [{ ...street, ...line }])
    const { width } = segmentStyle(line.kind ?? 1, line.code)
    assert.equal(x, 0)
    assert.ok(y >= width / 2 + TRUNK.half && y < width / 2 + 2, `${JSON.stringify(line)}: ${y}`)
  }
})

test('a planted island beside a turn keeps its trees, and the lane beside it has none', () => {
  // a triangle of three lanes with room for trees in its middle
  const lanes = [[[0, 0], [60, 0]], [[60, 0], [30, 50]], [[30, 50], [0, 0]]].map(points => ({ points }))
  const island = [[30, 15], [25, 12], [35, 20]]
  assert.deepEqual(stand(island, lanes), island)
  const [[x, y]] = stand([[30, 1]], lanes)
  assert.deepEqual([x, y], [30, HALF + TRUNK.half + 0.1], 'it goes to the side it is nearer to, onto the island')
})

test('a trunk between the arms of a junction goes beside the whole surface', () => {
  const lines = [{ points: [[-60, 0], [0, 0], [60, 0]] }, { points: [[0, 0], [0, -60]] }]
  const layer = linesOf(lines)
  const rings = pavedRings(layer, UNIT, withStreets(layer, meetingPoints(layer, UNIT), UNIT), () => true)
  const paved = inRings(rings)
  const corner = [HALF + 0.5, -HALF - 0.5]
  assert.ok(paved(...corner), 'the rounded corner between two arms is paved')
  assert.deepEqual(stand([corner], lines), [corner], 'the ribbons alone do not say so')
  const [[x, y]] = stand([corner], lines, { rings })
  assert.ok(!paved(x, y) && Math.hypot(x - corner[0], y - corner[1]) < TRUNK.beside, `${x} ${y}`)
  // only junctions near a tree are asked for
  assert.equal(pavedRings(layer, UNIT, withStreets(layer, meetingPoints(layer, UNIT), UNIT), () => false).ends.length, 0)
})

test('what runs on another level takes no tree: a tunnel, or a deck high above', () => {
  const span = kind => ({ ...street, spans: [kind, 1, 0, 1] })
  assert.deepEqual(stand([[0, 1]], [span(TUNNEL)]), [[0, 1]])
  assert.deepEqual(stand([[0, 1]], [{ ...span(BRIDGE), high: 12 }]), [[0, 1]])
  assert.notDeepEqual(stand([[0, 1]], [{ ...span(BRIDGE), high: 4 }]), [[0, 1]], 'its crown would stand in a low one')
})

test('a tree goes round a house and is left out where there is no room', () => {
  const taken = (u, v) => v * UNIT > HALF
  const [[, y]] = stand([[0, 1]], [street], { taken })
  assert.equal(y, -(HALF + TRUNK.half + 0.1), 'the other side is free')
  assert.deepEqual(stand([[0, 1]], [street], { taken: () => true }), [])
  assert.deepEqual(stand([[0, 0]], [{ points: [[-100, -3], [100, -3]] }, { points: [[-100, 3], [100, 3]] }, { points: [[-100, 9], [100, 9]] }, { points: [[-100, -9], [100, -9]] }]), [], 'nor does it go farther than so far')
})

test('between a kerb and a walk close beside it a trunk stands at the edge of the walk, never at that of the roadway', () => {
  const walk = segmentStyle(1, FOOTWAY).width / 2
  const at = HALF + 0.7 + walk
  const taken = (u, v) => v * UNIT > at + walk || v < 0
  const [[, y]] = stand([[0, 1]], [street, { points: [[-100, at], [100, at]], code: FOOTWAY }], { taken })
  assert.ok(y >= HALF + TRUNK.half && y < at - walk, `${y}`)
  // as little between two roadways is no room
  assert.deepEqual(stand([[0, 1]], [street, { points: [[-100, 2 * HALF + 0.7], [100, 2 * HALF + 0.7]] }], { taken: (u, v) => v * UNIT > 3 * HALF || v < 0 }), [])
})

test('the trees are the same whatever the order of the lines, and where a line is cut', () => {
  const lines = [street, { points: [[3, -50], [3, 60]] }, { points: [[-40, 8], [40, 5]], code: FOOTWAY }]
  const places = Array.from({ length: 200 }, (_, k) => [(k * 37 % 700) / 10 - 35, (k * 53 % 300) / 10 - 15])
  const whole = stand(places, lines)
  assert.deepEqual(stand(places, [...lines].reverse()), whole)
  const cut = [{ points: [[-100, 0], [-7, 0]] }, { points: [[-7, 0], [100, 0]] }, ...lines.slice(1)]
  assert.deepEqual(stand(places, cut), whole)
  assert.ok(whole.length > 150)
})

test('a tree keeps its number when it is moved, and wherever the scene has its origin', () => {
  const seedsOf = (places, lines, origin) => [...standingTrees(treesAt(places), UNIT, origin, { ways: waysOf(linesOf(lines), UNIT), rings: NONE }).seeds]
  const [here] = seedsOf([[0, 1]], [], [0, 0])
  assert.deepEqual(seedsOf([[0, 1]], [street], [0, 0]), [here])
  assert.deepEqual(seedsOf([[-100, -199]], [], [1000, 2000]), [here])
})
