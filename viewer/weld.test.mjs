import { test } from 'node:test'
import assert from 'node:assert/strict'
import { weld } from './weld.js'

const corners = ({ positions, colours, index }) => [...index].map(v => [...positions.subarray(3 * v, 3 * v + 3), ...colours.subarray(3 * v, 3 * v + 3)].join())

test('points of one place and colour become one, and every triangle keeps its corners', () => {
  const [positions, colours, index] = [[], [], []]
  let seed = 7
  const next = n => (seed = Math.imul(seed, 1103515245) + 12345 >>> 0) % n
  for (let v = 0; v < 3000; v++) {
    positions.push(next(9) / 3, next(3) / 7, -next(9) / 3)
    colours.push(next(2), next(3), 0)
    index.push(v)
  }
  const mesh = () => ({ positions: Float32Array.from(positions), colours: Uint8Array.from(colours), index: Uint32Array.from(index), cls: 'kept' })
  const out = weld(mesh())
  assert.deepEqual(corners(out), corners(mesh()))
  const left = out.positions.length / 3
  assert.equal(left, new Set(corners(mesh())).size)
  assert.equal(out.colours.length, 3 * left)
  assert.equal(out.cls, 'kept')
})

test('a mesh with no point twice, or none, is given back as it is', () => {
  const mesh = { positions: Float32Array.of(0, 0, 0, 1, 0, 0, 0, 0, 1), colours: new Uint8Array(9), index: Uint32Array.of(0, 1, 2) }
  assert.equal(weld(mesh), mesh)
  const empty = { positions: new Float32Array(0), colours: new Uint8Array(0), index: new Uint32Array(0) }
  assert.equal(weld(empty), empty)
})
