// Tests of viewer/houses.js: node --test "viewer/**/*.test.mjs"
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { HOUSE, buildingStands, inSteps } from './houses.js'
import { buildingGeometry, roofOf } from './mesh.js'
import { corners } from './blocks-corners.mjs'

const ASSUMED = 4
const KNOWN = 1
// a ground by a function, whose mesh has a point every 5 m
const on = heightAt => ({
  heightAt,
  points (west, south, east, north, visit) { for (let y = Math.ceil(south / 5) * 5; y <= north; y += 5) for (let x = Math.ceil(west / 5) * 5; x <= east; x += 5) visit(x, y, heightAt(x, y)) }
})
const box = (x, y, w, d) => [[x, y], [x + w, y], [x + w, y + d], [x, y + d]]

// One feature a ring, in metres; `height`: metres and where each is from.
function houses (rings, heights, sources = heights.map(() => ASSUMED)) {
  const vertexOffsets = [0]
  for (const ring of rings) vertexOffsets.push(vertexOffsets[vertexOffsets.length - 1] + ring.length)
  return {
    featureCount: rings.length,
    partOffsets: rings.map((_, n) => n).concat(rings.length),
    vertexOffsets,
    roles: rings.map(() => 0),
    kind: rings.map(() => 1),
    x: rings.flat().map(p => Math.round(10 * p[0])),
    y: rings.flat().map(p => Math.round(10 * p[1])),
    columns: { height_dm: heights.map(h => 10 * h), height_source: sources }
  }
}

test('House lower than the slope beneath it: a storey shows on the high side and the foot does not float', () => {
  const slope = on(x => 0.7 * x) // 7 m over the 10 m of the house
  for (const source of [KNOWN, ASSUMED]) {
    const layer = houses([box(20, 0, 10, 10)], [6], [source])
    const stands = buildingStands(layer, 0.1, slope)
    assert.ok(Math.abs(stands.bases[0] - 14) < 1e-9)
    assert.ok(Math.abs(roofOf(layer, 0, stands) - (21 + HOUSE.storey / 10)) < 0.11, `the roof lies at ${roofOf(layer, 0, stands)}`)
    // and so it is drawn, with one level roof
    const { positions } = corners(buildingGeometry(layer, [0], 0.1, stands))
    const heights = new Set([...positions].filter((_, k) => k % 3 === 1).map(h => h.toFixed(2)))
    assert.deepEqual([...heights].map(Number).sort((a, b) => a - b), [14, 23.5])
  }
})

test('Row along a steep street: each house has its own level foot and roof, and the row climbs in steps', () => {
  const layer = houses([0, 8, 16, 24].map(x => box(x, 0, 8, 12)), [6, 6, 6, 6])
  const stands = buildingStands(layer, 0.1, on(x => 0.2 * x))
  const roofs = [0, 1, 2, 3].map(f => roofOf(layer, f, stands))
  for (let f = 1; f < 4; f++) {
    assert.ok(Math.abs(stands.bases[f] - stands.bases[f - 1] - 1.6) < 1e-9)
    assert.ok(Math.abs(roofs[f] - roofs[f - 1] - 1.6) < 1e-9)
  }
})

test('House on level ground: it is as high as the file says, a low shed too', () => {
  const layer = houses([box(0, 0, 10, 10), box(20, 0, 3, 3), box(40, 0, 30, 30)], [12, 2, 6])
  // and small bumps are level ground
  for (const ground of [on(() => 5), on((x, y) => 5 + 0.7 * Math.sin(x / 9) * Math.cos(y / 7))]) {
    const { lifts } = buildingStands(layer, 0.1, ground)
    assert.equal(lifts[0], 0)
    assert.equal(lifts[2], 0)
    assert.ok(lifts[1] <= 4)
  }
  assert.deepEqual([...buildingStands(layer, 0.1, on(() => 5)).lifts], [0, 0, 0])
})

test('a height nobody knows counts from the middle of a slope, one that is known from the lowest ground', () => {
  const rings = [box(0, 0, 20, 10), box(0, 0, 20, 10)]
  const { lifts } = buildingStands(houses(rings, [12, 12], [KNOWN, ASSUMED]), 0.1, on(x => 0.2 * x))
  assert.deepEqual([...lifts], [0, 20])
})

test('Dip between two corners: the wall reaches down into it', () => {
  const layer = houses([box(0, 0, 60, 10)], [12])
  const { bases } = buildingStands(layer, 0.1, on((x, y) => 20 - 6 * Math.max(0, 1 - Math.abs(x - 30) / 12)))
  assert.ok(bases[0] < 14.5, `the foot lies at ${bases[0]}`)
})

test('Mound beneath a house: no ground shows on the roof or above it', () => {
  const mound = on((x, y) => 9 * Math.max(0, 1 - Math.hypot(x - 20, y - 20) / 15))
  const layer = houses([box(0, 0, 40, 40)], [6])
  const stands = buildingStands(layer, 0.1, mound)
  assert.ok(roofOf(layer, 0, stands) >= 9 + 2)
  assert.equal(stands.bases[0], 0)
})

test('a low building on steep ground climbs it in steps of its own, a high one does not', () => {
  const slope = on((x, y) => 0.5 * y)
  const layer = houses([box(0, 0, 60, 40), box(100, 0, 60, 40), box(200, 0, 30, 10)], [6, 15, 6])
  const stands = buildingStands(layer, 0.1, slope)
  const { features, steps } = inSteps(layer, 0.1, slope, [0, 1, 2], stands)
  assert.deepEqual(features, [1, 2])
  assert.equal(steps.featureCount, 3) // 20 m in steps of about 6
  assert.deepEqual(steps.whole, [0, 0, 0])
  const own = buildingStands(steps, 0.1, slope)
  let area = 0
  for (let f = 0; f < 3; f++) {
    // each a level roof a storey or more above its own ground, and one above another
    assert.ok(roofOf(steps, f, own) < 0.5 * 40 / 3 * (f + 1) + 7)
    if (f) assert.ok(roofOf(steps, f, own) > roofOf(steps, f - 1, own) + 5)
    const [a, b] = [steps.vertexOffsets[f], steps.vertexOffsets[f + 1]]
    for (let v = a, w = b - 1; v < b; w = v++) area += (steps.x[w] * steps.y[v] - steps.x[v] * steps.y[w]) / 2
  }
  assert.ok(Math.abs(Math.abs(area) / 100 - 60 * 40) < 5, 'together they cover the building')
  // where none climbs nothing is made
  assert.equal(inSteps(layer, 0.1, slope, [1, 2], stands).steps, null)
})

test('the steps of a building with a courtyard keep it, and all look as the building does', () => {
  const layer = houses([box(0, 0, 60, 60)], [6])
  layer.partOffsets = [0, 2]
  layer.vertexOffsets = [0, 4, 8]
  layer.roles = [0, 1]
  const yard = box(20, 20, 20, 20).reverse()
  layer.x = [...layer.x, ...yard.map(p => 10 * p[0])]
  layer.y = [...layer.y, ...yard.map(p => 10 * p[1])]
  const slope = on((x, y) => 0.3 * y)
  const { steps } = inSteps(layer, 0.1, slope, [0], buildingStands(layer, 0.1, slope))
  const { positions, index } = corners(buildingGeometry(steps, [0, 1, 2], 0.1, buildingStands(steps, 0.1, slope)))
  let roofs = 0
  for (let t = 0; t < index.length; t += 3) {
    const [a, b, c] = [0, 1, 2].map(k => 3 * index[t + k])
    roofs += Math.abs((positions[b] - positions[a]) * (positions[c + 2] - positions[a + 2]) - (positions[c] - positions[a]) * (positions[b + 2] - positions[a + 2])) / 2
  }
  assert.ok(Math.abs(roofs - (3600 - 400)) < 1)
  const shapes = buildingGeometry(steps, [0, 1, 2], 0.1, null)
  for (let k = 4; k < shapes.facts.length; k++) assert.equal(shapes.facts[k], shapes.facts[k % 4])
})
