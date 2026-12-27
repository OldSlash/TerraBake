// What the viewer's plain look draws of a map, from its own steps (prepare.js) run under Node:
//
//   node meshes.mjs <viewer folder> <city file> <terrain file or -> <part>...
//
// A part is a result of a step, or `<result>:<field>` of it: `city/walls`, `city/structures:lines`,
// `city/structures:towers`, `plain/standing:bodies`, `plain/standing:piers`, `plain/trees`. The output is a line of JSON, the
// origin of the places in metres and how many numbers each part has, and then the numbers as 32-bit
// floats: twelve for a triangle, the three places of its corners and the three bytes of its colour,
// or four for a tree, its place and its size, and for a pier, its place, its foot and its height.
import { readFileSync, writeSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const [viewer, cityFile, terrainFile, ...parts] = process.argv.slice(2)
const load = name => import(pathToFileURL(join(resolve(viewer), name)))
const [{ Pool }, { openCity }, { openTerrain }, { fileOrigin }, { KINDS }, params] = await Promise.all(['pool.js', 'reader.js', 'terrain.js', 'tiles.js', 'paints.js', 'params.js'].map(load))

const bytes = path => {
  const data = readFileSync(path)
  return data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength)
}
const city = bytes(cityFile)
const terrain = terrainFile === '-' ? null : bytes(terrainFile)
const { header, groups } = openCity(city)
const { unit_m: unit, settings } = header
const origin = fileOrigin(header)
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

const results = [...new Set(parts.map(part => part.split(':')[0]))].filter(name => held.plan.giver.has(name))
await held.want(results)

const lists = parts.map(part => {
  const [name, field] = part.split(':')
  const whole = results.includes(name) ? held.get(name) : null
  const data = field ? whole?.[field] : whole
  // of a pier the file's axes: east, up, south, its height
  if (field === 'piers' && data) return data.places.map((_, k) => (n => k % 4 === 0 ? n[0] : k % 4 === 1 ? n[3] : k % 4 === 2 ? -n[1] : n[2])(data.places.subarray(k - k % 4, k - k % 4 + 4)))
  if (data?.places) return data.places.slice(0, 4 * data.count)
  if (!data?.triangles) return new Float32Array(0)
  const { index, positions, colours } = data
  const out = new Float32Array(12 * data.triangles)
  const first = data.beside ? 1 : 0 // such buffers have a vertex more at each end
  for (let t = 0; t < data.triangles; t++) {
    for (let k = 0; k < 9; k++) out[12 * t + k] = positions[3 * (index[3 * t + Math.floor(k / 3)] + first) + k % 3]
    const v = 3 * index[3 * t]
    out.set(data.paint ? KINDS[colours[v]].colour : colours.subarray(v, v + 3), 12 * t + 9)
  }
  return out
})
const write = bytes => { for (let at = 0; at < bytes.length;) at += writeSync(1, bytes, at) }
write(Buffer.from(JSON.stringify({ origin: origin.map(v => v * unit), counts: lists.map(list => list.length) }) + '\n'))
for (const list of lists) write(Buffer.from(list.buffer, list.byteOffset, list.byteLength))
process.exit(0)
