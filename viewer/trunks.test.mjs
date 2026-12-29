// Tests of viewer/trunks.js: node --test "viewer/**/*.test.mjs"
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { withStreets } from './junctions.js'
import { meetingPoints } from './meets.js'
import { segmentStyle } from './segments.js'
import { inRings, pavedRings, standingTrees } from './trunks.js'

const UNIT = 0.1
const codeOf = name => Array.from({ length: 20 }, (_, code) => code).find(code => segmentStyle(1, code).name === name)
const RESIDENTIAL = codeOf('residential')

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
const HALF = segmentStyle(1, RESIDENTIAL).width / 2
const treesAt = (places, back) => ({ featureCount: places.length, partOffsets: places.map((_, f) => f).concat(places.length), vertexOffsets: places.map((_, f) => f).concat(places.length), x: places.map(p => Math.round(p[0] * 10)), y: places.map(p => Math.round(p[1] * 10)), columns: back ? { spans: back } : {} })

test('the surface of a junction is paved up to its rounded corners', () => {
  const layer = linesOf([{ points: [[-60, 0], [0, 0], [60, 0]] }, { points: [[0, 0], [0, -60]] }])
  const paved = inRings(pavedRings(layer, UNIT, withStreets(layer, meetingPoints(layer, UNIT), UNIT), () => true))
  assert.ok(paved(HALF + 0.5, -HALF - 0.5), 'the corner between two arms')
  assert.ok(!paved(30, -30) && !paved(0, HALF + 1))
  // only junctions near a tree are asked for
  assert.equal(pavedRings(layer, UNIT, withStreets(layer, meetingPoints(layer, UNIT), UNIT), () => false).ends.length, 0)
})

test('a tree stands where the file has it, in a street too', () => {
  const { places } = standingTrees(treesAt([[0, 1], [10.5, -2]]), UNIT, [0, 0])
  assert.deepEqual([...places].map(v => +v.toFixed(3)), [0, 1, 10.5, -2])
})

test('a tree keeps its number when it is moved, and wherever the scene has its origin', () => {
  const seedsOf = (places, back, origin = [0, 0]) => [...standingTrees(treesAt(places, back), UNIT, origin).seeds]
  const [here, there] = seedsOf([[0, 1], [7, 7]])
  // the file tells the way back to where it is mapped
  assert.deepEqual(seedsOf([[0, 6], [7, 7]], [[0, -50], []]), [here, there])
  assert.deepEqual(seedsOf([[-100, -199]], null, [1000, 2000]), [here])
})
