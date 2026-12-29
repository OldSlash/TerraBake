// Tests of what the bake has corrected, from the file to the steps of a map: node --test "viewer/**/*.test.mjs"
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { readPacked, tableOf } from './columns.js'
import { mouthsOf, withOver } from './openings.js'
import { packInts, StepRunner, unpackLayer } from './prepare.js'
import { mix32 } from './green.js'
import { CORRECTED, correctedListError, enhancementError, isEnhanced, openCity, readCity } from './reader.js'
import { apart, asMapped, drawnRoads } from './road-room.js'
import { listOf } from './lists.js'
import { edgeStates } from './segments.js'
import { fileOrigin } from './tiles.js'

const file = path => { const bytes = readFileSync(new URL(`../testdata/${path}.city.parquet`, import.meta.url)); return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) }

test('the reader gives what the bake has corrected', async () => {
  const { header, layers } = await readCity(file('golden/corrected'))
  const [houses, roads, trees] = ['buildings', 'segments', 'trees'].map(name => layers.find(l => l.name === name))
  assert.deepEqual([header.format_version, header.data_enhancement, isEnhanced(header)], [1, true, true])
  assert.deepEqual(houses.columns.spans, [[1], [0, 2, 0, 30, 11, 0, 1000, 13600, -100, 16400, -100], []])
  assert.deepEqual(trees.columns.spans, [[-9, 31], []])
  // after the spans of the data, and by the vertices a line has with the points along its deck
  assert.deepEqual(roads.columns.spans[1].slice(8), [CORRECTED.beside, 1, 0, 0])
  assert.ok(roads.columns.spans[2].some((last, i) => i % 4 === 3 && last > 1))
  // in a file without corrections houses and trees have no such column
  const plain = await readCity(file('golden/buildings'))
  assert.equal(plain.layers.find(l => l.name === 'buildings').columns.spans, undefined)
})

test('corrections that are not whole are refused by both ways of reading', async () => {
  for (const [name, reason] of [['corrected-mouth', /mouths/], ['corrected-span', /span/], ['corrected-tree', /tree/]]) {
    const damaged = file(`damaged/${name}`)
    await assert.rejects(readCity(damaged), reason)
    const city = openCity(damaged)
    assert.equal(readPacked(damaged, tableOf(city), 0, city.groups.length, packInts), null)
  }
  const wrong = (layer, list) => correctedListError(layer, list, 0, list.length)
  assert.deepEqual([[1, []], [1, [2]], [1, [0, 2, 0, 45, 6, 0, 1000, 1, 1, 2, 2]], [6, []], [6, [3, -4]]].map(of => wrong(...of)), [null, null, null, null, null])
  // a mouth of one point is none
  for (const list of [[3], [0, 1, 0, 45, 6, 0, 1000, 1, 1], [0, 2, 0, 45, 6, 0, 1000, 1, 1, 2]]) assert.ok(wrong(1, list), String(list))
  assert.ok(wrong(6, [1]))
  const of = (format_version, data_enhancement) => ({ format_version, ...(data_enhancement !== undefined && { data_enhancement }) })
  assert.deepEqual([of(0), of(0, 1), of(1, false), of(1, true)].map(enhancementError), [null, null, null, null])
  for (const header of [of(1), of(1, 1)]) assert.match(enhancementError(header), /data_enhancement/)
  // a file of version 0 was made before there was any
  assert.deepEqual([of(0), of(0, true), of(1, false), of(1, true)].map(isEnhanced), [false, false, false, true])
})

test('the lines of the data come out of a corrected layer as they were', () => {
  // two walks, a street, and one with a bridge of 90 m in its middle
  const data = [[4, 20, 0, 1], [], [3, 1, 0, 1], [1, 1, 1, 2, 4, 160, 1, 2]]
  const more = [[9, 14, 0, 0], [], [9, 74, 0, 1, 10, 50, 0, 0], [9, 120, 1, 3, 8, 1, 1, 2, 10, -30, 1, 4]]
  const layer = {
    featureCount: 4, kind: [1, 1, 1, 1], partOffsets: [0, 1, 2, 3, 4], vertexOffsets: [0, 2, 4, 6, 10], x: [0, 100, 0, 100, 0, 100, 0, 100, 1000, 1100], y: [0, 0, 50, 50, 90, 90, 200, 200, 200, 200],
    columns: { class: [11, 11, 6, 3], zs: [[], [], [], [0, 5, 55, 0]], spans: data.map((list, f) => [...list, ...more[f]]) }
  }
  const [mapped, drawn] = apart(asMapped(layer))
  assert.deepEqual([...mapped.columns.spans], data)
  assert.deepEqual([...drawn], more)
  assert.deepEqual(Object.keys(mapped.columns).sort(), ['class', 'spans', 'zs'])
  // with two points along the bridge, on its line and as high as that is there
  const roads = drawnRoads(mapped, 0.1, drawn)
  assert.deepEqual([...roads.x].slice(6), [0, 100, 400, 700, 1000, 1100])
  assert.deepEqual([...roads.y].slice(4), [95, 95, 200, 197, 197, 197, 197, 200])
  assert.deepEqual(listOf(roads.columns.zs, 3).map(z => +z.toFixed(3)), [0, 5, 21.667, 38.333, 55, 0])
  assert.deepEqual([...roads.added], [[3, [0, 1, 4, 5]]])
  assert.deepEqual(listOf(roads.columns.spans, 3), [1, 1, 1, 4, 4, 120, 1, 3, 4, 160, 3, 4])
  assert.deepEqual([...roads.joined], [[3, Uint8Array.of(0, 1, 0, 0, 0)]])
})

// the results of some steps for a file, and the names of all its steps
async function resultsOf (buffer, names) {
  const { header, groups } = openCity(buffer)
  const [unit, origin] = [header.unit_m, fileOrigin(header)]
  const runner = new StepRunner({
    files: [{ label: null, groups: groups.map(({ layer, length }) => ({ layer, length })), terrain: null }], unit, origin, extent: header.extent_m.map((v, k) => v - origin[k % 2] * unit), header: { unit_m: unit, settings: header.settings }, sizeM: 0,
    terrainStep: null, nodes: 0, light: false, far: false, ownSnow: null, workers: 2, params: { layers: null, indoor: false, hide: [], colour: 'default', treeSteps: { plain: 20, model: 8 } }
  })
  runner.give({ 'city:0': buffer })
  const get = async name => {
    if (runner.held.has(name)) return runner.held.get(name)
    const step = runner.plan.steps.get(runner.plan.giver.get(name))
    for (const read of step.after) await get(read)
    runner.give(await runner.run(step.name))
    return runner.held.get(name)
  }
  const out = {}
  for (const name of names) out[name] = await get(name)
  return { out, unit, steps: [...runner.plan.steps.keys()] }
}

test('a map is drawn as its corrections say', async () => {
  const { out, unit } = await resultsOf(file('golden/corrected'), ['layer:segments', 'layer:buildings', 'fitted', 'trees', 'city/bridges', 'city/buildings'])
  const [given, roads] = [out['layer:segments'], out.fitted].map(unpackLayer)
  // a street 1.5 m to the right, a deck where it is, and one 0.3 m to the right but for its last end, which lies 0.25 m east and 0.04 m south
  assert.deepEqual([...given.vertexOffsets], [0, 2, 4, 6])
  const from = (list, base) => Array.from(list, v => +(v - base).toFixed(3))
  assert.deepEqual(from(roads.y, given.y[2]), [-915, -915, 0, 0, 0, 0, 57, 57, 57, 59.6])
  assert.deepEqual(from(roads.x, given.x[2]), [0, 1000, 0, 300, 600, 900, 0, 300, 600, 902.5])
  assert.deepEqual([...roads.joined].map(([, bits]) => [...bits]), [[1, 1, 1], [2, 2, 10]])
  assert.deepEqual([0, 1, 2].map(f => edgeStates(roads, f).map(s => s.width)), [[8], [6, 6, 6], [6, 6, 5.5]])
  const seedAt = (x, y) => mix32((Math.imul(x, 73856093) ^ Math.imul(y, 19349663)) >>> 0)
  assert.deepEqual([...out.trees.seeds], [seedAt(491, 51), seedAt(600, 800)])
  const houses = unpackLayer(out['layer:buildings'])
  assert.deepEqual([...withOver(houses).over], [[0, false]])
  assert.deepEqual(mouthsOf(houses, unit).map(({ xs, z, high, name }) => ({ wide: +(xs[1] - xs[0]).toFixed(3), z, high, name })), [{ wide: 2.8, z: 0, high: 3, name: 'footway' }])
})

test('a map without corrections is drawn as its data stand, and no step looks for others', async () => {
  for (const name of ['segments', 'full']) {
    const { out, steps } = await resultsOf(file(`golden/${name}`), ['layer:segments', 'fitted'])
    const [given, roads] = [out['layer:segments'], out.fitted].map(unpackLayer)
    assert.deepEqual([[...roads.x], [...roads.y]], [[...given.x], [...given.y]])
    assert.deepEqual([...roads.vertexOffsets], [...given.vertexOffsets])
    const lists = column => Array.from(column ?? [], list => [...list])
    assert.deepEqual(lists(roads.columns.spans), lists(given.columns.spans))
    assert.deepEqual(lists(roads.columns.zs), lists(given.columns.zs))
    assert.equal(roads.joined.size, 0)
    assert.deepEqual(steps.filter(name => /^(streets\/(kerbs|widths)|openings)/.test(name)), [])
  }
})
