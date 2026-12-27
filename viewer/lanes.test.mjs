// Tests of viewer/lanes.js: node --test "viewer/**/*.test.mjs"
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { LANE_M, Lanes, NO_LANE, laneAt, runsOf } from './lanes.js'
import { Joints, STATED } from './joints.js'
import { withStreets } from './junctions.js'
import { meetingPoints } from './meets.js'
import { widthsOf } from './roads.js'
import { segmentPart, segmentStyle } from './segments.js'

const lined = (s, runs) => runs.some(run => s >= run.from && s <= run.to && run.middle !== null && Math.abs(laneAt(s, run.middle) - 0.5) < LANE_M.dash / LANE_M.period / 2)
// the dashes along a road, [from, to], found by looking every 5 cm
function dashesOf (runs, long) {
  const out = []
  for (let k = 0; k <= long * 20; k++) {
    const s = k / 20
    if (!lined(s, runs)) continue
    if (out.length && s - out.at(-1)[1] < 0.06) out.at(-1)[1] = s
    else out.push([s, s])
  }
  return out
}

test('no dash is cut at an opening, whatever the way between two of them', () => {
  for (let way = LANE_M.least; way < 60; way += 0.7) {
    const gaps = [[0, 7], [7 + way, 20 + way], [20 + way + way / 2 + 11, 90 + 2 * way]]
    const long = gaps[2][1] + 33
    for (const [from, to] of dashesOf(runsOf(gaps, long), long)) {
      // but at the end of the road itself, where another goes on with the other half
      if (to < long - 0.1) assert.ok(to - from > LANE_M.dash - 0.25, `${way.toFixed(1)}: ${from} to ${to}`)
    }
  }
})

test('over the short way between two carriageways runs no line, over a long one it does', () => {
  assert.deepEqual(runsOf([[0, 8], [20, 32]], 32), [{ from: 8, to: 20, middle: null }])
  const [run] = runsOf([[0, 8], [48, 60]], 60)
  assert.equal(run.from, 8)
  assert.equal(run.to, 48)
  assert.notEqual(run.middle, null)
  // a road without a junction is counted from its beginning, with half a gap there
  assert.deepEqual(runsOf([], 100), [{ from: 0, to: 100, middle: LANE_M.period / 2 }])
})

test('the openings in a road are those of the surfaces it runs through, also where it has no vertex', () => {
  const PRIMARY = Array.from({ length: 20 }, (_, code) => code).find(code => segmentStyle(1, code).name === 'primary')
  const lines = [[[0, 0], [200, 0]], [[60, 0], [60, 50]], [[140, 0], [140, -50]]]
  const layer = { featureCount: 3, kind: [1, 1, 1], block: [0, 0, 0], roles: [0, 0, 0], partOffsets: [0, 1, 2, 3], vertexOffsets: [0, 2, 4, 6], x: lines.flat().map(p => 10 * p[0]), y: lines.flat().map(p => 10 * p[1]), columns: { class: [PRIMARY, PRIMARY, PRIMARY], subclass: [0, 0, 0], spans: [[], [], []], zs: [[], [], []], oneway: [false, false, false] } }
  const table = withStreets(layer, meetingPoints(layer, 0.1), 0.1)
  const lanes = new Lanes(layer, 0.1, table, STATED)
  const gaps = lanes.gaps(0)
  assert.equal(gaps.length, 2)
  gaps.forEach(([from, to], i) => {
    const at = [60, 140][i]
    assert.ok(from < at - 7 && from > at - 25 && to > at + 7 && to < at + 25, `${from} to ${to}`)
  })
  assert.equal(lanes.gaps(1).length, 1)
  assert.equal(lanes.gaps(1)[0][0], 0)
})

test('every triangle of a road tells one way of counting its dashes, and no place is lost where that changes', () => {
  const PRIMARY = Array.from({ length: 20 }, (_, code) => code).find(code => segmentStyle(1, code).name === 'primary')
  // a road that bends where another comes in
  const lines = [[[0, 0], [60, 0], [120, 30]], [[60, 0], [60, -50]]]
  const layer = { featureCount: 2, kind: [1, 1], block: [0, 0], roles: [0, 0], partOffsets: [0, 1, 2], vertexOffsets: [0, 3, 5], x: lines.flat().map(p => 10 * p[0]), y: lines.flat().map(p => 10 * p[1]), columns: { class: [PRIMARY, PRIMARY], subclass: [0, 0], spans: [[], []], zs: [[], []], oneway: [false, false] } }
  const table = withStreets(layer, meetingPoints(layer, 0.1), 0.1)
  const looks = [STATED[0], STATED[0], STATED[0]]
  const lay = lined => segmentPart(layer, [0, 1], 0.1, { only: 'lying', joints: new Joints(layer, 0.1, table, looks, { only: 'lying' }), kind: () => 1, faceKind: 2, lined, widths: widthsOf({ natural: (_, half) => half, model: style => style.width, layer, unit: 0.1 }) }).ground
  const [with_, without] = [lay(() => true), lay(() => false)]
  const codes = new Set()
  const areaAt = ({ index, positions: p }, t) => { const [a, b, c] = [0, 1, 2].map(k => 3 * index[t + k]); return Math.abs((p[b] - p[a]) * (p[c + 2] - p[a + 2]) - (p[c] - p[a]) * (p[b + 2] - p[a + 2])) / 2 }
  for (let t = 0; t < with_.index.length; t += 3) {
    // between two points in one place
    if (areaAt(with_, t) < 1e-6) continue
    const own = [0, 1, 2].map(k => with_.colours[3 * with_.index[t + k] + 2])
    // the first and the last corner, one of which the graphics card takes
    if (own[0] !== NO_LANE && own[2] !== NO_LANE) codes.add(own[0])
    assert.equal(own[0] === NO_LANE, own[2] === NO_LANE, `${own}`)
  }
  assert.ok(codes.size > 1)
  const area = part => Array.from({ length: part.index.length / 3 }, (_, t) => areaAt(part, 3 * t)).reduce((a, b) => a + b, 0)
  assert.ok(Math.abs(area(with_) - area(without)) < 0.01, `${area(with_)} ${area(without)}`)
})
