// The colours of the "model" look (?style=model): an architectural model of card and wood.
// Every colour the geometry modules write is replaced by one of this small palette, and
// every building takes a wall and a roof from it by where it stands, so that it keeps them
// whatever tiles are loaded. Colours are written as they show (sRGB) and stored linear, as
// three.js reads vertex colours. Pure functions, tested under Node.

import { PARK_COLOUR, FOREST_COLOUR } from './green.js'
import { FACTS, ROOF } from './blocks.js'
import { CUT, CUTS } from './model-buildings.js'
import { LAND_USE_COLOURS } from './landuse.js'
import { ROAD_CLASSES, RAIL_CLASSES } from './reader.js'
import { segmentStyle, bridgeTint, CONCRETE, PARAPET, TRENCH, PORTAL } from './segments.js'
import { STONE, CLIFF_COLOUR } from './walls.js'
import { AREA_COLOURS, LINE_COLOURS, TOWER_COLOUR } from './infrastructure.js'

// From how many metres a pixel on the walls of a cut show no openings any more: where one is half a storey
// high (model.js `cutFacade`), a storey being up to 1.6 times its own height, the ground floor a metre more.
const LOST = Array.from({ length: 16 }, (_, k) => (CUTS[k] ? 0.51 * Math.max(1.6 * CUTS[k].storey, CUTS[k].ground + 1) : 1e9))

/** '#rrggbb' as it shows -> linear bytes [r, g, b]. */
export function linear (hex) {
  return [1, 3, 5].map(k => {
    const c = parseInt(hex.slice(k, k + 2), 16) / 255
    return Math.round(255 * (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
  })
}

export const GROUND = '#b1ac9f'
export const FACE = '#a19c90'
export const EDGE = '#cdb590'
// The thin tracks on the beds of the railways, and their width in metres.
export const TRACK = '#d8d4c9'
export const TRACK_WIDTH_M = 1.2
export const PARK = '#b1cb88'
export const FOREST = '#74a058'

export const ROADS = {
  motorway: '#8f9796', trunk: '#8f9796', primary: '#8f9796', secondary: '#949b9a',
  tertiary: '#999f9d', residential: '#a0a5a1', unclassified: '#a0a5a1', living_street: '#a3a7a2',
  service: '#a7a8a0', pedestrian: '#c4c0b4', track: '#bdb5a0', cycleway: '#b8b4a7',
  footway: '#bdb9ac', steps: '#b8b3a6', path: '#bfb7a2', bridleway: '#bfb7a2', unknown: '#a7a8a0'
}
// The roads up on decks, a little lighter than on the ground; the walks beside them light.
const DECK = '#a2a6a2'
const DECK_WALK = '#cfcabd'
export const RAIL = '#99938a'
export const LAND = {
  other: '#b0ac9f', residential: '#b3ae9f', commercial: '#b7afa2', industrial: '#a8a8a3',
  education: '#b5ad97', medical: '#b8aca3', religious: '#b3ae98', cemetery: '#a2b18d',
  sport: '#93b683', playground: '#b7ae93', plaza: '#c6c1b4', parking: '#9da19f',
  construction: '#b9b2a1', garden: '#a5c086', transport: '#a29f97', military: '#aba898',
  entertainment: '#b7ab9d', agriculture: '#bcc48e', shrub: '#97b277', sand: '#dccba4',
  wetland: '#9cc09c', rock: '#bcae9b', scree: '#c7baa5', glacier: '#fbf8f1'
}

const key = c => (c[0] << 16) | (c[1] << 8) | c[2]

/** The palette as a table from the colours the geometry modules write to the look's own. */
export function paintTable () {
  const table = new Map()
  const set = (from, hex) => table.set(key(from), linear(hex))
  for (const [kind, classes] of [[1, ROAD_CLASSES], [2, RAIL_CLASSES]]) {
    for (const code of Object.keys(classes)) {
      const { name, colour, light } = segmentStyle(kind, Number(code))
      const hex = kind === 2 ? RAIL : ROADS[name] || ROADS.unknown
      set(colour, hex)
      set(bridgeTint(colour), kind === 2 ? RAIL : light ? DECK_WALK : DECK)
    }
  }
  for (const [name, colour] of Object.entries(LAND_USE_COLOURS)) set(colour, LAND[name])
  set(PARK_COLOUR, PARK)
  set(FOREST_COLOUR, FOREST)
  set(CONCRETE, '#b9b4a8')
  set(PARAPET, '#d6d1c5')
  set(TRENCH, '#899290')
  set(PORTAL, '#7f8886')
  set(STONE, '#cfc0a6')
  set(CLIFF_COLOUR, '#b5a288')
  set(AREA_COLOURS.bridge, '#c4c0b4')
  set(AREA_COLOURS.pier, '#d8c6a4')
  set(AREA_COLOURS.quay, '#b5b0a4')
  set(AREA_COLOURS.platform, '#d5d0c3')
  set(LINE_COLOURS.power, '#8e9594')
  set(LINE_COLOURS.aerialway, '#8e9594')
  set(TOWER_COLOUR, '#a9aeab')
  return table
}

/** The colours of packed geometry replaced by the table's, in place; a colour the table
 * lacks stays. Before any shade is worked into them. */
export function repaint (data, table) {
  const c = data.colours
  let last = -1
  let to = null
  for (let k = 0; k < c.length; k += 3) {
    const from = (c[k] << 16) | (c[k + 1] << 8) | c[k + 2]
    if (from !== last) {
      last = from
      to = table.get(from)
    }
    if (to) { c[k] = to[0]; c[k + 1] = to[1]; c[k + 2] = to[2] }
  }
  return data
}

const WALLS = ['#ddd1be', '#d9caaf', '#e0d8ca', '#d2bf9f', '#d9c5a9', '#c8b492', '#c9c6bd', '#c6ab8b', '#d9d5cc', '#cfb79a', '#bdb6a6'].map(linear)
const ROOFS = ['#fbf6ec', '#f8efe0', '#fdfaf4', '#f3e8d5', '#f7ecd9', '#eedfc7', '#e4e2da', '#decdb2', '#f4f2ec', '#e9d6bb', '#d6d1c4'].map(linear)
const SHED = { wall: linear('#a4a9a5'), roof: linear('#bfc2ba') }
const SHAFT = { wall: linear('#bfb8a9'), roof: linear('#d8d2c4') }
const CLAY = ['#cda78e', '#c39c84', '#d2b299', '#c4a691', '#d6bda3'].map(linear)
// Muted boards for the buildings whose use the data states, by the building layer's kind.
const BOARDS = {
  2: [['#cbb99f', '#e7dcc8'], ['#b9b5a9', '#d8d4c8']],
  3: [['#b4b1a6', '#cdccc2'], ['#a8a9a2', '#c2c5bf']],
  4: [['#c8b294', '#dac8ab'], ['#d2c4a9', '#d5bc9d']],
  5: [['#c3a48b', '#bd9880']],
  6: [['#aeb0a8', '#c3c8c4']],
  7: [['#b89b78', '#cfb591']]
}
for (const [kind, boards] of Object.entries(BOARDS)) BOARDS[kind] = boards.map(([wall, roof]) => ({ wall: linear(wall), roof: linear(roof) }))

/**
 * How the houses of the look are painted (blocks.js `paintHouses`). Long low roofs over platforms and
 * walks keep to the ground's tone. Half of the buildings of a known use other than housing take a
 * board of their own; small low houses take clay roofs now and then, the rest stays light. A mere
 * shaft without storeys, narrow and high and standing in the water, as the towers of a bridge do,
 * or higher than anyone builds a house so narrow, has a colour of its own and no openings. The byte
 * of the walls is their cut (model-buildings.js), that of a roof what it carries and in the upper
 * three bits its height (1.6 m times the square).
 */
export function modelHouses () {
  const vec = c => `vec3(${c.map(v => v.toFixed(1)).join()})`
  const list = colours => colours.flat().map(v => +v.toFixed(1))
  // one of four numbers under 256, by the last two bits of a number
  const oneOf = (four, by) => `(${four.reduce((n, v, k) => n + v * 2 ** (8 * k), 0)}u >> 8u * (${by} & 3u) & 255u)`
  const kinds = Array.from({ length: 16 }, (_, k) => BOARDS[k] ?? [])
  const boards = kinds.flat()
  const lists = { walls: list(WALLS), roofs: list(ROOFS), clays: list(CLAY), boards: list(boards.flatMap(b => [b.wall, b.roof])), uses: kinds.flatMap((b, k) => [kinds.slice(0, k).flat().length, b.length]) }
  return { key: 'model', bays: CUTS.map(cut => cut.bay), lost: LOST, lists, house: `
uniform vec3 walls[${WALLS.length}];
uniform vec3 roofs[${ROOFS.length}];
uniform vec3 clays[${CLAY.length}];
uniform vec3 boards[${2 * boards.length}];
uniform vec2 uses[16];
uint cutOf(uint kind, uint height, uint area, uint seed) {
  if (height < 26u || area == 0u || kind == 8u || kind == 5u) return ${CUT.blank}u;
  if (height > 450u) return ${oneOf([CUT.piers, CUT.bands, CUT.grid, CUT.frame], 'seed')};
  if (kind == 3u || kind == 6u || kind == 7u) return ${CUT.hall}u;
  if (kind == 4u) return ${CUT.civic}u;
  if (kind == 2u || height > 260u || area > 4u) return height < 90u && area == 6u ? ${CUT.hall}u : ${oneOf([CUT.ribbon, CUT.frame, CUT.flats, CUT.civic], 'seed')};
  if (height < 110u && area < 3u) return ${CUT.house}u;
  return ${oneOf([CUT.flats, CUT.flats, CUT.house, CUT.frame], 'seed')};
}
uvec2 houseLook(ivec2 at, uint height, uint flags) {
  uint hash = placeHash(at);
  uint seed = blockSeed(at);
  uint kind = flags >> ${FACTS.kind} & 15u;
  uint area = flags >> ${FACTS.model} & 7u;
  bool shaft = area < 2u && height > (isSo(flags, ${FACTS.wet}) ? 120u : 700u);
  bool narrow = shaft || isSo(flags, ${FACTS.long});
  float tone = .95 + .05 * float(hash >> 24 & 15u) / 15.;
  uint n = hash % ${WALLS.length}u;
  if (height > 600u) n %= 3u;
  uvec2 use = uvec2(uses[kind]);
  vec3 wall = walls[n] * tone;
  vec3 roof = roofs[n];
  float clay = isSo(flags, ${FACTS.wide}) ? 0. : height < 120u ? .24 : height < 250u ? .1 : height < 450u ? .03 : 0.;
  if (float(hash >> 8 & 1023u) / 1024. < clay) roof = clays[(hash >> 20) % ${CLAY.length}u];
  roof *= tone;
  if (use.y > 0u && height < 450u && (hash >> 5 & 1u) == 1u) {
    uint board = 2u * (use.x + (hash >> 6) % use.y);
    wall = boards[board] * tone;
    roof = boards[board + 1u] * tone;
  }
  if (height < 140u && isSo(flags, ${FACTS.wider}) && isSo(flags, ${FACTS.long})) { wall = ${vec(SHED.wall)}; roof = ${vec(SHED.roof)}; }
  if (shaft) { wall = ${vec(SHAFT.wall)}; roof = ${vec(SHAFT.roof)}; }
  uint code = narrow || height < 26u ? ${ROOF.plain}u : area < 4u ? ${ROOF.low}u : (seed >> 4 & 3u) != 0u && height > 90u ? ${ROOF.plant}u : ${ROOF.panels}u;
  uint high = min(7u, uint(ceil(sqrt(float(height) / 16.) - 1e-4))) << 5;
  return uvec2(blockBytes(wall, narrow ? ${CUT.blank}u : cutOf(kind, height, area, seed)), blockBytes(roof, high | code));
}` }
}
