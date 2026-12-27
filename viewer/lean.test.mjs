import test from 'node:test'
import assert from 'node:assert/strict'
import { THREE } from './three-of-page.js'
import { Ground } from './drape.js'
import { inUse, still } from './lean.js'

// a flat country of 400 by 400 squares, every third of them cut into finer ones
function ground () {
  const side = 401
  const surface = new Ground({
    header: { cell_m: 20, height_unit_m: 0.1, first_point: [0, 0], anchor_cells: [], anchor_heights: [], anchor_sources: [] },
    heights: Int32Array.from({ length: side * side }, (_, k) => k % 97), sources: new Uint8Array(side * side), pointsX: side, pointsY: side
  }, 20)
  const at = new Int32Array((side - 1) ** 2).fill(-1)
  let n = 0
  for (let k = 0; k < at.length; k += 3) at[k] = 9 * n++
  surface.fine = { parts: 2, at, h: Float32Array.from({ length: 9 * n }, (_, k) => k % 89) }
  return surface.mesh()
}
const stretchesOf = index => still(new THREE.BufferAttribute(index.slice(), 1), true).stretches.length
const cornersOf = ({ index, positions, colours }) => {
  const out = new Float32Array(6 * index.length)
  index.forEach((p, i) => { for (let c = 0; c < 3; c++) { out[6 * i + c] = positions[3 * p + c]; out[6 * i + 3 + c] = colours[3 * p + c] } })
  return out
}

test('a ground with finer squares is drawn in a few stretches, and every triangle is what it was', () => {
  const mesh = ground()
  const points = mesh.positions.length / 3
  const before = cornersOf(mesh)
  assert.ok(stretchesOf(mesh.index) > 10000) // points in the order they were made
  const after = inUse(mesh)
  // no more than twice as many as there must be
  assert.ok(stretchesOf(after.index) <= 2 * Math.ceil(points / 65534), String(stretchesOf(after.index)))
  assert.ok(after.positions.length / 3 < 1.05 * points)
  assert.deepEqual(cornersOf(after), before)
})
