import test from 'node:test'
import assert from 'node:assert/strict'
import { Skyline, nearPlane } from './skyline.js'

const near = (a, b, by = 1e-3) => assert.ok(Math.abs(a - b) <= by, `${a} is not ${b}`)

test('the nearest thing is the ground, or what stands beside the eye', () => {
  const skyline = new Skyline([0, 0, 1000, 1000])
  skyline.ground({ x0: 0, y0: 0, nx: 11, ny: 11, step: 100, h: new Float32Array(121).fill(5) })
  near(skyline.nearest({ x: 500, y: 105, z: -500 }), 100)
  // a tower whose nearest square begins at 600 m
  skyline.raise(610, -510, 615, -505, 300)
  near(skyline.nearest({ x: 550, y: 105, z: -510 }), 50)
  // over it, and within its square
  near(skyline.nearest({ x: 610, y: 340, z: -510 }), 40)
  assert.equal(skyline.nearest({ x: 612, y: 200, z: -508 }), 0)
  // from beside the map
  near(skyline.nearest({ x: -300, y: 4, z: -500 }), 300)
})

test('what is told is never more than the distance and at least nine tenths of it', () => {
  const skyline = new Skyline([-2000, -2000, 2000, 2000])
  let seed = 7
  const chance = () => (seed = Math.imul(seed, 48271) >>> 1) / 2 ** 31
  const boxes = Array.from({ length: 300 }, () => {
    const [x, z] = [-2000 + 3900 * chance(), -2000 + 3900 * chance()]
    return [x, z, x + 60 * chance(), z + 60 * chance(), 200 * chance()]
  })
  for (const box of boxes) skyline.raise(...box)
  const { cell } = skyline
  for (let k = 0; k < 50; k++) {
    const eye = { x: -2500 + 5000 * chance(), y: 600 * chance(), z: -2500 + 5000 * chance() }
    const down = v => Math.floor(v / cell) * cell
    const real = Math.min(...boxes.map(([x0, z0, x1, z1, top]) => Math.hypot(Math.max(down(x0) - eye.x, 0, eye.x - down(x1) - cell), Math.max(eye.y - top, 0), Math.max(down(z0) - eye.z, 0, eye.z - down(z1) - cell))))
    const told = skyline.nearest(eye)
    assert.ok(told <= real + 1e-3 && told >= 0.9 * real - 1e-3, `${told} for ${real}`)
  }
})

test('parts laid together are the whole; trees stand on the ground that is there', () => {
  const [whole, part] = [new Skyline([0, 0, 400, 400]), new Skyline([100, 100, 200, 200], 20)]
  whole.raise(0, -400, 400, 0, 10)
  part.raise(110, -120, 111, -119, 60)
  whole.add(part)
  near(whole.nearest({ x: 110, y: 100, z: -120 }), 40)
  const joined = Skyline.of(Skyline.join([part, new Skyline([300, 300, 310, 310], 20)]))
  assert.deepEqual([joined.i0, joined.j0, joined.w, joined.h], [5, -16, 11, 12])
  near(joined.nearest({ x: 110, y: 100, z: -120 }), 40)
  assert.equal(Skyline.join([]), null)
  whole.raise(300, -100, 310, -90, 28, whole.highs.slice())
  near(whole.nearest({ x: 305, y: 48, z: -95 }), 10)
})

test('a large map has wider squares', () => {
  assert.equal(Skyline.cellOf([0, 0, 10000, 10000]), 20)
  assert.equal(Skyline.cellOf([0, 0, 100000, 100000]), 160)
})

test('the near plane stays before the nearest thing, never under a metre and never too far out', () => {
  const skyline = new Skyline([0, 0, 1000, 1000])
  skyline.raise(0, -1000, 1000, 0, 0)
  const plane = (y, distance, corner) => nearPlane(skyline, { x: 500, y, z: -500 }, distance, corner)
  near(plane(100, 10000, 0), 95)
  assert.ok(plane(100, 10000, 0.8) < 100 / Math.hypot(1, 0.8))
  assert.equal(plane(-5, 10000, 0.8), 1)
  assert.equal(plane(5000, 1600, 0.8), 100)
  // where all is far enough off it is told so at once, and never too far
  assert.ok(skyline.nearest({ x: 500, y: 5000, z: -500 }, 100) >= 100)
})
