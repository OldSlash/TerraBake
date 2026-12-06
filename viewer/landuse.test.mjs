// Tests of viewer/landuse.js and the drawing order: node --test "viewer/**/*.test.mjs"
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { readCity, LAND_USE_KINDS } from './reader.js'
import { GROUND_COLOUR } from './drape.js'
import { landUseGeometry, groupFeatures, surfaceClearance, LAND_USE_COLOURS, isSurface } from './landuse.js'
import { placeTrees } from './green.js'
import { ORDER } from './order.js'

const here = dirname(fileURLToPath(import.meta.url))

async function golden () {
  const data = await readFile(join(here, '..', 'testdata', 'golden', 'land_use.city.parquet'))
  const city = await readCity(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength))
  const layer = name => city.layers.find(l => l.name === name)
  return { landUse: layer('land_use'), green: layer('green_areas'), header: city.header }
}

const all = layer => Array.from({ length: layer.featureCount }, (_, f) => f)
const colours = packed => new Set(Array.from({ length: packed.colours.length / 3 }, (_, i) => Array.from(packed.colours.subarray(3 * i, 3 * i + 3)).join()))

test('the drawing order: base land use, green, forest, surface land use, water', () => {
  assert.ok(ORDER.ground < ORDER.landUseBase)
  assert.ok(ORDER.landUseBase < ORDER.green && ORDER.green < ORDER.forest)
  assert.ok(ORDER.forest < ORDER.landUseSurface && ORDER.landUseSurface < ORDER.water)
})

test('pitch in a park: the pitch is a surface kind, drawn over the park and the forest', async () => {
  const { landUse } = await golden()
  const pitch = 0
  assert.equal(isSurface(landUse, pitch), true)
  const surface = landUseGeometry(landUse, all(landUse), 0.1, true)
  assert.ok(colours(surface).has(LAND_USE_COLOURS.sport.join()))
  // the surface group is drawn after the forest, so the pitch's colour shows over both
  assert.ok(ORDER.landUseSurface > ORDER.forest)
})

test('school under a park: the school is a base kind, drawn before the park', async () => {
  const { landUse } = await golden()
  const school = 2
  assert.equal(isSurface(landUse, school), false)
  const base = landUseGeometry(landUse, all(landUse), 0.1, false)
  assert.ok(colours(base).has(LAND_USE_COLOURS.education.join()))
  assert.ok(!colours(base).has(LAND_USE_COLOURS.sport.join()))
  assert.ok(ORDER.landUseBase < ORDER.green)
})

test('groups in kind order; a cemetery keeps its hole; one colour for built land', async () => {
  const { landUse } = await golden()
  assert.deepEqual(groupFeatures(landUse, all(landUse), true), [0, 1, 4])
  assert.deepEqual(groupFeatures(landUse, all(landUse), false), [5, 2, 3])
  // the cemetery: 1000 by 1000 units with a 600 by 400 hole, at 0.1 m a unit
  const cemetery = landUseGeometry(landUse, [3], 0.1, false)
  let area = 0
  for (let t = 0; t < cemetery.index.length; t += 3) {
    const [a, b, c] = [0, 1, 2].map(k => cemetery.index[t + k])
    const p = i => [cemetery.positions[3 * i], -cemetery.positions[3 * i + 2]]
    const [pa, pb, pc] = [p(a), p(b), p(c)]
    area += Math.abs((pb[0] - pa[0]) * (pc[1] - pa[1]) - (pc[0] - pa[0]) * (pb[1] - pa[1])) / 2
  }
  assert.ok(Math.abs(area - (100 * 100 - 60 * 40)) < 1e-3)
  assert.deepEqual(LAND_USE_COLOURS.residential, LAND_USE_COLOURS.commercial)
  assert.deepEqual(LAND_USE_COLOURS.commercial, LAND_USE_COLOURS.industrial)
})

test('scree above the forest: rock grey, scree a lighter grey, glacier white, every kind a colour', async () => {
  for (const name of Object.values(LAND_USE_KINDS)) assert.ok(LAND_USE_COLOURS[name], name)
  const grey = c => Math.max(...c) - Math.min(...c) <= 6
  const { rock, scree, glacier, sand } = LAND_USE_COLOURS
  assert.ok(grey(rock) && grey(scree))
  assert.ok(scree.every((c, i) => c > rock[i]) && glacier.every((c, i) => c > scree[i]))
  assert.ok(glacier.every(c => c >= 245))
  assert.notDeepEqual(scree, sand)
  assert.notDeepEqual(scree, GROUND_COLOUR)
  const data = await readFile(join(here, '..', 'testdata', 'golden', 'terrain.city.parquet'))
  const city = await readCity(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength))
  const layer = city.layers.find(l => l.name === 'land_use')
  const base = landUseGeometry(layer, all(layer), city.header.unit_m, false)
  assert.deepEqual(colours(base), new Set([rock.join(), scree.join(), glacier.join()]))
  assert.equal(landUseGeometry(layer, all(layer), city.header.unit_m, true).triangles, 0)
})

test('playground in forest: no tree on the playground, trees in the forest around it', async () => {
  const { landUse, green } = await golden()
  const spacing = 100 // a grid of 10 m at the golden file's unit of 0.1 m
  const inPlayground = t => t.x >= 320 && t.x <= 560 && t.y >= 320 && t.y <= 560
  const inPitch = t => t.x >= 100 && t.x <= 300 && t.y >= 100 && t.y <= 300
  const free = placeTrees(green, all(green), spacing)
  assert.ok(free.some(inPlayground), 'the grid puts candidates on the playground')
  const trees = placeTrees(green, all(green), spacing, surfaceClearance(landUse))
  assert.ok(!trees.some(inPlayground))
  assert.ok(!trees.some(inPitch))
  assert.ok(trees.length > 0 && trees.length < free.length)
})
