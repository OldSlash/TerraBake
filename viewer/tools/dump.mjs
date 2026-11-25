// Print the canonical dump of a city file or a terrain file:
// node viewer/tools/dump.mjs <file>
// or what the viewer draws from a city file or a tile set (its index.json), its layers
// merged as the viewer merges them (tiles.js: pieces of cut lines joined, every layer in
// one order of its features' content), coordinates from the system's origin:
// node viewer/tools/dump.mjs --merged <file or index.json>
// Exit code 0 with the dump on standard output, or 1 with one error line.

import { readFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { dirname, join } from 'node:path'
import { readCity, dumpCity, dumpValue, byCodePoint, CityFileError } from '../reader.js'
import { readTerrain, dumpTerrain, isTerrainFile } from '../terrain.js'
import { readIndex, sceneOrigin, fileOrigin, mergeLayers, tileProblem, isIndexLink } from '../tiles.js'

const args = process.argv.slice(2)
const merged = args[0] === '--merged'
const path = merged ? args[1] : args[0]
if (!path) {
  process.stderr.write('usage: node viewer/tools/dump.mjs [--merged] <file>\n')
  process.exit(2)
}

async function bufferOf (file) {
  const data = await readFile(file)
  return data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength)
}

/** The merged layers as text: per layer its features, each with its kind, columns, parts
 * (with their cut codes) and vertices from the system's origin. */
function dumpMerged (layers, origin) {
  const lines = ['citymap-merged 0']
  for (const layer of layers) {
    const known = Object.keys(layer.columns).sort(byCodePoint)
    lines.push(`layer ${layer.name} ${layer.code} ${layer.featureCount}`)
    for (let f = 0; f < layer.featureCount; f++) {
      lines.push(`feature ${f} kind ${layer.kind[f]}`)
      for (const name of known) {
        const value = layer.columns[name][f]
        if (Array.isArray(value)) lines.push(['attr', name, ...value.map(dumpValue)].join(' '))
        else if (typeof value === 'bigint') lines.push(`attr ${name} ${value.toString()}`)
        else lines.push(`attr ${name} ${dumpValue(value)}`)
      }
      for (let p = layer.partOffsets[f]; p < layer.partOffsets[f + 1]; p++) {
        const first = layer.vertexOffsets[p]
        const last = layer.vertexOffsets[p + 1]
        lines.push(`part ${layer.roles[p] === 1 ? 'hole' : 'outer'} ${last - first} cut ${layer.cutStart ? layer.cutStart[p] : 0} ${layer.cutEnd ? layer.cutEnd[p] : 0}`)
        for (let v = first; v < last; v++) lines.push(`vertex ${layer.x[v] + origin[0]} ${layer.y[v] + origin[1]}`)
      }
    }
  }
  return lines.join('\n') + '\n'
}

try {
  if (!merged) {
    const buffer = await bufferOf(path)
    const text = isTerrainFile(buffer) ? dumpTerrain(await readTerrain(buffer)) : dumpCity(await readCity(buffer))
    process.stdout.write(text)
  } else if (isIndexLink(path)) {
    const set = readIndex(JSON.parse(new TextDecoder().decode(await bufferOf(path))), path)
    const cities = []
    for (const entry of set.tiles) {
      const file = join(dirname(path), entry.file)
      const buffer = await bufferOf(file)
      const digest = createHash('sha256').update(new Uint8Array(buffer)).digest('hex')
      const city = await readCity(buffer)
      const field = tileProblem(city.header, entry, set, buffer.byteLength, digest)
      if (field) throw new Error(`the tile ${file} does not match the index: ${field} differs`)
      cities.push(city)
    }
    const origin = sceneOrigin(set.tiles, set.edge)
    process.stdout.write(dumpMerged(mergeLayers(cities, origin), origin))
  } else {
    const city = await readCity(await bufferOf(path))
    const origin = fileOrigin(city.header)
    process.stdout.write(dumpMerged(mergeLayers([city], origin), origin))
  }
} catch (error) {
  const message = error instanceof CityFileError ? error.message : `cannot read ${path}: ${error.message}`
  process.stderr.write(`dump: error: ${message}\n`)
  process.exitCode = 1
}
