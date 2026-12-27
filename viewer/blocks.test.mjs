// Tests of viewer/blocks.js: node --test "viewer/**/*.test.mjs"
import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from './vendor/three/three.module.js'
import { DETAILS, EDGE_STEPS, Numbers, PointReader, Shapes, blockMeshes, cityOf, cutRoofs, joinBlocks, joinRoofs, ringStart } from './blocks.js'
import { buildingGeometry } from './mesh.js'
import { modelRoofs } from './model-buildings.js'
import { selectMesh } from './visibility.js'
import { corners } from './blocks-corners.mjs'

// Buildings of one ring each, in units of 0.1 m, counter-clockwise.
const layerOf = (rings, columns = {}) => ({
  featureCount: rings.length,
  partOffsets: rings.map((_, k) => k).concat(rings.length),
  vertexOffsets: rings.reduce((out, ring) => [...out, out.at(-1) + ring.length], [0]),
  roles: rings.map(() => 0),
  x: rings.flat().map(p => p[0]),
  y: rings.flat().map(p => p[1]),
  columns
})
const square = (x, y, side = 100) => [[x, y], [x + side, y], [x + side, y + side], [x, y + side]]
const all = layer => Array.from({ length: layer.featureCount }, (_, f) => f)
// Every wall and roof triangle with all that is known of its corners as text, in an order of its own.
const shapes = ({ positions, facts, details, rises, index }) => Array.from({ length: index.length / 3 }, (_, i) => [0, 1, 2].map(k => {
  const v = index[3 * i + k]
  return [[0, 1, 2].map(n => Math.round(10 * positions[3 * v + n])), facts.subarray(4 * v, 4 * v + 4), details[v], rises.subarray(4 * v, 4 * v + 4)].join()
}).join(' ')).sort()
// Houses of three kinds: four corners, five, and with a wall in two pieces.
const outlinesOf = (x, y, k) => [square(x, y), [[x, y], [x + 100, y], [x + 140, y + 60], [x + 100, y + 120], [x, y + 120]], [[x + 40, y], [x + 100, y], [x + 100, y + 70], [x, y + 70], [x, y]]][k % 3]

test('parts put together are the whole, however many buildings and however far', () => {
  const layer = layerOf(Array.from({ length: 300 }, (_, k) => outlinesOf(k * 977 - 150000, k * 131 % 9000 - 90000, k)), { height_dm: Array.from({ length: 300 }, (_, k) => 50 + k), min_height_dm: Array.from({ length: 300 }, (_, k) => k % 40) })
  const stands = { bases: Array.from({ length: 300 }, (_, k) => 1500 + k / 7), lifts: Array.from({ length: 300 }, (_, k) => k % 30) }
  const cuts = [[0, 70], [70, 71], [71, 71], [71, 300]].map(([a, b]) => all(layer).slice(a, b))
  const city = list => buildingGeometry(layer, list, 0.1, stands, { origin: [12345, -678] })
  const roofs = list => modelRoofs(layer, list, 0.1, stands)
  const joined = joinBlocks(cuts.map(city), 0.1)
  const whole = city(all(layer))
  assert.deepEqual([joined.triangles, joined.squares.length], [whole.triangles, 6 * 100])
  assert.deepEqual(shapes(corners(joined)), shapes(corners(whole)))
  // and so are the roofs a look cuts up itself, even when they are cut in another way
  for (const parts of [cuts, [all(layer)], [all(layer).slice(0, 5), all(layer).slice(5)]]) {
    const own = joinRoofs(parts.map(roofs))
    assert.deepEqual(shapes(corners(joined, own)), shapes(corners(whole, roofs(all(layer)))))
  }
  assert.ok(joined.row * joined.row >= joined.points.length - joined.grouped && joined.row <= 4096)
  for (const [row, data] of [[joined.row, joined.points], [joined.row, joined.details], [4 * joined.row, joined.stands], [4 * joined.row, joined.facts]]) assert.equal(data.length % row, 0)
  assert.deepEqual([joinBlocks([{ triangles: 0 }], 0.1), joinRoofs([{ triangles: 0 }])], [{ triangles: 0 }, null])
  assert.equal(joinRoofs([modelRoofs(layerOf([square(0, 0)]), [0], 0.1, null)]), null, 'no roof but such of four corners')
  const far = x => joinBlocks([buildingGeometry(layerOf([square(x, 0)]), [0], 0.1)], 0.1)
  assert.equal(far(-2090000).triangles, 10)
  assert.throws(() => far(2110000), /209 km/)
})

test('a building wider than a house may reach keeps its outline', () => {
  for (const ring of [square(-3000, 500, 12000), square(0, 0, 30000), [[0, 0], [5000, 0], [9000, 100], [9000, 9000], [100, 9000]]]) {
    const layer = layerOf([ring])
    const { positions, index, walls } = corners(buildingGeometry(layer, [0], 0.1))
    // the walls lie on the outline and go once around it
    let length = 0
    for (let v = 0; v < walls; v += 4) length += Math.hypot(positions[3 * v + 6] - positions[3 * v], positions[3 * v + 8] - positions[3 * v + 2])
    const around = ring.reduce((sum, p, k) => { const q = ring[(k + 1) % ring.length]; return sum + Math.hypot(q[0] - p[0], q[1] - p[1]) / 10 }, 0)
    assert.ok(Math.abs(length - around) < 0.01, `${length} ${around}`)
    const roof = new Set([...index.subarray(6 * walls / 4)].map(v => [positions[3 * v], -positions[3 * v + 2]].map(n => Math.round(10 * n)).join()))
    assert.deepEqual([...roof].sort(), ring.map(p => p.join()).sort())
    for (let v = 0; v < walls; v += 4) for (let k = 0; k < 4; k++) assert.ok(positions[3 * (v + k)] >= ring[0][0] / 10 - 0.01)
  }
})

test('there is room for more points and houses than were asked for', () => {
  const layer = layerOf([Array.from({ length: 400 }, (_, k) => [9000 * k, k % 2 * 90])])
  const [city, own] = [new Shapes(layer, [0]), new Numbers()]
  city.building(layer, 0, 0, 0, 100, [7, 8, 9, 10])
  own.begin(layer, 0)
  const numbers = [city, own].map(walk => walk.ring(layer.x, layer.y, 0, 400, 0, k => k))
  assert.deepEqual(numbers[0], numbers[1])
  const data = city.data(new Uint32Array(0))
  // a wall of 9 000 units is of two pieces, the last one goes all the way back
  assert.equal(data.walls.length, 2 * 399 + Math.ceil(9000 * 399 / 8191))
  assert.deepEqual([own.count, data.details.length, data.facts.length], [data.points.length, data.points.length, data.stands.length])
  assert.ok(data.points.length > 401 && data.stands.length > 4)
  for (let h = 0; h < data.facts.length; h += 4) assert.deepEqual([...data.facts.subarray(h, h + 4)], [7, 8, 9, 10])
  // every point of the outline has what its ring says of it
  numbers[0].forEach((point, k) => assert.equal(data.details[point], k))
})

test('of the buildings only the walls that may face the eye are drawn, and the roofs', () => {
  const layer = layerOf(Array.from({ length: 2000 }, (_, n) => square(n % 10 * 200, Math.floor(n / 10) % 10 * 200)))
  const city = cityOf(joinBlocks([buildingGeometry(layer, all(layer), 0.1)], 0.1))
  // the tables all looks are painted into go with the city
  let tables = 2
  const table = { dispose () { tables-- } }
  city.painted = { looks: table, bays: table }
  const look = () => blockMeshes(city, { painted: { looks: null, bays: null } }, () => new THREE.MeshLambertMaterial())
  const [walls, roofs] = look()
  const source = [...walls.geometry.attributes.wallAt.array]
  assert.equal(new Set(source).size, 8000)
  // from far in the east
  const eye = { planes: [], eye: new THREE.Vector3(3000, 500, -100), room: 0 }
  selectMesh(walls, eye)
  selectMesh(roofs, eye)
  assert.equal(roofs.geometry.drawRange.count, 6 * 2000)
  const drawn = [...walls.geometry.attributes.wallAt.array.subarray(0, walls.geometry.instanceCount)]
  // walls begin at the south-west corner and go around: the second faces east, the fourth west
  const sides = [0, 0, 0, 0]
  for (const wall of drawn) sides[wall % 5]++
  assert.equal(sides[1], 2000)
  assert.equal(sides[3], 0)
  // a shadow map needs them all; the picture drawn after it does not
  walls.castShadow = true
  selectMesh(walls, eye, { planes: [] })
  assert.equal(walls.geometry.instanceCount, drawn.length)
  walls.onBeforeShadow()
  assert.equal(walls.geometry.instanceCount, 8000)
  assert.equal(new Set(walls.geometry.attributes.wallAt.array).size, 8000)
  walls.onAfterShadow()
  assert.equal(walls.geometry.instanceCount, drawn.length)
  // another look draws the same walls, with a shadow pass of its own, when the first has gone
  const [others, tops] = look()
  assert.equal(others.geometry, walls.geometry)
  assert.equal(tops.geometry, roofs.geometry)
  let gone = 0
  for (const { geometry } of [walls, roofs]) geometry.addEventListener('dispose', () => gone++)
  walls.userData.blocks.dispose()
  roofs.userData.blocks.dispose()
  assert.deepEqual([gone, tables], [0, 2])
  others.castShadow = true
  selectMesh(others, eye, { planes: [] })
  others.onBeforeShadow()
  assert.equal(others.geometry.instanceCount, 8000)
  // the last one lets go of them, and what is let go of may be drawn once more
  tops.userData.blocks.dispose()
  assert.deepEqual([gone, tables], [2, 0])
  const again = look()[1]
  selectMesh(again, eye)
  assert.equal(again.geometry.index.array.length, 6 * 2000)
  assert.equal(new Set(again.geometry.index.array).size, 8000)
})

test('the model look draws the shared roofs of four corners alone, and those it cuts itself', () => {
  const layer = layerOf([square(0, 0), outlinesOf(300, 0, 1)])
  const city = cityOf(joinBlocks([buildingGeometry(layer, all(layer), 0.1)], 0.1))
  const painted = { looks: null, bays: null }
  const make = (form, roofs) => blockMeshes(city, { painted, form, roofs }, () => new THREE.MeshLambertMaterial())
  const triangles = meshes => meshes.slice(1).map(mesh => mesh.geometry.index.count / 3)
  assert.deepEqual(triangles(make('natural', null)), [2, 3])
  const model = make('model', cutRoofs(joinRoofs([modelRoofs(layer, all(layer), 0.1, null)])))
  assert.deepEqual(triangles(model), [2, 3])
  assert.deepEqual(triangles(make('model', null)), [2])
})

test('the distances of a cut roof are worked out from its points as they were written down', () => {
  // houses of three to nine corners, turned, with and without a hole, some large, one too wide for a house
  const ring = (x, y, n, r, turn) => Array.from({ length: n }, (_, k) => [Math.round(x + r * Math.cos(turn + 2 * Math.PI * k / n)), Math.round(y + r * (k % 3 ? 1 : 0.7) * Math.sin(turn + 2 * Math.PI * k / n))])
  const layer = layerOf([...Array.from({ length: 200 }, (_, k) => ring(k * 700, k * 90, 3 + k % 7, 60 + 17 * (k % 23), k / 9)), [[0, 0], [9000, 0], [9900, 5000], [0, 6000], [-200, 900]]])
  const cuts = [all(layer).slice(0, 90), all(layer).slice(90)]
  const { points } = joinBlocks(cuts.map(list => buildingGeometry(layer, list, 0.1)), 0.1)
  const joined = joinRoofs(cuts.map(list => modelRoofs(layer, list, 0.1, null)))
  const { map, triangles, written } = cutRoofs(joined)
  const table = map.image.data
  const place = n => [points[n] & 8191, points[n] >>> 13 & 8191]
  // as the shader does (blocks.js BLOCK_CORNERS)
  const away = (edge, [x, y]) => {
    const [[ax, ay], [bx, by]] = [place(edge), place(edge + 1)]
    return Math.max(0, Math.min(65534, Math.floor(((bx - ax) * y - (by - ay) * x) / Math.hypot(bx - ax, by - ay) * 0.1 * EDGE_STEPS + 0.5)))
  }
  const to = ([x, y], [a, b]) => [x - a, y - b]
  for (let t = 0; t < triangles; t++) {
    const [a, more, ways, along] = table.subarray(4 * t, 4 * t + 4)
    const own = [a, a + (more << 16 >> 16), a + (more >> 16)]
    for (let c = 0; c < 3; c++) {
      const v = joined.index[3 * t + c]
      assert.equal(own[c], joined.corners[v])
      const want = [...joined.rises.subarray(4 * v, 4 * v + 4)]
      const far = [65535, 65535, 65535, 65535]
      if (ways & 1) for (let k = 0; k < 4; k++) far[k] = table[4 * along + 2 * c + (k >> 1)] >>> 16 * (k & 1) & 65535
      else {
        for (let k = 0; k < 4; k++) {
          const way = ways >>> 4 + 4 * k & 7
          if (!way) continue
          const from = own[(way - 1) % 3] + (way < 4 ? 0 : (ways >>> 2 & 3) === way - 3 ? (ways >>> 20) - 1 : -1)
          far[k] = away(from, to(place(own[c]), place(from)))
        }
        if (ways >>> 1 & 1) far[3] = away(a + (along << 16 >> 16), to(place(own[c]), place(a + (along >> 16))))
      }
      assert.deepEqual(far, want)
    }
  }
  assert.ok(written > 0 && written < triangles / 10, `${written} of ${triangles}`)
})

test('what is known of a point: its place in the rectangle around, and where a wall bends', () => {
  // 10 m by 20 m, one side in two pieces
  const { details } = buildingGeometry(layerOf([[[0, 0], [50, 0], [100, 0], [100, 200], [0, 200]]]), [0], 0.1)
  const read = detail => [detail & 4095, detail >> 12 & 4095, detail >> DETAILS.bend & 1, detail >> DETAILS.square & 1]
  // first along the longer side, which runs north, then across it from east to west
  assert.deepEqual([...details].map(read), [[0, 4095, 1, 0], [0, 2048, 0, 0], [0, 0, 1, 0], [4095, 0, 1, 0], [4095, 4095, 1, 0], [0, 4095, 1, 0]])
  // a round tower is one wall, which ends where it began
  const round = Array.from({ length: 24 }, (_, k) => [Math.round(1000 * Math.cos(k * Math.PI / 12)), Math.round(1000 * Math.sin(k * Math.PI / 12))])
  const around = [...buildingGeometry(layerOf([round]), [0], 0.1).details].map(detail => detail >> DETAILS.bend & 1)
  assert.deepEqual(around, [1, ...Array(23).fill(0), 1])
})

test('a roof of four corners knows which of them the file names first', () => {
  // the first corner bends so little that the walls begin at the second
  const ring = [[50, -5], [100, 0], [100, 100], [0, 0]]
  for (const [shape, from] of [[square(20, 30), 0], [ring, 1]]) {
    const city = buildingGeometry(layerOf([shape]), [0], 0.1)
    assert.deepEqual([city.squares.length, city.index.length], [6, 0])
    const reader = new PointReader(city)
    for (let n = 0; n < 5; n++) {
      const detail = city.details[n]
      assert.deepEqual([detail >>> DETAILS.square & 1, detail >>> DETAILS.from & 3, detail >>> DETAILS.nth & 7], [1, from, n])
      // as the shader reads them (blocks.js BLOCK_SQUARES)
      const first = n - (detail >>> DETAILS.nth & 7)
      assert.deepEqual([0, 1, 2, 3].map(k => { reader.at(first + (k + 4 - from) % 4); return [reader.x, reader.y] }), shape)
    }
  }
})

test('a roof with a hole, a hollow, a flat corner or wider than a house may reach is none of four corners', () => {
  const hollow = [[0, 0], [100, 0], [30, 30], [0, 100]]
  const flat = [[0, 0], [50, 0], [100, 0], [0, 100]]
  for (const ring of [hollow, flat, square(0, 0, 5000), [[0, 0], [100, 0], [0, 100]]]) {
    const city = buildingGeometry(layerOf([ring]), [0], 0.1)
    assert.equal(city.squares.length, 0)
    assert.ok(city.index.length >= 3 && city.details.every(detail => !(detail >>> DETAILS.square & 1)))
  }
  const holed = { ...layerOf([square(0, 0), square(20, 20, 50).reverse()]), featureCount: 1, partOffsets: [0, 2], roles: [0, 1] }
  const city = buildingGeometry(holed, [0], 0.1)
  assert.deepEqual([city.squares.length, city.index.length], [0, 24])
  assert.ok(city.details.every(detail => !(detail >>> DETAILS.square & 1)))
})

test('every ring begins at its first corner', () => {
  const p = (x, y) => ({ x, y })
  assert.equal(ringStart([p(0, 0), p(9, 0), p(9, 9)]), 0)
  assert.equal(ringStart([p(5, 0), p(9, 0), p(9, 9), p(0, 9), p(0, 0)]), 1)
  assert.equal(ringStart(Array.from({ length: 24 }, (_, k) => p(Math.cos(k * Math.PI / 12), Math.sin(k * Math.PI / 12)))), 0)
})
