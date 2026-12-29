// Tests of viewer/roads.js and viewer/paints.js: node --test "viewer/**/*.test.mjs"
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Ground, LEVEL, levelLine } from './drape.js'
import { FACE_KIND, KINDS, bodyKinds, kindOf, landKind, paintsOf, plainPaints, roadKind, toKinds } from './paints.js'
import { LAND_USE_COLOURS } from './landuse.js'
import { LAND_USE_KINDS } from './reader.js'
import { drawnRoads } from './road-room.js'
import { ASIDE_M, FITTED, LOOKS, besideBodies, packSpots, spotGrid, widthsOf } from './roads.js'
import { modelPaints, modelRoadWidth, paintModel } from './model-fields.js'
import { naturalPaints, ribbonLook } from './natural.js'
import { CONCRETE, segmentClasses, segmentPart } from './segments.js'
import { WATER_COLOUR } from './water.js'

const UNIT = 0.1
const WIDTH = 4
const [ROAD, RAIL] = [1, 2]

// lines of points in metres: { points, kind, code, spans, oneway }
function layerOf (lines) {
  const layer = { featureCount: lines.length, kind: [], block: [], roles: [], partOffsets: [0], vertexOffsets: [0], x: [], y: [], columns: { class: [], subclass: [], spans: [], zs: [], oneway: [] } }
  for (const { points, kind = ROAD, code = 2, spans = [], oneway = true } of lines) {
    layer.kind.push(kind)
    layer.block.push(0)
    layer.roles.push(0)
    for (const [x, y] of points) { layer.x.push(x * 10); layer.y.push(y * 10) }
    layer.vertexOffsets.push(layer.x.length)
    layer.partOffsets.push(layer.vertexOffsets.length - 1)
    layer.columns.class.push(code)
    layer.columns.subclass.push(0)
    layer.columns.spans.push(spans)
    layer.columns.zs.push(points.map(() => 0))
    layer.columns.oneway.push(oneway)
  }
  return layer
}
// two carriageways that state the width of the whole street along a part of their way, and a railway
const street = () => layerOf([
  { points: [[20, 20], [60, 22], [110, 30], [180, 30]], spans: [WIDTH, 240, 1, 3] },
  { points: [[20, 29], [60, 31], [110, 39], [180, 39]], spans: [WIDTH, 240, 1, 3] },
  { points: [[20, 100], [90, 110], [180, 90]], kind: RAIL, code: 1 },
  { points: [[20, 150], [180, 160]], code: 6, oneway: false }
])
const all = layer => layer.kind.map((_, f) => f)
const ground = new Ground({
  header: { cell_m: 20, height_unit_m: 0.1, first_point: [0, 0] }, pointsX: 11, pointsY: 11,
  heights: Int32Array.from({ length: 121 }, (_, k) => 10 * (Math.floor(k / 11) * 8 + 3 * Math.sin(k)))
}, 20)
const level = { line: (xs, ys, half) => levelLine(xs, ys, ground, half), groundAt: (x, y) => ground.heightAt(x, y), face: LEVEL.face, faceColour: [1, 2, 3] }

// the triangles of a ribbon as a look draws them, without those that are nothing
function trianglesOf ({ positions, index, asides, colours }, look) {
  const k = LOOKS.indexOf(look)
  const out = []
  for (let t = 0; t < index.length; t += 3) {
    const corners = [...index.subarray(t, t + 3)].map(v => {
      if (asides && !(colours[3 * v + 1] & (1 << k))) return null
      const [dx, dz] = asides && k ? [asides[4 * v + 2 * (k - 1)], asides[4 * v + 2 * (k - 1) + 1]] : [0, 0]
      return [positions[3 * v] + dx * ASIDE_M, positions[3 * v + 1], positions[3 * v + 2] + dz * ASIDE_M]
    })
    if (corners[0]) out.push(corners.flat())
    else assert.ok(!corners[1] && !corners[2], 'a triangle belongs to a look as a whole')
  }
  return out.sort((a, b) => { for (let i = 0; i < 9; i++) if (Math.abs(a[i] - b[i]) > 0.05) return a[i] - b[i]; return 0 })
}

const own = {
  natural: layer => [drawnRoads(layer, UNIT), ribbonLook(false)],
  model: layer => [drawnRoads(layer, UNIT), { width: style => modelRoadWidth(style, false) }],
  plain: layer => [drawnRoads(layer, UNIT), {}]
}
for (const name of ['level', 'ground']) {
  test(`one ribbon is as wide in every look as the look's own (${name === 'level' ? 'on terrain' : 'flat'})`, () => {
    const layer = street()
    const fitted = drawnRoads(layer, UNIT)
    const classes = segmentClasses(layer, all(layer))
    const more = name === 'level' ? { level } : {}
    const shared = segmentPart(fitted, all(fitted), UNIT, {
      ...more, classes, only: 'lying', kind: roadKind, faceKind: FACE_KIND,
      widths: widthsOf({ natural: ribbonLook(false).half, model: style => modelRoadWidth(style, false), ...(name === 'ground' && { layer: fitted, unit: UNIT }) })
    })
    assert.equal(shared.bodies.triangles, 0)
    for (const look of LOOKS) {
      const [lines, options] = own[look](layer)
      const [a, b] = [trianglesOf(shared[name], look), trianglesOf(segmentPart(lines, all(lines), UNIT, { ...more, classes, ...options })[name], look)]
      assert.equal(a.length, b.length, look)
      const at = list => list.map(t => [0, 3, 6].map(i => t.slice(i, i + 3).map(v => Math.round(v * 20) / 20).join()).sort().join(' '))
      // to the centimetres the vertex carries, whatever the order
      const left = new Set(at(b))
      let off = 0
      for (const key of at(a)) if (!left.has(key)) off++
      const near = (p, q) => p.every((v, i) => Math.abs(v - q[i]) < 0.02)
      assert.ok(off === 0 || a.every(t => b.some(u => near(t, u))), look)
    }
  })
}

test('every kind has a colour in every look, that of the plain look its own', () => {
  assert.ok(KINDS.length < 256)
  assert.equal(new Set(KINDS.map(k => k.name)).size, KINDS.length)
  for (const paints of [plainPaints(), naturalPaints(false), naturalPaints(true), modelPaints()]) {
    assert.equal(paints.length, 3 * KINDS.length)
    assert.ok(paints.every(v => v >= 0 && v <= 1))
  }
  for (const name of Object.values(LAND_USE_KINDS)) {
    const k = landKind(name)[0]
    assert.deepEqual([...plainPaints().subarray(3 * k, 3 * k + 3)].map(v => Math.round(255 * v)), LAND_USE_COLOURS[name])
  }
  assert.deepEqual([...paintsOf(({ name }) => (name === 'water' ? [255, 0, 0] : [0, 0, 0])).subarray(3 * kindOf('water'), 3 * kindOf('water') + 3)], [1, 0, 0])
})

test('colours become kinds, and one that no kind has is told', () => {
  assert.deepEqual([...toKinds({ colours: Uint8Array.from([...WATER_COLOUR, ...WATER_COLOUR]) }).colours], [kindOf('water'), 0, 0, kindOf('water'), 0, 0])
  assert.throws(() => toKinds({ colours: Uint8Array.of(1, 2, 3) }), /no kind/)
})

// a road, a footway and a railway, each over a bridge, up a ramp and down into a trench that ends in a tunnel
const [BRIDGE, TUNNEL] = [1, 2]
const crossings = () => {
  const lines = [[ROAD, 2], [ROAD, 11], [RAIL, 1], [ROAD, 6]].map(([kind, code], k) => ({ kind, code, points: [0, 60, 120, 180, 240, 300, 360].map(x => [x, 40 * k + x / 20]), spans: [BRIDGE, 1, 1, 2, TUNNEL, 1, 5, 6] }))
  const layer = layerOf(lines)
  layer.columns.zs = lines.map(() => [0, 70, 70, 0, -40, -40, -40])
  return layer
}
const bodiesOf = (layer, options) => segmentPart(layer, all(layer), UNIT, { only: 'standing', classes: segmentClasses(layer, all(layer)), ...options }).bodies

test('the bridges of the two looks are one body, whose vertices go where the other has them', () => {
  const layer = crossings()
  const natural = bodiesOf(layer, { ...ribbonLook(false), ...bodyKinds(FITTED) })
  const model = bodiesOf(layer, { width: style => modelRoadWidth(style, false) })
  const both = besideBodies(natural, model)
  assert.deepEqual([...both.index], [...model.index])
  assert.equal(both.asides.length, 4 * both.positions.length / 3)
  let moved = 0
  for (let v = 0; v < both.positions.length / 3; v++) {
    const [dx, dz, ...rest] = both.asides.subarray(4 * v, 4 * v + 4)
    if (dx || dz) moved++
    const place = [both.positions[3 * v] + dx * ASIDE_M, both.positions[3 * v + 1], both.positions[3 * v + 2] + dz * ASIDE_M]
    place.forEach((p, n) => assert.ok(Math.abs(p - model.positions[3 * v + n]) < 0.003))
    assert.deepEqual(rest, [0, 0])
  }
  // only the beds of the rails are not as wide in both
  assert.ok(moved > 0 && moved < both.asides.length / 8)
})

test('every part of a bridge is of a kind, whose colour in a look is what the look builds it of', () => {
  const layer = crossings()
  const looks = [
    ['natural', naturalPaints(false), bodiesOf(layer, ribbonLook(false))],
    ['natural, high', naturalPaints(true), bodiesOf(layer, ribbonLook(true))],
    ['model', modelPaints(), paintModel(bodiesOf(layer, { width: style => modelRoadWidth(style, false), side: style => (style.group === 'rail' ? style.colour : CONCRETE) }))],
    ['plain', plainPaints(), bodiesOf(layer, {})]
  ]
  for (const [name, paints, own] of looks) {
    const { colours } = bodiesOf(layer, { ...(name.startsWith('natural') ? ribbonLook(false) : {}), ...bodyKinds(FITTED) })
    assert.equal(colours.length, own.colours.length)
    const seen = new Set()
    for (let k = 0; k < colours.length; k += 3) {
      assert.ok(colours[k] < KINDS.length)
      assert.equal(colours[k + 1], FITTED)
      const kind = KINDS[colours[k]]
      seen.add(kind.name.replace('oneway/', ''))
      assert.deepEqual([...paints.subarray(3 * colours[k], 3 * colours[k] + 3)].map(v => Math.round(255 * v)), [...own.colours.subarray(k, k + 3)], `${name}: ${kind.name}`)
    }
    for (const part of ['deck/road/trunk', 'road/trunk', 'concrete/road', 'side/rail', 'parapet/light', 'trench/rail', 'portal']) assert.ok(seen.has(part), part)
  }
})

// what a shader reads of the packed vertex `n` (roads.js SPOTS)
function unpacked ({ spots, spotGrid: { low, step } }, n) {
  const [a, b, c, d] = spots.subarray(4 * n + 4)
  const signed = v => (v << 20 >> 20) / 64
  return {
    place: [low[0] + (a & 0xfffff) * step[0], low[1] + (b >>> 8 & 0xffff) * step[1], low[2] + (a >>> 20 | (b & 255) << 12) * step[0]],
    code: [c & 127, c >>> 7 & 7, c >>> 10 & 63],
    pull: ((b >>> 24) / 255) ** 2 * 64,
    ways: [signed(d), signed(d >>> 12), signed(d >>> 24 | (c >>> 16 & 15) << 8), signed(c >>> 20)]
  }
}

test('a vertex in sixteen bytes says where it is, what it is and how the other looks have it', () => {
  const extent = [-5000, -5000, 5000, 5000]
  const grid = spotGrid(extent, Float32Array.of(-3, 40))
  assert.deepEqual(grid.step, [1 / 64, 1 / 64])
  const positions = Float32Array.of(-5012.3, -140, 5011.7, 0, 0, 0, 4999.99, 510.2, -5020.4)
  const colours = Uint8Array.of(KINDS.length - 1, 7, 31, 0, 1, 0, 64, 4, 5)
  const pulls = Float32Array.of(0.3, 12.34, 63)
  const asides = Int16Array.of(-8000, 8000, 300, -300, 0, 0, 0, 0, 1, -256, 32767, -32767)
  const given = { positions, colours, pulls, asides }
  const now = structuredClone(given)
  const packed = packSpots({ ...given, index: Uint32Array.of(0, 1, 2), triangles: 1 }, grid)
  assert.equal(packed.spots.length, 4 * 5)
  assert.ok(packed.beside && !packed.positions)
  for (let n = 0; n < 3; n++) {
    const { place, code, pull, ways } = unpacked(packed, n)
    place.forEach((v, k) => assert.ok(Math.abs(v - now.positions[3 * n + k]) <= 1 / 128 + 1e-3, `${v}`))
    assert.deepEqual(code, [...now.colours.subarray(3 * n, 3 * n + 3)])
    assert.ok(pull >= now.pulls[n] - 1e-5 && pull < now.pulls[n] + 0.6)
    ways.forEach((v, k) => assert.ok(Math.abs(v - Math.max(-32, Math.min(32, now.asides[4 * n + k] * ASIDE_M))) <= 1 / 64))
  }
  // so far from one end to the other that a step has to be longer
  assert.ok(spotGrid([0, 0, 50000, 40000]).step[0] === 1 / 16)
  assert.equal(packSpots({ triangles: 0 }, grid).triangles, 0)
})

test('faces that follow one another share their vertices, and a road under the ground has a limit of its own', () => {
  const layer = street()
  const of = level => segmentPart(layer, all(layer), UNIT, { level, only: 'lying', kind: roadKind, faceKind: FACE_KIND, classes: segmentClasses(layer, all(layer)), widths: widthsOf({ natural: ribbonLook(false).half, model: style => modelRoadWidth(style, false) }) })
  const count = ({ level: { colours } }) => { let n = 0; for (let k = 0; k < colours.length; k += 3) n += Number(colours[k] === FACE_KIND); return n }
  const [full, high] = [of(level), of({ ...level, cut: 1e9 })]
  assert.ok(full.counts.faces > 4 && count(full) < 4 * full.counts.faces)
  assert.ok(high.counts.faces > 0 && high.counts.faces < full.counts.faces)
})

test('beside a path only the plain look draws a low face', () => {
  const FOOTWAY = 11
  const RESIDENTIAL = 6
  const looksOf = code => {
    const layer = layerOf([{ points: [[20, 60], [180, 60]], code, oneway: false }])
    const { level: { colours } } = segmentPart(layer, all(layer), UNIT, { level: { ...level, pathFace: 1e9 }, only: 'lying', kind: roadKind, faceKind: FACE_KIND, classes: segmentClasses(layer, all(layer)), widths: widthsOf({ natural: ribbonLook(false).half, model: style => modelRoadWidth(style, false) }) })
    let looks = 0
    for (let k = 0; k < colours.length; k += 3) if (colours[k] === FACE_KIND) looks |= colours[k + 1]
    return LOOKS.filter((_, k) => looks & (1 << k))
  }
  assert.deepEqual(looksOf(RESIDENTIAL), LOOKS)
  assert.deepEqual(looksOf(FOOTWAY), ['plain'])
})
