// Tests of viewer/openings.js: node --test "viewer/**/*.test.mjs"
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mouthsOf, undersidesOf, withOver } from './openings.js'

const box = (x, y, w, d) => [[x, y], [x + w, y], [x + w, y + d], [x, y + d]]

// Houses { ring, high, foot, over, mouths } in metres.
const houses = list => ({
  featureCount: list.length,
  partOffsets: list.map((_, n) => n).concat(list.length),
  vertexOffsets: list.reduce((all, { ring }) => [...all, all.at(-1) + ring.length], [0]),
  roles: list.map(() => 0),
  kind: list.map(() => 0),
  x: list.flatMap(h => h.ring.map(p => 10 * p[0])),
  y: list.flatMap(h => h.ring.map(p => 10 * p[1])),
  columns: { height_dm: list.map(h => 10 * (h.high ?? 6)), min_height_dm: list.map(h => 10 * (h.foot ?? 0)), height_source: list.map(() => 4), spans: list.map(h => (h.over || h.mouths ? [h.over ?? 0, ...(h.mouths ?? [])] : [])) }
})

test('the houses over a street are those the file names, but for one that ends under a deck', () => {
  const layer = houses([{ ring: box(0, 0, 9, 9) }, { ring: box(20, 0, 9, 9), foot: 5, high: 8, over: 1 }, { ring: box(40, 0, 9, 9), high: 4, over: 1 }, { ring: box(60, 0, 9, 9), foot: 5, high: 18, over: 2 }, { ring: box(80, 0, 9, 9), foot: 3 }])
  assert.deepEqual([...withOver(layer).over], [[1, false], [3, true]])
  assert.equal(withOver(layer).columns, layer.columns)
  // a file that has corrected nothing names none
  const { spans, ...columns } = layer.columns
  const bare = { ...layer, columns }
  assert.equal(withOver(bare), bare)
  assert.deepEqual(mouthsOf(bare, 0.1), [])
})

test('a mouth lies where the file has it, counted from the first corner of its house', () => {
  const layer = houses([{ ring: box(0, 0, 9, 9) }, { ring: box(100, 50, 20, 30), mouths: [2, 0, 45, 6, 1000, 0, -100, 12500, -100, 17500, 3, 12, 55, 106, 0, -1000, 0, 30100, 3000, 30200, 6000, 30105] }])
  assert.deepEqual(mouthsOf(layer, 0.1).map(({ xs, ys, ...rest }) => ({ xs: xs.map(v => +v.toFixed(3)), ys: ys.map(v => +v.toFixed(3)), ...rest })), [
    { xs: [99.9, 99.9], ys: [62.5, 67.5], z: 0, high: 4.5, name: 'residential' },
    { xs: [100, 103, 106], ys: [80.1, 80.2, 80.105], z: 1.2, high: 5.5, name: 'tram' }
  ])
})

test('a house over a street is closed from beneath, over its whole outline and not over its yard', () => {
  const layer = houses([{ ring: box(200, 0, 9, 9) }, { ring: box(0, 0, 100, 40), foot: 5, high: 8, over: 1 }])
  // a yard of 20 x 10 m in the second
  layer.partOffsets = [0, 1, 3]
  layer.roles = [0, 0, 1]
  layer.x.push(400, 400, 600, 600)
  layer.y.push(200, 300, 300, 200)
  layer.vertexOffsets.push(12)
  const [face, ...more] = undersidesOf(withOver(layer), 0.1, { bases: [0, 12] })
  assert.equal(more.length, 0)
  assert.equal(face.high, 17)
  let area = 0
  for (let i = 0; i < face.index.length; i += 3) {
    const [a, b, c] = face.index.slice(i, i + 3)
    area += Math.abs((face.xs[b] - face.xs[a]) * (face.ys[c] - face.ys[a]) - (face.xs[c] - face.xs[a]) * (face.ys[b] - face.ys[a])) / 2
  }
  assert.ok(Math.abs(area - 3800) < 1e-6, `${area}`)
  assert.deepEqual(undersidesOf(layer, 0.1), [])
})
