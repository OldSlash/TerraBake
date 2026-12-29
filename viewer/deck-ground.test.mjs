// Tests of viewer/deck-ground.js: node --test "viewer/**/*.test.mjs"
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { FAR_M, deckGround } from './deck-ground.js'
import { meetingPoints } from './meets.js'
import { segmentStyle } from './segments.js'

const UNIT = 0.1
const [RESIDENTIAL, FOOTWAY] = ['residential', 'footway'].map(name => Array.from({ length: 20 }, (_, code) => code).find(code => segmentStyle(1, code).name === name))

// lines of points [x, y, z] in metres, with a bridge from the first to the last vertex off the ground
function layerOf (lines) {
  const layer = { featureCount: lines.length, kind: [], partOffsets: [0], vertexOffsets: [0], x: [], y: [], columns: { class: [], spans: [], zs: [], oneway: [] } }
  for (const { points, code = RESIDENTIAL, kind = 1 } of lines) {
    layer.kind.push(kind)
    for (const [x, y] of points) { layer.x.push(Math.round(x * 10)); layer.y.push(Math.round(y * 10)) }
    layer.vertexOffsets.push(layer.x.length)
    layer.partOffsets.push(layer.vertexOffsets.length - 1)
    const high = points.flatMap((p, i) => (p[2] ? [i] : []))
    layer.columns.class.push(code)
    layer.columns.spans.push(high.length ? [1, 0, high[0], high.at(-1)] : [])
    layer.columns.zs.push(high.length ? points.map(p => Math.round((p[2] ?? 0) * 10)) : [])
    layer.columns.oneway.push(false)
  }
  return layer
}
const groundOf = land => ({ surfaceAt: land, anchorAt: land })
// how high the surface of a deck lies at a vertex, [feature, vertex]
function heights (lines, land) {
  const layer = layerOf(lines)
  const { vertices, bases } = deckGround(layer, UNIT, groundOf(land), meetingPoints(layer, UNIT))
  assert.deepEqual([...vertices], [...vertices].sort((a, b) => a - b))
  const known = new Map([...vertices].map((v, k) => [v, bases[k]]))
  return (f, v) => { const at = layer.vertexOffsets[f] + v; return known.has(at) ? known.get(at) + lines[f].points[v][2] : null }
}
// streets at 10 m on both sides of a cut 80 m wide whose floor lies at 0
const cut = (depth = 10) => x => (Math.abs(x) < 40 ? 10 - depth : 10)
const over = { points: [[-100, 0], [-60, 0], [-40, 0, 1.6], [0, 0, 6.5], [40, 0, 1.6], [60, 0], [100, 0]] }
const beneath = { points: [[0, -300], [0, -100], [0, 100], [0, 300]] }

test('a bridge over a cut the land has lies as level as its streets', () => {
  const at = heights([over, beneath], cut())
  // (at the rim a decimetre over the land)
  for (const v of [2, 3, 4]) assert.ok(Math.abs(at(0, v) - 10) < 0.11, `${at(0, v)}`)
})

test('where the cut is not deep enough it climbs as far as what runs beneath needs, and no farther', () => {
  // 4 m deep: 5 m of room over the road beneath
  const at = heights([over, beneath], cut(4))
  assert.ok(Math.abs(at(0, 3) - 12.5) < 0.05, `${at(0, 3)}`) // 6.5 m less 4
  const rail = heights([over, { ...beneath, kind: 2, code: 1 }], cut(7))
  assert.ok(Math.abs(rail(0, 3) - 10) < 0.05, `${rail(0, 3)}`)
  const shallow = heights([{ points: over.points.map(([x, y, z]) => [x, y, z && 3]) }, beneath], cut(3))
  assert.ok(Math.abs(shallow(0, 3) - 12) < 0.05, `${shallow(0, 3)}`) // the floor at 7 and 5 m of room
})

test('on level land, over a dip under a small part of it, and with a cut end the bridge stays as the file has it', () => {
  assert.equal(heights([over, beneath], () => 10)(0, 3), null)
  assert.equal(heights([over, beneath], x => (Math.abs(x) < 10 ? 0 : 10))(0, 3), null)
  const layer = layerOf([{ points: over.points.slice(0, 5) }])
  layer.cutEnd = [1]
  layer.cutStart = [0]
  assert.equal(deckGround(layer, UNIT, groundOf(cut()), meetingPoints(layer, UNIT)).vertices.length, 0)
  const long = { points: [[-FAR_M, 0], [-FAR_M / 2 - 10, 0, 6], [FAR_M / 2 + 10, 0, 6], [FAR_M, 0]] }
  assert.equal(heights([long], x => (Math.abs(x) < FAR_M / 2 ? 0 : 10))(0, 1), null)
})

test('the pieces of a crossing have one ground, whatever lies beneath their own ends', () => {
  // two streets that cross in the middle of the bridge, each in two pieces, and a walk from the one to the other
  const arm = (x, y) => ({ points: [[2.5 * x, 2.5 * y], [1.5 * x, 1.5 * y], [x, y, 1.6], [x / 4, y / 4, 3], [0, 0, 3]] })
  const walk = { points: [[10, 0, 3], [10, 10, 3], [0, 10, 3]], code: FOOTWAY }
  const at = heights([arm(40, 0), arm(-40, 0), arm(0, 40), arm(0, -40), walk], (x, y) => (Math.hypot(x, y) < 41 ? 0 : 10))
  const all = [at(0, 4), at(1, 4), at(2, 4), at(3, 4), at(0, 3), at(4, 0), at(4, 1), at(4, 2)]
  assert.ok(Math.max(...all) - Math.min(...all) < 0.1 && Math.abs(all[0] - 10) < 0.1, all.join(' '))
})

test('a raised line that crosses the edge by which a bridge comes down is no part of that bridge', () => {
  // it lies at the height of the edge there, 0.8 m, so that the two meet in the middle of both
  const aside = { points: [[50, -60], [50, -20, 0.8], [50, 20, 0.8], [50, 60]] }
  const alone = heights([over, beneath], cut())
  const at = heights([over, beneath, aside], cut())
  for (const v of [2, 3, 4]) assert.ok(Math.abs(at(0, v) - alone(0, v)) < 1e-6, `${at(0, v)}`)
})
