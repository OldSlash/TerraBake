// Tests of viewer/water.js: node --test "viewer/**/*.test.mjs"
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { readCity } from './reader.js'
import { waterAreaGeometry, waterLineGeometry, waterTest, waterTriangles, WATER_LINE_WIDTH } from './water.js'

const here = dirname(fileURLToPath(import.meta.url))

async function golden () {
  const data = await readFile(join(here, '..', 'testdata', 'golden', 'water.city.parquet'))
  const city = await readCity(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength))
  return Object.fromEntries(city.layers.map(l => [l.name, l]))
}

function triangles (g) {
  const out = []
  for (let i = 0; i < g.index.length; i += 3) {
    out.push([0, 1, 2].map(k => {
      const v = g.index[i + k]
      return [g.positions[3 * v], g.positions[3 * v + 1], g.positions[3 * v + 2]]
    }))
  }
  return out
}

const area = t => Math.abs((t[1][0] - t[0][0]) * (t[2][2] - t[0][2]) - (t[2][0] - t[0][0]) * (t[1][2] - t[0][2])) / 2

test('a moat keeps its island open', async () => {
  const { water_areas: layer } = await golden()
  const g = waterAreaGeometry(layer, [0], 0.1)
  const all = triangles(g)
  // a 100 m square with a 60 m square island
  assert.equal(all.length, 8)
  assert.ok(Math.abs(all.reduce((s, t) => s + area(t), 0) - (10000 - 3600)) < 1e-3)
  for (const t of all) {
    const cx = (t[0][0] + t[1][0] + t[2][0]) / 3
    const cz = (t[0][2] + t[1][2] + t[2][2]) / 3
    assert.ok(!(cx > 20 && cx < 80 && cz < -20 && cz > -80), `water over the island at ${cx}, ${cz}`)
    for (const v of t) assert.equal(v[1], 0)
  }
})

test('water lines are as wide as their kind', async () => {
  const { water_lines: layer } = await golden()
  for (let f = 0; f < layer.featureCount; f++) {
    const g = waterLineGeometry(layer, [f], 0.1)
    const p = g.positions
    const width = Math.hypot(p[0] - p[3], p[2] - p[5])
    const kind = ['unknown', 'river', 'stream', 'canal', 'drain', 'ditch', 'other'][layer.kind[f]]
    assert.ok(Math.abs(width - WATER_LINE_WIDTH[kind]) < 1e-4, `${kind}: ${width}`) // float32 positions
    assert.equal(g.triangles, 2)
  }
})

// a lake with an island, and a pond that lies in two parts
const waters = () => {
  const rings = [[[0, 0], [1000, 0], [1000, 1000], [0, 1000]], [[400, 400], [400, 600], [600, 600], [600, 400]], [[2000, 0], [2100, 0], [2100, 100], [2000, 100]], [[2300, 0], [2400, 0], [2400, 100], [2300, 100]]]
  return { featureCount: 2, partOffsets: [0, 2, 4], vertexOffsets: rings.map((_, k) => 4 * k).concat(16), roles: [0, 1, 0, 0], x: rings.flat().map(p => p[0]), y: rings.flat().map(p => p[1]) }
}

test('a place is asked whether it lies in the water: islands do not, nor does what is between two parts', () => {
  const isWet = waterTest(waters(), 0.1)
  assert.deepEqual([[10, 10], [50, 50], [39, 50], [205, 5], [235, 5], [220, 5], [-1, 5], [150, 5]].map(([x, y]) => isWet(x, y)), [true, false, true, true, true, false, false, false])
  assert.equal(waterTest({ featureCount: 0, partOffsets: [0], vertexOffsets: [0], x: [], y: [] }, 0.1)(0, 0), false)
})

test('a bay of many corners is asked by its bands as by all its edges', () => {
  // a ragged shore about an island, with level edges and corners at whole numbers among them
  let state = 5
  const random = () => ((state = (state * 48271) % 2147483647) / 2147483647)
  const ring = (n, far, uneven) => Array.from({ length: n }, (_, k) => { const [a, r] = [2 * Math.PI * k / n, far * (1 - uneven * random())]; return [Math.round(r * Math.cos(a)), Math.round(r * Math.sin(a))] })
  const rings = [ring(900, 5000, 0.4), ring(200, 1500, 0.3).reverse()]
  const all = rings.flat()
  const bay = { featureCount: 1, partOffsets: [0, 2], vertexOffsets: [0, 900, 1100], roles: [0, 1], x: all.map(p => p[0]), y: all.map(p => p[1]) }
  const byAll = (x, y) => rings.reduce((odd, ring) => ring.reduce((odd, [ax, ay], k) => { const [bx, by] = ring[(k + ring.length - 1) % ring.length]; return (ay > y) !== (by > y) && x < (bx - ax) * (y - ay) / (by - ay) + ax ? !odd : odd }, odd), false)
  const isWet = waterTest(bay, 1)
  let wet = 0
  for (let n = 0; n < 4000; n++) {
    const [x, y] = n % 4 ? [10400 * random() - 5200, 10400 * random() - 5200] : [all[n % 1100][0] + 1, all[n % 1100][1]]
    assert.equal(isWet(x, y), byAll(x, y), `${x}, ${y}`)
    if (isWet(x, y)) wet++
  }
  assert.ok(wet > 1000 && wet < 3000, String(wet))
})

test('the triangles of the waters cover them, islands left out, in metres east and north', () => {
  const triangles = waterTriangles(waters(), 0.1)
  assert.ok(triangles instanceof Float32Array)
  let area = 0
  for (let k = 0; k < triangles.length; k += 6) {
    const [ax, ay, bx, by, cx, cy] = triangles.subarray(k, k + 6)
    area += Math.abs((bx - ax) * (cy - ay) - (cx - ax) * (by - ay)) / 2
  }
  assert.ok(Math.abs(area - (10000 - 400 + 200)) < 0.01, `${area}`)
  assert.deepEqual([Math.min(...triangles), Math.max(...triangles)], [0, 240])
})

test('the test of the places around one says what the whole test says', async () => {
  // a house with level walls, one with slanting ones that holds a court, and the waters of a file
  const rings = [[[10, 10], [60, 10], [60, 40], [10, 40]], [[80, 5], [130, 25], [120, 70], [70, 60]], [[90, 30], [105, 35], [100, 50], [88, 45]]]
  const houses = { featureCount: 2, partOffsets: [0, 1, 3], vertexOffsets: [0, 4, 8, 12], x: rings.flat().map(p => p[0]), y: rings.flat().map(p => p[1]) }
  const { water_areas: waters } = await golden()
  const [x0, y0, x1, y1] = [Math.min(...waters.x), Math.min(...waters.y), Math.max(...waters.x), Math.max(...waters.y)]
  for (const [test, from, to, step] of [[waterTest(houses, 1, 40), [0, 0], [140, 80], 2.5], [waterTest(waters, 1), [x0, y0], [x1, y1], (x1 - x0) / 60]]) {
    let [all, some, none] = [0, 0, 0]
    for (let x = from[0]; x <= to[0]; x += 3 * step) {
      for (let y = from[1]; y <= to[1]; y += 3 * step) {
        const near = test.around(x, y, 2 * step)
        if (!near) none++
        else if (near === waterTest.all) all++
        else some++
        for (let i = -4; i <= 4; i++) for (let j = -4; j <= 4; j++) assert.equal(near?.(x + i * step / 2, y + j * step / 2) ?? false, test(x + i * step / 2, y + j * step / 2), `at ${x + i * step / 2}, ${y + j * step / 2}`)
      }
    }
    assert.ok(all && some && none, `${all} ${some} ${none}`)
  }
  // but for those left out
  assert.equal(waterTest(houses, 1, 40).around(35, 25, 2, new Set([0])), null)
})
