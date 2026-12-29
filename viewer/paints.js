// The colours of what every look draws alike: the ground, what lies on it, walls and roads are
// one geometry for all the looks, whose vertices name a kind in place of a colour. What colour
// a kind has is a small table of the look, read in the vertex shader, so that a change of the
// look changes the table and no buffer. A vertex carries three bytes where a colour would be:
// its kind; the shade of the slope it lies on, or for a ribbon the looks that draw it
// (roads.js); and the turn of the pattern on it (natural.js `landTurn`), or for a deck its rank
// among those it may share a plane with (thin.js `before`).

import { THREE } from './three-of-page.js'
import { GROUND_COLOUR, FACE_COLOUR, SHADE_MAX, SHADE_MIN } from './drape.js'
import { PARK_COLOUR, FOREST_COLOUR } from './green.js'
import { AREA_COLOURS, LINE_COLOURS, TOWER_COLOUR } from './infrastructure.js'
import { LAND_USE_COLOURS } from './landuse.js'
import { LOOKS, ASIDE_M, SPOTS } from './roads.js'
import { RAIL_CLASSES, ROAD_CLASSES } from './reader.js'
import { CONCRETE, PARAPET, PORTAL, TRENCH, bridgeTint, segmentStyle } from './segments.js'
import { CLIFF_COLOUR, STONE } from './walls.js'
import { WATER_COLOUR } from './water.js'
import { BESIDE, DECKS, before as inFront, thin } from './thin.js'

// What the sides of a deck or a trench are made of, by who runs on it.
const BEARERS = { road: { group: 'road', light: false }, light: { group: 'road', light: true }, rail: { group: 'rail', light: false } }
// The roads on which lanes in one direction are drawn otherwise than lanes in both (natural.js `MARKED`).
const ONE_WAY = ['motorway', 'trunk', 'primary', 'secondary', 'tertiary']
const PARTS = { concrete: CONCRETE, side: CONCRETE, parapet: PARAPET, trench: TRENCH }

/** Every kind: { name, colour, style, part }, its colour that of the plain look; `style` of a road
 * or rail (segments.js), also up on a deck, and `oneway` of one in one direction; `part` of the body under one: { group, light }. */
export const KINDS = [
  { name: 'ground', colour: GROUND_COLOUR },
  { name: 'face', colour: FACE_COLOUR },
  { name: 'water', colour: WATER_COLOUR },
  { name: 'park', colour: PARK_COLOUR },
  { name: 'forest', colour: FOREST_COLOUR },
  { name: 'cliff', colour: CLIFF_COLOUR },
  { name: 'stone', colour: STONE },
  { name: 'concrete', colour: CONCRETE },
  { name: 'tower', colour: TOWER_COLOUR },
  ...Object.entries(LINE_COLOURS).map(([name, colour]) => ({ name: 'line/' + name, colour })),
  ...Object.entries(AREA_COLOURS).map(([name, colour]) => ({ name: 'area/' + name, colour })),
  ...Object.entries(LAND_USE_COLOURS).map(([name, colour]) => ({ name: 'land/' + name, land: name, colour })),
  ...[[1, ROAD_CLASSES], [2, RAIL_CLASSES]].flatMap(([kind, classes]) => Object.keys(classes).map(code => {
    const style = segmentStyle(kind, Number(code))
    return { name: `${style.group}/${style.name}`, colour: style.colour, style }
  })),
  ...Object.keys(ROAD_CLASSES).filter(code => ONE_WAY.includes(ROAD_CLASSES[code])).flatMap(code => {
    const style = segmentStyle(1, Number(code))
    return [['oneway', style.colour], ['oneway/deck', bridgeTint(style.colour)]].map(([on, colour]) => ({ name: `${on}/road/${style.name}`, colour, style, oneway: true }))
  }),
  ...[[1, ROAD_CLASSES], [2, RAIL_CLASSES]].flatMap(([kind, classes]) => Object.keys(classes).map(code => {
    const style = segmentStyle(kind, Number(code))
    return { name: `deck/${style.group}/${style.name}`, colour: bridgeTint(style.colour), style }
  })),
  ...Object.entries(PARTS).flatMap(([name, colour]) => Object.entries(BEARERS).map(([on, part]) => ({ name: `${name}/${on}`, colour, part }))),
  { name: 'portal', colour: PORTAL, part: {} }
]
const numbers = new Map(KINDS.map(({ name }, k) => [name, k]))
/** The number of a kind by its name. */
export const kindOf = name => numbers.get(name)
/** The options of segments.js by which decks and trenches are built of kinds, for the `looks` (bits of
 * roads.js) that draw them. */
export const bodyKinds = looks => ({
  ranks: DECKS.ranks,
  colour: (style, oneway) => [roadKind(style, oneway), looks, 0],
  deck: (style, oneway) => [deckKind(style, oneway), looks, 0],
  body: (colour, style) => [partKind(colour === CONCRETE ? 'concrete' : colour === PARAPET ? 'parapet' : 'trench', style), looks, 0],
  side: style => [partKind('side', style), looks, 0],
  portal: [kindOf('portal'), looks, 0]
})
/** What stands in place of a colour. */
export const landKind = name => [kindOf('land/' + name), 0, 0]
const waysOf = (name, oneway) => (oneway ? kindOf('oneway/' + name) : undefined) ?? kindOf(name)
export const roadKind = (style, oneway = false) => waysOf(`${style.group}/${style.name}`, oneway)
export const deckKind = (style, oneway = false) => waysOf(`deck/${style.group}/${style.name}`, oneway)
export const partKind = (name, style) => kindOf(`${name}/${style.group === 'rail' ? 'rail' : style.light ? 'light' : 'road'}`)
export const FACE_KIND = kindOf('face')
export const GROUND_KIND = [kindOf('ground'), 0, 0]

const keyOf = ([r, g, b]) => (r << 16) | (g << 8) | b
// by colour, of the layers whose kinds have one each
const byColour = new Map(KINDS.filter(({ land, style, part }) => !land && !style && !part).map(({ name, colour }) => [keyOf(colour), kindOf(name)]))

/** Packed geometry of water, green, walls or structures with kinds in place of its colours, in
 * place. */
export function toKinds (data) {
  const c = data.colours
  if (!c) return data
  for (let k = 0; k < c.length; k += 3) {
    const kind = byColour.get(keyOf([c[k], c[k + 1], c[k + 2]]))
    if (kind === undefined) throw new Error(`no kind has the colour ${c[k]},${c[k + 1]},${c[k + 2]}`)
    c[k] = kind
    c[k + 1] = 0
    c[k + 2] = 0
  }
  return data
}

const spotWay = look => ({ model: 'spotWayModel', plain: 'spotWayPlain' }[look])
const readSpots = (shader, { low, step }) => Object.assign(shader.uniforms, { spotLow: { value: low }, spotStep: { value: step } })
/** The material that draws such a body into a shadow map, where the look has it. `grid`: of its vertices, where
 * they are packed (roads.js `packSpots`), else null. */
export function asideDepth (look, grid = null) {
  const material = new THREE.MeshDepthMaterial()
  if (grid) {
    const way = spotWay(look)
    material.onBeforeCompile = shader => {
      readSpots(shader, grid)
      shader.vertexShader = SPOTS + shader.vertexShader.replace('#include <begin_vertex>', `vec3 transformed = spotPlace(spot)${way ? ` + ${way}(spot)` : ''};`)
    }
    material.customProgramCacheKey = () => 'spots ' + look
    return material
  }
  const aside = { model: 'aside.xy', plain: 'aside.zw' }[look]
  material.onBeforeCompile = shader => {
    shader.vertexShader = 'attribute vec4 aside;\n' + shader.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>\n  transformed.xz += ${aside} * ${ASIDE_M.toFixed(8)};`)
  }
  material.customProgramCacheKey = () => 'aside ' + look
  return material
}

/** A look's table: its colour of every kind (`colourOf` takes one of KINDS) as the shader reads it. */
export const paintsOf = colourOf => Float32Array.from(KINDS.flatMap(kind => [...colourOf(kind)]), v => v / 255)
export const plainPaints = () => paintsOf(({ colour }) => colour)

/**
 * A material that reads kinds in place of colours. `look`: 'plain', 'natural' or 'model';
 * `paints`: its table; `paint`, what the geometry says of itself: 'lying' (with the shade of the
 * slope, which the plain look draws), 'standing', 'ribbon' (a road off the ground, as wide as the look has it) or 'lanes' (one
 * on the ground, whose third byte says where its lane lines are, lanes.js, and no rank);
 * `beside`: its vertices know those beside them (thin.js); `grid`: that of vertices that are packed
 * (roads.js `packSpots`), or null.
 */
export function painted (material, look, paints, paint, beside = false, grid = null) {
  const before = material.onBeforeCompile
  const key = material.customProgramCacheKey
  const lanes = paint === 'lanes'
  const ribbon = lanes || paint === 'ribbon'
  const shaded = look === 'plain' && paint === 'lying'
  const bit = 1 << LOOKS.indexOf(look)
  const aside = { model: 'aside.xy', plain: 'aside.zw' }[look]
  const way = spotWay(look)
  const code = grid ? 'spotCode(spot)' : 'floor(color * 255. + .5)'
  const isOther = `mod(floor(${code}.g / ${bit}.), 2.) < 1.`
  const from = grid
    ? tail => `spotPlace(spot${tail})${way ? ` + ${way}(spot${tail})` : ''}`
    : tail => `position${tail}${aside ? ` + vec3(${aside.replace('.', tail + '.')}, 0.).xzy * ${ASIDE_M.toFixed(8)}` : ''}`
  const head = `${grid ? SPOTS + '#define pull spotPull()' : ''}
#ifdef USE_COLOR
uniform vec3 paints[${KINDS.length}];
vec3 paintOf () {
  vec3 code = ${code};
  vec3 colour = paints[int(code.x)];
  ${shaded ? `colour = min(colour * (code.y * ${((SHADE_MAX - SHADE_MIN) / 255).toFixed(8)} + ${SHADE_MIN.toFixed(4)}), vec3(1.));` : ''}
  ${look === 'natural' && !ribbon ? 'colour.rg += vec2(mod(code.z, 4.), floor(code.z / 4.)) / 255.;' : ''}
  return colour;
}
${ribbon ? `${aside && !grid ? 'attribute vec4 aside;' : ''}
// a triangle that this look does not draw shrinks to a point
vec3 placeOf () {
  if (${isOther}) return vec3(0.);
  return ${from('')};
}
` : ''}${lanes ? `float laneCode () { return ${code}.z; }` : ''}
#endif
`
  material.onBeforeCompile = (shader, renderer) => {
    before.call(material, shader, renderer)
    shader.uniforms.paints = { value: paints }
    if (grid) readSpots(shader, grid)
    // the names are those of attributes, and of fields of structures in three.js's own text
    let text = shader.vertexShader.replace('#include <color_vertex>', '#include <color_vertex>\n#ifdef USE_COLOR\n  vColor.rgb = paintOf();\n#endif').replace(/(?<![\w.])color(?=\.[rgb]+\b)/g, 'paintOf()')
    if (ribbon) text = text.replace('#include <begin_vertex>', 'vec3 transformed = placeOf();').replace(/(?<![\w.])position(?!\w)/g, 'placeOf()')
    if (grid) text = text.replace('attribute float pull;', '')
    if (ribbon) text = text.replace('void main() {', 'void paintMain() {') + `
void main() {
  paintMain();
  ${lanes ? '' : inFront(`${code}.b`, DECKS.part)}
}
`
    shader.vertexShader = text
    if (beside && !ribbon) thin(shader)
    else if (beside) thin(shader, { own: 'placeOf()', beside: from, skip: `${isOther} || ${code}.r == ${FACE_KIND}.`, attributes: grid ? null : BESIDE + (aside ? '\nattribute vec4 asideBefore;\nattribute vec4 asideAfter;' : '') })
    shader.vertexShader = head + shader.vertexShader
  }
  if (beside) material.blending = THREE.CustomBlending
  material.customProgramCacheKey = () => `${look[0]}${beside ? 'b' : ''}${lanes ? 'l' : ''}${grid ? 'p' : ribbon ? 'r' : shaded ? 's' : 'k'}|${key.call(material)}`
  material.userData.paint = paint
  return material
}
