// The triangles of a polygon, as three.js `ShapeUtils.triangulateShape` gives them, without three.js.
import { earcut } from './vendor/three/earcut.js'

const same = (a, b) => a.x === b.x && a.y === b.y

/** `contour` and each of `holes` is a list of points { x, y }, of which a last one that lies on the first is
 * taken away. Three numbers a triangle, of the points of the contour and then of the holes, in one list. */
export function trianglesOf (contour, holes) {
  const numbers = []
  const begins = []
  let count = 0
  for (const ring of [contour, ...holes]) {
    if (ring !== contour) begins.push(count)
    if (ring.length > 2 && same(ring[ring.length - 1], ring[0])) ring.pop()
    for (const { x, y } of ring) numbers.push(x, y)
    count += ring.length
  }
  return earcut(numbers, begins)
}
