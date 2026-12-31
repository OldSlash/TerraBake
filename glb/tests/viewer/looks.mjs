// What the viewer's natural and model look say of roads, land use, bodies and houses, as JSON for tests/looks.rs:
//   node looks.mjs <viewer> [<city file>]
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
const [viewer, file] = process.argv.slice(2)
const load = name => import(pathToFileURL(`${viewer}/${name}`))
const [{ NATURAL_ROADS, NATURAL_LAND, NATURAL_RAIL, NATURAL_FACE, naturalPaints }, { modelPaints }, { KINDS }] = await Promise.all(['natural.js', 'model-fields.js', 'paints.js'].map(load))
const bytes = list => KINDS.map((_, k) => Array.from(list.slice(3 * k, 3 * k + 3), v => Math.round(255 * v)))
const out = {
  roads: NATURAL_ROADS,
  land: NATURAL_LAND,
  rail: NATURAL_RAIL,
  face: NATURAL_FACE,
  kinds: KINDS.map(({ name, colour, land }) => ({ name, colour, land })),
  model: bytes(modelPaints()),
  natural: bytes(naturalPaints(false)),
  high: bytes(naturalPaints(true))
}
if (file) {
  const [{ readCity }, { factsOf }, { fileOrigin, mergeLayers }] = await Promise.all(['reader.js', 'mesh.js', 'tiles.js'].map(load))
  const data = readFileSync(file)
  const city = await readCity(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength))
  const origin = fileOrigin(city.header)
  const layer = mergeLayers([city], origin).find(l => l.code === 1)
  out.facts = Array.from({ length: layer.featureCount }, (_, f) => factsOf(layer, f, city.header.unit_m, origin))
}
process.stdout.write(JSON.stringify(out))
