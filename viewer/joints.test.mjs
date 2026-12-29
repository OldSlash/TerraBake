// Tests of viewer/meets.js and viewer/joints.js, and of what segments.js, roads.js and markings.js make of
// them: node --test "viewer/**/*.test.mjs"
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Ground, LEVEL, levelLine, segmentBases } from './drape.js'
import { GroundCuts, Joints, STATED, stationsOf, withChosen, withoutBreaks } from './joints.js'
import { END, START, THROUGH, meetingPoints, tablesOfParts, withAdded } from './meets.js'
import { markedStretches, markingGeometry } from './markings.js'
import { modelRoadWidth } from './model-fields.js'
import { ribbonLook } from './natural.js'
import { cutPacked, packLayer, unpackLayer } from './prepare.js'
import { CORRECTED } from './reader.js'
import { apart, asMapped, drawnRoads } from './road-room.js'
import { ASIDE_M, LOOKS, looksOf, widthsOf } from './roads.js'
import { halfWidth, placePiers, segmentPart, segmentStyle } from './segments.js'
import { mergeLayers } from './tiles.js'

const UNIT = 0.1
const [BRIDGE, TUNNEL, WIDTH] = [1, 2, 4]
const [PRIMARY, SECONDARY, RESIDENTIAL, FOOTWAY] = ['primary', 'secondary', 'residential', 'footway'].map(name => Array.from({ length: 20 }, (_, code) => code).find(code => segmentStyle(1, code).name === name))

// lines of points [x, y, z] in metres: { points, code, spans, oneway, kind }
function layerOf (lines) {
  const layer = { featureCount: lines.length, kind: [], block: [], roles: [], partOffsets: [0], vertexOffsets: [0], x: [], y: [], columns: { class: [], subclass: [], spans: [], zs: [], oneway: [] } }
  for (const { points, kind = 1, code = PRIMARY, spans = [], oneway = false } of lines) {
    layer.kind.push(kind)
    layer.block.push(0)
    layer.roles.push(0)
    for (const [x, y] of points) { layer.x.push(Math.round(x * 10)); layer.y.push(Math.round(y * 10)) }
    layer.vertexOffsets.push(layer.x.length)
    layer.partOffsets.push(layer.vertexOffsets.length - 1)
    layer.columns.class.push(code)
    layer.columns.subclass.push(0)
    layer.columns.spans.push(spans)
    layer.columns.zs.push(points.some(p => p[2]) ? points.map(p => Math.round((p[2] ?? 0) * 10)) : [])
    layer.columns.oneway.push(oneway)
  }
  return layer
}
const bridge = (points, more = {}) => ({ points: points.map(([x, y, z = 6.5]) => [x, y, z]), spans: [BRIDGE, 0, 0, points.length - 1], ...more })
const all = layer => layer.kind.map((_, f) => f)
const members = (layer, table = meetingPoints(layer, UNIT)) => Array.from({ length: table.starts.length - 1 }, (_, k) => Array.from({ length: table.starts[k + 1] - table.starts[k] }, (_, n) => {
  const m = table.starts[k] + n
  return [table.features[m], table.vertices[m] - layer.vertexOffsets[layer.partOffsets[table.features[m]]], Number(table.along[m].toFixed(2)), table.does[m]]
}).sort())

test('two lines meet end to end, on a vertex and on the middle of an edge', () => {
  const layer = layerOf([
    { points: [[0, 0], [50, 0], [100, 0]] },
    { points: [[100, 0], [100, 80]] }, // end to end
    { points: [[50, 0], [50, 60]] }, // on a vertex
    { points: [[25, -40], [25, 0.6]] }, // on an edge, half a metre off it
    { points: [[75, -40], [75, -1.5]] } // beside an edge
  ])
  assert.deepEqual(members(layer), [
    [[0, 2, 0, END], [1, 0, 0, START]],
    [[0, 1, 0, THROUGH], [2, 0, 0, START]],
    [[0, 0, 0.5, THROUGH], [3, 1, 0, END]]
  ].sort((a, b) => a[1][0] - b[1][0]))
})

test('what lies at another height does not meet', () => {
  const across = [[50, -40], [50, 0]]
  const over = z => layerOf([bridge([[0, 0], [100, 0]]), { points: across.map(([x, y]) => [x, y, z]) }])
  assert.equal(members(over(0)).length, 0)
  assert.equal(members(over(6.1)).length, 0)
  assert.equal(members(over(6.3)).length, 1)
  // nor does a road that crosses without an end
  assert.equal(members(layerOf([{ points: [[0, 0], [100, 0]] }, { points: [[50, -40], [50, 40]] }])).length, 0)
  assert.equal(members(layerOf([bridge([[0, 0], [100, 0]]), { points: [[50, -40], [50, 40]] }])).length, 0)
  // but two decks that cross at one height do
  assert.deepEqual(members(layerOf([bridge([[0, 0], [100, 0]]), bridge([[50, -40], [50, 40]])])), [[[0, 0, 0.5, THROUGH], [1, 0, 0.5, THROUGH]]])
})

// the features of a layer as rows of a city file, a line cut at x = 100 into two pieces of one key
function tilesOf (layer) {
  const rows = [[], []]
  for (const f of all(layer)) {
    const [a, b] = [layer.vertexOffsets[f], layer.vertexOffsets[f + 1]]
    const points = Array.from({ length: b - a }, (_, k) => [layer.x[a + k], layer.y[a + k]])
    const row = { points, key: null, start: null, cuts: [0, 0] }
    if (points[0][0] < 1000 && points.at(-1)[0] > 1000) {
      const n = points.findIndex(p => p[0] >= 1000)
      const [p, q] = [points[n - 1], points[n]]
      const at = [1000, Math.round(p[1] + (q[1] - p[1]) * (1000 - p[0]) / (q[0] - p[0]))]
      const long = points.slice(0, n).concat([at]).reduce((sum, p, k, list) => (k ? sum + Math.hypot(p[0] - list[k - 1][0], p[1] - list[k - 1][1]) : 0), 0)
      rows[0].push({ points: [...points.slice(0, n), at], key: BigInt(f + 1), start: 0, cuts: [0, 1] })
      rows[1].push({ points: [at, ...points.slice(n)], key: BigInt(f + 1), start: Math.round(long), cuts: [1, 0] })
    } else rows[points.every(p => p[0] >= 1000) ? 1 : 0].push(row)
  }
  return rows.map(list => {
    const layer = layerOf(list.map(({ points }) => ({ points: points.map(p => p.map(c => c / 10)) })))
    const columns = { ...layer.columns, line_key: list.map(r => r.key), piece_start_dm: list.map(r => r.start), cut_start: list.map(r => r.cuts[0]), cut_end: list.map(r => r.cuts[1]) }
    return { header: { unit_m: UNIT }, layers: [{ ...layer, code: 2, name: 'segments', columns }] }
  })
}

test('a joint beside the border of two tiles is the one of the joined file', () => {
  const lines = [{ points: [[0, 0], [98, 0], [200, 20]] }, { points: [[98, 0], [98, 60]] }, { points: [[200, 20], [260, 80]] }, { points: [[120, -40], [120, 4]] }]
  const whole = layerOf(lines)
  const [joined] = mergeLayers([{ header: { unit_m: UNIT }, layers: [{ ...whole, code: 2, name: 'segments', columns: { ...whole.columns, line_key: [null, null, null, null], piece_start_dm: [null, null, null, null], cut_start: [0, 0, 0, 0], cut_end: [0, 0, 0, 0] } }] }])
  const [merged] = mergeLayers(tilesOf(whole))
  assert.equal(members(joined).length, 3)
  assert.deepEqual(members(merged), members(joined))
  const drawn = layer => segmentPart(layer, Array.from({ length: layer.featureCount }, (_, f) => f), UNIT, { joints: new Joints(layer, UNIT, meetingPoints(layer, UNIT), STATED) }).ground.positions
  assert.deepEqual([...drawn(merged)], [...drawn(joined)])
})

// the lines as they are drawn, of a layer whose lines lie so many metres to the left of where the data have them
function drawnOf (layer, aside) {
  const spans = layer.columns.spans.map((list, f) => (aside[f] ? [...list, CORRECTED.shift, Math.round(aside[f] / CORRECTED.unitM), 0, 0] : list))
  const [mapped, drawn] = apart(asMapped({ ...layer, columns: { ...layer.columns, spans } }))
  return drawnRoads(mapped, UNIT, drawn)
}

test('the points stay where they are when a deck gets more vertices', () => {
  // (as `drawnRoads` puts them along its long edges)
  const layer = layerOf([{ points: [[0, 0], [40, 0]] }, bridge([[40, 0, 0], [140, 0, 6.5], [240, 0, 6.5]]), { points: [[90, 40, 6.5], [90, 20, 6.5], [215, 0, 6.5]] }, bridge([[140, 0], [140, 60]])])
  const drawn = drawnOf(layer, [])
  assert.deepEqual([...drawn.added], [[1, [0, 3, 6]], [3, [0, 2]]])
  const places = (layer, table) => Array.from(table.vertices, (v, m) => { const t = table.along[m]; return [0, 1].map(k => { const list = k ? layer.y : layer.x; return Math.round(list[v] + (t ? t * (list[v + 1] - list[v]) : 0)) }) })
  const table = meetingPoints(layer, UNIT)
  assert.equal(table.starts.length, 5)
  assert.deepEqual(places(drawn, withAdded(table, drawn)), places(layer, table))
})

test('an end cut at the border of what is loaded is no end', () => {
  const layer = layerOf([{ points: [[0, 0], [50, 0]] }, { points: [[50, 0], [50, 60]] }])
  layer.cutStart = [0, 0]
  layer.cutEnd = [1, 0]
  assert.equal(members(layer).length, 0)
})

// ------------------------------------------------------------------ what is drawn

// how often a place is covered by triangles in the plane
const inside = ([ax, ay, bx, by, cx, cy], x, y) => {
  const side = (px, py, qx, qy) => (qx - px) * (y - py) - (qy - py) * (x - px)
  const [a, b, c] = [side(ax, ay, bx, by), side(bx, by, cx, cy), side(cx, cy, ax, ay)]
  return (a > 0 && b > 0 && c > 0) || (a < 0 && b < 0 && c < 0)
}
const triangles = ({ positions, index, colours }, colour, look = 0, asides = null) => {
  const out = []
  for (let t = 0; t < index.length; t += 3) {
    if (colour !== undefined && colours[3 * index[t]] !== colour) continue
    out.push([0, 1, 2].flatMap(k => {
      const v = index[t + k]
      const [dx, dz] = asides && look ? [asides[4 * v + 2 * look - 2] * ASIDE_M, asides[4 * v + 2 * look - 1] * ASIDE_M] : [0, 0]
      return [positions[3 * v] + dx, -(positions[3 * v + 2] + dz)]
    }))
  }
  return out
}
const covers = (list, x, y) => list.reduce((n, t) => n + (inside(t, x, y) ? 1 : 0), 0)
// places about a point, none of them on a round number
function * about (x0, y0, r, step = 0.37) {
  for (let x = x0 - r + 0.0131; x < x0 + r; x += step) for (let y = y0 - r + 0.0173; y < y0 + r; y += step) yield [x, y]
}
const [TOP, WALL, PARAPET] = [1, 2, 3]
const bodiesOf = (layer, more = {}) => segmentPart(layer, all(layer), UNIT, {
  joints: new Joints(layer, UNIT, meetingPoints(layer, UNIT), STATED), only: 'standing', colour: () => [TOP, 0, 0], body: ([red]) => [red === 206 ? PARAPET : WALL, 0, 0], ...more
}).bodies
const stripsOf = (layer, more = {}) => segmentPart(layer, all(layer), UNIT, { joints: new Joints(layer, UNIT, meetingPoints(layer, UNIT), STATED), ...more }).ground
// the square strip of a line, `half` metres to either side
const strip = ([[ax, ay], [bx, by]], half) => (x, y) => {
  const long = Math.hypot(bx - ax, by - ay)
  const [dx, dy] = [(bx - ax) / long, (by - ay) / long]
  const s = (x - ax) * dx + (y - ay) * dy
  return s > 0.02 && s < long - 0.02 && Math.abs((x - ax) * dy - (y - ay) * dx) < half - 0.02
}

// the same as the page lays them, for all its looks in one
const laidOf = layer => {
  const looks = [STATED[0], STATED[0], STATED[0]]
  return segmentPart(layer, all(layer), UNIT, { only: 'lying', joints: new Joints(layer, UNIT, chosenOf(layer), looks, { only: 'lying' }), kind: () => 1, faceKind: 2, widths: widthsOf({ natural: (_, half) => half, model: style => style.width, layer, unit: UNIT }) }).ground
}

test('a bend between two ends has no notch', () => {
  const layer = layerOf([{ points: [[0, 0], [50, 0]] }, { points: [[50, 0], [80, 40]] }])
  const list = triangles(laidOf(layer))
  // the outer corner lies on the line that halves the angle, as inside one line
  const one = triangles(laidOf(layerOf([{ points: [[0, 0], [50, 0], [80, 40]] }])))
  for (const [x, y] of about(50, 0, 14)) assert.equal(covers(list, x, y), covers(one, x, y), `${x}, ${y}`)
  // without the joint there is one
  const before = triangles(segmentPart(layer, all(layer), UNIT).ground)
  assert.ok([...about(50, 0, 14)].some(([x, y]) => covers(one, x, y) && !covers(before, x, y)))
})

test('a wide road comes down to a narrow one', () => {
  const layer = layerOf([{ points: [[0, 0], [50, 0]] }, { points: [[50, 0], [100, 0]], spans: [WIDTH, 60, 0, 1] }])
  const list = triangles(stripsOf(layer))
  // 7 m on either side come down to 3 over 8 m
  assert.deepEqual([[50.2, 6.7], [54, 4.9], [54, -4.9], [57.9, 3.2], [58.1, 3.2], [54, 5.1]].map(([x, y]) => covers(list, x, y)), [1, 1, 1, 0, 0, 0].map((n, k) => (k === 3 ? covers(list, 57.9, 3.0) && 0 : n)))
  for (const [x, y] of about(50, 0, 12)) assert.ok(covers(list, x, y) <= 1)
  // inside one line whose width changes over twice as long a way
  const one = triangles(stripsOf(layerOf([{ points: [[0, 0], [50, 0], [100, 0]], spans: [WIDTH, 140, 0, 1, WIDTH, 60, 1, 2] }])))
  assert.deepEqual([[50.2, 6.8], [58, 4.9], [58, -4.9], [58, 5.1], [65, 3.1], [66.2, 3.1]].map(([x, y]) => covers(one, x, y)), [1, 1, 1, 0, 1, 0])
  for (const [x, y] of about(50, 0, 20)) assert.ok(covers(one, x, y) <= 1)
})

test('a road comes to the width of the bridge before it, and not where a walk or rails go on beside that', () => {
  const road = (bridge, own, joined = 0) => {
    const layer = layerOf([{ points: [[0, 0], [50, 0], [100, 0]], spans: [BRIDGE, 0, 0, 1, WIDTH, bridge, 0, 1, WIDTH, own, 1, 2] }])
    if (joined) layer.joined = new Map([[0, Uint8Array.of(joined, 0)]])
    return new Joints(layer, UNIT, meetingPoints(layer, UNIT), STATED).inner(0, 1, 1, 20)
  }
  const sides = cut => cut && [cut.looks[0].l[1], cut.looks[0].r[1]].map(v => +v.toFixed(2))
  // wider and narrower than the bridge, a metre on either side: over four metres
  assert.deepEqual([road(120, 100), road(100, 120)].map(sides), [[6, -6], [5, -5]])
  assert.deepEqual([road(120, 100).clear, road(100, 120).clear], [4, 4])
  // beside rails on its right it stays as narrow as it is
  assert.deepEqual(sides(road(120, 100, 10)), [6, -5])
  // the bridge itself ends square
  const layer = layerOf([{ points: [[0, 0], [50, 0], [100, 0]], spans: [BRIDGE, 0, 0, 1, WIDTH, 100, 0, 1, WIDTH, 120, 1, 2] }])
  assert.equal(new Joints(layer, UNIT, meetingPoints(layer, UNIT), STATED).inner(0, 1, -1, 20, true), null)
})

test('a side street reaches under the edge of the wider one and no farther', () => {
  for (const [x, y, code] of [[50, 60, SECONDARY], [20, 45, SECONDARY], [95, 30, SECONDARY], [50, 60, PRIMARY]]) {
    // the later of two streets of one class lies over the earlier, and one of a lower class that is no wider
    // than the other stays under it to its middle
    const main = { points: [[0, 0], [50, 0], [100, 0]], code: code === PRIMARY ? PRIMARY : RESIDENTIAL, spans: [WIDTH, 140, 0, 2] }
    const layer = layerOf([main, { points: [[50, 0], [x, y]], code, spans: [WIDTH, 70, 0, 1] }])
    const { positions, colours } = segmentPart(layer, [1], UNIT, { joints: new Joints(layer, UNIT, meetingPoints(layer, UNIT), STATED), colour: () => [9, 0, 0] }).ground
    let least = Infinity
    for (let v = 0; v < colours.length / 3; v++) least = Math.min(least, -positions[3 * v + 2])
    assert.ok(least > 0 && least < 7, `the end lies ${least} m from the middle of the wider street`)
    const list = triangles(stripsOf(layer))
    const [a, b] = [strip([[0, 0], [100, 0]], 7), strip([[50, 0], [x, y]], 3.5)]
    for (const [px, py] of about(50, 0, 24)) if (a(px, py) || b(px, py)) assert.ok(covers(list, px, py) > 0, `${px}, ${py}`)
  }
})

test('a strip that lies whole under another is left as it is', () => {
  const layer = layerOf([{ points: [[0, 0], [50, 0], [100, 0]] }, { points: [[50, 0], [60, 60]], code: FOOTWAY }, { points: [[0, 0], [-50, 0]] }])
  const joints = new Joints(layer, UNIT, meetingPoints(layer, UNIT), STATED)
  assert.equal(joints.cut(3, 1), null)
  // nor is anything cut where one street goes on straight as another
  assert.equal(joints.cut(5, 1), null)
  assert.equal(joints.cut(4, -1), null)
})

test('a wider street that ends on a narrow one is cut along it', () => {
  const layer = layerOf([{ points: [[0, 0], [100, 0]], code: RESIDENTIAL }, { points: [[50, 0], [90, 40]] }])
  const list = triangles(stripsOf(layer))
  for (const [x, y] of about(50, 0, 20)) {
    // nothing beyond the narrow one, and no notch in the sharp corner
    if (y < -3.55) assert.equal(covers(list, x, y), 0)
    if (y > 3.5 && y < 9 && Math.abs((x - 50) - y) * Math.SQRT1_2 < 6.9) assert.ok(covers(list, x, y) > 0, `${x}, ${y}`)
  }
})

test('the end of a strip is right for every look, on terrain and off it', () => {
  const layer = layerOf([
    { points: [[60, 100], [100, 100]], spans: [WIDTH, 240, 0, 1], oneway: true },
    { points: [[100, 100], [140, 120]], oneway: true },
    { points: [[60, 109], [100, 109], [140, 129]], spans: [WIDTH, 240, 0, 2], oneway: true },
    { points: [[80, 109], [80, 160]], code: RESIDENTIAL },
    { points: [[80, 160], [120, 190]], kind: 2, code: 1 }
  ])
  // the two carriageways a little off their lines in the data
  const fitted = drawnOf(layer, [-1.2, 0, 1.2, 0, 0])
  const own = { natural: ribbonLook(false).half, model: style => modelRoadWidth(style, false) }
  const joints = new Joints(fitted, UNIT, withAdded(meetingPoints(layer, UNIT), fitted), looksOf(own), { only: 'lying' })
  const ground = new Ground({ header: { cell_m: 20, height_unit_m: 0.1, first_point: [0, 0] }, pointsX: 11, pointsY: 11, heights: Int32Array.from({ length: 121 }, (_, k) => 8 * (k % 11) + 5 * Math.floor(k / 11)) }, 20)
  for (const terrain of [false, true]) {
    for (const bend of terrain ? [LEVEL.bend, LEVEL.farBend] : [0]) {
      const on = Object.assign(Object.create(ground), { bend })
      const part = segmentPart(fitted, all(fitted), UNIT, {
        only: 'lying', joints, kind: () => 1, faceKind: 2, widths: widthsOf({ ...own, flat: !terrain }), ...(terrain && { level: { line: (xs, ys, half, rests) => levelLine(xs, ys, on, half, rests), groundAt: (x, y) => ground.heightAt(x, y), face: 99, faceColour: [2, 0, 0] } })
      })
      const packed = terrain ? part.level : part.ground
      LOOKS.forEach((look, k) => {
        const list = triangles(packed, 1, k, packed.asides)
        const half = (f, e) => joints.halves(f, e)[k]
        for (const [f, points, places] of [[0, [[60, 100], [100, 100]], [[99, 100]]], [1, [[100, 100], [140, 120]], [[101, 100.5]]], [3, [[80, 109], [80, 160]], [[80, 130]]], [4, [[80, 160], [120, 190]], [[90, 167.5]]]]) {
          for (const [x, y] of places) assert.ok(covers(list, x, y) > 0, `${look}, feature ${f}`)
          const wide = strip(points, half(f, 0))
          for (const [x, y] of about(...points[0], 6)) if (wide(x, y) && f === 1) assert.ok(covers(list, x, y) > 0, `${look} ${terrain} ${bend}: ${x}, ${y}`)
        }
      })
    }
  }
})

test('decks that share a point are one surface with one outline', () => {
  const lines = {
    bend: [[[0, 0], [40, 0]], [[40, 0], [60, 35]]],
    tee: [[[0, 0], [80, 0]], [[40, 0], [40, 40]]],
    fork: [[[0, 0], [40, 0]], [[40, 0], [80, 10]], [[40, 0], [80, -18]]],
    cross: [[[0, 0], [40, 0]], [[40, 0], [80, 0]], [[40, 0], [40, 40]], [[40, 0], [45, -40]]],
    sharp: [[[0, 0], [120, 0]], [[40, 0], [160, 42]]]
  }
  for (const [name, list] of Object.entries(lines)) {
    for (const codes of [[PRIMARY, PRIMARY, PRIMARY, PRIMARY], [PRIMARY, RESIDENTIAL, RESIDENTIAL, FOOTWAY]]) {
      const layer = layerOf(list.map((points, k) => bridge(name === 'tee' && !k ? [[0, 0], [40, 0], [80, 0]] : points, { code: codes[k] })))
      const packed = bodiesOf(layer)
      const tops = triangles(packed, TOP)
      const halves = codes.map(code => ({ [PRIMARY]: 7, [RESIDENTIAL]: 3.5, [FOOTWAY]: 1 })[code])
      // of a wide deck that comes down to a narrow one the last corner is cut
      const strips = list.map((points, k) => strip(halves[k] > halves[1] ? [points[0], points[1].map((c, n) => c - (n ? 0 : 1))] : points, halves[k]))
      let twice = 0
      let count = 0
      for (const [x, y] of about(40, 0, 26)) {
        const n = covers(tops, x, y)
        count++
        if (n > 1) twice++
        if (strips.some(within => within(x, y))) assert.ok(n > 0, `${name}: a gap at ${x}, ${y}`)
      }
      assert.ok(twice <= 0.002 * count, `${name}: ${twice} of ${count} places are covered twice`)
      // a parapet has a deck on one side of it alone
      const { positions, index, colours } = packed
      for (let t = 0; t < index.length; t += 6) {
        if (colours[3 * index[t]] !== PARAPET) continue
        const [a, b] = [3 * index[t], 3 * index[t + 2]]
        const [ax, ay, bx, by] = [positions[a], -positions[a + 2], positions[b], -positions[b + 2]]
        const long = Math.hypot(bx - ax, by - ay)
        if (long < 0.5 || Math.hypot((ax + bx) / 2 - 40, (ay + by) / 2) > 26) continue
        for (const s of [0.1, 0.5, 0.9]) {
          const [x, y] = [ax + s * (bx - ax), ay + s * (by - ay)]
          const [nx, ny] = [(by - ay) / long * 0.06, (ax - bx) / long * 0.06]
          assert.equal(Math.min(1, covers(tops, x + nx, y + ny)) + Math.min(1, covers(tops, x - nx, y - ny)), 1, `${name}: a parapet inside the deck or beside it at ${x}, ${y}`)
        }
      }
    }
  }
})

test('a way into a deck is open, and the edge beside it railed', () => {
  const layer = layerOf([bridge([[0, 0], [40, 0], [80, 0]]), bridge([[40, 0], [40, 40]], { code: FOOTWAY })])
  const { positions, index, colours } = bodiesOf(layer)
  const railed = (x, y) => {
    for (let t = 0; t < index.length; t += 6) {
      if (colours[3 * index[t]] !== PARAPET) continue
      const [a, b] = [3 * index[t], 3 * index[t + 2]]
      const [ax, ay, dx, dy] = [positions[a], -positions[a + 2], positions[b] - positions[a], positions[a + 2] - positions[b + 2]]
      const s = ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)
      if (s >= 0 && s <= 1 && Math.hypot(ax + s * dx - x, ay + s * dy - y) < 0.01) return true
    }
    return false
  }
  assert.deepEqual([[38.9, 7], [39.1, 7], [40, 7], [40.9, 7], [41.1, 7], [40, -7], [39, 7.2], [41, 7.2], [39, 6]].map(([x, y]) => railed(x, y)), [true, false, false, false, true, true, true, true, false])
})

test('two decks that cross at one height leave their parapets out', () => {
  const layer = layerOf([bridge([[0, 0], [80, 0]], { code: FOOTWAY }), bridge([[40, -30], [40, 30]], { code: FOOTWAY })])
  const list = bodiesOf(layer)
  const xs = []
  for (let v = 0; v < list.colours.length / 3; v++) if (list.colours[3 * v] === PARAPET) xs.push([list.positions[3 * v], -list.positions[3 * v + 2]])
  for (const [x, y] of xs) assert.ok(Math.abs(x - 40) > 0.99 || Math.abs(y) > 0.99, `${x}, ${y}`)
  assert.ok(xs.some(([x, y]) => Math.abs(x - 39) < 0.01 && Math.abs(y - 1) < 0.01))
})

// how much of the parapets of a layer, or of what else stands upright, lies near a place, in metres, by whether deck lies on both
// sides of it, on one or on none
const parapetsOf = (layer, options, [px, py] = [0, 0], reach = Infinity, colour = PARAPET) => {
  const packed = bodiesOf(layer, options)
  const tops = triangles(packed, TOP)
  const { positions, index, colours } = packed
  const out = [0, 0, 0]
  for (let t = 0; t < index.length; t += 6) {
    if (colours[3 * index[t]] !== colour) continue
    const [a, up, b] = [3 * index[t], 3 * index[t + 1], 3 * index[t + 2]]
    if (positions[a] !== positions[up] || positions[a + 2] !== positions[up + 2]) continue
    const [ax, ay, bx, by] = [positions[a], -positions[a + 2], positions[b], -positions[b + 2]]
    const long = Math.hypot(bx - ax, by - ay)
    for (let s = 0.25; s < long; s += 0.5) {
      const [x, y] = [ax + s / long * (bx - ax), ay + s / long * (by - ay)]
      if (Math.hypot(x - px, y - py) > reach) continue
      const [nx, ny] = [(by - ay) / long * 0.1, (ax - bx) / long * 0.1]
      out[Math.min(1, covers(tops, x + nx, y + ny)) + Math.min(1, covers(tops, x - nx, y - ny))] += 0.5
    }
  }
  return { both: out[2], one: out[1] }
}

test('no parapet stands within a deck where two meet that are not cut into one another', () => {
  // a junction up on decks whose joint is given up
  const layer = layerOf([bridge([[-60, 0], [0, 0], [60, 0]]), bridge([[0, 0], [30, 60]], { code: RESIDENTIAL }), bridge([[0, 0], [-25, -60]], { code: RESIDENTIAL })])
  const table = chosenOf(layer)
  const given = { ...table, joined: Uint8Array.from(table.joined, () => 0) }
  const joints = new Joints(layer, UNIT, given, STATED)
  const alone = parapetsOf(layer, { joints: undefined }, [0, 0], 40)
  const { both, one } = parapetsOf(layer, { joints }, [0, 0], 40)
  assert.ok(alone.both > 40, `the test has something to mend: ${alone.both} m`)
  // but for a hand's breadth where an edge goes in under another
  assert.ok(both <= 4, `${both} m of parapet within the deck`)
  // and the outer edges keep theirs
  assert.ok(Math.abs(one - alone.one) <= 3, `${one} m along the edge in place of ${alone.one} m`)
  // nor does the concrete of a side show there as a line: it has the colour of the lanes, and the outer sides keep theirs
  const sides = parapetsOf(layer, { joints }, [0, 0], 40, WALL)
  assert.ok(sides.both <= 4 && Math.abs(sides.one - alone.one) <= 3, JSON.stringify(sides))
})

test('decks that do not meet, or at another height, keep all their parapets', () => {
  const drawn = lines => { const layer = layerOf(lines); return [bodiesOf(layer), bodiesOf(layer, { joints: new Joints(layer, UNIT, chosenOf(layer), STATED) })].map(({ positions }) => positions.length) }
  // two spans side by side, whose widths lie half a metre over one another
  const [alone, together] = drawn([bridge([[-60, 0], [60, 0]]), bridge([[-60, 13.5], [60, 13.5]])])
  assert.equal(together, alone)
  // two that cross, one far above the other
  const [a, b] = drawn([bridge([[-60, 0], [0, 0], [60, 0]]), bridge([[0, -60, 13], [0, 0, 13], [0, 60, 13]])])
  assert.equal(b, a)
})

test('an end is open where something goes on, and closed as far as that leaves it open', () => {
  // the walls that stand across the way at x
  const across = (layer, x) => {
    const { positions, index, colours } = bodiesOf(layer)
    const out = []
    for (let t = 0; t < index.length; t += 3) {
      const at = [0, 1, 2].map(k => 3 * index[t + k])
      if (colours[at[0]] !== TOP && at.every(v => Math.abs(positions[v] - x) < 0.01) && new Set(at.map(v => positions[v + 2].toFixed(2))).size > 1) out.push(at.map(v => positions[v + 1]))
    }
    return out.flat()
  }
  // an end that stands alone is drawn as its line is
  assert.deepEqual(across(layerOf([bridge([[0, 0], [40, 0]])]), 40), [])
  assert.deepEqual(across(layerOf([bridge([[0, 0], [40, 0]]), bridge([[40, 0], [80, 0]])]), 40), [])
  // under a bridge the ramp that follows is closed up to its underside
  const ramp = across(layerOf([bridge([[0, 0], [40, 0]]), { points: [[40, 0, 6.5], [120, 0, 0]] }]), 40)
  assert.deepEqual([Math.min(...ramp), Math.max(...ramp)], [0, 5])
  // a wide deck that goes on as a walk is closed on either side of it
  const steps = across(layerOf([bridge([[0, 0], [40, 0]]), bridge([[40, 0], [80, 0]], { code: FOOTWAY })]), 40)
  assert.equal(Math.max(...steps), 7.5)
})

test('trenches are open into one another, and dark only where a tunnel goes on', () => {
  const portals = lines => segmentPart(layerOf(lines), lines.map((_, f) => f), UNIT, { joints: new Joints(layerOf(lines), UNIT, meetingPoints(layerOf(lines), UNIT), STATED) }).counts.portals
  const first = { points: [[0, 0, 0], [60, 0, -6.5]] }
  assert.equal(portals([first]), 1)
  assert.equal(portals([first, { points: [[60, 0, -6.5], [120, 0, -8]], spans: [TUNNEL, 0, 0, 1] }]), 1)
  assert.equal(portals([first, { points: [[60, 0, -6.5], [120, 0, 0]] }]), 0)
})

test('a deck that begins on another has its height, on terrain too', () => {
  // the ground falls away under the middle of the first one
  const ground = new Ground({ header: { cell_m: 20, height_unit_m: 0.1, first_point: [0, 0] }, pointsX: 11, pointsY: 11, heights: Int32Array.from({ length: 121 }, (_, k) => (k % 11 === 0 || k % 11 === 10 ? 300 : 100)) }, 20)
  const layer = layerOf([bridge([[0, 100], [100, 100], [200, 100]]), bridge([[100, 100], [100, 160]])])
  const bases = new Map()
  const base = f => bases.get(f) ?? bases.set(f, segmentBases(layer, f, UNIT, ground, joints.heldOf(f, (x, y) => ground.surfaceAt(x, y)))).get(f)
  const joints = new Joints(layer, UNIT, meetingPoints(layer, UNIT), STATED, { baseOf: base })
  assert.equal(base(0)[1], 30)
  assert.equal(base(1)[0], 30)
  assert.equal(segmentBases(layer, 1, UNIT, ground)[0], 10)
  const { positions, colours } = bodiesOf(layer, { joints, base })
  const tops = Array.from({ length: colours.length / 3 }, (_, v) => v).filter(v => colours[3 * v] === TOP && Math.abs(positions[3 * v] - 100) < 8 && Math.abs(-positions[3 * v + 2] - 107) < 0.01)
  assert.ok(tops.length >= 2)
  for (const v of tops) assert.ok(Math.abs(positions[3 * v + 1] - 36.5) < 0.01)
})

test('a ramp leaves a road at the height the road has there, not at that of its line', () => {
  // a hump under the middle of the road, whose line has its height from its ends
  const ground = new Ground({ header: { cell_m: 20, height_unit_m: 0.1, first_point: [0, 0] }, pointsX: 11, pointsY: 11, heights: Int32Array.from({ length: 121 }, (_, k) => 100 + 10 * Math.max(0, 5 - Math.abs(k % 11 - 5))) }, 20)
  const layer = layerOf([{ points: [[0, 100], [200, 100]] }, { points: [[100, 100], [100, 160, 6]] }])
  const base = f => segmentBases(layer, f, UNIT, ground, joints.heldOf(f, (x, y) => ground.surfaceAt(x, y)))
  const joints = new Joints(layer, UNIT, meetingPoints(layer, UNIT), STATED, { baseOf: base, levelAt: (x, y) => ground.surfaceAt(x, y) })
  const { looks: [{ l, r }], heights } = joints.cut(2, 1)
  for (const [[x, y], h] of [[l, heights[0]], [r, heights[1]]]) assert.ok(Math.abs(h - ground.surfaceAt(x, 100)) < 0.01 && h >= ground.heightAt(x, y) - 1e-6 && h > 14)
  const { positions: P, colours } = bodiesOf(layer, { joints, base })
  for (let v = 0; 3 * v < P.length; v++) if (colours[3 * v] === TOP) assert.ok(P[3 * v + 1] >= ground.heightAt(P[3 * v], -P[3 * v + 2]) - 0.01)
})

test('a deck that begins on a far wider one is there from where it climbs away', () => {
  const layer = layerOf([bridge([[-100, 0], [0, 0], [400, 0]], { spans: [BRIDGE, 0, 0, 2, WIDTH, 600, 0, 2] }), bridge([[0, 0], [100, 4, 11.5], [300, 12, 16.5]], { code: RESIDENTIAL })])
  const joints = new Joints(layer, UNIT, meetingPoints(layer, UNIT), STATED)
  const { from, heights } = joints.cut(3, 1)
  assert.ok(from < 6, `begins ${from} m on`)
  assert.ok(heights.every(h => Math.abs(h - 6.5) < 0.01))
  const { positions: P, colours } = bodiesOf(layer, { joints })
  // it comes out of the deck without a step
  const own = []
  for (let v = 0; 3 * v < P.length; v++) if (colours[3 * v] === TOP && P[3 * v + 1] > 6.51) own.push(P[3 * v])
  assert.ok(Math.min(...own) < 101 && Math.max(...own) > 299)
})

test('a way that goes on from a landing keeps its height beside a stair that falls from there', () => {
  // a walk comes to the landing, a stair falls from it, a second walk goes on beside the stair
  const layer = layerOf([bridge([[-20, 0], [0, 0]], { code: FOOTWAY }), bridge([[0, 0], [3, 0, 0]], { code: FOOTWAY }), bridge([[0, 0], [20, -12]], { code: FOOTWAY })])
  const joints = new Joints(layer, UNIT, meetingPoints(layer, UNIT), STATED)
  assert.ok(joints.cut(4, 1).heights.every(h => Math.abs(h - 6.5) <= 0.5), `at ${joints.cut(4, 1).heights}`)
})

test('a short way between two decks has the height of each at either end', () => {
  const layer = layerOf([bridge([[0, 0], [50, 0], [100, 0]]), bridge([[0, 30, 12], [50, 30, 12], [100, 30, 12]]), bridge([[50, 0], [50, 15, 0.5], [50, 30, 12]], { code: FOOTWAY })])
  const joints = new Joints(layer, UNIT, meetingPoints(layer, UNIT), STATED)
  const { positions: P, colours } = segmentPart(layer, [2], UNIT, { only: 'standing', joints, colour: () => [1, 0, 0], body: () => [2, 0, 0] }).bodies
  const at = [Infinity, -Infinity].map(() => 0)
  let [low, high] = [Infinity, -Infinity]
  for (let v = 0; 3 * v < P.length; v++) if (colours[3 * v] === 1) { const y = -P[3 * v + 2]; if (y < low) [low, at[0]] = [y, P[3 * v + 1]]; if (y > high) [high, at[1]] = [y, P[3 * v + 1]] }
  // (a walk lies three centimetres over what it crosses)
  assert.ok(Math.abs(at[0] - 6.53) < 0.01 && Math.abs(at[1] - 12.03) < 0.01, `${at}`)
})

// The farthest a drawn corner of the tops, or of the strips, lies from the line [[x, y], ...] of its own feature.
const farthest = (layer, f, points) => {
  const joints = new Joints(layer, UNIT, meetingPoints(layer, UNIT), STATED)
  const { bodies, ground } = segmentPart(layer, [f], UNIT, { joints, colour: () => [1, 0, 0], body: () => [2, 0, 0] })
  let far = 0
  for (const { positions: P } of [bodies, ground]) {
    for (let v = 0; v < P.length; v += 3) {
      far = Math.max(far, Math.min(...points.slice(1).map(([bx, by], k) => {
        const [ax, ay] = points[k]
        const t = Math.max(0, Math.min(1, ((P[v] - ax) * (bx - ax) + (-P[v + 2] - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2 || 1)))
        return Math.hypot(ax + t * (bx - ax) - P[v], ay + t * (by - ay) + P[v + 2])
      })))
    }
  }
  return far
}
const areaOf = layer => {
  const { positions: P, index: I, colours: C } = bodiesOf(layer, { joints: new Joints(layer, UNIT, meetingPoints(layer, UNIT), STATED) })
  let sum = 0
  for (let t = 0; t < I.length; t += 3) {
    if (C[3 * I[t]] !== TOP) continue
    const [a, b, c] = [I[t], I[t + 1], I[t + 2]].map(v => 3 * v)
    sum += Math.abs((P[b] - P[a]) * (P[c + 2] - P[a + 2]) - (P[c] - P[a]) * (P[b + 2] - P[a + 2])) / 2
  }
  return sum
}
const halfOf = code => halfWidth(segmentStyle(1, code), {}, false)
const wide = (metres, edges = 1) => [WIDTH, Math.round(metres * 10), 0, edges]

test('no corner of a deck is thrown to the far end of the one it leaves', () => {
  const [on, off] = [[[51, 88, 4], [134, 112, 4]], [[113.4, 107.7, 4.2], [127, 109.7, 4.2]]]
  assert.ok(farthest(layerOf([bridge(on, { code: 14 }), bridge(off, { code: 14 })]), 1, off) < 8)
  const [by, short] = [[[97.4, 59.4], [102.5, 115]], [[99.6, 95.3], [99.7, 89.8]]]
  const seven = { code: 14, spans: [BRIDGE, 0, 0, 1, ...wide(7)] }
  assert.ok(farthest(layerOf([bridge(by, seven), bridge(short, seven)]), 1, short) < 9)
})

test('a line that has a vertex twice does not meet itself', () => {
  for (const points of [[[84, 113, 13], [113, 94, 13], [113, 94, 13]], [[87, 113, 7], [87, 113, 7], [95, 107, 7], [102, 100, 7]], [[0, 0, 7], [40, 0, 7], [40, 0, 7], [80, 0, 7]]]) {
    const layer = layerOf([bridge(points)])
    const once = layerOf([bridge(points.filter((p, k) => !k || p[0] !== points[k - 1][0]))])
    assert.ok(members(layer).every(point => point.length === 1))
    assert.ok(Math.abs(areaOf(layer) - areaOf(once)) < 0.5, `${areaOf(layer)} of ${areaOf(once)}`)
  }
})

test('a far wider way that turns throws out no corner', () => {
  const cases = [
    [[[104.7, 90.9, 2], [101.1, 100.2]], [[101.1, 100.2], [142.7, 98.5, 4]], [{ code: 8 }, { code: 8, spans: wide(33.9) }], 16.95],
    [[[110.4, 99.2], [103.7, 99.7]], [[110.4, 99.2], [106.3, 92.1], [102.3, 94.1]], [{ code: 5 }, { code: 5, spans: wide(18.4, 2) }], 9.2],
    [[[102.1, 100.3], [101.5, 100.7]], [[102.1, 100.3], [97.8, 76.8]], [{ code: 15 }, { code: 11, spans: wide(20) }], 10]
  ]
  for (const [a, b, more, half] of cases) {
    const layer = layerOf([{ points: a, ...more[0] }, { points: b, ...more[1] }])
    ;[a, b].forEach((points, f) => assert.ok(farthest(layer, f, points) < 1.45 * half, `feature ${f} of half ${half}: ${farthest(layer, f, points)}`))
  }
})

test('a deck that turns back over itself has no hole', () => {
  const code = 15
  const spans = [BRIDGE, 0, 0, 2, ...wide(7.9, 2)]
  const layer = layerOf([bridge([[83.8, 102.5, 4], [67.5, 102.6, 4], [51.3, 102.8, 4]], { code, spans }), bridge([[51.3, 102.8, 4], [67.5, 102.6, 4], [100, 101.3, 4]], { code, spans })])
  const { positions: P, index: I, colours: C } = bodiesOf(layer, { joints: new Joints(layer, UNIT, meetingPoints(layer, UNIT), STATED) })
  const side = (p, q, at) => (q[0] - p[0]) * (at[1] - p[1]) - (q[1] - p[1]) * (at[0] - p[0])
  for (let x = 53; x < 98; x += 1) {
    for (const y of [100, 101.5, 103]) {
      let inside = false
      for (let t = 0; t < I.length && !inside; t += 3) {
        if (C[3 * I[t]] !== TOP) continue
        const [a, b, c] = [0, 1, 2].map(k => [P[3 * I[t + k]], -P[3 * I[t + k] + 2]])
        const sides = [side(a, b, [x, y]), side(b, c, [x, y]), side(c, a, [x, y])]
        inside = sides.every(s => s >= -1e-6) || sides.every(s => s <= 1e-6)
      }
      assert.ok(inside, `nothing at ${x}, ${y}`)
    }
  }
})

test('stairs begin at the edge of a landing', () => {
  const steps = (x, y) => bridge([[0, 0], [x, y, 0]], { code: FOOTWAY })
  const layer = layerOf([steps(-9, 0), steps(9, 0), bridge([[0, 0], [0, 30]], { code: FOOTWAY })])
  const joints = new Joints(layer, UNIT, meetingPoints(layer, UNIT), STATED)
  const [{ main }] = joints.choice(0).groups
  assert.ok(main.some(({ f }) => f === 2))
  for (let f = 0; f < 3; f++) assert.ok(joints.cut(2 * f, 1).heights.every(h => Math.abs(h - 6.5) < 0.01))
})

test('a street that ends where two walks meet is not cut for them', () => {
  const layer = layerOf([
    { points: [[90.1, 101.1], [122.5, 104.2]], code: RESIDENTIAL },
    { points: [[73.8, 102], [125.7, 108.3], [122.5, 104.2]], code: FOOTWAY },
    { points: [[77.4, 95.7], [120.7, 100.7], [122.5, 104.2]], code: FOOTWAY }
  ])
  const joints = new Joints(layer, UNIT, meetingPoints(layer, UNIT), STATED)
  assert.equal(joints.cut(1, -1), null)
  // nor where two streets of its own kind take in its edges, but not its middle
  const streets = layerOf([
    { points: [[0, 0], [60, 0]], code: RESIDENTIAL },
    { points: [[-20, 4.5], [70, 4.5], [60, 0]], code: RESIDENTIAL },
    { points: [[-20, -4.5], [70, -4.5], [60, 0]], code: RESIDENTIAL }
  ])
  const cut = new Joints(streets, UNIT, meetingPoints(streets, UNIT), STATED).cut(1, -1)
  assert.ok(!cut || cut.clear < 12, `${cut?.clear}`)
})

test('a hook at the end of a line does not join it to itself', () => {
  const points = [[94.1, 90.6], [108.4, 122.5], [108.9, 121.4]]
  const layer = layerOf([{ points, code: FOOTWAY, spans: [WIDTH, 30, 0, 2] }])
  assert.ok(members(layer).every(point => point.length === 1))
  // but a line may end on itself farther back
  const ring = layerOf([{ points: [[0, 0], [60, 0], [60, 40], [30, 40], [30, 0]], code: FOOTWAY }])
  assert.ok(members(ring).some(point => point.length === 2))
})

test('who goes on over a crossing is one choice for every look', () => {
  // four alike, of which the ways across and along are equally straight but for a rounding
  const lines = [[[69.4, 100.1], [102.2, 99.7]], [[102.2, 99.7], [530.3, 98.3]], [[103, 14.7], [102.2, 99.7]], [[102.2, 99.7], [101.6, 116.3, 1], [100, 231.7]]]
  const layer = layerOf(lines.map(points => ({ points, oneway: true })))
  const moved = { ...layer, x: layer.x.map((v, k) => v + (k % 3) * 4), y: layer.y.map((v, k) => v - (k % 2) * 4) }
  const table = withChosen(layer, UNIT, meetingPoints(layer, UNIT))
  const mains = [layer, moved].map(l => new Joints(l, UNIT, table, STATED)).map(j => j.choice(j.pointAt(1)).groups[0].main.map(a => a.f))
  assert.deepEqual(mains[0], mains[1])
  assert.equal(mains[0].length, 2)
})

test('an end beside another that goes on the same way begins at its point', () => {
  const code = 1
  const ramp = { points: [[104.6, 84.4, 6.5], [130.5, 1010, 0.7]], code, oneway: true }
  const layer = layerOf([bridge([[105.6, 58.9], [104.6, 84.4]], { code, oneway: true }), bridge([[103.4, 58.9], [104.6, 84.4]], { code }), ramp])
  const joints = new Joints(layer, UNIT, meetingPoints(layer, UNIT), STATED)
  for (const f of [0, 1]) {
    const { positions: P } = segmentPart(layer, [f], UNIT, { only: 'standing', joints, colour: () => [1, 0, 0], body: () => [2, 0, 0] }).bodies
    for (let v = 0; v < P.length; v += 3) assert.ok(-P[v + 2] < 84.4 + 8, `feature ${f} reaches ${-P[v + 2]}`)
  }
})

test('three decks that run into one throw no corner out, and a deck that is there twice keeps its parapets', () => {
  const lines = [{ points: [[83, 96.7, 13], [123.7, 114.2, 13]], code: 1, oneway: true }, bridge([[82.4, 100, 13], [123.7, 114.2, 13]], { code: 1 }), { points: [[123.7, 114.2, 13], [579.7, 810.3, 13]], code: 1, oneway: true }]
  lines.forEach(({ points }, f) => assert.ok(farthest(layerOf(lines), f, points) < 11))
  const twice = [[110, 107.3, 3], [99.9, 100.5, 3]]
  const layer = layerOf([{ points: twice, code: FOOTWAY }, bridge(twice, { code: FOOTWAY })])
  const joints = new Joints(layer, UNIT, meetingPoints(layer, UNIT), STATED)
  for (const f of [0, 1]) assert.deepEqual(joints.mouths(f, 0, 1), { left: [], right: [] })
})

test('a street that leaves another where that gets narrower is cut along the edge that is drawn', () => {
  // the way that goes on is 15 m wide at first, then 7 m
  const layer = layerOf([{ points: [[-60, 0], [0, 0], [40, 0], [200, 0]], spans: [WIDTH, 150, 0, 2, WIDTH, 70, 2, 3] }, { points: [[0, 0], [120, 14]], code: SECONDARY, spans: wide(6) }])
  const joints = new Joints(layer, UNIT, meetingPoints(layer, UNIT), STATED)
  const quads = joints.quads(joints.arm(joints.members[1] - 1, 1), STATED[0], 100, null, true)
  const edge = x => { const q = quads.find(q => q.corners[0] <= x && q.corners[2] >= x); return q.corners[1] + (x - q.corners[0]) / (q.corners[2] - q.corners[0]) * (q.corners[3] - q.corners[1]) }
  // it comes down by a metre in four behind the vertex at 40
  for (const [x, half] of [[20, 7.5], [40, 7.5], [48, 5.5], [56, 3.5], [70, 3.5]]) assert.ok(Math.abs(edge(x) - half) < 0.02, `${edge(x)} at ${x}`)
})

test('a deck that comes in beside another at a flat angle leaves no wedge open', () => {
  // the one that goes on is 10 m wide; the narrower one's outer edge lies a metre outside of it at the point
  const layer = layerOf([bridge([[-100, 0], [0, 0]], { spans: [BRIDGE, 0, 0, 1, WIDTH, 100, 0, 1] }), bridge([[0, 0], [100, 0]], { spans: [BRIDGE, 0, 0, 1, WIDTH, 100, 0, 1] }), bridge([[-90, 6], [0, 0.4]], { spans: [BRIDGE, 0, 0, 1, WIDTH, 106, 0, 1] })])
  const { positions: P, index: I, colours: C } = bodiesOf(layer, { joints: new Joints(layer, UNIT, meetingPoints(layer, UNIT), STATED) })
  const side = (p, q, at) => (q[0] - p[0]) * (at[1] - p[1]) - (q[1] - p[1]) * (at[0] - p[0])
  for (let x = -80; x < -1; x += 1) {
    // from the middle of the one that goes on to just inside the outer edge of the other
    const outer = 0.4 - x * 5.6 / 90 + 5.3
    for (let y = 0; y < outer - 0.1; y += 0.2) {
      let inside = false
      for (let t = 0; t < I.length && !inside; t += 3) {
        if (C[3 * I[t]] !== TOP) continue
        const [a, b, c] = [0, 1, 2].map(k => [P[3 * I[t + k]], -P[3 * I[t + k] + 2]])
        const sides = [side(a, b, [x, y]), side(b, c, [x, y]), side(c, a, [x, y])]
        inside = sides.every(s => s >= -1e-6) || sides.every(s => s <= 1e-6)
      }
      assert.ok(inside, `nothing at ${x}, ${y.toFixed(1)}`)
    }
  }
})

test('a ramp that goes on from a street on a slope ends as level as the street', () => {
  // the ground climbs by four metres in ten across the street
  const ground = new Ground({ header: { cell_m: 20, height_unit_m: 0.1, first_point: [0, 0] }, pointsX: 11, pointsY: 11, heights: Int32Array.from({ length: 121 }, (_, k) => 100 + 80 * Math.floor(k / 11)) }, 20)
  const layer = layerOf([{ points: [[20, 100], [100, 100]] }, { points: [[100, 100], [180, 100, 6]] }])
  const base = f => segmentBases(layer, f, UNIT, ground, joints.heldOf(f, (x, y) => ground.surfaceAt(x, y)))
  const joints = new Joints(layer, UNIT, meetingPoints(layer, UNIT), STATED, { baseOf: base, levelAt: (x, y) => ground.surfaceAt(x, y) })
  assert.ok(joints.cut(2, 1).heights.every(h => Math.abs(h - ground.surfaceAt(100, 100)) < 0.01))
})

test('a deck beside a short one is whole from where that ends', () => {
  const points = [[101.5, 101.5, 13], [130.9, 48.4, 13]]
  const layer = layerOf([bridge(points, { code: 5 }), bridge([[108.9, 89.5, 9.3], [101.5, 101.5, 13], [74.4, 157.9, 0]], { code: 5 })])
  const cut = new Joints(layer, UNIT, meetingPoints(layer, UNIT), STATED).cut(0, 1)
  assert.ok(cut.clear < 20, `${cut.clear}`)
  const { positions: P, index: I, colours: C } = segmentPart(layer, [0], UNIT, { only: 'standing', joints: new Joints(layer, UNIT, meetingPoints(layer, UNIT), STATED), colour: () => [1, 0, 0], body: () => [2, 0, 0] }).bodies
  let area = 0
  for (let t = 0; t < I.length; t += 3) if (C[3 * I[t]] === 1) { const [a, b, c] = [0, 1, 2].map(k => 3 * I[t + k]); area += Math.abs((P[b] - P[a]) * (P[c + 2] - P[a + 2]) - (P[c] - P[a]) * (P[b + 2] - P[a + 2])) / 2 }
  assert.ok(area > 2 * halfOf(5) * (60.7 - 20), `${area}`)
})

test('the parapet stands beyond a joint where nothing comes in', () => {
  const layer = layerOf([{ points: [[80.4, 35.9, 6.5], [94.8, 100, 6.5]], code: 1, oneway: true }, { points: [[87, 33.8, 6.5], [94.8, 100, 6.5]], code: 1, oneway: true }, bridge([[94.8, 100, 6.5], [200.5, 492.3, 2.2]], { code: 1, oneway: true })])
  const { left, right } = new Joints(layer, UNIT, meetingPoints(layer, UNIT), STATED).mouths(2, 0, 1)
  for (const [from, to] of [...left, ...right]) assert.ok(to - from < 8, `open from ${from} to ${to}`)
})

test('a road goes on into its tunnel, however steep, and not into the lane beside it', () => {
  const layer = layerOf([{ points: [[0, 0], [0, 40]] }, { points: [[0, 0], [0, -9, -3.1], [0, -60, -8]], spans: [TUNNEL, 0, 1, 2] }, { points: [[0, 0], [-6, -40]], code: RESIDENTIAL }])
  const joints = new Joints(layer, UNIT, meetingPoints(layer, UNIT), STATED)
  assert.deepEqual(joints.choice(joints.pointAt(0)).groups[0].main.map(({ f }) => f).sort(), [0, 1])
})

test('who goes on does not depend on the order of the lines', () => {
  const lines = [[[-50, 0], [0, 0]], [[0, 0], [50, 0]], [[0, -50], [0, 0]], [[0, 0], [0, 50]], [[0, 0], [40, 40]]].map(points => ({ points }))
  const ways = order => {
    const layer = layerOf(order.map(n => lines[n]))
    const joints = new Joints(layer, UNIT, meetingPoints(layer, UNIT), STATED)
    return joints.choice(joints.pointAt(layer.vertexOffsets[order.indexOf(1)])).groups[0].main.map(({ f }) => order[f]).sort()
  }
  for (const order of [[4, 3, 2, 1, 0], [2, 0, 3, 1, 4], [3, 1, 4, 0, 2]]) assert.deepEqual(ways(order), ways([0, 1, 2, 3, 4]))
})

test('a level floor stays where it is behind a steep end', () => {
  const layer = layerOf([{ points: [[114, 76, -6], [93, 115, -6], [91, 115, 13]], code: FOOTWAY }, bridge([[91, 114, 13], [91, 117, 13]], { code: FOOTWAY })])
  const { positions: P, colours: C } = segmentPart(layer, [0], UNIT, { only: 'standing', joints: new Joints(layer, UNIT, meetingPoints(layer, UNIT), STATED), colour: () => [1, 0, 0], body: () => [2, 0, 0] }).bodies
  for (let v = 0; 3 * v < P.length; v++) if (C[3 * v] === 1 && P[3 * v] > 94.5) assert.ok(Math.abs(P[3 * v + 1] + 6) < 0.05, `${P[3 * v + 1]} at ${P[3 * v]}`)
})

test('what stands has the same vertices in every look', () => {
  // the model look draws walks half as wide again and is made of the vertices of the natural one, by their number
  const looks = [...STATED, { half: (...edge) => 1.5 * halfWidth(...edge) }]
  let seed = 11
  const random = () => (seed = seed * 16807 % 2147483647) / 2147483647
  for (let n = 0; n < 400; n++) {
    const ways = Array.from({ length: 2 + Math.floor(3 * random()) }, () => {
      const points = [[0, 0, 6.5]]
      let turn = 2 * Math.PI * random()
      for (let k = 0; k < 3; k++) { const [x, y] = points.at(-1); const long = 1 + 12 * random(); points.push([x + long * Math.cos(turn), y + long * Math.sin(turn), 6.5]); turn += random() - 0.5 }
      return bridge(random() < 0.5 ? points : points.reverse(), { code: random() < 0.7 ? FOOTWAY : RESIDENTIAL })
    })
    const layer = layerOf(ways)
    const joints = new Joints(layer, UNIT, meetingPoints(layer, UNIT), looks)
    for (const f of all(layer)) {
      const [own, model] = [0, 1].map(look => segmentPart(layer, [f], UNIT, { only: 'standing', joints, look, half: (style, half) => (look ? 1.5 : 1) * half, colour: () => [1, 0, 0], body: () => [2, 0, 0] }).bodies)
      assert.equal(own.positions.length, model.positions.length, `case ${n}, line ${f}`)
      assert.deepEqual(own.index, model.index)
    }
  }
})

test('a bridge keeps its parapets over a road that is drawn far below it', () => {
  // the file has both at one height, but the ground under the ends of the one lies three metres lower
  const lines = [bridge([[0, 0, 2], [60, 0, 2]], { code: FOOTWAY }), bridge([[30, -40, 1.8], [30, 40, 1.8]])]
  const layer = layerOf(lines)
  const open = lower => {
    const joints = new Joints(layer, UNIT, meetingPoints(layer, UNIT), STATED, { baseOf: f => (f ? [10 - lower, 10 - lower] : [10, 10]) })
    return [0, 1].map(f => { const { left, right } = joints.mouths(f, 0, 1); return left.length + right.length })
  }
  assert.ok(open(0).every(n => n > 0))
  assert.deepEqual(open(3), [0, 0])
})

test('a turn of less than a degree leaves no slit in a wide road', () => {
  const turn = 0.95 * Math.PI / 180
  const layer = layerOf([{ points: [[0, 0], [100, 0]] }, { points: [[100, 0], [100 + 100 * Math.cos(turn), 100 * Math.sin(turn)]] }])
  const joints = new Joints(layer, UNIT, meetingPoints(layer, UNIT), STATED)
  const [a, b] = [joints.cut(1, -1), joints.cut(2, 1)]
  assert.deepEqual([a.looks[0].l, a.looks[0].r], [b.looks[0].r, b.looks[0].l])
})

test('the widest way goes on, and is not cut to a point along two narrow ones', () => {
  const deck = (points, width) => bridge(points, { code: 1, spans: [BRIDGE, 0, 0, 1, ...wide(width)] })
  const layer = layerOf([deck([[0, -200], [0, 0]], 16), deck([[0, 0], [-34, 200]], 7), deck([[0, 0], [-60, 190]], 33), deck([[0, 0], [120, 170]], 33)])
  const joints = new Joints(layer, UNIT, meetingPoints(layer, UNIT), STATED)
  assert.deepEqual(joints.choice(joints.pointAt(1)).groups[0].main.map(({ f }) => f).sort(), [0, 2])
})

test('a wide street that ends beside one that bends its way is cut only where that covers it', () => {
  // the one that goes on turns toward the one that ends, which it leaves by one edge far out
  const layer = layerOf([
    { points: [[-10.9, -111.7], [-7.4, -78], [4.6, -40.4], [6.9, -27], [6.2, -14.8], [0, 0]], code: 1, spans: wide(31.1, 5) },
    { points: [[0, 0], [-8.2, 10.1], [-16.1, 15.9], [-27.3, 20.6], [-40.2, 22.3], [-55.2, 19.5], [-61.7, 16.4]], code: 1, spans: wide(31.1, 6) },
    { points: [[-61.7, -12.2], [-48.5, -8.5], [0, 0]], code: 2, spans: wide(28, 2) }
  ])
  // one look has less room for the first
  const looks = [{ half: (style, state, oneway, f) => (f ? halfWidth(style, state, oneway) : 6.15) }, ...STATED]
  const { ground: { positions: P, index: I } } = segmentPart(layer, all(layer), UNIT, { joints: new Joints(layer, UNIT, meetingPoints(layer, UNIT), looks), look: 1, colour: () => [1, 0, 0] })
  const side = (p, q, at) => (q[0] - p[0]) * (at[1] - p[1]) - (q[1] - p[1]) * (at[0] - p[0])
  // along the middle and either half of the one that ends
  for (let s = 1; s < 48; s += 1) {
    for (const w of [-10, -5, 0, 5, 10]) {
      const [x, y] = [-0.985 * s + 0.173 * w, -0.173 * s - 0.985 * w]
      let inside = false
      for (let t = 0; t < I.length && !inside; t += 3) {
        const [a, b, c] = [0, 1, 2].map(k => [P[3 * I[t + k]], -P[3 * I[t + k] + 2]])
        const sides = [side(a, b, [x, y]), side(b, c, [x, y]), side(c, a, [x, y])]
        inside = sides.every(v => v >= -1e-6) || sides.every(v => v <= 1e-6)
      }
      assert.ok(inside, `nothing ${s} m along, ${w} m beside it`)
    }
  }
})

test('a stair that climbs from the middle of a deck begins there, with its parapets', () => {
  const layer = layerOf([bridge([[-40, 0], [0, 0], [40, 0]], { spans: [BRIDGE, 0, 0, 2, ...wide(7, 2)] }), bridge([[0, 0], [1.8, 4.3, 13.6]], { code: FOOTWAY })])
  const joints = new Joints(layer, UNIT, meetingPoints(layer, UNIT), STATED)
  const { from, heights } = joints.cut(3, 1)
  assert.ok(from < 0.3 && heights.every(h => Math.abs(h - 6.5) < 0.3), `${from} ${heights}`)
  assert.deepEqual(joints.mouths(0, 0, 2), { left: [], right: [] })
})

test('no pier stands where the end of a deck is cut away', () => {
  // a wide deck, and a walk that comes in under it at a flat angle, with a pier due on its last metres
  const walk = bridge([[-200, -16], [0, 0]], { code: FOOTWAY })
  const layer = layerOf([bridge([[-200, 0], [0, 0], [200, 0]], { spans: [BRIDGE, 0, 0, 2, ...wide(20, 2)] }), walk])
  const joints = new Joints(layer, UNIT, meetingPoints(layer, UNIT), STATED)
  const { candidates } = segmentPart(layer, [1], UNIT, { only: 'standing', joints, colour: () => [1, 0, 0], body: () => [2, 0, 0] })
  const { looks: [{ sl, sr }] } = joints.cut(4, -1)
  assert.ok((sl + sr) / 2 > 60)
  const piers = placePiers(candidates, [], UNIT)
  assert.ok(piers.length > 3 && piers.every(({ x }) => x < -(sl + sr) / 2))
})

test('a far wider deck that comes in does not run on over the narrow one that goes on', () => {
  const deck = (points, width) => bridge(points, { code: 1, spans: [BRIDGE, 0, 0, 1, ...wide(width)] })
  const layer = layerOf([deck([[0, -200], [0, 0]], 16), deck([[0, 0], [-60, 190]], 33), deck([[0, 0], [120, 170]], 33), deck([[-140, 136], [0, 0]], 33)])
  const joints = new Joints(layer, UNIT, meetingPoints(layer, UNIT), STATED)
  for (const f of [2, 3]) {
    const { positions: P } = segmentPart(layer, [f], UNIT, { only: 'standing', joints, colour: () => [1, 0, 0], body: () => [2, 0, 0] }).bodies
    for (let v = 0; v < P.length; v += 3) assert.ok(-P[v + 2] > -21, `line ${f} reaches ${-P[v + 2]}`)
  }
})

test('a walk that is too short to climb to another stays apart from it', () => {
  // the long one stands on the high ground at its ends; under its middle the ground lies twenty metres lower
  const ground = new Ground({ header: { cell_m: 20, height_unit_m: 0.1, first_point: [0, 0] }, pointsX: 11, pointsY: 11, heights: Int32Array.from({ length: 121 }, (_, k) => (k % 11 === 0 || k % 11 === 10 ? 300 : 100)) }, 20)
  const reached = long => {
    const layer = layerOf([bridge([[0, 100], [100, 100], [200, 100]], { code: FOOTWAY }), { points: [[100, 100, 6.5], [100, 100 + long]], code: FOOTWAY }])
    const bases = new Map()
    const base = f => bases.get(f) ?? bases.set(f, segmentBases(layer, f, UNIT, ground, joints.heldOf(f, (x, y) => ground.surfaceAt(x, y)))).get(f)
    const joints = new Joints(layer, UNIT, meetingPoints(layer, UNIT), STATED, { baseOf: base, levelAt: (x, y) => ground.surfaceAt(x, y) })
    return [base(1)[0], joints.cut(3, 1)]
  }
  assert.equal(reached(60)[0], 30)
  assert.ok(reached(60)[1].heights.every(h => Math.abs(h - 36.5) < 0.5))
  assert.deepEqual(reached(12), [10, null])
})

test('a taper is no longer than twelve metres, and a way that comes down by more than nine on either side has none', () => {
  const clear = (from, to) => {
    const layer = layerOf([{ points: [[0, 0], [100, 0]], spans: wide(from) }, { points: [[100, 0], [300, 0]], spans: wide(to) }])
    return new Joints(layer, UNIT, meetingPoints(layer, UNIT), STATED).cut(2, 1).clear
  }
  assert.deepEqual([clear(31, 15), clear(45, 15)], [12, 0])
})

test('two narrow decks that go on from a wide one leave no wedge between them open', () => {
  const layer = layerOf([bridge([[-60, 0], [0, 0]], { spans: [BRIDGE, 0, 0, 1, ...wide(20)] }), bridge([[0, 0], [80, 6]], { spans: [BRIDGE, 0, 0, 1, ...wide(8)] }), bridge([[0, 0], [80, -6]], { spans: [BRIDGE, 0, 0, 1, ...wide(8)] })])
  const tops = triangles(bodiesOf(layer), TOP)
  // as far as the two overlapped: 8 m wide each and 12 m apart at their ends
  for (let x = 0.5; x < 50; x += 0.5) for (let y = -4 - 0.06 * x + 0.3; y < 4 + 0.06 * x - 0.3; y += 0.4) if (Math.abs(y - 0.075 * x) < 3.9 || Math.abs(y + 0.075 * x) < 3.9) assert.ok(covers(tops, x, y) > 0, `nothing at ${x}, ${y.toFixed(1)}`)
})

test('the end of a walk beside a bend of another does not come out behind it', () => {
  for (const [end, on, code = FOOTWAY] of [
    [[[98.5, 111.8], [99.2, 99.6]], [[100, 64], [100, 99], [36, 98]]],
    [[[96, 95.2], [101.1, 99.7]], [[143.5, 135.8], [101.7, 100.6], [120.7, 50.6]]],
    [[[99, 99], [100, 98]], [[99, 101], [98, 99], [87, 110]], 12]
  ]) assert.ok(farthest(layerOf([{ points: on, code }, { points: end, code }]), 1, end) < 2.3, `${farthest(layerOf([{ points: on, code }, { points: end, code }]), 1, end)} m`)
})

test('no parapet is open beside a deck that does not reach there', () => {
  // the third comes in from ahead, almost straight on: its outer edge would meet the first one's only far behind the point
  const deck = (points, width) => bridge(points, { code: 1, spans: [BRIDGE, 0, 0, 1, ...wide(width)] })
  const layer = layerOf([deck([[-53, -84.8], [0, 0]], 10), deck([[0, 0], [55.9, 82.9]], 16), deck([[78.8, 61.6], [0, 0]], 10.6)])
  const joints = new Joints(layer, UNIT, meetingPoints(layer, UNIT), STATED)
  const { left, right } = joints.mouths(0, 0, 1)
  const back = Math.max(0, ...[...left, ...right].map(([from, to]) => to - from))
  const { positions: P, colours: C } = segmentPart(layer, [2], UNIT, { only: 'standing', joints, colour: () => [1, 0, 0], body: () => [2, 0, 0] }).bodies
  let reach = 0
  for (let v = 0; 3 * v < P.length; v++) if (C[3 * v] === 1) reach = Math.max(reach, (-53 * P[3 * v] + 84.8 * P[3 * v + 2]) / 100)
  assert.ok(back <= reach + 3, `open ${back} m back, the deck reaches ${reach}`)
})

test('a deck whose first piece is short does not run along another that turns away from it', () => {
  for (const [on, from, side, w1, w2] of [
    [[[0, 0], [35, 2], [88, 8]], [[-42, -7], [0, 0]], [[0, 0], [0, -4], [47, 0]], 9, 4],
    [[[0, 0], [8, 48], [-8, 87]], [[44, -67], [0, 0]], [[0, 0], [4, 2], [19, 77]], 9, 4]
  ]) {
    const deck = (points, width) => bridge(points, { spans: [BRIDGE, 0, 0, points.length - 1, ...wide(width, points.length - 1)] })
    const far = farthest(layerOf([deck(on, w1), deck(from, w1), deck(side, w2)]), 2, side)
    assert.ok(far < 4, `${far} m from its line`)
  }
})

// ---- what stays as it is

const chosenOf = (layer, ground = null) => withChosen(layer, UNIT, meetingPoints(layer, UNIT), ground ?? {})
const drawn = (layer, f, options) => { const { bodies, ground, openings } = segmentPart(layer, [f], UNIT, { colour: () => [1, 0, 0], body: () => [2, 0, 0], ranks: 32, ...options }); return [bodies, ground, openings].flatMap(p => [p.positions, p.colours, p.index].map(a => Array.from(a))) }
const asBefore = (layer, f, table = chosenOf(layer)) => assert.deepEqual(drawn(layer, f, { joints: new Joints(layer, UNIT, table, STATED) }), drawn(layer, f))

test('railways are drawn as their lines are, whatever they meet', () => {
  const rail = (points, more = {}) => ({ points, kind: 2, code: 1, ...more })
  const span = points => ({ points: points.map(([x, y]) => [x, y, 6.5]), kind: 2, code: 1, spans: [BRIDGE, 0, 0, points.length - 1] })
  const layer = layerOf([rail([[0, 0], [60, 0]]), rail([[60, 0], [100, 40]]), rail([[60, 0], [120, 3]]), span([[0, 90], [60, 90]]), span([[60, 90], [120, 96]]), span([[30, 90], [100, 80]]), rail([[120, 96, 6.5], [200, 100]]), { points: [[60, -40], [60, 0], [60, 90]] }])
  for (let f = 0; f < 7; f++) asBefore(layer, f)
})

test('an end that lies closed under a wider road is left square, and one that leaves a notch is not', () => {
  const main = { points: [[-60, 0], [0, 0], [60, 0]] }
  const cutOf = (points, more) => { const layer = layerOf([main, { points, ...more }]); return new Joints(layer, UNIT, chosenOf(layer), STATED).cut(3, 1) }
  assert.equal(cutOf([[0, 0], [5, 40]], { code: RESIDENTIAL }), null)
  assert.equal(cutOf([[0, 0], [0, 40]], { code: FOOTWAY }), null)
  // nor one that goes on straight from the end of a road that turns there
  const turns = layerOf([{ points: [[-60, 0], [0, 0], [-1, 40, 4]], code: RESIDENTIAL }, { points: [[0, 0], [0, -40]], code: FOOTWAY }])
  assert.equal(new Joints(turns, UNIT, chosenOf(turns), STATED).cut(3, 1), null)
  assert.equal(cutOf([[0, 0], [0, 40]], {}), null) // of its own class, straight across
  assert.ok(cutOf([[0, 0], [40, 9]], {})) // of its own class, a wedge along it
  assert.ok(cutOf([[0, 0], [30, 30]], { code: RESIDENTIAL, spans: wide(24) })) // wider than it
})

test('off the ground a whole point stays as it is where the old drawing has no fault, or a joint would bring one', () => {
  const joined = (lines, k = 0) => { const layer = layerOf(lines); return chosenOf(layer).joined[k] }
  const walk = (points, more = {}) => bridge(points, { code: FOOTWAY, ...more })
  // two decks in one line, and a ramp square off a road it lies on
  assert.equal(joined([bridge([[0, 0], [60, 0]]), bridge([[60, 0], [120, 0]])]), 0)
  assert.equal(joined([{ points: [[-60, 0], [0, 0], [60, 0]] }, { points: [[0, 0], [0, 60, 5]], code: RESIDENTIAL }]), 0)
  // a stair that begins beside a walk on the ground, and a walk that falls and climbs steeper than any stair where it crosses
  assert.equal(joined([{ points: [[-60, 0], [0, 0], [60, 0]], code: FOOTWAY }, { points: [[0, 0], [20, 6, 6.5]], code: FOOTWAY }]), 0)
  const dips = layerOf([walk([[0, 0], [30, 0], [60, 0]]), bridge([[30, -30], [30, 0], [30, 2, 0.5], [30, 30]], { code: FOOTWAY })])
  assert.equal(chosenOf(dips).joined[new Joints(dips, UNIT, meetingPoints(dips, UNIT), STATED).pointAt(1)], 0)
  // a bend, and a walk that comes into another whose parapet stands across it
  assert.equal(joined([walk([[0, 0], [30, 0]]), walk([[30, 0], [50, 20]])]), 1)
  assert.equal(joined([walk([[0, 0], [30, 0], [60, 0]]), walk([[30, 0], [30, 30]])]), 1)
  // a deck that goes on into one more than nine metres narrower on either side
  const far = width => joined([bridge([[0, 0], [60, 0]], { spans: [BRIDGE, 0, 0, 1, ...wide(60)] }), bridge([[60, 0], [120, 20]], { spans: [BRIDGE, 0, 0, 1, ...wide(width)] })])
  assert.deepEqual([far(44), far(40)], [1, 0])
  // a deck that ends itself while it still lies far in on a wide one
  assert.equal(joined([bridge([[0, 0], [100, 0], [200, 0]], { spans: [BRIDGE, 0, 0, 2, ...wide(40, 2)] }), bridge([[100, 0], [150, 4]], { spans: [BRIDGE, 0, 0, 1, ...wide(6)] })]), 0)
  const layer = layerOf([bridge([[0, 0], [60, 0]]), bridge([[60, 0], [120, 0]])])
  asBefore(layer, 0)
  asBefore(layer, 1)
})

test('a fork of decks whose edge comes out just where one piece follows another stays as it was', () => {
  const deck = (points, width) => bridge(points, { code: 1, spans: [BRIDGE, 0, 0, 2, ...wide(width, 2)] })
  const layer = layerOf([deck([[0, 0], [-15, 0], [-74.5, 8.5]], 14), deck([[0, 0], [5, -0.5], [63.5, -13.5]], 10), deck([[0, 0], [5.5, 0], [65.5, -4.5]], 8)])
  const table = chosenOf(layer)
  assert.equal(table.joined[0], 0)
  // it is that alone: drawn, the edge would find its way
  const good = [true, false].map(wary => {
    const { joined, ...open } = table
    const joints = Object.assign(new Joints(layer, UNIT, open, STATED), { strict: true, wary })
    const [{ main, sides }] = joints.choice(0).groups
    return joints.better(main, sides)
  })
  assert.deepEqual(good, [false, true])
})

test('decks are not joined where that would break an outer edge as it is drawn', () => {
  const deck = (points, width) => bridge(points, { code: 1, spans: [BRIDGE, 0, 0, 1, ...wide(width)] })
  const layer = layerOf([deck([[-53, -84.8], [0, 0]], 10), deck([[0, 0], [55.9, 82.9]], 16), deck([[78.8, 61.6], [0, 0]], 10.6)])
  const table = chosenOf(layer)
  const k = new Joints(layer, UNIT, table, STATED).pointAt(1)
  assert.deepEqual([table.joined[k], Array.from(table.raised)], [1, [k]])
  assert.equal(withoutBreaks(layer, UNIT, table, STATED).joined[k], 1)
  // a look that draws the first narrow and the third wide: their edges have left one another far behind the point
  const other = withoutBreaks(layer, UNIT, table, [STATED[0], { half: (style, state, oneway, f) => [3, 5, 7][f] }])
  assert.deepEqual([other.joined[k], other.raised.length, table.joined[k]], [0, 0, 1])
  // and every deck is drawn as its line is, but for the parapets that would stand within another
  const level = ([ax, ay, bx, by, cx, cy]) => Math.abs((bx - ax) * (cy - ay) - (cx - ax) * (by - ay)) > 1e-6
  const tops = joints => triangles(bodiesOf(layer, { joints }), TOP).filter(level)
  assert.deepEqual(tops(new Joints(layer, UNIT, other, STATED)), tops(undefined))
})

test('no line climbs more than a little to be joined, and no walk is drawn up into a roadway', () => {
  const at = (lift, long, code) => {
    const layer = layerOf([bridge([[-60, 0], [0, 0], [60, 0]], { code }), bridge([[0, 0], [0, long]], { code: FOOTWAY })])
    return chosenOf(layer, { baseOf: f => (f ? [-lift, -lift] : [0, 0, 0]) }).joined[0]
  }
  assert.deepEqual([at(0, 60, PRIMARY), at(0.4, 60, PRIMARY), at(1, 60, PRIMARY)], [1, 1, 0])
  assert.deepEqual([at(1, 60, FOOTWAY), at(1, 12, FOOTWAY), at(4, 300, FOOTWAY)], [1, 0, 0])
})

// The table as the page has it: the ground is level, and every line stands on it.
const judgedOf = (layer, options = {}) => {
  const n = f => layer.vertexOffsets[f + 1] - layer.vertexOffsets[f]
  const flat = f => new Float64Array(n(f))
  return withoutBreaks(layer, UNIT, chosenOf(layer), STATED, { baseOf: flat, baseWith: flat, levelAt: () => 0, ...options })
}

test('a road on the ground that begins wider is not drawn straight past a bend', () => {
  // it comes down from the width of the one before over twelve metres, and bends after four
  const layer = layerOf([{ points: [[-80, 0], [0, 0]], spans: wide(20) }, { points: [[0, 0], [4, 0], [19, 26]], spans: wide(8, 2) }])
  const [joined, alone] = [triangles(stripsOf(layer)), triangles(segmentPart(layer, all(layer), UNIT).ground)]
  for (const [x, y] of about(10, 8, 24)) if (covers(alone, x, y)) assert.ok(covers(joined, x, y) > 0, `${x.toFixed(1)}, ${y.toFixed(1)}`)
})

test('a road on terrain is as wide as ever between a hairpin and an end that is cut', () => {
  // its corner at the hairpin is cut short, and lies nearer to its middle than its edge does
  const layer = layerOf([{ points: [[100, 60], [20, 60], [100, 72]], code: RESIDENTIAL }, { points: [[100, 72], [140, 90]], code: RESIDENTIAL }])
  const ground = new Ground({ header: { cell_m: 20, height_unit_m: 0.1, first_point: [0, 0] }, pointsX: 11, pointsY: 11, heights: Int32Array.from({ length: 121 }, (_, k) => 30 * (k % 2) + 5 * Math.floor(k / 11)) }, 20)
  const fitted = drawnRoads(layer, UNIT)
  const own = { natural: ribbonLook(false).half, model: style => modelRoadWidth(style, false) }
  const partOf = joints => segmentPart(fitted, all(fitted), UNIT, { only: 'lying', joints, kind: () => 1, faceKind: 2, widths: widthsOf({ ...own, flat: false }), level: { line: (xs, ys, half, rests) => levelLine(xs, ys, ground, half, rests), groundAt: (x, y) => ground.heightAt(x, y), face: 99, faceColour: [2, 0, 0] } }).level
  const [joined, alone] = [partOf(new Joints(fitted, UNIT, meetingPoints(layer, UNIT), looksOf(own), { only: 'lying' })), partOf(null)].map(part => triangles(part, 1, 0, part.asides))
  // (but for the outer corner where the two ends meet, which is round)
  for (const [x, y] of about(66, 67, 28)) if (x < 92 && [-0.2, 0.2].every(by => covers(alone, x, y + by))) assert.ok(covers(joined, x, y) > 0, `${x.toFixed(1)}, ${y.toFixed(1)}`)
})

test('a wide road that goes on into a narrow one loses no corner', () => {
  const layer = layerOf([{ points: [[-60, 0], [0, 0]], spans: wide(28) }, { points: [[0, 0], [30, 40]], spans: wide(7) }])
  const [joined, alone] = [triangles(stripsOf(layer)), triangles(segmentPart(layer, [0], UNIT).ground)]
  for (const [x, y] of about(0, 0, 18)) if (covers(alone, x, y)) assert.ok(covers(joined, x, y) > 0, `${x.toFixed(1)}, ${y.toFixed(1)}`)
})

test('a street goes round a corner at which a lane leaves it, not where another street does', () => {
  const corner = code => {
    const layer = layerOf([{ points: [[0, 0], [60, 0]], code: RESIDENTIAL }, { points: [[60, 0], [60, 60]], code: RESIDENTIAL }, { points: [[60, 0], [120, 0]], code }])
    return { layer, list: triangles(laidOf(layer)) }
  }
  const half = segmentStyle(1, RESIDENTIAL).width / 2
  const SERVICE = Array.from({ length: 20 }, (_, code) => code).find(code => segmentStyle(1, code).name === 'service')
  // the outer corner on the far side of the turn lies on the circle: none beyond it, and no notch within
  const round = corner(FOOTWAY).list
  for (const [x, y] of about(60, 0, half + 3)) {
    const away = Math.hypot(x - 60, y)
    if (x > 60.05 && y < -0.05 && away > half + 0.05) assert.equal(covers(round, x, y), y > -1.05 ? covers(round, x, y) : 0, `${x}, ${y}`)
    if (x > 60 && y < 0 && away < 0.85 * half) assert.ok(covers(round, x, y) > 0, `${x}, ${y}`)
  }
  const chosen = code => { const { layer } = corner(code); const table = chosenOf(layer); return [0, 1].map(k => table.features[table.chosen[k] >> 1]).sort() }
  assert.deepEqual(chosen(FOOTWAY), [0, 1])
  assert.deepEqual(chosen(SERVICE), [0, 1])
  // of three alike the two that go straight on do
  assert.deepEqual(chosen(RESIDENTIAL), [0, 2])
})

test('inside a line a sharp turn is round, a slight bend keeps its corner', () => {
  const at = turn => triangles(laidOf(layerOf([{ points: [[0, 0], [60, 0], turn], code: PRIMARY }])))
  const half = segmentStyle(1, PRIMARY).width / 2
  // the outer corner of a right angle, half as far again as the edge
  const sharp = at([60, 60])
  assert.equal(covers(sharp, 60 + 0.9 * half, -0.9 * half), 0)
  for (const [x, y] of about(60, 0, half)) if (Math.hypot(x - 60, y) < 0.9 * half) assert.equal(covers(sharp, x, y), 1, `${x}, ${y}`)
  const slight = at([120, 15])
  assert.ok(covers(slight, 60 + 0.1 * half, -0.98 * half) > 0)
})

test('where a road climbs both corners of a side street lie as high as its edge, and farther on it is level across', () => {
  // the ground climbs a metre in ten to the east
  const heights = Int32Array.from({ length: 41 * 41 }, (_, i) => Math.round((i % 41) * 50))
  const ground = new Ground({ header: { cell_m: 5, height_unit_m: 0.1, first_point: [-20, -20] }, heights: heights.map(h => h / 10), pointsX: 41, pointsY: 41 }, 5)
  const lay = lines => {
    const layer = layerOf(lines)
    const own = [STATED[0], STATED[0], STATED[0]]
    const joints = new Joints(layer, UNIT, chosenOf(layer), own, { only: 'lying' })
    return segmentPart(layer, all(layer), UNIT, { only: 'lying', joints, kind: style => (style.name === 'residential' ? 1 : 3), faceKind: 2, lined: () => false, widths: widthsOf({ natural: (_, half) => half, model: style => style.width, flat: false }), level: { line: (xs, ys, half, rests) => levelLine(xs, ys, ground, half, rests), groundAt: (x, y) => ground.heightAt(x, y), surfaceAt: (x, y) => ground.surfaceAt(x, y), face: 0.5 } }).level
  }
  const part = lay([{ points: [[-80, 0], [0, 0], [80, 0]] }, { points: [[0, 0], [0, -80]], code: RESIDENTIAL }])
  const side = []
  for (let v = 0; v < part.positions.length / 3; v++) if (part.colours[3 * v] === 1) side.push([part.positions[3 * v], -part.positions[3 * v + 2], part.positions[3 * v + 1]])
  const mouth = Math.max(...side.map(p => p[1]))
  const near = side.filter(p => p[1] > mouth - 0.1)
  assert.ok(near.length >= 2)
  for (const [x,, h] of near) assert.ok(Math.abs(h - ground.surfaceAt(x, 0)) < 0.05, `${x}: ${h}`)
  const [low, high] = [Math.min, Math.max].map(of => of(...near.map(p => p[2])))
  assert.ok(high - low > 0.5, `${low} ${high}`)
  for (const [,, h] of side.filter(p => p[1] < -40)) assert.ok(Math.abs(h - ground.surfaceAt(0, 0)) < 0.05, `${h}`)
})

test('a line that gets narrower where it turns sharply goes round the turn as wide as before, and has no wider beginning where a deck begins', () => {
  const taperOf = (points, spans) => {
    const layer = layerOf([{ points, spans }])
    return new Joints(layer, UNIT, meetingPoints(layer, UNIT), STATED).inner(0, 1, 1, 30)
  }
  const widths = [WIDTH, 160, 0, 1, WIDTH, 80, 1, 2]
  assert.ok(taperOf([[0, 0], [50, 0], [100, 10]], widths))
  const [{ l, r, ol, or }] = taperOf([[0, 0], [50, 0], [50, 60]], widths).looks
  // to the left: its inner corner is that of the miter, the outer one lies on a circle of 8 m
  assert.deepEqual([l, ol], [[42, 8], [42, 8]])
  for (const [x, y] of [r, or]) assert.ok(Math.abs(Math.hypot(x - 50, y) - 8) < 1e-6)
  assert.deepEqual(or, [58, 0])
  // two arms that lie side by side stay as they are
  assert.equal(taperOf([[0, 0], [50, 0], [5, 12]], widths), null)
  const high = [[0, 0, 6], [50, 0, 6], [100, 0, 6]]
  assert.ok(taperOf(high, [BRIDGE, 0, 0, 2, ...widths]))
  assert.equal(taperOf(high, [BRIDGE, 0, 1, 2, ...widths]), null)
  // where it turns a little its first square cross-section stands beyond the seam, however little it comes down
  const { clear } = taperOf([[0, 0], [50, 0], [100, 12]], [WIDTH, 164, 0, 1, WIDTH, 160, 1, 2])
  assert.ok(clear > 8.2 * Math.tan(Math.atan2(12, 50) / 2), `${clear}`)
})

test('beside another deck a line is drawn wider only by a joint, up to what leaves it there', () => {
  // the deck goes on beyond the left edge of the narrower stretch, which begins at x = 60
  const at = joint => {
    const layer = layerOf([bridge([[0, 0], [60, 0], [160, 0]], { spans: [BRIDGE, 0, 0, 2, WIDTH, 100, 0, 1, WIDTH, 70, 1, 2] }), bridge([[joint, 0], [joint + 60, 14]], { spans: [BRIDGE, 0, 0, 1, ...wide(5)] })])
    const joints = new Joints(layer, UNIT, meetingPoints(layer, UNIT), STATED)
    const { edges } = joints.facts(0)
    for (let e = 0; e < edges.length; e++) if (edges[e].width === 7) edges[e] = { ...edges[e], joined: 1 }
    const v = [0, 1, 2, 3].find(v => layer.x[v] === 600)
    const { l, r, nl, nr } = joints.inner(0, v, 1, 30).looks[0]
    return [Math.hypot(l[0] - nl[0], l[1] - nl[1]) > 1, Math.hypot(r[0] - nr[0], r[1] - nr[1]) > 1]
  }
  assert.deepEqual([at(60), at(0)], [[true, true], [false, true]])
})

test('a joint that takes away more than it mends is taken back', () => {
  // a road that falls away from a deck to the ground on both sides cannot cover the place it cuts out of it
  const deck = (points, more = {}) => ({ points, spans: [BRIDGE, 0, 0, points.length - 1, ...wide(17, points.length - 1)], ...more })
  const cross = z => layerOf([deck([[0, -80, 9], [0, 0, 9]]), deck([[0, 0, 9], [0, 80, 9]]), { points: [[-60, 0, z], [-7, 0, z], [0, 0, 9]], spans: wide(14, 2) }, { points: [[0, 0, 9], [7, 0, z], [60, 0, z]], spans: wide(14, 2) }])
  const k = layer => new Joints(layer, UNIT, meetingPoints(layer, UNIT), STATED).pointAt(1)
  const [falls, stays] = [cross(1), cross(9)]
  assert.equal(judgedOf(falls).joined[k(falls)], 0)
  assert.equal(judgedOf(stays).joined[k(stays)], chosenOf(stays).joined[k(stays)])
  for (let f = 0; f < 4; f++) asBefore(falls, f, judgedOf(falls))
  // two walks that part, and a stair that turns off one so steeply that a slanted end would stand beside it as a step
  const turn = z => layerOf([bridge([[-40, 0, 6], [0, 0, 6]], { code: FOOTWAY }), bridge([[0, 0, 6], [0, 6, z]], { code: FOOTWAY })])
  const [level, stair] = [turn(5.8), turn(0.5)]
  assert.deepEqual([chosenOf(level).joined[k(level)], judgedOf(level).joined[k(level)]], [1, 1])
  assert.deepEqual([chosenOf(stair).joined[k(stair)], judgedOf(stair).joined[k(stair)]], [1, 0])
})

test('a joint that uncovers a ramp which lies under a bulge of the ground is taken back', () => {
  // a street reaches over the foot of a ramp by its square end; joined it ends at it
  const layer = layerOf([{ points: [[-60, -30, 6], [0, 0, 0]], spans: wide(12) }, { points: [[0, 0], [60, 0]], spans: wide(12) }])
  const k = new Joints(layer, UNIT, meetingPoints(layer, UNIT), STATED).pointAt(1)
  assert.equal(chosenOf(layer).joined[k], 1)
  assert.deepEqual([-1, 0.5].map(bulge => judgedOf(layer, { groundAt: () => bulge }).joined[k]), [1, 0])
})

test('a joint that takes a parapet from within a deck whose own edge has only a kerb is taken back', () => {
  // the lane begins on the road and comes out at its right edge; there the road has a kerb alone, since the lane goes on beside it
  const lines = kerb => {
    const layer = layerOf([bridge([[-90, 0], [0, 0], [90, 0]], { spans: [BRIDGE, 0, 0, 2, ...wide(10, 2)] }), bridge([[0, 0], [90, -14]], { spans: [BRIDGE, 0, 0, 1, ...wide(3)] })])
    const { prototype } = Joints
    const { facts } = prototype
    // (what road-room.js finds of lines beside each other)
    prototype.facts = function (f) {
      const out = facts.call(this, f)
      if (!f && kerb) for (const e of [0, 1]) if (!out.edges[e].joined) out.edges[e] = { ...out.edges[e], joined: 2 }
      return out
    }
    try { return judgedOf(layer).joined[0] } finally { prototype.facts = facts }
  }
  assert.deepEqual([lines(false), lines(true)], [1, 0])
})

test('a line that rises from the ground covers an end there only as far as it lies on it', () => {
  // a lane that ends at a flat angle on a road: along one that lies on the ground it is cut far along, along a ramp only near its foot
  const cutBeside = rise => {
    const layer = layerOf([{ points: [[-40, 0], [0, 0], [3, 0], [90, 0, rise]], spans: wide(14, 3) }, { points: [[0, 0], [60, 14]], spans: wide(5) }])
    const looks = [STATED[0], STATED[0], STATED[0]]
    const [numbers, joints] = [new GroundCuts(new Joints(layer, UNIT, chosenOf(layer), looks, { only: 'lying' })), new Joints(layer, UNIT, chosenOf(layer), looks, { only: 'lying' })]
    const [one, other] = [numbers.cut(4, 1), joints.cut(4, 1)]
    assert.ok(Math.abs((one?.clear ?? 0) - (other?.clear ?? 0)) < 0.01, `${one?.clear} and ${other?.clear}`)
    return other?.clear ?? 0
  }
  const [flat, ramp] = [cutBeside(0), cutBeside(6)]
  assert.ok(flat > 15 && ramp < 6, `${flat.toFixed(1)} and ${ramp.toFixed(1)} m`)
})

test('no square cross-section stands where it would cross that of a bend', () => {
  // the deck leaves another at a flat angle and bends just behind its cut: its strip never folds back over itself
  for (let at = 10; at < 40; at += 1.5) {
    const layer = layerOf([bridge([[-60, 0], [0, 0], [60, 0]], { spans: [BRIDGE, 0, 0, 2, ...wide(10, 2)] }), bridge([[0, 0], [at, 0.45 * at], [at + 30, 0.45 * at + 40]], { spans: [BRIDGE, 0, 0, 2, ...wide(7, 2)] })])
    const own = segmentPart(layer, [1], UNIT, { joints: new Joints(layer, UNIT, meetingPoints(layer, UNIT), STATED), only: 'standing', colour: () => [TOP, 0, 0], body: () => [WALL, 0, 0] }).bodies
    const tops = triangles(own, TOP)
    let twice = 0
    for (const [x, y] of about(at, 0.45 * at, 9, 0.29)) if (covers(tops, x, y) > 1) twice += 0.29 ** 2
    assert.ok(twice < 1, `${twice.toFixed(1)} m2 twice with a bend at ${at}`)
  }
})

test('a line that needs another rank gets a higher one where there is any', () => {
  // the 53rd line has the rank of the 21st, 20 of 32, and is joined with it: one of the two goes up
  const lines = Array.from({ length: 53 }, (_, k) => bridge([[0, 100 * k], [40, 100 * k]]))
  lines[52] = bridge([[40, 2000], [70, 2030]])
  const { ranks } = chosenOf(layerOf(lines))
  assert.notEqual(ranks[20], ranks[52])
  assert.ok(ranks[20] >= 20 && ranks[52] >= 20, `${ranks[20]} and ${ranks[52]}`)
})


test('of two joined lines neither has the rank of the other', () => {
  const lines = Array.from({ length: 34 }, (_, k) => bridge([[0, 100 * k], [40, 100 * k]]))
  lines[32] = bridge([[40, 0], [70, 30]])
  const { ranks } = chosenOf(layerOf(lines))
  assert.notEqual(ranks[0], ranks[32])
  assert.deepEqual([ranks[5], ranks[31], ranks[33]], [5, 31, 1])
})

test('the ends of moved carriageways come together where they are joined, and nowhere else', () => {
  // two bridges end to end, the line of the first lies nearer to the walk beside it
  const layer = layerOf([bridge([[0, 0], [60, 0]], { oneway: true }), bridge([[60, 0], [120, 0]], { oneway: true }), bridge([[0, 6], [60, 6]], { code: FOOTWAY })])
  const fitted = drawnOf(layer, [0.7, 0, 0])
  const ends = Array.from(fitted.x, (at, v) => [at, fitted.y[v], v]).filter(([at, north]) => Math.abs(at - 600) < 1e-6 && north < 40)
  assert.equal(ends.length, 2)
  assert.notEqual(ends[0][1], ends[1][1])
  assert.equal(ends[1][1], 0)
  const table = withAdded(meetingPoints(layer, UNIT), fitted)
  const [first, second] = [[0, -1], [1, 1]].map(([f, dir]) => new Joints(fitted, UNIT, table, STATED).cut(ends[f][2], dir).looks[0])
  assert.deepEqual([first.l, first.r], [second.r, second.l])
  assert.equal(new Joints(fitted, UNIT, { ...table, joined: new Uint8Array(table.starts.length) }, STATED).cut(ends[0][2], -1), null)
})

test('the lines of a road end where it is cut, and bend with it', () => {
  const layer = layerOf([{ points: [[0, 0], [100, 0]] }, { points: [[50, 0], [50, 60]] }, { points: [[50, 60], [90, 90]] }])
  const joints = new Joints(layer, UNIT, meetingPoints(layer, UNIT), STATED)
  const [, side, on] = markedStretches(layer, UNIT, null, null, joints)
  assert.ok(Math.abs(side.points[0].y - 6.5) < 0.01)
  assert.ok(Math.abs(side.start - 6.5) < 0.01)
  assert.ok(side.after && on.before)
  // the edge lines of the two streets meet
  const { positions } = markingGeometry(layer, null, UNIT, null, null, joints).ground
  const corners = []
  for (let v = 0; v < positions.length; v += 3) if (Math.hypot(positions[v] - 50, -positions[v + 2] - 60) < 9 && Math.hypot(positions[v] - 50, -positions[v + 2] - 60) > 6.5) corners.push([positions[v], -positions[v + 2]])
  assert.ok(corners.length >= 8)
  assert.equal(markedStretches(layer, UNIT)[1].points[0].y, 0)
})

// a town of streets, walks and some decks that meet every way there is, as the looks draw it: { layer, table, looks }
function town (seed) {
  let state = seed
  const random = () => ((state = (state * 48271) % 2147483647) / 2147483647)
  const pick = list => list[Math.floor(random() * list.length)]
  const lines = []
  const places = Array.from({ length: 60 }, () => [Math.round(random() * 4000) / 10, Math.round(random() * 4000) / 10])
  for (let n = 0; n < 160; n++) {
    const [a, b] = [pick(places), pick(places)]
    if (a === b || Math.hypot(a[0] - b[0], a[1] - b[1]) > 160) continue
    const points = [a, ...(random() < 0.6 ? [[(a[0] + b[0]) / 2 + 20 * random() - 10, (a[1] + b[1]) / 2 + 20 * random() - 10]] : []), b]
    const spans = random() < 0.2 ? [WIDTH, 30 + Math.round(random() * 200), 0, points.length - 1] : []
    const raised = random() < 0.15
    lines.push({ points: raised ? points.map(([x, y]) => [x, y, 6]) : points, code: pick([PRIMARY, SECONDARY, RESIDENTIAL, RESIDENTIAL, FOOTWAY]), spans: raised ? [BRIDGE, 0, 0, points.length - 1, ...spans] : spans, oneway: random() < 0.3 })
  }
  const given = layerOf(lines)
  // some lie off their lines in the data
  const layer = drawnOf(given, lines.map(() => (random() < 0.4 ? 3 * random() - 1.5 : 0)))
  const looks = looksOf({ natural: ribbonLook(false).half, model: style => modelRoadWidth(style, false) })
  return { layer, looks, table: withoutBreaks(layer, UNIT, withAdded(chosenOf(given), layer), looks.slice(0, 2)) }
}
// a cut as plain numbers, a few digits short of what the machine has
const told = cut => cut && JSON.parse(JSON.stringify([cut.from, cut.clear, cut.guard, cut.slant, cut.rest, cut.looks.map(({ l, r, nl = null, nr = null }) => [l, r, nl, nr]), cut.looks.map(look => cut.looks.indexOf(look))], (_, v) => (typeof v === 'number' ? Number(v.toFixed(7)) + 0 : v)))
// every end of the first `count` features of a layer
function * endsOf (layer, count) {
  for (let f = 0; f < count; f++) {
    for (let p = layer.partOffsets[f]; p < layer.partOffsets[f + 1]; p++) {
      yield [f, layer.vertexOffsets[p], 1]
      yield [f, layer.vertexOffsets[p + 1] - 1, -1]
    }
  }
}

test('the cuts of the ends on the ground are the same worked out in numbers', () => {
  let [cut, seen] = [0, 0]
  for (const seed of [1, 2, 3, 4, 5]) {
    const { layer, table, looks } = town(seed)
    const joints = () => new Joints(layer, UNIT, table, looks, { only: 'lying' })
    const [one, other] = [new GroundCuts(joints()), joints()]
    for (const [f, v, dir] of endsOf(layer, layer.featureCount)) {
      const { heights, v0 } = other.facts(f)
      if (heights[v - v0]) continue
      const expected = told(other.cut(v, dir))
      assert.deepEqual(told(one.cut(v, dir)), expected, `town ${seed}, line ${f}`)
      seen++
      if (expected) cut++
    }
  }
  assert.ok(cut > 200 && seen > cut, `${cut} of ${seen}`)
})

test('two ends that go on into one another under the surface of a junction are not cut', () => {
  const layer = layerOf([{ points: [[0, 0], [50, 0]] }, { points: [[50, 0], [100, 0]], spans: [WIDTH, 60, 0, 1] }])
  const joints = () => new Joints(layer, UNIT, chosenOf(layer), [STATED[0], STATED[0], STATED[0]], { only: 'lying' })
  const cuts = reached => new GroundCuts(joints(), false, reached)
  // the narrower one begins as wide as the other, but not where a surface lies over both ends
  assert.ok(told(cuts(null).cut(2, 1)))
  assert.equal(told(cuts(() => 5).cut(2, 1)) ?? null, null)
  assert.ok(told(cuts((k, m, dir) => (dir > 0 ? 5 : 0)).cut(2, 1)), 'one that lies over one end alone')
})

test('a part of a layer has the cuts of the whole, and holds no more than the lines it meets', () => {
  const { layer, table, looks } = town(7)
  const packed = packLayer(layer)
  const bounds = [0, 1, 2, 3, 4].map(k => Math.floor(layer.featureCount * k / 4))
  tablesOfParts(table, layer, bounds).forEach(({ list, ...own }, k) => {
    const [from, to] = [bounds[k], bounds[k + 1]]
    assert.deepEqual([...list.subarray(0, to - from)], Array.from({ length: to - from }, (_, n) => from + n))
    const part = unpackLayer(cutPacked(packed, from, to, list.subarray(to - from)))
    assert.equal(part.featureCount, list.length)
    const looksHere = looksOf({ natural: ribbonLook(false).half, model: style => modelRoadWidth(style, false) })
    for (const only of ['lying', 'standing']) {
      const n = only === 'lying' ? 3 : 2
      const [here, whole] = [new Joints(part, UNIT, own, looksHere.slice(0, n), { only }), new Joints(layer, UNIT, table, looks.slice(0, n), { only })]
      for (const [f, v, dir] of endsOf(part, to - from)) {
        const at = v - part.vertexOffsets[part.partOffsets[f]] + layer.vertexOffsets[layer.partOffsets[list[f]]]
        assert.deepEqual(told(here.cut(v, dir)), told(whole.cut(at, dir)), `${only}, line ${list[f]}`)
        assert.equal(here.brokenAt(v), whole.brokenAt(at))
        assert.equal(own.ranks[f], table.ranks[list[f]])
      }
    }
  })
})

test('a rank that is new to a line is none of another it is joined with elsewhere', () => {
  // a ring of three decks with the ranks 0, 0 and 16: the one given for the first meeting is that of the third
  const lines = Array.from({ length: 49 }, (_, k) => bridge([[0, 100 * k + 1000], [40, 100 * k + 1000]]))
  lines[0] = bridge([[0, 0], [100, 0]])
  lines[32] = bridge([[100, 0], [50, 80]])
  lines[48] = bridge([[50, 80], [0, 0]])
  const { ranks } = chosenOf(layerOf(lines))
  assert.equal(new Set([ranks[0], ranks[32], ranks[48]]).size, 3)
})

test('a cut line keeps its vertices behind the cut', () => {
  const along = [0, 2, 10, 50]
  assert.deepEqual(stationsOf(along, null, null), along)
  assert.deepEqual(stationsOf(along, { from: 3, clear: 4, guard: true }, null), [3, 4, 10, 50])
  assert.deepEqual(stationsOf(along, { from: 3, clear: 4 }, { from: 1, clear: 41, guard: true }), [3, 9, 49])
  assert.deepEqual(stationsOf(along, { from: 1, clear: 20, keep: true, stops: [5, 20] }, null), [1, 2, 5, 10, 20, 50])
})
