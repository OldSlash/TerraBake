// What lies flat on the ground of a map in the viewer's plain look, and the ground itself, from the
// viewer's own steps (prepare.js) run under Node:
//
//   node ground.mjs <viewer folder> <city file> <terrain file or -> <places a side>
//
// The first line is JSON: the origin of the places in metres and, in the drawing order, the layers with
// the number of their triangles ('' for the openings of trenches). Then 64-bit floats: seven for a
// triangle, x and y of its corners and its colour as shown (red * 65536 + green * 256 + blue); with a
// terrain file, five for each of the places a side in rows over the map: x, y, the height of the drawn
// ground, that of the file's surface, and the shade. The layers are those of the flat map.
import { readFileSync, writeSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const [viewer, cityFile, terrainFile, side] = process.argv.slice(2)
const load = name => import(pathToFileURL(join(resolve(viewer), name)))
const [{ Pool }, { openCity, readCity }, { readTerrain }, { shapedGround, streetsOf }, { fileOrigin, mergeLayers }, { KINDS }, params, { palette }, { ASIDE_M, LOOKS }, THREE] = await Promise.all(['pool.js', 'reader.js', 'terrain.js', 'shape.js', 'tiles.js', 'paints.js', 'params.js', 'lighting.js', 'roads.js', 'vendor/three/three.module.js'].map(load))
const bytes = path => {
  const data = readFileSync(path)
  return data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength)
}
const city = bytes(cityFile)
const { header, groups } = openCity(city)
const { unit_m: unit, settings } = header
const origin = fileOrigin(header)
const extent = header.extent_m.map((v, k) => v - origin[k % 2] * unit)
const held = new Pool({ here: true }).open({
  files: [{ label: null, groups: groups.map(g => ({ layer: g.layer, length: g.length })), terrain: null }],
  unit,
  origin,
  extent,
  header: { unit_m: unit, settings },
  sizeM: 0,
  terrainStep: params.DEFAULT_TERRAIN_STEP_M,
  nodes: 0,
  ownSnow: null,
  workers: 1,
  params: { layers: null, indoor: false, hide: [], colour: 'default', treeSteps: { plain: params.DEFAULT_TREE_STEP_M, model: params.STYLES.model.treeStep } }
}, { 'city:0': city })

// in the order of order.js, with what scene.js multiplies the colours by
const WHITE = 0xffffff
const parts = [
  ['city/land:base', 'land_use', palette.land], ['city/green:meadow', 'green_areas', palette.green], ['city/green:forest', 'green_areas', palette.green],
  ['city/land:surface', 'land_use', WHITE], ['city/cliffs', 'walls', WHITE], ['city/water_areas', 'water_areas', palette.water], ['city/water_lines', 'water_lines', palette.water],
  ['city/works', 'infrastructure', WHITE], ['city/segments', 'segments', WHITE], ['plain/standing', '', WHITE]
].filter(([name]) => held.plan.giver.has(name))
await held.want(parts.map(([name]) => name))
const layers = []
const out = []
const plain = 1 << LOOKS.indexOf('plain')
for (const [name, layer, tone] of parts) {
  const data = layer ? held.get(name) : held.get(name)?.openings
  if (!data?.triangles) continue
  const before = out.length
  const { r, g, b } = new THREE.Color(tone)
  const { index, positions, colours, asides } = data
  const first = data.beside ? 1 : 0 // such buffers have a vertex more at each end
  for (let t = 0; t < data.triangles; t++) {
    const corners = [0, 1, 2].map(k => index[3 * t + k] + first)
    const at = 3 * index[3 * t] // the colours have no such vertices
    // a ribbon that another look draws
    if (asides && !(colours[at + 1] & plain)) continue
    for (const v of corners) out.push(positions[3 * v] + (asides ? asides[4 * v + 2] * ASIDE_M : 0), -positions[3 * v + 2] - (asides ? asides[4 * v + 3] * ASIDE_M : 0))
    const colour = data.paint ? KINDS[colours[at]].colour : [...colours.subarray(at, at + 3)]
    out.push([r, g, b].reduce((sum, light, k) => 256 * sum + Math.floor(colour[k] / 255 * light * 255 + 0.5), 0))
  }
  layers.push([layer, (out.length - before) / 7])
}
if (terrainFile !== '-') {
  // shaped for what lies on it
  const all = mergeLayers([await readCity(bytes(cityFile))], origin)
  const [roads, water, lines] = [2, 3, 4].map(code => all.find(l => l.code === code) ?? null) // the codes of the layers
  const layers = { water, lines, streets: roads && streetsOf(roads, unit) }
  const ground = shapedGround(await readTerrain(bytes(terrainFile)), params.DEFAULT_TERRAIN_STEP_M, origin.map(v => v * unit), unit, layers)
  const [west, south, east, north] = extent
  const n = Number(side)
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      // from outside the map to outside it
      const x = west + (east - west) * (1.1 * i / (n - 1) - 0.05)
      const y = south + (north - south) * (1.1 * j / (n - 1) - 0.05)
      out.push(x, y, ground.heightAt(x, y), ground.surfaceAt(x, y), ground.meshShadeAt(x, y))
    }
  }
}
const write = data => { for (let at = 0; at < data.length;) at += writeSync(1, data, at) }
write(Buffer.from(JSON.stringify({ origin: origin.map(v => v * unit), layers }) + '\n'))
write(Buffer.from(Float64Array.from(out).buffer))
process.exit(0)
