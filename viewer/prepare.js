// What a map needs before it can be drawn, worked out in steps that depend on one another:
// the rows of the files read, the layers merged, the ground, and for every look the buffers
// of its meshes and the fields its materials read. No step touches the page or the graphics
// card, and what one gives can be sent between threads, so that a pool of workers takes them
// side by side (pool.js) and the page only makes meshes and textures of the results
// (scene.js). Steps cut into parts give, put together, what one step would give, value for
// value. Under Node the same steps run one after another.
//
// A result is known by its name. The names begin with what they are for: `plain/`,
// `natural/`, `model/`, `city/` (what every look draws alike, with kinds in place of colours,
// paints.js) or nothing (what the others are made of).

import { Few, Flags, lengthOf, listOf, Lists, mostly, Nulls, pickRows, Some } from './lists.js'
import { THREE } from './three-of-page.js'
import { LAYER_NAMES, ROAD_CLASSES, WATER_LINE_KINDS, asCityFileError, finishCity, joinLayers, openCity, readCityGroups } from './reader.js'
import { readPacked, tableOf } from './columns.js'
import { joinTerrain, openTerrain, readTerrainBlocks, terrainAnchorProblem } from './terrain.js'
import { SetError, mergeLayers } from './tiles.js'
import { FACE_KIND, GROUND_KIND, bodyKinds, kindOf, roadKind, toKinds } from './paints.js'
import { FITTED, besideBodies, looksOf, packSpots, spotGrid, widthsOf } from './roads.js'
import { Joints, STATED, whoGoesOn, withChosen, withoutBreaks } from './joints.js'
import { decksOf, withDecks, withStreets } from './junctions.js'
import { deckFloors, floorsOf } from './deck-floor.js'
import { deckGround } from './deck-ground.js'
import { meetingPoints, onAdded, tablesOfParts, withAdded, withoutAdded } from './meets.js'
import { Ground, LEVEL, FACE_COLOUR, carriedBases, cutGrid, cutToGround, levelLine, liftToGround, mergeTerrainTiles, segmentBases, terrainBorderProblem } from './drape.js'
import { boxesOf, buildingGeometry, featuresBySquare, housesSkyline, ranksOf } from './mesh.js'
import { gridOf, groundOf, streetGround, streetsOf, watersOf } from './shape.js'
import { buildingStands, inSteps } from './houses.js'
import { Skyline } from './skyline.js'
import { wideByte, withBesides } from './thin.js'
import { joinBlocks, roofTable, selectBlocks } from './blocks.js'
import { CONCRETE, DECK_THICKNESS_M, LIGHT_DECK_THICKNESS_M, ghostStrips, joinPacked, joinRibbons, joinSegmentParts, ribbonClearance, ribbonNumbers, segmentClasses, segmentGeometry, segmentPart } from './segments.js'
import { inRings, pavedRings, standingTrees, waysOf, TRUNK } from './trunks.js'
import { polygonClearance, Standing, TREE_COLOUR, TREE_HEIGHT_M, TRUNK_COLOUR, greenGeometry, treesOf } from './green.js'
import { SQUARE_M, WATER_LINE_WIDTH, waterAreaGeometry, waterLineGeometry, waterTest, waterTriangles } from './water.js'
import { cliffGeometry, parapetWalls, wallGeometry } from './walls.js'
import { infrastructureGeometry } from './infrastructure.js'
import { isSurface, landUseGeometry, surfacesOf } from './landuse.js'
import { markingGeometry } from './markings.js'
import { layerDrawn, treeGrid } from './params.js'
import { reliefPixels } from './landscape.js'
import { LOWEST_M, autoSnowLine } from './snow-line.js'
import { placesOf, prepareInstances, prepareMesh } from './visibility.js'
import { blocksOf, free, freeBut } from './free.js'
import { openingsOf, undersidesOf, withFeet } from './openings.js'
import { Grow, kept } from './grow.js'
import { inUse } from './lean.js'
import { halved, withLevels } from './levels.js'
import { Squares } from './raster.js'
import { SMALL_M, blockCounts, blockGrid, cellAt } from './detail.js'

// Above this height a terrain is drawn as high ground by the natural look (as the plain
// look's own bound).
const HIGH_M = 160
// The kind of a line layer's rails (reader.js SEGMENT_KINDS).
const RAIL = 2
// What it costs to put the bridges together and to stand them on their piers: the last step before a picture, which one thread
// does. So their parts come before the ribbons, at which the others work meanwhile.
const PIERS_COST = 500
const HOUSES_M = 40 // m, the squares the houses are sorted into to ask what stands at a place
const BENEATH_M = 8 // m beside a deck over which its ridge falls
const SUPPORT = 4 // the first kind of road points that are what a bridge stands on
// The number of the road and rail layer (reader.js LAYER_NAMES).
const SEGMENTS = 2
const BUILDINGS = 1
/** What the results of the simpler level of the ground and what lies on it are named after. */
export const FAR = '~far'
// How many times wider the simpler ground's squares are.
const FAR_STEP = 2
// The part of the ground that may lie farther off than the simpler level's stated error.
const FAR_SHARE = 0.01
// The code of a look, fetched by the first step that needs it.
const lookCode = {
  natural: () => Promise.all([import('./natural.js'), import('./natural-textures.js'), import('./natural-pixels.js')]).then(all => Object.assign({}, ...all)),
  model: () => Promise.all([import('./model-fields.js'), import('./model-paint.js'), import('./model-buildings.js')]).then(all => Object.assign({}, ...all)),
  roads: () => import('./road-room.js'),
  widths: () => import('./street-widths.js'),
  flow: () => import('./water-flow.js')
}

// ------------------------------------------------------------------ layers between threads

const isInt32 = v => typeof v === 'number' && v === (v | 0) && !Object.is(v, -0)

// Whole numbers in as few bytes as they take, whatever array they came in.
export function packInts (list) {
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
// the terrain's own grid of whole numbers, read as it is packed (drape.js `surfaceAt`)
const packHeights = heights => (heights instanceof Int32Array ? packInts(heights) : heights)
const wholeHeights = heights => (heights.ints ? { heights: heights.ints, low: heights.low } : { heights })

// a typed array of 64 bits that holds whole numbers; any other is sent as it is
function packNumbers (list) {
  for (let k = 0; k < list.length; k++) if (!isInt32(list[k])) return list
  return packInts(list)
}

// `List.from(list, f)` holds every number as an object of its own until it is through
function filled (List, list, f) {
  const out = new List(list.length)
  for (let k = 0; k < out.length; k++) out[k] = f(list[k], k)
  return out
}

function packColumn (list) {
  if (list instanceof Lists) {
    const { ends, values } = list.flat()
    return { ends, values: values instanceof Int32Array ? values : (values.every(isInt32) ? Int32Array : Float64Array).from(values) }
  }
  if (list instanceof Flags) return { flags: Uint8Array.from(list) }
  if (list instanceof Nulls) return { given: new Uint8Array(list.length), some: new Int32Array(list.length) }
  if (list instanceof Some) return { given: list.given, some: list.some }
  if (list.every(isInt32)) return packInts(list)
  if (list.every(v => typeof v === 'boolean')) return { flags: Uint8Array.from(list) }
  if (list.every(v => Array.isArray(v) && v.every(n => typeof n === 'number'))) {
    const values = list.flat()
    return { ends: Uint32Array.from((n => list.map(v => (n += v.length)))(0)), values: (values.every(isInt32) ? Int32Array : Float64Array).from(values) }
  }
  // null here and there among numbers of one kind
  const big = list.some(v => typeof v === 'bigint')
  if (list.every(v => v === null || (big ? typeof v === 'bigint' && BigInt.asUintN(64, v) === v : isInt32(v)))) {
    const given = filled(Uint8Array, list, v => Number(v !== null))
    return { given, some: big ? filled(BigUint64Array, list, v => v ?? 0n) : filled(Int32Array, list, v => v ?? 0) }
  }
  return { list }
}

function unpackColumn ({ low, ints, flags, ends, values, given, some, list }) {
  if (ints) return unpackInts({ low, ints }, Int32Array)
  if (flags) return new Flags(flags)
  if (ends) return new Lists(ends, values)
  if (given) return given.includes(1) ? new Some(given, some) : new Nulls(given.length)
  return list
}

// a list that is null or false nearly everywhere: only what is not, and nothing where that is all of it
const packFew = (list, none) => {
  const at = []
  list.forEach((v, k) => { if ((v ?? none) !== none) at.push(k) })
  return at.length ? { length: list.length, none, at: Uint32Array.from(at), values: at.map(k => list[k]) } : undefined
}
function unpackFew ({ length, none, at, values }) {
  const list = mostly(length, none)
  at.forEach((k, n) => { list[k] = values[n] })
  return list
}

const FEW = [['anchorStart', null], ['anchorEnd', null], ['anchorless', false]]
const WIDE = ['partOffsets', 'vertexOffsets', 'x', 'y']

/** A layer as small typed arrays, quick to send; `unpackLayer` gives the same layer back. */
export function packLayer (layer) {
  const out = { ...layer, packed: true, columns: {} }
  for (const [name, list] of Object.entries(layer.columns)) out.columns[name] = packColumn(list)
  for (const [key, none] of FEW) {
    const few = layer[key] && packFew(layer[key], none)
    if (few) out[key] = few
    else delete out[key]
  }
  for (const key of WIDE) if (layer[key] instanceof Float64Array || layer[key] instanceof Int32Array) out[key] = packNumbers(layer[key])
  if (layer.joined) {
    let end = 0
    out.joined = { keys: Uint32Array.from(layer.joined.keys()), ends: Uint32Array.from(layer.joined.values(), bits => (end += bits.length)), bits: Uint8Array.from([...layer.joined.values()].flatMap(bits => [...bits])) }
  }
  if (layer.added) out.added = { keys: Uint32Array.from(layer.added.keys()), places: packColumn([...layer.added.values()]) }
  if (layer.rides) out.rides = { vertices: Uint32Array.from(layer.rides.keys()), places: Float64Array.from([...layer.rides.values()].flat()) }
  return out
}

/** Some features of a layer, in the given order, as a layer of their own. */
export function cutLayer (layer, features) {
  const n = features.length
  const partOffsets = new Int32Array(n + 1)
  features.forEach((f, k) => { partOffsets[k + 1] = partOffsets[k] + layer.partOffsets[f + 1] - layer.partOffsets[f] })
  const parts = new Uint32Array(partOffsets[n]) // the number each part had
  features.forEach((f, k) => { for (let p = partOffsets[k]; p < partOffsets[k + 1]; p++) parts[p] = layer.partOffsets[f] + p - partOffsets[k] })
  const vertexOffsets = new Int32Array(parts.length + 1)
  parts.forEach((p, k) => { vertexOffsets[k + 1] = vertexOffsets[k] + layer.vertexOffsets[p + 1] - layer.vertexOffsets[p] })
  const [x, y] = [layer.x, layer.y].map(list => {
    const out = new list.constructor(vertexOffsets[parts.length])
    // number by number: most rings have a handful
    for (let k = 0; k < parts.length; k++) for (let v = layer.vertexOffsets[parts[k]], to = vertexOffsets[k], end = vertexOffsets[k + 1]; to < end; v++, to++) out[to] = list[v]
    return out
  })
  const out = { ...layer, featureCount: n, partOffsets, vertexOffsets, x, y, columns: {} }
  for (const key of ['block', 'kind']) if (layer[key]) out[key] = pickRows(layer[key], features)
  for (const key of ['roles', 'cutStart', 'cutEnd']) if (layer[key]) out[key] = pickRows(layer[key], parts)
  for (const [key, none] of FEW) {
    if (!layer[key]) continue
    const rows = key === 'anchorless' ? features : parts
    out[key] = mostly(rows.length, none)
    rows.forEach((row, k) => { if (layer[key][row]) out[key][k] = layer[key][row] })
  }
  for (const [name, column] of Object.entries(layer.columns)) out.columns[name] = pickRows(column, features)
  const own = map => {
    const out = new Map()
    features.forEach((f, k) => { if (map.has(f)) out.set(k, map.get(f)) })
    return out
  }
  if (layer.joined) out.joined = own(layer.joined)
  if (layer.carried) {
    out.carried = new Map()
    parts.forEach((p, k) => {
      for (let v = layer.vertexOffsets[p], to = vertexOffsets[k]; v < layer.vertexOffsets[p + 1]; v++, to++) if (layer.carried.has(v)) out.carried.set(to, layer.carried.get(v))
    })
  }
  return out
}

// The first place of an ascending list that holds `value` or more.
function lowest (list, value) {
  let [low, high] = [0, list.length]
  while (low < high) {
    const middle = (low + high) >> 1
    if (list[middle] < value) low = middle + 1
    else high = middle
  }
  return low
}

// The rows of some stretches of a list, where each begins and ends one after another, in one list of its kind.
function rowsOf (list, stretches) {
  let to = 0
  for (let i = 0; i < stretches.length; i += 2) to += stretches[i + 1] - stretches[i]
  const out = new list.constructor(to)
  to = 0
  for (let i = 0; i < stretches.length; i += 2) {
    const a = stretches[i]
    const b = stretches[i + 1]
    // of the lines a part meets most stand alone: a view of each would be an object for a number or two
    if (b - a > 100 && ArrayBuffer.isView(list)) out.set(list.subarray(a, b), to)
    else for (let k = a, at = to; k < b; k++, at++) out[at] = list[k]
    to += b - a
  }
  return out
}

// The same of what packColumn gives.
function cutColumn ({ low, ints, flags, ends, values, given, some, list }, stretches) {
  if (ints) return { low, ints: rowsOf(ints, stretches) }
  if (flags) return { flags: rowsOf(flags, stretches) }
  if (ends) {
    const own = rowsOf(ends, stretches)
    const lists = stretches.map(a => (a ? ends[a - 1] : 0))
    let k = 0
    let before = 0
    for (let i = 0; i < stretches.length; i += 2) {
      for (let row = stretches[i]; row < stretches[i + 1]; row++) own[k++] += before - lists[i]
      before += lists[i + 1] - lists[i]
    }
    return { ends: own, values: rowsOf(values, lists) }
  }
  if (given) return { given: rowsOf(given, stretches), some: rowsOf(some, stretches) }
  return { list: rowsOf(list, stretches) }
}

/** The features `from` to before `to` of a packed layer, and after them those of the list `more`, as a packed layer of
 * their own (`cutLayer`), array by array: a step cut into parts is given no more of a city than its part. */
export function cutPacked (layer, from, to, more = []) {
  const at = (list, k) => (list.ints ? list.ints[k] + list.low : list[k])
  let lines = new Uint32Array(2 + 2 * more.length)
  lines.set([from, to])
  let count = 2
  for (let k = 0; k < more.length; k++) {
    const f = more[k]
    if (count > 2 && lines[count - 1] === f) lines[count - 1]++
    else {
      lines[count++] = f
      lines[count++] = f + 1
    }
  }
  lines = lines.slice(0, count)
  const parts = lines.map(f => at(layer.partOffsets, f))
  const vertices = parts.map(p => at(layer.vertexOffsets, p))
  const slice = (list, stretches) => (list.ints ? { low: list.low, ints: rowsOf(list.ints, stretches) } : rowsOf(list, stretches))
  // offsets begin at 0 again
  const offsets = (list, stretches) => {
    let k = 0
    for (let n = 0; n < stretches.length; n += 2) k += stretches[n + 1] - stretches[n]
    const out = new Int32Array(1 + k)
    k = 0
    for (let n = 0; n < stretches.length; n += 2) for (let i = stretches[n]; i < stretches[n + 1]; i++, k++) out[k + 1] = out[k] + at(list, i + 1) - at(list, i)
    return { low: 0, ints: out }
  }
  const out = { ...layer, added: null, rides: null, featureCount: to - from + more.length, partOffsets: offsets(layer.partOffsets, lines), vertexOffsets: offsets(layer.vertexOffsets, parts), x: slice(layer.x, vertices), y: slice(layer.y, vertices), columns: {} }
  for (const key of ['block', 'kind']) if (layer[key]) out[key] = rowsOf(layer[key], lines)
  for (const key of ['roles', 'cutStart', 'cutEnd']) if (layer[key]) out[key] = rowsOf(layer[key], parts)
  for (const [name, column] of Object.entries(layer.columns)) out.columns[name] = cutColumn(column, lines)
  // of an ascending list of numbers those in the stretches, by where they lie there; and which of them they are
  const among = (list, stretches) => {
    const [found, numbers] = [new Grow(Uint32Array), new Grow(Uint32Array)]
    let k = 0
    for (let s = 0; s < stretches.length; s += 2) {
      const a = stretches[s]
      const i = lowest(list, a)
      const j = lowest(list, stretches[s + 1])
      if (j > i) found.push2(i, j)
      for (let n = i; n < j; n++) numbers.push(list[n] - a + k)
      k += stretches[s + 1] - a
    }
    return [found.take(), numbers.take(), k]
  }
  for (const [key] of FEW) {
    if (!layer[key]) continue
    const [found, numbers, length] = among(layer[key].at, key === 'anchorless' ? lines : parts)
    out[key] = { length, none: layer[key].none, at: numbers, values: rowsOf(layer[key].values, found) }
  }
  if (layer.joined) {
    const { keys, ends, bits } = layer.joined
    const own = { keys: new Grow(Uint32Array), ends: new Grow(Uint32Array), bits: new Grow(Uint8Array) }
    const others = new Map(Array.from(more, (f, k) => [f, to - from + k]))
    keys.forEach((f, k) => {
      const number = f >= from && f < to ? f - from : others.get(f)
      if (number === undefined) return
      own.keys.push(number)
      for (let i = k ? ends[k - 1] : 0; i < ends[k]; i++) own.bits.push(bits[i])
      own.ends.push(own.bits.length)
    })
    out.joined = { keys: own.keys.take(), ends: own.ends.take(), bits: own.bits.take() }
  }
  if (layer.carried) {
    const [found, numbers] = among(layer.carried.vertices, vertices)
    out.carried = { vertices: numbers, bases: rowsOf(layer.carried.bases, found) }
  }
  return out
}

/** The heights of the ground some vertices stand on because the deck they lie on does (`carried` of drape.js), from
 * { vertices, bases }. */
const carriedOf = ({ vertices, bases }) => new Few(vertices, k => bases[k])

const unpacked = new WeakMap() // a packed layer -> the layer, unpacked once and only as far as it is read

// The memory of what was unpacked of a value here, which nobody else holds.
function unpackedBlocks (value) {
  const out = []
  const layer = value && typeof value === 'object' ? unpacked.get(value) : null
  // only what was read is there; reading a getter would make it
  if (layer) for (const key of WIDE) out.push(Object.getOwnPropertyDescriptor(layer, key)?.value)
  return out
}

/** What was unpacked of a layer goes, and its memory with it; the packed one stays. */
export function repacked (value) {
  const layer = value && unpacked.get(value)
  if (!layer) return
  const own = key => Object.getOwnPropertyDescriptor(layer.columns, key)?.value
  freeBut(value, unpackedBlocks(value), Object.keys(layer.columns).map(own).filter(ArrayBuffer.isView))
  unpacked.delete(value)
}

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
  for (const key of WIDE) if (layer[key]?.ints) lazy(out, key, () => (layer[key].ints instanceof Int32Array ? layer[key].ints : unpackInts(layer[key], Int32Array)))
  if (layer.joined) {
    const { keys, ends, bits } = layer.joined
    out.joined = new Few(keys, k => bits.slice(k ? ends[k - 1] : 0, ends[k]))
  }
  if (layer.added) {
    const { keys, places } = layer.added
    lazy(out, 'added', () => { const lists = unpackColumn(places); return new Few(keys, k => listOf(lists, k)) })
  }
  if (layer.rides) {
    const { vertices, places } = layer.rides
    out.rides = new Few(vertices, k => places.subarray(3 * k, 3 * k + 3))
  }
  if (layer.carried) out.carried = carriedOf(layer.carried)
  unpacked.set(layer, out)
  return out
}

// ------------------------------------------------------------------ small helpers

const ROOM_M = 60 // farther than any road reaches to a side

/** The cell of the natural look's fields, in metres. */
export const siteCell = light => (light ? 8 : 4)

function isSmall (layer, f, unit, boxes) {
  return Math.max(boxes[4 * f + 2] - boxes[4 * f], boxes[4 * f + 3] - boxes[4 * f + 1]) * unit <= SMALL_M && (layer.columns.height_dm?.[f] ?? 0) <= 10 * SMALL_M
}

/** Whether a result of a step is read by one other alone, so that it can be handed over. */
export const readOnce = (step, name) => step?.once === true || Boolean(step?.once && step.once.test(name))

const every = layer => new Uint32Array(layer.featureCount).map((_, f) => f)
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

// The box around `treeTemplate`, low x, y, z and high: the thread that places the trees makes no geometry.
export const TREE_BOX = [-2.144841432571411, 0, -1.9821314811706543, 2.144841432571411, 8, 2.200000047683716]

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
  line: (xs, ys, half, rests = null) => levelLine(xs, ys, surface, half, rests),
  groundAt: (x, y) => surface.heightAt(x, y),
  surfaceAt: (x, y) => surface.surfaceAt(x, y),
  margin: LEVEL.margin,
  face: light === 'far' ? LEVEL.farFace : light ? LEVEL.lightFace : LEVEL.face,
  pathFace: light === 'far' ? LEVEL.farFace : LEVEL.pathFace,
  ...(light === true && { cut: LEVEL.lightCut }),
  faceColour,
  ...(surface.blocks && { cellAt: (x, y) => cellAt(surface.blocks, x, y) })
})

// `blocks`: the grid of what lies on the ground in blocks (detail.js)
const dressed = (data, packed = false, blocks = null) => {
  if (!data.triangles) return { triangles: 0 }
  const { cells, ...rest } = data
  return { ...rest, ...(blocks && { blocks }), ...(packed && blocks && cells && { cells }), prepared: prepareMesh({ positions: data.positions, index: data.index, packed, grid: blocks || null, cells }) }
}

/** By blocks how far 99 of 100 points of the full ground lie from the simpler one, and the lowest and
 * highest of them: { errors, lows, highs }. */
export function measureBlocks (ground, coarse, blocks) {
  const [w, h] = blockCounts(blocks)
  const [errors, lows, highs] = [0, Infinity, -Infinity].map(v => new Float32Array(w * h).fill(v))
  const wide = 2 * Math.round(blocks.size / ground.step)
  for (let b = 0; b < w * h; b++) {
    const off = []
    const [i0, j0] = [b % w * wide, Math.floor(b / w) * wide]
    for (let j = j0; j <= Math.min(j0 + wide, ground.ny - 1); j++) {
      for (let i = i0; i <= Math.min(i0 + wide, ground.nx - 1); i++) {
        const y = ground.node(i, j)
        lows[b] = Math.min(lows[b], y)
        highs[b] = Math.max(highs[b], y)
        off.push(Math.abs(y - coarse.heightAt(ground.x0 + i * ground.step, ground.y0 + j * ground.step)))
      }
    }
    errors[b] = Math.max(LEVEL.farBend, Float32Array.from(off).sort()[Math.floor((1 - FAR_SHARE) * (off.length - 1))])
  }
  return { errors, lows, highs }
}

// A gap between two blocks of different levels lower than this is not closed, in metres.
const GAP_M = 0.15
/**
 * The mesh of the ground with a cell for every triangle and, along the borders of the blocks, narrow
 * walls that hang from it as far down as the two levels may lie apart there, so that no gap shows
 * where a block in full meets a simpler one. `far`: the simpler ground, where the mesh is of it.
 */
export function withSkirts (mesh, surface, full, far = null) {
  const { blocks } = full
  const other = far ? full : null
  const { step, nx, ny, x0, y0 } = surface
  const wide = 2 * Math.round(blocks.size / step) // squares of a block
  const cells = new Grow(Uint32Array)
  const { positions, colours, index } = mesh
  for (let i = 0; i < index.length; i += 3) {
    const [a, b, c] = [3 * index[i], 3 * index[i + 1], 3 * index[i + 2]]
    cells.push(cellAt(blocks, (positions[a] + positions[b] + positions[c]) / 3, -(positions[a + 2] + positions[b + 2] + positions[c + 2]) / 3))
  }
  const more = { positions: new Grow(Float32Array), colours: new Grow(Uint8Array), index: new Grow(Uint32Array) }
  const base = positions.length / 3
  // how far the levels lie apart along one side of a square: the full one has a point in its middle
  const apart = (xa, ya, xb, yb) => {
    const ground = other ?? full
    const at = (x, y) => ground.h[Math.min(ground.ny - 1, Math.round((y - ground.y0) / ground.step)) * ground.nx + Math.min(ground.nx - 1, Math.round((x - ground.x0) / ground.step))]
    if (far) return Math.abs(at((xa + xb) / 2, (ya + yb) / 2) - (at(xa, ya) + at(xb, yb)) / 2)
    // of the full ground the simpler square this side is half of
    const along = xa !== xb
    const long = 2 * step
    const s = along ? Math.floor((xa - x0) / long + 1e-6) * long + x0 : Math.floor((ya - y0) / long + 1e-6) * long + y0
    const [p, q] = along ? [[s, ya], [s + long, ya]] : [[xa, s], [xa, s + long]]
    return Math.abs(at((p[0] + q[0]) / 2, (p[1] + q[1]) / 2) - (at(...p) + at(...q)) / 2)
  }
  const nodeColour = (i, j) => 3 * (j * nx + i)
  const whole = !surface.tiles // the nodes come first
  const side = (i, j, di, dj, inX, inY) => {
    const [xa, ya, xb, yb] = [x0 + i * step, y0 + j * step, x0 + (i + di) * step, y0 + (j + dj) * step]
    const gap = apart(xa, ya, xb, yb)
    if (gap < GAP_M) return
    const n = base + more.positions.length / 3
    const [ha, hb] = [surface.h[j * nx + i], surface.h[(j + dj) * nx + i + di]]
    const deep = 1.2 * gap + 0.2
    more.positions.push3(xa, ha, -ya)
    more.positions.push3(xb, hb, -yb)
    more.positions.push3(xb, hb - deep, -yb)
    more.positions.push3(xa, ha - deep, -ya)
    for (const [u, v] of [[i, j], [i + di, j + dj], [i + di, j + dj], [i, j]]) {
      const k = whole ? nodeColour(u, v) : 0
      more.colours.push3(colours[k], colours[k + 1], colours[k + 2])
    }
    more.index.push3(n, n + 1, n + 2)
    more.index.push3(n, n + 2, n + 3)
    const cell = cellAt(blocks, (xa + xb) / 2 + inX, (ya + yb) / 2 + inY)
    cells.push2(cell, cell)
  }
  const e = step / 4
  for (let j = 0; j < ny - 1; j++) for (let i = wide; i < nx - 1; i += wide) for (const s of [-e, e]) side(i, j, 0, 1, s, 0)
  for (let j = wide; j < ny - 1; j += wide) for (let i = 0; i < nx - 1; i++) for (const s of [-e, e]) side(i, j, 1, 0, 0, s)
  const added = more.index.length
  const joined = (a, grown) => { const b = grown.take(); const out = new a.constructor(a.length + b.length); out.set(a); out.set(b, a.length); return out }
  return { ...mesh, positions: joined(positions, more.positions), colours: joined(colours, more.colours), index: joined(index, more.index), cells: cells.take(), triangles: (index.length + added) / 3 }
}

// The buffers of parts of a building batch one after the other, whatever each vertex holds.
function joinParts (parts) {
  parts = parts.filter(p => p.triangles)
  if (!parts.length) return { triangles: 0 }
  const names = ['positions', 'colours'].filter(name => parts[0][name])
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
 * takes beside the others, once: only one other step reads it (a pattern: of its results those it fits),
 * follows: the step whose thread should run it as well, with what that one made and without waiting for the
 * page (pool.js), or null, last: that thread ends with it, and another
 * takes its place (pool.js) }.
 *
 * task: what the page knows once the files are opened, all of it cloneable:
 *   files: per city file { label, groups: [{ layer, length }], terrain: null | { label, blocks } }, and
 *     `table` (columns.js `tableOf`) and its `header`, without which every thread opens the file itself
 *   unit, origin, extent, header ({ unit_m, settings }), sizeM (a set's tile edge or 0),
 *   terrainStep, nodes (about how many points the drawn ground has),
 *   light (drawn with less memory and fewer triangles),
 *   far (whether a simpler level of the ground and what lies on it can be made),
 *   ownSnow (the snow line of the terrain loaded first, or null), workers,
 *   fitted (whether the result of that name is given from the map before),
 *   params: { layers, indoor, hide, colour, treeSteps: { plain, model } }
 * and per file the results `city:<k>` and `terrain:<k>` are given: the files' bytes.
 */
export function planSteps (task) {
  const { unit, origin, extent, header, params, light = false } = task
  const cell = siteCell(light)
  // the ribbons and the decks of a map drawn light take fewer bytes; those of a set of tiles are put together
  // on the page, which reads them (assembly.js)
  const ofRibbons = (get, data) => (light && !task.sizeM ? packSpots(data, spotGrid(extent, task.files[0].terrain ? get('surface').h : null)) : withBesides(data))
  const steps = new Map()
  const giver = new Map()
  const add = (name, after, run, { cost = 10, once = false, gives = null, follows = null, last = false } = {}) => {
    steps.set(name, { name, after: after.filter(Boolean), run, cost, once, gives, follows, last })
    for (const given of gives || [name]) giver.set(given, name)
    return name
  }
  const terrain = Boolean(task.files[0].terrain)
  const wide = Math.max(1, Math.min(task.workers || 1, 5)) // into how many parts a long step is cut
  const standingParts = Math.max(1, Math.ceil(wide / 2))
  const lanes = Math.min(wide, 4) // the roads, the longest way to the first picture: a part for each worker
  const cutsFor = (name, n) => Array.from({ length: n }, (_, k) => `${name}:${k}`)
  const cuts = cutsFor('fitted/part', lanes)
  const nothing = names => Object.fromEntries(names.map(name => [name, null]))
  const houseParts = ['houses/order', ...cutsFor('houses/large', wide), ...cutsFor('houses/small', wide)]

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
        const layers = readPacked(get(`city:${k}`), file.table ?? tableOf(context.city(k)), a, b, packInts) ??
          (await readCityGroups(context.city(k), context.city(k).groups.slice(a, b)).catch(error => { throw told(file.label, asCityFileError(error)) })).map(packLayer)
        return Object.fromEntries(layers.map((layer, i) => [names[i], layer]))
      }, { cost: size / 5000, once: true, gives: names })
      part++
      from = to
      size = 0
    })
  })
  // the mapped trees, whose rows end a road (road-room.js)
  const besideRoads = pieces.has(Number(Object.keys(LAYER_NAMES).find(code => LAYER_NAMES[code] === 'trees'))) && 'layer:trees'
  const rowsOf = get => (besideRoads ? unpackLayer(get(besideRoads)) : null)
  // of what each layer is drawn from, the whole; null: no file holds it
  for (const [code, name] of Object.entries(LAYER_NAMES)) {
    const from = pieces.get(Number(code))
    if (!from && name !== 'segments') continue
    const checked = name === 'segments'
    const after = [...(from || []).flat(), ...(checked && besideRoads ? [besideRoads] : []), ...(checked ? task.files.map((file, k) => (file.header ? null : `city:${k}`)) : []), ...(checked && terrain ? task.files.map((_, k) => `terrain:${k}`) : [])]
    const make = (get, context) => {
      const cities = []
      const headerOf = k => task.files[k].header ?? context.city(k).header
      task.files.forEach((file, k) => {
        const parts = from ? from[k].map(piece => unpackLayer(get(piece))) : []
        const layers = parts.length ? [joinLayers(parts)] : []
        if (checked) {
          try {
            finishCity(headerOf(k), layers)
          } catch (error) {
            throw told(file.label, asCityFileError(error))
          }
          if (file.terrain) {
            const problem = terrainAnchorProblem({ header: headerOf(k), layers }, context.terrain(k).header)
            if (problem) throw new SetError(file.terrain.anchorProblem.replace('%s', () => problem))
          }
        }
        cities.push({ header: { unit_m: unit }, layers })
      })
      const [merged] = mergeLayers(cities, origin)
      const out = merged ? packLayer(merged) : null
      const arrays = ({ x, y, partOffsets, vertexOffsets, roles, block, kind, columns }) => [x, y, partOffsets, vertexOffsets, roles, block, kind, columns]
      freeBut([out, (from || []).flat().map(get)], merged && arrays(merged), cities.flatMap(city => city.layers.map(arrays)))
      return out
    }
    if (checked && !task.fitted) {
      // The roads are the longest way to the first picture: what is made of them alone is made by the thread that has
      // them, one step after the other (`fitted`), and does not wait for a page that stands still for its shaders.
      add('layer:segments', after, (get, context) => {
        const segments = make(get, context)
        const given = unpackLayer(segments)
        if (!given) return { 'layer:segments': segments, meets: null }
        // the pieces would lie beside all that follows; others read them too
        ;(from || []).flat().map(get).forEach(repacked)
        const table = meetingPoints(given, unit)
        return { 'layer:segments': segments, meets: { table, who: whoGoesOn(given, unit, table) } }
        // (more than all that makes the ground: it begins before that, for the roads are cut when both are there)
      }, { cost: 420, gives: ['layer:segments', 'meets'], once: /^meets$/ })
    } else if (name === 'buildings' && !task.fitted) {
      // and the houses, whose parts are what the other threads work at until the roads are there
      add('layer:buildings', after, (get, context) => {
        const layer = make(get, context)
        // the pieces are read for the widths of the streets too, maybe by this thread
        ;(from || []).flat().map(get).forEach(repacked)
        return { 'layer:buildings': layer, ...housesOf(layer) }
      }, { cost: 350, gives: ['layer:buildings', ...houseParts], once: /^houses.*:/ })
    } else add(`layer:${name}`, after, make, { cost: name === 'buildings' ? 200 : checked ? 170 : 15 })
  }
  const has = name => giver.has(`layer:${name}`)
  const needs = (...names) => names.filter(has).map(name => `layer:${name}`)
  // which points are junctions of streets, for the step that sets the trees
  const planted = has('trees') || has('green_areas')
  const streets = planted ? ['fitted/streets'] : []

  // the roads as the pieces of the files have them, for what is not to wait for their layer and all that is made of it
  const lines = pieces.get(SEGMENTS) ?? []
  const roadsOf = get => mergeLayers(lines.map(names => ({ header: { unit_m: unit }, layers: names.length ? [joinLayers(names.map(name => unpackLayer(get(name))))] : [] })), origin)[0]
  // (nine megabytes, which would lie in the thread until its collector comes)
  const dropRoads = (get, roads, out) => {
    const given = lines.flat().map(get)
    freeBut([out, given], roads)
    given.forEach(repacked)
  }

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
    // The roads the ground is shaped for (shape.js) are read from the pieces of the files: the layer of them comes with
    // all that is made of it, for which nothing that lies on the ground is to wait.
    if (lines.flat().length) {
      add('streets', task.fitted ? ['layer:segments'] : lines.flat(), get => {
        const roads = task.fitted ? unpackLayer(get('layer:segments'))
          : roadsOf(get)
        const streets = roads ? streetsOf(roads, unit) : null
        // the water asks for the low bridges alone: the rest, ten megabytes, goes to one thread and does not stay on the page
        const out = { streets, 'streets/lows': streets && copied(streets.lows).sent }
        if (!task.fitted) dropRoads(get, roads, out)
        return out
      }, { cost: 100, gives: ['streets', 'streets/lows'], once: /^streets/ })
    }
    // the grid of the whole, and what is known of it before it is shaped: whether it is high ground, and its snow
    add('terrain', [...parts, ...task.files.map((_, k) => `terrain:${k}`)], (get, context) => {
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
      if (problem) throw Object.assign(new Error(problem), { damaged: true })
      const { sources, ...whole } = task.sizeM ? mergeTerrainTiles(tiles, task.sizeM) : tiles[0].terrain
      const { h } = new Ground(whole, task.terrainStep, origin.map(v => v * unit))
      const high = h.some(h => h > HIGH_M)
      const line = high ? task.ownSnow ?? autoSnowLine(h) : null
      const out = { terrain: whole, high: { high, ownSnow: line, climb: high ? line - LOWEST_M : 0 } }
      freeBut(out, tiles.map(({ terrain }) => [terrain.heights, terrain.sources]), sources)
      return out
    }, { cost: 60, gives: ['terrain', 'high'], once: /^terrain$/ })
    // shaped for its water and for its streets side by side, and the mesh laid through both
    const metres = origin.map(v => v * unit)
    add('waters', ['terrain', ...needs('water_areas', 'water_lines'), giver.has('streets') && 'streets/lows'], get => {
      const layer = name => (has(name) && unpackLayer(get(`layer:${name}`))) || null
      return watersOf(gridOf(get('terrain'), metres), layer('water_areas'), layer('water_lines'), unit, giver.has('streets') ? get('streets/lows') : null)
    }, { cost: 150, once: true })
    add('ways', ['terrain', giver.has('streets') && 'streets'], get => {
      const { heights, ...rest } = get('terrain')
      return { ...streetGround(gridOf(get('terrain'), metres), giver.has('streets') ? get('streets') : null), terrain: rest }
    }, { cost: 200, once: true, follows: 'terrain' })
    add('ground', ['high', 'ways', 'waters'], get => {
      const ground = groundOf(get('ways').terrain, task.terrainStep, metres, get('ways'), get('waters'), light ? 0 : undefined)
      const { heights, ...grid } = ground.grid
      const out = { surface: { ...ground, grid, ...get('high'), ...(task.far && { blocks: blockGrid(ground) }) }, heights: packHeights(heights) }
      freeBut(out, heights)
      return out
    }, { cost: 200, gives: ['surface', 'heights'], follows: 'ways' })
    // the simpler ground, and by blocks how far most of the full one lies from it
    if (task.far) {
      add('surface' + FAR, ['surface'], get => {
        const surface = get('surface')
        const ground = Ground.of(surface)
        const coarse = ground.coarser(FAR_STEP)
        return { ...surface, ...coarse, measure: measureBlocks(ground, coarse, surface.blocks) }
      }, { cost: 30 })
    }
  }
  // the ground as the drape takes it; `exact` with the terrain file's own grid, which only
  // what lies level on it reads; `plain` without the shade of its slopes
  const ground = { surface: terrain && 'surface', heights: terrain && 'heights' }
  // a second level of the ground and of what lies on it, for a map seen from afar
  const levels = terrain && task.far ? ['', FAR] : ['']
  const surfaceOf = (get, { exact = false, plain = false, level = '' } = {}) => {
    if (!terrain) return null
    const held = get('surface' + level)
    return Ground.of({ ...held, plain, ...(light && { bend: LEVEL.lightBend }), ...(level && { bend: LEVEL.farBend }), grid: { ...held.grid, ...(exact === true ? wholeHeights(get('heights')) : exact || { heights: null }) } })
  }
  const highOf = get => terrain && get('surface').high
  // how high the ground reaches, on which the page lays what stands (skyline.js)
  add('city/skyline', [ground.surface], get => {
    const skyline = new Skyline(extent)
    if (terrain) skyline.ground(surfaceOf(get))
    else skyline.raise(extent[0], -extent[3], extent[2], -extent[1], 0)
    return { ...skyline }
  }, { cost: 15 })
  if (terrain) add('relief', ['surface'], get => reliefPixels(surfaceOf(get)), { cost: 15 })
  // What all the looks draw alike is made once: `city/`, with kinds in place of colours (paints.js).
  const lies = data => (data.triangles ? { ...data, paint: terrain ? 'lying' : 'standing' } : data)
  const stands = data => (data.triangles ? { ...data, paint: 'standing' } : data)
  for (const level of terrain ? levels : []) {
    add('city/ground' + level, ['surface', level && 'surface' + level], get => {
      const surface = surfaceOf(get, { level })
      const ranges = surface.tileRanges()
      const mesh = lies(ranges ? joinParts(ranges.map(range => surface.mesh(GROUND_KIND, range, true))) : surface.mesh(GROUND_KIND, null, true))
      const whole = surface.blocks ? withSkirts(mesh, surface, get('surface'), level && get('surface' + level)) : mesh
      freeBut(whole, mesh)
      // the points of the finer squares come after all others, but are drawn between them
      return inUse(dressed(whole, false, surface.blocks))
    }, { cost: 60 })
  }

  // --- roads and rail

  // the looks draw every road as wide as it has room beside its neighbours
  // Without the joints that would break an outer edge in a look as it is drawn; and what each part of the two
  // steps after it reads of the roads, so that not every thread holds all of them and the whole grid of the
  // terrain: its own lines first, and those they meet.
  const cutRoads = async (get, layer, packed, meets, surface, carried) => {
    const all = every(layer)
    const classes = segmentClasses(layer, all)
    if (carried) layer.carried = carriedOf(carried)
    const [looks, under] = [(await fittedLooks(layer, surface)).slice(0, 2), groundUnder(layer, surface)]
    const table = withoutBreaks(layer, unit, withAdded(meets, layer), looks, under)
    // what each way does at a point is that of the fitted roads, which every look draws
    const out = { joints: { ...meets, roles: table.roles, square: table.square, joined: table.joined, raised: null, carried } }
    const bounds = Array.from({ length: lanes + 1 }, (_, part) => Math.floor(all.length * part / lanes)) // as `slice`
    const whole = withStreets(layer, table, unit)
    out.joints.onDecks = decksOf(whole)
    // the two looks that share their bridges have one floor, the plain one its own (`plain/floors`)
    const floors = light && deckFloors(layer, unit, whole, looks.slice(0, 1), under.baseOf)
    if (planted) out['fitted/streets'] = { streets: whole.streets, ahead: whole.ahead }
    const tables = tablesOfParts(whole, layer, bounds)
    cuts.forEach((name, k) => {
      const [from, to] = [bounds[k], bounds[k + 1]]
      const { list, ...own } = tables[k]
      const cut = cutPacked({ ...packed, carried }, from, to, list.subarray(to - from))
      if (light) own.floors = floorsOf(floors, layer, from, to)
      out[name] = { layer: cut, own: to - from, table: own, classes, grid: surface && cutGrid(surface, unpackLayer(cut), unit) }
    })
    freeBut([out, meets], table)
    return out
  }
  if (has('segments')) {
    // How wide the streets are, by the lines beside them and then by the houses (street-widths.js): by the time their layer is there.
    const houses = task.fitted ? (has('buildings') ? ['layer:buildings'] : []) : (pieces.get(BUILDINGS) ?? []).flat()
    // (From the pieces of the roads, put together once more: that is short, and the fitting of the roads, which waits for it, is on the longest way.)
    add('streets/kerbs', task.fitted ? ['layer:segments'] : lines.flat(), async get => {
      const roads = task.fitted ? unpackLayer(get('layer:segments')) : roadsOf(get)
      const out = roads ? (await lookCode.widths()).besideLines(roads, unit) : null
      if (!task.fitted) dropRoads(get, roads, out)
      return out
    }, { cost: 200, once: true })
    add('streets/widths', ['streets/kerbs', ...houses], async get => {
      const kerbs = get('streets/kerbs')
      const out = kerbs && (await lookCode.widths()).besideHouses(kerbs, unit, houses.map(name => unpackLayer(get(name))), task.fitted ? [0, 0] : origin)
      if (!task.fitted) houses.map(get).forEach(repacked)
      return out
    }, { cost: 90, once: true, follows: 'streets/kerbs', last: light && !task.fitted }) // (as `fitted/cuts`)
    add('fitted', ['layer:segments', 'streets/widths', besideRoads], async get => {
      const given = unpackLayer(get('layer:segments'))
      if (!given) return null
      const layer = (await lookCode.roads()).fitRoads(given, unit, rowsOf(get), get('streets/widths'))
      const out = packLayer(layer)
      freeBut(out, layer.x, layer.y, layer.vertexOffsets)
      return out
    }, { cost: 220, follows: task.fitted ? null : 'layer:segments' })
    if (task.fitted) {
      // they are there from the map before this one, whose ground was another: only the cuts are of the ground
      add('meets', ['layer:segments'], get => {
        const layer = unpackLayer(get('layer:segments'))
        const table = layer && meetingPoints(layer, unit)
        return layer && { table, who: whoGoesOn(layer, unit, table) }
      }, { cost: 180, once: true })
    }
    add('fitted/cuts', ['layer:segments', 'fitted', 'meets', ground.surface, ground.heights], get => {
      const packed = get('fitted')
      if (!packed) return nothing(['joints', ...cuts, ...streets])
      const given = unpackLayer(get('layer:segments'))
      const { table, who } = get('meets')
      const layer = unpackLayer(packed)
      const surface = surfaceOf(get, { exact: true })
      const carried = surface && carriedBases(layer, unit, surface, onAdded(deckGround(given, unit, surface, table), given, layer))
      // what is chosen before the roads are fitted knows the walks on decks by the same ground
      const seen = surface ? { ...given, carried: withoutAdded(carriedOf(carried), given, layer) } : given
      const meets = withChosen(seen, unit, table, groundUnder(seen, surface), who)
      return cutRoads(get, layer, packed, meets, surface, carried)
      // These two steps leave the most behind in their thread, whose heap would go on growing with the next and lie
      // there long after its end: drawn light another thread takes over.
    }, { cost: 190, gives: ['joints', ...cuts, ...streets], once: /^fitted/, follows: 'fitted', last: light && !task.fitted })
  }
  // the ground under every line by itself, as joints.js takes it
  const groundUnder = (layer, surface) => {
    if (!surface) return {}
    return {
      baseOf: kept(layer.featureCount, f => segmentBases(layer, f, unit, surface)),
      baseWith: (f, held) => segmentBases(layer, f, unit, surface, held),
      levelAt: (x, y) => surface.surfaceAt(x, y),
      groundAt: (x, y) => surface.heightAt(x, y)
    }
  }
  // How the lines are cut where they meet (joints.js), and the ground under the raised ones: options of
  // segments.js.
  const jointsOf = (layer, table, looks, surface = null, only = null) => {
    const base = kept(layer.featureCount, f => segmentBases(layer, f, unit, surface, joints.heldOf(f, (x, y) => surface.surfaceAt(x, y))))
    const joints = new Joints(layer, unit, table, looks, { only, baseOf: surface && base, levelAt: surface && ((x, y) => surface.surfaceAt(x, y)) })
    return { joints, ...(surface && { base }) }
  }
  const heights = header.settings?.heights || {}
  const segmentOptions = async (style, get, layer, surface, level = '') => {
    const look = style === 'natural' ? await lookCode.natural() : style === 'model' ? await lookCode.model() : null
    const mountain = style === 'model' && look.isMountain(surface)
    return {
      showIndoor: params.indoor,
      thickness: heights.deck_thickness_m ?? DECK_THICKNESS_M,
      lightThickness: heights.light_deck_thickness_m ?? LIGHT_DECK_THICKNESS_M,
      ...(surface && {
        groundAt: (x, y) => surface.heightAt(x, y),
        level: levelOption(surface, level ? 'far' : light, style === 'natural' ? look.NATURAL_FACE : undefined)
      }),
      ...(style === 'model' && { width: s => look.modelRoadWidth(s, mountain), side: s => (s.group === 'rail' ? s.colour : CONCRETE) }),
      ...(style === 'natural' && look.ribbonLook(highOf(get)))
    }
  }
  // the three looks of the fitted roads
  const fittedLooks = async (layer, surface) => {
    const [natural, model] = [await lookCode.natural(), await lookCode.model()]
    const mountain = model.isMountain(surface)
    return looksOf({ natural: natural.ribbonLook(false).half, model: style => model.modelRoadWidth(style, mountain) })
  }
  // the fitted roads with the ground under the walks of their bridges, which is known once they are cut
  const carriedOn = (get, layer) => {
    if (!layer) return null
    const { carried } = get('joints') ?? {}
    // always those of the result: what the thread that cut the roads has beside the layer is sent away with them
    if (carried) layer.carried = carriedOf(carried)
    return layer
  }
  // the k-th of n parts of a layer of roads and what it is laid by, cut already or cut here
  // (`floors`: with the surfaces up on decks, of the plain look or of the two others, which what stands is laid by)
  const partOf = (get, source, k, n, floors = false) => {
    const held = get(source)
    if (held?.classes) return { layer: unpackLayer(held.layer), features: new Uint32Array(held.own).map((_, f) => f), table: floors && !light ? { ...held.table, floors: get(`city/floors:${k}`) } : held.table, classes: held.classes, exact: held.grid ?? true, leads: true }
    const layer = carriedOn(get, unpackLayer(held))
    if (!layer) return null
    const all = every(layer)
    const { onDecks, ...joints } = get('joints')
    return { layer, features: slice(all, k, n), table: { ...withAdded(joints, layer), ...(floors && { floors: get('plain/floors') }) }, classes: segmentClasses(layer, all), exact: true }
  }
  // What stands of a look's roads: decks, ramps, trenches and piers. `more`: options in place of the look's.
  const standing = async (style, get, k, n, source, more = {}) => {
    const of = partOf(get, source, k, n, true)
    if (!of) return null
    const { layer, features, table, classes, exact } = of
    const surface = surfaceOf(get, { exact, plain: style === 'model' })
    if (!more.joints) Object.assign(more, jointsOf(layer, table, style === 'plain' ? STATED : (await fittedLooks(layer, surface)).slice(0, 2), surface, 'standing'))
    const { tunnels, pieces, ...part } = segmentPart(layer, features, unit, { ...await segmentOptions(style, get, layer, surface), ...more, only: 'standing', ghosts: false, classes })
    if (surface && part.openings.triangles) part.openings = cutToGround(part.openings, surface)
    // the same numbers in one array, which is quick to send
    part.pieces = pieces
    return part
  }
  // the piers of a bridge stand at the banks, where supports are mapped, and in no house, but in the street beneath one
  const banks = [...needs('water_areas', 'road_points', 'buildings'), ...(has('segments') && has('buildings') ? ['openings', 'decks'] : [])]
  // whether a bridge lies over a place, whose ridge in the ground is no hill of a house
  const beneathOf = get => {
    const decks = has('segments') && get('decks')
    return decks?.length ? ribbonClearance(decks, 500, BENEATH_M / unit) : null
  }
  const knownBridges = (get, { portal, body } = {}) => {
    const points = has('road_points') && unpackLayer(get('layer:road_points'))
    const supports = []
    if (points) for (let f = 0; f < points.featureCount; f++) if (points.kind[f] >= SUPPORT) supports.push([points.x[f] * unit, points.y[f] * unit, points.kind[f]])
    if (!has('buildings')) return { supports, inHouse: null }
    let test = null
    const open = get('openings')
    const houses = open && withFeet(unpackLayer(get('layer:buildings')), open)
    const surface = surfaceOf(get)
    const stands = surface && houses?.over ? buildingStands(houses, unit, surface, beneathOf(get), [...houses.over.keys()]) : null
    const over = new Set(open?.halls)
    const inHouse = (x, y) => (test ??= waterTest(unpackLayer(get('layer:buildings')), unit, HOUSES_M))(x, y, over)
    inHouse.around = (x, y, reach) => (test ??= waterTest(unpackLayer(get('layer:buildings')), unit, HOUSES_M)).around(x, y, reach, over)
    inHouse.all = waterTest.all
    return {
      supports,
      mouths: open?.mouths,
      portal,
      undersides: houses && undersidesOf(houses, unit, stands),
      slab: body?.(CONCRETE, { group: 'road', light: false }),
      inHouse
    }
  }
  const joinStanding = (get, all, given = null, kinds = undefined) => {
    const surface = surfaceOf(get)
    const water = has('water_areas') && unpackLayer(get('layer:water_areas'))
    const { ground: flat, level, bodies, openings, ...rest } = joinSegmentParts(all, unit, surface ? (x, y) => surface.heightAt(x, y) : null, true, water ? waterTest(water, unit) : null, given, given ? null : knownBridges(get, kinds))
    return { ...rest, bodies, openings: dressed(openings, true) }
  }
  if (has('segments')) {
    const n = standingParts
    // the plain look has its bridges in colours of its own, without the wider beds of the rails
    add('plain/floors', ['fitted', 'joints', ground.surface, ground.heights], get => {
      const layer = carriedOn(get, unpackLayer(get('fitted')))
      if (!layer) return null
      const { onDecks, ...joints } = get('joints')
      return deckFloors(layer, unit, withDecks(withAdded(joints, layer), onDecks), STATED, groundUnder(layer, surfaceOf(get, { exact: true })).baseOf)
    }, { cost: 40 })
    const own = Array.from({ length: n }, (_, k) => add(`plain/standing:${k}`, ['fitted', 'joints', 'plain/floors', ground.surface, ground.heights], async get => {
      const own = {}
      const part = await standing('plain', get, k, n, 'fitted', own)
      own.joints?.letGo()
      return part
    }, { cost: 500 / n, once: true }))
    add('plain/standing', [...own, ground.surface, ...banks], get => {
      const all = own.map(get)
      if (!all[0]) return null
      const { bodies, ...rest } = joinStanding(get, all)
      return { ...rest, bodies: withBesides(dressed(bodies, true)) }
    }, { cost: PIERS_COST })
    // the two others have the same but for their rails, whose beds are not as wide: one body for
    // both, of kinds in place of colours, whose vertices the shader moves; the openings in the ground
    // and the piers of each
    const bridgesOf = async (get, k) => {
      const cut = `fitted/part:${k}`
      // the same cuts for both, so that they have the same vertices
      const own = bodyKinds(FITTED)
      const natural = await standing('natural', get, k, lanes, cut, own)
      if (!natural) return null
      const model = await standing('model', get, k, lanes, cut, { joints: own.joints, base: own.base, look: 1, piers: false })
      own.joints.letGo()
      const { bodies, ...other } = model
      const out = { natural: { ...natural, bodies: besideBodies(natural.bodies, bodies) }, model: { ...other, bodies: joinPacked([]) } }
      freeBut(out, bodies)
      return out
    }
    // The surfaces up on decks are worked out by themselves, for the ribbons do not ask for them and are made meanwhile. Drawn
    // light they come with the cuts, or one more thread would hold all the roads.
    const floors = light ? [] : cutsFor('city/floors', lanes)
    if (floors.length) {
      add('city/floors', ['fitted', 'joints', ground.surface, ground.heights], async get => {
        const layer = carriedOn(get, unpackLayer(get('fitted')))
        if (!layer) return nothing(floors)
        const surface = surfaceOf(get, { exact: true })
        const { onDecks, ...joints } = get('joints')
        const all = deckFloors(layer, unit, withDecks(withAdded(joints, layer), onDecks), (await fittedLooks(layer, surface)).slice(0, 1), groundUnder(layer, surface).baseOf)
        return Object.fromEntries(floors.map((name, k) => [name, floorsOf(all, layer, ...[k, k + 1].map(part => Math.floor(layer.featureCount * part / lanes)))]))
        // (by the thread that has cut the roads, which holds all this reads)
      }, { cost: 200, gives: floors, once: true, follows: 'fitted/cuts' })
    }
    // Ahead of the houses, so that what they are given does not lie beside it. Drawn light each part is made in one
    // go with that of the ribbons (`city/roads`): else what both are made of, some ten megabytes a part, would lie
    // on the page as well until the second begins. Two threads at most are at the roads then: what each holds meanwhile
    // makes the peak of the opening.
    const both = Array.from({ length: lanes }, (_, k) => {
      const [name, after] = [`city/bridges:${k}`, [`fitted/part:${k}`, floors[k], ground.surface]]
      return light ? add(`city/roads:${k}`, [...after, k > 1 && `city/bridges:${k - 2}`], async get => ({ [`city/segments:${k}`]: await ribbonsOf(get, k), [name]: await bridgesOf(get, k) }), { cost: 5200 / lanes, once: true, gives: [`city/segments:${k}`, name] }) && name
        : add(name, after, get => bridgesOf(get, k), { cost: 2000 / lanes, once: true })
    })
    add('city/bridges', [...both, ground.surface, ...banks], get => {
      const all = both.map(get)
      if (!all[0]) return null
      const natural = joinStanding(get, all.map(part => part.natural), null, bodyKinds(FITTED))
      const model = joinStanding(get, all.map(part => part.model), natural.piers)
      const { classes, counts, bodies } = natural
      return { classes, counts, bodies: ofRibbons(get, dressed({ ...bodies, paint: 'ribbon' }, true)), openings: { natural: natural.openings, model: model.openings }, piers: { natural: natural.piers, model: model.piers } }
    }, { cost: PIERS_COST })
  }
  for (const style of has('segments') ? ['plain', 'natural', 'model'] : []) {
    const source = 'fitted'
    const plain = style === 'model'
    // the tunnels, drawn through the ground only when they are asked for
    add(`${style}/tunnels`, [source, ground.surface, ground.heights], async get => {
      const layer = unpackLayer(get(source))
      if (!layer) return null
      const surface = surfaceOf(get, { exact: true, plain })
      const all = every(layer)
      const { tunnels } = segmentPart(layer, all, unit, { ...await segmentOptions(style, get, layer, surface), only: 'standing', classes: segmentClasses(layer, all) })
      const strips = ghostStrips(tunnels)
      if (style === 'model') (await lookCode.model()).paintModel(strips)
      return dressed(surface && strips.triangles ? cutToGround(strips, surface) : strips, true)
    }, { cost: 300 })
  }
  // The ribbons on the ground, of all the looks in one (roads.js). From afar only they differ:
  // decks, piers and trenches are those of the full level.
  const ribbonParts = level => (level ? Math.max(1, Math.ceil(wide / 2)) : lanes)
  const sourceOf = (level, k) => (level ? 'fitted' : `fitted/part:${k}`)
  const ribbonsOf = async (get, k, level = '') => {
    const of = partOf(get, sourceOf(level, k), k, ribbonParts(level))
    if (!of) return null
    const { layer, features, table, classes, exact, leads } = of
    const surface = surfaceOf(get, { exact, level })
    const [natural, model] = [await lookCode.natural(), await lookCode.model()]
    const mountain = model.isMountain(surface)
    const { joints } = jointsOf(layer, table, await fittedLooks(layer, surface), null, 'lying')
    const part = segmentPart(layer, features, unit, {
      ...await segmentOptions('plain', get, layer, surface, level),
      joints,
      classes,
      leads,
      // drawn light a line has few faces beside it (drape.js); measured in five cities: 2.0 to 2.8 and 1.3 to 2.1
      ...(light && { room: [2.9, 2.2] }),
      only: 'lying',
      kind: roadKind,
      faceKind: FACE_KIND,
      lined: natural.hasLanes,
      widths: widthsOf({ natural: natural.ribbonLook(false).half, model: style => model.modelRoadWidth(style, mountain), ...(!surface && { layer, unit }) })
    })
    joints.letGo()
    return { classes: part.classes, ribbons: surface ? part.level : part.ground, runs: part.runs }
  }
  for (const level of has('segments') ? levels : []) {
    const n = ribbonParts(level)
    const parts = Array.from({ length: n }, (_, k) => {
      const name = `city/segments${level}:${k}`
      return giver.has(name) ? name : add(name, [sourceOf(level, k), level && 'joints', ground.surface, level && 'surface' + level, level && ground.heights], get => ribbonsOf(get, k, level), { cost: (level ? 1500 : 3200) / n, once: true, follows: light && !level && !k ? 'fitted/cuts' : null })
    })
    add('city/segments' + level, [...parts, ground.surface], get => {
      const all = parts.map(get)
      return all[0] ? ofRibbons(get, dressed({ ...joinRibbons(all, 'ribbons', terrain, 'beside'), paint: 'lanes' }, true, terrain && get('surface').blocks)) : null
    }, { cost: 100 })
  }
  for (const level of has('segments') ? levels : []) {
    // thin tracks on the beds of the railways
    add('model/tracks' + level, ['fitted', ground.surface && 'surface' + level, ground.heights], async get => {
      const layer = unpackLayer(get('fitted'))
      if (!layer) return null
      const surface = surfaceOf(get, { exact: true, plain: true, level })
      const rails = every(layer).filter(f => layer.kind[f] === RAIL)
      const { level: lying, ...rest } = await segmentOptions('plain', get, layer, surface, level)
      const { TRACK_WIDTH_M } = await lookCode.model()
      const lines = segmentGeometry(layer, rails, unit, { showIndoor: rest.showIndoor, width: () => TRACK_WIDTH_M, bare: true, base: surface ? f => segmentBases(layer, f, unit, surface) : null, groundAt: rest.groundAt, level: lying })
      return { classes: lines.classes, flat: dressed(surface ? lines.level : lines.ground, true, surface?.blocks), bodies: dressed(lines.bodies, true) }
    }, { cost: 40 })
  }
  if (has('segments')) {
    // ground markings, and those of decks
    add('fitted/markings', ['fitted', 'joints', ...needs('road_points'), ground.surface, ground.heights], get => {
      const layer = carriedOn(get, unpackLayer(get('fitted')))
      if (!layer) return null
      const surface = surfaceOf(get, { exact: true })
      const { joints, base = null } = jointsOf(layer, withAdded(get('joints'), layer), STATED, surface)
      const data = markingGeometry(layer, has('road_points') ? unpackLayer(get('layer:road_points')) : null, unit, base, surface ? levelOption(surface, light) : null, joints)
      return { counts: data.counts, flat: dressed(data.ground, false, surface?.blocks), decks: dressed(data.decks) }
    }, { cost: 200 })
  }
  // Drawn light, the largest of what only the ground switched on or off, the markings and the tunnels read once all
  // looks are made: pressed by a thread, for the page to lay aside (pool.js `lay`).
  if (light) for (const name of LAID) if (giver.has(name)) add(`laid/${name}`, [name], get => pressed(get(name)), { cost: 100 })
  // the centre lines of what is drawn on the ground, that nothing may stand on
  const ribbons = (get, source, hidden = [], matters = null) => {
    const layer = has('segments') && unpackLayer(get(source))
    return layer ? ribbonNumbers(layer, every(layer), unit, new Set([...params.hide, ...hidden]), params.indoor, matters) : []
  }

  // --- the flat layers, cut along the ground where there is one

  const cutsOf = level => (terrain ? Math.max(1, Math.min(wide, Math.ceil(task.nodes / (level ? FAR_STEP ** 2 : 1) / 50000))) : 1)
  // `after`: what `build` reads besides the layer; `code`: the code of the look it paints with
  const flat = (...of) => { for (const level of levels) flatAt(level, ...of) }
  const flatAt = (level, base, layerName, build, { parts: n = cutsOf(level), code = null, cost = 200 } = {}) => {
    if (!has(layerName)) return
    const name = base + level
    const source = `layer:${layerName}`
    const make = async (get, k) => {
      const layer = unpackLayer(get(source))
      const data = layer ? build(layer, every(layer), code && await lookCode[code]()) : { triangles: 0 }
      if (!data.triangles || !terrain) return data
      const surface = surfaceOf(get, { level })
      return cutToGround(data, surface, 'kinds', ...share(data, surface, k, n))
    }
    const after = [source, ground.surface && 'surface' + level]
    if (n === 1) {
      add(name, after, async get => dressed(lies(await make(get, 0)), false, terrain && get('surface' + level).blocks), { cost })
      return
    }
    const parts = Array.from({ length: n }, (_, k) => add(`${name}:${k}`, after, get => make(get, k), { cost: cost / n, once: true }))
    add(name, [...parts, ground.surface], get => {
      const all = parts.map(get).filter(p => p.triangles)
      return dressed(lies(all.length ? joinPacked(all, undefined, true) : { triangles: 0 }), false, terrain && get('surface').blocks)
    }, { cost: 20 })
  }
  flat('city/water_areas', 'water_areas', (layer, all) => toKinds(waterAreaGeometry(layer, all, unit)))
  flat('city/water_lines', 'water_lines', (layer, all) => waterLineGeometry(layer, all, unit, wide => [kindOf('water'), 0, wideByte(wide)]), { parts: 1, cost: 30 })
  for (const [kind, surfaces] of [['base', false], ['surface', true]]) {
    // the way a pattern on it lies is the natural look's, the only one that draws one
    flat(`city/land:${kind}`, 'land_use', (layer, all, { landTurn }) => landUseGeometry(layer, all, unit, surfaces, landTurn(layer, unit)), { code: 'natural' })
  }
  for (const [kind, forest] of [['meadow', false], ['forest', true]]) flat(`city/green:${kind}`, 'green_areas', (layer, all) => toKinds(greenGeometry(layer, all, unit, forest)))
  // cliffs: a band on the ground, drawn like a flat layer
  flat('city/cliffs', 'walls', (layer, all) => toKinds(cliffGeometry(layer, all, unit)), { parts: 1, cost: 40 })
  flat('city/works', 'infrastructure', (layer, all) => toKinds(infrastructureGeometry(layer, unit).flat), { parts: 1, cost: 10 })

  // --- what stands

  const lifted = (get, data) => stands(terrain && data.triangles ? liftToGround(data, surfaceOf(get)) : data)
  if (has('walls')) {
    add('city/walls', ['layer:walls', has('segments') && 'fitted', ...needs('water_areas'), ground.surface], get => {
      const layer = unpackLayer(get('layer:walls'))
      const [roads, water] = [has('segments') && unpackLayer(get('fitted')), has('water_areas') && unpackLayer(get('layer:water_areas'))]
      const known = layer && roads && water ? parapetWalls(layer, unit, ribbonNumbers(roads, every(roads), unit, new Set(), false, (roads, f) => lengthOf(roads.columns.spans, f) > 0, true), waterTest(water, unit)) : new Set()
      const data = layer ? lifted(get, toKinds(wallGeometry(layer, every(layer).filter(f => !known.has(f)), unit))) : { triangles: 0, walls: null }
      return { ...withBesides(dressed(data)), walls: data.walls }
    }, { cost: 15 })
  }
  // only the large structures are drawn (infrastructure.js); the rest is read and counted
  if (has('infrastructure')) {
    add('city/structures', ['layer:infrastructure', ground.surface], get => {
      const layer = unpackLayer(get('layer:infrastructure'))
      if (!layer) return null
      const built = infrastructureGeometry(layer, unit)
      const out = { counts: built.counts }
      out.lines = withBesides(dressed(lifted(get, toKinds(built.lines))))
      out.towers = dressed(lifted(get, toKinds(built.towers)))
      return out
    }, { cost: 15 })
  }
  // buildings, in the order of the squares of the map; `task.shore` is the water of a whole
  // map when this one is a tile of it
  // the small ones are apart, so that they can be left out from afar
  // Each part of them with its own houses alone and their ranks (mesh.js `ranksOf`), and in which order they
  // all stand. The roofs of the model look are made while nobody waits, one part after another by a thread
  // that holds the layer: they are taken out of it when their turn comes.
  const housesOf = packed => {
    const layer = unpackLayer(packed)
    const lists = { large: new Grow(Uint32Array), small: new Grow(Uint32Array) }
    const boxes = layer && boxesOf(layer)
    if (layer) for (const [, features] of featuresBySquare(layer, unit, origin, boxes)) for (const f of features) lists[isSmall(layer, f, unit, boxes) ? 'small' : 'large'].push(f)
    const ranks = layer && ranksOf(layer, unit, boxes)
    if (boxes) free(boxes)
    const order = Object.fromEntries(Object.entries(lists).map(([size, list]) => [size, list.take()]))
    const out = { 'houses/order': order }
    for (const size of ['large', 'small']) {
      for (let k = 0; k < wide; k++) {
        const features = slice(order[size], k, wide)
        const cut = layer && cutLayer(layer, features)
        const own = out[`houses/${size}:${k}`] = layer && { layer: packLayer(cut), ranks: pickRows(ranks, features) }
        if (layer) freeBut(own, cut.x, cut.y, cut.partOffsets, cut.vertexOffsets, cut.columns)
      }
    }
    return out
  }
  if (has('buildings') && task.fitted) add('houses', ['layer:buildings'], get => housesOf(get('layer:buildings')), { cost: 300, gives: houseParts, once: /:/ })
  // `make` gives a part of them, `join` puts the parts together
  const batch = (name, after, cost, make, join, whole = false) => {
    if (!has('buildings')) return
    const n = wide
    for (const [tail, size, share] of [['', 'large', 1], ['/small', 'small', 0.3]]) {
      const reads = k => (whole ? ['layer:buildings', 'houses/order'] : [`houses/${size}:${k}`])
      const parts = Array.from({ length: n }, (_, k) => add(`${name}${tail}:${k}`, [...reads(k), ...after], get => {
        const own = get(reads(k)[0])
        if (!own) return []
        return whole ? make(get, unpackLayer(own), slice(get('houses/order')[size], k, n)) : make(get, unpackLayer(own.layer), every(own.layer), own.ranks)
      }, { cost: cost * share / n, once: true, follows: name === 'city/buildings' && !tail && !k && !task.fitted ? 'layer:buildings' : null }))
      add(name + tail, parts, get => join(parts.map(get)), { cost: 20 * share })
    }
  }
  // the houses of a part and how they stand on the ground, and those that climb it in steps as a part of their own
  // behind it: make (layer, features, stands, ranks) -> a part. `inTurn`: the parts of all, those of the steps last,
  // so that they lie the same whatever the parts were cut into
  const inTurn = parts => [0, 1].flatMap(k => parts.map(part => part[k])).filter(Boolean)
  const onSlope = (get, layer, features, ranks, make) => {
    if (!terrain) return [make(layer, features, null, ranks)]
    const surface = surfaceOf(get)
    const beneath = beneathOf(get)
    const stands = buildingStands(layer, unit, surface, beneath, features)
    const { features: others, steps } = inSteps(layer, unit, surface, features, stands)
    return [make(layer, others, stands, ranks), ...(steps ? [make(steps, every(steps), buildingStands(steps, unit, surface, beneath), ranks && steps.whole.map(f => ranks[f]))] : [])]
  }
  // their shapes and what is known of them, from which every look is drawn; and of the model look the
  // roofs that have not four corners
  // the decks of the bridges, whose ridge in the ground is no hill of a house
  if (has('segments')) {
    add('decks', ['layer:segments'], get => {
      const layer = unpackLayer(get('layer:segments'))
      return layer && ribbonNumbers(layer, every(layer), unit, new Set(), false, (layer, f) => lengthOf(layer.columns.spans, f) > 0, true)
    }, { cost: 20 })
    // and what stays open under the buildings and through them
    if (has('buildings')) {
      add('openings', ['layer:segments', 'layer:buildings'], get => {
        const [houses, roads] = [unpackLayer(get('layer:buildings')), unpackLayer(get('layer:segments'))]
        const { deck_thickness_m: deck = DECK_THICKNESS_M, light_deck_thickness_m: light = LIGHT_DECK_THICKNESS_M } = header.settings?.heights ?? {}
        return houses && roads && openingsOf(houses, roads, unit, [10 * deck, 10 * light])
      }, { cost: 60, last: Boolean(task.light) })
    }
  }
  const open = has('segments') && has('buildings') ? ['openings'] : []
  const onFeet = (get, layer) => { const known = open.length && get('openings'); return known ? withFeet(layer, known) : layer }
  const decks = has('segments') ? ['decks'] : []
  batch('city/buildings', [ground.surface, ...needs('water_areas'), ...decks, ...open], 1100, (get, layer, features, ranks) => {
    const water = has('water_areas') && unpackLayer(get('layer:water_areas'))
    return onSlope(get, onFeet(get, layer), features, ranks, (layer, features, stands, ranks) => ({
      ...selectBlocks(buildingGeometry(layer, features, unit, stands, { origin, isWet: water ? waterTest(water, unit) : null, ranks }), unit),
      skyline: housesSkyline(layer, features, unit, stands, Skyline.cellOf(extent))
    }))
  }, parts => joinBlocks(inTurn(parts), unit))
  batch('model/roofs', [ground.surface, ...decks, ...open], 400, async (get, layer, features) => {
    const { modelRoofs } = await lookCode.model()
    return onSlope(get, onFeet(get, layer), features, null, (layer, features, stands) => modelRoofs(layer, features, unit, stands))
  }, parts => roofTable(inTurn(parts), true), true)
  const drawnLayer = (get, name) => (has(name) && layerDrawn(params.layers, name) ? unpackLayer(get(`layer:${name}`)) : null)
  // Where the trees of the data stand, for all looks and beside what each of them paves; and the surfaces of the junctions
  // near trees and forests.
  if (planted) {
    add('trees', [...(has('segments') ? [light && !task.fitted && 'city/bridges', 'fitted', 'joints', ...streets] : []), ...needs('trees', 'green_areas', 'buildings', 'water_areas', 'water_lines'), ground.surface], async get => {
      const [mapped, green] = [drawnLayer(get, 'trees'), drawnLayer(get, 'green_areas')]
      const given = layerDrawn(params.layers, 'segments') && has('segments') ? get('fitted') : null
      const there = new Squares(extent, 20)
      const mark = (layer, f) => there.add(Squares.box(layer, layer.vertexOffsets[layer.partOffsets[f]], layer.vertexOffsets[layer.partOffsets[f + 1]], unit))
      if (mapped) for (let f = 0; f < mapped.featureCount; f++) mark(mapped, f)
      const beside = new Squares(extent, 20)
      beside.there.set(there.there)
      if (green) for (let f = 0; f < green.featureCount; f++) if (green.kind[f] === 3) mark(green, f)
      let [ways, rings] = [new Float64Array(0), { ends: new Uint32Array(0), points: new Float64Array(0) }]
      if (given && there.there.includes(1)) {
        const layer = unpackLayer(given)
        rings = pavedRings(layer, unit, { ...withAdded(get('joints'), layer), ...get('fitted/streets') }, (x, y, reach) => there.beside([x, y, x, y], reach))
        if (mapped) ways = waysOf(layer, unit, { trees: beside, looks: await fittedLooks(layer, surfaceOf(get)) })
      }
      if (!mapped) return { trees: null, 'trees/rings': rings }
      // in whole units: the houses near a tree, which are small, and the waters, of which one may have a hundred thousand edges
      const [houses, water, lines] = ['buildings', 'water_areas', 'water_lines'].map(name => drawnLayer(get, name))
      const inHouse = houses && polygonClearance(houses, every(houses).filter(f => beside.besideFeature(houses, f, unit, TRUNK.beside)), HOUSES_M / unit)
      const wet = water && waterTest(water, 1, SQUARE_M / unit)
      const inStream = lines && ribbonClearance(Float64Array.from(waterLinePieces(lines, unit).flat()))
      return { trees: standingTrees(mapped, unit, origin, { ways, rings, taken: (u, v) => Boolean(inHouse?.(u, v) || wet?.(u, v) || inStream?.(u, v)) }), 'trees/rings': rings }
    }, { cost: 200, gives: ['trees', 'trees/rings'] })
  }
  if (has('green_areas')) {
    // the template trees of the plain look: their grid is the viewer's (?treestep=), counted
    // from the system's origin whatever the scene origin
    add('plain/trees', [has('segments') && 'fitted', ...needs('green_areas', 'water_areas', 'buildings', 'land_use', 'water_lines'), 'trees/rings', ground.surface], get => {
      const green = unpackLayer(get('layer:green_areas'))
      if (!green) return { count: 0 }
      // one layer after another strikes out the trees on it, and what was unpacked of it goes before the next
      const standing = new Standing(treesOf(green, every(green), treeGrid(params.treeSteps.plain, header), undefined, origin))
      const strike = (name, act) => {
        const layer = has(name) && unpackLayer(get(`layer:${name}`))
        if (!layer) return
        act(layer)
        repacked(get(`layer:${name}`))
      }
      const shown = name => layerDrawn(params.layers, name)
      if (shown('segments')) {
        // as wide as they are drawn and a trunk beside
        if (has('segments')) standing.clearRibbons(ribbons(get, 'fitted', [], (layer, f) => standing.beside(layer, f, ROOM_M / unit)).map((v, k) => (k % 5 === 4 ? v + TRUNK.half / unit : v)))
        const paved = inRings(get('trees/rings'))
        standing.clear((x, y) => paved(x * unit, y * unit))
      }
      for (const name of ['water_areas', 'buildings']) if (shown(name)) strike(name, layer => standing.clearPolygons(layer, every(layer)))
      // no tree on a pitch, playground, plaza or parking lot, drawn or not
      strike('land_use', layer => standing.clearPolygons(layer, surfacesOf(layer)))
      if (shown('water_lines')) strike('water_lines', layer => standing.clearRibbons(Float64Array.from(waterLinePieces(layer, unit).flat())))
      const trees = standing.left()
      if (!trees.length) return { count: 0 }
      const surface = surfaceOf(get)
      const matrices = new Float32Array(16 * trees.length)
      for (let n = 0; n < trees.length; n++) {
        const at = 16 * n
        const [x, y] = [trees.x[n] * unit, trees.y[n] * unit]
        matrices[at] = matrices[at + 5] = matrices[at + 10] = trees.size[n]
        matrices[at + 12] = x
        matrices[at + 13] = surface ? surface.heightAt(x, y) : 0
        matrices[at + 14] = -y
        matrices[at + 15] = 1
      }
      const chosen = prepareInstances(matrices, TREE_BOX)
      // upright, each as large every way: of sixteen numbers four say all
      const result = { count: trees.length, places: placesOf(matrices), prepared: chosen && { places: placesOf(chosen.source), runs: chosen.runs } }
      free(matrices, ...(chosen ? [chosen.source] : []))
      return result
    }, { cost: 400 })
  }

  // --- the fields of the natural look

  // the lines and outlines of which the card draws its pictures (card-pictures.js `sitePictures`)
  add('natural/lines', [has('segments') && 'fitted', ...needs('water_areas', 'water_lines')], async get => {
    const { PAVED, Raster } = await lookCode.natural()
    const least = 0.7 * new Raster(extent, cell).cell // a stream is no narrower, so that it leaves its mark
    const water = drawnLayer(get, 'water_areas')
    // five numbers a piece, the last of them half its width
    const metres = (pieces, wide = half => half) => filled(Float32Array, pieces, (v, k) => (k % 5 === 4 ? wide(v * unit) : v * unit))
    return {
      triangles: water ? waterTriangles(water, unit) : new Float32Array(0),
      rivers: metres(waterLinePieces(drawnLayer(get, 'water_lines'), unit).flat(), half => Math.max(half, least)),
      ways: metres(layerDrawn(params.layers, 'segments') ? ribbons(get, 'fitted', ['rail', ...Object.values(ROAD_CLASSES).filter(name => !PAVED.has(name))]) : [])
    }
  }, { cost: 80 })
  add('natural/site', [has('segments') && 'fitted', ...needs('green_areas', 'land_use', 'water_areas', 'water_lines', 'buildings'), terrain && 'high'], async get => {
    const { siteWoods, Raster, CELL_M } = await lookCode.natural()
    const green = drawnLayer(get, 'green_areas')
    if (!green || !every(green).some(f => green.kind[f] === 3)) return { forest: null, squares: new Set(), inside: null }
    const surfaces = has('land_use') ? unpackLayer(get('layer:land_use')) : null
    const { wood, forest } = siteWoods(extent, unit, {
      green,
      surfaces: surfaces && { layer: surfaces, keep: f => isSurface(surfaces, f) },
      water: drawnLayer(get, 'water_areas'),
      buildings: drawnLayer(get, 'buildings'),
      ribbons: matters => (layerDrawn(params.layers, 'segments') ? ribbons(get, 'fitted', [], matters) : []),
      waterLines: waterLinePieces(drawnLayer(get, 'water_lines'), unit)
    }, cell)
    const cells = new Raster(extent, cell)
    // the squares that hold forest at all, so that the others are never walked
    const squares = new Set()
    const across = Int32Array.from({ length: cells.w }, (_, i) => Math.floor((cells.x0 + (i + 0.5) * cells.cell) / CELL_M))
    let row = null
    let there = new Set()
    for (let j = 0; j < cells.h; j++) {
      const north = Math.floor((cells.y0 + (j + 0.5) * cells.cell) / CELL_M)
      if (north !== row) [row, there] = [north, new Set()]
      let last = null
      for (let i = 0, k = j * cells.w; i < cells.w; i++, k++) {
        if (!forest[k] || across[i] === last) continue
        last = across[i]
        if (there.has(last)) continue
        there.add(last)
        squares.add(`${last},${north}`)
      }
    }
    // the soft edge of the woods, only where the forest climbs to a tree line
    const inside = terrain && get('high').climb ? cells.blur(wood, 26) : null
    free(wood)
    return { forest, squares, inside }
  }, { cost: 400 })
  if (terrain) add('natural/edge', ['surface'], async get => dressed((await lookCode.natural()).naturalEdge(surfaceOf(get))), { cost: 5 })
  // what is the same for every map
  add('natural/noise', [], async () => (await lookCode.natural()).noisePixels(), { cost: 30 })
  add('natural/canopy', [], async () => { const pixels = (await lookCode.natural()).canopyPixels(); return light ? halved(pixels, 512) : pixels }, { cost: 40 })
  add('natural/leaves', [], async () => { const { boughPixels, sprayPixels } = await lookCode.natural(); return [boughPixels(), sprayPixels()] }, { cost: 60 })
  const TILES = 6 // the most layers a set of tiled materials has
  const isHigh = get => terrain && get('high').high
  const tiles = Array.from({ length: TILES }, (_, k) => add(`natural/material:${k}`, [terrain && 'high'], async get => {
    const { materialLayer, materialLayers } = await lookCode.natural()
    return k < materialLayers(isHigh(get)) ? materialLayer(isHigh(get), k) : null
  }, { cost: 300, once: true }))
  add('natural/material', [...tiles, terrain && 'high'], async get => {
    const { SIZE, laidTogether } = await lookCode.natural()
    const layers = tiles.map(get).filter(Boolean)
    const out = new Uint8Array(layers.reduce((n, l) => n + l.length, 0))
    layers.reduce((at, l) => { out.set(l, at); return at + l.length }, 0)
    const { count, pixels, ...kind } = laidTogether(out, Boolean(isHigh(get)))
    const levels = withLevels(pixels, SIZE, count)
    return light ? { ...kind, count, size: SIZE / 2, pixels: levels.slice(pixels.length) } : { ...kind, count, size: SIZE, pixels: levels }
  }, { cost: 15 })

  // --- the fields of the model look

  const model = (name, after, run, cost) => add(`model/${name}`, after, async get => run(get, await lookCode.model()), { cost })
  const whole = (get, name) => (has(name) ? unpackLayer(get(`layer:${name}`)) : null)
  if (terrain) {
    model('terrain', ['surface'], (get, m) => m.terrainPixels(surfaceOf(get)), 300)
    model('rock', ['surface'], (get, m) => (m.isMountain(surfaceOf(get)) ? m.rockPixels(surfaceOf(get), get('surface').climb) : null), 150)
  }
  model('kerb', [has('segments') && 'fitted', ground.surface], (get, m) => {
    const segments = has('segments') && unpackLayer(get('fitted'))
    return segments && !(terrain && m.isMountain(surfaceOf(get))) ? m.kerbEdges({ segments, unit }) : null
  }, 40)
  if (terrain) {
    model('covers', ['surface', ...needs('land_use', 'green_areas')], (get, m) => (m.isMountain(surfaceOf(get)) ? m.coverFields({ landUse: drawnLayer(get, 'land_use'), green: drawnLayer(get, 'green_areas'), unit, extent, light }) : { cover: null, tint: null }), 300)
  }
  // the shore as lines, of which the card draws its pictures
  model('shore', needs('water_areas', 'water_lines'), (get, m) => m.shoreEdges({ areas: whole(get, 'water_areas'), lines: whole(get, 'water_lines'), unit }), 40)
  // each part of the crowns holds pictures of its band of the map alone, which are 76 MB for a whole city
  const bands = wide
  const crowns = Array.from({ length: bands }, (_, k) => add(`model/crowns:${k}`, [terrain && 'model/rock', has('segments') && 'fitted', planted && 'trees', ...needs('green_areas', 'buildings', 'land_use', 'water_areas', 'water_lines'), ground.surface], async get => {
    const surface = surfaceOf(get)
    return (await lookCode.model()).crownPart({
      green: drawnLayer(get, 'green_areas'),
      mapped: planted ? get('trees') : null,
      buildings: whole(get, 'buildings'),
      landUse: whole(get, 'land_use'),
      cover: matters => [ribbons(get, 'fitted', [], matters), Float64Array.from(waterLinePieces(whole(get, 'water_lines'), unit).flat())],
      spacing: treeGrid(params.treeSteps.model, header),
      unit,
      extent,
      origin,
      surface,
      climb: terrain ? get('surface').climb : 0,
      rock: terrain ? get('model/rock') : null,
      areas: whole(get, 'water_areas'),
      lines: whole(get, 'water_lines')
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
export function lookNeeds (plan, { style = null, flow = 0, markings = false, tunnels = false, trees = true, layers = null, colour = 'default', mountain = false, part = false, levels = [''] }) {
  const own = style || 'plain'
  const drawn = (name, ...results) => (layerDrawn(layers, name) ? results : [])
  const onGround = name => name && levels.map(level => name + level)
  const list = [
    'surface', levels.includes(FAR) && 'surface' + FAR, 'relief', 'city/ground',
    ...drawn('buildings', 'city/buildings', 'city/buildings/small', ...(style === 'model' && colour === 'default' ? ['model/roofs', 'model/roofs/small'] : [])),
    ...drawn('segments', 'city/segments', style ? 'city/bridges' : 'plain/standing', tunnels && `${own}/tunnels`, style === 'model' && 'model/tracks', markings && 'fitted/markings'),
    ...drawn('water_areas', 'city/water_areas'),
    ...drawn('water_lines', 'city/water_lines'),
    ...drawn('land_use', !mountain && 'city/land:base', 'city/land:surface'),
    ...drawn('green_areas', !(style === 'model' && mountain) && 'city/green:meadow', !(style === 'model' && mountain) && 'city/green:forest', !style && trees && 'plain/trees'),
    ...drawn('walls', 'city/cliffs', 'city/walls'),
    ...drawn('infrastructure', 'city/works', 'city/structures')
  ]
  if (style === 'natural' && !part) list.push('trees', 'natural/lines', 'natural/site', 'natural/edge', 'natural/noise', 'natural/canopy', 'natural/leaves', 'natural/material')
  if (style === 'model' && !part) list.push('model/terrain', 'model/rock', 'model/kerb', 'model/covers', 'model/shore', trees && 'model/crowns')
  if (style && flow && !part) list.push(`flow:${flow}`, 'flow/pattern')
  if (!part) list.push('city/skyline')
  // what lies on the ground, at every level asked for
  const lies = /\/(ground|segments|tracks|water_areas|water_lines|land:\w+|green:\w+|cliffs|works)$/
  return list.flatMap(name => (name && lies.test(name) ? onGround(name) : [name])).filter(name => name && plan.giver.has(name))
}

// What only one look is drawn from, but for the pixels it takes once and keeps, and the markings, which are drawn when asked for alone.
export const OWN = /^((plain|natural|model)\/(?!noise|canopy|leaves|material)[^:]*|fitted\/markings)$/
// What all looks draw alike as geometry and goes to the graphics card as it comes (scene.js `keep`).
export const ON_CARD = /^(city\/(?!skyline)|model\/(roofs|tracks)|plain\/standing|natural\/edge)/

/** Whether the page keeps a result once a look is drawn (`release` of pool.js): the layers, for the tiles of a set are assembled from them, and all
 * that a step of another look reads, for worked out again it would need the roads cut a second time. The places of the trees and what is open
 * under the houses, of which that is easily forgotten, are two megabytes. `onCard`: whether the graphics card has it. */
export const stays = (name, onCard = () => false) => /^(layer:|city:|houses\/order|terrain:|surface|flow)/.test(name) ||
  /^(heights|fitted|meets|joints|decks|openings|trees|trees\/rings)$/.test(name) || (OWN.test(name) && !onCard(name))

// ------------------------------------------------------------------ running a step

/** Runs steps of one map where it is asked to: in a worker, or on the page without one. What
 * a step reads is given with it or was given before. */
export class StepRunner {
  constructor (task) {
    this.plan = planSteps(task)
    this.light = Boolean(task.light)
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

  /** Lets go of results, and gives their memory back. */
  drop (names) {
    for (const name of names) {
      const value = this.held.get(name)
      this.held.delete(name)
      this.opened.delete(name)
      // two results of one step may share a block
      freeBut([...this.held.values()], value, unpackedBlocks(value))
    }
  }

  /** What a step reads, as it is held here, but for what was handed over for it alone (`spent`): a result may take
   * arrays of that along. */
  reads (name, spent = []) { return this.plan.steps.get(name).after.filter(read => !spent.includes(read)).map(read => this.held.get(read)) }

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
const SHARED = /^(layer:(buildings|segments)|fitted|joints|heights)$/
/** Of these what is laid aside at rest. */
export const LAID = ['layer:buildings', 'layer:segments', 'fitted', 'joints', 'heights']
const ARRAYS = { Uint8Array, Int8Array, Uint16Array, Int16Array, Uint32Array, Int32Array, Float32Array, Float64Array, BigInt64Array, BigUint64Array }

/** Results as they leave a worker: { sent, blocks }. `light`: as they are, without a Blob: the page's process and the
 * browser's would each hold one of it, and the page sends a copy that is made in one go (`copied`). `keep`: the names of
 * those that stay here as well. */
export function pass (results, held, light = false, keep = []) {
  const staying = keep.map(name => results[name])
  held = [held, staying]
  const mine = keep.filter(name => light || !SHARED.test(name)) // a Blob is a copy already
  results = { ...results, ...copied(Object.fromEntries(mine.map(name => [name, results[name]]))).sent }
  if (light) return handOver(results, held, true)
  const shared = {}
  const own = {}
  for (const [name, value] of Object.entries(results)) (value && SHARED.test(name) ? shared : own)[name] = value
  const out = handOver(own, held, true)
  for (const [name, value] of Object.entries(shared)) out.sent[name] = asBlob(value)
  freeBut(held, Object.values(shared))
  return out
}

/** A result as its shape and a Blob of all its numbers, one array after another. */
function asBlob (value) {
  const { shape, parts } = inOneRow(value)
  return { shape, blob: new Blob(parts) }
}

/** What waits for long to be read again, pressed: its shape and the bytes, about a third of what they were (`plain`: as
 * they are, in a browser that cannot). */
async function pressed (value) {
  if (!value) return null
  const { shape, parts } = inOneRow(value)
  if (typeof CompressionStream === 'undefined') return { shape, bytes: new Uint8Array(await new Blob(parts).arrayBuffer()), plain: true }
  const press = new CompressionStream('deflate-raw')
  const writer = press.writable.getWriter()
  const bytes = new Response(press.readable).arrayBuffer()
  for (const part of parts) await writer.write(new Uint8Array(part.buffer, part.byteOffset, part.byteLength))
  await writer.close()
  return { shape, bytes: new Uint8Array(await bytes) }
}

// The arrays of a value one after another, each at a place its numbers may begin at, and the value with their places
// for them.
function inOneRow (value) {
  const parts = []
  const places = new Map()
  let at = 0
  const walk = v => {
    if (!v || typeof v !== 'object') return v
    if (ArrayBuffer.isView(v)) {
      if (places.has(v)) return places.get(v)
      const gap = (8 - at % 8) % 8
      if (gap) parts.push(new Uint8Array(gap))
      const place = { array: v.constructor.name, at: at += gap, length: v.length }
      parts.push(v)
      at += v.byteLength
      places.set(v, place)
      return place
    }
    if (Array.isArray(v)) return v.some(x => x && typeof x === 'object') ? v.map(walk) : v
    if (v instanceof Map || v instanceof Set) return v
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)]))
  }
  return { shape: walk(value), parts }
}

/** A copy of a result to hand over: { sent, blocks }. Sent as it is, the browser would write all of it into one
 * long list first, which grows by doubling, and read that into arrays again. */
export function copied (value) {
  const copies = new Map()
  const walk = v => {
    if (!v || typeof v !== 'object' || v instanceof Blob || v instanceof Map || v instanceof Set) return v
    if (ArrayBuffer.isView(v) || v instanceof ArrayBuffer) {
      if (!copies.has(v)) copies.set(v, v.slice())
      return copies.get(v)
    }
    if (Array.isArray(v)) return v.some(x => x && typeof x === 'object') ? v.map(walk) : v
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)]))
  }
  const sent = walk(value)
  return { sent, blocks: [...copies.values()].map(copy => copy.buffer ?? copy) }
}

/** What a worker was given, with what came as a Blob read. */
export async function receive (given) {
  const out = {}
  await Promise.all(Object.entries(given).map(async ([name, value]) => {
    if (!(value?.blob instanceof Blob)) {
      out[name] = value
      return
    }
    const buffer = await (value.pressed ? new Response(value.blob.stream().pipeThrough(new DecompressionStream('deflate-raw'))) : value.blob).arrayBuffer()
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


/** The memory blocks a result holds, to hand them over instead of copying them. A view of a
 * part of a larger block is copied first, so that the rest is not sent. What it shares with
 * `held`, which is still needed here, is copied by the sending. `last`: nobody reads `results` here again, so
 * that the larger blocks are given back. */
export function handOver (results, held = null, last = false) {
  const blocks = new Set()
  const cut = [] // the larger blocks of which a part was copied
  const staying = blocksOf(held)
  const walk = value => {
    if (!value || typeof value !== 'object') return value
    if (ArrayBuffer.isView(value)) {
      if (value.byteLength !== value.buffer.byteLength) {
        cut.push(value.buffer)
        value = value.slice()
      }
      if (!staying.has(value.buffer)) blocks.add(value.buffer)
      return value
    }
    if (value instanceof Map) return new Map([...value].map(([k, v]) => [k, walk(v)]))
    if (value instanceof Set || value instanceof ArrayBuffer) return value
    if (Array.isArray(value)) return value.some(v => v && typeof v === 'object') ? value.map(walk) : value
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, walk(v)]))
  }
  const sent = walk(results)
  if (last) for (const block of cut) if (!staying.has(block) && !blocks.has(block)) free(block)
  return { sent, blocks: [...blocks] }
}
