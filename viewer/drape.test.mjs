// Tests of viewer/drape.js: node --test "viewer/**/*.test.mjs"
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Ground, cutToGround, liftToGround, segmentBases, levelLine, mergeTerrainTiles, terrainBorderProblem, groundAnchors, LEVEL, FACE_COLOUR } from './drape.js'
import { segmentGeometry, edgeStates } from './segments.js'
import { buildingGeometry } from './mesh.js'
import { buildingStands } from './houses.js'
import { corners } from './blocks-corners.mjs'

// lines with their ground anchors, which the bake's tests read too
const LINES = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'testdata', 'anchors', 'lines.json'), 'utf8')).lines

// A terrain grid from a height function of x, y in metres, at a spacing, in 0.1 m units,
// its first point at (i0, j0) * cell from the origin.
function terrain (fn, cell = 5, size = 200, i0 = 0, j0 = 0) {
  const pointsX = size / cell + 1
  const pointsY = size / cell + 1
  const heights = new Int32Array(pointsX * pointsY)
  for (let j = 0; j < pointsY; j++) for (let i = 0; i < pointsX; i++) heights[j * pointsX + i] = Math.round(fn((i0 + i) * cell, (j0 + j) * cell) * 10)
  return { header: { cell_m: cell, height_unit_m: 0.1, first_point: [i0, j0] }, pointsX, pointsY, heights }
}

const valley = (x) => 0.5 * Math.abs(x - 100) // a V-shaped valley along y, floor at x = 100

// A flat layer as a packed buffer from triangles [[x, y], [x, y], [x, y]] in metres.
function packed (triangles, cls = null) {
  const positions = []
  const colours = []
  const index = []
  for (const t of triangles) {
    for (const [x, y] of t) {
      index.push(positions.length / 3)
      positions.push(x, 0, -y)
      colours.push(10, 20, 30)
    }
  }
  return { positions: new Float32Array(positions), colours: new Uint8Array(colours), index: new Uint32Array(index), cls: cls ? new Uint16Array(cls) : undefined }
}

function area (out) {
  let total = 0
  for (let t = 0; t < out.index.length / 3; t++) {
    const [a, b, c] = [0, 1, 2].map(k => out.index[3 * t + k])
    const ax = out.positions[3 * a]; const ay = -out.positions[3 * a + 2]
    const bx = out.positions[3 * b]; const by = -out.positions[3 * b + 2]
    const cx = out.positions[3 * c]; const cy = -out.positions[3 * c + 2]
    total += Math.abs((bx - ax) * (cy - ay) - (cx - ax) * (by - ay)) / 2
  }
  return total
}

test('the ground of a plane is that plane everywhere', () => {
  const ground = new Ground(terrain((x, y) => 3 + 0.2 * x - 0.1 * y), 20)
  for (const [x, y] of [[0, 0], [13, 77], [199.9, 0.1], [55.5, 155.5]]) {
    assert.ok(Math.abs(ground.heightAt(x, y) - (3 + 0.2 * x - 0.1 * y)) < 1e-4)
  }
  const mesh = ground.mesh()
  assert.equal(mesh.triangles, 2 * 10 * 10)
})

test('a line of sight ends where it meets the drawn ground', () => {
  const near = (value, wanted, off = 0.01) => assert.ok(value !== null && Math.abs(value - wanted) < off, `${value}, not ${wanted}`)
  const slant = Math.SQRT1_2
  const flat = new Ground(terrain(() => 30), 20)
  near(flat.distanceAlong([50, 50, 80], [slant, 0, -slant]), 50 / slant)
  near(flat.distanceAlong([50, 50, 80], [0, 0, -1]), 50)
  assert.equal(flat.distanceAlong([50, 50, 80], [0, 1, 0]), null) // over the ground, away over its edge
  assert.equal(flat.distanceAlong([50, 50, 80], [0.8, 0, -0.1]), null)
  assert.equal(flat.distanceAlong([50, 50, 20], [slant, 0, -slant]), null) // from below
  // from outside: over the edge, past the map, against its side
  near(flat.distanceAlong([-40, 50, 130], [slant, 0, -slant]), 100 / slant)
  assert.equal(flat.distanceAlong([-40, 50, 130], [-slant, 0, -slant]), null)
  assert.equal(flat.distanceAlong([-40, 300, 130], [slant, 0, -slant]), null)
  near(flat.distanceAlong([-40, 50, 10], [1, 0, 0]), 40)
  // a ridge 60 m high at x = 100 stands in the way, and is no more in it from higher up
  const ridge = new Ground(terrain(x => Math.max(0, 60 - 3 * Math.abs(x - 100))), 20)
  near(ridge.distanceAlong([0, 90, 30], [1, 0, 0]), 90)
  near(ridge.distanceAlong([0, 90, 100], [0.6, 0, -0.8]), 125)
  // and the distance is that of the drawn ground at the place it gives
  const slope = new Ground(terrain((x, y) => 40 + 0.2 * x - 0.1 * y + 5 * Math.sin(x / 9)), 20)
  const ray = [0.5, 0.6, -Math.sqrt(1 - 0.25 - 0.36)]
  const d = slope.distanceAlong([20, 30, 100], ray)
  near(100 + d * ray[2], slope.heightAt(20 + d * ray[0], 30 + d * ray[1]), 0.5)
})

test('a grid that starts at negative indices: the ground is the plane, the mesh starts there', () => {
  const plane = (x, y) => 3 + 0.2 * x - 0.1 * y
  // points from (-20, -10) * 5 m: the grid covers -100 to 100 m east and -50 to 150 m north
  const ground = new Ground(terrain(plane, 5, 200, -20, -10), 20)
  assert.deepEqual([ground.x0, ground.y0], [-100, -50])
  for (const [x, y] of [[-100, -50], [-37, 12], [99.9, 149.9], [0, 0]]) {
    assert.ok(Math.abs(ground.heightAt(x, y) - plane(x, y)) < 1e-4, `${x}, ${y}`)
    assert.ok(Math.abs(ground.surfaceAt(x, y) - plane(x, y)) < 1e-4, `${x}, ${y}`)
  }
  const mesh = ground.mesh()
  assert.equal(mesh.triangles, 2 * 10 * 10)
  assert.deepEqual([mesh.positions[0], mesh.positions[2]], [-100, 50])
  // a flat triangle across the origin is cut along the mesh and keeps its area
  const input = packed([[[-90, -40], [80, -30], [-10, 140]]])
  const out = cutToGround(input, ground)
  assert.ok(Math.abs(area(out) - area(input)) < 1e-3)
  for (let v = 0; v < out.positions.length; v += 3) {
    const x = out.positions[v]
    const y = -out.positions[v + 2]
    assert.ok(Math.abs(out.positions[v + 1] - plane(x, y)) < 1e-3)
  }
})

test('the cut keeps each triangle area and puts every vertex on the ground', () => {
  const ground = new Ground(terrain(valley), 20)
  const input = packed([[[3, 4], [190, 30], [60, 170]], [[10, 10], [12, 10], [11, 15]]], [7, 9])
  const out = cutToGround(input, ground)
  assert.ok(Math.abs(area(out) - area({ ...input, index: input.index })) < 1e-3)
  for (let v = 0; v < out.positions.length; v += 3) {
    assert.ok(Math.abs(out.positions[v + 1] - ground.heightAt(out.positions[v], -out.positions[v + 2])) < 1e-4)
  }
  // classes and colours stay with their triangles, in input order
  const classes = [...out.cls]
  assert.ok(classes.indexOf(9) > classes.lastIndexOf(7))
  const shade = ground.shadeAt(out.positions[0], -out.positions[2])
  assert.deepEqual([...out.colours.slice(0, 3)], [10, 20, 30].map(c => Math.min(255, Math.round(c * shade))))
})

test('unshaded, the cut leaves the colours as they are', () => {
  const ground = new Ground(terrain(valley), 20)
  const out = cutToGround(packed([[[3, 4], [190, 30], [60, 170]]]), ground, false)
  for (let v = 0; v < out.colours.length; v += 3) assert.deepEqual([...out.colours.slice(v, v + 3)], [10, 20, 30])
})

test('river on a slope: every cut triangle lies in the plane of one ground triangle', () => {
  const ground = new Ground(terrain(valley), 20)
  // a ribbon 6 m wide crossing the valley from west to east
  const out = cutToGround(packed([[[0, 97], [200, 97], [200, 103]], [[0, 97], [200, 103], [0, 103]]]), ground)
  assert.ok(out.triangles > 20)
  for (let t = 0; t < out.triangles; t++) {
    const vs = [0, 1, 2].map(k => out.index[3 * t + k])
    const cx = vs.reduce((s, v) => s + out.positions[3 * v], 0) / 3
    const cy = vs.reduce((s, v) => s - out.positions[3 * v + 2], 0) / 3
    const cz = vs.reduce((s, v) => s + out.positions[3 * v + 1], 0) / 3
    assert.ok(Math.abs(cz - ground.heightAt(cx, cy)) < 1e-3, `triangle ${t} leaves the ground`)
  }
})

// a ground of which some squares hold finer ones, on a hill that a mesh of 20 m cannot follow
function finer () {
  const bumpy = (x, y) => 10 * Math.sin(x / 13) + 8 * Math.cos(y / 11)
  const ground = new Ground(terrain(bumpy), 20)
  const [wide, parts] = [ground.nx - 1, 2]
  const at = new Int32Array(wide * (ground.ny - 1)).fill(-1)
  const cut = [[3, 3], [4, 3], [4, 4], [0, 0]]
  const h = new Float32Array(9 * cut.length)
  cut.forEach(([i, j], n) => {
    at[j * wide + i] = 9 * n
    for (let v = 0; v <= 2; v++) for (let u = 0; u <= 2; u++) h[9 * n + 3 * v + u] = ground.heightAt(20 * i + 10 * u, 20 * j + 10 * v) + (u === 1 && v === 1 ? 3 : 0)
  })
  ground.fine = { parts, at, h }
  return ground
}

test('a square that holds finer ones: the mesh, the heights and what lies on it are one surface', () => {
  const ground = finer()
  const mesh = ground.mesh()
  assert.equal(mesh.triangles, 2 * 100 + 4 * 6)
  assert.equal(mesh.positions.length / 3, 121 + 4 * 9)
  assert.ok(Math.abs(area(mesh) - 200 * 200) < 1e-3)
  for (let v = 0; v < mesh.positions.length; v += 3) assert.ok(Math.abs(mesh.positions[v + 1] - ground.heightAt(mesh.positions[v], -mesh.positions[v + 2])) < 1e-4)
  // a hill in the middle of a finer square
  assert.ok(Math.abs(ground.heightAt(70, 70) - new Ground(terrain((x, y) => 10 * Math.sin(x / 13) + 8 * Math.cos(y / 11)), 20).heightAt(70, 70) - 3) < 1e-4)
  const out = cutToGround(packed([[[5, 5], [130, 20], [60, 140]], [[60, 60], [100, 60], [100, 100]]]), ground)
  assert.ok(Math.abs(area(out) - 0.5 * Math.abs(125 * 135 - 55 * 15) - 800) < 1e-2)
  for (let t = 0; t < out.index.length / 3; t++) {
    const [x, y, z] = [0, 1, 2].map(k => [0, 1, 2].reduce((s, n) => s + out.positions[3 * out.index[3 * t + n] + k], 0) / 3)
    assert.ok(Math.abs(y - ground.heightAt(x, -z)) < 1e-3, `triangle ${t} leaves the ground`)
  }
  // the simpler level takes every second point and no finer square
  const coarse = ground.coarser(2)
  assert.deepEqual([coarse.nx, coarse.ny, coarse.step, coarse.fine], [6, 6, 40, null])
  assert.equal(coarse.heightAt(40, 80), ground.node(2, 4))
})

test('walls lifted onto the ground', () => {
  const ground = new Ground(terrain(valley), 20)
  const wall = { positions: new Float32Array([0, 0, 0, 0, 2, 0]), colours: new Uint8Array(6), index: new Uint32Array([]) }
  const lifted = liftToGround(wall, ground)
  assert.ok(Math.abs(lifted.positions[1] - 50) < 1e-4)
  assert.ok(Math.abs(lifted.positions[4] - 52) < 1e-4)
})

function layerOf (rings, columns = {}) {
  // one feature per ring, coordinates in file units of 0.1 m
  const x = []
  const y = []
  const vertexOffsets = [0]
  for (const ring of rings) {
    for (const [px, py] of ring) { x.push(px * 10); y.push(py * 10) }
    vertexOffsets.push(x.length)
  }
  return {
    featureCount: rings.length,
    kind: rings.map(() => 1),
    block: rings.map(() => 0),
    partOffsets: rings.map((_, i) => i).concat(rings.length),
    vertexOffsets,
    roles: rings.map(() => 0),
    x,
    y,
    columns
  }
}

test('building on a slope stands at the lowest ground under it', () => {
  const ground = new Ground(terrain(valley), 20)
  const layer = layerOf([[[110, 50], [130, 50], [130, 70], [110, 70]]], { height_dm: [100] })
  const stands = buildingStands(layer, 0.1, ground)
  assert.ok(Math.abs(stands.bases[0] - 5) < 1e-4) // ground at x = 110 is 5 m, at x = 130 15 m
  const mesh = corners(buildingGeometry(layer, [0], 0.1, stands))
  const ups = []
  for (let v = 1; v < mesh.positions.length; v += 3) ups.push(mesh.positions[v])
  assert.ok(Math.abs(Math.min(...ups) - 5) < 1e-4)
  assert.ok(Math.abs(Math.max(...ups) - 17.5) < 1e-4) // and a storey of it above the 15 m
})

test('a deck stays on the ground beside its foot up to where that falls away', () => {
  // level at 20 m up to x = 100 and a bank of 15 m beyond; the bridge begins to climb at x = 50 and comes down at 150
  const ground = new Ground(terrain(x => (x <= 100 ? 20 : x >= 130 ? 5 : 20 - (x - 100) / 2)), 10)
  const layer = layerOf([[[50, 100], [70, 100], [90, 100], [130, 100], [150, 100]]], { zs: [[0, 10, 20, 20, 0]], class: [3], spans: [[1, 0, 0, 4]] })
  layer.kind = [1]
  const tops = Array.from(segmentBases(layer, 0, 0.1, ground), (base, v) => base + [0, 1, 2, 2, 0][v])
  assert.deepEqual(tops.map(h => +h.toFixed(2)), [20, 20.1, 20.1, 10, 5])
  // nothing of it without heights in the file, and not from the other end, where it lies over the land
  layer.columns.zs = [[0, 0, 0, 0, 0]]
  assert.ok(segmentBases(layer, 0, 0.1, ground).every((base, v) => Math.abs(base - [20, 20, 20, 5, 5][v]) < 1e-4))
})

test('bridge over a valley runs straight between its ends', () => {
  const ground = new Ground(terrain((x) => 20 - 20 * Math.max(0, 1 - Math.abs(x - 100) / 50)), 10)
  // a road on a bridge from x = 50 to 150 (ground 20 m at both ends, 0 m at the middle)
  const layer = layerOf([[[50, 100], [100, 100], [150, 100]]], { zs: [[0, 60, 0]], class: [3], spans: [[1, 0, 0, 2]] })
  layer.kind = [1]
  const bases = segmentBases(layer, 0, 0.1, ground)
  assert.ok(Math.abs(bases[0] - 20) < 1e-3 && Math.abs(bases[2] - 20) < 1e-3)
  assert.ok(Math.abs(bases[1] - 20) < 1e-3, `the middle's base is ${bases[1]}, not the valley floor`)
  const data = segmentGeometry(layer, [0], 0.1, { base: () => bases, groundAt: (x, y) => ground.heightAt(x, y) })
  let top = -Infinity
  for (let v = 1; v < data.bodies.positions.length; v += 3) top = Math.max(top, data.bodies.positions[v])
  assert.ok(Math.abs(top - (20 + 6 + 1)) < 1e-3) // deck 6 m above its base, parapet 1 m
  const columns = data.piers.filter(pier => Math.abs(pier.bottom - ground.heightAt(pier.x, pier.y)) < 1e-6)
  assert.equal(columns.length, 3)
  assert.ok(data.piers.length > 3) // the heads under the deck
  for (const pier of columns) {
    const head = data.piers.find(other => other.x === pier.x && other.bottom > pier.bottom + 1)
    assert.ok(pier.height + (head?.height ?? 0) > 3) // the piers' rule: only under an underside more than 3 m up
  }
})

test('a part ending on a deck is anchored at its end, so features meeting there agree', () => {
  const ground = new Ground(terrain(valley), 20)
  const layer = layerOf([[[60, 100], [100, 100]]], { zs: [[0, 60]] })
  const bases = segmentBases(layer, 0, 0.1, ground)
  assert.ok(Math.abs(bases[1] - ground.heightAt(100, 100)) < 1e-6)
})

test('line cut at the map\'s edge inside a tunnel: the viaduct stands between the tunnel mouths', () => {
  // a hill 160 m high at x = 0 down to a valley floor of 40 m from x = 150 to 250, up to a
  // hill 290 m high at x = 400; the line runs in a tunnel to x = 100, on a viaduct to
  // x = 300, in a tunnel to the map's edge
  const hills = x => (x < 150 ? 160 - 120 * x / 150 : x <= 250 ? 40 : 40 + 250 * (x - 250) / 150)
  const ground = new Ground(terrain(hills, 5, 400), 10)
  const line = [[0, 200], [50, 200], [100, 200], [150, 200], [200, 200], [250, 200], [300, 200], [350, 200], [400, 200]]
  // tunnel edges 0-1 and 6-7, viaduct between; the mouths (vertices 2 and 6) carry 5 m
  const zs = [-200, -200, 50, 100, 100, 100, 50, -200, -200]
  const layer = layerOf([line], { zs: [zs], class: [1], spans: [[2, 0, 0, 2, 2, 0, 6, 8]] })
  layer.kind = [2]
  const bases = segmentBases(layer, 0, 0.1, ground)
  // anchors take the terrain file's surface height (change 21)
  const at = x => ground.surfaceAt(x, 200)
  assert.ok(Math.abs(bases[2] - at(100)) < 1e-6 && Math.abs(bases[6] - at(300)) < 1e-6)
  for (let v = 3; v <= 5; v++) {
    const expected = at(100) + (line[v][0] - 100) / 200 * (at(300) - at(100))
    assert.ok(Math.abs(bases[v] - expected) < 1e-6, `vertex ${v}: base ${bases[v]}, not ${expected}`)
    // the line between the hills at the edges would put it above 200 m here
    assert.ok(bases[v] < 130, 'not on the line between the hills at the edges')
  }
  // beyond the mouths the base holds the mouth's height, inside the hills
  assert.ok(Math.abs(bases[0] - at(100)) < 1e-6 && Math.abs(bases[8] - at(300)) < 1e-6)
})

test('a part all in a tunnel keeps its two ends as anchors', () => {
  const ground = new Ground(terrain(valley), 20)
  const layer = layerOf([[[20, 100], [100, 100], [180, 100]]], { zs: [[-200, -200, -200]], spans: [[2, 0, 0, 2]] })
  const bases = segmentBases(layer, 0, 0.1, ground)
  assert.ok(Math.abs(bases[0] - ground.heightAt(20, 100)) < 1e-6)
  assert.ok(Math.abs(bases[2] - ground.heightAt(180, 100)) < 1e-6)
})

test('the anchor rule on the lines the bake\'s tests read: the same anchors', () => {
  for (const line of LINES) {
    const n = line.z.length
    const edges = edgeStates({ partOffsets: [0, 1], vertexOffsets: [0, n], columns: { spans: [line.spans.flat()] } }, 0)
    assert.deepEqual(groundAnchors(n, v => line.z[v], e => edges[e].tunnel), line.anchors, line.name)
  }
})

test('Cut end on a deck: the cut end off the ground is no anchor', () => {
  const ground = new Ground(terrain(valley), 20)
  const layer = layerOf([[[60, 100], [100, 100]]], { zs: [[0, 60]] })
  layer.cutStart = [0]
  layer.cutEnd = [1] // cut at an added point, no anchor beyond stored (a file without the field)
  const bases = segmentBases(layer, 0, 0.1, ground)
  // its one anchor is its start: the deck holds that base to its cut end
  assert.ok(Math.abs(bases[1] - ground.surfaceAt(60, 100)) < 1e-6)
})

// The ground 20 m outside a valley whose floor (0 m) runs from x = 100 to 680 m, rising to
// 35 m at x = 700 m.
const valleyFloor = x => (x <= 80 ? 20 : x <= 100 ? 100 - x : x < 680 ? 0 : x <= 700 ? 1.75 * (x - 680) : 35)

test('Tile opened alone: a deck leaving its tile off the ground takes the bases of the whole line', () => {
  // the whole line, as the joined file holds it: from the ground at x = 40 m up onto a deck
  // 20 m high at x = 60 m, along the deck to x = 680 m, down to the ground at x = 700 m
  const joinedGround = new Ground(terrain(valleyFloor, 5, 800), 10)
  const whole = layerOf([[[40, 100], [60, 100], [680, 100], [700, 100]]], { zs: [[0, 200, 200, 0]], class: [3], spans: [[1, 0, 0, 3]] })
  const wholeBases = segmentBases(whole, 0, 0.1, joinedGround)
  // tile (0, 0) of 100 m alone with its terrain tile: the piece cut at the tile's east border,
  // its anchor 600 m beyond, at (700, 100) m in the cell (140, 20) of 5 m
  const tile = terrain(valleyFloor, 5, 100)
  tile.header.anchor_cells = [140, 20]
  tile.header.anchor_heights = [[140, 20], [141, 20], [140, 21], [141, 21]].map(([i, j]) => Math.round(valleyFloor(i * 5, j * 5) * 10))
  const alone = new Ground(tile, 10)
  const piece = layerOf([[[40, 100], [60, 100], [100, 100]]], { zs: [[0, 200, 200]], class: [3], spans: [[1, 0, 0, 2]] })
  Object.assign(piece, { cutStart: [0], cutEnd: [1], anchorStart: [null], anchorEnd: [[60000, 6000, 0]] })
  const bases = segmentBases(piece, 0, 0.1, alone)
  assert.ok(Math.abs(bases[0] - wholeBases[0]) < 0.01 && Math.abs(bases[1] - wholeBases[1]) < 0.01)
  // the whole line at the cut point, 60 m along it: between its anchors at 0 and 660 m
  const atCut = wholeBases[0] + (60 / 660) * (wholeBases[3] - wholeBases[0])
  assert.ok(Math.abs(bases[2] - atCut) < 0.01, `base at the cut ${bases[2]}, not ${atCut}`)
  assert.ok(bases[2] > 20, 'the deck does not dip toward the valley at the border')
  // without the anchor beyond, the piece would hold its start's height to the cut
  const unanchored = segmentBases({ ...piece, anchorEnd: [null] }, 0, 0.1, alone)
  assert.ok(Math.abs(unanchored[2] - wholeBases[0]) < 1e-6)
})

test('Anchor where no terrain is baked: four points of source -1 count as no anchor beyond', () => {
  // the piece of the test above, its anchor beyond in a tile whose terrain is not baked: its
  // four points of source -1 at height 0
  const tile = terrain(valleyFloor, 5, 100)
  Object.assign(tile.header, { anchor_cells: [140, 20], anchor_heights: [0, 0, 0, 0], anchor_sources: [-1, -1, -1, -1] })
  const alone = new Ground(tile, 10)
  assert.equal(alone.anchorHeight(7000, 1000, 0.1), null)
  const piece = layerOf([[[40, 100], [60, 100], [100, 100]]], { zs: [[0, 200, 200]], class: [3], spans: [[1, 0, 0, 2]] })
  Object.assign(piece, { cutStart: [0], cutEnd: [1], anchorStart: [null], anchorEnd: [[60000, 6000, 0]] })
  const bases = segmentBases(piece, 0, 0.1, alone)
  // the base of the mark of no anchor beyond: the start's height held to the cut, not 0
  const marked = segmentBases({ ...piece, anchorEnd: [[-1, 0, 0]] }, 0, 0.1, alone)
  assert.deepEqual(Array.from(bases), Array.from(marked))
  assert.ok(Math.abs(bases[2] - alone.surfaceAt(40, 100)) < 1e-6)
  // points the provider has no data for (source 0) are heights of 0, as on the grid: the
  // anchor counts, bilinear as before
  tile.header.anchor_heights = [350, 0, 0, 0]
  tile.header.anchor_sources = [1, 0, 0, 0]
  assert.ok(Math.abs(new Ground(tile, 10).anchorHeight(7000, 1000, 0.1) - 35) < 1e-9)
  tile.header.anchor_heights = [0, 0, 0, 0]
  tile.header.anchor_sources = [0, 0, 0, 0]
  assert.equal(new Ground(tile, 10).anchorHeight(7000, 1000, 0.1), 0)
})

test('Tunnel piece opened alone: a listed row is anchored at its own end and the anchor beyond', () => {
  // a rail line in a tunnel all the way, under ground rising 5 cm per metre east, from its own
  // start at x = 20 m to its own end at x = 300 m; the piece in tile (0, 0) of 100 m ends at
  // its cut at x = 100 m, the anchor beyond it the line's last vertex, 200 m beyond
  const slope = x => 10 + 0.05 * x
  const joinedGround = new Ground(terrain(slope, 5, 400), 10)
  const whole = layerOf([[[20, 100], [100, 100], [300, 100]]], { zs: [[-80, -80, -80]], class: [3], spans: [[2, 0, 0, 2]] })
  const wholeBases = segmentBases(whole, 0, 0.1, joinedGround)
  // the whole line has no anchor: its first and last vertex are
  assert.ok(Math.abs(wholeBases[0] - slope(20)) < 1e-6 && Math.abs(wholeBases[2] - slope(300)) < 1e-6)
  const tile = terrain(slope, 5, 100)
  tile.header.anchor_cells = [60, 20]
  tile.header.anchor_heights = [[60, 20], [61, 20], [60, 21], [61, 21]].map(([i, j]) => Math.round(slope(i * 5) * 10))
  const alone = new Ground(tile, 10)
  const piece = layerOf([[[20, 100], [100, 100]]], { zs: [[-80, -80]], class: [3], spans: [[2, 0, 0, 1]] })
  Object.assign(piece, { cutStart: [0], cutEnd: [1], anchorStart: [null], anchorEnd: [[20000, 2000, 0]], anchorless: [true] })
  const bases = segmentBases(piece, 0, 0.1, alone)
  assert.ok(Math.abs(bases[0] - wholeBases[0]) < 0.01, `base at the own end ${bases[0]}`)
  assert.ok(Math.abs(bases[1] - wholeBases[1]) < 0.01, `base at the cut ${bases[1]}, not ${wholeBases[1]}`)
  // not listed, the piece would hold the height of its one anchor beyond, its own end in the
  // tunnel being none
  const unlisted = segmentBases({ ...piece, anchorless: [false] }, 0, 0.1, alone)
  assert.ok(Math.abs(unlisted[0] - slope(300)) < 0.01)
})

test('Anchor in a loaded neighbour: its height from the four stored points is the neighbour\'s surface height', () => {
  const tiles = tilesOf(hill)
  const west = tiles.find(t => t.i === 0 && t.j === 0).terrain
  const east = tiles.find(t => t.i === 1 && t.j === 0).terrain
  // an anchor at (137.3, 42.1) m in tile (1, 0), cell (27, 8) of 5 m, in units of 0.1 m
  const point = [1373, 421]
  const cell = [Math.floor(point[0] / 50), Math.floor(point[1] / 50)]
  const [ei, ej] = east.header.first_point
  const at = (i, j) => east.heights[(j - ej) * east.pointsX + (i - ei)]
  west.header.anchor_cells = cell
  west.header.anchor_heights = [[0, 0], [1, 0], [0, 1], [1, 1]].map(([di, dj]) => at(cell[0] + di, cell[1] + dj))
  const loaded = new Ground(mergeTerrainTiles(tiles, 100), 20)
  const truth = loaded.surfaceAt(137.3, 42.1)
  assert.ok(Math.abs(new Ground(west, 20).anchorHeight(point[0], point[1], 0.1) - truth) < 1e-3)
  // the anchor points travel with the merged tiles, and a moved scene origin changes nothing
  assert.ok(Math.abs(loaded.anchorHeight(point[0], point[1], 0.1) - truth) < 1e-3)
  const moved = new Ground(west, 20, [50, 30])
  assert.ok(Math.abs(moved.anchorHeight(point[0] - 500, point[1] - 300, 0.1) - truth) < 1e-3)
  // a cell the terrain holds no points for: the drawn file's own surface
  assert.equal(loaded.anchorHeight(500, 500, 0.1), loaded.surfaceAt(50, 50))
})

test('shade: level ground keeps its colour, slopes away from the sun are darker', () => {
  const level = new Ground(terrain(() => 10), 20)
  assert.ok(Math.abs(level.shadeAt(100, 100) - 1) < 1e-9)
  // ground facing the south-west sun (rising to the north-east) is lighter, facing away darker
  const towards = new Ground(terrain((x, y) => 0.5 * x + 0.5 * y), 20)
  const away = new Ground(terrain((x, y) => 200 - 0.5 * x - 0.5 * y), 20)
  assert.ok(towards.shadeAt(100, 100) > 1)
  assert.ok(away.shadeAt(100, 100) < 1)
  const out = cutToGround(packed([[[90, 90], [110, 90], [100, 110]]]), away)
  assert.ok(out.colours[0] < 10 && out.colours[2] < 30)
  const mesh = level.mesh([100, 150, 200])
  assert.deepEqual([...mesh.colours.slice(0, 3)], [100, 150, 200])
})

// Roads level across on terrain (change 21)

const levelOption = ground => ({ line: (xs, ys, half) => levelLine(xs, ys, ground, half), groundAt: (x, y) => ground.heightAt(x, y), face: LEVEL.face, faceColour: FACE_COLOUR })

test('surface height: the file\'s heights at its points, a plane\'s height anywhere on a plane', () => {
  const valleyGround = new Ground(terrain(valley), 20)
  for (const [x, y] of [[105, 40], [0, 0], [195, 200], [130, 65]]) {
    assert.ok(Math.abs(valleyGround.surfaceAt(x, y) - valley(x)) < 1e-9)
  }
  const plane = new Ground(terrain((x, y) => 3 + 0.2 * x - 0.1 * y), 20)
  for (const [x, y] of [[13, 77], [199.9, 0.1], [55.5, 155.5]]) {
    assert.ok(Math.abs(plane.surfaceAt(x, y) - (3 + 0.2 * x - 0.1 * y)) < 1e-6)
  }
})

test('road over a hump: points only where the ground bends, the line within 0.1 m of it', () => {
  const hump = (x) => 3 * Math.max(0, 1 - ((x - 150) / 20) ** 2) // 3 m high, 40 m long
  const ground = new Ground(terrain(hump), 20)
  const line = levelLine([0, 200], [100, 100], ground, 5)
  assert.ok(line.xs.length > 4 && line.xs.length < 200 / LEVEL.spacing)
  // the level way to the hump gets none
  assert.ok(line.xs[1] >= 100, `first at ${line.xs[1]}`)
  for (let i = 0; i < line.xs.length - 1; i++) {
    for (let x = line.xs[i]; x < line.xs[i + 1]; x += LEVEL.spacing) {
      const u = (x - line.xs[i]) / (line.xs[i + 1] - line.xs[i])
      for (const height of ['surfaceAt', 'heightAt']) {
        const at = k => ground[height](line.xs[k], 100)
        assert.ok(Math.abs(at(i) + u * (at(i + 1) - at(i)) - ground[height](x, 100)) <= LEVEL.bend + 1e-9, `${height} at x = ${x}`)
      }
      // and the pull covers what the ground rises over the road between two points
      const h = line.hs[i] + u * (line.hs[i + 1] - line.hs[i])
      assert.ok(Math.min(line.pulls[i], line.pulls[i + 1]) >= ground.heightAt(x, 100) - h + LEVEL.margin - 1e-9)
    }
  }
  assert.deepEqual(line.vertexAt, [0, line.xs.length - 1])
})

test('road on level ground keeps its own vertices', () => {
  const ground = new Ground(terrain(() => 7), 20)
  const line = levelLine([10, 60, 150], [20, 80, 80], ground, 5)
  assert.deepEqual(line.xs, [10, 60, 150])
  assert.deepEqual(line.vertexAt, [0, 1, 2])
  for (const h of line.hs) assert.ok(Math.abs(h - 7) < 1e-9)
  for (const p of line.pulls) assert.ok(Math.abs(p - LEVEL.margin) < 1e-9)
})

test('every pull is at least the drawn ground\'s rise over the road across its section plus the margin', () => {
  const ground = new Ground(terrain((x, y) => 0.5 * y + 2 * Math.sin(x / 9)), 20) // a hillside rising north
  const half = 5
  const line = levelLine([0, 200], [100, 100], ground, half)
  for (let i = 0; i < line.xs.length; i++) {
    const rise = Math.max(0, ...[-half, 0, half].map(o => ground.heightAt(line.xs[i], 100 + o) - line.hs[i]))
    assert.ok(line.pulls[i] >= rise + LEVEL.margin - 1e-9, `point ${i}: pull ${line.pulls[i]}, rise ${rise}`)
  }
  assert.ok(Math.max(...line.pulls) > 2) // the north edge lies about 2.5 m below the hillside
})

test('road along a slope: both edges of its ribbon at the surface height under its centre line', () => {
  const ground = new Ground(terrain((x, y) => 0.5 * y), 20) // rises 50 % to the north
  const layer = layerOf([[[20, 100], [180, 100]]], { class: [5] }) // tertiary, 10 m wide
  const data = segmentGeometry(layer, [0], 0.1, { level: levelOption(ground) })
  assert.equal(data.ground.triangles, 0)
  assert.ok(data.level.triangles >= 2)
  assert.equal(data.level.pulls.length, data.level.positions.length / 3)
  // the ribbon's vertices come first, left and right in pairs
  for (let v = 0; v < 4; v += 2) {
    const left = data.level.positions[3 * v + 1]
    const right = data.level.positions[3 * (v + 1) + 1]
    assert.ok(Math.abs(left - right) < 1e-4, 'level across, not 5 m apart')
    assert.ok(Math.abs(left - ground.surfaceAt(data.level.positions[3 * v], 100)) < 1e-4)
  }
})

test('road on an embankment: a face reaches from its downhill edge down to the ground', () => {
  // level at y >= 100, 2 m lower from y = 95 south; the drawn ground at the file's spacing
  const ground = new Ground(terrain((x, y) => (y >= 100 ? 0 : -2 * Math.min(1, (100 - y) / 5))), 5)
  const layer = layerOf([[[20, 100], [180, 100]]], { class: [5] })
  const data = segmentGeometry(layer, [0], 0.1, { level: levelOption(ground) })
  assert.ok(data.counts.faces > 0)
  const faceTops = []
  const faceBottoms = []
  const ribbonVertices = 2 * 2 // the line keeps its two vertices on this ground
  for (let v = ribbonVertices; v < data.level.positions.length / 3; v++) {
    const up = data.level.positions[3 * v + 1]
    const north = -data.level.positions[3 * v + 2]
    assert.ok(Math.abs(north - 95) < 1e-4, 'faces only along the south edge')
    if (Math.abs(up) < 1e-4) faceTops.push(v)
    else if (Math.abs(up + 2) < 1e-4) faceBottoms.push(v)
  }
  assert.ok(faceTops.length && faceBottoms.length)
  assert.deepEqual([...data.level.colours.slice(3 * ribbonVertices, 3 * ribbonVertices + 3)], FACE_COLOUR)
})

test('without terrain the ribbons are flat in their buffer, with no level buffer', () => {
  const layer = layerOf([[[20, 100], [180, 100]]], { class: [5] })
  const data = segmentGeometry(layer, [0], 0.1)
  assert.equal(data.level.triangles, 0)
  assert.equal(data.ground.triangles, 2)
  assert.equal(data.ground.pulls, undefined)
  for (let v = 1; v < data.ground.positions.length; v += 3) assert.equal(data.ground.positions[v], 0)
})

test('bridge end on a level road: the deck\'s base equals the road\'s height there', () => {
  const ground = new Ground(terrain((x, y) => 10 * Math.sin(x / 13) + 0.3 * y), 20)
  // on the ground from x = 20 to 50, a bridge to 100, the ground again to 140; x = 50 lies
  // between two points of the drawn ground, where it differs from the surface
  const layer = layerOf([[[20, 100], [50, 100], [100, 100], [140, 100]]], { zs: [[0, 0, 60, 0]], class: [3], spans: [[1, 0, 1, 3]] })
  const bases = segmentBases(layer, 0, 0.1, ground)
  const road = levelLine([20, 50], [100, 100], ground, 7)
  assert.ok(Math.abs(bases[1] - road.hs[road.hs.length - 1]) < 1e-9)
  assert.ok(Math.abs(bases[1] - ground.heightAt(50, 100)) > 0.01, 'the drawn ground differs here, so the test means something')
})

test('Terrain under a moved origin', () => {
  // a scene origin of (1 000, 2 000) m: the ground moves by it, and a height asked for at
  // a scene point is the height of the system point it stands for
  const plane = (x, y) => 3 + 0.2 * x - 0.1 * y
  const at = new Ground(terrain(plane), 20)
  const moved = new Ground(terrain(plane), 20, [1000, 2000])
  for (const [x, y] of [[10, 20], [55, 140], [190, 5]]) {
    assert.ok(Math.abs(moved.heightAt(x - 1000, y - 2000) - at.heightAt(x, y)) < 1e-9)
  }
  const a = at.mesh().positions
  const b = moved.mesh().positions
  for (let k = 0; k < a.length; k += 3) {
    assert.ok(Math.abs(b[k] - (a[k] - 1000)) < 1e-3 && Math.abs(b[k + 1] - a[k + 1]) < 1e-6 && Math.abs(b[k + 2] - (a[k + 2] + 2000)) < 1e-3)
  }
})

// ------------------------------------------------------------- terrain tiles of a set

// The terrain tiles of a 2 x 2 set of 100 m tiles at 5 m from one height function: each the
// closed square of its tile, so that neighbours share their border points; and the same
// ground as one grid (the joined file), for comparison.
function tilesOf (fn, size = 100, cell = 5, tiles = [[0, 0], [1, 0], [0, 1], [1, 1]]) {
  return tiles.map(([i, j]) => {
    const k = size / cell
    const t = terrain(fn, cell, size, i * k, j * k)
    t.header.sources = [{ key: 'fine' }]
    t.sources = new Uint8Array(t.heights.length).fill(1)
    return { i, j, terrain: t }
  })
}

const hill = (x, y) => 30 * Math.exp(-((x - 95) ** 2 + (y - 110) ** 2) / 3000) + 0.05 * x

test('No crack at a tile edge: neighbouring meshes share their border nodes bit for bit', () => {
  const ground = new Ground(mergeTerrainTiles(tilesOf(hill), 100), 20, [0, 0])
  const ranges = ground.tileRanges()
  assert.equal(ranges.length, 4)
  const meshes = new Map(ranges.map(r => [`${r.i},${r.j}`, ground.mesh(undefined, r)]))
  const west = meshes.get('0,0')
  const east = meshes.get('1,0')
  const n = 6 // 100 m / 20 m + 1 nodes a side
  for (let row = 0; row < n; row++) {
    const a = 3 * (row * n + n - 1)
    const b = 3 * (row * n)
    for (let c = 0; c < 3; c++) assert.equal(west.positions[a + c], east.positions[b + c])
    for (let c = 0; c < 3; c++) assert.equal(west.colours[a + c], east.colours[b + c])
  }
})

test('Shade across a tile edge: as the joined grid gives it, from either tile', () => {
  const merged = new Ground(mergeTerrainTiles(tilesOf(hill), 100), 20)
  const joined = new Ground(terrain(hill, 5, 200), 20)
  for (const [x, y] of [[100, 37], [100, 140], [60, 100], [100, 100], [180, 100]]) {
    assert.equal(merged.shadeAt(x, y), joined.shadeAt(x, y))
    assert.equal(merged.heightAt(x, y), joined.heightAt(x, y))
    assert.equal(merged.surfaceAt(x, y), joined.surfaceAt(x, y))
  }
  const a = merged.mesh().positions
  const b = joined.mesh().positions
  assert.deepEqual(a, b)
})

test('Flat layer past its tile: its part in the neighbour lies on the neighbour\'s ground', () => {
  const merged = new Ground(mergeTerrainTiles(tilesOf(hill), 100), 20)
  // a triangle of tile (0, 0) reaching 3 m into tile (1, 0)
  const out = cutToGround(packed([[[90, 40], [103, 40], [90, 55]]]), merged)
  for (let v = 0; v < out.positions.length; v += 3) {
    const x = out.positions[v]
    const y = -out.positions[v + 2]
    assert.ok(Math.abs(out.positions[v + 1] - merged.heightAt(x, y)) < 1e-4)
  }
  assert.ok([...out.positions].some((p, v) => v % 3 === 0 && p > 100), 'a part lies in the neighbour')
})

test('Building reaching downhill into the next tile: it stands at the lowest ground under it', () => {
  // ground 3 m lower east of x = 100 than anywhere west of it under the building
  const step = (x) => (x > 100 ? 7 : 10)
  const merged = new Ground(mergeTerrainTiles(tilesOf(step), 100), 5)
  const layer = layerOf([[[60, 20], [120, 20], [120, 40], [60, 40]]], { height_dm: [100] })
  const { bases } = buildingStands(layer, 0.1, merged)
  assert.ok(Math.abs(bases[0] - 7) < 1e-4, `base ${bases[0]}`)
})

test('Neighbours that disagree: the shared border is checked', () => {
  const tiles = tilesOf(hill)
  assert.equal(terrainBorderProblem(tiles), null)
  const east = tiles.find(t => t.i === 1 && t.j === 0)
  east.terrain.heights[5 * east.terrain.pointsX] += 1 // its west column, sixth row
  assert.match(terrainBorderProblem(tiles), /\(0, 0\) and \(1, 0\) disagree/)
})

test('Deck across a tile edge: its base at the cut point lies between its two ends', () => {
  // the line as change 27 joins its two pieces: one part over two tiles' ground
  const valleyAcross = (x) => 20 - 20 * Math.max(0, 1 - Math.abs(x - 100) / 50)
  const merged = new Ground(mergeTerrainTiles(tilesOf(valleyAcross), 100), 10)
  const joined = new Ground(terrain(valleyAcross, 5, 200), 10)
  const layer = layerOf([[[50, 100], [100, 100], [150, 100]]], { zs: [[0, 60, 0]], class: [3], spans: [[1, 0, 0, 2]] })
  layer.kind = [1]
  const fromTiles = segmentBases(layer, 0, 0.1, merged)
  const fromJoined = segmentBases(layer, 0, 0.1, joined)
  assert.deepEqual([...fromTiles], [...fromJoined])
  assert.ok(Math.abs(fromTiles[1] - 20) < 1e-3, 'the deck does not dip toward the valley at the border')
})

test('Road level across a tile edge: the same heights and pulls as on the joined grid', () => {
  const merged = new Ground(mergeTerrainTiles(tilesOf(hill), 100), 20)
  const joined = new Ground(terrain(hill, 5, 200), 20)
  const a = levelLine([20, 100, 180], [60, 70, 120], merged, 5)
  const b = levelLine([20, 100, 180], [60, 70, 120], joined, 5)
  assert.deepEqual(a, b)
})

test('a loaded window with a tile missing: the ground there continues its nearest tile', () => {
  const tiles = tilesOf(hill).filter(t => !(t.i === 1 && t.j === 1))
  const merged = mergeTerrainTiles(tiles, 100)
  assert.equal(merged.pointsX, 41)
  // the missing tile's points take the nearest loaded tile's nearest point: no source
  const at = (x, y) => merged.heights[y * merged.pointsX + x]
  assert.equal(at(40, 40), at(40, 20)) // the north-east corner: from tile (1, 0)'s north edge
  assert.equal(merged.sources[40 * merged.pointsX + 40], 0)
})

test('a flat layer cut in pieces takes the shade of the whole: the ground\'s own, affine in each triangle', () => {
  const ground = new Ground(terrain(hill, 5, 200), 20)
  // one square of ground as one triangle pair, and the same square in four pieces
  const whole = cutToGround(packed([[[40, 40], [100, 40], [100, 100]], [[40, 40], [100, 100], [40, 100]]]), ground)
  const pieces = cutToGround(packed([
    [[40, 40], [70, 40], [70, 70]], [[40, 40], [70, 70], [40, 70]],
    [[70, 40], [100, 40], [100, 70]], [[70, 40], [100, 70], [70, 70]],
    [[40, 70], [70, 70], [70, 100]], [[40, 70], [70, 100], [40, 100]],
    [[70, 70], [100, 70], [100, 100]], [[70, 70], [100, 100], [70, 100]]
  ]), ground)
  // the colour at a point is the same from either cut, up to the rounding of each vertex
  const colourAt = (out, x, y) => {
    for (let t = 0; t < out.index.length / 3; t++) {
      const v = [0, 1, 2].map(k => out.index[3 * t + k])
      const p = v.map(i => [out.positions[3 * i], -out.positions[3 * i + 2]])
      const d = (p[1][1] - p[2][1]) * (p[0][0] - p[2][0]) + (p[2][0] - p[1][0]) * (p[0][1] - p[2][1])
      const a = ((p[1][1] - p[2][1]) * (x - p[2][0]) + (p[2][0] - p[1][0]) * (y - p[2][1])) / d
      const b = ((p[2][1] - p[0][1]) * (x - p[2][0]) + (p[0][0] - p[2][0]) * (y - p[2][1])) / d
      const c = 1 - a - b
      if (a >= -1e-9 && b >= -1e-9 && c >= -1e-9) return a * out.colours[3 * v[0]] + b * out.colours[3 * v[1]] + c * out.colours[3 * v[2]]
    }
    return null
  }
  for (const [x, y] of [[50, 50], [65, 83], [91, 47], [77, 77]]) {
    assert.ok(Math.abs(colourAt(whole, x, y) - colourAt(pieces, x, y)) <= 1, `${x}, ${y}`)
  }
  // at a node of the ground the shade is the node's own
  assert.equal(ground.meshShadeAt(60, 60), ground.shadeAt(60, 60))
})

test('the corners of an end lie as high as told and lean back over fifteen metres a metre, a street too short for that keeps its height', () => {
  const flat = new Ground({ header: { cell_m: 5, height_unit_m: 0.1, first_point: [0, 0] }, heights: Int32Array.from({ length: 41 * 41 }, (_, i) => (i % 41 < 1 ? [0, 10][Math.floor(i / 41) % 2] : 0)), pointsX: 41, pointsY: 41 }, 5)
  // places on the west side: every other row is a metre high
  const rests = [{ at: [20, 100], whole: false, sides: [[0, 105], [0, 100]] }, null]
  const line = levelLine([20, 100], [100, 100], flat, 4, rests)
  assert.ok(Math.abs(line.left[0] - 1) < 1e-6 && Math.abs(line.right[0]) < 1e-6)
  const at = line.xs.findIndex(x => x >= 20 + LEVEL.leanFor)
  for (const list of [line.left, line.right]) for (const h of list.slice(at)) assert.equal(h, 0)
  // four metres of room for a metre
  assert.equal(levelLine([20, 29], [100, 100], flat, 4, rests).left, undefined)
  // under the other for ten metres it has its height up to there, by a point of its own
  const under = levelLine([20, 100], [100, 100], flat, 4, [{ ...rests[0], hold: 10 }, null])
  const out = under.xs.indexOf(30)
  assert.ok(out > 0 && Math.abs(under.left[out] - 1) < 1e-6 && Math.abs(under.left[0] - 1) < 1e-6)
})
