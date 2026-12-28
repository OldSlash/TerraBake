// Tests of viewer/openings.js: node --test "viewer/**/*.test.mjs"
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { MOUTH, OVER, UNDER, openingsOf, undersidesOf, withFeet } from './openings.js'

const [KNOWN, FLOORS, CLASS, FALLBACK] = [1, 2, 3, 4]
const [COMMERCIAL, TRANSPORT, OUTBUILDING] = [2, 6, 8]
const [ROAD, RAIL] = [1, 2]
const [PRIMARY, PEDESTRIAN, SERVICE, FOOTWAY] = [3, 8, 9, 11]
const [BRIDGE, TUNNEL, COVERED] = [1, 2, 6]
const box = (x, y, w, d) => [[x, y], [x + w, y], [x + w, y + d], [x, y + d]]

// Houses { ring, kind, high, source } in metres.
const houses = list => ({
  featureCount: list.length,
  partOffsets: list.map((_, n) => n).concat(list.length),
  vertexOffsets: list.reduce((all, { ring }) => [...all, all.at(-1) + ring.length], [0]),
  roles: list.map(() => 0),
  kind: list.map(h => h.kind ?? 0),
  x: list.flatMap(h => h.ring.map(p => 10 * p[0])),
  y: list.flatMap(h => h.ring.map(p => 10 * p[1])),
  columns: { height_dm: list.map(h => 10 * (h.high ?? 6)), min_height_dm: list.map(() => 0), height_source: list.map(h => h.source ?? FALLBACK) }
})
// Lines { points, kind, cls, high: of all its points or one each, spans } in metres.
const ways = list => ({
  featureCount: list.length,
  partOffsets: list.map((_, n) => n).concat(list.length),
  vertexOffsets: list.reduce((all, { points }) => [...all, all.at(-1) + points.length], [0]),
  kind: list.map(l => l.kind ?? ROAD),
  x: list.flatMap(l => l.points.map(p => 10 * p[0])),
  y: list.flatMap(l => l.points.map(p => 10 * p[1])),
  columns: {
    class: list.map(l => l.cls ?? SERVICE),
    oneway: list.map(() => false),
    spans: list.map(l => (l.spans ?? []).flatMap(kind => [kind, 0, 0, l.points.length - 1])),
    zs: list.map(l => (l.high ? l.points.map((_, k) => 10 * (l.high[k] ?? l.high)) : []))
  }
})
const of = (built, lines) => openingsOf(houses(built), ways(lines), 0.1)
const heights = ({ features, feet, tops }) => features.map((h, k) => [h, feet[k] / 10, tops[k] / 10])

test('a roof over a shopping street stands above it, and the street beneath is open', () => {
  const street = { points: [[-50, 5], [150, 5]], cls: PEDESTRIAN }
  const roof = { ring: box(0, 0, 100, 10), kind: OUTBUILDING, high: 3, source: CLASS }
  assert.deepEqual(heights(of([roof], [street])), [[0, OVER.room / 10, OVER.room / 10 + 3]])
  // marked as covered or not
  assert.equal(of([roof], [{ ...street, spans: [COVERED] }]).features.length, 1)
  // one whose height is known keeps it
  assert.deepEqual(heights(of([{ ...roof, high: 9, source: KNOWN }], [street])), [[0, 6, 9]])
  // over a walk alone it may be lower
  assert.deepEqual(heights(of([roof], [{ ...street, cls: FOOTWAY }])), [[0, OVER.walk / 10, OVER.walk / 10 + 3]])
  // and over a covered footbridge it stands above that
  const bridge = { points: street.points, cls: FOOTWAY, high: [6, 6], spans: [BRIDGE, COVERED] }
  assert.deepEqual(heights(of([roof], [bridge])), [[0, 8.5, 11.5]])
})

test('a shed beside a street and a house over which none runs stay as they are', () => {
  const street = { points: [[-50, -4], [150, -4]] }
  const shed = { ring: box(0, 0, 5, 5), kind: OUTBUILDING, high: 3, source: CLASS }
  assert.equal(of([shed, { ring: box(20, 0, 10, 10) }], [street]).features.length, 0)
  // nor is a house the street runs through opened, for nothing says that it stands above it
  assert.equal(of([{ ring: box(20, -8, 10, 10) }], [street]).features.length, 0)
})

test('a station on a viaduct above an avenue leaves that open and reaches up to its tracks', () => {
  const avenue = { points: [[-50, 4], [150, 4]], cls: PRIMARY }
  const rails = [6, 10].map(y => ({ points: [[-50, y], [150, y]], kind: RAIL, cls: 1, high: [19.5, 19.5], spans: [BRIDGE] }))
  const station = { ring: box(0, 0, 100, 20), kind: TRANSPORT }
  const found = of([station], [avenue, ...rails])
  assert.deepEqual(heights(found), [[0, OVER.room / 10, 18]])
  assert.deepEqual(found.halls, [0])
  // a street that only crosses beneath a viaduct with shops in it opens nothing
  const across = { points: [[50, -50], [50, 70]], cls: PRIMARY }
  assert.equal(of([{ ...station, high: 6 }], [across, ...rails]).features.length, 0)
  // and one of a known height stays
  assert.equal(of([{ ...station, source: KNOWN }], [avenue, ...rails]).features.length, 0)
})

test('shops under a viaduct whose height is only assumed end under it, known ones and a terminus stay', () => {
  const rails = [2, 6].map(y => ({ points: [[-50, y], [150, y]], kind: RAIL, cls: 1, high: [6.5, 6.5], spans: [BRIDGE] }))
  const shops = { ring: box(0, 0, 40, 10), kind: COMMERCIAL, high: 12, source: CLASS }
  assert.deepEqual(heights(of([shops], rails)), [[0, 0, 5 - UNDER.gap / 10]])
  for (const source of [KNOWN, FLOORS]) assert.equal(of([{ ...shops, source }], rails).features.length, 0)
  // one as low as that already, one that only a corner of which lies beneath
  assert.equal(of([{ ...shops, high: 4 }], rails).features.length, 0)
  assert.equal(of([{ ...shops, ring: box(0, 0, 40, 40) }], rails).features.length, 0)
  // the hall of a terminus, over its tracks
  const ending = rails.map(rail => ({ ...rail, points: [[-50, rail.points[0][1]], [30, rail.points[0][1]]] }))
  assert.equal(of([shops], ending).features.length, 0)
})

test('a marked passage has a mouth in the wall at either end, and an unmarked way none', () => {
  const house = { ring: box(0, 0, 20, 30), high: 15, source: KNOWN }
  const passage = { points: [[-4, 15], [22, 15]], spans: [TUNNEL] }
  const { mouths, features } = of([house], [passage])
  assert.equal(features.length, 0)
  assert.equal(mouths.length, 2)
  for (const { xs, ys, z, high } of mouths) {
    assert.ok(Math.abs(Math.abs(xs[0] - 10) - 10 - MOUTH.off) < 1e-9, `before the wall: ${xs}`)
    assert.deepEqual(ys.map(y => Math.round(10 * y) / 10).sort(), [12.5, 17.5])
    assert.deepEqual([z, high], [0, MOUTH.road / 10])
  }
  assert.equal(of([house], [{ ...passage, spans: [] }]).mouths.length, 0)
  // where the mark begins inside, the way goes in through the same wall
  assert.equal(of([house], [{ points: [[-30, 15], [2, 15]] }, { points: [[2, 15], [18, 15]], spans: [TUNNEL] }, { points: [[18, 15], [60, 15]] }]).mouths.length, 2)
  // no mouth in the wall between two houses, nor where a tunnel goes on beyond
  assert.equal(of([house, { ...house, ring: box(20, 0, 20, 30) }], [{ points: [[-4, 15], [44, 15]], spans: [TUNNEL] }]).mouths.length, 2)
  assert.equal(of([house], [{ points: [[-60, 15], [80, 15]], spans: [TUNNEL] }]).mouths.length, 0)
  // none in the ground, and none higher than the house
  assert.equal(of([house], [{ ...passage, high: [-8, -8] }]).mouths.length, 0)
  assert.equal(of([{ ...house, high: 2 }], [passage]).mouths.length, 0)
})

test('a mouth goes round a bend of the wall and ends at its corner', () => {
  const ring = Array.from({ length: 24 }, (_, k) => [20 + 10 * Math.cos(k * Math.PI / 12), 20 + 10 * Math.sin(k * Math.PI / 12)])
  const [round] = of([{ ring, high: 40, source: KNOWN }], [{ points: [[0, 20], [40, 20]], spans: [TUNNEL] }]).mouths
  const wide = round.xs.reduce((sum, x, k) => (k ? sum + Math.hypot(x - round.xs[k - 1], round.ys[k] - round.ys[k - 1]) : 0), 0)
  assert.ok(round.xs.length > 2 && Math.abs(wide - 5) < 0.3, `${wide}`)
  const [square] = of([{ ring: box(0, 0, 20, 30), high: 15, source: KNOWN }], [{ points: [[-4, 1], [22, 1]], spans: [TUNNEL] }]).mouths
  assert.ok(Math.min(...square.ys) >= -0.11 && Math.max(...square.ys) <= 3.51, square.ys.join())
})

test('a house over a street is closed from beneath, over its whole outline and not over its yard', () => {
  const street = { points: [[-50, 5], [150, 5]], cls: PEDESTRIAN }
  const built = [{ ring: box(200, 0, 9, 9) }, { ring: box(0, 0, 100, 40), kind: OUTBUILDING, high: 3, source: CLASS }]
  const layer = houses(built)
  // a yard of 20 x 10 m in the second
  layer.partOffsets = [0, 1, 3]
  layer.roles = [0, 0, 1]
  layer.x.push(400, 400, 600, 600)
  layer.y.push(200, 300, 300, 200)
  layer.vertexOffsets.push(12)
  const all = withFeet(layer, openingsOf(layer, ways([street]), 0.1))
  const [face, ...more] = undersidesOf(all, 0.1, { bases: [0, 12] })
  assert.equal(more.length, 0)
  assert.equal(face.high, 17)
  let area = 0
  for (let i = 0; i < face.index.length; i += 3) {
    const [a, b, c] = face.index.slice(i, i + 3)
    area += Math.abs((face.xs[b] - face.xs[a]) * (face.ys[c] - face.ys[a]) - (face.xs[c] - face.xs[a]) * (face.ys[b] - face.ys[a])) / 2
  }
  assert.ok(Math.abs(area - 3800) < 1e-6, `${area}`)
  assert.deepEqual(undersidesOf(layer, 0.1), [])
})

test('the feet go to the houses they are of, in a layer of some of them too', () => {
  const street = { points: [[-50, 5], [150, 5]], cls: PEDESTRIAN }
  const built = [{ ring: box(0, 0, 100, 10), kind: OUTBUILDING, high: 3, source: CLASS }, { ring: [[0, 0], [0, -10], [30, -10], [30, 0]], high: 9, source: KNOWN }]
  const found = of(built, [street])
  const all = withFeet(houses(built), found)
  assert.deepEqual([...all.columns.min_height_dm], [50, 0])
  // the neighbour that begins at the same corner keeps the height the file gives
  assert.deepEqual([...all.columns.height_dm], [80, 90])
  assert.deepEqual([...all.columns.height_source], [CLASS, KNOWN])
  assert.deepEqual([...all.over], [[0, false]])
  const some = houses([built[1]])
  assert.equal(withFeet(some, found), some)
  // and the given layer stays as it is
  const given = houses(built)
  withFeet(given, found)
  assert.deepEqual(given.columns.height_dm, [30, 90])
})
