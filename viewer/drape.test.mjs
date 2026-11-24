// Tests of viewer/drape.js: node --test "viewer/**/*.test.mjs"
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Ground, cutToGround, liftToGround, buildingBases, segmentBases } from './drape.js'
import { segmentGeometry } from './segments.js'
import { buildingGeometry } from './mesh.js'

// A terrain grid from a height function of x, y in metres, at a spacing, in 0.1 m units.
function terrain (fn, cell = 5, size = 200) {
  const pointsX = size / cell + 1
  const pointsY = size / cell + 1
  const heights = new Int32Array(pointsX * pointsY)
  for (let j = 0; j < pointsY; j++) for (let i = 0; i < pointsX; i++) heights[j * pointsX + i] = Math.round(fn(i * cell, j * cell) * 10)
  return { header: { cell_m: cell, height_unit_m: 0.1 }, pointsX, pointsY, heights }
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
  const bases = buildingBases(layer, 0.1, ground)
  assert.ok(Math.abs(bases[0] - 5) < 1e-4) // ground at x = 110 is 5 m, at x = 130 15 m
  const mesh = buildingGeometry(layer, [0], 0.1, 'default', bases)
  const ups = []
  for (let v = 1; v < mesh.positions.length; v += 3) ups.push(mesh.positions[v])
  assert.ok(Math.abs(Math.min(...ups) - 5) < 1e-4)
  assert.ok(Math.abs(Math.max(...ups) - 15) < 1e-4)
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
  assert.equal(data.piers.length, 3)
  for (const pier of data.piers) {
    assert.ok(Math.abs(pier.bottom - ground.heightAt(pier.x, pier.y)) < 1e-6)
    assert.ok(pier.height > 3) // the piers' rule: only under an underside more than 3 m up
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
  const at = x => ground.heightAt(x, 200)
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
