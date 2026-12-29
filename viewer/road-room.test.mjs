// Tests of viewer/road-room.js: node --test "viewer/**/*.test.mjs"
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { apart, asMapped, drawnRoads } from './road-room.js'
import { CORRECTED } from './reader.js'
import { drawnOfPieces } from './road-room.js'
import { KERB_M, PARAPET_M, SUNK_M, edgeStates, segmentGeometry } from './segments.js'

const UNIT = 0.1
const [BRIDGE, WIDTH, STRUCTURE] = [1, 4, 7]
const [TRUNK, FOOTWAY] = [2, 11] // codes of the class table in reader.js

const { beside: BESIDE, width: CORRECT, shift: SHIFT, east: EAST, north: NORTH } = CORRECTED

// lines of points in metres, 6.5 m up: { points, code, kind, width, high, bridge, structure, more: the spans of the corrections }
function layerOf (lines) {
  const layer = { featureCount: lines.length, kind: [], block: [], roles: [], partOffsets: [0], vertexOffsets: [0], x: [], y: [], columns: { class: [], subclass: [], spans: [], zs: [], oneway: [] } }
  for (const { points, code = TRUNK, kind = 1, width = 0, high = 65, bridge = true, structure = 0, more = [] } of lines) {
    const last = points.length - 1
    layer.kind.push(kind)
    layer.block.push(0)
    layer.roles.push(0)
    for (const [x, y] of points) { layer.x.push(10 * x); layer.y.push(10 * y) }
    layer.vertexOffsets.push(layer.x.length)
    layer.partOffsets.push(layer.vertexOffsets.length - 1)
    layer.columns.class.push(code)
    layer.columns.subclass.push(0)
    layer.columns.spans.push([...(bridge ? [BRIDGE, 1, 0, last] : []), ...(width ? [WIDTH, width * 10, 0, last] : []), ...(structure ? [STRUCTURE, structure, 0, last] : []), ...more.flat()])
    layer.columns.zs.push(points.map(() => high))
    layer.columns.oneway.push(kind === 1 && code === TRUNK)
  }
  return layer
}
const drawnOf = layer => { const [mapped, drawn] = apart(asMapped(layer)); return drawnRoads(mapped, UNIT, drawn) }
const metres = m => Math.round(m / CORRECTED.unitM)
const along = (y, ...xs) => (xs.length ? xs : [0, 200]).map(x => [x, y])

test('a line is drawn where the file has corrected it, and the layer of the data stays as it is', () => {
  const given = layerOf([{ points: along(0, 0, 20, 40, 60), width: 9, more: [[CORRECT, 72, 1, 2], [SHIFT, metres(-1.2), 0, 1], [SHIFT, metres(0.4), 1, 3], [EAST, metres(0.5), 3, 3], [NORTH, metres(-0.2), 3, 3]] }, { points: along(40, 0, 20), more: [[CORRECT, 65, 0, 0], [SHIFT, metres(-0.7), 0, 0]] }, { points: [[0, 90], [20, 90], [20, 70]], more: [[SHIFT, metres(1), 0, 0], [NORTH, metres(0.3), 0, 0]] }])
  const before = JSON.stringify(given)
  const drawn = drawnOf(given)
  assert.equal(JSON.stringify(given), before)
  const round = list => Array.from(list, v => +v.toFixed(3))
  // two stretches, the second from the vertex the first ends at on; the whole line to its right; and round a corner; a single vertex goes on from there
  assert.deepEqual(round(drawn.x), [0, 200, 400, 605, 0, 200, 0, 207.071, 210])
  assert.deepEqual(round(drawn.y), [-12, 4, 4, 2, 393, 393, 913, 907.071, 700])
  assert.deepEqual([0, 1].map(f => edgeStates(drawn, f).map(s => s.width)), [[9, 7.2, 9], [6.5]])
})

test('between two stretches a line goes over from the shift of the one to that of the other', () => {
  // along a straight way with a vertex at 10, 40 and 60 m of 100; over the two points along a deck of 80 m; and a whole line
  const drawn = drawnOf(layerOf([{ points: along(0, 0, 10, 40, 60, 100), more: [[SHIFT, metres(2), 0, 0], [SHIFT, metres(1), 3, 3], [SHIFT, 0, 4, 4]] }, { points: along(50, 0, 80), more: [[SHIFT, metres(-1), 0, 0], [SHIFT, metres(1), 3, 3]] }, { points: along(90, 0, 40, 80), more: [[SHIFT, metres(3), 0, 0]] }]))
  assert.deepEqual(Array.from(drawn.y, v => +v.toFixed(3)), [20, 18.333, 13.333, 10, 0, 490, 496.667, 503.333, 510, 930, 930, 930])
})

test('the pieces a line has in tiles are drawn as the whole of it', () => {
  // a line of 80 m, a point at 30 m; cut at 50 m, where the cut puts a point into the first piece and the second begins
  const line = { parts: [[[0, 300, 800], [0, 0, 0]]], spans: [], zs: [] }
  const first = { parts: [[[0, 300, 500], [0, 0, 0]]], spans: [], zs: [], drawn: [CORRECT, 90, 0, 0, SHIFT, 100, 0, 0, SHIFT, 40, 1, 1, SHIFT, 24, 2, 2] }
  const second = { parts: [[[500, 800], [0, 0]]], spans: [], zs: [], drawn: [CORRECT, 90, 0, 0, SHIFT, 24, 0, 0] }
  assert.deepEqual(drawnOfPieces([first, second], line, UNIT), [CORRECT, 90, 0, 2, SHIFT, 100, 0, 0, SHIFT, 40, 1, 1, SHIFT, 24, 2, 2])
  // the same on a deck of 80 m in three parts of its own, whose pieces have two and one
  const deck = [BRIDGE, 0, 0, 1]
  const whole = { parts: [[[0, 800], [0, 0]]], spans: deck, zs: [65, 65] }
  const pieces = [{ parts: [[[0, 533], [0, 0]]], spans: deck, zs: [65, 65], drawn: [BESIDE, 1, 0, 0, SHIFT, 30, 0, 0] }, { parts: [[[533, 800], [0, 0]]], spans: deck, zs: [65, 65], drawn: [SHIFT, 30, 0, 0] }]
  assert.deepEqual(drawnOfPieces(pieces, whole, UNIT), [BESIDE, 1, 0, 2, SHIFT, 30, 0, 0])
  // what is said of each piece as a whole is said of the line; but not where one has more to say
  const all = [CORRECT, 90, 0, 0, SHIFT, 24, 0, 0]
  assert.deepEqual(drawnOfPieces([{ ...first, drawn: all }, second], line, UNIT), all)
  assert.deepEqual(drawnOfPieces([{ ...first, drawn: all }, { ...second, drawn: [CORRECT, 90, 0, 0] }], line, UNIT), [CORRECT, 90, 0, 2, SHIFT, 24, 0, 1])
  // nothing is drawn otherwise of a line of which nothing is said
  assert.deepEqual(drawnOfPieces([{ ...first, drawn: null }, { ...second, drawn: [] }], line, UNIT), [])
})

test('no line, width or edge is made otherwise where the file has corrected nothing', () => {
  // two carriageways that state the width of the whole bridge, a walk and rails close beside them, a road that turns back beside itself
  const lines = [{ points: along(-5), width: 30 }, { points: along(5), width: 30 }, { points: along(12), code: FOOTWAY }, { points: along(-9), kind: 2, code: 3 }, { points: [[0, 90], [100, 90], [104, 94], [100, 98], [0, 98]], bridge: false, high: 0 }]
  const given = layerOf(lines)
  // (without `asMapped`, as of a file that has no corrections)
  for (const drawn of [drawnRoads(given, UNIT)]) {
    assert.deepEqual([...drawn.x], given.x)
    assert.deepEqual([...drawn.y], given.y)
    assert.deepEqual([...drawn.columns.spans], given.columns.spans)
    assert.deepEqual([...drawn.vertexOffsets], given.vertexOffsets)
    assert.equal(drawn.joined.size, 0)
  }
})

test('the edges beside which a deck goes on are those the file names', () => {
  const drawn = drawnOf(layerOf([{ points: along(0, 0, 40, 80, 120), more: [[BESIDE, CORRECTED.left * (1 + CORRECTED.up), 0, 2], [BESIDE, CORRECTED.right, 2, 3]] }, { points: along(40, 0, 20), more: [[BESIDE, 1, 0, 0]] }]))
  assert.deepEqual([...drawn.joined], [[0, Uint8Array.of(5, 5, 2)], [1, Uint8Array.of(1)]])
  assert.deepEqual(edgeStates(drawn, 0).map(s => s.joined), [5, 5, 2])
})

test('a walk stands on the ground of the road on whose deck it lies, by the places of the data', () => {
  const walk = more => ({ points: along(12, 10, 50), code: FOOTWAY, ...more })
  const road = { points: along(0, 0, 40, 80, 120), width: 20, more: [[SHIFT, metres(3), 0, 0]] }
  const ridesOf = (...lines) => drawnOf(layerOf(lines)).rides
  const rides = ridesOf(road, walk())
  assert.deepEqual([...rides.keys()], [4, 5])
  assert.deepEqual(rides.get(4), [0, 0, 0.25])
  assert.deepEqual(rides.get(5), [0, 1, 0.25])
  // not where it lies higher, off by itself, or on the ground
  for (const other of [{ high: 130 }, { points: along(40) }, { bridge: false, high: 0 }]) assert.equal(ridesOf(road, walk(other)).size, 0)
  // two carriageways of a bridge of a known kind stand on the ground of the longer one
  const known = [{ points: along(0, 0, 40), structure: 3 }, { points: along(12, 5, 35), structure: 3 }]
  assert.deepEqual([...ridesOf(...known).values()].map(([f]) => f), [0, 0])
  assert.equal(ridesOf(known[0], { ...known[1], structure: 4 }).size, 0)
})

test('where decks join stands a kerb or nothing, on the open side a parapet; the carriageway lies lower', () => {
  const tops = bits => {
    const { bodies } = segmentGeometry(drawnOf(layerOf([{ points: along(0, 0, 20), more: bits ? [[BESIDE, bits, 0, 0]] : [] }])), [0], UNIT)
    const { positions } = bodies
    let left = -Infinity; let right = -Infinity
    for (let i = 0; i < positions.length; i += 3) {
      if (positions[i + 2] < -1) left = Math.max(left, positions[i + 1]) // y is up, z is south
      if (positions[i + 2] > 1) right = Math.max(right, positions[i + 1])
    }
    return [left, right]
  }
  const open = tops(0)
  assert.ok(Math.abs(open[0] - open[1]) < 1e-4)
  const kerb = tops(CORRECTED.left)
  assert.ok(Math.abs(open[0] - kerb[0] - (PARAPET_M - KERB_M + SUNK_M)) < 0.02, `${open} ${kerb}`)
  const under = tops(CORRECTED.left * (1 + CORRECTED.up))
  assert.ok(under[0] < kerb[0])
  assert.ok(Math.abs(under[1] - kerb[1]) < 1e-4)
})
