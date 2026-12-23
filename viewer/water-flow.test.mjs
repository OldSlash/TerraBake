// The moving water without a GPU: which way it runs, how far, and when the page draws.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { FIELD_CELL_M, FLOW_GLSL, FRAME_MS, PACES, PERIOD, WaterFlow, downstream, flowField, paceOf, patternPixels, runWater, samples } from './water-flow.js'

const UNIT = 0.1

// A layer as reader.js gives it: `features` are lists of parts, a part a list of [x, y] metres.
function layer (features, kinds = features.map(() => 0)) {
  const partOffsets = [0]
  const vertexOffsets = [0]
  const x = []
  const y = []
  for (const parts of features) {
    for (const part of parts) {
      for (const [px, py] of part) { x.push(Math.round(px / UNIT)); y.push(Math.round(py / UNIT)) }
      vertexOffsets.push(x.length)
    }
    partOffsets.push(vertexOffsets.length - 1)
  }
  return { featureCount: features.length, partOffsets, vertexOffsets, x, y, kind: kinds }
}
const box = (w, s, e, n) => [[w, s], [e, s], [e, n], [w, n]]
const line = (...points) => [points]
const RIVER = box(0, 160, 800, 240)
const build = options => flowField({ extent: [0, 0, 800, 400], unit: UNIT, areas: null, lines: null, ...options })
// what the shader reads at a place: direction (east, north), pace, metres inside the shore
function read (field, x, y) {
  const k = 4 * (Math.floor((y - field.y0) / field.cell) * field.w + Math.floor((x - field.x0) / field.cell))
  const d = field.data
  return { east: (d[k] - 128) / 127, north: (128 - d[k + 1]) / 127, pace: d[k + 2] / 85, shore: d[k + 3] / 8 - 8 }
}

test('lines keep the order of the file, on flat ground and downhill', () => {
  const lines = layer([line([0, 0], [500, 0])])
  for (const heightAt of [null, () => 5, x => 100 - x / 10, x => 0.01 * x]) {
    const [found] = downstream(lines, UNIT, heightAt)
    assert.equal(found.turned, false)
    assert.deepEqual(found.x, [0, 500])
  }
  assert.deepEqual(downstream(null, UNIT), [])
})

test('a line that clearly climbs is turned, with all that follow it without a fork', () => {
  const lines = layer([line([0, 0], [300, 0]), line([300, 0], [600, 0])])
  // the second half alone is level, but no joint may flow against itself
  const found = downstream(lines, UNIT, x => 0.1 * Math.min(x, 300))
  assert.deepEqual(found.map(l => l.turned), [true, true])
  assert.deepEqual(found.map(l => l.x), [[300, 0], [600, 300]])
})

test('a fork ends a chain: a side stream does not turn the river', () => {
  const lines = layer([line([0, 0], [300, 0]), line([300, 0], [600, 0]), line([300, 0], [300, 300])])
  const found = downstream(lines, UNIT, (x, y) => 100 - 0.01 * x + 0.2 * y)
  assert.deepEqual(found.map(l => l.turned), [false, false, true])
})

test('a ring of lines ends and keeps its order', () => {
  const lines = layer([line([0, 0], [100, 0]), line([100, 0], [100, 100]), line([100, 100], [0, 0])])
  assert.deepEqual(downstream(lines, UNIT, x => x).map(l => l.turned), [false, false, false])
})

test('the fall of a bed never counts a rise, and missing heights give none', () => {
  const points = samples({ x: [0, 400], y: [0, 0] }, 4, x => 100 - 0.05 * x)
  assert.equal(points.length, 100)
  assert.ok(Math.abs(points[50].fall - 0.05) < 1e-6)
  assert.ok(samples({ x: [0, 400], y: [0, 0] }, 4, x => 0.05 * x).every(p => p.fall === 0))
  assert.ok(samples({ x: [0, 400], y: [0, 0] }, 4, () => NaN).every(p => p.fall === 0))
})

test('wide rivers and canals are slow, streams faster, falls fastest', () => {
  assert.equal(paceOf(0, 300, 0), 0)
  assert.equal(paceOf(0, 5, 3), 0)
  assert.equal(paceOf(0, 15, 0), 1)
  assert.equal(paceOf(0.02, 5, 1), 2)
  assert.equal(paceOf(0.2, 5, 1), PACES.length - 1)
})

test('the current fills the river, not the land beside it nor other water', () => {
  const areas = layer([[RIVER], [box(0, 320, 800, 392)]])
  const field = build({ areas, lines: layer([line([0, 200], [800, 200])]) })
  assert.equal(field.data.length, 4 * field.w * field.h)
  for (const y of [170, 200, 230]) {
    const at = read(field, 400, y)
    assert.ok(at.east > 0.95 && Math.abs(at.north) < 0.05, `at ${y}`)
  }
  assert.equal(read(field, 400, 350).east, 0)
  assert.equal(read(field, 400, 60).east, 0)
  assert.ok(read(field, 400, 204).shore > 20)
  assert.ok(Math.abs(read(field, 400, 164).shore - 4) < 0.2)
  assert.ok(read(field, 400, 156).shore < 0)
})

test('north is south turned round, and head-on lines leave still water', () => {
  const field = build({ lines: layer([line([400, 0], [400, 400])]) })
  assert.ok(read(field, 400, 200).north > 0.9)
  const met = build({ areas: layer([[RIVER]]), lines: layer([line([0, 200], [800, 200]), line([800, 200], [0, 200])]) })
  assert.equal(read(met, 400, 200).east, 0)
})

test('a joint has no jump: neighbouring cells of a river nearly agree', () => {
  const lines = layer([line([0, 200], [400, 200]), line([400, 200], [800, 200]), line([400, 400], [400, 200])])
  const field = build({ areas: layer([[RIVER], [box(390, 240, 410, 400)]]), lines })
  for (let x = 12; x < 780; x += 8) {
    const a = read(field, x, 180)
    const b = read(field, x + 8, 180)
    assert.ok(a.east > 0, `runs on at ${x}`)
    assert.ok(Math.hypot(a.east - b.east, a.north - b.north) < 0.3, `at ${x}`)
  }
})

test('a tile border through the water is no bank', () => {
  const halves = layer([[box(0, 160, 400, 240)], [box(400, 160, 800, 240)]])
  const one = build({ areas: layer([[RIVER]]) })
  const two = build({ areas: halves })
  assert.equal(read(two, 396, 204).shore, read(one, 396, 204).shore)
})

test('parted: the direction is shorter where the surface folds, and keeps its angle', () => {
  const map = { areas: layer([[RIVER]]), lines: layer([line([0, 250], [800, 250])]), heightAt: x => x < 400 ? 0 : 0.1 * (400 - x) }
  const length = (field, x) => Math.hypot(read(field, x, 250).east, read(field, x, 250).north)
  const field = build({ ...map, parted: true })
  assert.ok(length(field, 400) < 0.82 && length(field, 400) > 0.5)
  assert.ok(length(field, 200) > 0.93 && length(field, 600) > 0.93)
  assert.ok(length(build(map), 400) > 0.93)
})

test('an island is land', () => {
  const field = build({ areas: layer([[RIVER, box(360, 184, 440, 216)]]) })
  assert.ok(read(field, 400, 200).shore < 0)
  assert.ok(read(field, 300, 200).shore > 0)
})

test('parted: a canal keeps its direction out of the river it joins', () => {
  const river = box(0, 100, 800, 300)
  const map = { areas: layer([[river], [box(392, 300, 408, 400)]]), lines: layer([line([0, 200], [800, 200]), line([400, 400], [400, 200])]) }
  const apart = build({ ...map, parted: true })
  for (const y of [220, 240, 260]) {
    const at = read(apart, 400, y)
    // the drawn streaks lie along it to a few degrees
    assert.ok(at.east > 0.7 && Math.abs(at.north) < 0.3 * at.east, `${y}: ${at.east} ${at.north}`)
  }
  assert.ok(read(apart, 400, 370).north < -0.8)
  assert.ok(read(build(map), 400, 240).north < -0.4, 'without it the canal is seen in the river')
})

test('parted: a river that widens still flows', () => {
  const areas = layer([[[[0, 190], [600, 190], [600, 60], [792, 60], [792, 340], [600, 340], [600, 210], [0, 210]]]])
  const field = build({ areas, lines: layer([line([0, 200], [800, 200])]), parted: true })
  assert.ok(read(field, 300, 200).east > 0.9 && read(field, 740, 200).east > 0.9)
})

test('a steep stream is calm in the middle of a lake', () => {
  const lake = layer([[box(400, 40, 760, 360)]])
  const field = build({ areas: lake, lines: layer([line([0, 200], [600, 200])], [1]), heightAt: x => 200 - 0.3 * x })
  assert.ok(read(field, 200, 200).pace > 2.8)
  assert.ok(read(field, 500, 200).pace < 1.2)
})

test('a moved window finds the same cells, a large map gets larger ones', () => {
  const field = build({ extent: [-3, -3, 797, 397], offset: [1003, 2003] })
  assert.equal((field.x0 + 1003) % FIELD_CELL_M, 0)
  assert.equal((field.y0 + 2003) % FIELD_CELL_M, 0)
  assert.equal(flowField({ extent: [0, 0, 20000, 100], unit: UNIT }).cell, 16)
})

test('the pattern is the same every time and has its three channels', () => {
  const a = patternPixels(64)
  assert.deepEqual(a, patternPixels(64))
  for (let c = 0; c < 3; c++) {
    const values = a.filter((_, k) => k % 4 === c)
    assert.ok(Math.max(...values) - Math.min(...values) > 100, `channel ${c}`)
  }
})

test('the time alone decides the picture, also after hours', () => {
  const flow = new WaterFlow(1)
  flow.setTime(36000.5)
  const near = flow.phase.value[0].toArray()
  flow.setTime(3)
  flow.setTime(36000.5)
  assert.deepEqual(flow.phase.value[0].toArray(), near)
  assert.ok(near.every(v => v >= 0 && v < PERIOD[0]))
  assert.match(FLOW_GLSL, /Flow waterFlow \(vec2 xz\)/)
  assert.doesNotMatch(FLOW_GLSL, /undefined|NaN/)
})

test('two fields share the pattern and the time, each has its own texture', () => {
  const flow = new WaterFlow(2)
  const a = flow.field({ extent: [0, 0, 80, 80], unit: UNIT })
  const b = flow.field({ extent: [0, 0, 80, 80], unit: UNIT })
  assert.equal(a.uniforms.uFlowPhase, b.uniforms.uFlowPhase)
  assert.equal(a.uniforms.uFlowPattern.value, b.uniforms.uFlowPattern.value)
  assert.notEqual(a.texture, b.texture)
})

// A page whose time runs only when asked.
function fakePage ({ hidden = false, reduced = false } = {}) {
  let now = 0
  let next = 1
  const timers = new Map()
  const heard = new Set()
  const page = {
    performance: { now: () => now },
    setTimeout: (run, ms) => { timers.set(next, { run, at: now + ms }); return next++ },
    clearTimeout: id => timers.delete(id),
    document: { hidden, addEventListener: (name, f) => heard.add(f), removeEventListener: (name, f) => heard.delete(f) },
    matchMedia: () => ({ matches: reduced, addEventListener () {} }),
    hide (value) { page.document.hidden = value; for (const f of heard) f() },
    pass (ms) {
      for (const end = now + ms; ;) {
        const [id, timer] = [...timers].sort((a, b) => a[1].at - b[1].at)[0] || []
        if (!timer || timer.at > end) { now = end; return }
        now = timer.at
        timers.delete(id)
        timer.run()
      }
    }
  }
  return page
}
function started (options, still) {
  const page = fakePage(options)
  const flow = new WaterFlow(1)
  const seen = { frames: 0 }
  const clock = runWater(flow, () => seen.frames++, { still, page })
  return { page, flow, seen, clock }
}

test('it draws thirty times a second and the water keeps the time', () => {
  const { page, flow, seen } = started()
  page.pass(1000 + FRAME_MS / 2)
  assert.equal(seen.frames, 30)
  assert.ok(Math.abs(flow.time - 1) < 0.001)
})

test('it draws nothing with still, on a hidden page and with reduced motion', () => {
  for (const [options, still] of [[{}, true], [{ hidden: true }, false], [{ reduced: true }, false]]) {
    const { page, seen, clock } = started(options, still)
    page.pass(1000)
    assert.equal(seen.frames, 0)
    assert.equal(clock.running(), false)
  }
})

test('it stops when the page is hidden and goes on from the same water', () => {
  const { page, flow, seen } = started()
  page.pass(500)
  page.hide(true)
  const { frames } = seen
  const { time } = flow
  page.pass(60000)
  assert.equal(seen.frames, frames)
  page.hide(false)
  page.pass(FRAME_MS + 0.01)
  assert.equal(seen.frames, frames + 1)
  assert.ok(flow.time - time < 0.05)
})

test('setWaterTime freezes the water at that time and draws nothing', () => {
  const { page, flow, seen, clock } = started()
  page.setWaterTime(12.5)
  page.pass(1000)
  assert.equal(flow.time, 12.5)
  assert.equal(seen.frames, 0)
  page.hide(true)
  page.hide(false)
  assert.equal(clock.running(), false)
})

test('a look that is left lets go of the page, and its water goes on later', () => {
  const { page, flow, seen, clock } = started()
  page.pass(500)
  const { time } = flow
  const { frames } = seen
  clock.stop()
  assert.equal(clock.running(), false)
  assert.equal(page.setWaterTime, undefined)
  page.hide(true)
  page.hide(false)
  page.pass(500)
  assert.equal(seen.frames, frames)
  // the page's time belongs to the look shown last
  const other = new WaterFlow(2)
  const next = runWater(other, () => {}, { page })
  clock.stop()
  page.setWaterTime(7)
  assert.deepEqual([other.time, flow.time], [7, time])
  assert.equal(next.running(), false)
  const again = runWater(flow, () => seen.frames++, { page })
  page.pass(FRAME_MS + 0.01)
  assert.equal(again.running(), true)
  assert.ok(flow.time > time)
})

test('a field and a pattern made beforehand are used as they are', () => {
  const map = { extent: [0, 0, 800, 400], unit: UNIT, areas: null, lines: layer([line([0, 200], [800, 200])]) }
  const pattern = new Uint8Array(4 * 256 * 256)
  const flow = new WaterFlow(2, pattern)
  assert.equal(flow.pattern.image.data, pattern)
  const ready = flowField({ ...map, parted: true })
  const field = flow.field(map, ready)
  assert.equal(field.texture.image.data, ready.data)
  assert.deepEqual(field.uniforms.uFlowUv, flow.field(map).uniforms.uFlowUv)
})
