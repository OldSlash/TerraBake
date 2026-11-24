// Print the canonical dump of a city file or a terrain file:
// node viewer/tools/dump.mjs <file>
// Exit code 0 with the dump on standard output, or 1 with one error line.

import { readFile } from 'node:fs/promises'
import { readCity, dumpCity, CityFileError } from '../reader.js'
import { readTerrain, dumpTerrain, isTerrainFile } from '../terrain.js'

const path = process.argv[2]
if (!path) {
  process.stderr.write('usage: node viewer/tools/dump.mjs <file>\n')
  process.exit(2)
}
try {
  const data = await readFile(path)
  const buffer = data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength)
  const text = isTerrainFile(buffer) ? dumpTerrain(await readTerrain(buffer)) : dumpCity(await readCity(buffer))
  process.stdout.write(text)
} catch (error) {
  const message = error instanceof CityFileError ? error.message : `cannot read ${path}: ${error.message}`
  process.stderr.write(`dump: error: ${message}\n`)
  process.exitCode = 1
}
