// Tests of viewer/shape.js: node --test "viewer/**/*.test.mjs"
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Ground, cutToGround, levelLine, mergeTerrainTiles } from './drape.js'
import { DRY, SEA, SHAPE, gridOf, heightOn, layWater, shapedGround, streetGround, streetsOf } from './shape.js'
import { waterAreaGeometry } from './water.js'

const UNIT = 0.1
// A terrain grid from a height function of x, y in metres, a point every 5 m, `size` metres a side.
function terrain (fn, size = 800, i0 = 0, j0 = 0) {
  const points = size / 5 + 1
  const heights = Int32Array.from({ length: points * points }, (_, k) => Math.round(fn(5 * (i0 + k % points), 5 * (j0 + Math.floor(k / points))) * 10))
  return { header: { cell_m: 5, height_unit_m: 0.1, first_point: [i0, j0] }, pointsX: points, pointsY: points, heights }
}
// A layer of lines or outlines, places in metres.
function layer (parts, more = {}) {
  const vertexOffsets = [0]
  for (const part of parts) vertexOffsets.push(vertexOffsets[vertexOffsets.length - 1] + part.length)
  return {
    featureCount: parts.length,
    partOffsets: parts.map((_, n) => n).concat(parts.length),
    vertexOffsets,
    roles: parts.map(() => 0),
    kind: parts.map(() => 1),
    x: parts.flat().map(p => Math.round(10 * p[0])),
    y: parts.flat().map(p => Math.round(10 * p[1])),
    columns: {},
    ...more
  }
}
const [RESIDENTIAL, FOOTWAY] = [6, 11]
const roads = (lines, classes) => layer(lines, { columns: { class: classes ?? lines.map(() => RESIDENTIAL) } })
const streets = (...lines) => streetsOf(roads(lines), UNIT)
const box = (x0, y0, x1, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]
const shaped = (fn, layers, size) => shapedGround(terrain(fn, size), 20, [0, 0], UNIT, layers)
const most = (list, f) => list.reduce((m, v) => Math.max(m, f(v)), 0)
const along = (from, to, n = 40) => Array.from({ length: n + 1 }, (_, k) => [from[0] + (to[0] - from[0]) * k / n, from[1] + (to[1] - from[1]) * k / n])

test('the classes the tests speak of', async () => {
  const { segmentStyle } = await import('./segments.js')
  assert.deepEqual([RESIDENTIAL, FOOTWAY].map(code => segmentStyle(1, code).name), ['residential', 'footway'])
})

// a hill to be no flat country, and bumps
const hilly = (x, y) => 0.05 * y + 1.2 * Math.sin(x / 9) * Math.cos(y / 8)

test('Street and the land beside it: no bank and no ditch at either edge', () => {
  const line = [[20, 402], [780, 398]]
  const before = new Ground(terrain(hilly), 20)
  const ground = shaped(hilly, { streets: streets(line) })
  const off = (ground, side) => most(along([60, 402 + side], [740, 398 + side], 200), ([x, y]) => Math.abs(ground.heightAt(x, y) - ground.surfaceAt(x, y - side)))
  assert.ok(off(before, 3.5) > 1, 'the test has something to mend')
  for (const side of [0, 3.5, -3.5]) assert.ok(off(ground, side) < 0.6, `${side} m beside it the ground is ${off(ground, side)} m off`)
  // so the road needs less of a pull
  const pull = ground => levelLine([20, 780], [402, 398], ground, 3.5).pulls.reduce((a, b, _, { length }) => a + b / length, 0)
  assert.ok(pull(ground) < 0.8 * pull(before), `${pull(ground)} m in place of ${pull(before)}`)
})

test('Street that comes down from a hill into flat country: no pit at the border of the two', () => {
  // two squares of 2 km, the western one flat at 20 m, the eastern a hill
  const land = (x, y) => 20 + (x > 2000 ? 0.03 * (x - 2000) : 0)
  const grid = gridOf(terrain(land, 4000))
  const line = [[1700, 1000], [2300, 1000]]
  const { grid: laid } = streetGround(grid, streets(line))
  const off = most(along(...line, 240), ([x, y]) => Math.abs(heightOn(laid, x, y) - land(x, y)))
  assert.ok(off < 1, `${off.toFixed(1)} m off`)
})

// roads off the ground: lines of [x, y, z] in metres, all but those at 0 on a bridge
const lifted = (lines, bridge = null) => layer(lines, {
  columns: {
    class: lines.map(() => RESIDENTIAL),
    zs: lines.map(line => (line.some(p => p[2]) ? line.map(p => Math.round(10 * (p[2] ?? 0))) : [])),
    spans: lines.map(line => bridge ?? (line.some(p => p[2]) ? [1, 0, 0, line.length - 1] : []))
  }
})

test('Street beneath a bridge the elevation model has kept: it runs straight on, and the bridge stays where it stands', () => {
  // a bridge 14 m wide along x = 400, at the height of its banks, over a street that runs along y = 400
  const bank = (x, y) => (Math.abs(y - 400) > 40 ? 7 : 0)
  const land = (x, y) => Math.max(bank(x, y), Math.abs(x - 400) < 9 ? 7 : 0)
  const roads = lifted([[[60, 400], [740, 400]], [[400, 340], [400, 400, 0.1], [400, 460]]])
  const found = streetsOf(roads, UNIT)
  const grid = gridOf(terrain(land))
  const { grid: laid, before } = streetGround(grid, found)
  assert.ok(most(along([200, 400], [600, 400]), ([x, y]) => heightOn(grid, x, y)) > 6, 'the test has something to mend')
  assert.ok(most(along([200, 400], [600, 400]), ([x, y]) => Math.abs(heightOn(laid, x, y))) < 0.7, 'the street has no hump')
  assert.ok(before.points.length > 0)
  // where the bridge begins the ground is what it was, and above the street too for a deck that ends there
  const ground = shapedGround(terrain(land), 20, [0, 0], UNIT, { streets: found })
  for (const y of [340, 460]) assert.equal(ground.surfaceAt(400, y), heightOn(grid, 400, y))
  assert.equal(ground.anchorAt(400, 400), 7)
  assert.ok(ground.surfaceAt(400, 400) < 0.7)
})

test('A crossing on a wide bridge the model has kept: what runs beneath goes on, also the track that begins under it', () => {
  // 100 m wide, over two tracks 4 m apart of which one is in two lines that meet beneath it
  const land = x => (Math.abs(x - 400) < 50 ? 8 : 0)
  const decks = [330, 360, 400, 440, 470].map(x => [[x, 340], [x, 400, 0.1], [x, 460]])
  const tracks = [[[60, 400], [740, 400]], [[60, 404], [410, 404]], [[410, 404], [740, 404]]]
  const { grid: laid } = streetGround(gridOf(terrain(land)), streetsOf(lifted([...tracks, ...decks]), UNIT))
  assert.ok(most(along([300, 400], [500, 400]), ([x, y]) => Math.abs(heightOn(laid, x, y))) < 0.7)
})

test('Street beside a bridge over a real hill, or into an underpass as one builds it: it stays as it is', () => {
  const deck = [[400, 340], [400, 400, 6], [400, 460]]
  // a hump of 1 in 7 on both sides, and a ramp down to 5 m and up again by 1 in 10
  for (const land of [(x, y) => Math.max(0, 6 - Math.abs(x - 400) / 7), (x, y) => Math.min(0, -5 + Math.abs(x - 400) / 10)]) {
    const grid = gridOf(terrain((x, y) => 0.03 * y + land(x, y)))
    const streets = streetsOf(lifted([[[60, 400], [740, 400]], deck]), UNIT)
    assert.equal(streetGround(grid, streets).before.points.length, 0)
  }
  // nor where a railway runs over the hump on its bank, and the file has both on the ground
  const bank = (x, y) => (Math.abs(x - 400) < 12 ? 7 : 0)
  const across = lifted([[[60, 400], [740, 400]], [[400, 60], [400, 740]], [[300, 340], [340, 400, 6], [300, 460]]])
  assert.equal(streetGround(gridOf(terrain(bank)), streetsOf(across, UNIT)).before.points.length, 0)
  // nor far from any bridge, where nothing says what the hump is
  const grid = gridOf(terrain((x, y) => (Math.abs(x - 400) < 9 ? 7 : 0)))
  assert.equal(streetGround(grid, streets([[60, 400], [740, 400]])).before.points.length, 0)
})

test('Street on a slope: level across, bumps of the model do not show, a crest it really has stays', () => {
  const crest = (x, y) => 0.12 * (400 - Math.abs(x - 400)) + 0.2 * y + 0.6 * Math.sin(x / 4)
  const ground = shaped(crest, { streets: streets([[20, 400], [780, 400]]) })
  const heights = along([40, 400], [760, 400], 72).map(([x, y]) => ground.surfaceAt(x, y))
  const steps = heights.slice(1).map((h, k) => (h - heights[k]) / 10)
  for (let k = 0; k < 30; k++) assert.ok(Math.abs(steps[k] - 0.12) < 0.05, `a grade of ${steps[k]}`)
  assert.ok(Math.max(...heights) > 0.12 * 400 + 80 - 2.5, 'the crest is still there')
  for (const [x] of along([60, 0], [740, 0])) assert.ok(Math.abs(ground.surfaceAt(x, 403) - ground.surfaceAt(x, 397)) < 0.25)
})

test('Sidewalk beside a climbing street: it lies at the height of the street', () => {
  const ground = shaped((x, y) => 0.1 * x + 0.25 * y, { streets: streets([[20, 400], [780, 400]]) })
  for (const [x] of along([40, 0], [760, 0])) for (const y of [405, 395]) assert.ok(Math.abs(ground.surfaceAt(x, y) - ground.surfaceAt(x, 400)) < 0.3)
})

test('streets that meet and run close together shape the ground in any order', () => {
  const lines = [[[20, 400], [780, 400]], [[400, 20], [400, 780]], [[20, 411], [780, 419]], [[100, 100], [700, 690]]]
  const one = shaped(hilly, { streets: streets(...lines) })
  const other = shaped(hilly, { streets: streets(...lines.toReversed()) })
  assert.deepEqual(other.grid.heights, one.grid.heights)
})

test('Stairs beside a street: they climb by themselves', () => {
  const steep = (x, y) => 0.5 * y
  const all = roads([[[20, 400], [780, 400]], [[300, 412], [300, 460]]], [RESIDENTIAL, FOOTWAY])
  const found = streetsOf(all, UNIT)
  assert.equal(found.ends.length, 1)
  const ground = shaped(steep, { streets: found })
  assert.ok(Math.abs(ground.surfaceAt(300, 460) - 230) < 0.1 && ground.surfaceAt(300, 415) > 205)
})

test('Two turns of a hairpin: each on its own height, and the hillside between them', () => {
  const ground = shaped((x, y) => 0.45 * y, { streets: streets([[100, 400], [700, 400]], [[100, 430], [700, 430]]) })
  for (const [x] of along([120, 0], [680, 0], 20)) {
    assert.ok(Math.abs(ground.heightAt(x, 400) - 180) < 0.3 && Math.abs(ground.heightAt(x, 430) - 193.5) < 0.3)
    const between = ground.heightAt(x, 415)
    assert.ok(between > 183 && between < 191, `between them the ground lies at ${between}`)
  }
})

test('Flat city: nothing but its water is shaped', () => {
  const bumps = (x, y) => 5 + 3 * Math.sin(x / 40) * Math.cos(y / 50)
  const ground = shaped(bumps, { streets: streets([[20, 400], [780, 400]]) })
  const plain = new Ground(terrain(bumps), 20)
  assert.deepEqual([ground.h, ground.fine, ground.grid.heights], [plain.h, null, plain.grid.heights])
})

test('Finer beside coarser: no gap and no step between them', () => {
  const ground = shaped((x, y) => 0.3 * y + 4 * Math.sin(x / 30), { streets: streets([[20, 410], [780, 413]], [[395, 20], [405, 780]]) })
  const { fine: { parts, at, h }, nx } = ground
  const wide = nx - 1
  const count = at.filter(from => from >= 0).length
  assert.ok(count > 20 && count < at.length / 3, `${count} of ${at.length} squares are cut finer`)
  assert.equal(20 / parts, SHAPE.fine)
  // along every side of a finer square what lies beyond has the same height
  at.forEach((from, s) => {
    if (from < 0) return
    const [i, j] = [s % wide, Math.floor(s / wide)]
    for (let k = 0; k <= 2 * parts; k++) {
      const f = 20 * k / (2 * parts)
      for (const [x, y, dx, dy] of [[20 * i + f, 20 * j, 0, 1], [20 * i, 20 * j + f, 1, 0], [20 * i + f, 20 * j + 20, 0, 1], [20 * i + 20, 20 * j + f, 1, 0]]) {
        const e = 1e-4
        assert.ok(Math.abs(ground.heightAt(x + e * dx, y + e * dy) - ground.heightAt(x - e * dx, y - e * dy)) < 1e-2)
      }
    }
    assert.ok(h[from] === ground.node(i, j))
  })
  // the borders of the blocks are straight, where the simpler level meets this one
  for (let i = 0; i < wide; i++) assert.ok(Math.abs(ground.heightAt(20 * i + 10, 640) - (ground.node(i, 32) + ground.node(i + 1, 32)) / 2) < 1e-3)
})

// ------------------------------------------------ water

const riverOf = shore => layer([box(300, 0, 400, 800)], { shore })
const course = layer([[[350, 800], [350, 0]]])

test('River under a bridge: points tens of metres high do not lift it', () => {
  const bridge = (x, y) => (x > 295 && x < 405 ? (Math.abs(y - 400) < 25 ? 40 : 2 + 0.3 * Math.sin(y / 7)) : 9)
  for (const lines of [course, null]) {
    const t = terrain(bridge)
    const levels = layWater(gridOf(t), riverOf(), lines, UNIT)
    const wet = [...levels].filter(level => level !== DRY).map(level => (level - SEA) / 10)
    assert.ok(wet.length > 3000 && Math.max(...wet) - Math.min(...wet) < 1e-9 && Math.abs(wet[0] - 2) < 0.4)
    // and so is what is drawn of it, from bank to bank
    const ground = shapedGround(terrain(bridge), 20, [0, 0], UNIT, { water: riverOf(), lines })
    for (const y of [100, 390, 400, 410, 700]) for (const x of [320, 350, 380]) assert.ok(Math.abs(ground.heightAt(x, y) - 2) < 0.4)
  }
})

test('a high bank: all of the water is level and the bank rises along its edge', () => {
  const quay = (x, y) => (x > 300 && x < 400 ? 1 : 10 + 0.02 * y)
  const ground = shaped(quay, { water: riverOf(), lines: course })
  const water = cutToGround(waterAreaGeometry(riverOf(), [0], UNIT), ground)
  let [high, all] = [0, 0]
  for (let v = 1; v < water.positions.length; v += 3) { all++; if (water.positions[v] > 2.5) high++ }
  assert.ok(high / all < 0.02, `${high} of ${all} corners of the water lie high`)
  assert.ok(ground.heightAt(425, 300) > 14)
})

test('Mountain stream: it falls along its course and never climbs', () => {
  const falling = (x, y) => (x > 295 && x < 405 ? 0.15 * y + (Math.abs(y - 500) < 20 ? 6 : 0) : 0.15 * y + 5)
  const levels = layWater(gridOf(terrain(falling)), riverOf(), course, UNIT)
  const at = y => (levels[Math.round(y / 5) * 161 + 70] - SEA) / 10
  assert.ok(at(790) - at(10) > 105, 'it still falls')
  for (let y = 5; y < 800; y += 5) assert.ok(at(y) >= at(y - 5) - 1e-9, `it climbs at ${y}`)
  // about level from bank to bank, where 100 m along the course are 15 m
  for (const y of [200, 500, 600]) for (const i of [62, 78]) assert.ok(Math.abs(levels[y / 5 * 161 + i] / 10 - SEA / 10 - at(y)) < 2)
})

test('two waters are looked at by themselves, a dock pumped dry pulls none down, and an island stays', () => {
  const grid = gridOf(terrain((x, y) => (y > 600 ? 30 : x > 700 ? -12 : 3)))
  const waters = layer([box(0, 0, 800, 200), box(100, 650, 200, 750), box(300, 50, 400, 150).reverse()], { partOffsets: [0, 1, 2, 3], roles: [0, 0, 0] })
  waters.partOffsets = [0, 1, 3]
  const levels = layWater(grid, { ...layer([box(0, 0, 800, 200), box(300, 50, 400, 150), box(100, 650, 200, 750)]), featureCount: 2, partOffsets: [0, 2, 3], roles: [0, 1, 0] }, layer([[[10, 100], [790, 100]]]), UNIT)
  const at = (x, y) => levels[y / 5 * 161 + x / 5]
  assert.deepEqual([at(50, 100), at(150, 700), at(350, 100), at(500, 400)], [SEA + 30, SEA + 300, DRY, DRY])
  assert.ok(at(780, 100) >= SEA - 120)
})

// ------------------------------------------------ parts and the whole

test('tiles beside one another give the ground of the whole', () => {
  const hill = (x, y) => 0.1 * x + 0.06 * y + 1.5 * Math.sin(x / 11) * Math.cos(y / 13)
  const lines = [[[20, 390], [420, 410], [780, 300]], [[405, 20], [395, 780]]]
  const water = layer([box(100, 100, 300, 160)])
  const whole = shaped(hill, { streets: streets(...lines), water })
  const tiles = [0, 1, 2, 3].map(n => ({ i: n % 2, j: n >> 1, terrain: terrain(hill, 400, 80 * (n % 2), 80 * (n >> 1)) }))
  for (const { terrain } of tiles) terrain.sources = new Uint8Array(terrain.heights.length)
  // the water of a set comes in pieces that share the borders of the tiles
  const pieces = layer([box(100, 100, 200, 160), box(200, 100, 300, 160)])
  const merged = shapedGround(mergeTerrainTiles(tiles.map(t => ({ ...t, terrain: { ...t.terrain, header: { ...t.terrain.header, sources: [] } } })), 400), 20, [0, 0], UNIT, { streets: streets(...lines), water: pieces })
  assert.deepEqual([merged.h, merged.fine, merged.grid.heights], [whole.h, whole.fine, whole.grid.heights])
})

test('the height of a grid is that of its points and in a line between them', () => {
  const grid = gridOf(terrain((x, y) => x + 2 * y, 20), [5, 0])
  assert.ok(Math.abs(heightOn(grid, 0, 0) - 5) < 1e-9 && Math.abs(heightOn(grid, 2.5, 7.5) - 22.5) < 1e-9 && Math.abs(heightOn(grid, -50, 0)) < 1e-9)
})

test('A bank goes on to the deck where the bridge is mapped to end within the cut: street and walk stay level up to it', () => {
  // a cut from x = 400 on whose bank is a slope of 8 m; the bridge begins 10 m within it
  const land = x => (x < 396 ? 8 : x < 404 ? 8 - (x - 396) : x < 460 ? 0 : Math.min(8, x - 460))
  const deck = y => [[404, y], [405.3, y, 0.1], [462.7, y, 0.1], [464, y]]
  const lines = [[[60, 400], [404, 400]], deck(400), [[464, 400], [740, 400]]]
  const grid = gridOf(terrain(land))
  const laid = more => streetGround(grid, streetsOf(lifted([...lines, ...more]), UNIT)).grid
  assert.ok(heightOn(grid, 404, 400) < 1.5, 'the test has something to mend')
  assert.ok(most(along([300, 400], [404, 400]), ([x, y]) => Math.abs(heightOn(laid([]), x, y) - 8)) < 1.2)
  // not where another street lies beside it in the cut
  assert.ok(heightOn(laid([[[404, 60], [404, 740]]]), 404, 400) < 3)
  // a walk that has no height of its own, onto a deck of another line
  const roads = lifted([[[60, 400], [404, 400]], deck(400)])
  roads.columns.class = [FOOTWAY, FOOTWAY]
  assert.ok(heightOn(streetGround(grid, streetsOf(roads, UNIT)).grid, 402, 400) > 5)
  // and a way that goes on falling for longer is a slope
  const hill = gridOf(terrain(x => Math.max(0, 0.15 * (404 - x))))
  assert.ok(heightOn(streetGround(hill, streetsOf(lifted(lines), UNIT)).grid, 404, 400) < 2)
})

test('The bank of a river stands high beneath a street that goes onto a bridge, and low beside it', () => {
  const quay = (x, y) => (x > 300 && x < 400 ? 1 : 10 + 0.02 * y)
  const lines = [[[60, 400], [290, 400]], [[290, 400], [291.3, 400, 0.1], [408.7, 400, 0.1], [410, 400]], [[410, 400], [740, 400]]]
  const ground = shaped(quay, { water: riverOf(), lines: course, streets: streetsOf(lifted(lines), UNIT) })
  const [street, beside] = [400, 440].map(y => ground.heightAt(290, y))
  assert.ok(street > 16.5 && beside < street - 4, `${street.toFixed(1)} beneath the street, ${beside.toFixed(1)} beside it`)
})

test('Water that would stand over a bridge as low as its road lies beneath it, and other water stays as it is', () => {
  // two ponds of which the elevation model kept the trees on their banks, and a bridge over the western one
  const [west, east] = [box(200, 300, 300, 400), box(500, 300, 600, 400)]
  const inside = ([[x0, y0], , [x1, y1]], x, y) => x > x0 - 2 && x < x1 + 2 && y > y0 - 2 && y < y1 + 2
  const trees = (x, y) => 5 + 0.02 * Math.abs(x - 400) + (inside(west, x, y) || inside(east, x, y) ? 4 : 0)
  const ponds = layer([west, east])
  const over = z => streetsOf(lifted([[[190, 350, z], [310, 350, z]]]), UNIT)
  const levelsWith = streets => {
    const levels = layWater(gridOf(terrain(trees)), ponds, null, UNIT, streets?.lows)
    return [250, 550].map(x => (levels[70 * 161 + x / 5] - SEA) / 10)
  }
  const [bare, low, high] = [null, over(0.1), over(5.5)].map(levelsWith)
  const deck = 7.1 // over the last of the pond, on its way from a bank of 9.2 m to one of 6.8
  assert.ok(bare[0] > deck + 2, 'the test has something to mend')
  assert.ok(low[0] < deck && low[0] > deck - 0.6, `${low[0]} beneath a deck at ${deck.toFixed(1)}`)
  assert.equal(low[1], bare[1])
  assert.deepEqual(high, bare)
})

test('The ground lies beneath a low bridge all along, also over a brook in flat country and where the elevation model has kept trees', () => {
  const trees = (x, y) => 5 + 0.02 * y + (Math.abs(x - 400) < 12 && Math.abs(y - 400) < 12 ? 3 : 0)
  const over = z => most(along([385, 400], [415, 400], 30), ([x, y]) => shaped(trees, { streets: streetsOf(lifted([[[370, 400, z], [430, 400, z]]]), UNIT) }).heightAt(x, y))
  assert.ok(over(0.1) < 13.1 && over(5.5) > 15, `${over(0.1).toFixed(1)} m beneath a low bridge, ${over(5.5).toFixed(1)} beneath a high one`)
  // and the ends stay where they are, beside trees too
  const hedge = (x, y) => trees(x, y) + (x > 429 && y > 401 ? 3 : 0)
  const atEnd = lines => { const g = streetGround(gridOf(terrain(hedge)), streetsOf(lifted(lines), UNIT)).grid; return heightOn(g, 430, 402) }
  assert.equal(atEnd([[[370, 402, 0.1], [430, 402, 0.1]]]), atEnd([]))
  const brook = (x, y) => (Math.abs(x - 407) < 4 ? 2 : 5)
  const ground = given => shaped(brook, { streets: streetsOf(lifted([given]), UNIT) })
  const deep = z => most(along([401, 403], [413, 403], 12), ([x, y]) => 5 - ground([[395, 403, z], [419, 403, z]]).heightAt(x, y))
  assert.ok(deep(0.1) > deep(5.5) + 0.5, `${deep(0.1).toFixed(1)} m deep beneath a low bridge, ${deep(5.5).toFixed(1)} beneath a high one`)
})

test('The foot of a ramp lies over the ground, also where the drawn ground passes over a hollow', () => {
  // a way in a hollow 12 m wide that a mesh of 20 m does not show, on ground that is no flat country
  const hollow = (x, y) => 20 + 0.03 * y - (Math.abs(y - 410) < 7 ? 1.5 : 0)
  const ramp = [[[300, 410, 0], [340, 410, 1.2], [420, 410, 6]]]
  const over = lines => {
    const ground = shaped(hollow, { streets: streetsOf(lifted(lines, []), UNIT) })
    return most(along([302, 410], [338, 410], 18), ([x, y]) => ground.heightAt(x, y) - hollow(x, y))
  }
  assert.ok(over([]) > 0.5, 'the test has something to mend')
  assert.ok(over(ramp) < 0.4, `${over(ramp).toFixed(2)} m of ground over it`)
})

test('Beside the foot of a ramp the ground is no higher than in its middle, up to where it ends', () => {
  // land that rises by 6 m in a hundred from south to north, and a ramp along it from east to west
  const slope = (x, y) => 5 + 0.06 * y
  const ramp = [[[300, 400, 0], [360, 400, 1.4], [420, 400, 6]]]
  const beside = (lines, x) => shaped(slope, { streets: streetsOf(lifted(lines, []), UNIT) }).surfaceAt(x, 405) - slope(x, 400)
  assert.ok(beside([], 330) > 0.25, 'the test has something to mend')
  for (const x of [315, 330, 345]) assert.ok(beside(ramp, x) < 0.06, `${beside(ramp, x).toFixed(2)} m over its middle at ${x}`)
  // beyond its foot the land is as it was
  assert.ok(beside(ramp, 280) > 0.25)
})

test('Beside a ramp that goes down a bank no pit is dug, and the ground beneath a low bridge stays down beside its approach', () => {
  // land at 20 m that falls by 8 m within 20 m of its edge at x = 340, and a ramp from the one to the other
  const bank = (x, y) => (x < 340 ? 20 : x > 360 ? 12 : 20 - 0.4 * (x - 340)) + 0.02 * y
  const ramp = [[[300, 400, 0], [380, 400, 1.4], [460, 400, 6]]]
  const ground = shaped(bank, { streets: streetsOf(lifted(ramp, []), UNIT) })
  for (const x of [310, 320, 330]) assert.ok(ground.surfaceAt(x, 407) > bank(x, 400) - 0.4, `${(bank(x, 400) - ground.surfaceAt(x, 407)).toFixed(1)} m deep at ${x}`)
  // a brook under trees that the elevation model has kept
  const trees = (x, y) => 5 + 0.02 * y + (Math.abs(x - 400) < 12 && Math.abs(y - 400) < 12 ? 3 : 0)
  const lines = [[[330, 400], [370, 400, 0.1]], [[370, 400, 0.1], [430, 400, 0.1]], [[430, 400, 0.1], [470, 400]]]
  const roads = lifted(lines)
  roads.columns.spans = [[], [1, 0, 0, 1], []]
  const over = most(along([385, 400], [415, 400], 30), ([x, y]) => shaped(trees, { streets: streetsOf(roads, UNIT) }).heightAt(x, y))
  assert.ok(over < 13.1, `${over.toFixed(1)} m beneath the bridge`)
})
