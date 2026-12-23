// What a map needs before it can be drawn, worked out in steps that depend on one another:
// the rows of the files read, the layers merged, the ground, and for every look the buffers
// of its meshes and the fields its materials read. No step touches the page or the graphics
// card, and what one gives can be sent between threads, so that a pool of workers takes them
// side by side (pool.js) and the page only makes meshes and textures of the results
// (scene.js). Steps cut into parts give, put together, what one step would give, value for
// value. Under Node the same steps run one after another.
//
// A result is known by its name. The names begin with what they are for: `plain/`,
// `natural/`, `model/`, `bare/` (without a shade of the terrain: for both looks) or nothing
// (for every look).

import * as THREE from './vendor/three/three.module.js'
import { LAYER_NAMES, ROAD_CLASSES, WATER_LINE_KINDS, asCityFileError, finishCity, joinLayers, openCity, readCityGroups } from './reader.js'
import { joinTerrain, openTerrain, readTerrainBlocks, terrainAnchorProblem } from './terrain.js'
import { SetError, mergeLayers } from './tiles.js'
import { Ground, LEVEL, FACE_COLOUR, buildingBases, cutToGround, levelLine, liftToGround, mergeTerrainTiles, segmentBases, terrainBorderProblem } from './drape.js'
import { buildingGeometry, featuresBySquare } from './mesh.js'
import { CONCRETE, DECK_THICKNESS_M, LIGHT_DECK_THICKNESS_M, ghostStrips, joinPacked, joinSegmentParts, ribbonPieces, segmentClasses, segmentGeometry, segmentPart } from './segments.js'
import { TREE_COLOUR, TREE_HEIGHT_M, TRUNK_COLOUR, greenGeometry, placeTrees, polygonClearance, ribbonClearance } from './green.js'
import { WATER_LINE_WIDTH, waterAreaGeometry, waterLineGeometry } from './water.js'
import { cliffGeometry, wallGeometry } from './walls.js'
import { infrastructureGeometry } from './infrastructure.js'
import { isSurface, landUseGeometry, surfaceClearance } from './landuse.js'
import { markingGeometry } from './markings.js'
import { layerDrawn, treeGrid } from './params.js'
import { reliefPixels } from './landscape.js'
import { LOWEST_M, autoSnowLine } from './snow-line.js'
import { prepareInstances, prepareMesh } from './visibility.js'
import { SMALL_M } from './small.js'

// Above this height a terrain is drawn as high ground by the natural look (as the plain
// look's own bound).
const HIGH_M = 160
// The kind of a line layer's rails (reader.js SEGMENT_KINDS).
const RAIL = 2
// The code of a look, fetched by the first step that needs it.
const lookCode = {
  natural: () => Promise.all([import('./natural.js'), import('./natural-textures.js'), import('./natural-pixels.js')]).then(all => Object.assign({}, ...all)),
  model: () => Promise.all([import('./model-fields.js'), import('./model-paint.js')]).then(all => Object.assign({}, ...all)),
  roads: () => import('./road-room.js'),
  flow: () => import('./water-flow.js')
}

// ------------------------------------------------------------------ layers between threads

const isInt32 = v => typeof v === 'number' && v === (v | 0) && !Object.is(v, -0)

// Whole numbers in as few bytes as they take, whatever array they came in.
function packInts (list) {
  let low = Infinity
  let high = -Infinity
  for (let k = 0; k < list.length; k++) {
    const v = list[k]
    if (v < low) low = v
    if (v > high) high = v
  }
  if (high - low < 65536) {
    const small = new Uint16Array(list.length)
    for (let k = 0; k < list.length; k++) small[k] = list[k] - low
    return { low, ints: small }
  }
  return { low: 0, ints: Int32Array.from(list) }
}
function unpackInts ({ low, ints }, List) {
  const out = new List(ints.length)
  for (let k = 0; k < ints.length; k++) out[k] = ints[k] + low
  return out
}
// the terrain's own grid of whole numbers, unpacked once in every thread
const packHeights = heights => (heights instanceof Int32Array ? packInts(heights) : heights)
const wholes = new WeakMap()
function wholeHeights (heights) {
  if (!heights.ints) return heights
  if (!wholes.has(heights)) wholes.set(heights, unpackInts(heights, Int32Array))
  return wholes.get(heights)
}

// a typed array of 64 bits that holds whole numbers; any other is sent as it is
function packNumbers (list) {
  for (let k = 0; k < list.length; k++) if (!isInt32(list[k])) return list
  return packInts(list)
}

function packColumn (list) {
  if (list.every(isInt32)) return packInts(list)
  if (list.every(v => typeof v === 'boolean')) return { flags: Uint8Array.from(list) }
  if (list.every(v => Array.isArray(v) && v.every(n => typeof n === 'number'))) {
    const values = list.flat()
    return { ends: Uint32Array.from((n => list.map(v => (n += v.length)))(0)), values: (values.every(isInt32) ? Int32Array : Float64Array).from(values) }
  }
  // null here and there among numbers of one kind
  const big = list.some(v => typeof v === 'bigint')
  if (list.every(v => v === null || (big ? typeof v === 'bigint' && BigInt.asUintN(64, v) === v : isInt32(v)))) {
    const given = Uint8Array.from(list, v => Number(v !== null))
    return { given, some: big ? BigUint64Array.from(list, v => v ?? 0n) : Int32Array.from(list, v => v ?? 0) }
  }
  return { list }
}

function unpackColumn ({ low, ints, flags, ends, values, given, some, list }) {
  if (ints) return unpackInts({ low, ints }, Array)
  if (flags) return Array.from(flags, Boolean)
  if (ends) return Array.from(ends, (end, k) => Array.from(values.subarray(k ? ends[k - 1] : 0, end)))
  if (given) return Array.from(given, (yes, k) => (yes ? some[k] : null))
  return list
}

// a list that is null or false nearly everywhere: only what is not
const packFew = (list, none) => {
  const at = []
  list.forEach((v, k) => { if (v !== none) at.push(k) })
  return { length: list.length, none, at: Uint32Array.from(at), values: at.map(k => list[k]) }
}
function unpackFew ({ length, none, at, values }) {
  const list = new Array(length).fill(none)
  at.forEach((k, n) => { list[k] = values[n] })
  return list
}

const FEW = [['anchorStart', null], ['anchorEnd', null], ['anchorless', false]]
const WIDE = ['partOffsets', 'vertexOffsets', 'x', 'y']

/** A layer as small typed arrays, quick to send; `unpackLayer` gives the same layer back. */
export function packLayer (layer) {
  const out = { ...layer, packed: true, columns: {} }
  for (const [name, list] of Object.entries(layer.columns)) out.columns[name] = packColumn(list)
  for (const [key, none] of FEW) if (layer[key]) out[key] = packFew(layer[key], none)
  for (const key of WIDE) if (layer[key] instanceof Float64Array) out[key] = packNumbers(layer[key])
  if (layer.joined) {
    let end = 0
    out.joined = { keys: Uint32Array.from(layer.joined.keys()), ends: Uint32Array.from(layer.joined.values(), bits => (end += bits.length)), bits: Uint8Array.from([...layer.joined.values()].flatMap(bits => [...bits])) }
  }
  return out
}

const unpacked = new WeakMap() // a packed layer -> the layer, unpacked once and only as far as it is read

export function unpackLayer (layer) {
  if (!layer?.packed) return layer
  if (unpacked.has(layer)) return unpacked.get(layer)
  const { packed, ...out } = layer
  const lazy = (object, key, make) => Object.defineProperty(object, key, {
    configurable: true,
    enumerable: true,
    get () {
      const value = make()
      Object.defineProperty(object, key, { value, writable: true, configurable: true, enumerable: true })
      return value
    }
  })
  out.columns = {}
  for (const [name, column] of Object.entries(layer.columns)) lazy(out.columns, name, () => unpackColumn(column))
  for (const [key] of FEW) if (layer[key]) out[key] = unpackFew(layer[key])
  for (const key of WIDE) if (layer[key]?.ints) lazy(out, key, () => unpackInts(layer[key], Float64Array))
  if (layer.joined) {
    const { keys, ends, bits } = layer.joined
    out.joined = new Map(Array.from(keys, (f, k) => [f, bits.slice(k ? ends[k - 1] : 0, ends[k])]))
  }
  unpacked.set(layer, out)
  return out
}

// ------------------------------------------------------------------ small helpers

/** The cell of the natural look's fields, in metres. */
export const siteCell = light => (light ? 8 : 4)

function isSmall (layer, f, unit) {
  let [x0, x1, y0, y1] = [Infinity, -Infinity, Infinity, -Infinity]
  for (let v = layer.vertexOffsets[layer.partOffsets[f]]; v < layer.vertexOffsets[layer.partOffsets[f + 1]]; v++) {
    x0 = Math.min(x0, layer.x[v]); x1 = Math.max(x1, layer.x[v]); y0 = Math.min(y0, layer.y[v]); y1 = Math.max(y1, layer.y[v])
  }
  return Math.max(x1 - x0, y1 - y0) * unit <= SMALL_M && (layer.columns.height_dm?.[f] ?? 0) <= 10 * SMALL_M
}

const every = layer => Array.from({ length: layer.featureCount }, (_, f) => f)
const slice = (list, k, n) => list.slice(Math.floor(list.length * k / n), Math.floor(list.length * (k + 1) / n))

/** The centre lines of the drawn water lines, edge by edge, as `ribbonPieces` gives a road's. */
export function waterLinePieces (layer, unit) {
  const out = []
  if (!layer) return out
  for (let f = 0; f < layer.featureCount; f++) {
    const half = (WATER_LINE_WIDTH[WATER_LINE_KINDS[layer.kind[f]]] || WATER_LINE_WIDTH.unknown) / 2 / unit
    for (let p = layer.partOffsets[f]; p < layer.partOffsets[f + 1]; p++) {
      for (let v = layer.vertexOffsets[p]; v < layer.vertexOffsets[p + 1] - 1; v++) out.push([layer.x[v], layer.y[v], layer.x[v + 1], layer.y[v + 1], half])
    }
  }
  return out
}

/** One template tree, a cone on a short trunk, 8 m tall at size 1. */
export function treeTemplate () {
  const cone = new THREE.ConeGeometry(2.2, 6, 7)
  cone.translate(0, 5, 0)
  const trunk = new THREE.CylinderGeometry(0.35, 0.35, 2, 5)
  trunk.translate(0, 1, 0)
  const positions = new Float32Array([...cone.attributes.position.array, ...trunk.attributes.position.array])
  const normals = new Float32Array([...cone.attributes.normal.array, ...trunk.attributes.normal.array])
  const colours = new Float32Array(positions.length)
  const coneVertices = cone.attributes.position.count
  for (let v = 0; v < positions.length / 3; v++) {
    const c = v < coneVertices ? TREE_COLOUR : TRUNK_COLOUR
    colours.set([c[0] / 255, c[1] / 255, c[2] / 255], 3 * v)
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setIndex([...cone.index.array, ...trunk.index.array.map(i => i + coneVertices)])
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3))
  geometry.setAttribute('color', new THREE.BufferAttribute(colours, 3))
  geometry.scale(TREE_HEIGHT_M / 8, TREE_HEIGHT_M / 8, TREE_HEIGHT_M / 8)
  return geometry
}

// With terrain, ground ribbons and ground markings are drawn level (drape.js `levelLine`).
const levelOption = (surface, light, faceColour = FACE_COLOUR) => ({
  line: (xs, ys, half) => levelLine(xs, ys, surface, half),
  groundAt: (x, y) => surface.heightAt(x, y),
  face: light ? LEVEL.lightFace : LEVEL.face,
  faceColour
})

const dressed = (data, packed = false) => (data.triangles ? { ...data, prepared: prepareMesh({ positions: data.positions, index: data.index, packed }) } : { triangles: 0 })

// The buffers of parts of a building batch one after the other, whatever each vertex holds.
function joinParts (parts) {
  parts = parts.filter(p => p.triangles)
  if (!parts.length) return { triangles: 0 }
  const names = ['positions', 'colours', 'facades', 'rises'].filter(name => parts[0][name])
  const sum = name => parts.reduce((n, p) => n + p[name].length, 0)
  const out = { index: new Uint32Array(sum('index')), triangles: sum('index') / 3 }
  for (const name of names) {
    out[name] = new parts[0][name].constructor(sum(name))
    let at = 0
    for (const part of parts) { out[name].set(part[name], at); at += part[name].length }
  }
  let first = 0
  let at = 0
  for (const part of parts) {
    for (let k = 0; k < part.index.length; k++) out.index[at + k] = part.index[k] + first
    at += part.index.length
    first += part.positions.length / 3
  }
  return out
}

// The k-th of n shares of a flat layer's triangles that take about as long to cut to the
// ground: by the squares of the ground each one's bounds hold.
function share ({ positions, index }, ground, k, n) {
  const count = index.length / 3
  const ends = new Float64Array(count)
  let sum = 0
  for (let t = 0; t < count; t++) {
    const [a, b, c] = [3 * index[3 * t], 3 * index[3 * t + 1], 3 * index[3 * t + 2]]
    const w = Math.max(positions[a], positions[b], positions[c]) - Math.min(positions[a], positions[b], positions[c])
    const h = Math.max(positions[a + 2], positions[b + 2], positions[c + 2]) - Math.min(positions[a + 2], positions[b + 2], positions[c + 2])
    ends[t] = sum += (1 + w / ground.step) * (1 + h / ground.step)
  }
  const at = part => {
    if (part >= n) return count
    const t = ends.findIndex(end => end > sum * part / n)
    return t < 0 ? count : t
  }
  return [at(k), at(k + 1)]
}

// ------------------------------------------------------------------ the steps

/**
 * The steps of one map: { steps: Map name -> step, giver: Map result -> name of its step }.
 * A step: { name, after: names of results, gives: names of results or null (its own name),
 * run (get, context) -> its result (with `gives` one per name), cost: about how long it
 * takes beside the others, once: only one other step reads it }.
 *
 * task: what the page knows once the files are opened, all of it cloneable:
 *   files: per city file { label, groups: [{ layer, length }], terrain: null | { label, blocks } }
 *   unit, origin, extent, header ({ unit_m, settings }), sizeM (a set's tile edge or 0),
 *   terrainStep, nodes (about how many points the drawn ground has),
 *   light (drawn with less memory and fewer triangles),
 *   ownSnow (the snow line of the terrain loaded first, or null), workers,
 *   params: { layers, indoor, hide, colour, treeSteps: { plain, model } }
 * and per file the results `city:<k>` and `terrain:<k>` are given: the files' bytes.
 */
export function planSteps (task) {
  const { unit, origin, extent, header, params, light = false } = task
  const cell = siteCell(light)
  const steps = new Map()
  const giver = new Map()
  const add = (name, after, run, { cost = 10, once = false, gives = null } = {}) => {
    steps.set(name, { name, after: after.filter(Boolean), run, cost, once, gives })
    for (const given of gives || [name]) giver.set(given, name)
    return name
  }
  const terrain = Boolean(task.files[0].terrain)
  const wide = Math.max(1, Math.min(task.workers || 1, 5)) // into how many parts a long step is cut

  // --- the city files

  // consecutive row groups of about equal size; every layer is read, so that damage is told
  const bytes = task.files.reduce((n, f) => n + f.groups.reduce((m, g) => m + g.length, 0), 0)
  const most = Math.max(60000, bytes / (3 * wide))
  const pieces = new Map() // layer code -> per file the names of its pieces
  task.files.forEach((file, k) => {
    let from = 0
    let size = 0
    let part = 0
    file.groups.forEach((group, n) => {
      size += group.length
      if (size < most && n + 1 < file.groups.length) return
      const to = n + 1
      const codes = [...new Set(file.groups.slice(from, to).map(g => g.layer))]
      const names = codes.map(code => `raw:${k}:${part}:${code}`)
      codes.forEach((code, i) => {
        if (!pieces.has(code)) pieces.set(code, task.files.map(() => []))
        pieces.get(code)[k].push(names[i])
      })
      const [a, b] = [from, to]
      add(`raw:${k}:${part}`, [`city:${k}`], async (get, context) => {
        const city = context.city(k)
        const layers = await readCityGroups(city, city.groups.slice(a, b)).catch(error => { throw told(file.label, asCityFileError(error)) })
        return Object.fromEntries(layers.map((layer, i) => [names[i], packLayer(layer)]))
      }, { cost: size / 5000, once: true, gives: names })
      part++
      from = to
      size = 0
    })
  })
  // of what each layer is drawn from, the whole; null: no file holds it
  for (const [code, name] of Object.entries(LAYER_NAMES)) {
    const from = pieces.get(Number(code))
    if (!from && name !== 'segments') continue
    const checked = name === 'segments'
    add(`layer:${name}`, [...(from || []).flat(), ...(checked ? task.files.map((_, k) => `city:${k}`) : []), ...(checked && terrain ? task.files.map((_, k) => `terrain:${k}`) : [])], (get, context) => {
      const cities = []
      task.files.forEach((file, k) => {
        const parts = from ? from[k].map(piece => unpackLayer(get(piece))) : []
        const layers = parts.length ? [joinLayers(parts)] : []
        if (checked) {
          try {
            finishCity(context.city(k).header, layers)
          } catch (error) {
            throw told(file.label, asCityFileError(error))
          }
          if (file.terrain) {
            const problem = terrainAnchorProblem({ header: context.city(k).header, layers }, context.terrain(k).header)
            if (problem) throw new SetError(file.terrain.anchorProblem.replace('%s', () => problem))
          }
        }
        cities.push({ header: { unit_m: unit }, layers })
      })
      const [merged] = mergeLayers(cities, origin)
      return merged ? packLayer(merged) : null
    }, { cost: name === 'buildings' ? 200 : checked ? 330 : 15 })
  }
  const has = name => giver.has(`layer:${name}`)
  const needs = (...names) => names.filter(has).map(name => `layer:${name}`)

  // --- the ground

  if (terrain) {
    const parts = []
    task.files.forEach((file, k) => {
      const n = Math.max(1, Math.min(file.terrain.blocks, task.files.length > 1 ? 1 : 2 * wide))
      for (let q = 0; q < n; q++) {
        parts.push(add(`blocks:${k}:${q}`, [`terrain:${k}`], (get, context) => {
          const at = share => Math.floor(file.terrain.blocks * share / n)
          return readTerrainBlocks(context.terrain(k), at(q), at(q + 1)).catch(error => { throw told(file.terrain.label, asCityFileError(error)) })
        }, { cost: 900 / n, once: true }))
      }
    })
    add('ground', [...parts, ...task.files.map((_, k) => `terrain:${k}`)], (get, context) => {
      let at = 0
      const tiles = task.files.map((file, k) => {
        const own = []
        while (at < parts.length && parts[at].startsWith(`blocks:${k}:`)) own.push(get(parts[at++]))
        try {
          return { i: file.i, j: file.j, terrain: joinTerrain(context.terrain(k), own) }
        } catch (error) {
          throw told(file.terrain.label, asCityFileError(error))
        }
      })
      const problem = task.sizeM ? terrainBorderProblem(tiles) : null
      if (problem) throw new SetError(problem)
      const ground = new Ground(task.sizeM ? mergeTerrainTiles(tiles, task.sizeM) : tiles[0].terrain, task.terrainStep, origin.map(v => v * unit))
      const { heights, ...grid } = ground.grid
      const high = ground.h.some(h => h > HIGH_M)
      const line = high ? task.ownSnow ?? autoSnowLine(ground.h) : null
      return { surface: { ...ground, grid, high, ownSnow: line, climb: high ? line - LOWEST_M : 0 }, heights: packHeights(heights) }
    }, { cost: 60, gives: ['surface', 'heights'] })
  }
  // the ground as the drape takes it; `exact` with the terrain file's own grid, which only
  // what lies level on it reads; `plain` without the shade of its slopes
  const ground = { surface: terrain && 'surface', heights: terrain && 'heights' }
  const surfaceOf = (get, { exact = false, plain = false } = {}) => {
    if (!terrain) return null
    const held = get('surface')
    return Ground.of({ ...held, plain, ...(light && { bend: LEVEL.lightBend }), grid: { ...held.grid, heights: exact ? wholeHeights(get('heights')) : null } })
  }
  const highOf = get => terrain && get('surface').high
  if (terrain) add('relief', ['surface'], get => reliefPixels(surfaceOf(get)), { cost: 15 })
  for (const [name, plain] of [['plain', false], ['bare', true]]) {
    if (!terrain) continue
    add(`${name}/ground`, ['surface'], async get => {
      const surface = surfaceOf(get, { plain })
      const ranges = surface.tileRanges()
      const mesh = ranges ? joinParts(ranges.map(range => surface.mesh(undefined, range))) : surface.mesh()
      // the natural look does not read the colours
      return dressed(plain ? (await lookCode.model()).paintModel(mesh) : mesh)
    }, { cost: 60 })
  }

  // --- roads and rail

  // the looks draw every road as wide as it has room beside its neighbours
  if (has('segments')) {
    add('fitted', ['layer:segments'], async get => {
      const layer = unpackLayer(get('layer:segments'))
      return layer && packLayer((await lookCode.roads()).fitRoads(layer, unit))
    }, { cost: 300 })
  }
  const heights = header.settings?.heights || {}
  const segmentOptions = async (style, get, layer, surface) => {
    const look = style === 'natural' ? await lookCode.natural() : style === 'model' ? await lookCode.model() : null
    const mountain = style === 'model' && look.isMountain(surface)
    return {
      showIndoor: params.indoor,
      thickness: heights.deck_thickness_m ?? DECK_THICKNESS_M,
      lightThickness: heights.light_deck_thickness_m ?? LIGHT_DECK_THICKNESS_M,
      ...(surface && {
        base: f => segmentBases(layer, f, unit, surface),
        groundAt: (x, y) => surface.heightAt(x, y),
        level: levelOption(surface, light, style === 'natural' ? look.NATURAL_FACE : undefined)
      }),
      ...(style === 'model' && { width: s => look.modelRoadWidth(s, mountain), side: s => (s.group === 'rail' ? s.colour : CONCRETE) }),
      ...(style === 'natural' && look.ribbonLook(highOf(get)))
    }
  }
  const segmentsOf = style => (style === 'plain' ? 'layer:segments' : 'fitted')
  for (const style of has('segments') ? ['plain', 'natural', 'model'] : []) {
    const source = segmentsOf(style)
    const plain = style === 'model'
    const n = wide
    const parts = Array.from({ length: n }, (_, k) => add(`${style}/segments:${k}`, [source, ground.surface, ground.heights], async get => {
      const layer = unpackLayer(get(source))
      if (!layer) return null
      const surface = surfaceOf(get, { exact: true, plain })
      const all = every(layer)
      const { tunnels, pieces, ...part } = segmentPart(layer, slice(all, k, n), unit, { ...await segmentOptions(style, get, layer, surface), classes: segmentClasses(layer, all) })
      part.ghosts = ghostStrips(tunnels)
      if (style === 'model') {
        const { paintModel } = await lookCode.model()
        for (const packed of [part.ground, part.level, part.bodies, part.ghosts]) paintModel(packed)
      }
      if (surface) for (const name of ['openings', 'ghosts']) if (part[name].triangles) part[name] = cutToGround(part[name], surface)
      // the same numbers in one array, which is quick to send
      part.pieces = Float64Array.from(pieces.flat())
      return part
    }, { cost: 3200 / n, once: true }))
    add(`${style}/segments`, [...parts, ground.surface], get => {
      const all = parts.map(get)
      if (!all[0]) return null
      const surface = surfaceOf(get)
      const pieces = part => Array.from({ length: part.pieces.length / 5 }, (_, i) => part.pieces.subarray(5 * i, 5 * i + 5))
      const data = joinSegmentParts(all.map(part => ({ ...part, get pieces () { return pieces(part) } })), unit, surface ? (x, y) => surface.heightAt(x, y) : null)
      const { ground: flat, level, ...rest } = data
      return { ...rest, flat: dressed(surface ? level : flat, true), bodies: dressed(data.bodies, true), openings: dressed(data.openings, true), ghosts: dressed(joinPacked(all.map(p => p.ghosts)), true) }
    }, { cost: 150 })
  }
  if (has('segments')) {
    // thin tracks on the beds of the railways
    add('model/tracks', ['fitted', ground.surface, ground.heights], async get => {
      const layer = unpackLayer(get('fitted'))
      if (!layer) return null
      const surface = surfaceOf(get, { exact: true, plain: true })
      const rails = every(layer).filter(f => layer.kind[f] === RAIL)
      const { showIndoor, base, groundAt, level } = await segmentOptions('plain', get, layer, surface)
      const { TRACK_WIDTH_M } = await lookCode.model()
      const lines = segmentGeometry(layer, rails, unit, { showIndoor, width: () => TRACK_WIDTH_M, bare: true, base, groundAt, level })
      return { classes: lines.classes, flat: dressed(surface ? lines.level : lines.ground, true), bodies: dressed(lines.bodies, true) }
    }, { cost: 40 })
    // ground markings, and those of decks
    for (const [name, source] of [['plain/markings', 'layer:segments'], ['bare/markings', 'fitted']]) {
      add(name, [source, ...needs('road_points'), ground.surface, ground.heights], get => {
        const layer = unpackLayer(get(source))
        if (!layer) return null
        const surface = surfaceOf(get, { exact: true })
        const data = markingGeometry(layer, has('road_points') ? unpackLayer(get('layer:road_points')) : null, unit, surface ? f => segmentBases(layer, f, unit, surface) : null, surface ? levelOption(surface, light) : null)
        return { counts: data.counts, flat: dressed(data.ground), decks: dressed(data.decks) }
      }, { cost: 200 })
    }
  }
  // the centre lines of what is drawn on the ground, that nothing may stand on
  const ribbons = (get, source, hidden = []) => {
    const layer = has('segments') && unpackLayer(get(source))
    return layer ? ribbonPieces(layer, every(layer), unit, new Set([...params.hide, ...hidden]), params.indoor) : []
  }

  // --- the flat layers, cut along the ground where there is one

  const cuts = terrain ? Math.max(1, Math.min(wide, Math.ceil(task.nodes / 50000))) : 1
  // `after`: what `build` reads besides the layer; `code`: the code of the look it paints with
  const flat = (name, layerName, plain, build, { parts: n = cuts, code = null, cost = 200 } = {}) => {
    if (!has(layerName)) return
    const source = `layer:${layerName}`
    const make = async (get, k) => {
      const layer = unpackLayer(get(source))
      const data = layer ? build(layer, every(layer), code && await lookCode[code]()) : { triangles: 0 }
      if (!data.triangles || !terrain) return data
      const surface = surfaceOf(get)
      return cutToGround(data, surface, !plain, ...share(data, surface, k, n))
    }
    const after = [source, ground.surface]
    if (n === 1) {
      add(name, after, async get => dressed(await make(get, 0)), { cost })
      return
    }
    const parts = Array.from({ length: n }, (_, k) => add(`${name}:${k}`, after, get => make(get, k), { cost: cost / n, once: true }))
    add(name, parts, get => {
      const all = parts.map(get).filter(p => p.triangles)
      return dressed(all.length ? joinPacked(all) : { triangles: 0 })
    }, { cost: 20 })
  }
  for (const [name, plain] of [['plain', false], ['bare', true]]) {
    flat(`${name}/water_areas`, 'water_areas', plain, (layer, all) => waterAreaGeometry(layer, all, unit))
    flat(`${name}/water_lines`, 'water_lines', plain, (layer, all) => waterLineGeometry(layer, all, unit), { parts: 1, cost: 30 })
  }
  for (const [kind, surfaces] of [['base', false], ['surface', true]]) {
    flat(`plain/land:${kind}`, 'land_use', false, (layer, all) => landUseGeometry(layer, all, unit, surfaces))
    flat(`natural/land:${kind}`, 'land_use', true, (layer, all, { landLook }) => landUseGeometry(layer, all, unit, surfaces, landLook(layer, unit)), { code: 'natural' })
    flat(`model/land:${kind}`, 'land_use', true, (layer, all, { paintModel }) => paintModel(landUseGeometry(layer, all, unit, surfaces)), { code: 'model' })
  }
  for (const [kind, forest] of [['meadow', false], ['forest', true]]) {
    flat(`plain/green:${kind}`, 'green_areas', false, (layer, all) => greenGeometry(layer, all, unit, forest))
    // the natural look does not read the colours
    flat(`bare/green:${kind}`, 'green_areas', true, (layer, all, { paintModel }) => paintModel(greenGeometry(layer, all, unit, forest)), { code: 'model' })
  }
  for (const [style, plain] of [['plain', false], ['natural', true], ['model', true]]) {
    const painted = style === 'model' ? { code: 'model' } : {}
    const paint = (data, look) => (look ? look.paintModel(data) : data)
    // cliffs: a band on the ground, drawn like a flat layer
    flat(`${style}/cliffs`, 'walls', plain, (layer, all, look) => paint(cliffGeometry(layer, all, unit), look), { parts: 1, cost: 40, ...painted })
    flat(`${style}/works`, 'infrastructure', plain, (layer, all, look) => paint(infrastructureGeometry(layer, unit).flat, look), { parts: 1, cost: 10, ...painted })
  }

  // --- what stands

  for (const style of ['plain', 'model']) {
    const paint = async data => (style === 'model' ? (await lookCode.model()).paintModel(data) : data)
    const lifted = (get, data) => (terrain && data.triangles ? liftToGround(data, surfaceOf(get)) : data)
    if (has('walls')) {
      add(`${style}/walls`, ['layer:walls', ground.surface], async get => {
        const layer = unpackLayer(get('layer:walls'))
        const data = layer ? lifted(get, await paint(wallGeometry(layer, every(layer), unit))) : { triangles: 0, walls: null }
        return { ...dressed(data), walls: data.walls }
      }, { cost: 15 })
    }
    // only the large structures are drawn (infrastructure.js); the rest is read and counted
    if (has('infrastructure')) {
      add(`${style}/structures`, ['layer:infrastructure', ground.surface], async get => {
        const layer = unpackLayer(get('layer:infrastructure'))
        if (!layer) return null
        const built = infrastructureGeometry(layer, unit)
        const out = { counts: built.counts }
        for (const name of ['lines', 'towers']) out[name] = dressed(lifted(get, await paint(built[name])))
        return out
      }, { cost: 15 })
    }
  }
  // buildings, in the order of the squares of the map; `task.shore` is the water of a whole
  // map when this one is a tile of it
  // drawn light, the small ones are apart, so that they can be left out from afar
  const ordered = (layer, small) => {
    const all = featuresBySquare(layer, unit, origin).flatMap(([, features]) => features)
    return light ? all.filter(f => isSmall(layer, f, unit) === small) : all
  }
  const batch = (name, after, cost, make, small = false) => {
    if (!has('buildings')) return
    if (light && !small) batch(`${name}/small`, after, cost / 2, make, true)
    const n = wide
    const parts = Array.from({ length: n }, (_, k) => add(`${name}:${k}`, ['layer:buildings', ground.surface, ...after], async get => {
      const layer = unpackLayer(get('layer:buildings'))
      if (!layer) return { triangles: 0 }
      const surface = surfaceOf(get)
      return make(get, layer, slice(ordered(layer, small), k, n), surface ? buildingBases(layer, unit, surface) : null)
    }, { cost: cost / n, once: true }))
    add(name, parts, get => dressed(joinParts(parts.map(get))), { cost: 80 })
  }
  batch('plain/buildings', [], 700, (get, layer, features, bases) => buildingGeometry(layer, features, unit, params.colour, bases))
  batch('natural/buildings', [], 750, async (get, layer, features, bases) => (await lookCode.natural()).naturalBuildings(layer, features, unit, bases, origin, highOf(get)))
  batch('model/buildings', ['model/shore'], 2800, async (get, layer, features, bases) => {
    const { wet, extent: over = extent } = get('model/shore')
    return (await lookCode.model()).modelBuildingPart({ layer, features, unit, origin, bases, wet, extent: over })
  })
  if (has('green_areas')) {
    // the template trees of the plain look: their grid is the viewer's (?treestep=), counted
    // from the system's origin whatever the scene origin
    add('plain/trees', [...needs('green_areas', 'segments', 'water_areas', 'buildings', 'land_use', 'water_lines'), ground.surface], get => {
      const drawn = name => (has(name) && layerDrawn(params.layers, name) ? unpackLayer(get(`layer:${name}`)) : null)
      const green = unpackLayer(get('layer:green_areas'))
      const tests = []
      if (drawn('segments')) tests.push(ribbonClearance(ribbons(get, 'layer:segments')))
      for (const name of ['water_areas', 'buildings']) if (drawn(name)) tests.push(polygonClearance(drawn(name), every(drawn(name))))
      // no tree on a pitch, playground, plaza or parking lot, drawn or not
      const landUse = has('land_use') && unpackLayer(get('layer:land_use'))
      if (landUse) tests.push(surfaceClearance(landUse))
      if (drawn('water_lines')) tests.push(ribbonClearance(waterLinePieces(drawn('water_lines'), unit)))
      const trees = green ? placeTrees(green, every(green), treeGrid(params.treeSteps.plain, header), (x, y) => tests.some(t => t(x, y)), origin) : []
      if (!trees.length) return { count: 0 }
      const surface = surfaceOf(get)
      const matrices = new Float32Array(16 * trees.length)
      const matrix = new THREE.Matrix4()
      trees.forEach((t, n) => {
        matrix.makeScale(t.size, t.size, t.size)
        matrix.setPosition(t.x * unit, surface ? surface.heightAt(t.x * unit, t.y * unit) : 0, -t.y * unit)
        matrix.toArray(matrices, 16 * n)
      })
      const template = treeTemplate()
      template.computeBoundingBox()
      const { min, max } = template.boundingBox
      return { count: trees.length, matrices, prepared: prepareInstances(matrices, [...min.toArray(), ...max.toArray()]) }
    }, { cost: 400 })
  }

  // --- the fields of the natural look

  const drawnLayer = (get, name) => (has(name) && layerDrawn(params.layers, name) ? unpackLayer(get(`layer:${name}`)) : null)
  add('natural/water', needs('water_areas', 'water_lines'), async get => {
    const { siteWater } = await lookCode.natural()
    return siteWater(extent, unit, { water: drawnLayer(get, 'water_areas'), waterLines: waterLinePieces(drawnLayer(get, 'water_lines'), unit) }, cell)
  }, { cost: 250 })
  add('natural/built', needs('buildings'), async get => {
    const { built, tones, foot, storeys } = (await lookCode.natural()).siteBuilt(extent, unit, { buildings: drawnLayer(get, 'buildings'), origin }, cell)
    return { 'natural/built': built, 'natural/tones': tones, 'natural/foot': foot, 'natural/storeys': storeys }
  }, { cost: 300, once: true, gives: ['natural/built', 'natural/tones', 'natural/foot', 'natural/storeys'] })
  add('natural/houses', ['natural/built'], async get => (await lookCode.natural()).siteHouses(extent, get('natural/built'), cell), { cost: 150 })
  add('natural/plots', ['natural/tones'], async get => (await lookCode.natural()).siteLots(extent, get('natural/tones'), cell), { cost: 250 })
  add('natural/feet', ['natural/foot'], async get => (await lookCode.natural()).siteWalls(extent, get('natural/foot'), cell), { cost: 80 })
  add('natural/crowd', ['natural/storeys'], async get => (await lookCode.natural()).siteCrowd(get('natural/storeys')), { cost: 30 })
  add('natural/ways', [has('segments') && 'fitted'], async get => {
    const { siteWays, PAVED } = await lookCode.natural()
    return siteWays(extent, unit, layerDrawn(params.layers, 'segments') ? ribbons(get, 'fitted', ['rail', ...Object.values(ROAD_CLASSES).filter(name => !PAVED.has(name))]) : [], cell)
  }, { cost: 300 })
  add('natural/woods', ['natural/water', 'natural/houses', has('segments') && 'fitted', ...needs('green_areas', 'land_use', 'water_lines'), ground.surface], async get => {
    const { siteWoods, Raster, CELL_M } = await lookCode.natural()
    const surfaces = has('land_use') ? unpackLayer(get('layer:land_use')) : null
    const { wood, free } = siteWoods(extent, unit, {
      green: drawnLayer(get, 'green_areas'),
      surfaces: surfaces && { layer: surfaces, keep: f => isSurface(surfaces, f) },
      ribbons: layerDrawn(params.layers, 'segments') ? ribbons(get, 'fitted') : [],
      waterLines: waterLinePieces(drawnLayer(get, 'water_lines'), unit),
      ...get('natural/water'),
      ...get('natural/houses')
    }, cell)
    const cells = new Raster(extent, cell)
    // the squares that hold forest at all, so that the others are never walked
    const squares = new Set()
    for (let k = 0; k < free.length; k++) {
      if (free[k]) squares.add(`${Math.floor((cells.x0 + (k % cells.w + 0.5) * cells.cell) / CELL_M)},${Math.floor((cells.y0 + (Math.floor(k / cells.w) + 0.5) * cells.cell) / CELL_M)}`)
    }
    // the soft edge of the woods, only where the forest climbs to a tree line
    return { wood, free, squares, inside: terrain && get('surface').climb ? cells.blur(wood, 26) : null }
  }, { cost: 350 })
  add('natural/site', ['natural/water', 'natural/houses', 'natural/plots', 'natural/feet', 'natural/crowd', 'natural/ways', 'natural/woods', ...needs('trees')], async get => {
    const { joinSite } = await lookCode.natural()
    const trees = drawnLayer(get, 'trees')
    const mapped = trees ? every(trees).map(f => [trees.x[f] * unit, trees.y[f] * unit]) : []
    const { data, lots, crowd } = joinSite(extent, { ...get('natural/water'), ...get('natural/houses'), lot: get('natural/plots'), walls: get('natural/feet'), crowd: get('natural/crowd'), way: get('natural/ways'), ...get('natural/woods') }, mapped, cell)
    const { free, squares, inside } = get('natural/woods')
    return { data, lots, crowd, forest: free, squares, inside, mapped: trees && mapped }
  }, { cost: 80 })
  if (terrain) add('natural/edge', ['surface'], async get => dressed((await lookCode.natural()).naturalEdge(surfaceOf(get))), { cost: 5 })
  // what is the same for every map
  add('natural/noise', [], async () => (await lookCode.natural()).noisePixels(), { cost: 30 })
  add('natural/canopy', [], async () => (await lookCode.natural()).canopyPixels(), { cost: 40 })
  add('natural/leaves', [], async () => { const { boughPixels, sprayPixels } = await lookCode.natural(); return [boughPixels(), sprayPixels()] }, { cost: 60 })
  const TILES = 6 // the most layers a set of tiled materials has
  const tiles = Array.from({ length: TILES }, (_, k) => add(`natural/material:${k}`, [ground.surface], async get => {
    const { materialLayer, materialLayers } = await lookCode.natural()
    return k < materialLayers(highOf(get)) ? materialLayer(highOf(get), k) : null
  }, { cost: 300, once: true }))
  add('natural/material', tiles, get => {
    const layers = tiles.map(get).filter(Boolean)
    const out = new Uint8Array(layers.reduce((n, l) => n + l.length, 0))
    layers.reduce((at, l) => { out.set(l, at); return at + l.length }, 0)
    return out
  }, { cost: 5 })

  // --- the fields of the model look

  const model = (name, after, run, cost) => add(`model/${name}`, after, async get => run(get, await lookCode.model()), { cost })
  const whole = (get, name) => (has(name) ? unpackLayer(get(`layer:${name}`)) : null)
  if (terrain) {
    model('terrain', ['surface'], (get, m) => m.terrainPixels(surfaceOf(get)), 300)
    model('rock', ['surface'], (get, m) => (m.isMountain(surfaceOf(get)) ? m.rockPixels(surfaceOf(get), get('surface').climb) : null), 150)
  }
  model('deep', needs('buildings'), (get, m) => m.deepField({ buildings: whole(get, 'buildings'), unit, extent }), 350)
  model('kerb', [has('segments') && 'fitted', ground.surface], (get, m) => {
    const segments = has('segments') && unpackLayer(get('fitted'))
    return segments && !(terrain && m.isMountain(surfaceOf(get))) ? m.kerbField({ segments, unit, extent }) : null
  }, 350)
  if (terrain) {
    model('covers', ['surface', ...needs('land_use', 'green_areas')], (get, m) => (m.isMountain(surfaceOf(get)) ? m.coverFields({ landUse: drawnLayer(get, 'land_use'), green: drawnLayer(get, 'green_areas'), unit, extent }) : { cover: null, tint: null }), 300)
  }
  model('shore', [...needs('water_areas', 'water_lines'), ground.surface], (get, m) => m.shoreFields({ areas: whole(get, 'water_areas'), lines: whole(get, 'water_lines'), unit, extent, mountain: terrain && m.isMountain(surfaceOf(get)) }), 350)
  const bands = wide
  const crowns = Array.from({ length: bands }, (_, k) => add(`model/crowns:${k}`, ['model/shore', terrain && 'model/rock', has('segments') && 'fitted', ...needs('green_areas', 'trees', 'buildings', 'land_use', 'water_lines'), ground.surface], async get => {
    const surface = surfaceOf(get)
    return (await lookCode.model()).crownPart({
      green: drawnLayer(get, 'green_areas'),
      mapped: drawnLayer(get, 'trees'),
      buildings: whole(get, 'buildings'),
      landUse: whole(get, 'land_use'),
      cover: [...ribbons(get, 'fitted'), ...waterLinePieces(whole(get, 'water_lines'), unit)],
      spacing: treeGrid(params.treeSteps.model, header),
      unit,
      extent,
      origin,
      surface,
      climb: terrain ? get('surface').climb : 0,
      rock: terrain ? get('model/rock') : null,
      shore: get('model/shore')
    }, k, bands)
  }, { cost: 2000 / bands, once: true }))
  add('model/crowns', crowns, async get => (await lookCode.model()).joinCrowns(crowns.map(get)), { cost: 40 })

  // --- moving water, without and with parted currents

  for (const variant of [1, 2]) {
    add(`flow:${variant}`, [...needs('water_areas', 'water_lines'), ground.surface], async get => {
      const surface = surfaceOf(get)
      return (await lookCode.flow()).flowField({ extent, offset: origin.map(v => v * unit), unit, areas: drawnLayer(get, 'water_areas'), lines: drawnLayer(get, 'water_lines'), heightAt: surface ? (x, y) => surface.heightAt(x, y) : null, parted: variant === 2 })
    }, { cost: 350 })
  }
  add('flow/pattern', [], async () => (await lookCode.flow()).patternPixels(256), { cost: 40 })

  return { steps, giver }
}

const told = (label, error) => (label ? new Error(`${label}: ${error.message}`) : error)

/** The results a look is drawn from (scene.js), of a map with this plan. `style`: null the
 * plain look; `mountain`: the model look paints the slopes on the ground itself; `part`: a
 * tile of a map whose own fields and trees are used. */
export function lookNeeds (plan, { style = null, flow = 0, markings = false, trees = true, layers = null, colour = 'default', mountain = false, part = false }) {
  const own = style || 'plain'
  const flatOf = style ? 'bare' : 'plain'
  const drawn = (name, ...results) => (layerDrawn(layers, name) ? results : [])
  const painted = colour === 'default' ? own : 'plain'
  const list = [
    'surface', 'relief', `${flatOf}/ground`,
    ...drawn('buildings', `${painted}/buildings`, `${painted}/buildings/small`),
    ...drawn('segments', `${own}/segments`, style === 'model' && 'model/tracks', markings && `${flatOf}/markings`),
    ...drawn('water_areas', `${flatOf}/water_areas`),
    ...drawn('water_lines', `${flatOf}/water_lines`),
    ...drawn('land_use', !mountain && `${own}/land:base`, `${own}/land:surface`),
    ...drawn('green_areas', !(style === 'model' && mountain) && `${flatOf}/green:meadow`, !(style === 'model' && mountain) && `${flatOf}/green:forest`, !style && trees && 'plain/trees'),
    ...drawn('walls', `${own}/cliffs`, `${style === 'model' ? 'model' : 'plain'}/walls`),
    ...drawn('infrastructure', `${own}/works`, `${style === 'model' ? 'model' : 'plain'}/structures`)
  ]
  if (style === 'natural' && !part) list.push('natural/site', 'natural/edge', 'natural/noise', 'natural/canopy', 'natural/leaves', 'natural/material')
  if (style === 'model' && !part) list.push('model/terrain', 'model/rock', 'model/deep', 'model/kerb', 'model/covers', 'model/shore', trees && 'model/crowns')
  if (style && flow && !part) list.push(`flow:${flow}`, 'flow/pattern')
  return list.filter(name => name && plan.giver.has(name))
}

// ------------------------------------------------------------------ running a step

/** Runs steps of one map where it is asked to: in a worker, or on the page without one. What
 * a step reads is given with it or was given before. */
export class StepRunner {
  constructor (task) {
    this.plan = planSteps(task)
    this.held = new Map()
    this.opened = new Map()
    const open = (kind, make) => k => {
      const name = `${kind}:${k}`
      if (!this.opened.has(name)) this.opened.set(name, make(this.held.get(name)))
      return this.opened.get(name)
    }
    this.context = { city: open('city', openCity), terrain: open('terrain', openTerrain) }
  }

  give (given) {
    for (const [name, value] of Object.entries(given)) this.held.set(name, value)
  }

  drop (names) {
    for (const name of names) this.held.delete(name)
  }

  /** What a step reads, as it is held here. */
  reads (name) { return this.plan.steps.get(name).after.map(read => this.held.get(read)) }

  /** The results of a step by their names. */
  async run (name) {
    const step = this.plan.steps.get(name)
    const value = await step.run(result => {
      if (!this.held.has(result)) throw new Error(`step ${name} reads ${result}, which it does not name`)
      return this.held.get(result)
    }, this.context)
    return step.gives ? value : { [name]: value }
  }
}

/**
 * What many steps read is not copied to every thread by the page, which would keep them all
 * waiting: the thread that made it puts its numbers into a Blob, the page passes on only the
 * handle, and each thread that needs it reads them for itself.
 */
const SHARED = /^(layer:(buildings|segments)|fitted|heights)$/
const ARRAYS = { Uint8Array, Int8Array, Uint16Array, Int16Array, Uint32Array, Int32Array, Float32Array, Float64Array, BigInt64Array, BigUint64Array }

/** Results as they leave a worker: { sent, blocks }. */
export function pass (results, held) {
  const shared = {}
  const own = {}
  for (const [name, value] of Object.entries(results)) (value && SHARED.test(name) ? shared : own)[name] = value
  const out = handOver(own, held)
  for (const [name, value] of Object.entries(shared)) {
    const parts = []
    let at = 0
    const walk = v => {
      if (!v || typeof v !== 'object') return v
      if (ArrayBuffer.isView(v)) {
        const gap = (8 - at % 8) % 8
        if (gap) parts.push(new Uint8Array(gap))
        const place = { array: v.constructor.name, at: at += gap, length: v.length }
        parts.push(v)
        at += v.byteLength
        return place
      }
      if (Array.isArray(v)) return v.some(x => x && typeof x === 'object') ? v.map(walk) : v
      if (v instanceof Map || v instanceof Set) return v
      return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)]))
    }
    const shape = walk(value)
    out.sent[name] = { shape, blob: new Blob(parts) }
  }
  return out
}

/** What a worker was given, with what came as a Blob read. */
export async function receive (given) {
  const out = {}
  await Promise.all(Object.entries(given).map(async ([name, value]) => {
    if (!(value?.blob instanceof Blob)) {
      out[name] = value
      return
    }
    const buffer = await value.blob.arrayBuffer()
    const walk = v => {
      if (!v || typeof v !== 'object') return v
      if (typeof v.array === 'string') return new ARRAYS[v.array](buffer, v.at, v.length)
      if (Array.isArray(v)) return v.some(x => x && typeof x === 'object') ? v.map(walk) : v
      if (v instanceof Map || v instanceof Set) return v
      return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)]))
    }
    out[name] = walk(value.shape)
  }))
  return out
}

// the memory blocks a value holds
function blocksOf (value, found = new Set()) {
  if (!value || typeof value !== 'object') return found
  if (ArrayBuffer.isView(value)) found.add(value.buffer)
  else if (value instanceof ArrayBuffer) found.add(value)
  else if (Array.isArray(value)) { if (value.some(v => v && typeof v === 'object')) for (const v of value) blocksOf(v, found) } else if (value instanceof Map) for (const v of value.values()) blocksOf(v, found)
  else if (!(value instanceof Set)) for (const v of Object.values(value)) blocksOf(v, found)
  return found
}

/** The memory blocks a result holds, to hand them over instead of copying them. A view of a
 * part of a larger block is copied first, so that the rest is not sent. What it shares with
 * `held`, which is still needed here, is copied by the sending. */
export function handOver (results, held = null) {
  const blocks = new Set()
  const staying = blocksOf(held)
  const walk = value => {
    if (!value || typeof value !== 'object') return value
    if (ArrayBuffer.isView(value)) {
      if (value.byteLength !== value.buffer.byteLength) value = value.slice()
      if (!staying.has(value.buffer)) blocks.add(value.buffer)
      return value
    }
    if (value instanceof Map) return new Map([...value].map(([k, v]) => [k, walk(v)]))
    if (value instanceof Set || value instanceof ArrayBuffer) return value
    if (Array.isArray(value)) return value.some(v => v && typeof v === 'object') ? value.map(walk) : value
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, walk(v)]))
  }
  const sent = walk(results)
  return { sent, blocks: [...blocks] }
}
