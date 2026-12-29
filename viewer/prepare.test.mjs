import { Flags } from './lists.js'
import { readPacked, tableOf } from './columns.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { Pool } from './pool.js'
import { STRIDE } from './visibility.js'
import { FAR, LAID, ON_CARD, StepRunner, handOver, pass, receive, lookNeeds, packInts, packLayer, planSteps, stays, unpackLayer } from './prepare.js'
import { LAYER_NAMES, openCity, readCity, readCityGroups } from './reader.js'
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

// a layer with its columns as the reader gives them, a list or a value a row
const spelt = layer => ({ ...layer, ...Object.fromEntries(['partOffsets', 'vertexOffsets', 'x', 'y'].map(key => [key, Float64Array.from(layer[key])])), columns: Object.fromEntries(Object.entries(layer.columns).map(([name, column]) => [name, column instanceof Flags ? Array.from(column, Boolean) : [...column]])) })

test('a layer packed for another thread comes back the same', async () => {
  for (const name of ['green', 'infrastructure']) {
    for (const layer of (await readCity(golden(name))).layers) assert.deepEqual(spelt(unpackLayer(structuredClone(packLayer(layer)))), layer)
  }
})

for (const style of [null, 'natural', 'model']) {
  test(`steps cut into parts give what whole ones do (${style || 'plain'})`, async () => {
    for (const name of ['green', 'infrastructure', 'full']) {
      const look = { style, flow: style ? 2 : 0, markings: true }
      const ground = name === 'full' ? golden(name, 'terrain') : null
      const [one, many] = [await results(golden(name), 1, look, ground), await results(golden(name), 4, look, ground)]
      assert.ok(Object.values(one).some(value => value?.triangles > 0))
      // the walls and roofs of buildings stand in the order of the parts, which changes no picture
      assert.deepEqual(unordered(many), unordered(one))
    }
  })
}
function unordered (results) {
  return Object.fromEntries(Object.entries(results).map(([name, value]) => {
    if (!value?.tops) return [name, value]
    const { sides, tops, table, ...rest } = value
    // of the roofs the model look cuts up a row a triangle, whose fourth number says where the rest of it stands
    const triangles = table ? Array.from({ length: value.count }, (_, k) => table.slice(4 * k, 4 * k + 3).join()) : Array.from({ length: value.index.length / 3 }, (_, k) => value.index.slice(3 * k, 3 * k + 3).join())
    const count = x => { let n = 0; for (let i = 0; i < x.batch.runs.length; i += STRIDE) n += x.batch.runs[i + 7] - x.batch.runs[i + 6]; return n }
    return [name, { ...rest, ...(sides && { walls: value.walls.slice().sort(), sides: [sides.box, count(sides)] }), index: triangles.sort(), tops: [tops.box, count(tops)] }]
  }))
}

test('the squares of a forest are named, so that its trees are found', async () => {
  const { 'natural/site': site } = await results(golden('green'), 1, { style: 'natural' })
  assert.ok(site.forest.some(Boolean) && site.squares.size)
  for (const square of site.squares) assert.match(square, /^-?\d+,-?\d+$/)
})

test('the small houses are apart and none is lost, and every wall is there once', async () => {
  const buffer = golden('full')
  const ground = golden('full', 'terrain')
  const held = new Pool({ here: true }).open({ ...taskOf(buffer, 2, ground), nodes: 100 }, { 'city:0': buffer, 'terrain:0': ground })
  const names = lookNeeds(held.plan, { style: null }).filter(name => name.startsWith('city/buildings'))
  await held.want(names)
  assert.equal(names.length, 2)
  const city = await readCity(buffer)
  const layer = city.layers.find(l => l.name === 'buildings')
  const { buildingGeometry } = await import('./mesh.js')
  const { buildingStands, inSteps } = await import('./houses.js')
  const { Ground } = await import('./drape.js')
  // a house on the steepest ground is drawn as the steps it climbs in
  const unit = city.header.unit_m
  await held.want(['surface'])
  const surface = Ground.of(held.get('surface'))
  const { features, steps } = inSteps(layer, unit, surface, Array.from({ length: layer.featureCount }, (_, f) => f), buildingStands(layer, unit, surface))
  const count = (layer, features) => buildingGeometry(layer, features, unit, buildingStands(layer, unit, surface)).triangles
  assert.ok(steps.featureCount > 1 && features.length === layer.featureCount - new Set(steps.whole).size)
  assert.equal(names.reduce((n, name) => n + held.get(name).triangles, 0), count(layer, features) + count(steps, steps.whole.map((_, f) => f)))
})

test('the simpler level holds less and says how far it lies from the full one', async () => {
  const buffer = golden('full')
  const ground = golden('full', 'terrain')
  const held = new Pool({ here: true }).open({ ...taskOf(buffer, 2, ground), terrainStep: 2, nodes: 100, far: true }, { 'city:0': buffer, 'terrain:0': ground })
  const names = lookNeeds(held.plan, { style: 'natural', levels: ['', FAR] })
  assert.ok(names.includes('city/ground' + FAR) && names.includes('city/segments' + FAR))
  await held.want(names)
  assert.ok(held.get('surface' + FAR).measure.errors.every(v => v >= 1))
  assert.ok(held.get('city/ground' + FAR).triangles < held.get('city/ground').triangles)
  // without it nothing is named after it
  assert.ok(!lookNeeds(held.plan, { style: 'natural' }).some(name => name.endsWith(FAR)))
})

test('what many threads read goes as a Blob and comes back the same', async () => {
  const [layer] = (await readCity(golden('segments'))).layers.filter(l => l.name === 'segments')
  const packed = packLayer(layer)
  const { sent, blocks } = pass({ 'layer:segments': structuredClone(packed), 'natural/noise': Uint8Array.of(1, 2) }, [])
  assert.ok(sent['layer:segments'].blob instanceof Blob)
  assert.equal(blocks.length, 1)
  const back = await receive(structuredClone(sent))
  // lists that hold nothing are not sent
  const { anchorStart, anchorEnd, anchorless, ...rest } = layer
  assert.ok([...anchorStart, ...anchorEnd, ...anchorless].every(v => !v))
  assert.deepEqual(spelt(unpackLayer(back['layer:segments'])), rest)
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

test('the bands of the tracks lie on their beds, on bridges and in cuttings too', async () => {
  const [buffer, ground] = [golden('segments'), golden('full', 'terrain')]
  const held = new Pool({ here: true }).open({ ...taskOf(buffer, 1, ground), nodes: 200000 }, { 'city:0': buffer, 'terrain:0': ground })
  await held.want(['model/tracks', 'city/bridges'])
  const [bands, beds] = ['model/tracks', 'city/bridges'].map(name => held.get(name).bodies.positions)
  assert.ok(bands.length > 12)
  for (let v = 3; v < bands.length - 3; v += 3) {
    let off = Infinity
    for (let b = 3; b < beds.length - 3; b += 3) if (Math.hypot(bands[v] - beds[b], bands[v + 2] - beds[b + 2]) < 4) off = Math.min(off, Math.abs(bands[v + 1] - beds[b + 1]))
    assert.ok(off < 0.3, `a band ${off} m off its bed`)
  }
})

test('the roads of every part and their joints stay until their last reader has them', () => {
  const buffer = golden('segments')
  globalThis.Worker = class { postMessage () {} terminate () {} }
  const pool = new Pool({ count: 2, here: false })
  try {
    const held = pool.open(taskOf(buffer, 4), { 'city:0': buffer })
    held.want(['city/segments', 'city/bridges', 'plain/standing', 'fitted/markings']).catch(() => {})
    const { name: step, gives } = held.plan.steps.get(held.plan.giver.get('joints'))
    assert.ok(gives.includes('joints') && gives.filter(name => name.startsWith('fitted/part:')).length === 4)
    for (const before of ['layer:segments', 'fitted', 'meets', step]) held.wanted.delete(before)
    held.take(step, Object.fromEntries(gives.map(name => [name, { given: name }])), 1)
    held.release(() => false)
    for (const name of gives) assert.ok(held.has(name), name)
    // the parts are read by two steps, the joints by those of the whole roads
    for (const name of [...held.wanted.keys()].filter(name => /^city\/segments:/.test(name))) held.wanted.delete(name)
    held.release(() => false)
    for (const name of gives) assert.ok(held.has(name), name)
    held.wanted.clear()
    held.waits.length = 0
    held.release(() => false)
    assert.ok(!gives.some(name => held.has(name)))
  } finally {
    pool.close()
    delete globalThis.Worker
  }
})

// The page as main.js has it, with threads that work nothing out, and a file that is said to hold every layer: the opening, and then one look after another, each time with what is made ahead
// meanwhile or, `hurried`, without.
async function throughLooks ({ light = false, markings = false, hurried = false }) {
  const files = { 'city:0': golden('full'), 'terrain:0': golden('full', 'terrain') }
  const ran = []
  let held = null
  globalThis.Worker = class {
    constructor () { setImmediate(() => this.onmessage({ data: { ready: true } })) }
    postMessage ({ map, step }) {
      if (!step) return
      setImmediate(() => {
        ran.push(step)
        const { gives } = held.plan.steps.get(step)
        this.onmessage({ data: { map, step, ms: 1, results: made(gives ?? [step]) } })
      })
    }

    terminate () {}
  }
  const pool = new Pool({ count: 4, here: false, leisure: light ? 2 : 1 })
  try {
    const task = taskOf(files['city:0'], 4, files['terrain:0'])
    const groups = Object.keys(LAYER_NAMES).map(code => ({ layer: Number(code), length: 100000 }))
    held = pool.open({ ...task, files: [{ ...task.files[0], groups }], nodes: 200000, far: !light, light }, files)
    const card = new Set()
    const drawn = new Set()
    held.taker = name => ON_CARD.test(name) && Boolean(card.add(name))
    const want = (style, urgent, levels = ['']) => {
      const names = lookNeeds(held.plan, { style, flow: style ? 1 : 0, markings, levels: card.has('city/ground' + FAR) ? ['', FAR] : levels })
        .filter(name => !card.has(name) && !(drawn.has('natural') && /^natural\/(noise|canopy|leaves|material)$/.test(name)))
      assert.ok(!held.lacks(names), `the files would be read again for the look ${style}`)
      return held.want(names, urgent)
    }
    const release = () => held.release(name => stays(name, own => card.has(own)))
    const whole = held.want([...held.plan.steps.keys()].filter(name => name.startsWith('layer:')), 0.5)
    for (const style of ['natural', 'model', null, 'natural', 'model', null]) {
      await want(style, 2)
      await whole
      for (const name of ['relief', 'city/skyline']) card.add(name)
      drawn.add(style)
      release()
      if (hurried) continue
      if (light) await held.layAside(LAID)
      else await want(style, 0, ['', FAR])
      release()
      for (const other of ['natural', 'model', null]) if (other !== style) await want(other, 0)
      pool.rest()
      held.release(name => !/^(city|terrain):\d+$/.test(name))
      release()
    }
  } finally {
    pool.close()
    delete globalThis.Worker
  }
  return ran
}

test('no step runs twice, and no file is read again, from the opening through all looks and back', async () => {
  for (const light of [false, true]) {
    for (const markings of [false, true]) {
      for (const hurried of [false, true]) {
        const ran = await throughLooks({ light, markings, hurried })
        assert.ok(['fitted/cuts', 'trees', 'trees/rings', 'plain/standing', 'city/bridges', 'model/crowns'].every(name => ran.includes(name)))
        assert.deepEqual(ran.filter((name, n) => ran.indexOf(name) < n), [], JSON.stringify({ light, markings, hurried }))
      }
    }
  }
})

test('a step that matters more does not stand behind what a worker was given ahead', () => {
  const buffer = golden('segments')
  globalThis.Worker = class { postMessage () {} terminate () {} }
  const pool = new Pool({ count: 2, here: false })
  try {
    const held = pool.open(taskOf(buffer, 4), { 'city:0': buffer })
    pool.start(2)
    const [one, other] = pool.workers
    assert.ok(other)
    for (const seat of pool.workers) seat.ready = true
    // the roads are in one worker's hands, and all else they need is there
    const { after } = held.plan.steps.get('fitted')
    for (const name of after) if (held.plan.giver.get(name) !== 'layer:segments') held.results.set(name, null)
    one.steps.set('layer:segments', 1)
    held.running.add('layer:segments')
    held.want(['city/segments', 'natural/material', 'natural/leaves', 'natural/canopy', 'natural/noise'], 1).catch(() => {})
    pool.feed(500)
    assert.deepEqual([...one.steps.keys()], ['layer:segments'])
    assert.ok(other.steps.size > 1, String(other.steps.size))
  } finally {
    pool.close()
    delete globalThis.Worker
  }
})

test('nor does one that follows what a worker has in hand and waits for others besides', () => {
  const [buffer, terrain] = [golden('segments'), golden('full', 'terrain')]
  globalThis.Worker = class { postMessage () {} terminate () {} }
  const pool = new Pool({ count: 2, here: false })
  try {
    const held = pool.open(taskOf(buffer, 4, terrain), { 'city:0': buffer, 'terrain:0': terrain })
    pool.start(2)
    const [one, other] = pool.workers
    for (const seat of pool.workers) seat.ready = true
    // the ground is worked out by the one, the places of the roads, which their cuts follow, by the other
    const { steps } = held.plan
    for (const name of [...steps.get('ground').after, ...steps.get('fitted').after, 'meets', 'streets']) if (!held.has(name)) held.results.set(name, null)
    for (const [seat, name] of [[one, 'ground'], [other, 'fitted']]) {
      seat.steps.set(name, 1)
      held.running.add(name)
    }
    held.want(['city/segments', 'natural/material', 'natural/leaves', 'natural/canopy', 'natural/noise'], 1).catch(() => {})
    held.hasten(name => name === 'fitted/cuts', 2)
    pool.feed(500)
    assert.deepEqual([...other.steps.keys()], ['fitted'])
    assert.ok(one.steps.size > 1, String(one.steps.size))
  } finally {
    pool.close()
    delete globalThis.Worker
  }
})

// Two threads that never answer by themselves, and a map of roads whose layer one of them has in hand.
function withRoads (test) {
  const sent = []
  globalThis.Worker = class {
    postMessage (message) { sent.push([this, message]) }
    terminate () {}
  }
  const pool = new Pool({ count: 2, here: false })
  try {
    const held = pool.open(taskOf(golden('segments'), 4, golden('full', 'terrain')), { 'city:0': golden('segments'), 'terrain:0': golden('full', 'terrain') })
    pool.start(2)
    for (const seat of pool.workers) seat.ready = true
    const roads = held.plan.steps.get('layer:segments')
    for (const name of roads.after) if (!held.has(name)) held.results.set(name, null)
    held.want(['city/segments', 'city/bridges', 'fitted/markings'], 1).catch(() => {})
    const seat = pool.workers.find(({ steps }) => steps.has('layer:segments'))
    const answer = (step, more) => seat.worker.onmessage({ data: { map: held.id, step, ms: 1, ...more } })
    const ground = () => {
      for (const name of ['surface', 'heights']) held.results.set(name, { h: Float32Array.of(1) })
      pool.pump()
    }
    const last = name => sent.findLast(([, { step }]) => step === name)
    test({ pool, held, seat, sent, roads, answer, ground, last })
  } finally {
    pool.close()
    delete globalThis.Worker
  }
}
const made = names => Object.fromEntries(names.map(name => [name, { own: Uint8Array.of(1, 2) }]))

test('a step that follows another is sent to its thread before what that one makes is on the page', () => {
  withRoads(({ pool, held, seat, roads, answer, ground, last }) => {
    // the thread keeps what the fitting of the roads reads and, one step on, the cuts, which wait for the ground alone
    assert.deepEqual(last('layer:segments')[1].keep.toSorted(), ['drawn', 'layer:segments', 'meets'])
    pool.pump()
    assert.equal(last('fitted')[0], seat.worker)
    assert.deepEqual(last('fitted')[1].keep, ['fitted'])
    assert.ok(!last('fitted/cuts'))
    ground()
    const [worker, cuts] = last('fitted/cuts')
    assert.equal(worker, seat.worker)
    assert.deepEqual(Object.keys(cuts.given).toSorted(), ['heights', 'surface'])
    assert.ok(cuts.spent.includes('meets') && !cuts.spent.includes('fitted') && !cuts.drop.includes('fitted') && !cuts.drop.includes('layer:segments'))
    // and behind them the surfaces up on decks, which read what they and the fitting before them give
    assert.deepEqual([...seat.steps.keys()].slice(0, 4), ['layer:segments', 'fitted', 'fitted/cuts', 'city/floors'])
    assert.equal(last('city/floors')[0], seat.worker)
    assert.deepEqual(last('city/floors')[1].given, {})
    // what nobody else reads does not stay on the page when it comes
    const results = made(roads.gives)
    answer('layer:segments', { results })
    answer('fitted', { results: made(['fitted']) })
    assert.ok(held.has('fitted') && held.has('layer:segments') && !held.has('meets'))
    assert.equal(results.meets.own.length, 0)
    assert.equal(held.results.get('fitted').own.length, 2)
    assert.equal(held.early.size, 0)
  })
})

test('a step sent in between does not have the thread let go of what it is still making', () => {
  withRoads(({ pool, held, seat, answer, roads, ground, last, sent }) => {
    ground()
    for (const other of pool.workers) if (other !== seat) other.due = Infinity
    held.want(['natural/noise', 'natural/canopy', 'natural/leaves'], 5).catch(() => {})
    pool.feed(1e6)
    const behind = sent.filter(([worker, { step }]) => worker === seat.worker && step && step !== 'layer:segments').map(([, message]) => message)
    assert.ok(behind.filter(({ step }) => /^natural/.test(step)).length > 1)
    // others read all three after the steps that were sent ahead
    for (const { step, drop } of behind) for (const name of ['layer:segments', 'fitted', 'fitted/part:0']) assert.ok(!drop.includes(name), `${name} with ${step}`)
    answer('layer:segments', { results: made(roads.gives) })
    answer('fitted', { results: made(['fitted']) })
    answer('fitted/cuts', { results: made(held.plan.steps.get('fitted/cuts').gives) })
    // it has it still, and is not given it again
    held.want(['fitted/markings'], 6).catch(() => {})
    for (let n = 0; n < 40 && !last('fitted/markings'); n++) {
      seat.steps.clear()
      pool.pump()
    }
    const [worker, markings] = last('fitted/markings')
    assert.equal(worker, seat.worker)
    assert.ok(!('fitted' in markings.given))
  })
})

test('without its ground a step that follows waits, and what the thread kept is not sent to it again', () => {
  withRoads(({ pool, held, seat, answer, roads, ground, last }) => {
    pool.pump()
    answer('layer:segments', { results: made(roads.gives) })
    answer('fitted', { results: made(['fitted']) })
    assert.ok(held.has('meets') && !last('fitted/cuts'))
    ground()
    for (let n = 0; n < 40 && !last('fitted/cuts'); n++) {
      seat.steps.clear()
      pool.pump()
    }
    const [worker, cuts] = last('fitted/cuts')
    assert.equal(worker, seat.worker)
    assert.deepEqual(Object.keys(cuts.given).toSorted(), ['heights', 'surface'])
    assert.ok(!held.has('meets'))
  })
})

test('a step that fails is what is told, not the one sent ahead that lacks what it was to make', async () => {
  let failed = null
  withRoads(({ held, answer, ground, last }) => {
    failed = assert.rejects(held.want(['city/segments']), /^Error: the roads are torn$/)
    ground()
    assert.ok(last('fitted/cuts'))
    answer('layer:segments', { error: 'the roads are torn' })
    answer('fitted/cuts', { error: 'step fitted/cuts reads fitted, which it does not name' })
    assert.equal(held.error.message, 'the roads are torn')
    assert.equal(held.early.size, 0)
  })
  await failed
})

test('a map closed with a step sent ahead lets its thread forget it, and late answers count for nothing', () => {
  withRoads(({ pool, held, seat, answer, roads, ground, last, sent }) => {
    ground()
    assert.ok(last('fitted/cuts'))
    held.close()
    assert.ok(sent.some(([worker, { end, map }]) => worker === seat.worker && end && map === held.id))
    answer('layer:segments', { results: made(roads.gives) })
    answer('fitted/cuts', { error: 'step fitted/cuts reads fitted, which it does not name' })
    assert.equal(held.results.size, 0)
    assert.equal(pool.maps.size, 0)
  })
})

test('what a map lets go of is not what a step sent ahead has still to give', () => {
  withRoads(({ held, answer, roads, ground, last }) => {
    ground()
    assert.ok(last('fitted/cuts'))
    held.release(() => false)
    answer('layer:segments', { results: made(roads.gives) })
    answer('fitted', { results: made(['fitted']) })
    const { gives } = held.plan.steps.get('fitted/cuts')
    answer('fitted/cuts', { results: made(gives) })
    held.release(() => false)
    // the other parts are still to be read
    for (const name of gives.filter(name => /part:[1-3]/.test(name))) assert.ok(held.has(name), name)
  })
})

test('what stays in the thread is not taken from it by the sending', () => {
  const layer = () => ({ x: Float64Array.of(1, 2, 3), kind: Uint8Array.of(4) })
  for (const light of [false, true]) {
    const results = { 'layer:segments': layer(), meets: { starts: Uint32Array.of(5) }, other: Uint8Array.of(6) }
    const mine = [results['layer:segments'], results.meets]
    const { sent, blocks } = pass(results, [], light, ['layer:segments', 'meets'])
    const got = structuredClone(sent, { transfer: blocks })
    assert.deepEqual(mine, [layer(), { starts: Uint32Array.of(5) }])
    assert.deepEqual(got.meets, { starts: Uint32Array.of(5) })
    assert.equal(light, !got['layer:segments'].blob)
    assert.equal(results.other.length, 0)
  }
})

test('of two results that share a block one can be let go of', () => {
  const runner = new StepRunner(taskOf(golden('green'), 1))
  const shared = Uint8Array.of(1, 2)
  runner.give({ one: { shared, own: Uint8Array.of(3) }, other: { shared } })
  const { own } = runner.held.get('one')
  runner.drop(['one'])
  assert.deepEqual([own.length, shared.length], [0, 2])
  runner.drop(['other'])
  assert.equal(shared.length, 0)
})

test('all layers can be made to come before other steps, without anybody waiting for them', () => {
  // threads that have not begun: all that is wanted stays so
  globalThis.Worker = class { postMessage () {} terminate () {} }
  const pool = new Pool({ count: 2, here: false })
  try {
    const held = pool.open(taskOf(golden('full'), 4), { 'city:0': golden('full') })
    held.want(lookNeeds(held.plan, { style: 'natural' }), 1).catch(() => {})
    const ranks = which => [...held.wanted.values()].filter(({ name }) => which.test(name)).map(({ rank }) => rank)
    assert.ok(ranks(/^(raw|layer):/).length > 2 && ranks(/./).every(rank => rank < 4e6))
    held.hasten(name => name.startsWith('layer:'), 4)
    assert.ok(ranks(/^(raw|layer):/).every(rank => rank >= 4e6))
    assert.ok(ranks(/^(city|natural)/).every(rank => rank < 4e6))
    assert.equal(held.waits.length, 1)
    assert.ok(![...held.kept].some(name => name.startsWith('layer:')))
  } finally {
    pool.close()
    delete globalThis.Worker
  }
})

test('every step runs in a thread that holds nothing but what the step names', async () => {
  const [buffer, ground] = [golden('full'), golden('full', 'terrain')]
  for (const light of [false, true]) {
    const task = { ...taskOf(buffer, 4, ground), nodes: 200000, light }
    const { steps } = planSteps(task)
    const results = new Map(Object.entries({ 'city:0': buffer, 'terrain:0': ground }))
    const left = new Set(steps.values())
    while (left.size) {
      const ready = [...left].filter(step => step.after.every(name => results.has(name)))
      assert.ok(ready.length, 'a step reads what none gives')
      for (const step of ready) {
        left.delete(step)
        const runner = new StepRunner(task)
        runner.give(structuredClone(Object.fromEntries(step.after.map(name => [name, results.get(name)]))))
        for (const [name, value] of Object.entries(await runner.run(step.name))) results.set(name, value)
      }
    }
  }
})

test('what is still waited for, or read by a step to come, is not let go of', async () => {
  const buffer = golden('buildings')
  // threads that never answer: what is there is put there by hand
  globalThis.Worker = class { postMessage () {} terminate () {} }
  const pool = new Pool({ count: 2, here: false })
  try {
    const held = pool.open(taskOf(buffer, 3), { 'city:0': buffer })
    const parts = held.plan.steps.get(held.plan.giver.get('model/roofs')).after
    assert.ok(parts.length > 1)
    let came = false
    const wanted = held.want(['model/roofs', 'natural/noise']).then(() => { came = true })
    for (const name of [...parts, 'natural/noise', 'plain/trees']) held.results.set(name, { triangles: 0 })
    held.release(() => false)
    for (const name of [...parts, 'natural/noise']) assert.ok(held.has(name), name)
    assert.ok(!held.has('plain/trees'))
    held.wanted.clear()
    held.take('model/roofs', { 'model/roofs': { triangles: 0 } }, 1)
    await wanted
    assert.ok(came)
    // nobody waits any more
    held.release(() => false)
    assert.equal(held.results.size, 0)
  } finally {
    pool.close()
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

test('every step names all that it reads, at both levels and in every look', async () => {
  const buffer = golden('full')
  const ground = golden('full', 'terrain')
  const held = new Pool({ here: true }).open({ ...taskOf(buffer, 2, ground), terrainStep: 2, nodes: 100, far: true }, { 'city:0': buffer, 'terrain:0': ground })
  // each step alone, in a runner that holds only what it names
  const { StepRunner } = await import('./prepare.js')
  const task = { ...taskOf(buffer, 2, ground), terrainStep: 2, nodes: 100, far: true }
  for (const [name, step] of held.plan.steps) {
    if (step.once) continue
    await held.want(step.after.filter(read => !held.plan.steps.get(held.plan.giver.get(read))?.once))
    if (!step.after.every(read => held.has(read))) continue
    const runner = new StepRunner(task)
    runner.give(Object.fromEntries(step.after.map(read => [read, structuredClone(held.get(read))])))
    await runner.run(name)
  }
})

test('row groups read straight into typed arrays are what the reader gives', async () => {
  for (const name of ['green', 'infrastructure', 'segments', 'full', 'corrected']) {
    const city = openCity(golden(name))
    const table = tableOf(city)
    city.groups.forEach((_, n) => assert.ok(readPacked(city.buffer, table, n, n + 1, packInts), `${name}: row group ${n}`))
    const [own, given] = [readPacked(city.buffer, table, 0, city.groups.length, packInts), (await readCityGroups(city)).map(packLayer)]
    assert.deepEqual(own, given)
  }
})

test('a map given the layers and the ground of the one before it comes out the same, with less done', async () => {
  const buffer = golden('full')
  const ground = golden('full', 'terrain')
  const look = { style: 'model', markings: true }
  const files = { 'city:0': buffer, 'terrain:0': ground }
  const opened = async (task, given) => {
    const held = new Pool({ here: true }).open({ ...taskOf(buffer, 2, ground), ...task }, { ...files, ...given })
    const names = lookNeeds(held.plan, look)
    await held.want(names)
    return { held, all: Object.fromEntries(names.map(name => [name, held.get(name)])) }
  }
  const alone = await opened({}, {})
  const flat = new Pool({ here: true }).open(taskOf(buffer, 2), { 'city:0': buffer })
  await flat.want(lookNeeds(flat.plan, look))
  const layers = flat.shared(name => /^layer:|^fitted$/.test(name))
  assert.ok(layers.fitted && layers['layer:segments'] && !Object.keys(layers).some(name => /^raw/.test(name)))
  // what one step alone reads is never handed on: it may have gone to a thread for good
  assert.deepEqual(flat.shared(name => /^(houses\/large|fitted\/part)/.test(name)), {})
  const given = { ...layers, ...alone.held.shared(name => /^(surface|heights|model\/(terrain|rock|covers|crowns))$/.test(name)) }
  const again = await opened({ fitted: true }, structuredClone(given))
  assert.deepEqual(again.all, alone.all)
  assert.ok(!Object.keys(again.held.times).some(name => /^(raw|layer|blocks|ground|fitted$|model\/crowns)/.test(name)))
  assert.ok('fitted/cuts' in again.held.times)
})

test('what is laid aside is given back but for what another map of the same files holds', () => {
  const buffer = golden('segments')
  globalThis.Worker = class { postMessage () {} terminate () {} }
  const pool = new Pool({ count: 2, here: false })
  try {
    const task = { ...taskOf(buffer, 3), light: true }
    const lay = (held, value) => {
      held.results.set('layer:segments', value)
      held.layAside(['layer:segments']).catch(() => {})
      held.take('laid/layer:segments', { 'laid/layer:segments': { shape: null, bytes: Uint8Array.of(1) } }, 1)
      assert.ok(held.get('layer:segments').blob)
    }
    const [own, both] = [Uint8Array.of(1, 2, 3), Uint8Array.of(4, 5, 6)]
    const before = pool.open(task, { 'city:0': buffer })
    lay(before, { own })
    assert.equal(own.length, 0)
    // the terrain switched: the new map is given the roads of the one before, which is laying them aside
    before.results.set('layer:segments', { both })
    pool.open(task, { 'city:0': buffer, ...before.shared(name => name === 'layer:segments') })
    lay(before, { both })
    assert.equal(both.length, 3)
  } finally {
    pool.close()
    delete globalThis.Worker
  }
})

test('what the scene asks for by name when the markings are on is there in every look', async () => {
  const buffer = golden('full')
  const held = new Pool({ here: true }).open(taskOf(buffer, 1), { 'city:0': buffer })
  const scene = readFileSync(new URL('scene.js', import.meta.url), 'utf8')
  const asked = [...scene.matchAll(/get\('([^']*markings)'\)/g)].map(found => found[1])
  assert.ok(asked.length > 0)
  for (const style of [null, 'natural', 'model']) {
    const names = lookNeeds(held.plan, { style, markings: true })
    for (const name of asked) assert.ok(names.includes(name), `${name} in ${style}`)
  }
})
