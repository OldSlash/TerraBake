// Tests of the natural look's pure parts: node --test "viewer/**/*.test.mjs"
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { readCity } from './reader.js'
import { buildingGeometry } from './mesh.js'
import { segmentGeometry } from './segments.js'
import { MARKS, NATURAL_LAND, Raster, TYPES, WAY, YOUNG, alongLongestEdge, buildingLook, landLook, naturalBuildings, naturalEdge, patch, ribbonLook, siteRaster } from './natural.js'
import { NaturalLighting, NaturalLook, cascades, hazeOf, noisePixels } from './natural-materials.js'
import { CELL_M, broadleaf, conifer, squareTrees } from './natural-trees.js'
import { CITY, MOUNTAIN, SIZE, boughPixels, materialLayer, materialLayers, materialPixels, screePixels, sprayPixels } from './natural-textures.js'

const golden = join(dirname(fileURLToPath(import.meta.url)), '..', 'testdata', 'golden')

async function buildings (name) {
  const data = await readFile(join(golden, `${name}.city.parquet`))
  const city = await readCity(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength))
  return { layer: city.layers.find(l => l.name === 'buildings'), unit: city.header.unit_m }
}

// The area of an indexed geometry's triangles, and the bounds of its vertices.
function measure ({ positions, index }) {
  let area = 0
  const low = [Infinity, Infinity, Infinity]
  const high = [-Infinity, -Infinity, -Infinity]
  for (let i = 0; i < index.length; i += 3) {
    const [a, b, c] = [0, 1, 2].map(k => positions.subarray(3 * index[i + k], 3 * index[i + k] + 3))
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]
    const v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]]
    area += Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]) / 2
    for (const p of [a, b, c]) for (let k = 0; k < 3; k++) { low[k] = Math.min(low[k], p[k]); high[k] = Math.max(high[k], p[k]) }
  }
  return { area, low, high }
}

test('buildings of the look have the outline and the height of the plain ones', async () => {
  const { layer, unit } = await buildings('full')
  const all = Array.from({ length: layer.featureCount }, (_, f) => f)
  const plain = buildingGeometry(layer, all, unit)
  const look = naturalBuildings(layer, all, unit)
  assert.equal(look.triangles, plain.triangles)
  const a = measure({ positions: Float32Array.from(plain.positions), index: plain.index })
  const b = measure(look)
  assert.ok(Math.abs(a.area - b.area) < 1e-2 * Math.max(1, a.area / 1000), `${a.area} ${b.area}`)
  assert.deepEqual(b.low, a.low)
  assert.deepEqual(b.high, a.high)
  assert.equal(look.colours.length / 4, look.positions.length / 3)
  assert.equal(look.facades.length / 2, look.positions.length / 3)
})

test("a wall's vertices say where they are along it and above the foot", async () => {
  const { layer, unit } = await buildings('full')
  const { positions, colours, facades } = naturalBuildings(layer, [0], unit)
  let walls = 0
  for (let v = 0; v < positions.length / 3 && !(colours[4 * v + 3] & 8); v += 4, walls++) {
    const at = k => [...facades.subarray(2 * (v + k), 2 * (v + k) + 2)]
    const length = Math.hypot(positions[3 * v + 6] - positions[3 * v], positions[3 * v + 8] - positions[3 * v + 2])
    const dm = Math.round(10 * length)
    // length and height doubled, the odd one at the far end and at the top
    assert.deepEqual([at(0), at(1), at(2), at(3)], [[2 * dm, 200], [2 * dm, 201], [2 * dm + 1, 200], [2 * dm + 1, 201]])
  }
  assert.equal(walls, 8)
})

test('the look of a building is the same every time and follows its height', () => {
  assert.deepEqual(buildingLook(12345, 20, 400, 0.4), buildingLook(12345, 20, 400, 0.4))
  const share = (height, area, type) => {
    let n = 0
    for (let i = 0; i < 2000; i++) if (buildingLook(Math.imul(i, 2654435761) >>> 0, height, area, 0.5).type === type) n++
    return n / 2000
  }
  assert.equal(share(8, 90, TYPES.house), 1)
  assert.ok(share(120, 1500, TYPES.glass) > 0.45)
  assert.ok(share(9, 6000, TYPES.hall) > 0.65)
  assert.equal(share(20, 400, TYPES.glass), 0)
})

test('the region value stays in range and has no steps', () => {
  for (let x = -3000; x < 3000; x += 37) {
    const v = patch(x, 0.3 * x, 900)
    assert.ok(v >= 0 && v <= 1)
    assert.ok(Math.abs(patch(x + 1, 0.3 * x, 900) - v) < 0.01)
  }
})

test('the rectangle along the longest edge', () => {
  const box = alongLongestEdge([{ x: 1, y: 1 }, { x: 11, y: 1 }, { x: 11, y: 5 }, { x: 1, y: 5 }])
  assert.deepEqual([box.w, box.d, box.s0, box.t0], [10, 4, 1, 1])
})

test('the raster fills by cell centres, leaves holes, draws lines and blurs without loss', () => {
  const raster = new Raster([-40, -40, 40, 40], 4)
  assert.deepEqual([raster.w, raster.h], [20, 20])
  const plane = raster.plane()
  raster.fill(plane, [[-20, -20, 20, -20, 20, 20, -20, 20], [-8, -8, 8, -8, 8, 8, -8, 8]])
  assert.equal(plane.reduce((n, v) => n + (v ? 1 : 0), 0), 100 - 16)
  assert.equal(raster.at(plane, 0, 0), 0)
  assert.equal(raster.at(plane, 14, 0), 255)
  assert.equal(raster.at(plane, 1000, 0), 0)
  raster.stroke(plane, -40, 14, 40, 14, 2.5)
  assert.equal(raster.at(plane, 0, 14), 0)
  assert.deepEqual(new Set(raster.blur(raster.plane().fill(200), 12)), new Set([200]))
  // a wide area takes larger cells instead of more memory
  assert.ok(new Raster([0, 0, 40000, 10000], 4).w <= 2560)
})

test('a road leaves its distance in the cells around it, the nearest road the smallest', () => {
  const raster = new Raster([0, 0, 80, 80], 4)
  const way = raster.plane().fill(255)
  raster.approach(way, 0, 42, 80, 42, 3, 12)
  raster.approach(way, 0, 74, 80, 74, 3, 12)
  const metres = y => raster.at(way, 40, y) / WAY.scale - WAY.inside
  assert.ok(Math.abs(metres(42) + 3) < 0.1) // on the middle line, half the width inside
  assert.ok(Math.abs(metres(50) - 5) < 0.1)
  assert.ok(Math.abs(metres(66) - 5) < 0.1)
  assert.equal(raster.at(way, 40, 6), 255)
})

test('lots spread to the nearest building, and not beyond their reach', () => {
  const raster = new Raster([0, 0, 200, 40], 4)
  const plane = raster.plane()
  plane[5 * raster.w + 5] = 50
  plane[5 * raster.w + 20] = 200
  const lots = raster.spread(plane, 40)
  const at = i => lots[5 * raster.w + i]
  assert.deepEqual([at(5), at(0), at(11), at(14), at(20), at(30), at(31)], [50, 50, 50, 200, 200, 200, 0])
})

test('a slim shaft without floors is of plain stone, one with floors is not', () => {
  assert.equal(buildingLook(7, 31, 30, 0.5).type, TYPES.stone)
  assert.notEqual(buildingLook(7, 31, 30, 0.5, true).type, TYPES.stone)
  assert.notEqual(buildingLook(7, 31, 400, 0.5).type, TYPES.stone)
})

test('forest trees stand inside forest and off water', () => {
  const square = (x0, y0, x1, y1) => [x0, y0, x1, y0, x1, y1, x0, y1]
  const layerOf = (rings, more = {}) => ({
    featureCount: rings.length,
    partOffsets: rings.map((_, i) => i).concat(rings.length),
    vertexOffsets: rings.map((_, i) => 4 * i).concat(4 * rings.length),
    x: rings.flatMap(r => r.filter((_, i) => i % 2 === 0)),
    y: rings.flatMap(r => r.filter((_, i) => i % 2 === 1)),
    ...more
  })
  const { raster, data, forest } = siteRaster([0, 0, 400, 400], 1, {
    water: layerOf([square(0, 0, 100, 400)]),
    green: layerOf([square(40, 0, 300, 400), square(300, 0, 400, 400)], { kind: [3, 1] }),
    ribbons: [[200, 0, 200, 400, 4]]
  })
  assert.equal(raster.at(forest, 60, 200), 0) // water
  assert.equal(raster.at(forest, 102, 200), 0) // its bank
  assert.equal(raster.at(forest, 150, 200), 255)
  assert.equal(raster.at(forest, 201, 200), 0) // the road
  assert.equal(raster.at(forest, 215, 200), 255) // a wide one: trees as tall as anywhere beside it
  assert.equal(raster.at(forest, 350, 200), 0) // another kind of green
  const shore = x => data[4 * (Math.floor(200 / raster.cell) * raster.w + Math.floor(x / raster.cell))]
  assert.ok(shore(20) > 250 && shore(100) > 60 && shore(100) < 200 && shore(200) === 0)
})

test('beside a trail only small trees stand, and none on it', () => {
  const wood = { featureCount: 1, partOffsets: [0, 1], vertexOffsets: [0, 4], x: [0, 400, 400, 0], y: [0, 0, 400, 400], kind: [3] }
  const { raster, forest } = siteRaster([0, 0, 400, 400], 1, { green: wood, ribbons: [[200, 0, 200, 400, 1]] })
  assert.deepEqual([201, 208, 222].map(x => raster.at(forest, x, 200)), [0, YOUNG, 255])
  const heights = grown => squareTrees(0, 0, { stands: () => grown, heightAt: () => 0 }).flatMap(({ places }) => [...places].filter((_, i) => i % 4 === 3))
  const tall = heights(1)
  heights(0.5).forEach((h, i) => assert.ok(Math.abs(h - tall[i] / 2) < 1e-4))
})

test('ribbons carry their mark in the colour and their side in the parity', () => {
  const layer = { featureCount: 3, kind: [1, 1, 2], partOffsets: [0, 1, 2, 3], vertexOffsets: [0, 2, 4, 6], x: [0, 1000, 0, 1000, 0, 1000], y: [0, 0, 500, 500, 900, 900], columns: { class: [3, 13, 1], spans: [[], [], []] } }
  const { ground } = segmentGeometry(layer, [0, 1, 2], 0.1, ribbonLook(false))
  const marks = new Set()
  for (let v = 0; v < ground.positions.length / 3; v += 2) {
    const z = [ground.positions[3 * v + 2], ground.positions[3 * v + 5]]
    assert.ok(z[0] !== z[1])
    assert.equal(ground.colours[3 * v + 2] & 3, ground.colours[3 * v + 5] & 3)
    marks.add(ground.colours[3 * v + 2] & 3)
  }
  assert.ok(marks.has(MARKS.rail) && marks.has(MARKS.road))
  assert.deepEqual(['residential', 'garden'].map(kind => NATURAL_LAND[kind][2] & 3), [MARKS.plot, MARKS.none])
  for (const c of [[176, 174, 168], [206, 204, 198], [150, 148, 142]]) assert.equal(ribbonLook(true).body(c, { light: true })[2] & 3, MARKS.none)
})

test('the cut sides of the ground follow its border down to one level', () => {
  const h = Float32Array.from([10, 12, 14, 20, 90, 22, 30, 32, 40])
  const { positions, triangles } = naturalEdge({ nx: 3, ny: 3, x0: -5, y0: 100, step: 5, h })
  assert.equal(triangles, 16)
  const foot = positions[4]
  assert.ok(foot <= 0)
  for (let i = 0; i < positions.length; i += 6) {
    assert.equal(positions[i + 4], foot)
    assert.ok([10, 12, 14, 20, 22, 30, 32, 40].includes(positions[i + 1])) // never the middle
  }
  assert.deepEqual([...positions.slice(0, 3)], [-5, 10, -100])
})

test("a square's trees are the same every time, inside it, and stay when the origin moves", () => {
  const options = { stands: x => x > 50, heightAt: () => 7 }
  const one = squareTrees(0, 0, options)
  assert.deepEqual(one, squareTrees(0, 0, options))
  const places = trees => trees.flatMap(({ places }) => Array.from({ length: places.length / 4 }, (_, i) => [places[4 * i], -places[4 * i + 2]]))
  const at = places(one)
  assert.ok(at.length > 100)
  for (const [x, y] of at) assert.ok(x > 50 && x < CELL_M && y >= 0 && y < CELL_M)
  assert.equal(one[0].places[1], 7)
  // the origin one square further west: the same trees, one square on
  const moved = places(squareTrees(1, 0, { stands: x => x > 50 + CELL_M, heightAt: () => 7, offset: [-CELL_M, 0] }))
  assert.equal(moved.length, at.length)
  moved.forEach(([x, y], k) => assert.ok(Math.hypot(x - CELL_M - at[k][0], y - at[k][1]) < 1e-3))
})

test('mapped trees stand where the file has them', () => {
  const [conifers, broadleaf] = squareTrees(0, 0, { stands: null, heightAt: () => 0, mapped: [[10, 20], [30, 40]] })
  const n = (conifers.places.length + broadleaf.places.length) / 4
  assert.equal(n, 2)
  assert.ok([...conifers.kinds, ...broadleaf.kinds].filter((_, i) => i % 4 === 3).every(v => v === 255))
})

test('the near shadow map is finer than the far one and both hold the target', () => {
  const target = { x: 100, y: 0, z: -50 }
  const [far, near] = cascades(target, { x: 700, y: 600, z: 500 })
  assert.ok(near.range < far.range)
  for (const c of [far, near]) assert.ok(Math.hypot(c.x - target.x, c.z - target.z) < c.range)
})

test('haze starts before the target and thins with distance', () => {
  const [start, density] = hazeOf(1000, 0.5)
  const [farStart, thinner] = hazeOf(10000, 0.5)
  assert.ok(start > 400 && start < 1000 && farStart > start && thinner < density)
})

test('the tiled materials are the same every time, of a middle light, and meet at their borders', () => {
  for (const make of [...MOUNTAIN, ...CITY]) {
    const pixels = make()
    assert.equal(pixels.length, 4 * SIZE * SIZE)
    let light = 0; let seam = 0; let inside = 0
    const at = (x, y) => pixels[4 * (y * SIZE + x) + 3]
    for (let k = 0; k < SIZE * SIZE; k++) light += pixels[4 * k + 2] / (SIZE * SIZE)
    for (let k = 0; k < SIZE; k++) {
      seam += Math.abs(at(k, 0) - at(k, SIZE - 1)) + Math.abs(at(0, k) - at(SIZE - 1, k))
      inside += Math.abs(at(k, 200) - at(k, 199)) + Math.abs(at(200, k) - at(199, k))
    }
    assert.ok(light > 85 && light < 165, `${make.name} ${light}`)
    assert.ok(seam < 2.5 * inside + SIZE, `${make.name}: ${seam} at the border, ${inside} inside`)
  }
  assert.deepEqual(screePixels(), screePixels())
})

test('foliage is cut out, whole at the trunk and ragged at its end', () => {
  const share = (pixels, from, to) => {
    let n = 0
    for (let y = from; y < to; y++) for (let x = 0; x < 128; x++) n += pixels[4 * (y * 128 + x) + 3] > 127
    return n / (128 * (to - from))
  }
  const bough = boughPixels(128)
  assert.ok(share(bough, 20, 50) > 0.8 && share(bough, 110, 128) < 0.35)
  const spray = sprayPixels(128)
  assert.ok(share(spray, 50, 78) > 0.6 && share(spray, 0, 6) < 0.1)
})

test('tree models are one unit high, upright and closed over their index', () => {
  for (const [model, wide] of [[conifer(), 0.30], [broadleaf(), 0.57]]) {
    const n = model.position.length / 3
    assert.ok(model.index.every(i => i >= 0 && i < n) && model.normal.length === 3 * n && model.leaf.length === 3 * n)
    let top = 0
    for (let v = 0; v < n; v++) {
      const [x, y, z] = model.position.slice(3 * v, 3 * v + 3)
      top = Math.max(top, y)
      // inside its picture from every side
      assert.ok(Math.hypot(x, z) <= wide && y > -0.01 && y < 1.05, `${x} ${y} ${z}`)
    }
    assert.ok(top > 0.9)
    assert.ok(model.index.length / 3 < 240)
  }
})

test('the ground beside a tall building is darker than beside a low one', () => {
  const block = height => ({ featureCount: 1, partOffsets: [0, 1], vertexOffsets: [0, 4], x: [100, 140, 140, 100], y: [100, 100, 140, 140], columns: { height_dm: [height] } })
  const beside = height => {
    const { raster, data } = siteRaster([0, 0, 240, 240], 1, { buildings: block(height) })
    return data[4 * (Math.floor(120 / raster.cell) * raster.w + Math.floor(150 / raster.cell)) + 1]
  }
  assert.ok(beside(800) > beside(60) + 20)
})

test('the city around a place is as high as the mean of its houses and streets', () => {
  const layer = { featureCount: 1, partOffsets: [0, 1], vertexOffsets: [0, 4], x: [200, 600, 600, 200], y: [200, 200, 600, 600], columns: { height_dm: [300] } }
  const { raster, crowd } = siteRaster([0, 0, 800, 800], 1, { buildings: layer })
  const at = (x, y) => crowd.data[Math.floor(y * crowd.h / raster.h / raster.cell) * crowd.w + Math.floor(x * crowd.w / raster.w / raster.cell)]
  assert.equal(at(400, 400), 60)
  assert.equal(at(40, 40), 0)
  assert.ok(at(200, 400) > 15 && at(200, 400) < 45)
})

test('a raster shrinks to the means of its squares, the last ones cut short', () => {
  const raster = new Raster([0, 0, 24, 8], 4)
  const plane = Uint8Array.from([10, 20, 30, 40, 50, 60, 10, 20, 30, 40, 50, 60])
  const [small, means] = raster.shrunk(plane, 4)
  assert.deepEqual([small.w, small.h, small.cell, ...means], [2, 1, 16, 25, 55])
})

test('a land use area carries the way its longest edge lies, and keeps its mark', () => {
  const area = ring => ({ partOffsets: [0, 1], vertexOffsets: [0, ring.length], x: ring.map(p => p[0]), y: ring.map(p => p[1]) })
  const turn = c => (c[0] & 3) + 4 * (c[1] & 3)
  const level = landLook(area([[0, 0], [90, 0], [90, 20], [0, 20]]), 1)('parking', 0)
  assert.deepEqual([turn(level), level[2] & 3], [0, MARKS.bays])
  // 45 degrees are half of the quarter turn, either way round
  for (const s of [1, -1]) assert.equal(turn(landLook(area([[0, 0], [90, s * 90], [70, s * 110], [-20, s * 20]]), 1)('plaza', 0)), 8)
})

test("a roof's vertices hold its height beside their place", async () => {
  const { layer, unit } = await buildings('full')
  const { colours, facades } = naturalBuildings(layer, [0], unit)
  const roof = []
  for (let v = 0; v < colours.length / 4; v++) if (colours[4 * v + 3] & 8) roof.push([facades[2 * v], facades[2 * v + 1]])
  assert.ok(roof.length)
  for (const [a, b] of roof) assert.equal((a >> 12) + 16 * (b >> 12), 10)
  assert.deepEqual([Math.min(...roof.map(r => r[0] & 4095)), Math.max(...roof.map(r => r[0] & 4095))], [0, 4095])
})

test('houses in the mountains are darker, and none is of glass', () => {
  const light = c => c[0] + c[1] + c[2]
  for (let k = 0; k < 40; k++) {
    const hash = (k * 2654435761) >>> 0
    const [city, lodge] = [false, true].map(high => buildingLook(hash, 14, 900, 0.5, true, high))
    assert.equal(lodge.type, TYPES.concrete)
    assert.ok(light(lodge.wall) < 450 && light(lodge.roof) < 260)
    if (city.type === TYPES.concrete) assert.ok(light(lodge.wall) < light(city.wall))
  }
})

test('the noise texture is the same every time', () => {
  assert.deepEqual(noisePixels(32), noisePixels(32))
})

test('the materials made layer by layer are those made at once', () => {
  assert.deepEqual([materialLayers(true), materialLayers(false)], [MOUNTAIN.length, CITY.length])
  const bytes = 4 * SIZE * SIZE
  const all = materialPixels(CITY)
  for (let k = 0; k < CITY.length; k++) assert.equal(Buffer.compare(materialLayer(false, k), all.subarray(k * bytes, (k + 1) * bytes)), 0)
})

test('a look takes pixels made beforehand, the materials only for ground of their kind', () => {
  const noise = new Uint8Array(4 * 256 * 256)
  const material = new Uint8Array(4 * SIZE * SIZE * MOUNTAIN.length)
  const look = new NaturalLook(null, { noise, material })
  assert.equal(look.noise.image.data, noise)
  assert.equal(look.materials(true).image.data, material)
  assert.equal(look.materials(false).image.data.length, 4 * SIZE * SIZE * CITY.length)
})

test('a light shown again takes the shadow settings back and draws only what waits', () => {
  const shadowMap = { enabled: false, type: null, autoUpdate: true, needsUpdate: true }
  const light = Object.create(NaturalLighting.prototype)
  Object.assign(light, { renderer: { shadowMap }, suns: [0, 1].map(() => ({ castShadow: true, shadow: { needsUpdate: false } })) })
  light.sun = light.suns[0]
  light.resume()
  assert.equal(shadowMap.enabled, true)
  assert.equal(shadowMap.autoUpdate, false)
  assert.equal(shadowMap.needsUpdate, false)
  light.suns[1].shadow.needsUpdate = true
  light.resume()
  assert.equal(shadowMap.needsUpdate, true)
  light.sun.castShadow = false
  light.resume()
  assert.deepEqual([shadowMap.enabled, shadowMap.needsUpdate], [false, false])
})
