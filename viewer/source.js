// The files a map is read from: those the address names, or a file dropped onto the page,
// fetched, opened and checked by their headers. Their rows are read by the steps of
// prepare.js.
import { openCityInParts } from './footer.js'
import { free } from './free.js'
import { openTerrain, terrainTileMismatch } from './terrain.js'
import { terrainMismatch, terrainStepOf } from './params.js'
import { discoverTiles } from './folders.js'
import { SetError, borderLines, chooseTiles, fileOrigin, gridTiles, loadedWhole, readSet, sceneOrigin, setArea, setCredit, terrainCredit, tileError, tileFolder, tileProblem, tileRange } from './tiles.js'

export async function fetchBuffer (link, what = '') {
  let response
  try {
    // asked for already by index.html, once
    const early = globalThis.early?.[link]
    if (early) delete globalThis.early[link]
    response = await (early || fetch(link))
  } catch {
    throw new Error(`cannot load ${what}${link}: the server refused the read or could not be reached`)
  }
  if (!response.ok) throw new Error(`cannot load ${what}${link}: HTTP ${response.status}`)
  return response.arrayBuffer()
}

const opened = (link, buffer, open) => {
  try {
    return { buffer, ...open(buffer) }
  } catch (error) {
    throw link ? new Error(`${link}: ${error.message}`) : error
  }
}

/** By what a file read again is known to be the same: its length and two mixes of all it holds. */
export function markOf (buffer) {
  const words = new Int32Array(buffer, 0, buffer.byteLength >>> 2)
  // whole numbers of 32 bits, and no function in the loop: anything else is an object for every word
  let a = 0x9e3779b9 | 0
  let b = buffer.byteLength | 0
  const mix = list => {
    let [x, y] = [a, b]
    for (let k = 0; k < list.length; k++) {
      x = Math.imul(x ^ list[k], 0x85ebca6b)
      x ^= x >>> 15
      y = Math.imul(y + list[k] | 0, 0xc2b2ae35)
      y ^= y >>> 13
    }
    a = x
    b = y
  }
  mix(words)
  mix(new Uint8Array(buffer, 4 * words.length))
  return `${buffer.byteLength} ${a >>> 0} ${b >>> 0}`
}

/** A file is not what it was when the map was opened. `dropped`: it has no address to open it by again. */
export class ChangedError extends Error {
  constructor (name, dropped) {
    super(`${name} has changed since the map was opened${dropped ? '; drop it onto the page again' : ''}`)
    this.dropped = dropped
  }
}

const ANCHORS = 'bake the terrain again with `terrabake bake-terrain`'

/** One city file, with the terrain file under it when the address asks for one. */
class FileSource {
  /** `from`: where its bytes can be read again, an address or the File that was dropped. */
  constructor (name, buffer, from = null) {
    this.name = name
    this.from = from
    this.city = opened(null, buffer, openCityInParts)
    const { header } = this.city
    Object.assign(this, { header, unit: header.unit_m, system: header.system, areaKey: header.area && header.area.key, set: null, whole: true })
  }

  /** Lets go of the bytes of its files, some megabytes, once all that is drawn is worked out: whether there
   * were any. They must be read by nobody any more. */
  letGo () {
    if (!this.from || !this.city.buffer || this.filling) return false
    for (const file of [this.city, this.held?.terrain]) {
      if (!file) continue
      file.mark ??= markOf(file.buffer)
      free(file.buffer)
      file.buffer = null
    }
    this.bytes = null
    return true
  }

  /** Has the bytes there again, for what is asked for only now: read where they came from, and refused when
   * they are not the same. */
  async refill () {
    if (this.city.buffer) return
    await (this.filling ??= this.#fill().finally(() => { this.filling = null }))
  }

  async #fill () {
    const { from, city, held } = this
    const dropped = typeof from !== 'string'
    // a browser refuses to read a dropped file that was written since
    const read = dropped ? from.arrayBuffer().catch(() => { throw new ChangedError(this.name, true) }) : fetchBuffer(from)
    const [cityBytes, terrainBytes] = await Promise.all([read, held && fetchBuffer(held.link, 'the terrain file ')])
    if (markOf(cityBytes) !== city.mark) throw new ChangedError(this.name, dropped)
    if (held && markOf(terrainBytes) !== held.terrain.mark) throw new ChangedError(held.link, dropped)
    city.buffer = cityBytes
    if (held) held.terrain.buffer = terrainBytes
  }

  /** Whether a terrain lies beside the city file, or is asked for. */
  async hasTerrain (params) {
    if (params.terrain) return true
    if (!params.file || !/\.city\.parquet$/.test(params.file)) return false
    return fetch(params.file.replace(/\.city\.parquet$/, '.terrain.parquet'), { method: 'HEAD' }).then(answer => answer.ok, () => false)
  }

  /** What is drawn of it: { files, origin, extent, borders, credit, ... }. */
  async choose (target, params) {
    const { header, unit } = this
    const origin = fileOrigin(header)
    const edge = tile => Math.round(tile.size_m / unit)
    const file = { label: null, city: this.city, terrain: params.terrain ? await this.#terrain(params) : null }
    return {
      files: [file],
      terrainStep: file.terrain && terrainStepOf(params, file.terrain.header.cell_m),
      header,
      origin,
      extent: header.extent_m,
      borders: header.tile_grid ? borderLines(gridTiles(header), edge(header.tile_grid), origin) : header.tile ? borderLines([header.tile], edge(header.tile), origin) : [],
      credit: header.attribution,
      terrain: file.terrain && { file: params.terrain, sources: file.terrain.header.sources.map(s => s.key) },
      chosen: null
    }
  }

  // the terrain file named by ?terrain=, checked against the city file it is to lie under:
  // its system and extent; the anchors are compared when the roads are read (prepare.js)
  async #terrain ({ terrain: link }) {
    if (this.held?.link !== link) {
      const buffer = await (this.early?.link === link ? this.early.buffer : fetchBuffer(link, 'the terrain file '))
      this.held = { link, terrain: opened(null, buffer, openTerrain) }
      this.early = null
    }
    const { terrain } = this.held
    const field = terrainMismatch(this.header, terrain.header)
    if (field) throw new Error(`the terrain file ${link} does not belong to this city file: ${field} differs`)
    return { ...terrain, label: null, anchorProblem: `the terrain file ${link} does not answer its city file's anchors (%s); ${ANCHORS}` }
  }
}

/** A tile set, drawn whole or as the window of tiles around the camera's target. */
class SetSource {
  constructor (set, params) {
    Object.assign(this, { set, name: set.link, unit: set.unitM, areaKey: setArea(set, set.link, params.view), whole: loadedWhole(set.tiles, set.sizeM, params.window) })
    this.cities = new Map()
    this.terrains = new Map()
  }

  get system () { return this.set.system }

  async hasTerrain () { return this.set.hasTerrain }

  // the chosen tiles, each fetched, opened and checked by its own header against its file
  // name, its folder and the set (`tile`, `unit_m`, and `system`: a point set's from its
  // set.json, a strip's that of its first tile read). Tiles held already are reused.
  tiles (chosen) {
    const { set } = this
    return Promise.all(chosen.map(async entry => {
      const key = `${entry.i},${entry.j}`
      if (!this.cities.has(key)) {
        const link = set.folder + entry.file
        const city = opened(link, await fetchBuffer(link), openCityInParts)
        const field = tileProblem(city.header, entry, set)
        if (field) throw tileError(link, set.link, field)
        this.cities.set(key, { label: link, city, i: entry.i, j: entry.j })
      }
      return this.cities.get(key)
    }))
  }

  // the terrain tile beside each (`<i>_<j>.terrain.parquet` in the same folder), checked
  // against its city tile (`system` and the five `tile` fields)
  async #terrain (chosen, cities) {
    const { set } = this
    if (!set.hasTerrain) throw new SetError(`terrain: the set ${set.link} has no terrain tiles; bake them with \`terrabake bake-terrain\``)
    return Promise.all(chosen.map(async (entry, n) => {
      const key = `${entry.i},${entry.j}`
      if (!this.terrains.has(key)) {
        const link = set.folder + entry.terrainFile
        const terrain = opened(link, await fetchBuffer(link), openTerrain)
        const field = terrainTileMismatch(terrain.header, cities[n].city.header)
        if (field) throw new SetError(`the terrain tile ${link} does not belong to its city tile: ${field} differs`)
        this.terrains.set(key, { ...terrain, label: link, anchorProblem: `the terrain tile ${link} does not answer the anchors of its city tile (%s); ${ANCHORS}` })
      }
      return this.terrains.get(key)
    }))
  }

  /** The rectangle of tiles, in metres from the system's origin. */
  extentOf (tiles) {
    const [a0, a1, b0, b1] = tileRange(tiles)
    const { sizeM } = this.set
    return [a0 * sizeM, b0 * sizeM, (a1 + 1) * sizeM, (b1 + 1) * sizeM]
  }

  async choose (target, params) {
    const { set } = this
    const [i0, i1, j0, j1] = tileRange(set.tiles)
    const chosen = chooseTiles(set.tiles, set.sizeM, params.window, target || [(i0 + i1 + 1) / 2 * set.sizeM, (j0 + j1 + 1) / 2 * set.sizeM])
    if (!chosen.length) return null
    const cities = await this.tiles(chosen)
    const terrains = params.terrain ? await this.#terrain(chosen, cities) : null
    const steps = terrains?.map(t => terrainStepOf(params, t.header.cell_m, set.sizeM))
    // only the tiles drawn are held
    const drawn = new Set(chosen.map(t => `${t.i},${t.j}`))
    for (const held of [this.cities, this.terrains]) for (const key of [...held.keys()]) if (!drawn.has(key)) held.delete(key)
    const origin = sceneOrigin(chosen, set.edge)
    return {
      terrainStep: steps && steps[0],
      files: cities.map((file, n) => ({ ...file, terrain: terrains && terrains[n] })),
      header: cities[0].city.header,
      origin,
      extent: this.extentOf(chosen),
      borders: borderLines(chosen, set.edge, origin),
      credit: setCredit(cities.map(c => c.city.header.attribution)),
      // the source keys the terrain tiles list, and their credits, each once
      terrain: terrains && {
        file: set.link,
        tiles: terrains.length,
        sources: [...new Set(terrains.flatMap(t => t.header.sources.map(s => s.key)))],
        credit: terrainCredit(terrains.map(t => t.header.attribution))
      },
      chosen
    }
  }
}

/** A set opened by the link of its set.json: read and checked, the tiles of its folder named
 * by the index or listing, the first of them read for the system of a strip (a point set's
 * system is its set.json's). */
async function openSet (link, buffer, params) {
  let json
  try {
    json = JSON.parse(new TextDecoder().decode(buffer))
  } catch (error) {
    throw new SetError(`${link} is not valid JSON: ${error.message}`)
  }
  const set = { ...readSet(json, link, params.strip), link }
  set.folder = tileFolder(link, set)
  set.tiles = await discoverTiles(set.folder, fetch)
  const source = new SetSource(set, params)
  if (!set.system) set.system = (await source.tiles([set.tiles[0]]))[0].city.header.system
  return source
}

/** The map the address names (`params.file`), or a dropped file { name, buffer, file }. */
export async function openSource (params, dropped = null) {
  if (dropped) return Object.assign(new FileSource(dropped.name, dropped.buffer, dropped.file), { bytes: dropped.buffer })
  // a terrain file is on its way beside the city file
  const early = params.terrain && !params.set ? { link: params.terrain, buffer: fetchBuffer(params.terrain, 'the terrain file ') } : null
  early?.buffer.catch(() => {}) // told where it is waited for
  const buffer = await fetchBuffer(params.file)
  const source = params.set ? await openSet(params.file, buffer, params) : new FileSource(params.file, buffer, params.file)
  return Object.assign(source, { bytes: buffer, early })
}
