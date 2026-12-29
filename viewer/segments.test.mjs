// Tests of viewer/segments.js: node --test "viewer/**/*.test.mjs"
import { liftOver, packPiers, piersOf } from './segments.js'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { readCity } from './reader.js'
import {
  segmentGeometry, segmentStyle, edgeStates, bridgeTint, vertexHeights, visibleIndex, hiddenIds,
  PARAPET_M, PORTAL, PIER_SPACING_M, DECK_THICKNESS_M, LIGHT_DECK_THICKNESS_M, partEnd
} from './segments.js'

const here = dirname(fileURLToPath(import.meta.url))

async function golden () {
  const data = await readFile(join(here, '..', 'testdata', 'golden', 'segments.city.parquet'))
  const city = await readCity(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength))
  return city.layers.find(l => l.name === 'segments')
}

// A layer object as the reader returns it, from [kind, class, [[x, y], ...], spans, zs,
// oneway] per feature, one part each, coordinates in file units (0.1 m), heights in
// decimetres.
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
      spans: features.map(f => f[3] || []),
      zs: features.map(f => f[4] || []),
      oneway: features.map(f => Boolean(f[5]))
    }
  }
}

const all = layer => Array.from({ length: layer.featureCount }, (_, i) => i)

// Every vertex of a packed buffer as { p: [x, y, z], c: [r, g, b] }.
function vertices (packed) {
  const out = []
  for (let i = 0; i < packed.positions.length; i += 3) {
    out.push({ p: [packed.positions[i], packed.positions[i + 1], packed.positions[i + 2]], c: [...packed.colours.subarray(i, i + 3)] })
  }
  return out
}

// Centre and half width of every pair of strip vertices (two per point), in order.
function pairs (packed) {
  const out = []
  const p = packed.positions
  for (let i = 0; i < p.length; i += 6) {
    const centre = [(p[i] + p[i + 3]) / 2, (p[i + 1] + p[i + 4]) / 2, (p[i + 2] + p[i + 5]) / 2]
    out.push({ centre, half: Math.hypot(p[i] - p[i + 3], p[i + 2] - p[i + 5]) / 2 })
  }
  return out
}

const near = (a, b, eps = 1e-4) => Math.abs(a - b) < eps

test('a width span changes the ribbon at its vertices without a gap', () => {
  // a primary road along x, 0 to 50 m, 7.5 m wide over vertices 2 to 4
  const line = [0, 100, 200, 300, 400, 500].map(x => [x, 0])
  const layer = layerOf([[1, 3, line, [4, 75, 2, 4]]])
  const { ground, counts } = segmentGeometry(layer, all(layer), 0.1)
  assert.equal(counts.stretches, 3)
  assert.equal(ground.triangles, 2 * 5)
  const ps = pairs(ground)
  assert.equal(ps.length, 3 + 3 + 2)
  assert.deepEqual(ps.map(p => Math.round(p.centre[0] * 10) / 10), [0, 10, 20, 20, 30, 40, 40, 50])
  assert.ok(near(ps[2].half, 7) && near(ps[3].half, 3.75), 'width changes at vertex 2')
  assert.ok(near(ps[5].half, 3.75) && near(ps[6].half, 7), 'and back at vertex 4')
  for (const p of ps) assert.equal(p.centre[1], 0)
})

test('one-way carriageways are half as wide and do not overlap', () => {
  // two one-way motorway carriageways 12 m apart: each 10 m wide, not 20 m
  const layer = layerOf([
    [1, 1, [[0, 0], [1000, 0]], [], [], true],
    [1, 1, [[1000, 120], [0, 120]], [], [], true],
    [1, 1, [[0, 600], [1000, 600]], [], [], false]
  ])
  const ps = pairs(segmentGeometry(layer, all(layer), 0.1).ground)
  assert.ok(near(ps[0].half, 5) && near(ps[2].half, 5), 'one-way: half of 20 m')
  assert.ok(near(ps[4].half, 10), 'two-way: the class width')
  assert.ok(ps[0].half + ps[2].half <= 12, 'the carriageways do not overlap')
})

test('ground ribbons are ordered by level, then by class rank', () => {
  // a level -1 primary road at height 0 and a level 0 residential street over it
  const layer = layerOf([
    [1, 6, [[0, 0], [1000, 0]], []],
    [1, 3, [[0, 10], [1000, 10]], [3, -1, 0, 1]]
  ])
  const { ground, classes } = segmentGeometry(layer, all(layer), 0.1)
  const residential = classes.find(c => c.name === 'residential').id
  const primary = classes.find(c => c.name === 'primary').id
  assert.deepEqual([...ground.cls], [primary, primary, residential, residential])
})

test('hiding a class removes exactly its triangles', () => {
  const layer = layerOf([
    [1, 3, [[0, 0], [1000, 0]], []],
    [1, 11, [[0, 50], [1000, 50]], []],
    [2, 1, [[0, 90], [1000, 90]], []]
  ])
  const { ground, classes } = segmentGeometry(layer, all(layer), 0.1)
  const hidden = hiddenIds(classes, new Set(['footway', 'rail']))
  assert.equal(hidden.size, 2)
  const primary = classes.find(c => c.name === 'primary').id
  const index = visibleIndex(ground, hidden)
  assert.equal(index.length, 6) // the primary road's two triangles
  const kept = [...ground.cls].map((c, t) => [c, t]).filter(([c]) => c === primary).map(([, t]) => t)
  assert.deepEqual([...index], kept.flatMap(t => [...ground.index.subarray(3 * t, 3 * t + 3)]))
  assert.equal(visibleIndex(ground, new Set()), ground.index)
})

test('a class filter keeps index width and ignores classes missing from the layer', () => {
  const index = new Uint32Array([70001, 70002, 70003, 0, 1, 2, 3, 4, 5])
  const packed = { index, cls: new Uint16Array([65535, 3, 65535]) }
  assert.equal(visibleIndex(packed, new Set([7])), index)
  const filtered = visibleIndex(packed, new Set([3]))
  assert.deepEqual(filtered, new Uint32Array([70001, 70002, 70003, 3, 4, 5]))
  assert.equal(filtered.buffer.byteLength, 24)
  assert.deepEqual(visibleIndex(packed, new Set([3, 65535])), new Uint32Array())
  assert.equal(visibleIndex(packed, new Set()), index)
})

test('a deck is a body: top, sides down by its thickness, underside and parapets', () => {
  // a road along x, 0 to 60 m; bridge over vertices 2 to 5 at 7 m; ramps on edges 1 and 5
  const line = [0, 100, 200, 300, 400, 500, 600].map(x => [x, 0])
  const layer = layerOf([[1, 3, line, [1, 0, 2, 5], [0, 0, 35, 70, 70, 70, 0]]])
  const { bodies, ground, counts } = segmentGeometry(layer, all(layer), 0.1)
  assert.equal(counts.raised, 3) // ramp, deck, ramp
  assert.equal(ground.triangles, 2) // edge 0 alone lies on the ground
  const deck = vertices(bodies).filter(v => v.p[0] > 20 + 1e-6 && v.p[0] < 50 - 1e-6).map(v => Math.round(v.p[1] * 100) / 100)
  for (const want of [7, 7 - DECK_THICKNESS_M, 7 + PARAPET_M]) assert.ok(deck.includes(want), `a vertex at ${want} m`)
  const style = segmentStyle(1, 3)
  assert.ok(vertices(bodies).some(v => v.c.join() === bridgeTint(style.colour).join()), 'the deck top is tinted')
})

test('tracks side by side: a rail deck has no parapet', () => {
  // two tracks 4 m apart and a crossover between them, all at 7 m
  const track = y => [0, 100, 200, 300].map(x => [x, y])
  const layer = layerOf([
    [2, 1, track(0), [1, 0, 0, 3], [70, 70, 70, 70]],
    [2, 1, track(40), [1, 0, 0, 3], [70, 70, 70, 70]],
    [2, 1, [[50, 0], [250, 40]], [1, 0, 0, 1], [70, 70]]
  ])
  const { bodies } = segmentGeometry(layer, all(layer), 0.1)
  const tops = vertices(bodies).map(v => Math.round(v.p[1] * 100) / 100)
  assert.ok(tops.includes(7) && tops.includes(7 - DECK_THICKNESS_M))
  assert.ok(!tops.some(h => h > 7 + 1e-6), 'nothing stands above the decks')
})

test('the options of a look: a width, the colour of the sides, a surface without a body', () => {
  const layer = layerOf([[2, 1, [0, 100, 200, 300].map(x => [x, 0]), [1, 0, 0, 3], [70, 70, 70, 70]]])
  const count = packed => vertices(packed).filter(v => v.c.join() === '9,8,7').length
  const plain = segmentGeometry(layer, all(layer), 0.1)
  const dressed = segmentGeometry(layer, all(layer), 0.1, { width: () => 10, side: () => [9, 8, 7] })
  assert.equal(count(plain.bodies), 0)
  assert.ok(count(dressed.bodies) > 0)
  assert.equal(dressed.bodies.triangles, plain.bodies.triangles)
  assert.ok(near(Math.max(...vertices(dressed.bodies).map(v => Math.abs(v.p[2]))), 5))
  const { bodies } = segmentGeometry(layer, all(layer), 0.1, { bare: true })
  assert.equal(bodies.triangles, 6)
  assert.ok(vertices(bodies).every(v => near(v.p[1], 7)))
})

test('stairs of a footbridge: a sloping thin deck, open below', () => {
  // steps along x from 6.5 m at 0 m down to 0 at 13 m, no bridge span
  const layer = layerOf([[1, 12, [[0, 0], [65, 0], [130, 0]], [], [65, 33, 0]]])
  const { bodies } = segmentGeometry(layer, all(layer), 0.1)
  const at0 = vertices(bodies).filter(v => near(v.p[0], 0, 1e-3)).map(v => Math.round(v.p[1] * 100) / 100)
  assert.ok(at0.includes(6.5) && at0.includes(6.5 - LIGHT_DECK_THICKNESS_M), 'a thin deck at the top')
  assert.ok(!at0.includes(0), 'no side down to the ground')
  assert.ok(!at0.includes(6.5 + PARAPET_M), 'no parapet without a bridge span')
})

test('a ramp has sides down to the ground and no parapet', () => {
  const line = [0, 100, 200, 300].map(x => [x, 0])
  const layer = layerOf([[1, 3, line, [], [0, 20, 40, 65]]])
  const { bodies } = segmentGeometry(layer, all(layer), 0.1)
  const at20 = vertices(bodies).filter(v => near(v.p[0], 20, 1e-3)).map(v => Math.round(v.p[1] * 10) / 10)
  assert.ok(at20.includes(4) && at20.includes(0), 'top at 4 m and the side down to 0')
  assert.ok(!at20.includes(4 + PARAPET_M), 'no parapet on a ramp')
})

test('heights of the wrong length or none mean the ground', () => {
  const line = [[0, 0], [100, 0], [200, 0]]
  const layer = layerOf([[1, 3, line, [], []], [1, 3, line, [], [10, 20]]])
  assert.deepEqual(vertexHeights(layer, 0), [0, 0, 0])
  assert.deepEqual(vertexHeights(layer, 1), [0, 0, 0])
})

test('a road into a tunnel: a trench with walls, an opening, a portal, the tunnel hidden', () => {
  // ground 0-20 m, descending to the portal (-6.5 m) at 40 m, tunnel 40-60 m
  const line = [0, 100, 200, 300, 400, 500, 600].map(x => [x, 0])
  const zs = [0, 0, 0, -30, -65, -80, -80]
  const layer = layerOf([[1, 3, line, [2, 0, 4, 6], zs]])
  const { bodies, openings, ghosts, counts } = segmentGeometry(layer, all(layer), 0.1)
  assert.equal(counts.sunken, 1)
  assert.equal(counts.portals, 1)
  assert.equal(counts.tunnels, 1)
  // the portal: dark, at 40 m, from -6.5 m up to the ground
  const dark = vertices(bodies).filter(v => v.c.join() === PORTAL.join())
  assert.equal(dark.length, 4)
  assert.ok(dark.every(v => near(v.p[0], 40)))
  assert.deepEqual([...new Set(dark.map(v => Math.round(v.p[1] * 10) / 10))].sort((a, b) => a - b), [-6.5, 0])
  // the opening covers the trench (20 to 40 m) at the ground
  const xs = vertices(openings).map(v => v.p[0])
  assert.ok(near(Math.min(...xs), 20) && near(Math.max(...xs), 40))
  assert.ok(vertices(openings).every(v => v.p[1] === 0))
  // nothing of the tunnel in the bodies; its ghost at the ground from 40 to 60 m
  assert.ok(!vertices(bodies).some(v => v.p[0] > 40 + 1e-6))
  assert.ok(vertices(ghosts).every(v => v.p[1] === 0 && v.p[0] >= 40 - 1e-6))
})

test('a deck that runs into a tunnel comes down into a trench, not in the air', () => {
  const line = [0, 100, 200, 300, 400, 500, 600].map(x => [x, 0])
  const zs = [65, 65, 30, 0, -65, -80, -80]
  const layer = layerOf([[1, 1, line, [1, 0, 0, 3, 2, 0, 4, 6], zs]])
  const { bodies, counts } = segmentGeometry(layer, all(layer), 0.1)
  assert.equal(counts.portals, 1)
  const last = Math.max(...vertices(bodies).filter(v => v.c.join() !== PORTAL.join()).map(v => v.p[0]))
  assert.ok(near(last, 40), 'drawn up to the portal')
})

test('indoor stretches are hidden unless asked for', () => {
  const layer = layerOf([[1, 11, [[0, 0], [1000, 0]], [5, 0, 0, 1]]])
  const hidden = segmentGeometry(layer, all(layer), 0.1)
  assert.equal(hidden.ground.triangles + hidden.bodies.triangles, 0)
  const shown = segmentGeometry(layer, all(layer), 0.1, { showIndoor: true })
  assert.equal(shown.bodies.triangles, 2)
})

test('what covers a street hides it in the ground and in a building alone', () => {
  const [INDOOR, COVERED, BRIDGE] = [5, 6, 1]
  const drawn = (kinds, heights) => {
    const layer = layerOf([[1, 11, [[0, 0], [1000, 0]], kinds.flatMap(kind => [kind, 0, 0, 1]), heights]])
    const { ground, bodies } = segmentGeometry(layer, all(layer), 0.1)
    assert.equal(edgeStates(layer, 0)[0].enclosed, ground.triangles + bodies.triangles === 0)
    return ground.triangles + bodies.triangles > 0
  }
  // under a roof it is a street like any other, and so is a covered bridge
  assert.ok(drawn([COVERED]))
  assert.ok(drawn([COVERED, BRIDGE], [65, 65]) && drawn([BRIDGE, COVERED], [65, 65]))
  // below the ground, and a storey up in a house
  assert.ok(!drawn([COVERED], [-80, -80]) && !drawn([COVERED], [0, -20]) && !drawn([COVERED], [65, 65]))
  assert.ok(!drawn([INDOOR]) && !drawn([INDOOR, COVERED]))
})

test('piers stand under a high deck at the spacing, not on a street below, the same every time', () => {
  // a road deck 10 m high over 100 m; a street crosses under it at 60 m
  const deck = [1, 3, [[0, 0], [1000, 0]], [1, 0, 0, 1], [100, 100]]
  const street = [1, 6, [[600, -300], [600, 300]], []]
  const layer = layerOf([deck, street])
  const first = segmentGeometry(layer, all(layer), 0.1).piers
  assert.equal(PIER_SPACING_M.road, 30)
  const [columns, heads] = [first.filter(p => p.bottom === 0), first.filter(p => p.bottom > 0)]
  assert.deepEqual(columns.map(p => Math.round(p.x)), [30, 90]) // the one at 60 m stands on the street
  assert.equal(heads.length, 2)
  assert.ok(heads.every((p, k) => near(p.bottom + p.height, 10 - DECK_THICKNESS_M) && near(columns[k].height, p.bottom)))
  assert.deepEqual(segmentGeometry(layer, all(layer), 0.1).piers, first)
  // a deck whose underside is 3 m or lower gets no pier
  const low = layerOf([[1, 3, [[0, 0], [1000, 0]], [1, 0, 0, 1], [40, 40]]])
  assert.equal(segmentGeometry(low, all(low), 0.1).piers.length, 0)
})

test('no pier stands on a ramp or in a trench beneath, over its full width', () => {
  const deck = [1, 3, [[0, 0], [2000, 0]], [1, 0, 0, 1], [140, 140]]
  const piersWith = (...others) => { const layer = layerOf([deck, ...others]); return segmentGeometry(layer, all(layer), 0.1).piers }
  const alone = piersWith()
  assert.ok(alone.length >= 5)
  const half = segmentStyle(1, 6).width / 2
  for (let x = 400; x <= 1600; x += 70) {
    // a ramp 3 to 5 m up and an underpass 4 m down, both across at an angle
    for (const zs of [[30, 50], [-40, -40]]) {
      const [a, b] = [[x - 300, -400], [x + 300, 400]]
      const piers = piersWith([1, 6, [a, b], [], zs])
      assert.ok(piers.length >= alone.length - 1, `${piers.length} piers of ${alone.length}`)
      for (const p of piers) {
        if (p.bottom > 0) continue // a head
        for (const [u, v] of [[-1, -1], [-1, 0], [-1, 1], [0, 0], [1, -1], [1, 0], [1, 1]]) {
          const [x1, y1] = [p.x + u * p.along / 2, p.y + v * p.across / 2]
          const off = Math.abs((x1 - x / 10) * 80 - y1 * 60) / 100
          assert.ok(off > half, `a corner ${off.toFixed(1)} m from the middle of a way ${half} m to each side, at ${x1.toFixed(1)}, ${y1.toFixed(1)}`)
        }
      }
    }
  }
  // one that lies over the deck takes nothing away
  assert.equal(piersWith([1, 6, [[600, -400], [600, 400]], [], [250, 250]]).length, alone.length)
})

test('the golden file draws with its tunnel hidden, its rail deck raised, its indoor footway hidden', async () => {
  const layer = await golden()
  const result = segmentGeometry(layer, all(layer), 0.1)
  assert.ok(result.counts.tunnels >= 1)
  assert.ok(vertices(result.bodies).some(v => near(v.p[1], 7)))
  assert.ok(result.counts.enclosed >= 1)
})

test('edge states read every span kind and keep an unknown one out', async () => {
  const layer = await golden()
  const edges = edgeStates(layer, 0) // bridge 1-3, order 1 over 2-5, width 7.5 m over 0-5
  assert.deepEqual(edges.map(e => [e.bridge, e.order, e.width]), [
    [false, 0, 7.5], [true, 0, 7.5], [true, 1, 7.5], [false, 1, 7.5], [false, 1, 7.5]
  ])
  const two = edgeStates(layer, 2) // a span kind no reader knows is ignored
  assert.equal(two.filter(e => e.bridge).length, 2)
  const one = edgeStates(layer, 1) // order -2 kept with its sign; tunnel and covered
  assert.ok(one.every(e => e.order === -2 && e.tunnel && e.enclosed))
})

// A trench of one part below the ground (heights in dm), with its cut codes.
function trench (cs, ce, spans = []) {
  const layer = layerOf([[1, RESIDENTIAL_CLASS, [[0, 0], [500, 0], [1000, 0]], [[3, -1, 0, 2], ...[spans]].flat(), [-65, -65, -65]]])
  layer.cutStart = Uint8Array.from([cs])
  layer.cutEnd = Uint8Array.from([ce])
  return layer
}
const RESIDENTIAL_CLASS = 6

test('Trench at the edge of the loaded tiles', () => {
  const own = segmentGeometry(trench(0, 0), [0], 0.1)
  const cut = segmentGeometry(trench(1, 0), [0], 0.1)
  // a line's own end below the ground gets a portal; a cut end of code 1 does not
  assert.equal(own.counts.portals, 2)
  assert.equal(cut.counts.portals, 1)
})

test('Tunnel beginning on the border', () => {
  // a cut end of code 2 holding a tunnel span of its last vertex alone: a portal there
  const layer = trench(0, 2, [2, 0, 2, 2])
  assert.ok(partEnd(layer, 0, 0, 2, 'end'))
  assert.ok(!partEnd(trench(0, 2), 0, 0, 2, 'end'))
  assert.equal(segmentGeometry(layer, [0], 0.1).counts.portals, 2)
  assert.equal(segmentGeometry(trench(0, 2), [0], 0.1).counts.portals, 1)
})

test('Ribbon across a border', async () => {
  const { mergeLayers } = await import('./tiles.js')
  const whole = layerOf([[1, RESIDENTIAL_CLASS, [[0, 0], [700, 300], [1500, 300]]]])
  const piece = (points, start, cs, ce) => {
    const layer = layerOf([[1, RESIDENTIAL_CLASS, points]])
    Object.assign(layer, { code: 2, name: 'segments', partOffsets: Float64Array.from(layer.partOffsets), vertexOffsets: Float64Array.from(layer.vertexOffsets), x: Float64Array.from(layer.x), y: Float64Array.from(layer.y), roles: Uint8Array.from(layer.roles), kind: Int32Array.from(layer.kind), block: Int32Array.from(layer.block) })
    Object.assign(layer.columns, { line_key: [4n], piece_start_dm: [start], cut_start: [cs], cut_end: [ce] })
    return { header: { unit_m: 0.1 }, layers: [layer] }
  }
  // the border x = 1 000 cuts the edge from (700, 300) to (1 500, 300) at an added point
  const [joined] = mergeLayers([piece([[0, 0], [700, 300], [1000, 300]], 0, 0, 1), piece([[1000, 300], [1500, 300]], 1062, 1, 0)])
  const a = segmentGeometry(whole, [0], 0.1).ground
  const b = segmentGeometry(joined, [0], 0.1).ground
  assert.deepEqual(Array.from(b.positions), Array.from(a.positions))
})

test('Footway meeting steps', async () => {
  // a footway and steps of one rank and two colours overlap where they meet: the same one is
  // drawn on top whether they come in one order or the other (a set or its joined file)
  const { mergeLayers } = await import('./tiles.js')
  const FOOTWAY_CLASS = 11
  const STEPS_CLASS = 12
  const city = features => {
    const layer = layerOf(features)
    Object.assign(layer, { code: 2, name: 'segments', partOffsets: Float64Array.from(layer.partOffsets), vertexOffsets: Float64Array.from(layer.vertexOffsets), x: Float64Array.from(layer.x), y: Float64Array.from(layer.y), roles: Uint8Array.from(layer.roles), kind: Int32Array.from(layer.kind), block: Int32Array.from(layer.block) })
    return { header: { unit_m: 0.1 }, layers: [layer] }
  }
  const footway = [1, FOOTWAY_CLASS, [[0, 0], [300, 0]]]
  const steps = [1, STEPS_CLASS, [[300, 0], [400, 0]]]
  const [a] = mergeLayers([city([footway, steps])])
  const [b] = mergeLayers([city([steps]), city([footway])])
  const ground = layer => segmentGeometry(layer, all(layer), 0.1).ground
  assert.deepEqual(Array.from(ground(b).positions), Array.from(ground(a).positions))
  assert.deepEqual(Array.from(ground(b).colours), Array.from(ground(a).colours))
})

test('piers held as arrays are the same piers', () => {
  const piers = [{ x: 12.34567, y: -7.1, angle: 0.3, height: 5.25, bottom: 101.7, along: 1.2, across: 2.4, cls: 9 }, { x: 0, y: 3, angle: -2, height: 4, bottom: 0, along: 1.5, across: 5.6, cls: 0 }]
  const back = Array.from(piersOf(packPiers(piers)), pier => ({ ...pier }))
  const round = Math.fround
  assert.deepEqual(back, piers.map(p => ({ ...p, x: round(p.x), y: round(p.y), height: round(p.height), bottom: round(p.bottom) })))
})

test('a ramp is lifted over the land that would cover it, gently, and its ends stay', () => {
  const [xs, ys, heights, bases] = [[0, 100], [0, 0], [0, 5], [0, 0]]
  const ends = () => [0, 100].map((s, k) => ({ lx: s, lz: -4, ly: heights[k], rx: s, rz: 4, ry: heights[k], b: 0, s }))
  const line = s => s / 20
  // an embankment a metre over the line between 40 and 60 m
  const land = (x, y) => (x > 40 && x < 60 && y > 0 ? line(x) + 1 : -1)
  const points = ends()
  liftOver(points, xs, ys, 0, 1, heights, bases, 0, 4, land)
  assert.ok(points.length > 10)
  points.forEach((p, k) => {
    assert.ok(p.ly >= line(p.s) - 1e-9 && p.ly === p.ry)
    if (p.s > 40 && p.s < 60) assert.ok(p.ly > line(p.s) + 1, `${p.s}: ${p.ly}`)
    if (k) assert.ok(Math.abs(p.ly - points[k - 1].ly) <= 0.16 * (p.s - points[k - 1].s) + 1e-9 && p.s > points[k - 1].s)
  })
  assert.deepEqual([points[0].ly, points.at(-1).ly], [0, 5])
  const free = ends()
  liftOver(free, xs, ys, 0, 1, heights, bases, 0, 4, () => -1)
  assert.deepEqual(free, ends())
})
