// Tests of viewer/segments.js: node --test "viewer/**/*.test.mjs"
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { readCity } from './reader.js'
import { segmentGeometry, segmentStyle, edgeStates, bridgeTint, vertexHeights } from './segments.js'

const here = dirname(fileURLToPath(import.meta.url))

async function golden () {
  const data = await readFile(join(here, '..', 'testdata', 'golden', 'segments.city.parquet'))
  const city = await readCity(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength))
  return city.layers.find(l => l.name === 'segments')
}

// A layer object as the reader returns it, from [kind, class, [[x, y], ...], spans, zs] per
// feature, one part each, coordinates in file units (0.1 m), heights in decimetres.
function layerOf (features) {
  const x = []
  const y = []
  const vertexOffsets = [0]
  for (const [, , points] of features) {
    for (const [px, py] of points) { x.push(px); y.push(py) }
    vertexOffsets.push(x.length)
  }
  return {
    featureCount: features.length,
    kind: features.map(f => f[0]),
    block: features.map(() => 0),
    partOffsets: features.map((_, i) => i).concat(features.length),
    vertexOffsets,
    x,
    y,
    roles: features.map(() => 0),
    columns: {
      class: features.map(f => f[1]),
      subclass: features.map(() => 0),
      spans: features.map(f => f[3]),
      zs: features.map(f => f[4] || [])
    }
  }
}

const all = layer => Array.from({ length: layer.featureCount }, (_, i) => i)

// Vertex pairs of a buffer as { centre: [x, y, z], half }, in order.
function pairs (buffer) {
  const out = []
  const p = buffer.positions
  for (let i = 0; i < p.length; i += 6) {
    const centre = [(p[i] + p[i + 3]) / 2, (p[i + 1] + p[i + 4]) / 2, (p[i + 2] + p[i + 5]) / 2]
    out.push({ centre, half: Math.hypot(p[i] - p[i + 3], p[i + 2] - p[i + 5]) / 2 })
  }
  return out
}

const near = (a, b) => Math.abs(a - b) < 1e-4

test('a width span changes the ribbon at its vertices without a gap', () => {
  // a primary road along x, 0 to 50 m, 7.5 m wide over vertices 2 to 4
  const line = [0, 100, 200, 300, 400, 500].map(x => [x, 0])
  const layer = layerOf([[1, 3, line, [4, 75, 2, 4]]])
  const { byClass, counts } = segmentGeometry(layer, all(layer), 0.1)
  const ground = byClass.get('primary').ground
  assert.equal(counts.stretches, 3)
  assert.equal(ground.triangles, 2 * 5)
  const ps = pairs(ground)
  // three strips: vertices 0-2, 2-4, 4-5; each shared vertex appears twice, on one centre
  assert.equal(ps.length, 3 + 3 + 2)
  assert.deepEqual(ps.map(p => Math.round(p.centre[0] * 10) / 10), [0, 10, 20, 20, 30, 40, 40, 50])
  assert.ok(near(ps[2].half, 7) && near(ps[3].half, 3.75), 'width changes at vertex 2')
  assert.ok(near(ps[5].half, 3.75) && near(ps[6].half, 7), 'and back at vertex 4')
  for (const p of ps) assert.equal(p.centre[1], 0)
})

test('a tunnel stretch is left out and the rest drawn', async () => {
  const layer = await golden()
  // feature 1: a subway in a tunnel over its whole length
  const { byClass, counts } = segmentGeometry(layer, [1], 0.1)
  assert.equal(counts.tunnels, 1)
  assert.equal(byClass.get('subway').ground.triangles + byClass.get('subway').raised.triangles, 0)
  const line = [0, 100, 200, 300].map(x => [x, 0])
  const partly = layerOf([[2, 3, line, [2, 0, 1, 2]]])
  const result = segmentGeometry(partly, [0], 0.1)
  assert.equal(result.byClass.get('subway').ground.triangles, 2 * 2) // edges 0 and 2
})

test('a deck and the ramps onto it take the heights of the file', () => {
  // rail along x, 0 to 60 m; bridge over vertices 2 to 5; ramps on edges 1 and 5
  const line = [0, 100, 200, 300, 400, 500, 600].map(x => [x, 0])
  const layer = layerOf([[2, 1, line, [1, 0, 2, 5], [0, 0, 35, 70, 70, 70, 0]]])
  const { byClass, counts } = segmentGeometry(layer, all(layer), 0.1)
  const rail = byClass.get('standard_gauge')
  assert.equal(counts.raised, 3) // ramp, deck, ramp
  const heights = pairs(rail.raised).map(p => Math.round(p.centre[1] * 100) / 100)
  assert.deepEqual(heights, [0, 3.5, 3.5, 7, 7, 7, 7, 0])
  const style = segmentStyle(2, 1)
  // the ramps keep the class colour, the deck is tinted
  assert.deepEqual([...rail.raised.colours.subarray(0, 3)], style.colour)
  assert.deepEqual([...rail.raised.colours.subarray(12, 15)], bridgeTint(style.colour))
  assert.notDeepEqual(bridgeTint(style.colour), style.colour)
  assert.equal(rail.ground.triangles, 2) // edge 0 alone lies on the ground
})

test('a ramp is as long as the file says, over several edges', () => {
  const line = [0, 100, 200, 300, 400].map(x => [x, 0])
  const layer = layerOf([[1, 3, line, [], [0, 20, 40, 65, 65]]])
  const ps = pairs(segmentGeometry(layer, all(layer), 0.1).byClass.get('primary').raised)
  assert.deepEqual(ps.map(p => [Math.round(p.centre[0]), Math.round(p.centre[1] * 10) / 10]), [
    [0, 0], [10, 2], [20, 4], [30, 6.5], [40, 6.5]
  ])
})

test('a deck that runs into a tunnel comes down and does not end in the air', () => {
  // deck at 6.5 m, descending to the portal (-6.5 m) at vertex 4, tunnel over 4 to 6
  const line = [0, 100, 200, 300, 400, 500, 600].map(x => [x, 0])
  const zs = [65, 65, 30, 0, -65, -80, -80]
  const layer = layerOf([[1, 1, line, [1, 0, 0, 3, 2, 0, 4, 6], zs]])
  const { byClass, counts } = segmentGeometry(layer, all(layer), 0.1)
  const motorway = byClass.get('motorway')
  assert.equal(counts.tunnels, 1)
  const raised = pairs(motorway.raised)
  assert.equal(raised.at(-1).centre[1], 0) // the deck reaches the ground where it is drawn last
  const ground = pairs(motorway.ground)
  assert.ok(ground.every(p => p.centre[1] === 0)) // below the ground: flat on it
  assert.ok(ground.some(p => near(p.centre[0], 40)))
  assert.ok(!ground.some(p => p.centre[0] > 40 + 1e-6)) // the tunnel is not drawn
})

test('decks are drawn at the heights of the file where two cross', () => {
  const a = [[0, 500], [1000, 500]]
  const b = [[500, 0], [500, 1000]]
  const layer = layerOf([
    [1, 1, a, [1, 0, 0, 1, 3, 1, 0, 1], [65, 65]],
    [1, 1, b, [1, 0, 0, 1, 3, 2, 0, 1], [140, 140]]
  ])
  const tops = pairs(segmentGeometry(layer, all(layer), 0.1).byClass.get('motorway').raised).map(p => p.centre[1])
  assert.deepEqual(tops, [6.5, 6.5, 14, 14])
})

test('heights of the wrong length or none mean the ground', () => {
  const line = [[0, 0], [100, 0], [200, 0]]
  const layer = layerOf([[1, 3, line, [], []], [1, 3, line, [], [10, 20]]])
  assert.deepEqual(vertexHeights(layer, 0), [0, 0, 0])
  assert.deepEqual(vertexHeights(layer, 1), [0, 0, 0])
})

test('hidden classes are not drawn', async () => {
  const layer = await golden()
  const { byClass, counts } = segmentGeometry(layer, all(layer), 0.1, new Set(['footway', 'path']))
  assert.ok(!byClass.has('footway'))
  assert.equal(counts.hidden, 1)
  const rail = segmentGeometry(layer, all(layer), 0.1, new Set(['rail']))
  assert.ok(![...rail.byClass.values()].some(g => g.group === 'rail'))
})

test('edge states read every span kind and keep an unknown one out', async () => {
  const layer = await golden()
  const edges = edgeStates(layer, 0) // bridge 1-3, order 1 over 2-5, width 7.5 m over 0-5
  assert.deepEqual(edges.map(e => [e.bridge, e.order, e.width]), [
    [false, 0, 7.5], [true, 0, 7.5], [true, 1, 7.5], [false, 1, 7.5], [false, 1, 7.5]
  ])
  const two = edgeStates(layer, 2) // a span kind no reader knows is ignored
  assert.equal(two.filter(e => e.bridge).length, 2)
})
