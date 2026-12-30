// Tests of the natural look's pure parts: node --test "viewer/**/*.test.mjs"
import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from './vendor/three/three.module.js'
import { segmentGeometry, segmentStyle } from './segments.js'
import { Squares } from './raster.js'
import { ROAD_CLASSES } from './reader.js'
import { deckKind, roadKind } from './paints.js'
import { MARKS, NATURAL_LAND, Raster, TYPES, YOUNG, gladeAt, gladeUniforms, landTurn, loosePixels, naturalEdge, naturalHouses, naturalPaints, patch, ribbonLook, siteWoods } from './natural.js'
import { NaturalLighting, NaturalLook, cascades, noisePixels, offFaces, skyOf } from './natural-materials.js'
import { CELL_M, NaturalTrees, broadleaf, bulgeAt, conifer, pictured, shapesAt, sharesAt, squareTrees } from './natural-trees.js'
import { withLevels } from './levels.js'
import { CITY, MOUNTAIN, SIZE, boughPixels, laidTogether, materialLayer, materialLayers, materialPixels, screePixels, sprayPixels } from './natural-textures.js'

test('the shader is told of every house of the look: whole tables, in the city and in the mountains', () => {
  const [city, high] = [false, true].map(high => naturalHouses(high, 0.1))
  assert.notEqual(city.key, high.key)
  const other = naturalHouses(false, 1)
  assert.deepEqual([city.lists.district, other.lists.district], [9000, 900], 'the quarters are counted in units')
  assert.deepEqual([other.key, other.house], [city.key, city.house], 'and no other shader is built for others')
  for (const { house, lists: { colours }, bays } of [city, high]) {
    assert.equal(bays, null)
    assert.ok(!/undefined|NaN/.test(house))
    assert.ok(/uvec2 houseLook\(ivec2 at, uint height, uint flags\)/.test(house))
    // the table holds as many colours as it says, each of three bytes
    const [, count] = house.match(/uniform vec3 colours\[(\d+)\];/)
    assert.equal(colours.length, 3 * count)
    assert.ok(colours.every(v => v >= 0 && v <= 255))
    // every list that is chosen from lies in it
    const lists = [...house.matchAll(/ivec2\((\d+), (\d+)\)/g)].map(m => [Number(m[1]), Number(m[2])]).filter(([, n]) => n > 1)
    assert.ok(lists.length >= 3)
    for (const [from, n] of lists) assert.ok(from + n <= Number(count), `${from} ${n}`)
  }
  for (const [name, type] of Object.entries(TYPES)) assert.ok(new RegExp(`\\b${type}\\b`).test(city.house), name)
})

test('the region value stays in range and has no steps', () => {
  for (let x = -3000; x < 3000; x += 37) {
    const v = patch(x, 0.3 * x, 900)
    assert.ok(v >= 0 && v <= 1)
    assert.ok(Math.abs(patch(x + 1, 0.3 * x, 900) - v) < 0.01)
  }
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

test('a blur in some squares is there what it is in the whole', () => {
  // squares of a whole number of cells, and of a broken one
  for (const [extent, cell] of [[[0, 0, 400, 330], 4], [[-13, 7, 700, 640], 7]]) {
    const raster = new Raster(extent, cell)
    const plane = raster.plane()
    for (let k = 0; k < plane.length; k += 7) plane[k] = k * 7919 % 256
    raster.fill(plane, [[150, 100, 260, 100, 260, 210, 150, 210]])
    const where = new Squares(extent)
    where.add([20, 20, 30, 30])
    where.add([170, 150, 390, 160])
    where.add([330, 250, 335, 255])
    for (const metres of [6, 12, 30]) {
      const [whole, some] = [raster.blur(plane, metres), raster.blur(plane, metres, 2, where)]
      let seen = 0
      for (let j = 0; j < raster.h; j++) {
        for (let i = 0; i < raster.w; i++) {
          const [x, y] = [raster.x0 + (i + 0.5) * raster.cell, raster.y0 + (j + 0.5) * raster.cell]
          if (!where.beside([x, y, x, y])) continue
          seen++
          assert.equal(some[j * raster.w + i], whole[j * raster.w + i], `${metres} m at ${x}, ${y}`)
        }
      }
      assert.ok(seen > 500)
    }
  }
})

const layerOf = (rings, more = {}) => ({
  featureCount: rings.length,
  partOffsets: rings.map((_, i) => i).concat(rings.length),
  vertexOffsets: rings.map((_, i) => 4 * i).concat(4 * rings.length),
  x: rings.flatMap(r => r.filter((_, i) => i % 2 === 0)),
  y: rings.flatMap(r => r.filter((_, i) => i % 2 === 1)),
  ...more
})
const square = (x0, y0, x1, y1) => [x0, y0, x1, y0, x1, y1, x0, y1]

test('forest trees stand inside forest, off water, roads, houses and pitches', () => {
  const extent = [0, 0, 400, 400]
  const raster = new Raster(extent, 4)
  const roads = { ...layerOf([square(200, 0, 200, 400), square(395, 0, 399, 1)]), pieces: [[200, 0, 200, 400, 4], [397, 0, 397, 1, 4]] }
  let asked = 0
  const { wood, forest } = siteWoods(extent, 1, {
    water: layerOf([square(0, 0, 100, 400)]),
    green: layerOf([square(40, 0, 300, 400), square(300, 0, 400, 400)], { kind: [3, 1] }),
    surfaces: { layer: layerOf([square(240, 300, 280, 340), square(240, 20, 280, 60)]), keep: f => f === 0 },
    buildings: layerOf([square(240, 180, 270, 210), square(380, 180, 390, 210)]),
    // only the ways that matter are asked for
    ribbons: matters => roads.pieces.filter((_, f) => { asked++; return matters(roads, f) })
  })
  const at = (x, y = 100) => raster.at(forest, x, y)
  assert.equal(asked, 2)
  assert.equal(raster.at(wood, 60, 100), 255)
  assert.equal(at(60), 0) // water
  assert.equal(at(102), 0) // its bank
  assert.equal(at(150), 255)
  assert.equal(at(201), 0) // the road
  assert.equal(at(215), 255) // a wide one: trees as tall as anywhere beside it
  assert.equal(at(350), 0) // another kind of green
  assert.deepEqual([at(255, 195), at(273, 195), at(290, 195)], [0, 0, 255]) // a house and the ground beside it
  assert.deepEqual([at(260, 320), at(260, 40)], [0, 255]) // a pitch, and a use that is none
  assert.deepEqual([at(238.1, 320), at(233, 320)], [0, 255]) // the cell the pitch begins in, and the one beside it
  assert.ok(siteWoods(extent, 1, {}).forest.every(v => v === 0), 'no forest, no trees')
})

test('beside a trail and a stream only small trees stand, and none on them', () => {
  const extent = [0, 0, 400, 400]
  const raster = new Raster(extent, 4)
  const wood = layerOf([square(0, 0, 400, 400)], { kind: [3] })
  const { forest } = siteWoods(extent, 1, { green: wood, ribbons: () => [[200, 0, 200, 400, 1]] })
  assert.deepEqual([201, 208, 222].map(x => raster.at(forest, x, 200)), [0, YOUNG, 255])
  const stream = siteWoods(extent, 1, { green: wood, waterLines: [[200, 0, 200, 400, 1]] }).forest
  assert.deepEqual([201, 208, 222].map(x => raster.at(stream, x, 200)), [0, YOUNG, 255])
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

test('a road in one direction says so in its colour, on the ground and on a deck, a small street and a walk do not', () => {
  const paints = naturalPaints(false)
  for (const kindFor of [roadKind, deckKind]) {
    const told = (name, oneway) => { const kind = kindFor(segmentStyle(1, Number(Object.keys(ROAD_CLASSES).find(code => ROAD_CLASSES[code] === name))), oneway); const [, g, b] = Array.from(paints.slice(3 * kind, 3 * kind + 3), v => Math.round(255 * v)); return { mark: b & 3, one: g & 1 } }
    for (const name of ['motorway', 'primary', 'tertiary']) {
      assert.deepEqual(told(name, false), { mark: MARKS.road, one: 0 })
      assert.deepEqual(told(name, true), { mark: MARKS.road, one: 1 })
    }
    for (const name of ['residential', 'footway']) assert.deepEqual(told(name, true), told(name, false))
  }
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

test('mapped trees stand where they are set, of the size and tone of their numbers', () => {
  const treesOf = mapped => squareTrees(0, 0, { stands: null, heightAt: () => 0, mapped })
  const [conifers, broadleaf] = treesOf([[10, 20, 7], [30, 40, 0x51ed270b]])
  const n = (conifers.places.length + broadleaf.places.length) / 4
  assert.equal(n, 2)
  assert.ok([...conifers.kinds, ...broadleaf.kinds].filter((_, i) => i % 4 === 3).every(v => v === 255))
  const sizes = kinds => kinds.flatMap(({ places }) => [...places].filter((_, i) => i % 4 === 3))
  assert.deepEqual(sizes(treesOf([[60, 70, 7]])), sizes(treesOf([[10, 20, 7]])))
})

test('the near shadow map is finer than the far one and both hold the target', () => {
  const target = { x: 100, y: 0, z: -50 }
  const [far, near] = cascades(target, { x: 700, y: 600, z: 500 })
  assert.ok(near.range < far.range)
  for (const c of [far, near]) assert.ok(Math.hypot(c.x - target.x, c.z - target.z) < c.range)
})

test('the sky is pale at the top of the picture over a city and blue over a whole map', () => {
  const [low, high] = skyOf(1000, -0.5)
  const [farLow, farHigh] = skyOf(14000, -0.5)
  assert.ok(farLow < low && low <= 0)
  assert.ok(high > low && farHigh > farLow)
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

test('a land use area carries the way its longest edge lies, and keeps its mark', () => {
  const area = ring => ({ partOffsets: [0, 1], vertexOffsets: [0, ring.length], x: ring.map(p => p[0]), y: ring.map(p => p[1]) })
  const turn = c => c[2]
  const level = landTurn(area([[0, 0], [90, 0], [90, 20], [0, 20]]), 1)('parking', 0)
  assert.deepEqual([turn(level), NATURAL_LAND.parking[2] & 3], [0, MARKS.bays])
  // 45 degrees are half of the quarter turn, either way round
  for (const s of [1, -1]) assert.equal(turn(landTurn(area([[0, 0], [90, s * 90], [70, s * 110], [-20, s * 20]]), 1)('plaza', 0)), 8)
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

test('two layers of a city lie in one, light and grain of each; its other numbers say nothing', () => {
  const all = materialPixels(CITY)
  const texels = SIZE * SIZE
  const { high, count, pixels } = laidTogether(all, false)
  assert.deepEqual([high, count, pixels.length], [false, CITY.length / 2, all.length / 2])
  for (let layer = 0; layer < CITY.length; layer++) {
    for (let k = 0; k < texels; k += 97) {
      const [from, to] = [4 * (layer * texels + k), 4 * ((layer >> 1) * texels + k) + 2 * (layer & 1)]
      assert.deepEqual([...all.subarray(from, from + 4)], [128, 128, pixels[to], pixels[to + 1]])
    }
  }
  const mountain = new Uint8Array(4 * texels * MOUNTAIN.length)
  assert.deepEqual(laidTogether(mountain, true), { high: true, count: MOUNTAIN.length, pixels: mountain })
})

test('a look takes pixels made beforehand, the materials only for ground of their kind', () => {
  const noise = new Uint8Array(4 * 256 * 256)
  const material = { high: true, count: MOUNTAIN.length, pixels: withLevels(new Uint8Array(4 * SIZE * SIZE * MOUNTAIN.length), SIZE, MOUNTAIN.length) }
  const look = new NaturalLook(null, { noise, material })
  assert.equal(look.noise.image.data, noise)
  assert.equal(look.materials(true).mipmaps[0].data.buffer, material.pixels.buffer)
  assert.equal(look.materials(false).mipmaps[0].data.length, 4 * SIZE * SIZE * CITY.length / 2)
  assert.equal(look.materials(false).mipmaps.length, 10)
})

// the lines of a shader that are left where only `defines` are defined
function linesWith (text, defines) {
  const open = []
  return text.replace(/\/\/.*/g, '').split('\n').filter(line => {
    const [, word, rest] = line.match(/^\s*#(if|ifdef|ifndef|else|endif)\b\s*(.*?)\s*$/) ?? []
    assert.ok(!/^\s*#elif\b/.test(line), line)
    const defined = name => Object.hasOwn(defines, name)
    if (word === 'if') {
      const known = rest.replace(/defined\s*\(\s*(\w+)\s*\)/g, (_, name) => defined(name)).replace(/\b[A-Z]\w*\b/g, name => Number(defines[name] ?? 0))
      open.push(Boolean(new Function(`return ${known}`)()))
    } else if (word === 'ifdef') open.push(defined(rest))
    else if (word === 'ifndef') open.push(!defined(rest))
    else if (word === 'else') open.push(!open.pop())
    else if (word === 'endif') open.pop()
    else return open.every(Boolean)
    return false
  }).join('\n')
}

test('without shadows every shader that knows them still declares each value it reads', () => {
  const look = Object.create(NaturalLook.prototype)
  for (const high of [false, true]) {
    // the walls of the houses are a variant of their own (blocks.js)
    for (const [name, more] of [['building', {}], ['building', { BLOCK_WALLS: 1 }], ['solid', {}], ['shade', {}]]) {
      const { vertexShader, fragmentShader, defines } = look[name]({ uniforms: {}, high, grid: null })
      for (const text of [vertexShader, fragmentShader]) {
        const left = linesWith(text, { ...defines, ...more })
        assert.ok(!left.includes('directionalShadowMap'))
        const declared = new Set([...left.matchAll(/uniform (?:highp )?\w+ (u[A-Z]\w*)/g)].map(m => m[1]))
        assert.deepEqual([...new Set(left.match(/\bu[A-Z]\w*/g))].filter(value => !declared.has(value)), [], name)
      }
    }
  }
})

test('on a slope the rows of windows hang from the roof over a base, on level ground they stand on the ground', () => {
  const { vertexShader } = Object.create(NaturalLook.prototype).building({ uniforms: {}, high: false, grid: null })
  // the two lines of the shader, reckoned with here
  const of = left => new RegExp(`${left} = (.+);`).exec(vertexShader)?.[1].replaceAll('whole.y', 'high').replaceAll('size.y', 'storey').replaceAll('blockLift', 'lift')
  const rule = new Function('high', 'storey', 'lift', `
    const { max, floor } = Math
    const clamp = (v, a, b) => Math.min(Math.max(v, a), b)
    const floors = ${of('float floors')}
    return [floors, ${of('vBase = base')}]`)
  const near = ([rows, base], [wantedRows, wanted]) => { assert.equal(rows, wantedRows); assert.ok(Math.abs(base - wanted) < 1e-9, `the base is ${base} m high`) }
  near(rule(6, 2.8, 0), [1, 0])
  // 6 m on ground that adds 1.3 or 2.2 m: two rows over just that; 5.5 m have room for a storey more
  near(rule(7.3, 2.8, 1.3), [2, 1.3])
  near(rule(8.2, 2.8, 2.2), [2, 2.2])
  near(rule(11.5, 2.8, 5.5), [3, 11.25 - 3 * 2.8])
  for (const storey of [2.8, 3.3, 3.6, 5]) {
    for (let lift = 0; lift < 12; lift += 0.1) {
      for (const height of [3, 6, 15]) {
        const [rows, base] = rule(height + lift, storey, lift)
        assert.ok(base <= lift && base <= storey + 0.25, 'no more than was added, and less than a storey')
        assert.ok(rows === 1 || base + rows * storey <= height + lift, 'the rows have room above it')
        assert.equal(rows, rule(height + lift, storey, 0)[0], 'and none is lost')
      }
    }
  }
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

test('a tree that changes from its model to its picture is never missing', () => {
  let before = sharesAt(0)
  assert.deepEqual(before, { model: 1, picture: 0 })
  for (let far = 0; far <= 400; far += 2) {
    const now = sharesAt(far)
    assert.ok(now.model === 1 || now.picture === 1, `at ${far} m`)
    assert.ok(Math.abs(now.model - before.model) < 0.12 && Math.abs(now.picture - before.picture) < 0.12)
    // a square is drawn in every shape one of its trees may have
    const shapes = shapesAt(far, far)
    if (now.model > 0) assert.ok(shapes.includes(0))
    if (now.picture > 0) assert.ok(shapes.includes(1))
    before = now
  }
  assert.deepEqual(before, { model: 0, picture: 1 })
  assert.deepEqual([shapesAt(10, 90), shapesAt(100, 300), shapesAt(500, 600)], [[0], [0, 1], [1]])
})

test('a picture is no larger than what is on it', () => {
  for (const [data, half] of [[conifer(), 0.30], [broadleaf(), 0.57]]) {
    const { wide, up, down } = pictured(data, half)
    assert.deepEqual([up.length, down.length], [5, 5])
    assert.ok([wide, ...up, ...down].every(v => v > 0.3 && v <= 1), 'the whole tree is on it')
    // from level with it a tree is as high as it is; from above as deep as it is wide
    assert.ok(Math.abs(down[0] - 0.5 / 0.515) < 1e-9 && up[0] <= down[0] && Math.abs(up[4] - down[4]) < 1e-9)
  }
})

test('two crowns grown into one another keep their sides while the camera turns about them', () => {
  // trees 6 m apart, 500 m from the eye, whose pictures are 8 m wide and face it
  const [apart, half, away] = [6, 4, 500]
  // where the nearer of the two changes from one to the other, along the line between them
  const border = (turn, bulge) => {
    const eye = [away * Math.sin(turn), away * Math.cos(turn)]
    const depth = (foot, x) => {
      const way = [eye[0] - foot, eye[1]]
      const long = Math.hypot(...way)
      // the picture's place across which x lies, and its distance along the middle line of sight
      const u = (x - foot) * Math.cos(turn) / half
      if (Math.abs(u) > 1) return Infinity
      const at = [foot + u * half * way[1] / long, -u * half * way[0] / long]
      return Math.hypot(eye[0] - at[0], eye[1] - at[1]) - bulge(u, 0) * half
    }
    let last = -Infinity
    for (let x = -half; x <= apart + half; x += 0.01) if (depth(0, x) <= depth(apart, x) && depth(0, x) < Infinity) last = x
    return last
  }
  const moved = bulge => {
    let most = 0
    for (let k = -20; k < 20; k++) most = Math.max(most, Math.abs(border((k + 1) * 0.002, bulge) - border(k * 0.002, bulge)))
    return most
  }
  assert.ok(moved(bulgeAt) < 0.1)
  assert.ok(moved(() => 0) > 10 * moved(bulgeAt), `flat ones change sides at once: ${moved(() => 0)}`)
})

test('no shadow comes or goes at a step of the maps: points are moved off their faces without a step', () => {
  const [whole, size] = [7071, 4096]
  let before = null
  for (let distance = 200; distance < 20000; distance *= 1.01) {
    const now = offFaces(distance, whole, size)
    const held = cascades({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: distance }).map(({ range }) => (range >= 0.6 * whole ? whole : range))
    now.forEach((metres, k) => {
      assert.ok(metres >= 1.4 * 2 * held[k] / size - 1e-9, `enough for the texels at ${distance}`)
      if (before) assert.ok(Math.abs(metres / before[k] - 1) < 0.03, `${before[k]} to ${metres} at ${distance}`)
    })
    before = now
  }
})

test('the forest has room for the trees there are, and makes more when more are drawn', () => {
  const extent = [0, 0, 4 * CELL_M, 2 * CELL_M]
  const camera = new THREE.PerspectiveCamera(45, 1, 1, 100000)
  camera.position.set(2 * CELL_M, 500, 0)
  const all = { intersectsBox: () => true }
  const made = most => {
    const look = { foliage: { leaves: [new THREE.Texture(), new THREE.Texture()], sheet: { texture: new THREE.Texture() } } }
    const site = { look, uniforms: { uReach: { value: 0 } }, sun: null, high: false }
    const trees = new NaturalTrees(site, { stands: () => 1, holds: () => true, heightAt: () => 0, offset: [0, 0], mapped: { places: [10, 10, -900, 10], seeds: [1, 2] }, extent, most })
    trees.select(camera, all, null, 600)
    return trees
  }
  const [small, large] = [made(100), made(undefined)]
  assert.ok(small.count > 1000)
  assert.equal(small.count, large.count)
  assert.equal(large.meshes[1].userData.room, 220000)
  const gone = made(100)
  gone.dispose()
  assert.ok(!gone.cells.length && gone.meshes.every(({ geometry }) => !geometry.attributes.place && !geometry.attributes.kind), 'one let go of holds no trees')
  small.meshes.forEach((mesh, k) => {
    const { instanceCount, attributes } = mesh.geometry
    assert.ok(mesh.userData.room >= instanceCount && mesh.userData.room <= Math.max(100, 2 * instanceCount + 600))
    assert.equal(attributes.place.array.length, 4 * mesh.userData.room)
    for (const name of ['place', 'kind']) assert.deepEqual(attributes[name].array.slice(0, 4 * instanceCount), large.meshes[k].geometry.attributes[name].array.slice(0, 4 * instanceCount))
  })
  // nothing moved: nothing is sent again
  const { version } = small.meshes[3].geometry.attributes.place
  small.select(camera, all, null, 600)
  assert.equal(small.meshes[3].geometry.attributes.place.version, version)
})

const flat = trees => trees.map(({ places }) => Array.from({ length: places.length / 4 }, (_, i) => [places[4 * i], -places[4 * i + 2], places[4 * i + 3]]))
// the trees of squares over a slope, by the height above the sea there
const wood = (heightAt, more = {}) => {
  const all = [[], []]
  for (let i = 0; i < 24; i++) for (let j = 0; j < 4; j++) flat(squareTrees(i, j, { stands: () => 1, heightAt, high: true, ...more })).forEach((trees, kind) => all[kind].push(...trees))
  return all
}

test('a wood has stands of one kind and clearings, which are where the ground has them', () => {
  const [conifers, broad] = [[], []]
  for (let i = 0; i < 24; i++) for (let j = 0; j < 24; j++) flat(squareTrees(i, j, { stands: () => 1, heightAt: () => 0 })).forEach((trees, kind) => [conifers, broad][kind].push(...trees))
  const all = [...conifers, ...broad]
  assert.ok(all.every(([x, y]) => gladeAt(x, y) <= 0.01))
  let open = 0
  const side = 24 * CELL_M
  for (let x = 5; x < side; x += 10) for (let y = 5; y < side; y += 10) if (gladeAt(x, y) > 0) open++
  const share = open / (side / 10) ** 2
  assert.ok(share > 0.005 && share < 0.06, `${share} of a wood is open`)
  // in squares of 40 m one kind is most of the trees nearly everywhere, though both are there
  const squares = new Map()
  ;[conifers, broad].forEach((trees, kind) => trees.forEach(([x, y]) => { const key = `${Math.floor(x / 40)},${Math.floor(y / 40)}`; if (!squares.has(key)) squares.set(key, [0, 0]); squares.get(key)[kind]++ }))
  const pure = [...squares.values()].filter(([a, b]) => Math.max(a, b) > 0.8 * (a + b)).length / squares.size
  assert.ok(pure > 0.6, `${pure}`)
  assert.ok(conifers.length > 0.03 * all.length && broad.length > 0.5 * all.length)
})

test('the origin of the scene moves no clearing', () => {
  for (const origin of [[0, 0], [-12345, 6789], [400000, -3000000]]) {
    const { cells, rest } = gladeUniforms(origin)
    const sizes = [105, 105, 23, 23]
    ;[origin[0], origin[1], origin[0] + 40, origin[1] - 70].forEach((v, k) => assert.ok(Math.abs(cells[k] * sizes[k] + rest[k] - v) < 1e-6 && rest[k] >= 0 && rest[k] < sizes[k]))
  }
})

test('up a slope conifers take over evenly, and no tree stands on a face or in loose rock', () => {
  // 24 squares up from 1000 m to 2100 m
  const rise = 1100 / (24 * CELL_M)
  const [conifers, broad] = wood(x => 1000 + rise * x)
  const shares = [0, 1, 2, 3].map(k => { const own = trees => trees.filter(([x]) => Math.floor(x / (6 * CELL_M)) === k).length; return own(conifers) / (own(conifers) + own(broad)) })
  assert.ok(shares[3] > shares[0] + 0.3, shares.join(' '))
  for (let k = 1; k < 4; k++) assert.ok(shares[k] > shares[k - 1] - 0.12, shares.join(' '))
  const count = kinds => kinds.reduce((n, trees) => n + trees.length, 0)
  const gentle = count(wood(x => 0.8 * x))
  assert.ok(count(wood(x => 1.7 * x)) < 0.1 * gentle, 'steeper than 55 degrees it is bare')
  assert.equal(count(wood(x => 0.8 * x, { looseAt: () => 1 })), 0)
})

test('loose rock lies below a steep face, on ground that is less steep, and nowhere without one', () => {
  // from the west: a plateau, a face of 60 degrees, a slope of 32, a flat valley
  const [nx, ny, step] = [100, 40, 20]
  const profile = x => (x < 400 ? 2900 : x < 700 ? 2900 - 1.73 * (x - 400) : x < 1300 ? 2381 - 0.62 * (x - 700) : 2009)
  const h = new Float32Array(nx * ny)
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) h[j * nx + i] = profile(i * step)
  const { pixels, w } = loosePixels({ nx, ny, step, h })
  const at = x => pixels[20 * w + x / step]
  assert.ok(at(200) === 0 && at(560) < 40 && at(1800) < 10, [at(200), at(560), at(1800)].join(' '))
  assert.ok(at(800) > 120 && at(1000) > 100, [at(800), at(1000)].join(' '))
  const even = loosePixels({ nx, ny, step, h: h.map((_, k) => 2900 - 0.62 * step * (k % nx)) })
  assert.ok(even.pixels.every(v => v === 0))
})
