// The viewer's addressable state, parsed from the page address. No browser API is used,
// so the same code is tested under Node.
//
//   ?file=/data/baked/tokyo.city.parquet   the city file
//   ?file=/data/tokyo.glb                  a GLB made of one: from the files inside it, in every look
//   ?file=/data/tokyo.glb&shapes=1         the shapes a GLB holds, as other programs see them, in the plain look
//                                          (glb.js): &view=, &cam=, &layers= and &trees= go with it
//   ?file=/data/baked/tokyo/set.json       a tile set, by the link of its set.json
//   ?file=/data/baked/grid/set.json&strip=139
//                                          one strip of the grid
//   ?window=10000                         metres of a tile set loaded around the camera's
//                                          target; a set no wider is loaded whole
//   ?tiles=1                               the borders of the loaded tiles drawn (for a
//                                          joined file, its tile grid)
//   ?dir=../data/baked/                    without ?file=: the folder of city files to
//                                          list, a link relative to the page or a full
//                                          one (default: viewer/settings.json)
//   ?view=palace-moats                    a named view of the area (viewer/views.json)
//   ?cam=lon,lat,distance,heading,tilt     an explicit camera: target, metres, degrees
//   ?layers=buildings                      layers to draw (default: all)
//   ?colour=height-source                  colour buildings by the source of their height
//   ?hide=footway,path                     road and rail classes (or road, rail) not to draw
//                                          (of a GLB: the names of layers)
//   ?tunnels=1                             tunnels drawn as translucent ribbons on the map
//   ?indoor=1                              indoor and covered stretches drawn
//   ?still=1                               screenshots: no changing counters on screen and
//                                          no switches; no credit, licence or hash is drawn
//                                          in any mode (the hash is in viewerState.sha256)
//   ?style=natural                         another look of the same map, with shadows, relief
//                                          and water detail on unless given as 0: natural is
//                                          daylight, painted windows and dense forest, model
//                                          (?style=model) an architectural model
//   ?snow=2600                             with a style: the height of the snow line in metres
//                                          (default: by itself, from the terrain)
//   ?flow=1                                with a style: moving water, 1 a current, 2 drawn
//                                          streaks (default: still water)
//   ?shadows=1                             enable shadows, including in still captures
//   ?relief=1                              colour terrain by slope and altitude
//   ?water=1                               add ripple highlights to water
//   ?trees=0                               skip placement and drawing of tree instances
//   ?terrain=1                             the map draped on the terrain file next to the
//                                          city file (<area>.terrain.parquet), or for a
//                                          tile set on its terrain tiles
//                                          (without ?file=: on the one dropped with it; a GLB
//                                          lies on its own unless ?terrain=0)
//   ?terrain=/data/baked/x.terrain.parquet the map draped on that terrain file
//   ?terrainstep=20                        metres between the ground mesh's points
//   ?light=1                               drawn with less memory and fewer triangles, as a
//                                          telephone or a tablet does by itself (?light=0: not)
//   ?asis=1                                everything drawn in its own size and colour, however small
//                                          it is in the picture: no way widened, no house left out
//   ?markings=1                            road markings drawn
//   ?treestep=20                           metres between the template trees' grid lines in
//                                          forest, a whole number of the file's units,
//                                          counted from the file's coordinate origin; the
//                                          grid is the viewer's, never read from the file
//   ?bake=1                                the bake panel (only under `terrabake serve`)
//   &area=data/areas-extra/tokyo-wide      an area chosen: its folder and key
//   &anchor=139.753,35.685                 a point not yet saved, longitude first as in an
//                                          area file
//   &run=20261127-153012-1                 a run shown

import { folderLink } from './folders.js'
import { isSetLink, DEFAULT_WINDOW_M } from './tiles.js'
import { MOST_M } from './snow-line.js'

export class ParamError extends Error {}

export const FLOWS = [1, 2]
export const COLOURS = ['default', 'height-source']
// what `terrain` is where the terrain file has no address: it was dropped with the map, or lies in its GLB
export const OWN_TERRAIN = 'own'
export const DEFAULT_TERRAIN_STEP_M = 20
export const LIGHT_TERRAIN_STEP_M = 40
export const DEFAULT_TREE_STEP_M = 20
// The looks a map can be drawn in besides the plain one, each with the step of its trees
// (natural: the default stands for the look's own spacing)
export const STYLES = { natural: { treeStep: DEFAULT_TREE_STEP_M }, model: { treeStep: 8 } }

/** Whether a view tool (shadows, relief, water, trees) is on when the address does not say:
 * trees always, the others only in a look, which is made with them. */
export function toolDefault (style, tool) {
  return tool === 'trees' || Boolean(style)
}

/** The grid of the template trees in the file's units: the step in metres divided by the
 * header's `unit_m`, which must give a whole number. A `tree_spacing` the header may still
 * hold is not used. */
export function treeGrid (step, header) {
  const unit = header.unit_m
  const units = Math.round(step / unit)
  if (units < 1 || Math.abs(units * unit - step) > 1e-9 * step) throw new ParamError(`treestep ${step} m is not a whole number of the file's unit ${unit} m`)
  return units
}

/** The ground mesh's step checked against the terrain file's spacing: a whole multiple. */
export function checkTerrainStep (step, cell) {
  const k = Math.round(step / cell)
  if (k < 1 || Math.abs(k * cell - step) > 1e-9 * step) throw new ParamError(`terrainstep ${step} m is not a whole multiple of the terrain file's spacing ${cell} m`)
  return step
}

// A JSON text of a value with object keys sorted, so that two objects compare by content.
function canonical (value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`
  if (value && typeof value === 'object') return `{${Object.keys(value).sort().map(k => `${JSON.stringify(k)}:${canonical(value[k])}`).join(',')}}`
  return JSON.stringify(value)
}

/** The ground mesh's step for a terrain file: the one asked for, checked, or by itself, a
 * coarser one where the map is drawn `light` and the file's spacing and the tiles allow it. */
export function terrainStepOf ({ terrainStep, light }, cell, tileM = 0) {
  const fits = step => [[step, cell], ...(tileM ? [[tileM, step]] : [])].every(([a, b]) => Math.abs(Math.round(a / b) * b - a) < 1e-9 * a && a >= b)
  const step = terrainStep ?? (light && fits(LIGHT_TERRAIN_STEP_M) ? LIGHT_TERRAIN_STEP_M : DEFAULT_TERRAIN_STEP_M)
  if (tileM) checkTileStep(step, tileM)
  return checkTerrainStep(step, cell)
}

/** The ground mesh's step on a tile set's terrain: it must also divide the tile edge, so
 * that the meshes of two neighbouring tiles share their border nodes. */
export function checkTileStep (step, sizeM) {
  const per = Math.round(sizeM / step)
  if (per < 1 || Math.abs(per * step - sizeM) > 1e-9 * sizeM) throw new ParamError(`terrainstep ${step} m does not divide the tile edge ${sizeM} m`)
}

/** The fields by which a terrain file belongs to a city file, `system` and `extent_m`: the
 * first that differs, or null when they agree. */
export function terrainMismatch (cityHeader, terrainHeader) {
  for (const name of ['system', 'extent_m']) {
    if (canonical(cityHeader[name]) !== canonical(terrainHeader[name])) return name
  }
  return null
}

/** Whether a layer is drawn under `?layers=` (null: every layer); `water` names both water
 * layers and `green` the green areas. */
export function layerDrawn (wanted, name) {
  if (!wanted) return true
  return wanted.includes(name) || (name.startsWith('water') && wanted.includes('water')) || (name === 'green_areas' && wanted.includes('green'))
}

export function parseCamera (text) {
  const parts = text.split(',').map(s => s.trim())
  if (parts.length !== 5 || parts.some(p => p === '' || !Number.isFinite(Number(p)))) {
    throw new ParamError(`cam needs five numbers: lon,lat,distance,heading,tilt (got "${text}")`)
  }
  const [lon, lat, distance, heading, tilt] = parts.map(Number)
  if (distance <= 0) throw new ParamError('cam distance must be above 0')
  if (tilt < 0 || tilt > 89) throw new ParamError('cam tilt must lie between 0 and 89 degrees')
  return { lon, lat, distance, heading, tilt }
}

const RUN = /^\d{8}-\d{6}-\d+$/
const KEY = /^[a-z0-9][a-z0-9-]*$/

/** `<folder>/<key>` of an area: the folder as the server lists it, the key after the last
 * slash. */
export function parseAreaRef (text) {
  const cut = text.lastIndexOf('/')
  const folder = text.slice(0, cut)
  const key = text.slice(cut + 1)
  if (cut <= 0 || !KEY.test(key) || folder.split('/').some(p => p === '' || p === '.' || p === '..')) throw new ParamError(`area must be <folder>/<key>, the key lower-case letters, digits and hyphens (got "${text}")`)
  return { folder, key }
}

/** `<longitude>,<latitude>` of a point, longitude first as in an area file's anchor. */
export function parseAnchor (text) {
  const parts = text.split(',')
  const numbers = parts.map(p => p.trim() === '' ? NaN : Number(p))
  if (parts.length !== 2 || !numbers.every(Number.isFinite)) throw new ParamError(`anchor must be <longitude>,<latitude> (got "${text}")`)
  const [lon, lat] = numbers
  if (lon < -180 || lon > 180 || lat < -90 || lat > 90) throw new ParamError(`anchor ${text}: the longitude comes first, from \u2212180 to 180, then the latitude, from \u221290 to 90`)
  return { lon, lat }
}

// a parameter's value with the characters an address keeps as they are left unescaped
function keep (value) {
  return encodeURIComponent(value).replace(/%2F/gi, '/').replace(/%2C/gi, ',')
}

/** The address of the bake panel: `?bake=1` with the area, the point and the run shown. */
export function panelSearch ({ area = null, anchor = null, run = null } = {}) {
  let out = '?bake=1'
  if (area) out += `&area=${keep(`${area.folder}/${area.key}`)}`
  if (anchor) out += `&anchor=${keep(`${anchor.lon},${anchor.lat}`)}`
  if (run) out += `&run=${keep(run)}`
  return out
}

export function parseParams (search) {
  const params = new URLSearchParams(search)
  const dir = params.get('dir')
  const style = params.get('style') || null
  if (style && !Object.hasOwn(STYLES, style)) throw new ParamError(`style must be one of ${Object.keys(STYLES).join(', ')} (got "${style}")`)
  const tool = name => (params.has(name) && params.get(name) !== '' ? params.get(name) === '1' : toolDefault(style, name))
  const result = {
    file: params.get('file') || null,
    dir: dir !== null && dir.trim() !== '' ? folderLink(dir) : null,
    view: params.get('view') || null,
    cam: null,
    layers: null,
    colour: 'default',
    hide: [],
    tunnels: params.get('tunnels') === '1',
    indoor: params.get('indoor') === '1',
    still: params.get('still') === '1',
    style,
    flow: 0,
    snow: null,
    shadows: tool('shadows'),
    relief: tool('relief'),
    water: tool('water'),
    trees: params.get('trees') !== '0',
    terrain: null,
    terrainStep: null, // null: by itself (terrainStepOf)
    light: params.has('light') ? params.get('light') === '1' : null, // null: by the device
    treeStep: style ? STYLES[style].treeStep : DEFAULT_TREE_STEP_M,
    asis: params.get('asis') === '1',
    shapes: params.get('shapes') === '1',
    markings: params.get('markings') === '1',
    set: false,
    strip: null,
    window: DEFAULT_WINDOW_M,
    tiles: params.get('tiles') === '1',
    bake: params.get('bake') === '1',
    area: null,
    anchor: null,
    run: null
  }
  const area = params.get('area')
  if (area !== null) result.area = parseAreaRef(area)
  const anchor = params.get('anchor')
  if (anchor !== null) result.anchor = parseAnchor(anchor)
  const run = params.get('run')
  if (run !== null) {
    if (!RUN.test(run)) throw new ParamError(`run must name a run as <date>-<time>-<n> (got "${run}")`)
    result.run = run
  }
  if ((result.area || result.anchor || result.run) && !result.bake) throw new ParamError('area, anchor and run are addresses of the bake panel: give bake=1')
  if (result.bake && result.file) throw new ParamError('give bake=1 or file, not both')
  result.set = Boolean(result.file && isSetLink(result.file))
  const strip = params.get('strip')
  if (strip !== null) {
    if (!/^-?\d+$/.test(strip.trim())) throw new ParamError(`strip must be the number of a strip of the grid (got "${strip}")`)
    if (!result.set) throw new ParamError('strip names a strip of the grid: give ?file= naming the grid\'s set.json')
    result.strip = strip.trim()
  }
  const windowText = params.get('window')
  if (windowText !== null) {
    const value = Number(windowText)
    if (windowText.trim() === '' || !Number.isFinite(value) || value <= 0) throw new ParamError(`window must be a number of metres above 0 (got "${windowText}")`)
    result.window = value
  }
  const packed = /\.glb$/i.test(result.file ?? '')
  const terrain = params.get('terrain') || (packed ? '1' : null)
  if (terrain !== null && terrain !== '' && terrain !== '0' && result.set) {
    // a set's terrain is its terrain tiles, beside its city tiles
    if (terrain !== '1') throw new ParamError('terrain: a tile set takes ?terrain=1 (the terrain tiles beside its city tiles), not a path')
    result.terrain = 'tiles'
  } else if (terrain !== null && terrain !== '' && terrain !== '0') {
    if (terrain === '1') {
      if (result.file && !packed && !/\.city\.parquet$/.test(result.file)) throw new ParamError('terrain=1 needs ?file= naming a .city.parquet file; give ?terrain=<path> instead')
      result.terrain = result.file && !packed ? result.file.replace(/\.city\.parquet$/, '.terrain.parquet') : OWN_TERRAIN
    } else {
      result.terrain = terrain
    }
  }
  const step = params.get('terrainstep')
  if (step !== null) {
    const value = Number(step)
    if (!Number.isFinite(value) || value <= 0) throw new ParamError(`terrainstep must be a number of metres above 0 (got "${step}")`)
    result.terrainStep = value
  }
  const flow = params.get('flow')
  if (style && flow && flow !== '0') {
    if (!FLOWS.includes(Number(flow))) throw new ParamError(`flow must be one of ${FLOWS.join(', ')} (got "${flow}")`)
    result.flow = Number(flow)
  }
  const snow = params.get('snow')
  if (style && snow) {
    const value = Number(snow)
    if (!Number.isFinite(value) || value < 0 || value > MOST_M) throw new ParamError(`snow must be a height in metres from 0 to ${MOST_M} (got "${snow}")`)
    result.snow = value
  }
  const treeStep = params.get('treestep')
  if (treeStep !== null) {
    const value = Number(treeStep)
    if (treeStep.trim() === '' || !Number.isFinite(value) || value <= 0) throw new ParamError(`treestep must be a number of metres above 0 (got "${treeStep}")`)
    result.treeStep = value
  }
  const cam = params.get('cam')
  if (cam) result.cam = parseCamera(cam)
  const layers = params.get('layers')
  if (layers !== null) result.layers = layers.split(',').map(s => s.trim()).filter(Boolean)
  const hide = params.get('hide')
  if (hide !== null) result.hide = hide.split(',').map(s => s.trim()).filter(Boolean)
  const colour = params.get('colour')
  if (colour !== null) {
    if (!COLOURS.includes(colour)) throw new ParamError(`colour must be one of ${COLOURS.join(', ')} (got "${colour}")`)
    result.colour = colour
  }
  if (result.view && result.cam) throw new ParamError('give view or cam, not both')
  return result
}

// The named view of an area, or an error naming the views that exist.
export function findView (views, area, name) {
  const entry = views[area]
  if (!entry) throw new ParamError(`no views for area "${area}"`)
  const view = entry.views[name]
  if (!view) throw new ParamError(`view "${name}" not found; views of ${area}: ${Object.keys(entry.views).join(', ')}`)
  return view
}

// Camera position and target in the viewer's metres (x east, y up, z south) from a target
// in degrees (`lon`, `lat`, turned into the map's metres by `forward`, the file system's
// projection) or in the map's metres (`x`, `y`), a distance, a heading (the direction the
// camera looks, degrees clockwise from north) and a tilt (degrees from straight down).
// `groundAt` (x, y in metres -> height), with terrain, puts the target on the ground.
export function cameraPose (cam, forward, groundAt = null) {
  const [tx, ty] = cam.x !== undefined ? [cam.x, cam.y] : forward(cam.lon, cam.lat)
  const heading = cam.heading * Math.PI / 180
  const tilt = cam.tilt * Math.PI / 180
  const ground = cam.distance * Math.sin(tilt)
  const height = cam.distance * Math.cos(tilt)
  const east = tx - Math.sin(heading) * ground
  const north = ty - Math.cos(heading) * ground
  const base = groundAt ? groundAt(tx, ty) : 0
  return { target: [tx, base, -ty], position: [east, height + base, -north] }
}
