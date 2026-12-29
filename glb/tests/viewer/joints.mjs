// How the viewer joins the roads of a map, from its own modules run under Node:
//
//   node joints.mjs <viewer folder> <city file> <terrain file or -> <origin east> <origin north> <list>...
//
// In place of the city file may stand a map made up by a test, as JSON: { unit, lines: [{ kind, class, oneway,
// spans, zs, points }], houses: [{ kind, source, height, ring }], water: [ring], supports: [place], trees: [place], terrain: null or { header, pointsX, pointsY, heights } }.
// The origin is that of the library, in units, so that both have the same places to the last bit. The output
// is a line of JSON, how many numbers each list has, and then the numbers as 64-bit floats. The lists:
//
//   lines    of every line its kind, class and number of vertices
//   places   of every vertex east and north in units
//   starts   where the members of each meeting point begin
//   members  of every member its line, part, vertex, way along the edge and what it does
//   main     of every point the two ways that go on, -1 for none
//   roles    of every member
//   square   of every way out of a point
//   high     the points where a way is off the ground
//   room     with every road as wide as it has room: of every vertex east, north and height in metres
//   states   the same: of every edge tunnel, bridge, enclosed, level, width, where the deck goes on and what a bridge is built as
//   added    of every member its vertex and its way along the edge then
//   chosen   of every point whether it is joined by the lines as the file has them
//   joined   and whether it is as the looks draw them
//   ends     the roles and the square ends that go with that
//   bases    the ground under every vertex of the lines as the plain look draws them
//   standing of every way out of a point how the plain look cuts it off the ground (`cutRow`)
//   lying    the same of the three looks on the ground
//   ribbons  what the plain look draws of the roads on the ground, without the faces beside them: of every
//            triangle the three places of its corners and the bytes of its colour
//   bodies   the same of what stands or is sunk in, the bodies of the arches among it
//   piers    of every pier its place, the height of its foot, its height, and its size along and across
//   openings of every building that stands over a street or ends under a deck its first corner in units, its foot and its top in
//            decimetres and whether piers stand beneath it, in order
//   mouths   of every mouth of a passage through a building its foot over the ground, its height, how many points
//            it has and the first and the last of them in metres, in order
//   junctions the triangles of the surfaces of the junctions, as the plain look has them
//   trees    where the mapped trees stand that have room, east and north in metres, in order
import { readFileSync, writeSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const [viewer, cityFile, terrainFile, east, north, ...lists] = process.argv.slice(2)
const load = name => import(pathToFileURL(join(resolve(viewer), name)))
const { deckGround } = await load('deck-ground.js')
const { deckFloors } = await load('deck-floor.js')
const [{ Pool }, { openCity, readCity }, { openTerrain }, params, { packLayer, unpackLayer }, { mergeLayers }, meets, joints, { fitRoads }, { streetWidths }, segments, { looksOf, widthsOf }, { ribbonLook }, { isMountain, modelRoadWidth }, { LEVEL, carriedBases, levelLine, segmentBases }, { shapedGround, streetsOf }, { readTerrain }, { waterTest }, { junctionsOf, withStreets, openingsOf: surfacesOver }, { openingsOf }, trunks, { polygonClearance }, { waterLinePieces }] = await Promise.all(['pool.js', 'reader.js', 'terrain.js', 'params.js', 'prepare.js', 'tiles.js', 'meets.js', 'joints.js', 'road-room.js', 'street-widths.js', 'segments.js', 'roads.js', 'natural.js', 'model-fields.js', 'drape.js', 'shape.js', 'terrain.js', 'water.js', 'junctions.js', 'openings.js', 'trunks.js', 'green.js', 'prepare.js'].map(load))

const bytes = path => {
  const data = readFileSync(path)
  return data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength)
}
const origin = [Number(east), Number(north)]
const { edgeStates, vertexHeights } = segments

// the segment layer of a file, from the viewer's own steps
async function layerOfFile () {
  const city = bytes(cityFile)
  const terrain = terrainFile === '-' ? null : bytes(terrainFile)
  const { header, groups } = openCity(city)
  const { unit_m: unit, settings } = header
  const extent = header.extent_m.map((v, k) => v - origin[k % 2] * unit)
  const terrainStep = params.DEFAULT_TERRAIN_STEP_M
  const held = new Pool({ here: true }).open({
    files: [{ label: null, groups: groups.map(g => ({ layer: g.layer, length: g.length })), terrain: terrain && { label: null, blocks: openTerrain(terrain).blocks.length, anchorProblem: '%s' } }],
    unit,
    origin,
    extent,
    header: { unit_m: unit, settings },
    sizeM: 0,
    terrainStep,
    nodes: terrain ? (extent[2] - extent[0]) * (extent[3] - extent[1]) / terrainStep ** 2 : 0,
    ownSnow: null,
    workers: 1,
    params: { layers: null, indoor: false, hide: [], colour: 'default', treeSteps: { plain: params.DEFAULT_TREE_STEP_M, model: params.STYLES.model.treeStep } }
  }, { 'city:0': city, ...(terrain && { 'terrain:0': terrain }) })
  const [built, wet, known, planted, streams] = [1, 3, 9, 6, 4].map(code => groups.some(g => g.layer === code)) // the codes of houses, areas of water, points of roads, trees and lines of water
  await held.want(['layer:segments', ...(planted ? ['layer:trees'] : []), ...(streams ? ['layer:water_lines'] : []), ...(wet ? ['layer:water_areas'] : []), ...(built ? ['layer:buildings'] : []), ...(known ? ['layer:road_points'] : [])])
  const all = terrain && mergeLayers([await readCity(city)], origin)
  const [streets, water, lines] = [2, 3, 4].map(code => all?.find(l => l.code === code) ?? null)
  const points = known && unpackLayer(held.get('layer:road_points'))
  const supports = Array.from({ length: points ? points.featureCount : 0 }, (_, f) => f).filter(f => points.kind[f] >= 4).map(f => [points.x[f] * unit, points.y[f] * unit, points.kind[f]])
  return { supports, trees: planted && unpackLayer(held.get('layer:trees')), streams: streams && unpackLayer(held.get('layer:water_lines')), houses: built && unpackLayer(held.get('layer:buildings')), water: wet && unpackLayer(held.get('layer:water_areas')), unit, layer: unpackLayer(held.get('layer:segments')), surface: terrain && shapedGround(await readTerrain(terrain), terrainStep, origin.map(v => v * unit), unit, { water, lines, streets: streetsOf(streets, unit) }), heights: settings?.heights ?? {} }
}
// the same of a made-up map
function layerOfLines () {
  const { unit, lines, terrain, houses, water, supports, trees } = JSON.parse(readFileSync(cityFile))
  // areas of one ring each
  const areas = rings => {
    const out = { featureCount: rings.length, partOffsets: [0], vertexOffsets: [0], x: [], y: [] }
    for (const ring of rings) {
      for (const [x, y] of ring) { out.x.push(x - origin[0]); out.y.push(y - origin[1]) }
      out.vertexOffsets.push(out.x.length)
      out.partOffsets.push(out.vertexOffsets.length - 1)
    }
    return rings.length ? out : null
  }
  const river = areas(water)
  const none = () => lines.map(() => null)
  const zeros = () => lines.map(() => 0)
  const layer = { code: 2, name: 'segments', featureCount: lines.length, kind: lines.map(l => l.kind), block: zeros(), roles: zeros(), partOffsets: [0], vertexOffsets: [0], x: [], y: [], columns: { class: lines.map(l => l.class), subclass: zeros(), spans: lines.map(l => l.spans), zs: lines.map(l => l.zs), oneway: lines.map(l => l.oneway), line_key: none(), piece_start_dm: none(), cut_start: zeros(), cut_end: zeros() } }
  for (const { points } of lines) {
    for (const [x, y] of points) { layer.x.push(x); layer.y.push(y) }
    layer.vertexOffsets.push(layer.x.length)
    layer.partOffsets.push(layer.vertexOffsets.length - 1)
  }
  const [merged] = mergeLayers([{ header: { unit_m: unit }, layers: [layer] }], origin)
  const built = areas(houses.map(house => house.ring))
  if (built) Object.assign(built, { kind: houses.map(house => house.kind), columns: { height_dm: houses.map(house => house.height), height_source: houses.map(house => house.source), min_height_dm: houses.map(() => 0) } })
  return { unit, layer: merged, houses: built, water: river, trees: areas(trees.map(place => [place])), supports: supports.map(p => p.map((v, k) => (v - origin[k]) * unit)), surface: terrain && shapedGround({ ...terrain, heights: Int32Array.from(terrain.heights) }, params.DEFAULT_TERRAIN_STEP_M, origin.map(v => v * unit), unit, { water: river, streets: streetsOf(merged, unit) }), heights: {} }
}
const { unit, layer, surface, heights, water = null, houses = null, supports, trees = null, streams = null } = cityFile.endsWith('.json') ? layerOfLines() : await layerOfFile()

// each list is worked out when it is asked for
const known = new Map()
const once = (name, make) => () => { if (!known.has(name)) known.set(name, make()); return known.get(name) }
const table = once('table', () => meets.meetingPoints(layer, unit))
const who = once('who', () => joints.whoGoesOn(layer, unit, table()))
const fitted = once('fitted', () => {
  const own = unpackLayer(packLayer(fitRoads(layer, unit, trees || null, streetWidths(layer, unit, houses ? [houses] : []))))
  if (surface) {
    const { vertices, bases } = carriedBases(own, unit, surface, meets.onAdded(deckGround(layer, unit, surface, table()), layer, own))
    own.carried = new Map(Array.from(vertices, (v, k) => [v, bases[k]]))
  }
  return own
})
// the lines of the file, with what the walks of their bridges stand on
const seen = once('seen', () => (surface ? { ...layer, carried: meets.withoutAdded(fitted().carried, layer, fitted()) } : layer))
const added = once('added', () => meets.withAdded(table(), fitted()))
// the ground under the lines of a layer, as prepare.js gives it
const kept = make => { const all = new Map(); return f => { const own = all.get(f) ?? make(f); all.set(f, own); return own } }
const levelAt = (x, y) => surface.surfaceAt(x, y)
const under = l => (surface ? { baseOf: kept(f => segmentBases(l, f, unit, surface)), baseWith: (f, held) => segmentBases(l, f, unit, surface, held), levelAt, groundAt: (x, y) => surface.heightAt(x, y) } : {})
const looks = once('looks', () => looksOf({ natural: ribbonLook(false).half, model: style => modelRoadWidth(style, isMountain(surface)) }))
const chosen = once('chosen', () => joints.withChosen(seen(), unit, table(), under(seen()), who()))
const joined = once('joined', () => joints.withoutBreaks(fitted(), unit, meets.withAdded(chosen(), fitted()), looks().slice(0, 2), under(fitted())))
// what the plain look draws off the ground is cut by, and the ground under it
const standing = once('standing', () => {
  const base = kept(f => segmentBases(fitted(), f, unit, surface, own.heldOf(f, levelAt)))
  // with the junctions on decks; those on the ground are lists of their own
  const { decks, ahead } = withStreets(fitted(), joined(), unit)
  const floors = deckFloors(fitted(), unit, { ...joined(), decks, ahead }, joints.STATED, under(fitted()).baseOf)
  const own = new joints.Joints(fitted(), unit, { ...joined(), decks, ahead, floors }, joints.STATED, { only: 'standing', baseOf: surface && base, levelAt: surface && levelAt })
  return { own, base }
})
const lying = once('lying', () => new joints.Joints(fitted(), unit, joined(), looks(), { only: 'lying' }))
// how an end is cut, in numbers: 24 and 16 for each look
const cutRow = (cut, count) => {
  if (!cut) return new Array(24 + 16 * count).fill(0)
  const { from, clear, keep, guard, slant, heights, rest, cover, closed, short, climb, far, stops, lip } = cut
  const own = [1, from, clear, keep, guard, slant, ...(heights ?? [0, 0]), ...(rest ?? [0, 0]), ['slab', 'light', 'solid'].indexOf(cover) + 1, closed, short, climb?.by, climb?.from, climb?.to, 'lr'.indexOf(far ?? '') + (far ? 1 : 0), stops?.length, ...[0, 1, 2].map(k => stops?.at(-1 - k)), lip?.length, lip?.[0], lip?.at(-1)]
  const sides = pair => pair?.[0] ? pair.flat() : [0, 0, 0, 0]
  const look = ({ l, r, nl, nr, il, ir, sl, sr, border, leaves }) => [...sides([l, r]), ...sides([nl, nr]), ...sides([il, ir]), ...(keep ? [sl, sr] : [0, 0]), border?.length, leaves && keep ? leaves[0] + leaves[1] : 0]
  return [...own, ...cut.looks.slice(0, count).flatMap(look)].map(v => Number(v ?? 0))
}
// the triangles of a packed buffer whose colours `colourOf` tells, by their first vertex; none: left out
const faces = ({ index, positions, colours }, colourOf) => {
  const out = []
  for (let t = 0; t < index.length; t += 3) {
    const colour = colourOf(colours[3 * index[t]], 3 * index[t])
    if (colour) out.push(...[0, 1, 2].flatMap(k => [0, 1, 2].map(c => positions[3 * index[t + k] + c])), ...colour)
  }
  return out
}
const every = l => Array.from({ length: l.featureCount }, (_, f) => f)
const open = once('open', () => (houses ? openingsOf(houses, layer, unit, [10 * (heights.deck_thickness_m ?? segments.DECK_THICKNESS_M), 10 * (heights.light_deck_thickness_m ?? segments.LIGHT_DECK_THICKNESS_M)]) : { features: [], halls: [], mouths: [] }))
const inOrder = rows => rows.sort((a, b) => { const k = a.findIndex((v, n) => v !== b[n]); return k < 0 ? 0 : a[k] - b[k] }).flat()
const stood = once('stood', () => {
  const { own, base } = standing()
  const groundAt = surface && ((x, y) => surface.heightAt(x, y))
  const part = segments.segmentPart(fitted(), every(fitted()), unit, { thickness: heights.deck_thickness_m, lightThickness: heights.light_deck_thickness_m, ...(surface && { groundAt, base }), joints: own, only: 'standing', ghosts: false })
  const { bodies, piers } = segments.joinSegmentParts([part], unit, groundAt, undefined, water ? waterTest(water, unit) : null, null, { supports, mouths: open().mouths, undersides: null, buffer: null, inHouse: houses ? (over => (x, y) => waterTest(houses, unit)(x, y, over))(new Set(open().halls)) : null })
  return { bodies, piers }
})
// The ribbons are of all the looks in one, and how far one lies from another is held in steps of 4 mm; here the
// plain look stands in the place of each, cut as the three were.
const ribbons = () => {
  const l = fitted()
  const own = lying()
  const plain = cut => cut?.looks ? { ...cut, looks: [2, 2, 2].map(n => cut.looks[n]) } : cut
  const numbers = new joints.GroundCuts(own, Boolean(surface), surfacesOver(l, unit, withStreets(l, joined(), unit), looks()))
  const alone = Object.assign(Object.create(own), { looks: [], cut: (v, dir) => plain(numbers.cut(v, dir)), inner: (...given) => plain(own.inner(...given)) })
  const widths = widthsOf({ natural: ribbonLook(false).half, model: style => modelRoadWidth(style, isMountain(surface)), ...(!surface && { layer: l, unit }) })
  const styles = []
  const kind = style => { const n = styles.findIndex(own => own.name === style.name && own.group === style.group); return n < 0 ? styles.push(style) - 1 : n }
  const part = segments.segmentPart(l, every(l), unit, {
    joints: alone,
    only: 'lying',
    kind,
    faceKind: 255,
    widths: stretch => { const [, , look] = widths(stretch); return [look, look, look] },
    ...(surface && { level: { line: (xs, ys, half, rests = null) => levelLine(xs, ys, surface, half, rests), groundAt: (x, y) => surface.heightAt(x, y), face: LEVEL.face } })
  })
  return faces(surface ? part.level : part.ground, k => styles[k]?.colour)
}
const cutRows = (own, count) => each(own.table.vertices.length, m => (own.table.along[m] ? [cutRow(null, count), cutRow(null, count)] : [1, -1].map(dir => cutRow(own.cut(own.table.vertices[m], dir), count))).flat())
const vertices = (l, f) => l.vertexOffsets[l.partOffsets[f + 1]] - l.vertexOffsets[l.partOffsets[f]]
const each = (n, of) => Array.from({ length: n }, (_, k) => of(k)).flat()
const make = {
  lines: () => each(layer.featureCount, f => [layer.kind[f], layer.columns.class?.[f] ?? 0, vertices(layer, f)]),
  places: () => each(layer.x.length, v => [layer.x[v], layer.y[v]]),
  starts: () => Array.from(table().starts),
  members: () => each(table().vertices.length, m => ['features', 'parts', 'vertices', 'along', 'does'].map(key => table()[key][m])),
  main: () => Array.from(who().chosen),
  roles: () => Array.from(who().roles),
  square: () => Array.from(who().square),
  high: () => { const out = []; for (let i = 0, { high } = who(); i < high.length; i += 2 + high[i + 1]) out.push(high[i]); return out },
  room: () => { const l = fitted(); return each(l.featureCount, f => vertexHeights(l, f).flatMap((h, k) => { const v = l.vertexOffsets[l.partOffsets[f]] + k; return [l.x[v], l.y[v], h] })) },
  states: () => { const l = fitted(); return each(l.featureCount, f => edgeStates(l, f).flatMap(({ tunnel, bridge, enclosed, order, width, joined = 0, structure = 0 }) => [Number(tunnel), Number(bridge), Number(enclosed), order, width, joined, structure])) },
  added: () => each(added().vertices.length, m => [added().vertices[m], added().along[m]]),
  chosen: () => Array.from(chosen().joined),
  joined: () => Array.from(joined().joined),
  ends: () => { const { roles, square } = joined(); return each(roles.length, m => [roles[m], square[2 * m], square[2 * m + 1]]) },
  bases: () => (surface ? each(layer.featureCount, f => Array.from(standing().base(f))) : []),
  openings: () => inOrder(open().features.map((h, k) => [...(v => [houses.x[v], houses.y[v]])(houses.vertexOffsets[houses.partOffsets[h]]), open().feet[k], open().tops[k], Number(open().halls.includes(h))])),
  mouths: () => inOrder(open().mouths.map(({ xs, ys, z, high }) => [z, high, xs.length, xs[0], ys[0], xs.at(-1), ys.at(-1)])),
  junctions: () => {
    const out = []
    for (const { x, y, f, arms, points: [own], noses } of junctionsOf(fitted(), unit, withStreets(fitted(), joined(), unit), joints.STATED)) {
      const { colour } = segments.segmentStyle(1, fitted().columns.class[f])
      const heights = arms.map(arm => (surface ? levelAt(arm.x, arm.y) + arm.up : 0))
      const at = i => { const [px, py, arm, share] = own.slice(4 * i, 4 * i + 4); return [px, surface ? heights[arm] + share * (heights[(arm + 1) % arms.length] - heights[arm]) : 0, -py] }
      const count = own.length / 4
      for (let i = 0; i < count; i++) out.push(x, surface ? levelAt(x, y) : 0, -y, ...at(i), ...at((i + 1) % count), ...colour)
      for (const { points: [nose], middles } of noses) {
        const heights = middles.map((_, i) => (surface && i % 2 === 0 ? levelAt(middles[i], middles[i + 1]) : 0)).filter((_, i) => i % 2 === 0)
        if (heights.some((h, i) => i % 2 && Math.abs(h - heights[i - 1]) > LEVEL.face)) continue
        const on = i => [nose[2 * i], surface ? levelAt(middles[2 * i], middles[2 * i + 1]) : 0, -nose[2 * i + 1]]
        for (let i = 0; 2 * i + 4 < nose.length; i++) out.push(...[i, i + 1, i + 2].flatMap(on), ...colour)
      }
    }
    return out
  },
  trees: () => {
    if (!trees) return []
    const rings = trunks.pavedRings(fitted(), unit, withStreets(fitted(), joined(), unit), () => true)
    const [wet, inHouse] = [water && waterTest(water, 1, 200 / unit), houses && polygonClearance(houses, every(houses), 400)]
    const inStream = streams && segments.ribbonClearance(Float64Array.from(waterLinePieces(streams, unit).flat()))
    const taken = (u, v) => Boolean(wet?.(u, v) || inHouse?.(u, v) || inStream?.(u, v))
    const { places, seeds } = trunks.standingTrees(trees, unit, origin, { ways: trunks.waysOf(fitted(), unit, { looks: looks() }), rings, taken })
    return inOrder(Array.from(seeds, (_, n) => [places[2 * n], places[2 * n + 1]]))
  },
  standing: () => cutRows(standing().own, 1),
  lying: () => cutRows(lying(), 3),
  ribbons,
  bodies: () => faces(stood().bodies, (_, v) => stood().bodies.colours.subarray(v, v + 3)),
  piers: () => stood().piers.flatMap(({ x, y, bottom, height, along, across }) => [x, y, bottom, height, along, across])
}
const out = layer ? lists.map(name => Float64Array.from(make[name]())) : lists.map(() => new Float64Array(0))
const write = data => { for (let at = 0; at < data.length;) at += writeSync(1, data, at) }
write(Buffer.from(JSON.stringify({ counts: out.map(list => list.length) }) + '\n'))
for (const list of out) write(Buffer.from(list.buffer))
process.exit(0)
