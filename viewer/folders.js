// The viewer's folder list: a server's folder listing read into folders and maps, the
// links of its entries, and what viewer/settings.json sets. No browser API
// is used, so the same code is tested under Node.
//
// A folder link is kept in the form it was given: relative to the viewer page, from the
// server's root, or full. Every link written is the folder link with a name appended, so
// the viewer adds no host, port or path of its own.

import { isSetLink, tilesOfListing } from './tiles.js'

/** The tiles of a set's or a strip's folder, from the folder's listing: the city files it
 * holds are the tiles. Each tile is then read and checked by the tile loader. */
export async function discoverTiles (folder, request) {
  let answer
  try {
    answer = await request(folder)
  } catch {
    throw new Error(`cannot read the folder ${folder}: the server refused the read or could not be reached`)
  }
  if (!answer.ok) throw new Error(`cannot read the folder ${folder}: HTTP ${answer.status}`)
  return tilesOfListing(readListing(await answer.text()), folder)
}

export const BUILT_IN_DIR = '../data/baked/'
// The TileJSON of the service that the bake panel's map takes its detail from.
export const BUILT_IN_TILES = 'https://tiles.openfreemap.org/planet'
export const SETTINGS_FILE = 'viewer/settings.json'
const CITY = '.city.parquet'
const TERRAIN = '.terrain.parquet'
const GLB = '.glb'

export class FolderError extends Error {}

// the scheme and host of a full link (`https://host/`) or of a protocol-relative one
const ORIGIN = /^(?:[a-z][a-z0-9+.-]*:)?\/\/[^/?#]*\//i

/** A folder link with its trailing `/`; the rest kept as given. */
export function folderLink (link) {
  const text = String(link).trim()
  if (!text) throw new FolderError('a folder link must not be empty')
  return text.endsWith('/') ? text : `${text}/`
}

// The settings from the text of viewer/settings.json (null: there is no such file).
function readSettings (text) {
  if (text === null || text === undefined) return {}
  let settings
  try {
    settings = JSON.parse(text)
  } catch (error) {
    throw new FolderError(`${SETTINGS_FILE} is not valid JSON: ${error.message}`)
  }
  if (settings === null || typeof settings !== 'object' || Array.isArray(settings)) {
    throw new FolderError(`${SETTINGS_FILE} must hold a JSON object`)
  }
  return settings
}

/** The default folder from the text of viewer/settings.json (null: there is no such file). */
export function defaultFolder (text) {
  const settings = readSettings(text)
  if (!Object.hasOwn(settings, 'default_dir')) return BUILT_IN_DIR
  const value = settings.default_dir
  if (typeof value !== 'string' || !value.trim()) {
    throw new FolderError(`default_dir in ${SETTINGS_FILE} must be a folder link, a string that is not empty (got ${JSON.stringify(value)})`)
  }
  return folderLink(value)
}

/** The link of the detailed tiles' service from the same text, empty where they are turned off. */
export function detailTiles (text) {
  const settings = readSettings(text)
  if (!Object.hasOwn(settings, 'detail_tiles')) return BUILT_IN_TILES
  const value = settings.detail_tiles
  if (value === '') return ''
  if (typeof value !== 'string' || !/^https?:\/\//i.test(value) || !URL.canParse(value)) {
    throw new FolderError(`detail_tiles in ${SETTINGS_FILE} must be the http or https link of a TileJSON, or empty for none (got ${JSON.stringify(value)})`)
  }
  return value
}

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }

function unescapeHtml (text) {
  return text.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(amp|lt|gt|quot|apos));/gi, (whole, hex, dec, name) => {
    if (hex) return String.fromCodePoint(parseInt(hex, 16))
    if (dec) return String.fromCodePoint(Number(dec))
    return ENTITIES[name.toLowerCase()] ?? whole
  })
}

function byName (a, b) {
  const x = a.toLowerCase()
  const y = b.toLowerCase()
  if (x !== y) return x < y ? -1 : 1
  return a < b ? -1 : a > b ? 1 : 0
}

const LINK = /<a\s[^>]*?\bhref\s*=\s*(?:"([^"]*)"|'([^']*)')/gi

/**
 * The folders and maps of a folder listing (an HTML page with one link per entry, as
 * `terrabake serve` and static file servers write it): only names directly inside the folder count, not
 * names that start with a dot; a name ending in `/` is a folder, one ending in
 * `.city.parquet` a map, marked as having terrain when `<name>.terrain.parquet` is listed
 * too; `glbs` names those that end in `.glb`. Each sorted by name, each name once. `hasSet` tells that a `set.json` is listed;
 * `hasTerrainTiles` that some `.terrain.parquet` is.
 */
export function readListing (html) {
  const folders = new Set()
  const files = new Set()
  for (const match of html.matchAll(LINK)) {
    let name = unescapeHtml(match[1] ?? match[2]).trim()
    if (/[?#:]/.test(name)) continue // a query, an anchor or a full link
    try {
      name = decodeURIComponent(name)
    } catch {
      continue
    }
    const folder = name.endsWith('/')
    if (folder) name = name.slice(0, -1)
    if (!name || name.startsWith('.') || name.includes('/') || name.includes('\\')) continue
    ;(folder ? folders : files).add(name)
  }
  const terrain = new Set()
  const maps = []
  const glbs = []
  const hasSet = files.has('set.json')
  let hasTerrainTiles = false
  for (const name of files) {
    if (name.endsWith(TERRAIN) && name.length > TERRAIN.length) {
      terrain.add(name.slice(0, -TERRAIN.length))
      hasTerrainTiles = true
    }
    if (name.endsWith(CITY) && name.length > CITY.length) maps.push(name.slice(0, -CITY.length))
    if (name.endsWith(GLB) && name.length > GLB.length) glbs.push(name.slice(0, -GLB.length))
  }
  return {
    folders: [...folders].sort(byName),
    maps: maps.sort(byName).map(name => ({ name, file: name + CITY, terrain: terrain.has(name) })),
    glbs: glbs.sort(byName).map(name => ({ name, file: name + GLB })),
    hasSet,
    hasTerrainTiles
  }
}

/** The names of a grid folder's strips: its subfolders named by a whole number. */
export function stripFolders (listing) {
  return listing.folders.filter(name => /^-?\d+$/.test(name))
}

/**
 * The entries of a folder list once its subfolders' set.json are read: `sets` maps the name
 * of every subfolder that is a point set (a readable set.json with a city part) to
 * { terrain } (whether its set.json has a terrain part), and of every strip of the grid the
 * listed folder holds to { strip: true, terrain } (the grid's set.json has a terrain part
 * and the strip's folder holds terrain tiles). Folders that are sets are listed as maps;
 * maps (city files, sets and GLBs) sorted by name, of the same name a city file first and a GLB last. A
 * set with terrain is marked as having terrain.
 */
export function listEntries (listing, sets) {
  const folders = listing.folders.filter(name => !sets.has(name))
  const maps = [
    ...listing.maps.map(m => ({ ...m, kind: 'file' })),
    ...[...sets.entries()].map(([name, s]) => ({ name, file: s.strip ? 'set.json' : `${name}/set.json`, kind: 'set', strip: s.strip ? name : null, terrain: Boolean(s.terrain) })),
    ...(listing.glbs ?? []).map(g => ({ ...g, kind: 'glb', terrain: false }))
  ]
  const order = ['file', 'set', 'glb']
  maps.sort((a, b) => byName(a.name, b.name) || order.indexOf(a.kind) - order.indexOf(b.kind))
  return { folders, maps }
}

/** The link of a set's set.json (the grid's, for a strip) as listed in a folder, in the
 * folder link's form. */
export function setFileLink (folder, entry) {
  return entry.strip ? entryLink(folder, 'set.json') : `${entryLink(folder, `${entry.name}/`)}set.json`
}

/** The link of a file, or of a subfolder given as `name/`, inside a folder, in the
 * folder link's form. */
export function entryLink (folder, name) {
  const sub = name.endsWith('/')
  const bare = sub ? name.slice(0, -1) : name
  return folderLink(folder) + encodeURIComponent(bare) + (sub ? '/' : '')
}

/**
 * The parent of a folder link, in its form: the last segment dropped, or `../` added when
 * that segment is `.` or `..`. Null at a server's root; with `page` (the viewer page's
 * address), also null when the parent resolves to the same folder.
 */
export function parentLink (folder, page = null) {
  const link = folderLink(folder)
  const origin = ORIGIN.exec(link)
  const head = origin ? origin[0] : link.startsWith('/') ? '/' : ''
  const parts = link.slice(head.length).split('/').filter(Boolean)
  const last = parts.at(-1)
  if (last === undefined) return head ? null : '../'
  if (last === '..') parts.push('..')
  else if (last === '.') parts[parts.length - 1] = '..'
  else parts.pop()
  const parent = head + parts.map(p => `${p}/`).join('') || './'
  if (page && new URL(parent, page).href === new URL(link, page).href) return null
  return parent
}

/** The folder the list leads back to from a map: for a point set (its set.json's link) the
 * folder that holds the set's folder, for a strip the grid's folder that lists it, for a
 * city file the folder its link points into. */
export function backFolder (file, strip = null) {
  if (isSetLink(file) && !strip) return parentLink(folderOf(file)) || './'
  return folderOf(file)
}

/** The folder a file's link points into, in the link's form: cut after its last `/`, or
 * `./` when it has none. */
export function folderOf (file) {
  const path = String(file).split(/[?#]/)[0]
  const cut = path.lastIndexOf('/')
  return cut < 0 ? './' : path.slice(0, cut + 1)
}

// A link as a parameter value: encoded, except `/` and `:`, so that the address stays
// readable; URLSearchParams reads both forms the same.
function queryValue (text) {
  return encodeURIComponent(text).replace(/%2F/gi, '/').replace(/%3A/gi, ':')
}

/** The viewer page's address (its query, relative to the page) that lists a folder. */
export function listAddress (folder) {
  return `?dir=${queryValue(folder)}`
}

/** The viewer page's address that opens a city file or a set's set.json (a strip of the
 * grid with `strip`), with its terrain and in a look (`style`) on request. */
export function mapAddress (file, terrain = false, strip = null, style = null) {
  return `?file=${queryValue(file)}${strip !== null && strip !== undefined ? `&strip=${encodeURIComponent(strip)}` : ''}${terrain ? '&terrain=1' : ''}${style ? `&style=${style}` : ''}`
}

/** The maps of a list (`listEntries`) as cards, one per area: a tile set and a GLB beside the joined
 * file go with the file's card, as its `tiles` and its `glb` (null without one). */
export function areaCards (maps) {
  const files = new Map(maps.filter(m => m.kind === 'file').map(m => [m.name, { ...m, tiles: null, glb: null }]))
  const cards = []
  for (const map of maps) {
    if (map.kind === 'file') cards.push(files.get(map.name))
    else if (!map.strip && files.has(map.name)) files.get(map.name)[map.kind === 'glb' ? 'glb' : 'tiles'] = map
    else cards.push({ ...map, tiles: null, glb: null })
  }
  return cards
}

/** A map's title from its file or folder name: `old-town` is Old town. A strip of the grid
 * is named by its number. */
export function titleOf ({ name, strip = null }) {
  if (strip !== null) return `Strip ${name}`
  const words = name.replace(/[-_]+/g, ' ').trim()
  return words ? words[0].toUpperCase() + words.slice(1) : name
}

/** A file's size in MiB with one decimal. */
export function sizeText (bytes) {
  return `${(bytes / 2 ** 20).toFixed(1)} MiB`
}
