import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { ShapeUtils, Vector2 } from './vendor/three/three.module.js'
import { trianglesOf } from './triangles.js'
import { TREE_BOX, treeTemplate } from './prepare.js'

const read = file => readFileSync(new URL(file, import.meta.url), 'utf8')

test('the triangulation is the part of three.js it was taken from, word for word', () => {
  assert.ok(read('vendor/three/three.core.js').includes(read('vendor/three/earcut.js').replace(/\nexport \{ earcut \}\n$/, '')))
})

test('a polygon is divided as three.js divides it', () => {
  // stars of many corners with holes, closed and open rings, always the same ones
  let seed = 7
  const random = () => (seed = seed * 48271 % 2147483647) / 2147483647
  const star = (x, y, r, n, closed) => {
    const ring = Array.from({ length: n }, (_, k) => {
      const far = r * (0.4 + 0.6 * random())
      return { x: x + far * Math.cos(2 * Math.PI * k / n), y: y + far * Math.sin(2 * Math.PI * k / n) }
    })
    return closed ? [...ring, { ...ring[0] }] : ring
  }
  for (let k = 0; k < 200; k++) {
    const contour = star(0, 0, 100, 3 + Math.floor(120 * random()), k % 2)
    const holes = Array.from({ length: k % 4 }, (_, h) => star(30 * Math.cos(2 * h), 30 * Math.sin(2 * h), 8, 3 + Math.floor(9 * random()), k % 3 === 0).reverse())
    const vectors = ring => ring.map(p => new Vector2(p.x, p.y))
    const [own, theirs] = [[contour, ...holes].map(ring => [...ring]), [contour, ...holes].map(vectors)]
    assert.deepEqual(trianglesOf(own[0], own.slice(1)), ShapeUtils.triangulateShape(theirs[0], theirs.slice(1)).flat())
    assert.deepEqual(own.map(ring => ring.length), theirs.map(ring => ring.length))
  }
})

test('the box of the template tree is the one it is placed by', () => {
  const tree = treeTemplate()
  tree.computeBoundingBox()
  assert.deepEqual(TREE_BOX, [...tree.boundingBox.min.toArray(), ...tree.boundingBox.max.toArray()])
})
