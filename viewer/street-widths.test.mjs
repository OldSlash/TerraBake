// Tests of viewer/street-widths.js: node --test "viewer/**/*.test.mjs"
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { STREET, streetWidths } from './street-widths.js'
import { fitRoads } from './road-room.js'
import { edgeStates, halfWidth, segmentStyle } from './segments.js'

const UNIT = 0.1
// codes of the class table in reader.js
const [MOTORWAY, TRUNK, PRIMARY, RESIDENTIAL, SERVICE, FOOTWAY] = [1, 2, 3, 6, 8, 11]
const [BRIDGE, TUNNEL, WIDTH] = [1, 2, 4] // kinds of spans
const LINK = 1
const wide = code => segmentStyle(1, code).width

// lines along x at `y` metres, from `from` to `to`, or through `points`: { code, kind, width, oneway, link, bridge, high }
function layerOf (lines) {
  const layer = { featureCount: lines.length, kind: [], block: [], roles: [], partOffsets: [0], vertexOffsets: [0], x: [], y: [], columns: { class: [], subclass: [], spans: [], zs: [], oneway: [] } }
  for (const { y = 0, from = 0, to = 200, points = [[from, y], [to, y]], code = PRIMARY, kind = 1, width = 0, oneway = true, link = false, spans = null, high = 0 } of lines) {
    layer.kind.push(kind)
    layer.block.push(0)
    layer.roles.push(0)
    for (const [px, py] of points) {
      layer.x.push(px * 10)
      layer.y.push(py * 10)
    }
    layer.vertexOffsets.push(layer.x.length)
    layer.partOffsets.push(layer.vertexOffsets.length - 1)
    layer.columns.class.push(code)
    layer.columns.subclass.push(link ? LINK : 0)
    layer.columns.spans.push(spans ?? (width ? [WIDTH, width * 10, 0, points.length - 1] : []))
    layer.columns.zs.push(points.map(() => high))
    layer.columns.oneway.push(oneway)
  }
  return layer
}
const walk = (y, more = {}) => ({ y, code: FOOTWAY, oneway: false, ...more })

// the houses with these rings, in metres: { ring, kind, low }
const housesOf = list => {
  const layer = { featureCount: list.length, kind: list.map(h => h.kind ?? 0), partOffsets: [0], vertexOffsets: [0], x: [], y: [], columns: { min_height_dm: list.map(h => h.low ?? 0) } }
  for (const { ring } of list) {
    for (const [x, y] of ring) {
      layer.x.push(x * 10)
      layer.y.push(y * 10)
    }
    layer.vertexOffsets.push(layer.x.length)
    layer.partOffsets.push(layer.vertexOffsets.length - 1)
  }
  return [layer]
}
const box = (x0, y0, x1, y1, more = {}) => ({ ring: [[x0, y0], [x1, y0], [x1, y1], [x0, y1]], ...more })

// how far each road reaches to its left and its right, as pairs
const sidesOf = (lines, houses = []) => {
  const sides = streetWidths(layerOf(lines), UNIT, housesOf(houses))
  return lines.map((_, f) => [sides[2 * f], sides[2 * f + 1]])
}
const sum = ([l, r]) => l + r
const near = (a, b, by = 0.05) => assert.ok(Math.abs(a - b) <= by, `${a} is not ${b}`)

// the drawn band of a road along x at the edge with the number e: [low y, high y] in metres
const bandOf = (layer, f, e = 0) => {
  const half = halfWidth(segmentStyle(layer.kind[f], layer.columns.class[f]), edgeStates(layer, f)[e], layer.columns.oneway[f])
  const y = layer.y[layer.vertexOffsets[layer.partOffsets[f]] + e] * UNIT
  return [y - half, y + half]
}

test('a carriageway that states the width of its whole street is as wide as its class lets it be, and leaves the median', () => {
  // two that run against one another, 16 m apart, of which one states 30 m
  const [one, other] = sidesOf([{ y: 0, width: 30 }, { points: [[200, 16], [0, 16]], width: 30 }])
  assert.ok(sum(one) < STREET.most * wide(PRIMARY) + 0.01 && sum(one) >= STREET.half * wide(PRIMARY), `${one}`)
  // towards the other one a strip is left between them
  assert.ok(16 - one[0] - other[0] >= STREET.strip[0] - 0.01, `${16 - one[0] - other[0]} m between them`)
})

test('the width of a whole square on one line is not that of its road: it is about as wide as the pieces before and after it', () => {
  const lines = [{ to: 60, width: 7 }, { from: 60, to: 120, width: 47 }, { from: 120, to: 200, width: 10 }]
  const sides = sidesOf(lines)
  assert.ok(sum(sides[1]) >= 7 && sum(sides[1]) <= 13, `${sides[1]}`)
  // the narrower ones are believed, and stay as they are
  assert.deepEqual([sides[0], sides[2]].map(s => sum(s) === 0 || sum(s) <= 10), [true, true])
})

test('a stated width far too small gives way to the kerbs that the walks on both sides show', () => {
  const [one] = sidesOf([{ y: 0, width: 4.5 }, walk(7), walk(-7)])
  for (const side of one) near(side, 7 - 0.2 * 7)
  // one that is a little narrower than the walks say is believed
  assert.deepEqual(sidesOf([{ y: 0, width: 7 }, walk(5.5), walk(-5.5)])[0], [0, 0])
})

test('a street that states nothing ends before the walk on either side, each by itself, and its line is moved to the middle', () => {
  const lines = [{ code: RESIDENTIAL, oneway: false }, walk(8), walk(-4)]
  const [[left, right]] = sidesOf(lines)
  near(left, 8 - 1.6)
  near(right, 4 - 1)
  const layer = layerOf(lines)
  const fit = fitRoads(layer, UNIT, null, streetWidths(layer, UNIT))
  const [low, high] = bandOf(fit, 0)
  near(low, -right, 0.11)
  near(high, left, 0.11)
})

test('a walk far beyond the usual kerb goes its own way, and so does one behind another road or on another level', () => {
  const alone = sidesOf([{ code: RESIDENTIAL, oneway: false }])[0]
  assert.deepEqual(sidesOf([{ code: RESIDENTIAL, oneway: false }, walk(15.5)])[0], alone)
  assert.deepEqual(sidesOf([{ code: RESIDENTIAL, oneway: false }, walk(8, { high: 65 })])[0], alone)
  const [behind] = sidesOf([{ code: RESIDENTIAL, oneway: false }, { y: 9, code: RESIDENTIAL, oneway: false }, walk(12)])
  assert.ok(behind[0] <= 4.5 + 1e-9, `${behind}`)
})

test('a walk beside the street before tells of its kerb where it has none, three stretches on', () => {
  const pieces = [0, 1, 2, 3, 4].map(n => ({ from: 50 * n, to: 50 * n + 50, code: RESIDENTIAL, oneway: false }))
  // cross streets keep them apart
  const cross = [1, 2, 3, 4].flatMap(n => [-40, 40].map(y => ({ points: [[50 * n, 0], [50 * n, y]], code: RESIDENTIAL, oneway: false })))
  const sides = sidesOf([...pieces, ...cross, walk(8, { to: 50 }), walk(-8, { to: 50 })])
  for (const n of [1, 2, 3]) assert.deepEqual(sides[n].map(v => v.toFixed(6)), sides[0].map(v => v.toFixed(6)))
  assert.notEqual(sides[4][0].toFixed(6), sides[0][0].toFixed(6))
})

test('a short stretch at a crossing goes by the street it goes on in, not by the walks of the crossing', () => {
  const street = { code: RESIDENTIAL, oneway: false }
  // between them two streets cross, 20 m apart
  const lines = [{ ...street, to: 100 }, { ...street, from: 100, to: 120 }, { ...street, from: 120, to: 220 }, ...[100, 120].flatMap(x => [-40, 40].map(y => ({ ...street, points: [[x, 0], [x, y]] }))), walk(9, { from: 100, to: 120 }), walk(-9, { from: 100, to: 120 })]
  const sides = sidesOf(lines)
  assert.deepEqual(sides[1], sides[0])
  // but alone such a stretch goes by its walks
  const [alone] = sidesOf([{ ...street, from: 100, to: 120 }, walk(9, { from: 100, to: 120 }), walk(-9, { from: 100, to: 120 })])
  near(sum(alone), 2 * (9 - 1.8))
})

test('between two junctions a street has one width, whatever its lines run in', () => {
  // two lines that meet end to end, the second drawn the other way, a walk beside the first alone
  const lines = [{ to: 60, code: RESIDENTIAL, oneway: false }, { points: [[200, 0], [60, 0]], code: RESIDENTIAL, oneway: false }, walk(7, { to: 60 }), walk(-7, { to: 60 })]
  const [a, b] = sidesOf(lines)
  near(a[0], b[1], 1e-9)
  near(a[1], b[0], 1e-9)
})

test('a street of one direction alone is wider than half of its class, a ramp and a motorway are not', () => {
  const alone = (code, more = {}) => sum(sidesOf([{ code, ...more }])[0])
  near(alone(RESIDENTIAL), STREET.one * wide(RESIDENTIAL))
  near(alone(PRIMARY), STREET.one * wide(PRIMARY))
  near(alone(PRIMARY, { link: true }), STREET.half * wide(PRIMARY))
  near(alone(MOTORWAY), STREET.half * wide(MOTORWAY))
  near(alone(RESIDENTIAL, { oneway: false }), wide(RESIDENTIAL))
})

test('no gap opens between a motorway whose stated width is doubted and the ramp beside it', () => {
  // the motorway states 30 m, the ramp runs 12 m beside it
  const lines = [{ code: MOTORWAY, width: 30 }, { y: -12, code: MOTORWAY, link: true, width: 5 }]
  const layer = layerOf(lines)
  const fit = fitRoads(layer, UNIT, null, streetWidths(layer, UNIT))
  const [low] = bandOf(fit, 0)
  const [, high] = bandOf(fit, 1)
  assert.ok(low <= high + 0.11, `${low - high} m between them`)
  // one farther off is another road
  const apart = layerOf([lines[0], { ...lines[1], y: -24 }])
  const far = fitRoads(apart, UNIT, null, streetWidths(apart, UNIT))
  assert.ok(bandOf(far, 0)[0] - bandOf(far, 1)[1] > 3)
})

test('an expressway takes no kerb from a walk, and has a shoulder on its outer side', () => {
  const twins = [{ y: 0, code: TRUNK, width: 30 }, { points: [[200, 18], [0, 18]], code: TRUNK, width: 30 }]
  const sides = sidesOf(twins)
  assert.deepEqual(sidesOf([...twins, walk(-14)])[0], sides[0])
  assert.ok(sides[0][1] > sides[0][0], `${sides[0]}`)
  // and a width it states that is narrower than its class is believed, however far off a walk is
  assert.deepEqual(sidesOf([{ code: TRUNK, width: 7 }, walk(9), walk(-9)])[0], [0, 0])
})

test('a street ends before the bed of rails beside it, and those in it do not make it narrow', () => {
  const street = { code: RESIDENTIAL, oneway: false }
  const alone = sidesOf([street])[0]
  const rails = y => ({ y, kind: 2, code: 3, oneway: false })
  const [left] = sidesOf([street, rails(5.2)])[0]
  assert.ok(left < alone[0] && left > 0, `${left}`)
  assert.deepEqual(sidesOf([street, rails(1.5)])[0], alone)
})

test('a street ends before the columns of the viaduct that runs along it, and not where that stands over it', () => {
  const street = { code: PRIMARY }
  const deck = y => ({ y, code: MOTORWAY, high: 90, spans: [BRIDGE, 1, 0, 1] })
  const alone = sidesOf([street])[0]
  const [left, right] = sidesOf([street, deck(6)])[0]
  near(left, 6 - STREET.column - STREET.house)
  near(right, alone[1])
  assert.deepEqual(sidesOf([street, deck(3)])[0], alone)
  assert.deepEqual(sidesOf([street, { ...deck(6), points: [[-40, 60], [240, -48]] }])[0], alone, 'one that crosses it')
})

test('a street whose width is assumed ends before a house, all the way from junction to junction, and a stated one stays', () => {
  const lines = [{ to: 80, code: RESIDENTIAL, oneway: false }, { from: 80, to: 200, code: RESIDENTIAL, oneway: false }]
  const house = [box(20, 2.6, 30, 12)]
  const sides = sidesOf(lines, house)
  for (const [left, right] of sides) {
    near(left, 2.6 - STREET.house)
    near(right, wide(RESIDENTIAL) / 2)
  }
  assert.deepEqual(sidesOf([{ code: RESIDENTIAL, width: 6, oneway: false }], house)[0], [0, 0])
})

test('between houses a street keeps the least width of its class and moves over to where there is room', () => {
  const least = Math.max(STREET.narrow, STREET.least[0] * wide(RESIDENTIAL))
  const street = [{ code: RESIDENTIAL, oneway: false }]
  // no room on the left, all on the right
  const over = sidesOf(street, [box(20, 0.2, 30, 12)])[0]
  assert.ok(over[0] <= 0.2 && sum(over) >= least - 1e-9, `${over}`)
  // none on either side: as narrow as it may be, into both alike
  const both = sidesOf(street, [box(20, 0.6, 30, 12), box(60, -12, 70, -0.6)])[0]
  near(sum(both), least)
  near(both[0], both[1])
})

test('a house over the middle of a street, a roof and what begins higher up do not make it narrow', () => {
  const street = [{ code: RESIDENTIAL, oneway: false }]
  const alone = sidesOf(street)[0]
  assert.deepEqual(sidesOf(street, [box(20, -4, 30, 5)])[0], alone)
  assert.deepEqual(sidesOf(street, [box(20, 1, 30, 5, { kind: 8 })])[0], alone)
  assert.deepEqual(sidesOf(street, [box(20, 1, 30, 5, { low: 45 })])[0], alone)
})

test('two streets pass on either side of a house in their fork', () => {
  const lines = [{ points: [[0, 0], [60, 14]], code: RESIDENTIAL, oneway: false }, { points: [[0, 0], [60, -14]], code: RESIDENTIAL, oneway: false }]
  const house = { ring: [[24, -2.5], [40, -5.5], [40, 5.5], [24, 2.5]] }
  const layer = layerOf(lines)
  const sides = streetWidths(layer, UNIT, housesOf([house]))
  const before = streetWidths(layer, UNIT)
  // the side towards the house is the right one of the first and the left one of the second
  assert.ok(sides[1] < before[1] && sides[2] < before[2], `${sides}`)
  const fit = fitRoads(layer, UNIT, null, sides)
  for (const f of [0, 1]) {
    const half = halfWidth(segmentStyle(1, RESIDENTIAL), edgeStates(fit, f)[0], false)
    const [a, b] = [0, 1].map(k => fit.vertexOffsets[fit.partOffsets[f]] + k)
    const [ax, ay, bx, by] = [fit.x[a], fit.y[a], fit.x[b], fit.y[b]].map(v => v * UNIT)
    const long = Math.hypot(bx - ax, by - ay)
    for (const [x, y] of house.ring) assert.ok(Math.abs((x - ax) * (by - ay) - (y - ay) * (bx - ax)) / long >= half - 0.11, `the corner ${x}, ${y} stands on street ${f}`)
  }
})

test('the last stretch before a bridge keeps the width of the bridge, and what lies on a bridge its own', () => {
  const points = [[0, 0], [60, 0], [120, 0], [200, 0]]
  const spans = [BRIDGE, 1, 2, 3, WIDTH, 300, 1, 3]
  const layer = layerOf([{ points, spans }])
  const fit = fitRoads(layer, UNIT, null, streetWidths(layer, UNIT))
  const widths = edgeStates(fit, 0).slice(0, 3).map(state => state.width)
  assert.equal(widths[2], 30)
  assert.equal(widths[1], 30)
  near(widths[0], STREET.one * wide(PRIMARY))
})

test('the widths do not depend on the order of the lines and the houses', () => {
  const lines = [{ code: RESIDENTIAL, oneway: false }, { points: [[200, 0], [400, 10]], code: RESIDENTIAL, oneway: false }, { points: [[200, 0], [200, 90]], code: SERVICE, oneway: false }, walk(7), walk(-6)]
  const houses = [box(20, 3, 30, 12), box(120, -9, 130, -2.8), box(260, 1, 270, 9)]
  const some = sidesOf(lines, houses)
  const turned = sidesOf([...lines].reverse(), [...houses].reverse()).reverse()
  some.forEach((sides, f) => sides.forEach((v, k) => near(v, turned[f][k], 1e-9)))
})

test('a street ends before the stairs of an underpass, in its line or where another goes on, and not at a tunnel beneath', () => {
  const street = { code: RESIDENTIAL, oneway: false }
  const [free] = sidesOf([street])
  // stairs at 3.4 m on the left, whose walk begins a tunnel in the middle of its line
  const down = { points: [[100, 12], [100, 3.4], [100, -20]], code: FOOTWAY, spans: [TUNNEL, 1, 1, 2] }
  const [within] = sidesOf([street, down])
  near(within[0], 3.4 - STREET.stairs - STREET.house, 0.051)
  near(within[1], free[1])
  // the same in two lines, and two tunnels that meet there
  const parts = [{ points: [[100, 3.4], [100, -20]], code: FOOTWAY, spans: [TUNNEL, 1, 0, 1] }, { points: [[100, 12], [100, 3.4]], code: FOOTWAY }]
  near(sidesOf([street, ...parts])[0][0], within[0])
  near(sidesOf([street, parts[0], { ...parts[1], spans: [TUNNEL, 1, 0, 1] }])[0][0], free[0])
})
