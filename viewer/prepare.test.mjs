import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { Pool } from './pool.js'
import { handOver, pass, receive, lookNeeds, packLayer, planSteps, unpackLayer } from './prepare.js'
import { openCity, readCity } from './reader.js'
import { smallSeen } from './small.js'
import { openTerrain } from './terrain.js'
import { fileOrigin } from './tiles.js'

const golden = (name, kind = 'city') => {
  const data = readFileSync(new URL(`../testdata/golden/${name}.${kind}.parquet`, import.meta.url))
  return data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength)
}

function taskOf (buffer, workers, ground = null) {
  const terrain = ground && { label: null, blocks: openTerrain(ground).blocks.length, anchorProblem: '%s' }
  const { header, groups } = openCity(buffer)
  const { unit_m: unit, settings } = header
  const origin = fileOrigin(header)
  const extent = header.extent_m.map((v, k) => v - origin[k % 2] * unit)
  return {
    files: [{ label: null, groups: groups.map(g => ({ layer: g.layer, length: g.length })), terrain }],
    unit, origin, extent, header: { unit_m: unit, settings }, sizeM: 0, terrainStep: 20, nodes: 100, ownSnow: null, workers,
    params: { layers: null, indoor: false, hide: [], colour: 'default', treeSteps: { plain: 20, model: 8 } }
  }
}

async function results (buffer, workers, look, ground = null) {
  const held = new Pool({ here: true }).open({ ...taskOf(buffer, workers, ground), nodes: 200000 }, { 'city:0': buffer, ...(ground && { 'terrain:0': ground }) })
  const names = lookNeeds(held.plan, look)
  await held.want(names)
  return Object.fromEntries(names.map(name => [name, held.get(name)]))
}

test('a layer packed for another thread comes back the same', async () => {
  for (const name of ['green', 'infrastructure']) {
    for (const layer of (await readCity(golden(name))).layers) assert.deepEqual(unpackLayer(structuredClone(packLayer(layer))), layer)
  }
})

for (const style of [null, 'natural', 'model']) {
  test(`steps cut into parts give what whole ones do (${style || 'plain'})`, async () => {
    for (const name of ['green', 'infrastructure', 'full']) {
      const look = { style, flow: style ? 2 : 0, markings: true }
      const ground = name === 'full' ? golden(name, 'terrain') : null
      const [one, many] = [await results(golden(name), 1, look, ground), await results(golden(name), 4, look, ground)]
      assert.ok(Object.values(one).some(value => value?.triangles > 0))
      assert.deepEqual(many, one)
    }
  })
}

test('the squares of a forest are named, so that its trees are found', async () => {
  const { 'natural/site': site } = await results(golden('green'), 1, { style: 'natural' })
  assert.ok(site.forest.some(Boolean) && site.squares.size)
  for (const square of site.squares) assert.match(square, /^-?\d+,-?\d+$/)
})

test('drawn light, the small houses are apart and none is lost', async () => {
  const buffer = golden('full')
  const ground = golden('full', 'terrain')
  const count = async light => {
    const held = new Pool({ here: true }).open({ ...taskOf(buffer, 2, ground), nodes: 100, light }, { 'city:0': buffer, 'terrain:0': ground })
    const names = lookNeeds(held.plan, { style: null }).filter(name => name.startsWith('plain/buildings'))
    await held.want(names)
    return names.map(name => held.get(name).triangles)
  }
  const [all] = await count(false)
  const [large, small] = await count(true)
  assert.ok(all > 0)
  assert.equal(large + small, all)
  assert.ok(!smallSeen(17000, 1600) && smallSeen(2000, 1600))
})

test('what many threads read goes as a Blob and comes back the same', async () => {
  const [layer] = (await readCity(golden('segments'))).layers.filter(l => l.name === 'segments')
  const packed = packLayer(layer)
  const { sent, blocks } = pass({ 'layer:segments': packed, 'natural/noise': Uint8Array.of(1, 2) }, [])
  assert.ok(sent['layer:segments'].blob instanceof Blob)
  assert.equal(blocks.length, 1)
  const back = await receive(structuredClone(sent))
  assert.deepEqual(unpackLayer(back['layer:segments']), layer)
  assert.deepEqual(back['natural/noise'], Uint8Array.of(1, 2))
})

test('every result a look or a step reads has a step that gives it', () => {
  const plan = planSteps(taskOf(golden('green'), 3))
  for (const { name, after } of plan.steps.values()) {
    for (const read of after) assert.ok(plan.giver.has(read) || read === 'city:0', `${name} reads ${read}`)
  }
})

test('what is still needed is not handed over, and only the used part of a block is', () => {
  const shared = new Uint32Array([1, 2, 3])
  const part = new Uint8Array(100).subarray(10, 20)
  const { sent, blocks } = handOver({ a: shared, b: { part } }, [{ shared }])
  assert.equal(blocks.includes(shared.buffer), false)
  assert.equal(sent.b.part.buffer.byteLength, 10)
  assert.deepEqual(blocks, [sent.b.part.buffer])
})

test('without workers that start, the steps are run on the page', async () => {
  const buffer = golden('green')
  const made = []
  globalThis.Worker = class {
    constructor () { made.push(this) }
    postMessage () { assert.fail('no step for a worker that did not start') }
    terminate () {}
  }
  try {
    const pool = new Pool({ count: 3, here: false })
    const held = pool.open(taskOf(buffer, 3), { 'city:0': buffer })
    const wanted = held.want(['layer:green_areas'])
    for (const worker of made) worker.onerror({ message: 'refused' })
    await wanted
    for (const worker of made) worker.onerror({ message: 'late' })
    await held.want(['layer:segments'])
  } finally {
    delete globalThis.Worker
  }
})

test('a step that fails is told to all who wait, and to who asks later', async () => {
  const buffer = golden('green')
  const broken = buffer.slice(0)
  const { groups } = openCity(buffer)
  new Uint8Array(broken).fill(255, 4, 4 + Math.min(400, groups[0].length))
  const held = new Pool({ here: true }).open(taskOf(buffer, 1), { 'city:0': broken })
  const names = [...held.plan.steps.keys()].filter(name => name.startsWith('layer:'))
  await assert.rejects(held.want(names))
  await assert.rejects(held.want(['natural/noise']))
})
