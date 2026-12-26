// Tests of viewer/markings.js: node --test "viewer/**/*.test.mjs"
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { laneCount, lineOffsets, markedStretches, markingGeometry, dashes, lineLengths, runningLength, MARKING_STYLE } from './markings.js'
import { Joints, STATED, withChosen } from './joints.js'
import { meetingPoints } from './meets.js'
import { mergeLayers } from './tiles.js'
import { Ground, cutToGround, levelLine, LEVEL, FACE_COLOUR } from './drape.js'
import { segmentGeometry } from './segments.js'

const MOTORWAY = 1
const PRIMARY = 3
const TERTIARY = 5
const RESIDENTIAL = 6
const FOOTWAY = 11

// A segment layer of straight roads, coordinates in metres (stored at 0.1 m).
function roads (list) {
  const x = []
  const y = []
  const vertexOffsets = [0]
  for (const r of list) {
    for (const [px, py] of r.line) { x.push(px * 10); y.push(py * 10) }
    vertexOffsets.push(x.length)
  }
  return {
    featureCount: list.length,
    kind: list.map(() => 1),
    block: list.map(() => 0),
    partOffsets: list.map((_, i) => i).concat(list.length),
    vertexOffsets,
    roles: list.map(() => 0),
    x,
    y,
    columns: {
      class: list.map(r => r.cls),
      oneway: list.map(r => Boolean(r.oneway)),
      spans: list.map(r => r.spans || []),
      zs: list.map(r => r.zs || [])
    }
  }
}

function points (list) {
  return {
    featureCount: list.length,
    kind: list.map(p => p.kind),
    block: list.map(() => 0),
    partOffsets: list.map((_, i) => i).concat(list.length),
    vertexOffsets: list.map((_, i) => i).concat(list.length),
    roles: list.map(() => 0),
    x: list.map(p => p.at[0] * 10),
    y: list.map(p => p.at[1] * 10),
    columns: { marking: list.map(p => p.marking ?? 0) }
  }
}

function extent (packed, from = 0) {
  const xs = []
  const ys = []
  for (let v = from; v < packed.positions.length / 3; v++) {
    xs.push(packed.positions[3 * v])
    ys.push(-packed.positions[3 * v + 2])
  }
  return { x: [Math.min(...xs), Math.max(...xs)], y: [Math.min(...ys), Math.max(...ys)] }
}

test('lanes of a primary road', () => {
  assert.equal(laneCount(14, false), 2)
  const lines = lineOffsets('primary', 14, false)
  const centre = lines.filter(l => l.offset === 0)
  assert.equal(centre.length, 1)
  assert.equal(centre[0].dashed, false) // solid on a primary road
  const laneLines = lines.filter(l => l.dashed)
  // two lanes each side: one lane line plus one, on each side of the centre line
  assert.equal(laneLines.filter(l => l.offset > 0).length + 1, 2)
  assert.equal(laneLines.filter(l => l.offset < 0).length + 1, 2)
  assert.deepEqual(lines.filter(l => !l.dashed && l.offset !== 0).map(l => l.offset).sort((a, b) => a - b), [-6.75, 6.75])
})

test('narrow street has no centre line', () => {
  assert.deepEqual(lineOffsets('residential', 5, false), [])
  const lines = lineOffsets('residential', 7, false)
  assert.deepEqual(lines, [{ offset: 0, dashed: true }])
})

test('motorway carriageway: solid edges and two dashed lines between three lanes', () => {
  const lines = lineOffsets('motorway', 10, true)
  assert.equal(laneCount(10, true), 3)
  assert.equal(lines.filter(l => l.dashed).length, 2)
  assert.equal(lines.filter(l => !l.dashed).length, 2)
  const layer = roads([{ cls: MOTORWAY, oneway: true, line: [[0, 0], [100, 0]] }])
  const [stretch] = markedStretches(layer, 0.1)
  assert.equal(stretch.half, 5) // a one-way motorway is drawn at half its class width
})

test('footway without lines', () => {
  const layer = roads([
    { cls: FOOTWAY, line: [[0, 50], [100, 50]] },
    { cls: TERTIARY, line: [[0, 0], [100, 0]] }
  ])
  const stretches = markedStretches(layer, 0.1)
  assert.deepEqual(stretches.map(s => s.name), ['tertiary'])
  const data = markingGeometry(layer, null, 0.1)
  const e = extent(data.ground)
  assert.ok(e.y[1] < 10, 'no marking near the footway')
  assert.ok(data.ground.triangles > 0) // the tertiary road's dashed centre line
})

test('dashes of 5 m every 10 m along a line', () => {
  const pieces = dashes([{ x: 0, y: 0, z: 0 }, { x: 23, y: 0, z: 0 }], 5, 5)
  assert.deepEqual(pieces.map(p => [p[0].x, p[p.length - 1].x]), [[0, 5], [10, 15], [20, 23]])
})

test('zebra on a tertiary road', () => {
  const layer = roads([{ cls: TERTIARY, line: [[0, 0], [100, 0]] }])
  const plain = markingGeometry(layer, null, 0.1)
  const zebra = markingGeometry(layer, points([{ kind: 1, marking: 3, at: [50, 0.4] }]), 0.1)
  assert.equal(zebra.counts.crosswalks, 1)
  const stripes = (zebra.ground.triangles - plain.ground.triangles) / 2
  assert.equal(stripes, 11) // 0.45 m stripes every 0.9 m across 10 m
  const e = extent(zebra.ground, plain.ground.positions.length / 3)
  assert.deepEqual(e.x.map(v => Math.round(v * 100) / 100), [48, 52]) // 4 m along the road
  assert.ok(Math.abs(e.y[0] + 5) < 1e-6 && e.y[1] <= 5 + 1e-6) // across its whole width
})

test('unmarked crossing draws nothing', () => {
  const layer = roads([{ cls: TERTIARY, line: [[0, 0], [100, 0]] }])
  const plain = markingGeometry(layer, null, 0.1)
  const none = markingGeometry(layer, points([{ kind: 1, marking: 1, at: [50, 0] }]), 0.1)
  assert.equal(none.ground.triangles, plain.ground.triangles)
  assert.equal(none.counts.crosswalks, 0)
})

test('stop line across a street', () => {
  const layer = roads([{ cls: RESIDENTIAL, line: [[0, 0], [0, 100]] }])
  const plain = markingGeometry(layer, null, 0.1)
  const stop = markingGeometry(layer, points([{ kind: 2, at: [0, 40] }]), 0.1)
  assert.equal(stop.ground.triangles - plain.ground.triangles, 2)
  const e = extent(stop.ground, plain.ground.positions.length / 3)
  assert.ok(Math.abs(e.x[1] - e.x[0] - 7) < 1e-5) // across the 7 m street (float32 positions)
  assert.ok(Math.abs(e.y[1] - e.y[0] - MARKING_STYLE.stop) < 1e-5) // 0.45 m along it
})

test('a point far from any road draws nothing and is counted', () => {
  const layer = roads([{ cls: RESIDENTIAL, line: [[0, 0], [0, 100]] }])
  const data = markingGeometry(layer, points([{ kind: 2, at: [50, 40] }]), 0.1)
  assert.equal(data.counts.notOnARoad, 1)
})

test('deck markings go on the deck, tunnels and indoor stretches carry none', () => {
  const layer = roads([
    { cls: PRIMARY, line: [[0, 0], [50, 0], [100, 0]], zs: [0, 80, 0], spans: [1, 0, 0, 2] },
    { cls: PRIMARY, line: [[0, 50], [100, 50]], spans: [2, 0, 0, 1] }
  ])
  const data = markingGeometry(layer, null, 0.1)
  assert.equal(data.ground.triangles, 0)
  assert.ok(data.decks.triangles > 0)
  let top = -Infinity
  for (let v = 1; v < data.decks.positions.length; v += 3) top = Math.max(top, data.decks.positions[v])
  assert.ok(Math.abs(top - (8 + MARKING_STYLE.lift)) < 1e-4)
  const e = extent(data.decks)
  assert.ok(e.y[1] < 10, 'nothing on the tunnel')
})

test('street on a slope: ground markings cut to the terrain lie on it', () => {
  const pointsX = 41
  const heights = new Int32Array(pointsX * pointsX)
  for (let j = 0; j < pointsX; j++) for (let i = 0; i < pointsX; i++) heights[j * pointsX + i] = Math.round((0.1 * i * 5 + 0.05 * j * 5) * 10)
  const ground = new Ground({ header: { cell_m: 5, height_unit_m: 0.1, first_point: [0, 0] }, pointsX, pointsY: pointsX, heights }, 20)
  const layer = roads([{ cls: TERTIARY, line: [[10, 100], [190, 100]] }])
  const cut = cutToGround(markingGeometry(layer, null, 0.1).ground, ground)
  assert.ok(cut.triangles > 0)
  for (let v = 0; v < cut.positions.length; v += 3) {
    assert.ok(Math.abs(cut.positions[v + 1] - ground.heightAt(cut.positions[v], -cut.positions[v + 2])) < 1e-4)
  }
})

// Markings on level roads (change 21)

function slopeGround (fn, step = 20) {
  const pointsX = 41
  const heights = new Int32Array(pointsX * pointsX)
  for (let j = 0; j < pointsX; j++) for (let i = 0; i < pointsX; i++) heights[j * pointsX + i] = Math.round(fn(i * 5, j * 5) * 10)
  return new Ground({ header: { cell_m: 5, height_unit_m: 0.1, first_point: [0, 0] }, pointsX, pointsY: pointsX, heights }, step)
}

const levelOption = ground => ({ line: (xs, ys, half) => levelLine(xs, ys, ground, half), groundAt: (x, y) => ground.heightAt(x, y), face: LEVEL.face, faceColour: FACE_COLOUR })

test('crosswalk on a sloping street: its stripes lie at the road\'s height across the whole width', () => {
  const ground = slopeGround((x, y) => 0.5 * y + 0.1 * x) // rises north across the road and east along it
  const layer = roads([{ cls: TERTIARY, line: [[0, 100], [200, 100]] }])
  const level = levelOption(ground)
  const plain = markingGeometry(layer, null, 0.1, null, level)
  const zebra = markingGeometry(layer, points([{ kind: 1, marking: 3, at: [50, 100.4] }]), 0.1, null, level)
  assert.equal(zebra.counts.crosswalks, 1)
  const first = plain.ground.positions.length / 3
  const road = ground.surfaceAt(50, 100)
  for (let v = first; v < zebra.ground.positions.length / 3; v++) {
    assert.ok(Math.abs(zebra.ground.positions[3 * v + 1] - road) < 1e-4, `stripe vertex ${v} at ${zebra.ground.positions[3 * v + 1]}, road ${road}`)
  }
  assert.equal(zebra.ground.pulls.length, zebra.ground.positions.length / 3)
  assert.ok(zebra.ground.pulls[first] >= LEVEL.margin)
})

test('lines along a level road share the ribbon\'s points', () => {
  const ground = slopeGround((x, y) => 3 * Math.max(0, 1 - ((x - 100) / 20) ** 2) + 0.2 * y) // a hump on a slope
  const layer = roads([{ cls: TERTIARY, line: [[0, 100], [200, 100]] }])
  const level = levelOption(ground)
  const [stretch] = markedStretches(layer, 0.1, null, level)
  assert.ok(stretch.level && stretch.points.length > 2)
  const ribbon = segmentGeometry(layer, [0], 0.1, { level }).level
  // the ribbon's vertices come in left and right pairs, one pair per point of its line
  for (let i = 0; i < stretch.points.length; i++) {
    const x = (ribbon.positions[6 * i] + ribbon.positions[6 * i + 3]) / 2
    const up = ribbon.positions[6 * i + 1]
    assert.ok(Math.abs(x - stretch.points[i].x) < 1e-4 && Math.abs(up - stretch.points[i].z) < 1e-4, `point ${i}`)
  }
  // the dashed centre line lies at the road's height along it
  const data = markingGeometry(layer, null, 0.1, null, level)
  for (let v = 0; v < data.ground.positions.length / 3; v++) {
    const x = data.ground.positions[3 * v]
    const i = stretch.points.findIndex((p, k) => k + 1 < stretch.points.length && p.x <= x + 1e-9 && x <= stretch.points[k + 1].x + 1e-9)
    const a = stretch.points[i]
    const b = stretch.points[i + 1]
    const z = a.z + (x - a.x) / (b.x - a.x) * (b.z - a.z)
    assert.ok(Math.abs(data.ground.positions[3 * v + 1] - z) < 1e-4)
  }
})

test('Piece without its neighbour', () => {
  // the count starts at 1 234.5 m: half a metre of dash is left, then a 5 m gap
  const line = [{ x: 0, y: 0, z: 0 }, { x: 20, y: 0, z: 0 }]
  const pieces = dashes(line, 5, 5, runningLength(line, 1234.5))
  assert.deepEqual(pieces.map(p => [p[0].x, p[p.length - 1].x]), [[0, 0.5], [5.5, 10.5], [15.5, 20]])
  const layer = roads([{ cls: TERTIARY, line: [[0, 0], [20, 0]] }])
  layer.cutStart = Uint8Array.from([1])
  layer.cutEnd = Uint8Array.from([0])
  layer.columns.piece_start_dm = [12345]
  assert.deepEqual(lineLengths(layer, 0, 0.1), [1234.5, 1254.5])
})

test('Width change along a road', () => {
  // the width changes at the vertex 27 m along: the stretch after it begins with a 3 m gap
  const layer = roads([{ cls: TERTIARY, line: [[0, 0], [27, 0], [60, 0]], spans: [4, 70, 1, 2] }])
  const stretches = markedStretches(layer, 0.1)
  assert.equal(stretches.length, 2)
  assert.deepEqual(stretches.map(s => s.start), [0, 27])
  const second = stretches[1]
  const pieces = dashes(second.points, 5, 5, runningLength(second.points, second.start))
  assert.ok(Math.abs(pieces[0][0].x - 30) < 1e-9, `first dash at ${pieces[0][0].x}`)
})

test('Dashes across a tile border', () => {
  // a tertiary road cut at x = 100 m into two pieces gives, joined, the dashes of the road
  const whole = roads([{ cls: TERTIARY, line: [[0, 0], [70, 0], [150, 0]] }])
  const piece = (line, start, cs, ce) => {
    const layer = roads([{ cls: TERTIARY, line }])
    Object.assign(layer, { code: 2, name: 'segments', partOffsets: Float64Array.from(layer.partOffsets), vertexOffsets: Float64Array.from(layer.vertexOffsets), x: Float64Array.from(layer.x), y: Float64Array.from(layer.y), roles: Uint8Array.from(layer.roles), kind: Int32Array.from(layer.kind), block: Int32Array.from(layer.block) })
    layer.columns.subclass = [0]
    layer.columns.line_key = [11n]
    layer.columns.piece_start_dm = [start]
    layer.columns.cut_start = [cs]
    layer.columns.cut_end = [ce]
    return { header: { unit_m: 0.1 }, layers: [layer] }
  }
  const [joined] = mergeLayers([piece([[0, 0], [70, 0], [100, 0]], 0, 0, 1), piece([[100, 0], [150, 0]], 1000, 1, 0)])
  const a = markingGeometry(whole, null, 0.1).ground
  const b = markingGeometry(joined, null, 0.1).ground
  assert.deepEqual(Array.from(b.positions), Array.from(a.positions))
})

test('the lines of a road stop at the surface of a junction, and go on behind it', () => {
  const across = [{ cls: PRIMARY, line: [[-100, 0], [0, 0], [100, 0]] }, { cls: TERTIARY, line: [[0, 0], [0, 100]] }]
  const layer = roads(across)
  const table = meetingPoints(layer, 0.1)
  const joints = new Joints(layer, 0.1, withChosen(layer, 0.1, table), STATED)
  const middle = data => { let n = 0; for (let i = 0; i < data.positions.length; i += 3) if (Math.hypot(data.positions[i], data.positions[i + 2]) < 6) n++; return n }
  assert.ok(middle(markingGeometry(layer, null, 0.1).ground) > 0)
  const { ground, counts } = markingGeometry(layer, null, 0.1, null, null, joints)
  assert.equal(middle(ground), 0)
  // as many lines as without it, and on both sides
  assert.equal(counts.lines, markingGeometry(layer, null, 0.1).counts.lines)
  const xs = Array.from({ length: ground.positions.length / 3 }, (_, k) => ground.positions[3 * k])
  assert.ok(Math.min(...xs) < -90 && Math.max(...xs) > 90)
})
