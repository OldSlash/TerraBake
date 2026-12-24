// What the "model" look (model.js) reads from a map, worked out from its layers and terrain:
// the light of the terrain, the rock, what covers the slopes, the lines that the graphics card draws
// its kerbs and shores from (card-pictures.js), the buildings and the crowns of the trees.
// Pure functions over plain data (the reader's layers, a Ground's fields, typed arrays), so
// that they run in a worker and are tested under Node. What becomes a texture is given as
// { pixels, w, h, at }, `at` the scale and offset from the scene's x and z to its place in it.
import { Bits, Raster, Squares, blur, shoreAt, shoreField, softCover, tidy, SHORE_LAND, SHORE_STEPS } from './raster.js'
import { EDGE, GROUND, FACE, RAIL as RAIL_COLOUR, linear, paintTable, repaint } from './model-paint.js'
import { free, freeBut } from './free.js'
import { Grow } from './grow.js'
import { crownCells, crownsOf, forestRows, forestShare, swell } from './model-trees.js'
import { GROUND_COLOUR, FACE_COLOUR } from './drape.js'
import { LAND_USE_COLOURS, groupFeatures, isSurface } from './landuse.js'
import { paintsOf } from './paints.js'
import { edgeStates, halfWidth, segmentStyle, vertexHeights } from './segments.js'
import { WATER_LINE_WIDTH, waterTriangles } from './water.js'
import { LAND_USE_KINDS, WATER_LINE_KINDS } from './reader.js'
import { LOWEST_M, autoSnowLine } from './snow-line.js'

// Toward the sun: from the south-west, 34 degrees high.
const inverse = 1 / Math.sqrt(0.48 * 0.48 + 0.56 * 0.56 + 0.68 * 0.68)
export const SUN = { x: -0.48 * inverse, y: 0.56 * inverse, z: 0.68 * inverse }

// Above this height (m) a terrain is a mountain: rock and snow by slope and height.
const MOUNTAIN_M = 400
// At 1950 m, a slope steeper than this (1 less the normal's rise) is rock.
const ROCK = 0.245
// How rocky a place of the terrain is, in thousandths from the line between green and rock,
// kept as bytes around 128.
export const ROCK_STEPS = 1000
const FOREST = 3 // the kind of a green area (green.js)
const FINE_M = 2.5 // the cells of the shore, and of what trees stand clear of

/** Whether a terrain is drawn as a mountain. */
export function isMountain (surface) {
  if (!surface) return false
  const { h } = surface
  for (let k = 0; k < h.length; k++) if (h[k] > MOUNTAIN_M) return true
  return false
}

/** How a terrain is drawn: { mountain, ownSnow, climb }, its own snow line (`ownSnow` when it
 * is known already) and how much higher than usual its zones of forest and rock lie. */
export function modelLand (surface, ownSnow = null) {
  if (!isMountain(surface)) return { mountain: false, ownSnow, climb: 0 }
  const line = ownSnow ?? autoSnowLine(surface.h)
  return { mountain: true, ownSnow: line, climb: line - LOWEST_M }
}

let table = null

/** The look's colours by those the geometry modules write, the ground's among them. */
export function modelTable () {
  if (table) return table
  table = paintTable()
  table.set((GROUND_COLOUR[0] << 16) | (GROUND_COLOUR[1] << 8) | GROUND_COLOUR[2], linear(GROUND))
  table.set((FACE_COLOUR[0] << 16) | (FACE_COLOUR[1] << 8) | FACE_COLOUR[2], linear(FACE))
  return table
}

/** The look's table of colours (paints.js). */
export const modelPaints = () => paintsOf(({ name, colour }) => name === 'side/rail' ? linear(RAIL_COLOUR) : modelTable().get((colour[0] << 16) | (colour[1] << 8) | colour[2]) ?? colour)

/** Packed geometry in the look's colours, in place. */
export const paintModel = data => repaint(data, modelTable())

const placeOf = r => [1 / r.cell / r.w, -1 / r.cell / r.h, -r.x0 / r.cell / r.w, -r.y0 / r.cell / r.h]
/** The `at` of a field with one value per node of the drawn ground. */
export const placeOnGround = s => [1 / s.step / s.nx, -1 / s.step / s.ny, (0.5 - s.x0 / s.step) / s.nx, (0.5 - s.y0 / s.step) / s.ny]

// ------------------------------------------------------------------ terrain

/**
 * What the light needs of a terrain, per node of the drawn ground, as four bytes: the normal
 * east and south (128 is 0), how much of the sun reaches the node past the relief toward it
 * (255 all), and how far it stands out of its surroundings (above 128) or lies in them.
 */
export function terrainPixels (surface) {
  const { nx, ny, step, h } = surface
  const out = new Uint8Array(nx * ny * 4)
  let top = -Infinity
  let low = Infinity
  for (const v of h) { if (v > top) top = v; if (v < low) low = v }
  // the mean height around a node at two scales, the edges weighted by what lies inside
  const mean = metres => {
    const r = Math.max(1, Math.round(metres / step / 2))
    const sum = blur(Float32Array.from(h, v => v - low), nx, ny, r)
    const part = blur(new Float32Array(nx * ny).fill(1), nx, ny, r)
    return sum.map((v, k) => v / part[k] + low)
  }
  const small = mean(90)
  const wide = mean(420)
  const clamp = v => Math.max(0, Math.min(255, Math.round(v)))
  const flat = Math.hypot(SUN.x, SUN.z)
  const di = SUN.x / flat
  const dj = -SUN.z / flat
  const climb = SUN.y / flat * step
  // the highest node in and around every square of LEAP nodes: LEAP steps along a ray that
  // clear it are taken at once
  const LEAP = 8
  const bw = Math.ceil(nx / LEAP)
  const bh = Math.ceil(ny / LEAP)
  const own = new Float32Array(bw * bh).fill(-Infinity)
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const b = (j >> 3) * bw + (i >> 3); if (h[j * nx + i] > own[b]) own[b] = h[j * nx + i] }
  const peaks = own.map((_, k) => {
    const x = k % bw
    const y = (k - x) / bw
    let most = -Infinity
    for (let b = Math.max(0, y - 1); b <= Math.min(bh - 1, y + 1); b++) for (let a = Math.max(0, x - 1); a <= Math.min(bw - 1, x + 1); a++) most = Math.max(most, own[b * bw + a])
    return most
  })
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const k = j * nx + i
      const e = h[j * nx + Math.min(nx - 1, i + 1)] - h[j * nx + Math.max(0, i - 1)]
      const n = h[Math.min(ny - 1, j + 1) * nx + i] - h[Math.max(0, j - 1) * nx + i]
      const length = Math.hypot(e, n, 2 * step)
      let sun = 1
      for (let t = 1; sun > 0; t++) {
        const x = i + di * t
        const y = j + dj * t
        const ray = h[k] + climb * t
        if (ray > top || x < 0 || y < 0 || x > nx - 1 || y > ny - 1) break
        const a = Math.floor(x)
        const b = Math.floor(y)
        // over the highest ground around, the clearance along a leap is least at one of its ends
        const over = ray - peaks[(b >> 3) * bw + (a >> 3)]
        if (0.56 + over / (step * (1.2 + 0.22 * t)) > sun + 1e-6 && 0.56 + (over + climb * (LEAP - 1)) / (step * (1.2 + 0.22 * (t + LEAP - 1))) > sun + 1e-6) {
          t += LEAP - 1
          continue
        }
        const a1 = Math.min(nx - 1, a + 1)
        const b1 = Math.min(ny - 1, b + 1)
        const fx = x - a
        const fy = y - b
        const ground = (h[b * nx + a] * (1 - fx) + h[b * nx + a1] * fx) * (1 - fy) + (h[b1 * nx + a] * (1 - fx) + h[b1 * nx + a1] * fx) * fy
        // a wide edge: the farther the ridge, the softer
        sun = Math.min(sun, Math.max(0, 0.56 + (ray - ground) / (step * (1.2 + 0.22 * t))))
      }
      out[4 * k] = clamp(128 - e / length * 127)
      out[4 * k + 1] = clamp(128 + n / length * 127)
      out[4 * k + 2] = clamp(255 * sun)
      out[4 * k + 3] = clamp(128 + 1500 * (h[k] - small[k]) / 90 * 0.5 + 520 * (h[k] - wide[k]) / 420 * 0.5)
    }
  }
  return out
}

/**
 * Where the ground of a mountain is bare rock, per node, as bytes: above 128 rock, below it
 * green. Steep ground is rock, the sooner the higher it lies and the more it stands out as a
 * ridge; `climb`: how much higher than usual its zones lie (m). Patches too small to be a
 * shape of their own go to what surrounds them.
 */
export function rockPixels (surface, climb = 0) {
  const { nx, ny, step, h } = surface
  const steep = new Float32Array(nx * ny)
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const e = (h[j * nx + Math.min(nx - 1, i + 1)] - h[j * nx + Math.max(0, i - 1)]) / (2 * step)
      const n = (h[Math.min(ny - 1, j + 1) * nx + i] - h[Math.max(0, j - 1) * nx + i]) / (2 * step)
      steep[j * nx + i] = 1 - 1 / Math.hypot(e, n, 1)
    }
  }
  const wide = Math.max(1, Math.round(130 / step))
  const low = h.reduce((a, b) => Math.min(a, b), Infinity)
  const mean = blur(Float32Array.from(h, v => v - low), nx, ny, wide)
  const part = blur(new Float32Array(nx * ny).fill(1), nx, ny, wide)
  blur(steep, nx, ny, Math.max(1, Math.round(50 / step)), 2)
  for (let k = 0; k < steep.length; k++) {
    const ridge = h[k] - low - mean[k] / part[k]
    steep[k] += Math.max(-0.05, Math.min(0.05, (h[k] - climb - 1950) * 0.00008)) + Math.max(-0.03, Math.min(0.03, ridge * 0.0012)) - ROCK
  }
  const nodes = hectares => Math.round(hectares * 1e4 / step ** 2)
  tidy(steep, nx, ny, 0, nodes(16), nodes(6), 0.034)
  blur(steep, nx, ny, 1, 1)
  return Uint8Array.from(steep, v => Math.max(0, Math.min(255, Math.round(v * ROCK_STEPS + 128))))
}

// ------------------------------------------------------------------ the map's own fields

// The roads that have a pavement, and how far the field of their edges reaches into them.
const STREETS = new Set(['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'residential', 'unclassified', 'living_street'])
export const KERB_IN = 4

/** The pieces of the roads on the ground that have a pavement, each x1, y1, x2, y2 and half its
 * width in metres, for the picture of the kerbs (card-pictures.js). */
export function kerbEdges ({ segments: layer, unit }) {
  const out = new Grow(Float32Array)
  for (let f = 0; f < layer.featureCount; f++) {
    if (layer.kind[f] !== 1) continue
    const style = segmentStyle(1, layer.columns.class ? layer.columns.class[f] : 0)
    if (!STREETS.has(style.name)) continue
    const oneway = Boolean(layer.columns.oneway && layer.columns.oneway[f])
    const edges = edgeStates(layer, f)
    const heights = vertexHeights(layer, f)
    const v0 = layer.vertexOffsets[layer.partOffsets[f]]
    for (let p = layer.partOffsets[f]; p < layer.partOffsets[f + 1]; p++) {
      for (let v = layer.vertexOffsets[p]; v < layer.vertexOffsets[p + 1] - 1; v++) {
        const s = edges[v - v0]
        if (s.tunnel || s.enclosed || s.bridge || Math.abs(heights[v - v0]) > 0.05 || Math.abs(heights[v - v0 + 1]) > 0.05) continue
        out.push2(layer.x[v] * unit, layer.y[v] * unit)
        out.push3(layer.x[v + 1] * unit, layer.y[v + 1] * unit, halfWidth(style, s, oneway))
      }
    }
  }
  return out.take()
}

/** What covers the slopes, for the ground's own shader: `cover`, the share of land use, meadow,
 * forest and glacier around every place, one byte each, and `tint`, the colour of the land
 * use. Mapped outlines are straight pieces with corners; as soft fields they become rounded
 * washes. */
export function coverFields ({ landUse: use, green, unit, extent }) {
  const r = new Raster(extent, 8, 1600)
  const masks = Array.from({ length: 4 }, () => new Uint8Array(r.length))
  const [land, meadow, forest, ice] = masks
  const tint = [0, 1, 2].map(() => new Float32Array(r.length))
  for (const f of use ? groupFeatures(use, Array.from({ length: use.featureCount }, (_, n) => n), false) : []) {
    const name = LAND_USE_KINDS[use.kind[f]] || 'other'
    const [red, green, blue] = LAND_USE_COLOURS[name]
    const paint = modelTable().get((red << 16) | (green << 8) | blue)
    r.scan(use, f, unit, (a, b) => {
      land.fill(1, a, b)
      ice.fill(name === 'glacier' ? 1 : 0, a, b)
      tint.forEach((t, n) => t.fill(paint[n], a, b))
    })
  }
  for (let f = 0; green && f < green.featureCount; f++) r.scan(green, f, unit, (a, b) => (green.kind[f] === FOREST ? forest : meadow).fill(1, a, b))
  for (let k = 0; k < r.length; k++) {
    if (forest[k]) meadow[k] = 0
    if (forest[k] || meadow[k]) ice[k] = 0
  }
  const reach = [2, 6].map(n => Math.max(1, Math.round(n * 8 / r.cell)))
  // the colour goes on past the outline, so that the washed edge has it on both sides
  const weight = blur(Float32Array.from(land), r.w, r.h, reach[1], 2)
  tint.forEach(t => blur(t, r.w, r.h, reach[1], 2))
  const pixels = new Uint8Array(4 * r.length)
  const colours = new Uint8Array(4 * r.length).fill(255)
  const inside = new Map()
  masks.forEach((mask, n) => {
    if (!mask.includes(1)) return
    const share = softCover(mask, r.w, r.h, ...reach, inside)
    for (let k = 0; k < r.length; k++) pixels[4 * k + n] = share[k]
  })
  for (let k = 0; k < r.length; k++) {
    for (let n = 0; n < 3; n++) colours[4 * k + n] = weight[k] > 1e-4 ? Math.round(tint[n][k] / weight[k]) : 160
  }
  const field = { w: r.w, h: r.h, at: placeOf(r) }
  return { cover: { pixels, ...field }, tint: { pixels: colours, ...field } }
}

/** What the pictures of the shore are drawn from (card-pictures.js), in metres: { triangles } of the
 * water, { edges }, the pieces of its outlines of at most 20 m, x1, y1, x2, y2, and { rivers }, the
 * waters mapped as lines, about as wide as they are drawn, x1, y1, x2, y2 and half the width.
 * `areas` and `lines`: the water layers, each may be missing; null without both. */
export function shoreEdges ({ areas, lines, unit }) {
  if (!areas && !lines) return null
  const [edges, rivers] = [new Grow(Float32Array), new Grow(Float32Array)]
  if (areas) {
    for (let p = 0; p < areas.partOffsets[areas.featureCount]; p++) {
      const [from, to] = [areas.vertexOffsets[p], areas.vertexOffsets[p + 1]]
      for (let v = from; v < to; v++) {
        const n = v + 1 < to ? v + 1 : from
        const [x1, y1] = [areas.x[v] * unit, areas.y[v] * unit]
        const [dx, dy] = [areas.x[n] * unit - x1, areas.y[n] * unit - y1]
        const pieces = Math.ceil(Math.hypot(dx, dy) / 20)
        for (let k = 0; k < pieces; k++) {
          edges.push2(x1 + dx * k / pieces, y1 + dy * k / pieces)
          edges.push2(x1 + dx * (k + 1) / pieces, y1 + dy * (k + 1) / pieces)
        }
      }
    }
  }
  if (lines) eachRiver(lines, unit, (x1, y1, x2, y2, half) => { rivers.push2(x1, y1); rivers.push3(x2, y2, half) })
  return { triangles: areas ? waterTriangles(areas, unit) : new Float32Array(0), edges: edges.take(), rivers: rivers.take() }
}
function eachRiver (lines, unit, visit) {
  for (let f = 0; f < lines.featureCount; f++) {
    const half = Math.max(2, (WATER_LINE_WIDTH[WATER_LINE_KINDS[lines.kind[f]]] || WATER_LINE_WIDTH.unknown) / 2)
    for (let p = lines.partOffsets[f]; p < lines.partOffsets[f + 1]; p++) {
      for (let v = lines.vertexOffsets[p]; v < lines.vertexOffsets[p + 1] - 1; v++) visit(lines.x[v] * unit, lines.y[v] * unit, lines.x[v + 1] * unit, lines.y[v + 1] * unit, half)
    }
  }
}

/** The grids of the pictures over the map (raster.js). */
export const pictureGrids = extent => ({ shore: new Raster(extent, FINE_M), kerb: new Raster(extent, FINE_M), deep: new Raster(extent, 4, 2560) })

// What a crown asks of the water, over a band of the shore's grid: { wet (cell), bank (cell), damp }:
// whether it is water, or too near to it for a crown, conifers standing farther back still so that
// they do not hide it; `damp`: on a `mountain` the ground around the water. `places` (Squares): where
// it is asked at all.
export function waterFor (r, { areas, lines, unit, extent, mountain = false, places = null }) {
  if (!areas && !lines) return { wet: () => false, bank: () => false, damp: null, leave () {} }
  const keep = mountain ? 8 : 5
  // the metres from the shore only as far as a crown keeps off
  const shore = areas && shoreField(areas, unit, r, extent, keep + 1, places)
  const { first } = r
  const rivers = lines && new Uint8Array(r.size)
  if (lines) {
    eachRiver(lines, unit, (x1, y1, x2, y2, half) => {
      // on a narrow river the metres count for more
      const bank = Math.max(1, 5 / half)
      r.near(x1, y1, x2, y2, half + (keep + 1) / bank, (k, d) => {
        const b = Math.max(0, Math.round(((half - d) * bank + SHORE_LAND) * SHORE_STEPS))
        if (b > rivers[k - first]) rivers[k - first] = b
      })
    })
  }
  const at = k => Math.max(shore ? shoreAt(shore, k) : 0, rivers ? rivers[k - first] : 0)
  const off = (SHORE_LAND - keep) * SHORE_STEPS
  return { wet: k => Boolean(shore && shore.wet[k - shore.first]), bank: k => at(k) > off, damp: mountain ? dampOf(at, r, extent) : null, leave: () => freeBut(null, shore, rivers) }
}

// The ground around the water, over cells four times as wide.
function dampOf (at, r, extent) {
  const d = new Raster(extent, r.cell * 4)
  const share = new Float32Array(d.length)
  const columns = Int32Array.from({ length: r.w }, (_, i) => Math.floor((r.x0 + (i + 0.5) * r.cell - d.x0) / d.cell))
  for (let j = r.low; j <= r.high; j++) {
    const row = Math.floor((r.y0 + (j + 0.5) * r.cell - d.y0) / d.cell)
    for (let i = 0; i < r.w; i++) if (at(j * r.w + i) > SHORE_LAND * SHORE_STEPS && columns[i] < d.w && row < d.h) share[row * d.w + columns[i]] = 1
  }
  blur(share, d.w, d.h, 1, 2)
  return { share, w: d.w, h: d.h, cell: d.cell, x0: d.x0, y0: d.y0 }
}

// ------------------------------------------------------------------ buildings and roads

/** How wide a road or rail of that style (segments.js) is drawn, in metres. */
export function modelRoadWidth (style, mountain) {
  return style.group === 'rail' ? style.width * 1.15 : mountain ? Math.max(style.width, 3) : style.width
}

// ------------------------------------------------------------------ trees

/**
 * The crowns of part `k` of `n` of the map, by bands of rows from south to north: { forest,
 * mapped } as fours (model-trees.js), `which` the mapped trees' numbers in their layer. `green`
 * and `mapped`: the green areas and the `trees` layer, where they are drawn; `buildings`,
 * `landUse` and `cover` (lists of pieces, five numbers each: x1, y1, x2, y2, half, in units; let go of)
 * what a crown must not stand on; `spacing`: the forest grid in units; `surface`: the terrain;
 * `climb` and `rock`: on a mountain, as `modelLand` and `rockPixels` give them; `shore`: what
 * the water layers give (`areas`, `lines`).
 */
export function crownPart ({ green, mapped, buildings, landUse, cover = [], spacing, unit, extent, origin, surface = null, climb = 0, rock = null, areas = null, lines = null }, k = 0, n = 1) {
  const whole = new Raster(extent, FINE_M)
  const step = spacing * unit
  const oy = origin[1] * unit
  const row = y => Math.floor((y + oy) / step)
  const rows = [row(extent[1]), row(extent[3]) + 1]
  const from = rows[0] + Math.floor((rows[1] - rows[0]) * k / n)
  const to = rows[0] + Math.floor((rows[1] - rows[0]) * (k + 1) / n)
  // the cells the trees of these rows stand on, one more on either side
  const r = whole.band(Math.floor((from * step - oy - whole.y0) / whole.cell) - 1, Math.ceil((to * step - oy - whole.y0) / whole.cell) + 1)
  // the woods of the whole map, a bit a cell; all else of the band alone, which is a fifth of what it all takes
  const wood = new Bits(whole.length)
  const { first } = r
  let woods = false
  // most houses and roads of a city lie beside no forest and no tree
  const [forests, places] = [new Squares(extent), new Squares(extent)]
  const boxOf = (layer, f) => Squares.box(layer, layer.vertexOffsets[layer.partOffsets[f]], layer.vertexOffsets[layer.partOffsets[f + 1]], unit)
  if (mapped) for (let f = 0; f < mapped.featureCount; f++) places.add(boxOf(mapped, f))
  for (let f = 0; green && f < green.featureCount; f++) {
    if (green.kind[f] !== FOREST) continue
    woods = true
    const box = boxOf(green, f)
    forests.add(box)
    places.add(box)
    // whole, for the buildings below
    whole.scan(green, f, unit, (a, b) => wood.fill(1, a, b))
  }
  const clear = c => wood.clear(c)
  const taken = new Uint8Array(r.size)
  // the ground is damp as far as some cells of the water beyond the band
  const water = waterFor(rock ? whole.band(r.low - 16, r.high + 16) : r, { areas, lines, unit, extent, mountain: Boolean(rock), places: rock ? null : places })
  if (buildings && (woods || mapped)) {
    const { x, y, partOffsets, vertexOffsets } = buildings
    for (let f = 0; f < buildings.featureCount; f++) {
      if (!places.besideFeature(buildings, f, unit, whole.cell)) continue
      r.scan(buildings, f, unit, (a, b) => taken.fill(1, a - first, b - first))
      if (!woods) continue
      const v = vertexOffsets[partOffsets[f]]
      const c = whole.at(x[v] * unit, y[v] * unit)
      // a building whose foot an earlier one cleared clears nothing: told for the whole map
      if (c < 0 || !wood.has(c)) continue
      for (let p = v; p + 1 < vertexOffsets[partOffsets[f] + 1]; p++) whole.near(x[p] * unit, y[p] * unit, x[p + 1] * unit, y[p + 1] * unit, 6, clear)
    }
  }
  if (woods) {
    if (landUse) for (let f = 0; f < landUse.featureCount; f++) if (isSurface(landUse, f)) r.scan(landUse, f, unit, (a, b) => wood.fill(0, a, b))
    // a crown keeps off a road, a stream and a house, by most of its own width
    if (typeof cover === 'function') cover = cover((layer, f) => forests.besideFeature(layer, f, unit, 60))
    for (const list of cover) {
      for (let i = 0; i < list.length; i += 5) {
        const x1 = list[i] * unit
        const y1 = list[i + 1] * unit
        const x2 = list[i + 2] * unit
        const y2 = list[i + 3] * unit
        const wide = list[i + 4] * unit + 4
        if (forests.besideLine(x1, y1, x2, y2, wide + whole.cell)) r.near(x1, y1, x2, y2, wide, clear)
      }
      free(list)
    }
  }
  const heightAt = surface ? groundHeight(surface) : () => 0
  const ox = origin[0] * unit
  let bare = () => false
  let conifers = () => 0.2
  if (rock) {
    // the forest thins out toward rock and toward the tree line, which lies as far below the
    // snow as usual
    const { nx, ny, x0, y0, step: s, h } = surface
    bare = (x, y, seed) => {
      const i = Math.max(0, Math.min(nx - 1, Math.round((x - x0) / s)))
      const j = Math.max(0, Math.min(ny - 1, Math.round((y - y0) / s)))
      const c = j * nx + i
      const stone = (rock[c] - 128) / ROCK_STEPS + (swell((x + ox) / 45, (y + oy) / 45) - 0.5) * 0.03
      return (seed * 7.3) % 1 > forestShare(stone, h[c] - climb)
    }
    const { damp } = water
    const share = damp && ((x, y) => {
      const i = Math.floor((x - damp.x0) / damp.cell)
      const j = Math.floor((y - damp.y0) / damp.cell)
      return i < 0 || j < 0 || i >= damp.w || j >= damp.h ? 0 : damp.share[j * damp.w + i]
    })
    conifers = (x, y, height) => (share && share(x, y) > 0.04 ? 0 : 0.62 + 0.0004 * (height - climb - 1500))
  }
  const stands = (x, y, seed) => {
    const c = r.at(x, y)
    return c >= 0 && wood.has(c) && !taken[c - first] && !water.bank(c) && !bare(x, y, seed)
  }
  const which = []
  if (mapped) {
    for (let f = 0; f < mapped.featureCount; f++) {
      const v = mapped.vertexOffsets[mapped.partOffsets[f]]
      const y = mapped.y[v] * unit
      const own = Math.max(rows[0], Math.min(rows[1] - 1, row(y)))
      if (own < from || own >= to) continue
      const c = r.at(mapped.x[v] * unit, y)
      if (c >= 0 && taken[c - first] !== 1 && !water.wet(c)) which.push(f)
    }
  }
  const out = {
    forest: woods ? forestRows(extent, unit, spacing, origin, stands, heightAt, conifers, from, to) : new Float32Array(0),
    mapped: mapped ? crownsOf(mapped, which, unit, origin, heightAt) : new Float32Array(0),
    which: Uint32Array.from(which)
  }
  free(wood.words, taken)
  water.leave()
  return out
}

/** The height of the drawn ground (drape.js `Ground.heightAt`) from its fields alone. */
function groundHeight ({ h, nx, ny, x0, y0, step }) {
  if (nx < 2 || ny < 2) return () => h[0] || 0
  return (x, y) => {
    const gx = (x - x0) / step
    const gy = (y - y0) / step
    const i = Math.max(0, Math.min(nx - 2, Math.floor(gx)))
    const j = Math.max(0, Math.min(ny - 2, Math.floor(gy)))
    const fx = gx - i
    const fy = gy - j
    const k = j * nx + i
    const h00 = h[k]
    const h11 = h[k + nx + 1]
    if (fx >= fy) {
      const h10 = h[k + 1]
      return h00 + fx * (h10 - h00) + fy * (h11 - h10)
    }
    const h01 = h[k + nx]
    return h00 + fx * (h11 - h01) + fy * (h01 - h00)
  }
}

/** All parts of `crownPart` in their order, as `TreeField` takes them: { trees, cells }. */
export function joinCrowns (parts) {
  // the mapped trees in the order of their layer
  const all = parts.flatMap((p, n) => Array.from(p.which, (f, k) => [f, n, k])).sort((a, b) => a[0] - b[0])
  const mapped = new Float32Array(4 * all.length)
  all.forEach(([, n, k], i) => mapped.set(parts[n].mapped.subarray(4 * k, 4 * k + 4), 4 * i))
  return crownCells([...parts.map(p => p.forest), mapped])
}

// ------------------------------------------------------------------ the model's own edge

/** The sides of the model down to its base: { positions, colours, index, base, bounds }, `base`
 * the height of the table it stands on, `bounds` [west, south, east, north]; null where the
 * terrain's tiles leave gaps. */
export function plinthData (surface, extent) {
  if (surface?.tiles && surface.tiles.length * (surface.tiles[0].k ** 2) !== (surface.grid.pointsX - 1) * (surface.grid.pointsY - 1)) return null
  let [west, south, east, north] = extent
  const step = surface ? surface.step : Math.max(east - west, north - south)
  if (surface) {
    west = surface.x0; south = surface.y0
    east = west + (surface.nx - 1) * step; north = south + (surface.ny - 1) * step
  }
  const height = surface ? groundHeight(surface) : () => 0
  const ring = []
  const side = (x0, y0, x1, y1) => {
    const n = Math.max(1, Math.round(Math.hypot(x1 - x0, y1 - y0) / step))
    for (let k = 0; k < n; k++) ring.push([x0 + (x1 - x0) * k / n, y0 + (y1 - y0) * k / n])
  }
  side(west, south, east, south); side(east, south, east, north); side(east, north, west, north); side(west, north, west, south)
  let low = Infinity
  for (const [x, y] of ring) low = Math.min(low, height(x, y))
  const span = Math.max(east - west, north - south)
  const base = low - span * 0.004
  const positions = []
  const colours = []
  const index = []
  const body = linear(EDGE)
  const foot = linear('#b79c78')
  const lip = base + span * 0.002
  for (let k = 0; k < ring.length; k++) {
    const [ax, ay] = ring[k]
    const [bx, by] = ring[(k + 1) % ring.length]
    for (const [a, b, c, d, paint] of [[height(ax, ay), lip, height(bx, by), lip, body], [lip, base, lip, base, foot]]) {
      const v = positions.length / 3
      positions.push(ax, a, -ay, ax, b, -ay, bx, c, -by, bx, d, -by)
      for (let q = 0; q < 4; q++) colours.push(...paint)
      index.push(v, v + 1, v + 2, v + 2, v + 1, v + 3)
    }
  }
  // as short as three.js would choose it
  const Index = index.some(i => i >= 65535) ? Uint32Array : Uint16Array
  return { positions: new Float32Array(positions), colours: new Uint8Array(colours), index: new Index(index), base, bounds: [west, south, east, north] }
}
