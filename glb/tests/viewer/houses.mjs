// How the houses of a map stand in the viewer (houses.js), run under Node:
//
//   node houses.mjs <viewer folder> <city file> <terrain file>
//
// The first line is JSON: the origin of the places in metres and how many walls there are. Then 64-bit floats, four for every corner of
// a house, or of a step of one that climbs a slope: its place, east and north, and the heights of the foot
// and of the roof there.
import { readFileSync, writeSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const [viewer, cityFile, terrainFile] = process.argv.slice(2)
const load = name => import(pathToFileURL(join(resolve(viewer), name)))
const [{ readCity }, { readTerrain }, { shapedGround, streetsOf }, { fileOrigin, mergeLayers }, { buildingStands, inSteps }, params, { ribbonClearance, ribbonNumbers, DECK_THICKNESS_M, LIGHT_DECK_THICKNESS_M }, { buildingGeometry }, { openingsOf, withFeet }] = await Promise.all(['reader.js', 'terrain.js', 'shape.js', 'tiles.js', 'houses.js', 'params.js', 'segments.js', 'mesh.js', 'openings.js'].map(load))
const bytes = path => {
  const data = readFileSync(path)
  return data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength)
}
const city = await readCity(bytes(cityFile))
const unit = city.header.unit_m
const origin = fileOrigin(city.header)
const from = origin.map(v => v * unit)
const layers = mergeLayers([city], origin)
// the codes of the layers
const [given, streets, water, lines] = [1, 2, 3, 4].map(code => layers.find(l => l.code === code) ?? null)
const ground = shapedGround(await readTerrain(bytes(terrainFile)), params.DEFAULT_TERRAIN_STEP_M, from, unit, { water, lines, streets: streets && streetsOf(streets, unit) })

const { deck_thickness_m: deck = DECK_THICKNESS_M, light_deck_thickness_m: light = LIGHT_DECK_THICKNESS_M } = city.header.settings?.heights ?? {}
const buildings = given && streets ? withFeet(given, openingsOf(given, streets, unit, [10 * deck, 10 * light])) : given

const out = []
let walls = 0
const put = (layer, features, stands) => {
  walls += buildingGeometry(layer, features, unit, stands).walls.length
  const { height_dm: height, min_height_dm: min } = layer.columns
  for (const f of features) {
    const own = height?.[f] ?? 0
    const foot = stands.bases[f] + Math.min(min?.[f] ?? 0, own) / 10
    const top = stands.bases[f] + (own + stands.lifts[f]) / 10
    for (let v = layer.vertexOffsets[layer.partOffsets[f]]; v < layer.vertexOffsets[layer.partOffsets[f + 1]]; v++) out.push(layer.x[v] * unit, layer.y[v] * unit, foot, top)
  }
}
if (buildings) {
  const every = layer => Array.from({ length: layer.featureCount }, (_, f) => f)
  // as prepare.js: the ridge of a bridge, 8 m wider than its deck, is no hill
  const decks = streets ? ribbonNumbers(streets, every(streets), unit, new Set(), false, null, true) : []
  const beneath = decks.length ? ribbonClearance(decks, 500, 8 / unit) : null
  const stands = buildingStands(buildings, unit, ground, beneath)
  const { features, steps } = inSteps(buildings, unit, ground, every(buildings), stands)
  put(buildings, features, stands)
  if (steps) put(steps, every(steps), buildingStands(steps, unit, ground, beneath))
}
const write = data => { for (let at = 0; at < data.length;) at += writeSync(1, data, at) }
write(Buffer.from(JSON.stringify({ origin: from, walls }) + '\n'))
write(Buffer.from(Float64Array.from(out).buffer))
