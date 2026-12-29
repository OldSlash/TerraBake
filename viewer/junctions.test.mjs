// Tests of viewer/junctions.js: node --test "viewer/**/*.test.mjs"
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { deckJunctions, junctionKey, junctionsOf, laySurface, rampStarts, withStreets } from './junctions.js'
import { Joints, STATED, withChosen } from './joints.js'
import { meetingPoints, tablesOfParts } from './meets.js'
import { cutPacked, packLayer, unpackLayer } from './prepare.js'
import { newBuffer, segmentPart, segmentStyle } from './segments.js'
import { Grow } from './grow.js'

const UNIT = 0.1
const [PRIMARY, RESIDENTIAL, SERVICE, FOOTWAY] = ['primary', 'residential', 'service', 'footway'].map(name => Array.from({ length: 20 }, (_, code) => code).find(code => segmentStyle(1, code).name === name))
// every road 10 m wide in two looks, 6 m in the third
const looks = [5, 5, 3].map(half => ({ half: () => half }))

// lines of points [x, y, z] in metres: { points, code, spans }
function layerOf (lines) {
  const layer = { featureCount: lines.length, kind: [], block: [], roles: [], partOffsets: [0], vertexOffsets: [0], x: [], y: [], columns: { class: [], subclass: [], spans: [], zs: [], oneway: [] } }
  for (const { points, code = RESIDENTIAL, spans = [] } of lines) {
    layer.kind.push(1)
    layer.block.push(0)
    layer.roles.push(0)
    for (const [x, y] of points) { layer.x.push(Math.round(x * 10)); layer.y.push(Math.round(y * 10)) }
    layer.vertexOffsets.push(layer.x.length)
    layer.partOffsets.push(layer.vertexOffsets.length - 1)
    layer.columns.class.push(code)
    layer.columns.subclass.push(0)
    layer.columns.spans.push(spans)
    layer.columns.zs.push(points.some(p => p[2]) ? points.map(p => Math.round((p[2] ?? 0) * 10)) : [])
    layer.columns.oneway.push(false)
  }
  return layer
}
function surfacesOf (lines, counts = {}) {
  const layer = layerOf(lines)
  const table = meetingPoints(layer, UNIT)
  return junctionsOf(layer, UNIT, withStreets(layer, table, UNIT), looks, counts)
}
// the way round a surface in a look, as [x, y]
const roundOf = (surface, look = 0) => Array.from({ length: surface.points[look].length / 4 }, (_, i) => surface.points[look].slice(4 * i, 4 * i + 2))
const areaOf = ring => ring.reduce((sum, [x, y], i) => { const [u, v] = ring[(i + 1) % ring.length]; return sum + (x * v - u * y) / 2 }, 0)
const holds = (ring, [x, y]) => ring.reduce((inside, [ax, ay], i) => { const [bx, by] = ring[(i + 1) % ring.length]; return (ay > y) !== (by > y) && x < ax + (y - ay) / (by - ay) * (bx - ax) ? !inside : inside }, false)
// the fan of triangles from the middle has no face that turns over
const sound = surface => looks.forEach((_, look) => {
  const ring = roundOf(surface, look)
  ring.forEach(([x, y], i) => {
    const [u, v] = ring[(i + 1) % ring.length]
    assert.ok((x - surface.x) * (v - surface.y) - (u - surface.x) * (y - surface.y) > -0.05, `look ${look}, corner ${i}`)
  })
})
const way = (angle, long = 60) => { const a = angle * Math.PI / 180; return [long * Math.cos(a), long * Math.sin(a)] }
const star = angles => angles.map(angle => ({ points: [[0, 0], way(angle)] }))

test('a side street comes into a road in one surface with two rounded corners', () => {
  const lines = [{ points: [[-60, 0], [0, 0], [60, 0]], code: PRIMARY }, { points: [[0, 0], [0, -60]] }]
  const [surface, ...rest] = surfacesOf(lines)
  assert.equal(rest.length, 0)
  assert.equal(surface.style.name, 'primary')
  assert.equal(surface.arms.length, 3)
  sound(surface)
  const ring = roundOf(surface)
  // the whole crossing, and beyond its corners no more than the curve
  for (const p of [[0, 0], [-6, 0], [6, 0], [0, -6], [5.5, -5.5]]) assert.ok(holds(ring, p), `${p}`)
  for (const p of [[0, 6], [9, -9], [-9, -9], [20, 0], [0, -20]]) assert.ok(!holds(ring, p), `${p}`)
})

test('crossings of every angle are sound, and the same whatever the order of the lines', () => {
  for (const angles of [[0, 90, 180, 270], [0, 35, 200], [0, 60, 180, 240], [10, 100, 170, 300], [0, 45, 90, 135, 180, 270]]) {
    const [surface] = surfacesOf(star(angles))
    assert.equal(surface.arms.length, angles.length)
    sound(surface)
    assert.ok(areaOf(roundOf(surface)) > 80, `${angles}: ${areaOf(roundOf(surface))}`)
    const [other] = surfacesOf(star([...angles].reverse()))
    assert.ok(Math.abs(areaOf(roundOf(surface)) - areaOf(roundOf(other))) < 1e-6)
    // the third look has narrower roads and as many points
    assert.equal(surface.points[2].length, surface.points[0].length)
    assert.ok(areaOf(roundOf(surface, 2)) < areaOf(roundOf(surface)))
  }
})

test('at a fork the surface is short, so that the lines of the road go on', () => {
  const [surface] = surfacesOf(star([0, 20, 180]))
  assert.equal(surface.arms.length, 3)
  for (const arm of surface.arms) assert.ok(arm.ends[0] < 3, `${arm.ends[0]}`)
  // of two that part by more it reaches past their corner
  const [other] = surfacesOf(star([0, 40, 180]))
  assert.ok(Math.max(...other.arms.map(arm => arm.ends[0])) > 12)
})

test('the needle of ground where a street leaves another at a narrow angle is paved as far as it is narrow', () => {
  // both 10 m wide and 8 degrees apart: their edges part after some 70 m less a little, and bend away from there
  const lines = [{ points: [[-60, 0], [0, 0], [120, 0]], code: PRIMARY }, { points: [[0, 0], [30, 10], [90, 16]] }]
  const [surface] = surfacesOf(lines)
  assert.equal(surface.noses.length, 1)
  const [nose] = surface.noses
  assert.equal(nose.points.length, looks.length)
  // place by place the two edges lie farther from one another, and no farther than the limit
  const across = Array.from({ length: nose.points[0].length / 4 }, (_, i) => Math.hypot(nose.points[0][4 * i] - nose.points[0][4 * i + 2], nose.points[0][4 * i + 1] - nose.points[0][4 * i + 3]))
  across.forEach((wide, i) => assert.ok(wide <= 1.8 && (!i || wide > across[i - 1] - 1e-6), `${across}`))
  assert.ok(across.at(-1) > 1)
  // it begins on the edge of the road and lies between the two streets
  for (let i = 0; i < nose.points[0].length; i += 4) assert.ok(Math.abs(nose.points[0][i + 1] - 4.95) < 0.1, `${nose.points[0]}`)
  // the look with narrower roads has as many places, on its own edges
  assert.equal(nose.points[2].length, nose.points[0].length)
  assert.ok(Math.abs(nose.points[2][1] - 2.95) < 0.1)
  // laid in the buffer no triangle has both sides of a ribbon
  const buffer = newBuffer()
  buffer.asides = new Grow(Int16Array)
  laySurface(buffer, surface, 3, 0, v => Math.round(256 * v))
  const { index } = buffer
  for (let t = 0; t < index.length; t += 3) assert.equal(new Set([0, 1, 2].map(k => index.list[t + k] % 2)).size, 1)
  // on terrain it lies there too, but not between two streets with a wall between them
  const laid = climb => {
    const own = newBuffer()
    own.asides = new Grow(Int16Array)
    own.pulls = new Grow(Float32Array)
    const heightAt = (x, y) => (y > 5 ? climb * (y - 5) : 0)
    laySurface(own, surface, 3, 0, v => Math.round(256 * v), { surfaceAt: heightAt, groundAt: heightAt, margin: 0.3, face: 0.5 })
    return own.cls.length
  }
  assert.equal(laid(0), buffer.cls.length)
  assert.equal(laid(0.5), buffer.cls.length - 8)
})

test('each street comes to a junction along its own line, and the edge goes along the one farther out up to the point', () => {
  const lines = [{ points: [[-60, 0], [0, 0]], code: PRIMARY }, { points: [[0, 0], [60, 0]], code: PRIMARY }, { points: [[0, 0], [0, -60]] }]
  const layer = layerOf(lines)
  const table = withStreets(layer, meetingPoints(layer, UNIT), UNIT)
  // the second one is moved 2 m to the left, to the middle of its room
  for (const v of [2, 3]) layer.y[v] += 20
  const [surface] = junctionsOf(layer, UNIT, table, looks)
  sound(surface)
  const ring = roundOf(surface)
  // on the left up to the point the edge of the second, 7 m out, and from there over to that of the first
  for (const p of [[0.5, 6.8], [-0.2, 6.5], [1, -2.8], [-1, -4.8]]) assert.ok(holds(ring, p), `${p}`)
  assert.ok(!holds(ring, [Math.min(...ring.map(p => p[0])) + 0.2, 6.5]))
  const arm = surface.arms.find(({ x }) => x > 1)
  assert.ok(Math.abs(arm.y - 2) < 0.01, `it is left at ${arm.y}`)
})

test('at a fork the surface reaches along the narrower street as far as the wider one takes to come down to it', () => {
  const layer = layerOf(star([0, 12, 180]))
  const table = withStreets(layer, meetingPoints(layer, UNIT), UNIT)
  const reach = () => { const [surface] = junctionsOf(layer, UNIT, table, looks); return surface.arms.find(({ x }) => x < 0).ends[0] }
  assert.ok(reach() < 3)
  // the street from the left now lies 3 m to the side: its edge comes over in 6 m
  for (const v of [4, 5]) layer.y[v] -= 30
  assert.ok(Math.abs(reach() - 6) < 0.5, `${reach()}`)
})

test('the middle of a crossing of two divided roads is paved, and no roundabout, nor a block between streets', () => {
  const crossing = (d, far = 80) => [-d, d].flatMap(at => [{ points: [[-far, at], [-d, at], [d, at], [far, at]], code: PRIMARY }, ...[[-far, -d], [-d, d], [d, far]].map(([a, b]) => ({ points: [[at, a], [at, b]], code: PRIMARY }))])
  const covered = (lines, p) => surfacesOf(lines).some(surface => holds(roundOf(surface), p))
  const surfaces = surfacesOf(crossing(9))
  assert.equal(surfaces.length, 4)
  surfaces.forEach(sound)
  for (const p of [[0, 0], [3, 0], [-3, 2], [0, -3.5]]) assert.ok(surfaces.some(surface => holds(roundOf(surface), p)), `${p}`)
  assert.ok(!covered(crossing(18), [0, 0]), 'a block')
  // four streets that come to a ring, none of which goes on straight
  const ring = [[9, 9], [-9, 9], [-9, -9], [9, -9]]
  const round = [...ring.map((at, i) => ({ points: [at, ring[(i + 1) % 4]] })), ...ring.map(([x, y]) => ({ points: [[x, y], [6 * x, 6 * y]] }))]
  assert.ok(!covered(round, [0, 0]), 'a roundabout')
})

test('two carriageways that run on side by side keep the strip between them, and so does a corner that is round', () => {
  // they part to a strip of 1 m and stay so for as far as one looks
  const beside = [{ points: [[-60, 0], [0, 0], [200, 0]], code: PRIMARY }, { points: [[0, 0], [30, 11], [200, 11]] }]
  assert.equal(surfacesOf(beside)[0].noses.length, 0)
  // a corner of more than 30 degrees has its curve
  assert.equal(surfacesOf([{ points: [[-60, 0], [0, 0], [60, 0]], code: PRIMARY }, { points: [[0, 0], way(60)] }])[0].noses.length, 0)
})

test('an arm that runs into a bridge has a surface up to the corners of the deck, one whose bridge begins farther on has not', () => {
  const BRIDGE = 1
  const at = bridge => surfacesOf([{ points: [[-60, 0], [0, 0]], code: PRIMARY }, { points: [[0, -60], [0, 0], [0, 60]], code: PRIMARY }, { points: [[0, 0], [bridge, 0], [bridge + 80, 0]], code: PRIMARY, spans: [BRIDGE, 0, 1, 2] }])[0]
  const near = at(12)
  const arm = near.arms.findIndex(arm => arm.x > 5)
  assert.equal(near.arms[arm].ends[0], 12)
  const ring = roundOf(near)
  for (const y of [-5, 5]) assert.ok(ring.some(p => Math.hypot(p[0] - 12, p[1] - y) < 1e-6), `${ring}`)
  sound(near)
  const far = at(40)
  assert.ok(Math.max(...far.arms.map(arm => arm.ends[0])) < 15)
})

test('the corner beside a bridge that turns off is that of the deck', () => {
  const BRIDGE = 1
  // the way to the bridge goes on to the north-east and turns to the east on it
  const [surface] = surfacesOf([{ points: [[0, -60], [0, 0], [-60, 0]], code: PRIMARY }, { points: [[0, 0], [8, 8], [90, 8]], code: PRIMARY, spans: [BRIDGE, 0, 1, 2] }, { points: [[0, 0], [0, 60]], code: PRIMARY }])
  const ring = roundOf(surface)
  // its outer corner, on the north, lies square to it
  assert.ok(ring.some(p => Math.hypot(p[0] - 8, p[1] - 13) < 1e-6) !== ring.some(p => Math.hypot(p[0] - 8, p[1] - 3) < 1e-6), `${ring}`)
})

test('two carriageways that begin beside one another and run on alike are two arms, a road mapped twice is none', () => {
  // the road of both directions comes from the right, a side street from below; the carriageways lie 5.2 m to either side of their lines
  const lines = [{ points: [[60, 0], [0, 0]] }, { points: [[0, 0], [-60, 0]] }, { points: [[-60, 0.2], [0, 0]] }, { points: [[0, 0], [0, -60]] }]
  const made = by => {
    const layer = layerOf(lines)
    const table = withStreets(layer, meetingPoints(layer, UNIT), UNIT)
    const y = Float64Array.from(layer.y)
    for (const [f, d] of [[1, -by], [2, by]]) for (let v = layer.vertexOffsets[f]; v < layer.vertexOffsets[f + 1]; v++) y[v] += 10 * d
    const counts = {}
    return [junctionsOf({ ...layer, y }, UNIT, table, looks, counts), counts]
  }
  const [[one], counts] = made(5.2)
  assert.equal(counts.twice, undefined)
  sound(one)
  // it reaches over both
  for (const [x, y] of [[-2, 8], [-2, -8], [2, 3]]) assert.ok(holds(roundOf(one), [x, y]), `${x}, ${y}`)
  const [none, twice] = made(0)
  assert.deepEqual([none.length, twice.twice], [0, 1])
})

test('two junctions near one another meet, two far apart do not', () => {
  const pair = apart => {
    const counts = {}
    const surfaces = surfacesOf([
      { points: [[-60, 0], [0, 0], [apart, 0], [apart + 60, 0]], code: PRIMARY },
      { points: [[0, 0], [0, 60]] },
      { points: [[apart, 0], [apart, -60]] }
    ], counts)
    return [surfaces.sort((p, q) => p.x - q.x).map(s => roundOf(s)), counts]
  }
  const [near, counts] = pair(18)
  assert.deepEqual(counts, { cluster: 2 })
  // no road is left between them
  assert.ok(Math.max(...near[0].map(p => p[0])) >= 17.9 && Math.min(...near[1].map(p => p[0])) <= 0.1)
  const [far, others] = pair(80)
  assert.deepEqual(others, { plain: 2 })
  assert.ok(Math.max(...far[0].map(p => p[0])) < 30)
})

test('of two junctions in almost one place the nearer is the next, from either side', () => {
  // the streets of the middle meet the road 3 cm apart
  const [fine, more] = [0.01, UNIT / 0.01]
  const line = points => points.map(p => p.map(v => v * more))
  const layer = layerOf([{ points: line([[-60, 0], [-20, 0], [0, 0], [0.03, 0], [20, 0], [60, 0]]), code: PRIMARY }, ...[-20, 0, 0.03, 20].map(x => ({ points: line([[x, 0], [x, 60]]) }))])
  const { ahead, vertices, parts } = withStreets(layer, meetingPoints(layer, fine), fine)
  const at = v => [...vertices.keys()].find(m => parts[m] === 0 && vertices[m] === v)
  assert.ok(Math.abs(ahead[2 * at(1)] - 20) < 1e-3 && Math.abs(ahead[2 * at(4) + 1] - 19.97) < 1e-3, `${ahead[2 * at(1)]} ${ahead[2 * at(4) + 1]}`)
})

test('drives, walks, bends and what lies off the ground make no junction', () => {
  assert.equal(surfacesOf([{ points: [[-60, 0], [0, 0], [60, 0]] }, { points: [[0, 0], [0, 60]], code: SERVICE }]).length, 0)
  assert.equal(surfacesOf([{ points: [[-60, 0], [0, 0], [60, 0]] }, { points: [[0, 0], [0, 60]], code: FOOTWAY }]).length, 0)
  assert.equal(surfacesOf(star([0, 180])).length, 0)
  assert.equal(surfacesOf([{ points: [[-60, 0, 6], [0, 0, 6], [60, 0, 6]] }, { points: [[0, 0, 6], [0, 60, 6]] }]).length, 0)
  assert.equal(surfacesOf([{ points: [[-60, 0], [0, 0], [60, 0]], spans: [2, 1, 0, 2] }, { points: [[0, 0], [0, 60]] }]).length, 0)
})

test('a ramp that begins at a junction is an arm of it, and its start is drawn over it', () => {
  const lines = [{ points: [[-60, 0], [0, 0], [60, 0]] }, { points: [[0, 0], [0, 60, 3]] }]
  const [surface] = surfacesOf(lines)
  const layer = layerOf(lines)
  const starts = rampStarts(surface, 0, v => [layer.x[v] * UNIT, layer.y[v] * UNIT], (f, v) => (v === 4 ? 3 : 0))
  assert.equal(starts.length, 1)
  const [{ f, corners }] = starts
  assert.equal(f, 1)
  assert.equal(corners.length, 4)
  const [low, high] = [corners[0], corners[2]]
  assert.ok(low[2] < 0.1 && high[2] > 0.3, `${low[2]} ${high[2]}`)
  assert.ok(Math.abs(high[2] - 0.05 - 3 * high[1] / 60) < 0.01)
  // too steep a one is no ramp
  assert.equal(surfacesOf([lines[0], { points: [[0, 0], [0, 20, 6]] }]).length, 0)
})

test('a surface lies in the buffer over the roads, and no triangle of it has both sides of a ribbon', () => {
  const [surface] = surfacesOf(star([0, 90, 180, 270]))
  const buffer = Object.assign(newBuffer(), { asides: new Grow(Int16Array, 64), pulls: new Grow(Float32Array, 64), cells: new Grow(Uint32Array, 64) })
  const step = m => Math.round(m * 256)
  laySurface(buffer, surface, 7, 3, step, { surfaceAt: x => x / 10, groundAt: x => x / 10 + (x > 5 ? 0.4 : 0), margin: 0.1, cellAt: () => 9 })
  const count = surface.points[0].length / 4
  assert.equal(buffer.next, 2 * (count + 1))
  assert.equal(buffer.index.length, 3 * count)
  const index = buffer.index.take()
  assert.ok([...index].every(v => v % 2 === 0))
  // over the ground as drawn everywhere
  const pulls = buffer.pulls.take()
  assert.ok([...pulls].every(p => p >= 0.5 - 1e-6))
  assert.ok(junctionKey({ order: 0 }) > segmentStyle(1, PRIMARY).rank && junctionKey({ order: 0 }) < 1000)
})

test('a part of the roads draws the surfaces of the whole map, each once', () => {
  // two avenues of two carriageways each that cross, the four junctions 14 m apart, and streets farther on; the data
  // ends its lines where streets meet
  const lines = []
  const run = (stops, place, code) => { for (let i = 1; i < stops.length; i++) lines.push({ points: [place(stops[i - 1]), place(stops[i])], code }) }
  for (const at of [0, 14]) {
    run([-200, ...(at ? [] : [-100]), 0, 14, 90, 200], x => [x, at], PRIMARY)
    run([-200, 0, 14, 200], y => [at, y], RESIDENTIAL)
  }
  lines.push({ points: [[90, 0], [90, -80]] }, { points: [[90, 14], [90, 80]] }, { points: [[-100, 0], [-100, 60]] })
  const layer = unpackLayer(packLayer({ ...layerOf(lines), code: 2, name: 'segments', added: new Map(), joined: new Map() }))
  const table = withStreets(layer, withChosen(layer, UNIT, meetingPoints(layer, UNIT)), UNIT)
  const told = list => list.map(s => [s.x, s.y, ...s.points[0]].map(v => Math.round(100 * v)).join()).sort()
  const whole = told(junctionsOf(layer, UNIT, table, looks))
  assert.ok(whole.length >= 7, `${whole.length}`)
  const packed = packLayer(layer)
  for (const count of [2, 5]) {
    const bounds = Array.from({ length: count + 1 }, (_, k) => Math.floor(layer.featureCount * k / count))
    const parts = tablesOfParts(table, layer, bounds).flatMap(({ list, ...own }, k) => {
      const part = unpackLayer(cutPacked(packed, bounds[k], bounds[k + 1], list.subarray(bounds[k + 1] - bounds[k])))
      return junctionsOf(part, UNIT, own, looks)
    })
    assert.deepEqual(told(parts), whole, `${count} parts`)
  }
})

// four arms on a deck 6.5 m high, 60 m long
const onDeck = (angles = [0, 90, 180, 270]) => angles.map(angle => { const [x, y] = way(angle); return { points: [[0, 0, 6.5], [x, y, 6.5]], spans: [1, 0, 0, 1] } })

test('a junction on a deck has a surface of its own, and no junction on the ground has one there', () => {
  const layer = layerOf([...onDeck(), ...star([0, 90, 180]).map(({ points }) => ({ points: points.map(([x, y]) => [x + 500, y]) }))])
  const table = withStreets(layer, meetingPoints(layer, UNIT), UNIT)
  assert.deepEqual([[...table.decks], [...table.streets].map(Boolean)], [[1, 0], [false, true]])
  const { surfaceOf } = deckJunctions(layer, UNIT, table, looks)
  const surface = surfaceOf(0)
  sound(surface)
  assert.equal(surface.arms.length, 4)
  // a ramp that leaves a deck at a narrow angle has none
  for (const angle of [15, 25]) {
    const fork = layerOf(onDeck([0, angle, 180]))
    assert.equal(deckJunctions(fork, UNIT, withStreets(fork, meetingPoints(fork, UNIT), UNIT), looks).surfaceOf(0), null)
  }
})

test('a surface goes along a street that turns a little and a little only as far as it lies on it', () => {
  // Chelsea Street in Boston: one street leaves the junction beside this one by 35 degrees, and the next junction is 40 m on, 5 m aside
  const bend = [[0, 0], [14, 0], [28, 1.8], [40, 5]]
  const layerOfBend = [{ points: [[-60, 0], [0, 0]], code: PRIMARY }, { points: [...bend, [90, 25]], code: PRIMARY }, { points: [[0, 0], [60, 42]], code: PRIMARY }, { points: [[40, 5], [50, -40]], code: PRIMARY }]
  const half = looks[0].half(segmentStyle(1, PRIMARY), { width: 0 }, false)
  // (the right edge of the street, which comes 1.8 m to the left on its first 28 m)
  const [surface] = surfacesOf(layerOfBend).filter(own => Math.hypot(own.x, own.y) < 6)
  const ends = roundOf(surface).filter(([x, y]) => x > 0 && y < 0)
  assert.ok(ends.length > 0)
  for (const [x, y] of ends) assert.ok(y > -half + Math.max(0, (x - 14) * 1.8 / 14) - 1.1, `${x}, ${y}`)
})
