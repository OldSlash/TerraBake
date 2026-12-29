// Tests of viewer/road-room.js: node --test "viewer/**/*.test.mjs"
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { JOINED, fitRoads, withPoints, withRamps } from './road-room.js'
import { streetWidths } from './street-widths.js'
import { KERB_M, PARAPET_M, SUNK_M, edgeStates, segmentGeometry, segmentStyle, halfWidth } from './segments.js'

const UNIT = 0.1
const BRIDGE = 1
const WIDTH = 4
const TRUNK = 2 // codes of the class table in reader.js
const PRIMARY = 3
const FOOTWAY = 11

// lines along x at `y` metres: { y, code, kind, width, high, bridge, oneway, length }
function layerOf (lines) {
  const layer = { featureCount: lines.length, kind: [], block: [], roles: [], partOffsets: [0], vertexOffsets: [0], x: [], y: [], columns: { class: [], subclass: [], spans: [], zs: [], oneway: [] } }
  for (const { y, code = TRUNK, kind = 1, width = 0, high = 65, bridge = true, oneway = true, length = 200 } of lines) {
    layer.kind.push(kind)
    layer.block.push(0)
    layer.roles.push(0)
    layer.x.push(0, length * 10)
    layer.y.push(y * 10, y * 10)
    layer.vertexOffsets.push(layer.x.length)
    layer.partOffsets.push(layer.vertexOffsets.length - 1)
    layer.columns.class.push(code)
    layer.columns.subclass.push(0)
    layer.columns.spans.push([...(bridge ? [BRIDGE, 1, 0, 1] : []), ...(width ? [WIDTH, width * 10, 0, 1] : [])])
    layer.columns.zs.push([high, high])
    layer.columns.oneway.push(oneway)
  }
  return layer
}

// the edges of the band of feature f, half way along: [low y, high y] in metres
function bandOf (layer, f) {
  const edges = edgeStates(layer, f)
  const v = layer.vertexOffsets[layer.partOffsets[f]] + (edges.length >> 1)
  const style = segmentStyle(layer.kind[f], layer.columns.class[f])
  const half = halfWidth(style, edges[edges.length >> 1], layer.columns.oneway[f])
  return [layer.y[v] * UNIT - half, layer.y[v] * UNIT + half]
}
const jointOf = (layer, f) => { const bits = layer.joined.get(f); return bits ? bits[bits.length >> 1] : 0 }

test('a carriageway that states the width of its whole bridge ends at the rails and the walk beside it', () => {
  const given = layerOf([{ y: -5.6, width: 30.5 }, { y: 0.3, kind: 2, code: 3, oneway: false }, { y: -12.1, code: FOOTWAY, oneway: false }])
  const before = JSON.stringify(given)
  const fit = fitRoads(given, UNIT)
  assert.equal(JSON.stringify(given), before)
  const [low, high] = bandOf(fit, 0)
  assert.ok(low > -12.1 && low < -11, `south edge at ${low}`)
  assert.ok(high > -2.1 && high < -0.7, `north edge at ${high}`)
  assert.equal(jointOf(fit, 0), (JOINED.left + JOINED.right) * (1 + JOINED.up))
  assert.equal(jointOf(fit, 2) & JOINED.left, JOINED.left)
})

// trees in a row along x: every `step` metres from `from` to `to`, at `y`
const rowOf = (...rows) => {
  const at = rows.flatMap(({ y, from = 0, to = 200, step = 10 }) => Array.from({ length: Math.floor((to - from) / step) + 1 }, (_, k) => [from + k * step, y]))
  return { featureCount: at.length, partOffsets: at.map((_, f) => f).concat(at.length), vertexOffsets: at.map((_, f) => f).concat(at.length), x: at.map(p => Math.round(p[0] * 10)), y: at.map(p => Math.round(p[1] * 10)) }
}

test('a stated width ends at a row of trees: at a planted median, and of a walk at the trees along the kerb', () => {
  // two carriageways that each state the width of the whole street, with trees between them
  const given = layerOf([{ y: -8, width: 30, high: 0, bridge: false }, { y: 8, width: 30, high: 0, bridge: false }])
  const bands = trees => [0, 1].map(f => bandOf(fitRoads(given, UNIT, trees), f))
  const [[, bare]] = bands(null)
  assert.ok(bare > -1, `they meet in the middle without trees: ${bare}`)
  const [[, low], [high]] = bands(rowOf({ y: -1.5 }, { y: 1.5 }))
  assert.ok(low <= -2 && low > -3.5 && high >= 2 && high < 3.5, `the trees stand between ${low} and ${high}`)
  const walk = layerOf([{ y: 0, code: FOOTWAY, width: 7.6, high: 0, bridge: false, oneway: false }])
  assert.deepEqual(bandOf(fitRoads(walk, UNIT, null), 0), [-3.8, 3.8])
  assert.deepEqual(bandOf(fitRoads(walk, UNIT, rowOf({ y: 2.7 })), 0).map(v => Math.round(10 * v) / 10), [-2.1, 2.1])
})

// how far roads on the ground reach (street-widths.js), and where they lie then
const onGround = (lines, trees) => {
  const layer = layerOf(lines)
  const fit = fitRoads(layer, UNIT, trees, streetWidths(layer, UNIT))
  return lines.map((_, f) => bandOf(fit, f).map(v => Math.round(10 * v) / 10))
}

test('a row of trees along a street ends it on their side, and on the other it reaches as far as before', () => {
  const road = { y: 0, width: 30, high: 0, bridge: false }
  const [[south, north]] = onGround([road], null)
  const [[low, high]] = onGround([road], rowOf({ y: 6 }))
  assert.ok(high < north - 0.5 && high > 4.5 && high < 6, `from ${north} to ${high}`)
  assert.ok(Math.abs(low - south) < 0.11, `from ${south} to ${low}`)
})

test('no other trees make a road narrower: one alone, some at its end, those beside it, and none a road as wide as its class or a bridge', () => {
  const widthOf = (line, trees) => onGround([line], trees)[0]
  const wide = { y: 0, width: 30, high: 0, bridge: false }
  for (const trees of [rowOf({ y: 6, from: 100, to: 100 }), rowOf({ y: 6, to: 40 }), rowOf({ y: 17 }), rowOf({ y: 1 })]) assert.deepEqual(widthOf(wide, trees), widthOf(wide, null))
  const plain = { ...wide, width: 0 }
  assert.deepEqual(widthOf(plain, rowOf({ y: 2 })), widthOf(plain, null))
  assert.deepEqual(widthOf({ y: 0, width: 30 }, rowOf({ y: 8 })), [-15, 15])
  // and never narrower than most of its class
  const least = segmentStyle(1, TRUNK).width / 4
  const [low, high] = widthOf(wide, rowOf({ y: 0.85 * least }, { y: -0.85 * least }))
  assert.ok(high - low >= 1.6 * least - 0.1 && high - low < 1.7 * least, `${low} to ${high}`)
})

test('two carriageways with water between them stay two decks', () => {
  const fit = fitRoads(layerOf([{ y: -10, width: 8 }, { y: 10, width: 8 }]), UNIT)
  assert.deepEqual([bandOf(fit, 0), bandOf(fit, 1)], [[-14, -6], [6, 14]])
  assert.deepEqual([jointOf(fit, 0), jointOf(fit, 1)], [0, 0])
})

test('a bridge has the width the file gives it, and two that would lie over one another meet between their lines', () => {
  assert.deepEqual(bandOf(fitRoads(layerOf([{ y: 0, width: 17.3 }]), UNIT), 0), [-8.65, 8.65])
  const fit = fitRoads(layerOf([{ y: -5, width: 14 }, { y: 5, width: 14 }]), UNIT)
  assert.ok(Math.abs(bandOf(fit, 0)[1] - bandOf(fit, 1)[0]) < 0.15, `${bandOf(fit, 0)} ${bandOf(fit, 1)}`)
  assert.ok(Math.abs(bandOf(fit, 0)[1]) < 0.15)
})

test('a walk beside the roadway on one bridge joins it, one a level higher does not', () => {
  const near = fitRoads(layerOf([{ y: 0, width: 17.3 }, { y: 13, width: 2, code: FOOTWAY, oneway: false }]), UNIT)
  assert.ok(jointOf(near, 0) && jointOf(near, 1))
  assert.ok(bandOf(near, 1)[0] - bandOf(near, 0)[1] < 0.15, `${bandOf(near, 0)} ${bandOf(near, 1)}`)
  const over = fitRoads(layerOf([{ y: 0, width: 17.3 }, { y: 13, width: 2, code: FOOTWAY, oneway: false, high: 130 }]), UNIT)
  assert.equal(jointOf(over, 1), 0)
})

test('a deck high above another road keeps its width', () => {
  const fit = fitRoads(layerOf([{ y: 0, width: 20, high: 200 }, { y: 6, high: 0, bridge: false }]), UNIT)
  assert.deepEqual(bandOf(fit, 0), [-10, 10])
})

test('on the ground a road gives way to its neighbour, a road alone keeps the width it states', () => {
  const ground = { bridge: false, high: 0, width: 30 }
  const fit = fitRoads(layerOf([{ y: -6, ...ground }, { y: 6, ...ground }, { y: 500, ...ground }]), UNIT)
  assert.ok(bandOf(fit, 0)[1] < 6 && bandOf(fit, 1)[0] > -6)
  assert.deepEqual(bandOf(fit, 2), [485, 515])
  assert.equal(fit.counts.narrowed, 2)
  assert.equal(fit.joined.size, 0)
})

test('points come only on long edges of decks off the ground, with their heights and spans', () => {
  const layer = layerOf([{ y: 0, width: 8, length: 120 }, { y: 50, bridge: false, high: 0 }, { y: 90, high: 0 }])
  layer.columns.zs[0] = [0, 80]
  const out = withPoints(layer, UNIT)
  assert.deepEqual([...out.x.slice(0, 5)], [0, 300, 600, 900, 1200])
  assert.deepEqual(out.columns.zs[0], [0, 20, 40, 60, 80])
  assert.deepEqual(out.columns.spans[0], [BRIDGE, 1, 0, 4, WIDTH, 80, 0, 4])
  assert.deepEqual([...out.vertexOffsets], [0, 5, 7, 9])
})

test('where decks join stands a kerb or nothing, on the open side a parapet; the carriageway lies lower', () => {
  const layer = layerOf([{ y: 0 }])
  const tops = joined => {
    const { bodies } = segmentGeometry(joined === undefined ? layer : { ...layer, joined: new Map([[0, Uint8Array.of(joined)]]) }, [0], UNIT)
    const { positions } = bodies
    let left = -Infinity; let right = -Infinity
    for (let i = 0; i < positions.length; i += 3) {
      if (positions[i + 2] < -1) left = Math.max(left, positions[i + 1]) // y is up, z is south
      if (positions[i + 2] > 1) right = Math.max(right, positions[i + 1])
    }
    return [left, right]
  }
  const open = tops()
  assert.ok(Math.abs(open[0] - open[1]) < 1e-4)
  const kerb = tops(JOINED.left)
  assert.ok(Math.abs(open[0] - kerb[0] - (PARAPET_M - KERB_M + SUNK_M)) < 0.02, `${open} ${kerb}`)
  const under = tops(JOINED.left * (1 + JOINED.up))
  assert.ok(under[0] < kerb[0])
  assert.ok(Math.abs(under[1] - kerb[1]) < 1e-4)
})

// a road of the class trunk, both ways, up a slope in turns whose stretches lie `apart` metres from one another
const turns = apart => {
  const layer = layerOf([{ y: 0, bridge: false, high: 0, oneway: false }])
  const points = [[0, 0], [100, 0], [100 + apart / 2, apart / 2], [100, apart], [0, apart], [-60, 60 + apart]]
  Object.assign(layer, { x: points.map(p => 10 * p[0]), y: points.map(p => 10 * p[1]), vertexOffsets: [0, points.length] })
  layer.columns.zs = [points.map(() => 0)]
  return layer
}

test('a road that runs back beside itself in tight turns is as narrow as they leave it room, all of it', () => {
  const wide = 2 * halfWidth(segmentStyle(1, TRUNK), { width: 0 }, false)
  const widths = layer => edgeStates(fitRoads(layer, UNIT), 0).map(s => s.width)
  assert.deepEqual(widths(turns(wide - 3)), new Array(5).fill(wide - 5))
  // but never narrower than half its class, and as wide as ever where it has room
  assert.deepEqual(widths(turns(4)), new Array(5).fill(wide / 2))
  assert.deepEqual(widths(turns(wide + 3)), new Array(5).fill(0))
  // stretches of a bridge lie above one another
  const bridge = turns(wide - 3)
  bridge.columns.spans[0] = [BRIDGE, 1, 0, 5]
  bridge.columns.zs = [[65, 65, 65, 65, 65, 65]]
  assert.ok(widths(bridge).every(width => width === 0 || width >= wide))
})

test('a ramp of an expressway is as wide down to the junction as on its bridge, no other road is', () => {
  // 100 m on a bridge of 5 m, then 100 m on the ground without a stated width
  const ramp = more => {
    const layer = layerOf([{ y: 0, high: 0, bridge: false, ...more }])
    Object.assign(layer, { x: [0, 1000, 2000], y: [0, 0, 0], vertexOffsets: [0, 3] })
    layer.columns.spans[0] = [BRIDGE, 1, 0, 1, WIDTH, 50, 0, 1]
    layer.columns.zs[0] = [65, 0, 0]
    return layer
  }
  const widths = layer => edgeStates(withRamps(layer), 0).map(state => state.width)
  assert.deepEqual(widths(ramp({})), [5, 5])
  // a road in two directions, and one of a lesser class
  assert.deepEqual(widths(ramp({ oneway: false })), [5, 0])
  assert.deepEqual(widths(ramp({ code: PRIMARY })), [5, 0])
  // the bridge that is wider than the class tells nothing of the way on the ground
  const wide = ramp({})
  wide.columns.spans[0][5] = 300
  assert.deepEqual(widths(wide), [30, 0])
})

// a deck of both directions `wide` metres wide that comes from the east, and two carriageways of 7 m that go on to the west
const forkOf = (wide, turn = 20) => {
  const layer = layerOf([{ y: 0, width: wide, oneway: false }, { y: 0, width: 7 }, { y: 0, width: 7 }])
  Object.assign(layer, { x: [2000, 0, 0, -1500, -1500, 0], y: [0, 0, 0, -10 * turn, 10 * turn, 0] })
  return withPoints(layer, UNIT)
}
const lineOf = (layer, f) => {
  const [from, to] = [0, 1].map(k => layer.vertexOffsets[layer.partOffsets[f + k]])
  return Array.from({ length: to - from }, (_, k) => [layer.x[from + k] * UNIT, layer.y[from + k] * UNIT])
}

test('where a deck of both directions parts, each carriageway begins at its half and comes back to its own line', () => {
  const given = forkOf(14)
  const fit = fitRoads(given, UNIT)
  const [out, back] = [lineOf(fit, 1), lineOf(fit, 2).reverse()]
  for (const [line, side] of [[out, -1], [back, 1]]) {
    assert.ok(Math.abs(line[0][0]) < 0.01 && Math.abs(line[0][1] - side * 3.5) < 0.01, `${line[0]}`)
    assert.ok(Math.abs(line[1][1] - side * (3.5 / 2 + 4)) < 0.1, `${line[1]}`)
    // from 60 m on as the file has it
    const own = lineOf(given, side < 0 ? 1 : 2)
    if (side > 0) own.reverse()
    line.forEach((p, k) => { if (k > 1) assert.ok(Math.hypot(p[0] - own[k][0], p[1] - own[k][1]) < 0.01) })
  }
  assert.deepEqual(lineOf(fit, 0), lineOf(given, 0))
  // not where they are far narrower than the deck or as wide, and not at a crossing, which has a surface of its own
  for (const other of [forkOf(20), forkOf(8), forkOf(14, 120)]) assert.deepEqual(lineOf(fitRoads(other, UNIT), 1), lineOf(other, 1))
})
