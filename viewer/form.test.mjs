// Tests of viewer/form.js on the description of the shipped settings files
// (testdata/viewer/settings.json, the server's answer, kept equal by a test of the native
// panel):
// node --test "viewer/**/*.test.mjs"
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { FormModel, FormError, expectedText, helpText, parseValue, parseProviders, providersText, refusalText, same, spacingAdvice, finerAreas, zoomNote } from './form.js'
import './tools/words.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const SETTINGS = JSON.parse(readFileSync(join(here, '..', 'testdata', 'viewer', 'settings.json'), 'utf8'))
const GRID = { name: 'grid', changes: { 'bake.tiles.mode': 'grid' }, unset: [], options: {} }

const model = () => new FormModel(SETTINGS, SETTINGS.steps)

test('an untouched form asks for no change at all', () => {
  const form = model()
  assert.deepEqual(form.request(), { preset: null, changes: {}, unset: [], options: {} })
  assert.deepEqual(form.changed(), [])
  for (const path of form.order) assert.equal(form.view(path).mark, null, path)
  // setting a field to the value it has is no change either
  form.set('bake.tiles.margin_m', 3000)
  form.set('bake.tiles.mode', 'point')
  form.setOption('bake', 'workers', null)
  assert.deepEqual(form.request(), { preset: null, changes: {}, unset: [], options: {} })
})

test('the workers of a bake: 8 from the settings, the option empty until it is given', () => {
  const form = model()
  assert.equal(form.view('bake.run.workers').value, 8)
  assert.deepEqual(form.optionView('bake', 'workers'), { value: null, source: 'shipped', mark: null })
  form.set('bake.run.workers', 2)
  form.setOption('bake', 'workers', 1)
  assert.deepEqual(form.request(), { preset: null, changes: { 'bake.run.workers': 2 }, unset: [], options: { bake: { workers: 1 } } })
  form.resetOption('bake', 'workers')
  form.leaveOut('bake.run.workers')
  assert.equal(form.view('bake.run.workers').value, 8)
  assert.deepEqual(form.request(), { preset: null, changes: {}, unset: ['bake.run.workers'], options: {} })
})

test('every key of the three files and every option of the five commands is a field', () => {
  const form = model()
  const count = Object.values(SETTINGS.files).reduce((n, entries) => n + entries.length, 0)
  assert.equal(form.order.length, count)
  assert.ok(count > 50)
  assert.deepEqual(form.commands, ['fetch', 'fetch-terrain', 'bake', 'bake-terrain', 'join'])
  assert.equal(form.options.size, Object.values(SETTINGS.options).reduce((n, o) => n + o.length, 0))
  // grouped by file and table, in the files' order
  const groups = form.groups()
  assert.deepEqual([...new Set(groups.map(g => g.file))], ['bake', 'fetch', 'terrain'])
  assert.ok(groups.find(g => g.key === 'bake.tiles').paths.includes('bake.tiles.margin_m'))
  assert.ok(groups.find(g => g.key === 'terrain.providers'))
})

test('Margin changed and reset', () => {
  const form = model()
  form.set('bake.tiles.margin_m', 6000)
  let view = form.view('bake.tiles.margin_m')
  assert.equal(view.value, 6000)
  assert.equal(view.mark, 'own')
  assert.deepEqual(form.changed(), ['bake.tiles.margin_m'])
  assert.deepEqual(form.request().changes, { 'bake.tiles.margin_m': 6000 })
  form.resetPath('bake.tiles.margin_m')
  view = form.view('bake.tiles.margin_m')
  assert.equal(view.value, 3000)
  assert.equal(view.mark, null)
  // a table and the whole form reset the same way
  form.set('bake.tiles.margin_m', 6000)
  form.set('bake.tiles.chunk', 4)
  form.set('fetch.retries.type_retries', 5)
  form.resetTable('bake.tiles')
  assert.deepEqual(form.request().changes, { 'fetch.retries.type_retries': 5 })
  form.resetAll()
  assert.deepEqual(form.request().changes, {})
})

test('Class heights: a row added beside the shipped classes', () => {
  const form = model()
  form.setRow('bake.buildings.class_height_m', 'tower', 60)
  const view = form.view('bake.buildings.class_height_m')
  assert.equal(view.value.tower, 60)
  assert.equal(view.value.house, 6)
  assert.equal(view.rows.find(r => r.name === 'tower').mark, 'own')
  assert.equal(view.rows.find(r => r.name === 'house').mark, null)
  assert.equal(view.mark, 'own')
  assert.deepEqual(form.request(), { preset: null, changes: { 'bake.buildings.class_height_m.tower': 60 }, unset: [], options: {} })
  // a shipped row removed is a key left out; taken back, no change
  form.removeRow('bake.buildings.class_height_m', 'shed')
  assert.deepEqual(form.request().unset, ['bake.buildings.class_height_m.shed'])
  assert.deepEqual(form.view('bake.buildings.class_height_m').removed, ['shed'])
  form.setRow('bake.buildings.class_height_m', 'shed', 3)
  assert.deepEqual(form.request().unset, [])
  // a row added and removed again is no change
  form.removeRow('bake.buildings.class_height_m', 'tower')
  assert.deepEqual(form.request(), { preset: null, changes: {}, unset: [], options: {} })
  assert.throws(() => form.setRow('bake.buildings.class_height_m', 'a b', 1), FormError)
})

test('Every road class: left out, not a list', () => {
  const form = model()
  const before = form.view('bake.segments.road_classes')
  assert.equal(before.given, true)
  assert.equal(before.value.length, 17)
  form.leaveOut('bake.segments.road_classes')
  const view = form.view('bake.segments.road_classes')
  assert.equal(view.given, false)
  assert.equal(view.mark, 'own')
  assert.deepEqual(form.request(), { preset: null, changes: {}, unset: ['bake.segments.road_classes'], options: {} })
  // a list of fewer classes is a change; a key the checks require cannot be left out
  form.set('bake.segments.road_classes', ['motorway', 'trunk'])
  assert.deepEqual(form.request().changes, { 'bake.segments.road_classes': ['motorway', 'trunk'] })
  assert.throws(() => form.leaveOut('bake.tolerance_m.buildings'), /may not be left out/)
})

test('a key left out in the shipped file shows the value the checks use', () => {
  const form = model()
  const graph = SETTINGS.files.bake.find(e => !e.given && e.may_be_left_out)
  assert.ok(graph, 'a key the shipped file leaves out')
  const view = form.view(graph.path)
  assert.equal(view.given, false)
  assert.ok(same(view.value, graph.when_left_out))
  form.leaveOut(graph.path)
  assert.deepEqual(form.request().unset, [])
})

test('Preset applied and changed', () => {
  const form = model()
  form.set('bake.tiles.margin_m', 6000)
  form.applyPreset(GRID)
  // the form's own changes go with a new preset
  assert.deepEqual(form.request(), { preset: 'grid', changes: {}, unset: [], options: {} })
  form.set('bake.tiles.chunk', 4)
  const mode = form.view('bake.tiles.mode')
  assert.equal(mode.value, 'grid')
  assert.equal(mode.mark, 'preset')
  const chunk = form.view('bake.tiles.chunk')
  assert.equal(chunk.value, 4)
  assert.equal(chunk.mark, 'own')
  assert.deepEqual(form.request(), { preset: 'grid', changes: { 'bake.tiles.chunk': 4 }, unset: [], options: {} })
  assert.deepEqual(form.presetToSave('grid-small'), { name: 'grid-small', changes: { 'bake.tiles.mode': 'grid', 'bake.tiles.chunk': 4 }, unset: [], options: {} })
  // reset goes back to the preset's value, not the shipped one
  form.set('bake.tiles.mode', 'point')
  assert.equal(form.view('bake.tiles.mode').mark, 'own')
  assert.deepEqual(form.request().changes, { 'bake.tiles.chunk': 4, 'bake.tiles.mode': 'point' })
  form.resetPath('bake.tiles.mode')
  assert.equal(form.view('bake.tiles.mode').value, 'grid')
})

test('a preset\'s rows and options under the form\'s own', () => {
  const form = model()
  form.applyPreset({ name: 'tall', changes: { 'bake.buildings.class_height_m.tower': 80 }, unset: ['bake.segments.rail_classes'], options: { bake: { workers: 8 } } })
  const rows = form.view('bake.buildings.class_height_m').rows
  assert.equal(rows.find(r => r.name === 'tower').mark, 'preset')
  assert.equal(form.optionView('bake', 'workers').value, 8)
  assert.equal(form.optionView('bake', 'workers').mark, 'preset')
  form.setRow('bake.buildings.class_height_m', 'tower', 90)
  form.set('bake.segments.rail_classes', ['standard_gauge'])
  form.setOption('bake', 'ids', true)
  assert.deepEqual(form.request(), { preset: 'tall', changes: { 'bake.buildings.class_height_m.tower': 90, 'bake.segments.rail_classes': ['standard_gauge'] }, unset: [], options: { bake: { ids: true } } })
  assert.deepEqual(form.presetToSave('tall-2'), {
    name: 'tall-2',
    changes: { 'bake.buildings.class_height_m.tower': 90, 'bake.segments.rail_classes': ['standard_gauge'] },
    unset: [],
    options: { bake: { workers: 8, ids: true } }
  })
})

test('refusals go on the fields they name, rules beside the fields they tie', () => {
  const form = model()
  const on = form.refusalOn({ message: 'the margin must be at least twice', paths: ['bake.tiles.margin_m', 'bake.heights.reach_m', 'bake.buildings.class_height_m.tower'] })
  assert.deepEqual([...on.keys()], ['bake.tiles.margin_m', 'bake.heights.reach_m', 'bake.buildings.class_height_m'])
  const rules = form.rulesOf('bake.heights.reach_m')
  assert.ok(rules.some(r => r.paths.includes('bake.tiles.margin_m') && /twice/.test(r.text)))
})

test('typed values of each kind', () => {
  const form = model()
  assert.equal(parseValue(form.field('bake.tiles.margin_m'), ' 6000 '), 6000)
  assert.equal(parseValue(form.field('bake.tiles.chunk'), '4'), 4)
  assert.throws(() => parseValue(form.field('bake.tiles.chunk'), '4.5'), /not a whole number/)
  assert.throws(() => parseValue(form.field('bake.tiles.margin_m'), 'six'), /not a number/)
  assert.deepEqual(parseValue(form.field('fetch.retries.pauses_s'), '10, 30 90'), [10, 30, 90])
})

test('the providers as TOML text and back', () => {
  const form = model()
  const providers = form.view('terrain.providers').value
  assert.equal(providers.length, 2)
  const text = providersText(providers)
  assert.match(text, /^\[\[providers\]\]\nname = "gsi"/)
  assert.deepEqual(parseProviders(text), providers)
  // the shipped file's own text reads to the same providers
  const shipped = readFileSync(join(here, '..', 'terrain.toml'), 'utf8')
  const part = shipped.slice(shipped.indexOf('[[providers]]'))
  assert.deepEqual(parseProviders(part), providers)
  assert.throws(() => parseProviders('name = "x"'), /before the first \[\[providers\]\]/)
  assert.throws(() => parseProviders('[[providers]]\nname = "x\n'), /line 2/)
  assert.throws(() => parseProviders('[grid]\ncell_m = 5'), /only \[\[providers\]\]/)
})

// ----------------------------------------------------- the terrain fetch's advice

const fetchOf = (spacing, source, resolution) => ({ recommendation: { spacing_m: spacing, source, resolution_m: resolution } })
const BOSTON = { key: 'boston', name: 'Boston', terrain_fetch: fetchOf(1, 'us1lb', 1) }
const BANGKOK = { key: 'bangkok', name: 'Bangkok', terrain_fetch: fetchOf(40, 'glo30', 30) }

test("Two areas: each area's recommendation beside the field, the finer marked", () => {
  const advice = spacingAdvice([BOSTON, BANGKOK], 5)
  assert.deepEqual(advice.map(a => [a.key, a.spacing, a.source, a.resolution, a.finer, a.none]), [
    ['boston', 1, 'us1lb', 1, false, false],
    ['bangkok', 40, 'glo30', 30, true, false]
  ])
  assert.deepEqual(finerAreas(advice).map(a => a.key), ['bangkok'])
})

test('Recommendation taken: the field holds the value, marked as changed, the file gets 1.0', () => {
  const form = model()
  const [boston] = spacingAdvice([BOSTON], 5)
  form.set('terrain.grid.cell_m', boston.spacing)
  assert.equal(form.view('terrain.grid.cell_m').value, 1)
  assert.equal(form.view('terrain.grid.cell_m').mark, 'own')
  assert.deepEqual(form.request().changes, { 'terrain.grid.cell_m': 1 })
  assert.deepEqual(finerAreas(spacingAdvice([BOSTON], form.view('terrain.grid.cell_m').value)), [])
})

test('a spacing finer than the data never makes the form refuse', () => {
  const form = model()
  form.set('terrain.grid.cell_m', 5)
  form.set('terrain.grid.cell_m', 2)
  assert.deepEqual(form.request().changes, { 'terrain.grid.cell_m': 2 })
  assert.equal(finerAreas(spacingAdvice([BANGKOK], 2)).length, 1)
  assert.equal(finerAreas(spacingAdvice([BANGKOK], 40)).length, 0)
})

test('an area without a terrain fetch is shown as having none', () => {
  const [none, failed, old] = spacingAdvice([
    { key: 'one', name: 'One', terrain_fetch: null },
    { key: 'two', terrain_fetch: { error: { code: 'internal', values: { reason: 'broken manifest' }, paths: [] } } },
    { key: 'three', terrain_fetch: { recommendation: null } }
  ], 5)
  assert.equal(none.none, true)
  assert.match(none.reason, /first terrain fetch/)
  assert.equal(failed.name, 'two')
  assert.match(failed.reason, /broken manifest/)
  assert.match(old.reason, /recorded none/)
  assert.deepEqual(finerAreas([none, failed, old]), [])
})

test('Finer spacing after a fetch: the zoom needed and the force', () => {
  const note = zoomNote({ zoom: { asked: 16, set_by_hand: false, rule: 16 }, needs_force: { asked: 15, now: 16 } })
  assert.equal(note.asked, 16)
  assert.equal(note.byHand, false)
  assert.equal(note.differs, false)
  assert.match(note.forceText, /asked for zoom 15.*give zoom 16.*needs force/)
  assert.equal(zoomNote({ zoom: { asked: 15, set_by_hand: false, rule: 15 }, needs_force: null }).needsForce, null)
})

test("Hand zoom coarser than the rule: shown beside the rule's", () => {
  const note = zoomNote({ zoom: { asked: 15, set_by_hand: true, rule: 16 }, needs_force: null })
  assert.equal(note.byHand, true)
  assert.equal(note.differs, true)
  assert.equal(note.text, 'terrain: the run would fetch zoom 15, set by hand; the rule gives 16')
  const same = zoomNote({ zoom: { asked: 16, set_by_hand: true, rule: 16 } })
  assert.equal(same.differs, false)
  assert.equal(same.text, 'terrain: the run would fetch zoom 16, set by hand')
  assert.equal(zoomNote({ zoom: { asked: 15, set_by_hand: true, rule: null } }).differs, false)
  assert.equal(zoomNote(null), null)
  assert.equal(zoomNote({ recommendation: null }), null)
})

test('what the server tells by codes and figures is worded here', () => {
  assert.equal(refusalText({ code: 'margin', values: { margin: 2000, reach: 1400, held: 150 } }), 'margin_m (2000 m) must cover twice reach_m and held_m (2 × 1400 m + 150 m).')
  // of a server newer than the page
  assert.equal(refusalText({ code: 'new_one', values: { a: 1 } }), 'new_one {"a":1}')
  assert.equal(helpText('help.bake.tiles.chunk', 'x'), 'tiles per chunk side')
  assert.equal(helpText('help.bake.tiles.new', 'the server\'s own'), 'the server\'s own')
})

test('the size warning holds the numbers of the line the commands print', () => {
  // of a line such as "4 workers; the bake takes about 0.53 GB of memory at its peak and about 5 s, ... distortion 0.03 cm per km at 5.0 km ..."
  const tokyo = expectedText({ workers: 4, peak_bytes: 526.4e6, seconds: 4.8, distortion_cm_per_km: 0.0308, farthest_m: 5000, half_unit_cm: 5 })
  assert.match(tokyo[0], /0\.53 GB.* 5 s.*4 workers/)
  assert.match(tokyo[1], /0\.03 cm per km at 5\.0 km from the central meridian\.$/)
  const wide = expectedText({ workers: 1, peak_bytes: 2e9, seconds: 7200, distortion_cm_per_km: 6.04, farthest_m: 70000, half_unit_cm: 5 })
  assert.match(wide[0], /2\.00 GB.* 120 min.*1 worker\)/)
  assert.match(wide[1], /6\.0 cm per km at 70\.0 km .*half the coordinate unit per km \(5 cm\)/)
})

test("the providers' text with zoom set by hand reads back with it", () => {
  const form = model()
  const providers = form.view('terrain.providers').value
  const mapterhorn = providers.find(p => p.name === 'mapterhorn')
  assert.equal(mapterhorn.max_zoom, 16)
  assert.equal('zoom' in mapterhorn, false)
  const text = providersText(providers).replace('max_zoom = 16', 'zoom = 15\nmax_zoom = 16')
  const typed = parseProviders(text)
  assert.equal(typed.find(p => p.name === 'mapterhorn').zoom, 15)
  form.set('terrain.providers', typed)
  assert.equal(form.view('terrain.providers').mark, 'own')
})
