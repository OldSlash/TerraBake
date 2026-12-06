// Print the canonical dump of a city file or a terrain file:
// node viewer/tools/dump.mjs <file>
// or what the viewer draws from a city file or a tile set (its index.json), its layers
// merged as the viewer merges them (tiles.js: pieces of cut lines joined, every layer in
// one order of its features' content), coordinates from the system's origin:
// node viewer/tools/dump.mjs --merged <file or index.json>
// or, for every tile of a point set read alone with its terrain tile, the base the viewer gives
// each road and rail vertex against the base the set's joined city and terrain files give it
// (`<area>.city.parquet` and `<area>.terrain.parquet` beside the set's folder):
// node viewer/tools/dump.mjs --bases <index.json>
// Exit code 0 with the dump on standard output, or 1 with one error line.

import { readFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { basename, dirname, join } from 'node:path'
import { readCity, dumpCity, dumpValue, byCodePoint, CityFileError, ROLE_NAMES } from '../reader.js'
import { readTerrain, dumpTerrain, isTerrainFile, terrainAnchorProblem } from '../terrain.js'
import { readIndex, sceneOrigin, fileOrigin, mergeLayers, tileProblem, isIndexLink } from '../tiles.js'
import { Ground, segmentBases } from '../drape.js'

const args = process.argv.slice(2)
const merged = args[0] === '--merged'
const bases = args[0] === '--bases'
const path = merged || bases ? args[1] : args[0]
if (!path) {
  process.stderr.write('usage: node viewer/tools/dump.mjs [--merged | --bases] <file>\n')
  process.exit(2)
}
const BASE_TOLERANCE_M = 0.01

async function bufferOf (file) {
  const data = await readFile(file)
  return data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength)
}

/** The merged layers as text: per layer its features, each with its kind, columns, parts
 * (with their cut codes and the anchors kept beyond their open cut ends) and vertices from
 * the system's origin. */
function dumpMerged (layers, origin) {
  const lines = ['citymap-merged 0']
  for (const layer of layers) {
    const known = Object.keys(layer.columns).sort(byCodePoint)
    lines.push(`layer ${layer.name} ${layer.code} ${layer.featureCount}`)
    for (let f = 0; f < layer.featureCount; f++) {
      lines.push(`feature ${f} kind ${layer.kind[f]}${layer.anchorless && layer.anchorless[f] ? ' anchorless' : ''}`)
      for (const name of known) {
        const value = layer.columns[name][f]
        if (Array.isArray(value)) lines.push(['attr', name, ...value.map(dumpValue)].join(' '))
        else if (typeof value === 'bigint') lines.push(`attr ${name} ${value.toString()}`)
        else lines.push(`attr ${name} ${dumpValue(value)}`)
      }
      for (let p = layer.partOffsets[f]; p < layer.partOffsets[f + 1]; p++) {
        const first = layer.vertexOffsets[p]
        const last = layer.vertexOffsets[p + 1]
        lines.push(`part ${ROLE_NAMES[layer.roles[p]] || 'outer'} ${last - first} cut ${layer.cutStart ? layer.cutStart[p] : 0} ${layer.cutEnd ? layer.cutEnd[p] : 0}`)
        // the anchors kept beyond the part's open cut ends off the ground
        if (layer.anchorStart && layer.anchorStart[p]) lines.push(`anchor start ${layer.anchorStart[p].join(' ')}`)
        if (layer.anchorEnd && layer.anchorEnd[p]) lines.push(`anchor end ${layer.anchorEnd[p].join(' ')}`)
        for (let v = first; v < last; v++) lines.push(`vertex ${layer.x[v] + origin[0]} ${layer.y[v] + origin[1]}`)
      }
    }
  }
  return lines.join('\n') + '\n'
}

/** The base in metres of every road and rail vertex of a city file drawn on its terrain file,
 * by its point in units from the system's origin (a list: a point several features share). */
function vertexBases (city, terrain) {
  const problem = terrainAnchorProblem(city, terrain.header)
  if (problem) throw new Error(`the terrain file does not answer its city file's anchors: ${problem}`)
  const origin = fileOrigin(city.header)
  const unit = city.header.unit_m
  const ground = new Ground(terrain, terrain.header.cell_m, [origin[0] * unit, origin[1] * unit])
  const out = new Map()
  const layer = mergeLayers([city], origin).find(l => l.code === 2)
  if (!layer) return out
  for (let f = 0; f < layer.featureCount; f++) {
    const base = segmentBases(layer, f, unit, ground)
    const v0 = layer.vertexOffsets[layer.partOffsets[f]]
    for (let k = 0; k < base.length; k++) {
      const key = `${layer.x[v0 + k] + origin[0]},${layer.y[v0 + k] + origin[1]}`
      if (!out.has(key)) out.set(key, [])
      out.get(key).push(base[k])
    }
  }
  return out
}

/** Every tile of a point set alone against the set's joined files: one line of figures. */
async function compareBases (indexPath) {
  const folder = dirname(indexPath)
  const area = basename(folder)
  const index = JSON.parse(new TextDecoder().decode(await bufferOf(indexPath)))
  const joinedCity = await readCity(await bufferOf(join(folder, '..', `${area}.city.parquet`)))
  const joinedTerrain = await readTerrain(await bufferOf(join(folder, '..', `${area}.terrain.parquet`)))
  const whole = vertexBases(joinedCity, joinedTerrain)
  const terrainFiles = new Map(index.terrain.tiles.map(t => [`${t.i},${t.j}`, t.file]))
  let compared = 0
  let notJoined = 0
  let over = 0
  let largest = 0
  let where = ''
  for (const entry of index.city.tiles) {
    const city = await readCity(await bufferOf(join(folder, entry.file)))
    const terrain = await readTerrain(await bufferOf(join(folder, terrainFiles.get(`${entry.i},${entry.j}`))))
    for (const [key, alone] of vertexBases(city, terrain)) {
      const joined = whole.get(key)
      if (!joined) { notJoined += alone.length; continue } // a point the cut added
      for (const b of alone) {
        const d = Math.min(...joined.map(j => Math.abs(j - b)))
        compared++
        if (d > BASE_TOLERANCE_M) over++
        if (d > largest) { largest = d; where = `tile (${entry.i}, ${entry.j}) at ${key}` }
      }
    }
  }
  process.stdout.write(`bases ${area}: ${index.city.tiles.length} tiles, ${compared} vertices compared, ${notJoined} not in the joined file, largest difference ${largest.toFixed(4)} m${where ? ` (${where})` : ''}, ${over} over ${BASE_TOLERANCE_M} m\n`)
  if (over) process.exitCode = 1
}

try {
  if (bases) {
    await compareBases(path)
  } else if (!merged) {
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
