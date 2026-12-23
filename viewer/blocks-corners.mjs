// For the tests: buildings (blocks.js) as plain corners, as the vertex shader reads them, from their
// shapes, parts or joined. Every wall has four: its start below and above, its end below and above.
// A corner for every point at the height of its roof follows, and with `roofs` (modelRoofs or
// joinRoofs) those of the roofs a look cuts up itself, in place of the shapes' own.
import { PointReader } from './blocks.js'

/** { positions, index, triangles, walls (how many corners are of walls), facts (four numbers a
 * corner), details (one a corner), rises (four a corner, of `roofs` alone) }. */
export function corners (city, roofs = null) {
  const reader = new PointReader(city)
  const [positions, facts, details, rises, index] = [[], [], [], [], []]
  const unit = city.unit ?? 0.1
  const add = (point, top, rise = [0, 0, 0, 0]) => {
    reader.at(point)
    positions.push(reader.x * unit, top ? reader.top : reader.bottom, -reader.y * unit)
    facts.push(...city.facts.subarray(4 * reader.house, 4 * reader.house + 4))
    details.push(city.details[point])
    rises.push(...rise)
  }
  for (const wall of city.walls) {
    const first = positions.length / 3
    for (let k = 0; k < 4; k++) add(wall + (k >> 1), k & 1)
    index.push(first, first + 2, first + 3, first, first + 3, first + 1)
  }
  const walls = positions.length / 3
  for (let k = 0; k < (city.grouped ?? city.points.length); k++) add(k, true)
  for (const v of city.squares) index.push(walls + v)
  const own = positions.length / 3
  if (roofs) roofs.corners.forEach((point, k) => add(point, true, roofs.rises.subarray(4 * k, 4 * k + 4)))
  for (const v of roofs ? roofs.index : city.index) index.push((roofs ? own : walls) + v)
  return { positions: Float32Array.from(positions), index: Uint32Array.from(index), triangles: index.length / 3, walls, facts: Uint32Array.from(facts), details: Uint32Array.from(details), rises: Uint16Array.from(rises) }
}
