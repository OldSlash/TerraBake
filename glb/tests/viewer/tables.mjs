// The tables of the viewer's plain look as one JSON object, from the modules in the folder given:
// name -> value. The names are those tests/rules.rs gives the library's own.
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const folder = resolve(process.argv[2])
const load = name => import(pathToFileURL(join(folder, name)))
const [THREE, segments, roads, landuse, green, water, walls, works, mesh, drape, { SHAPE }, { HOUSE }, { ORDER }, reader, params, lighting, prepare, { ARCHES }, { MOUTH, OVER, UNDER }, trunks] = await Promise.all([
  'vendor/three/three.module.js', 'segments.js', 'roads.js', 'landuse.js', 'green.js', 'water.js', 'walls.js', 'infrastructure.js', 'mesh.js',
  'drape.js', 'shape.js', 'houses.js', 'order.js', 'reader.js', 'params.js', 'lighting.js', 'prepare.js', 'arches.js', 'openings.js', 'trunks.js'
].map(load))

const out = {}
const byCode = (table, value) => Object.keys(table).map(Number).sort((a, b) => a - b).map(value)

// --- the ground
const { Ground, LEVEL } = drape
Object.assign(out, {
  'step of the ground': params.DEFAULT_TERRAIN_STEP_M,
  'colour of the ground': drape.GROUND_COLOUR,
  'colour of cut and fill faces': drape.FACE_COLOUR,
  'bounds of the shade': [drape.SHADE_MIN, drape.SHADE_MAX],
  'level roads: spacing, bend, face': [LEVEL.spacing, LEVEL.bend, LEVEL.face],
  'mouths: lean, lean for, steep': [LEVEL.lean, LEVEL.leanFor, LEVEL.steep],
  'the shaped ground': Object.values(SHAPE),
  'houses on a slope': Object.values(HOUSE),
  'houses over a street': Object.values(OVER),
  'houses under a deck': Object.values(UNDER),
  'mouths of passages': Object.values(MOUTH)
})
// the shade in the middle of slopes that rise so much a metre to the east and to the north
for (const [east, north] of [[0, 0], [0.5, 0], [0, 0.5], [-0.2, 0.1], [3, 3], [-1, -1]]) {
  const h = Float32Array.from({ length: 9 }, (_, k) => 20 * (k % 3) * east + 20 * Math.floor(k / 3) * north)
  out[`shade of a slope ${east} east, ${north} north`] = Ground.of({ h, nx: 3, ny: 3, step: 20, x0: 0, y0: 0 }).shadeAt(20, 20)
}
for (const [name, hex] of Object.entries(lighting.palette)) out[`palette: ${name}`] = new THREE.Color(hex).toArray()
// one order may be a group of kinds: the others are held by the areas' tests
Object.assign(out, {
  'order: ground': ORDER.ground,
  'order: base kinds of land use': ORDER.landUseBase,
  'order: parks and grass': ORDER.green,
  'order: forest': ORDER.forest,
  'order: surface kinds of land use': ORDER.landUseSurface,
  'order: cliffs': ORDER.cliffs,
  'order: water': ORDER.water,
  'order: flat structures': ORDER.infrastructure,
  'order: ribbons': ORDER.ribbons
})

// --- the flat layers
const oneOf = kind => ({ kind: [kind], columns: {} })
byCode(reader.LAND_USE_KINDS, code => {
  const name = reader.LAND_USE_KINDS[code]
  out[`land use ${code}`] = [name, landuse.LAND_USE_COLOURS[name], landuse.isSurface(oneOf(code), 0)]
})
byCode(reader.WATER_LINE_KINDS, code => {
  const name = reader.WATER_LINE_KINDS[code]
  out[`water line ${code}`] = [name, water.WATER_LINE_WIDTH[name]]
})
Object.assign(out, {
  'kinds of land use': Object.keys(reader.LAND_USE_KINDS).length,
  'kinds of water lines': Object.keys(reader.WATER_LINE_KINDS).length,
  'colour of water': water.WATER_COLOUR,
  'colour of parks': green.PARK_COLOUR,
  'colour of forests': green.FOREST_COLOUR,
  'kind of a forest': byCode(reader.GREEN_KINDS, code => code).find(code => reader.GREEN_KINDS[code] === 'forest')
})

// --- roads and rail
const code = name => Number(Object.keys(reader.SPAN_KINDS).find(kind => reader.SPAN_KINDS[kind] === name))
out['kinds of spans'] = ['bridge', 'tunnel', 'order', 'width', 'indoor', 'covered'].map(code)
out['numbers of a span'] = reader.SPAN_FIELDS
for (const [kind, group, classes] of [[1, 'road', reader.ROAD_CLASSES], [2, 'rail', reader.RAIL_CLASSES]]) {
  out[`classes of ${group}`] = Object.keys(classes).length
  byCode(classes, code => {
    const { name, width, colour, rank, light } = segments.segmentStyle(kind, code)
    out[`${group} ${code}`] = [classes[code], name, width, colour, rank, light, segments.bridgeTint(colour)]
  })
}
// how far a pier reaches along a deck along x
const pier = rail => {
  const points = [0, 30].map(x => ({ x, y: 20 }))
  return segments.placePiers([{ points, xs: [0, 30], ys: [0, 0], deckThickness: 1, half: 5, cls: 0, spacing: 10, rail }], [], 1)[0].along
}
Object.assign(out, {
  'limit of a mitre': segments.MITER_LIMIT,
  'height of a parapet': segments.PARAPET_M,
  'lowest underside with piers': segments.PIER_MIN_M,
  'spacing of piers: road, rail, light': [segments.PIER_SPACING_M.road, segments.PIER_SPACING_M.rail, segments.PIER_SPACING_M.light],
  'arches: span, steel, least, low, old stone, open, high, beam, storey': [ARCHES.span, ARCHES.steel, ARCHES.least, ARCHES.low, ARCHES.masonry, ARCHES.open, ARCHES.high, ARCHES.beam, ARCHES.storey],
  'thickness of decks': [segments.DECK_THICKNESS_M, segments.LIGHT_DECK_THICKNESS_M],
  'concrete, parapet, trench, portal': [segments.CONCRETE, segments.PARAPET, segments.TRENCH, segments.PORTAL],
  'pier of a road and of rails along the deck': [pier(false), pier(true)],
  // the page's own module needs a page: what it says of the piers is read from its text
  'colour of a pier': Math.round(Number(/const concrete = .* : \[([\d.]+), \1, \1\]/.exec(readFileSync(join(folder, 'scene.js'), 'utf8'))?.[1]))
})

// --- buildings: the text of the shader that paints them
const { house } = mesh.plainHouses()
out['height of the lightest house, and the colours from low to high of walls and roof'] = [
  Number(/float\(height\) \/ (\d+)\./.exec(house)?.[1]),
  ...[...house.matchAll(/vec3\(([\d.]+), ([\d.]+), ([\d.]+)\)/g)].map(found => found.slice(1).map(Number))
]

// --- walls and structures
byCode(reader.WALL_KINDS, code => {
  const name = reader.WALL_KINDS[code]
  const { width, colour } = walls.wallStyle(oneOf(code), 0)
  out[`wall ${code}`] = name === 'cliff' ? [name, walls.CLIFF_WIDTH_M, walls.CLIFF_COLOUR] : [name, width, colour]
})
out['kinds of walls'] = Object.keys(reader.WALL_KINDS).length
const codes = byCode(reader.INFRASTRUCTURE_CLASSES, code => code)
for (const code of [...codes, codes.length + 1]) {
  const drawn = [0, 1, 2, 3].map(role => {
    const layer = { featureCount: 1, kind: [code], roles: [role], partOffsets: [0, 1], vertexOffsets: [0, role === 3 ? 1 : 4], x: [0, 9, 9, 0], y: [0, 0, 9, 9], columns: { height_dm: [0] } }
    const how = works.drawnAs(layer, 0)
    if (!how) return null
    const { flat, lines, towers } = works.infrastructureGeometry(layer, 1)
    const made = { area: flat, line: lines, tower: towers }[how]
    const type = works.classOf(layer, 0)[0]
    const top = made.positions.reduce((most, v, k) => (k % 3 === 1 ? Math.max(most, v) : most), 0)
    return [how, how === 'line' ? works.LINE_WIDTH_M[type] : 0, top, Array.from(made.colours.subarray(0, 3))]
  })
  out[`structure ${code}`] = [...works.classOf({ kind: [code] }, 0), drawn]
}
Object.assign(out, { 'width of a tower': works.TOWER_WIDTH_M, 'colour of a tower': works.TOWER_COLOUR })

// --- trees: the corners of the template and their colours, each once
out['step of the template trees'] = params.DEFAULT_TREE_STEP_M
out['room of a trunk'] = [trunks.TRUNK.half, trunks.TRUNK.beside, trunks.TRUNK.under]
const template = prepare.treeTemplate()
const { position, color } = template.attributes
const corners = new Set()
// but for the middles of the lids
for (let v = 0; v < position.count; v++) {
  const at = [position.getX(v), position.getY(v), position.getZ(v)]
  if (at[0] || at[2] || at[1] === 8) corners.add(JSON.stringify([...at, Math.round(255 * color.getX(v)), Math.round(255 * color.getY(v)), Math.round(255 * color.getZ(v))].map(c => Math.round(c * 1e4) / 1e4 + 0)))
}
out['corners of a tree'] = [...corners].map(text => JSON.parse(text)).sort(compare)
function compare (a, b) {
  const k = a.findIndex((v, n) => v !== b[n])
  return k < 0 ? 0 : a[k] - b[k]
}
console.log(JSON.stringify(out))
