// Tests of viewer/deck-floor.js: node --test "viewer/**/*.test.mjs"
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { deckFloors, floorsOf, hiddenOf, openFor } from './deck-floor.js'
import { PLATE, outlineAt, pieceAt } from './deck-plate.js'
import { Joints, STATED, withChosen } from './joints.js'
import { withStreets } from './junctions.js'
import { meetingPoints } from './meets.js'
import { joinSegmentParts, segmentPart, segmentStyle } from './segments.js'

const UNIT = 0.1
const [PRIMARY, FOOTWAY] = ['primary', 'footway'].map(name => Array.from({ length: 20 }, (_, code) => code).find(code => segmentStyle(1, code).name === name))
const HIGH = 6.5

// lines on a bridge of points [x, y] in metres: { points, code, high }
function layerOf (lines) {
  const layer = { featureCount: lines.length, kind: [], block: [], roles: [], partOffsets: [0], vertexOffsets: [0], x: [], y: [], columns: { class: [], subclass: [], spans: [], zs: [], oneway: [] } }
  for (const { points, code = PRIMARY, high = HIGH } of lines) {
    layer.kind.push(1)
    layer.block.push(0)
    layer.roles.push(0)
    for (const [x, y] of points) { layer.x.push(Math.round(x * 10)); layer.y.push(Math.round(y * 10)) }
    layer.vertexOffsets.push(layer.x.length)
    layer.partOffsets.push(layer.vertexOffsets.length - 1)
    layer.columns.class.push(code)
    layer.columns.subclass.push(0)
    layer.columns.spans.push([1, 0, 0, points.length - 1])
    layer.columns.zs.push(points.map(p => Math.round(10 * (p[2] ?? high))))
    layer.columns.oneway.push(false)
  }
  return layer
}
const tableOf = layer => withStreets(layer, withChosen(layer, UNIT, meetingPoints(layer, UNIT)), UNIT)
const floorsIn = layer => deckFloors(layer, UNIT, tableOf(layer), STATED)
// two roads 14 m wide that cross, and a walk from the one to the other around the corner, `off` metres from the middle of either
const roads = [{ points: [[-80, 0], [0, 0], [80, 0]] }, { points: [[0, -80], [0, 0], [0, 80]] }]
const corner = (off, high) => ({ points: [[off, 0], [off, off], [0, off]], code: FOOTWAY, high })
const split = off => [{ points: [[-80, 0], [0, 0], [off, 0], [80, 0]] }, { points: [[0, -80], [0, 0], [0, off], [0, 80]] }]
const [surfaces, paved] = [false, true].map(is => ({ plates }) => plates.filter(plate => plate.paved === is))
const trianglesOf = ({ places: P, index: I }) => Array.from({ length: I.length / 3 }, (_, t) => [0, 1, 2].map(k => [0, 1, 2].map(c => P[3 * I[3 * t + k] + c])))
const side = ([ax, ay], [bx, by], x, y) => (bx - ax) * (y - ay) - (by - ay) * (x - ax)
// how high surfaces are at a place: of every triangle there
const heightsAt = (plates, x, y) => plates.flatMap(trianglesOf).filter(([a, b, c]) => side(a, b, x, y) >= 0 && side(b, c, x, y) >= 0 && side(c, a, x, y) >= 0).map(([a, b, c]) => {
  const all = side(a, b, c[0], c[1])
  return (side(b, c, x, y) * a[2] + side(c, a, x, y) * b[2] + side(a, b, x, y) * c[2]) / all
})
const covers = (plates, x, y) => heightsAt(plates, x, y).length > 0
const area = plates => plates.flatMap(trianglesOf).reduce((sum, [a, b, c]) => sum + side(a, b, c[0], c[1]) / 2, 0)
const railings = plates => plates.flatMap(({ places: P, lines }) => lines.flatMap(({ at, bare }) => Array.from(bare.keys()).filter(k => bare[k]).map(k => [P[3 * at[k]] / 2 + P[3 * at[k + 1]] / 2, P[3 * at[k] + 1] / 2 + P[3 * at[k + 1] + 1] / 2])))

test('how far a place lies from a piece of road and from an outline', () => {
  const piece = { ax: 0, ay: 0, bx: 10, by: 0, half: 3, ha: 6, hb: 8 }
  assert.deepEqual(pieceAt(piece, 5, 1), [-2, 7])
  assert.deepEqual(pieceAt(piece, 14, 3), [2, 8])
  assert.deepEqual(pieceAt({ ...piece, flatB: true }, 14, 1), [4 - PLATE.over, 8])
  assert.equal(pieceAt({ ...piece, cuts: [[8, 0, 1, 0]] }, 9, 0)[0], 1 - PLATE.over)
  const ring = [0, 0, 10, 0, 10, 10, 0, 10]
  assert.deepEqual([outlineAt(ring, 5, 4), outlineAt(ring, 13, 14)], [-4, 5])
})

test('four roads that meet on a bridge are one surface as far as their corners go, with a railing around these alone', () => {
  const layer = layerOf(roads)
  const floors = floorsIn(layer)
  assert.equal(floors.plates.length, 1)
  for (const [x, y] of [[0, 0], [9, 0], [0, -9], [6.9, 6.9], [8, 8]]) assert.ok(covers(floors.plates, x, y), `${x} ${y}`)
  for (const [x, y] of [[12, 12], [40, 0], [7.2, 20]]) assert.ok(!covers(floors.plates, x, y), `${x} ${y}`)
  for (const h of floors.plates.flatMap(({ places }) => [...places].filter((_, i) => i % 3 === 2))) assert.ok(Math.abs(h - HIGH) < 0.03, `${h}`)
  // the railing goes round the four corners, and across no arm
  const rail = railings(floors.plates)
  assert.ok(rail.length > 20)
  for (const [x, y] of rail) assert.ok(Math.min(Math.abs(x), Math.abs(y)) > 6.8, `${x} ${y}`)
  // the roads are not drawn there, but for a lap of some centimetres
  for (const p of [0, 1]) {
    const [[from, to]] = hiddenOf(floors, p)
    assert.ok(from > 60 && from < 72 && Math.abs(from + to - 160) < 0.2, `${from} ${to}`)
  }
})

test('short pieces at several heights and angles are one even surface without slits, edges or railings within', () => {
  // two carriageways 9 m apart that join a road and one another by pieces of a few metres, the one falling and bending
  const lines = [
    { points: [[-80, 0], [0, 0], [16, 0], [80, 0]] },
    { points: [[0, 0], [-1, -6], [-5, -10], [-5, -14], [-1, -19, 6]] },
    { points: [[16, 0], [16, -8, 7.1], [15, -14, 7], [15, -60, 6.5]] },
    { points: [[-1, -6], [16, -8, 7.1]] }
  ]
  const layer = layerOf(lines)
  const floors = floorsIn(layer)
  const own = surfaces(floors)
  assert.equal(own.length, 1)
  for (const p of [1, 3]) assert.ok(hiddenOf(floors, p).length, `piece ${p}`)
  // from the first to the last of them all is covered, once
  for (const [x, y] of [[2, -3], [7.5, -4], [7.5, -10], [-3, -12], [14, -9]]) assert.equal(new Set(heightsAt(own, x, y).map(h => h.toFixed(3))).size, 1, `${x} ${y}`)
  for (const [x, y] of railings(floors.plates)) assert.ok(!(x > -1 && x < 16 && y < -1 && y > -11), `a railing at ${x} ${y}`)
  // and no step in it
  const steep = Math.max(...own.flatMap(trianglesOf).filter(([a, b, c]) => side(a, b, c[0], c[1]) > 0.02).flatMap(([a, b, c]) => [[a, b], [b, c], [c, a]].map(([p, q]) => Math.abs(p[2] - q[2]) / Math.hypot(p[0] - q[0], p[1] - q[1]))))
  assert.ok(steep < 0.5, `${steep}`)
})

test('the pieces of a surface meet along whole sides, large within it and small at its outline', () => {
  const [{ places: P, index: I, lines }] = floorsIn(layerOf(roads)).plates
  // each side of a triangle is that of one other, the other way round, or lies on the outline
  const sides = new Set()
  for (let t = 0; t < I.length; t += 3) for (let k = 0; k < 3; k++) sides.add(`${I[t + k]} ${I[t + (k + 1) % 3]}`)
  assert.equal(sides.size, I.length)
  const alone = [...sides].filter(side => !sides.has(side.split(' ').reverse().join(' ')))
  assert.equal(alone.length, lines.reduce((sum, { bare }) => sum + bare.length, 0))
  const long = Array.from({ length: I.length / 3 }, (_, t) => Math.max(...[0, 1, 2].map(k => { const [a, b] = [I[3 * t + k], I[3 * t + (k + 1) % 3]]; return Math.hypot(P[3 * a] - P[3 * b], P[3 * a + 1] - P[3 * b + 1]) })))
  assert.ok(long.some(m => m > 1.9) && long.some(m => m < 0.71))
})

test('a slit beside a walk is closed, and the walk lies on the surface', () => {
  // 1.4 m between the edge of the road at 7 m and that of the walk
  const layer = layerOf([...roads, { points: [[9.6, 60], [9.6, 14, 6.9], [9.6, 9.6, 6.9], [14, 9.6, 6.9], [60, 9.6]], code: FOOTWAY }])
  const floors = floorsIn(layer)
  assert.ok(covers(floors.plates, 7.6, 12))
  const [drape] = floors.drapes
  assert.equal(drape.part, 2)
  for (let i = 0; i < drape.places.length; i += 3) for (const k of [1, 2]) assert.ok(drape.places[i + k] < 6.95 && drape.places[i + k] > HIGH - 0.05)
})

test('what a walk and the roads of a crossing on a bridge enclose is floor, and no railing stands there', () => {
  const layer = layerOf([...split(16), corner(16)])
  const floors = floorsIn(layer)
  // the corner between the edges at 7 m and the walk's at 15 m, and a rim beneath them
  const floor = paved(floors)
  assert.ok(covers(floor, 13.2, 13.2) && !covers(floors.plates, 20.2, 20.2) && !covers(floor, -11.2, 11.2))
  assert.ok(covers(floors.plates, 11.2, 11.2) && area(floor) > 30 && area(floor) < 110, `${area(floor)}`)
  for (const { places } of floor) for (let k = 2; k < places.length; k += 3) assert.ok(places[k] > HIGH - 0.25 && places[k] <= HIGH + 0.05)
  // the walk goes to the north and then to the west: the floor is on its left, and on its right nothing
  const { left, right } = openFor(floors, 2)
  assert.ok(left.some(([a, b]) => a < 9 && b > 23), JSON.stringify(left))
  assert.ok(!right.some(([a, b]) => a < 16 && b > 16), JSON.stringify(right))
  // for a part of the map that holds the walk alone its numbers begin anew
  const own = floorsOf(floors, layer, 2, 3)
  assert.deepEqual([...new Set(own.parts)], [0])
  assert.equal(own.plates.length + floorsOf(floors, layer, 0, 2).plates.length, floors.plates.length)
})

test('a large hole, one that is open to a side, and what lies a storey higher are no floor', () => {
  assert.equal(paved(floorsIn(layerOf([...split(24), corner(24)]))).length, 0)
  assert.ok(!covers(paved(floorsIn(layerOf([...split(16), { points: [[16, 0], [16, 10]], code: FOOTWAY }]))), 12, 8))
  assert.equal(paved(floorsIn(layerOf([...split(16), corner(16, HIGH + 4)]))).length, 0)
  assert.equal(floorsIn(layerOf([{ points: [[-80, 0], [80, 0]] }])).plates.length, 0)
})

test('no edge, railing or line of an arm is drawn across a crossing on a bridge', () => {
  const layer = layerOf(roads)
  const table = { ...tableOf(layer), floors: floorsIn(layer) }
  const joints = new Joints(layer, UNIT, table, STATED)
  const { positions: P, index: I, colours: C } = segmentPart(layer, [0, 1], UNIT, { only: 'standing', joints, deck: () => [1, 0, 0], colour: () => [1, 0, 0], body: ([r]) => (r === 206 ? [3, 0, 0] : [2, 0, 0]) }).bodies
  // the points lie in pairs, as the shaders take them
  assert.equal(P.length % 6, 0)
  let [top, rail] = [0, 0]
  for (let t = 0; t < I.length; t += 3) {
    const corners = [0, 1, 2].map(k => { const v = 3 * I[t + k]; return [P[v], -P[v + 2], P[v + 1], C[v]] })
    const [xs, ys] = [0, 1].map(c => corners.map(p => p[c]))
    if (corners.every(c => c[3] === 3)) { rail++; for (const [x, y] of corners) assert.ok(Math.max(Math.abs(x), Math.abs(y)) > 6.5, `${x} ${y}`) }
    // within it lie the pieces of the surface alone, none longer than a block of its grid
    if (corners.every(c => c[3] === 1) && Math.hypot(xs[0], ys[0]) < 6) { top++; assert.ok(Math.max(...xs) - Math.min(...xs) <= 2.01 && Math.max(...ys) - Math.min(...ys) <= 2.01) }
  }
  assert.ok(top > 50 && rail > 10, `${top} ${rail}`)
  // and there is a slab beneath it
  assert.ok([...P].some((v, k) => k % 3 === 1 && Math.abs(v - 5) < 0.03))
})

test('a walk that crosses the lanes of a bridge lies beneath them, without a kerb or a railing over them', () => {
  const layer = layerOf([...roads.slice(0, 1).map(() => ({ points: [[-80, 0], [30, 0], [80, 0]] })), { points: [[30, -20], [30, 0], [30, 20]], code: FOOTWAY }])
  const table = tableOf(layer)
  const joints = new Joints(layer, UNIT, table, STATED)
  const { positions: P, index: I, colours: C } = segmentPart(layer, [0, 1], UNIT, { only: 'standing', joints, deck: ({ light }) => (light ? [1, 0, 0] : [2, 0, 0]), colour: () => [4, 0, 0], body: ([r]) => (r === 206 ? [3, 0, 0] : [5, 0, 0]) }).bodies
  const reach = { 1: Infinity, 3: Infinity }
  let above = 0
  for (let t = 0; t < I.length; t += 3) {
    const corners = [0, 1, 2].map(k => 3 * I[t + k])
    const kind = C[corners[0]]
    const [xs, ys, hs] = [0, 2, 1].map((c, n) => corners.map(v => (n === 1 ? -P[v + c] : P[v + c])))
    // the faces of the walk and all railings that lie between its edges
    if (!(kind in reach) || Math.max(...xs) > 31.05 || Math.min(...xs) < 28.95 || Math.max(...hs) < HIGH - 0.01) continue
    above++
    reach[kind] = Math.min(reach[kind], ...ys.map(Math.abs))
  }
  assert.ok(above > 4)
  // (up to the edge of the road, at 7 m, or a little beneath it)
  assert.ok(reach[1] > 6.65 && reach[1] < 7.05, JSON.stringify(reach))
  assert.ok(reach[3] > 6.65, JSON.stringify(reach))
})

test('no pier of a deck above stands in a crossing on a bridge, in its round corners neither', () => {
  let [corners, all] = [0, 0]
  for (const y of [9, 10, 11, 12]) {
    for (let from = -84; from > -114; from -= 3) {
      const layer = layerOf([...roads, { points: [[from, y], [from + 180, y]], high: 20 }])
      const table = tableOf(layer)
      const floors = floorsIn(layer)
      const part = segmentPart(layer, [0, 1, 2], UNIT, { joints: new Joints(layer, UNIT, { ...table, floors }, STATED, { only: 'standing' }), only: 'standing', ghosts: false })
      for (const p of joinSegmentParts([part], UNIT).piers.filter(p => p.bottom + p.height > 12)) {
        all++
        for (const [u, v] of [[-1, -1], [-1, 1], [1, -1], [1, 1], [0, 0]]) {
          const [x, z] = [p.x + u * (Math.abs(Math.cos(p.angle)) > 0.5 ? p.along : p.across) / 2, p.y + v * (Math.abs(Math.cos(p.angle)) > 0.5 ? p.across : p.along) / 2]
          // (asked a little beside lines on which corners of triangles lie in a row)
          if (p.bottom < HIGH && covers(floors.plates, x + 0.013, z + 0.017)) assert.fail(`a pier at ${p.x}, ${p.y}, ${p.across} wide`)
          if (Math.hypot(x, z) < 20) corners++
        }
      }
    }
  }
  assert.ok(all > 100 && corners > 5, `${all} ${corners}`)
})

test('tracks that run in streets lie over the surface of a crossing on a bridge, those of a railway at the height of the file', () => {
  const codes = Object.fromEntries(Array.from({ length: 10 }, (_, code) => [segmentStyle(2, code).name, code]))
  const highest = name => {
    const layer = layerOf([{ points: [[0, 0], [60, 0]], code: codes[name] }])
    layer.kind = [2]
    const { positions: P } = segmentPart(layer, [0], UNIT, { only: 'standing' }).bodies
    return P.reduce((most, v, k) => (k % 3 === 1 ? Math.max(most, v) : most), -Infinity)
  }
  assert.ok(Math.abs(highest('standard_gauge') - HIGH) < 1e-5)
  for (const name of ['tram', 'light_rail']) assert.ok(highest(name) - HIGH > 0.05 && highest(name) - HIGH < 0.12, name)
})
