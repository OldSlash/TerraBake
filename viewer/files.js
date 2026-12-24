// Files of the visitor's own computer, dropped onto the page or chosen there: which of them is the map and
// which its terrain. A map that is open already is left for them: the page is loaded anew, so that all it held
// goes, and finds them where they were laid meanwhile. No browser API is used before a file comes (tested under Node).

import { store } from './maps.js'
import { readWithin } from './source.js'

const WAITING = 'terrabake.files' // in the session's storage: files are waiting for the page to be loaded
const PLACE = 'files' // where they wait in the browser's own store

const ends = (file, end) => file.name.toLowerCase().endsWith(end)

/** The map among `files`, a city file or a GLB, and the terrain file that came with it: { file, terrain },
 * `terrain` null without one. Other files beside them, a notice or a report, are passed over. */
export function mapOf (files) {
  const all = [...files]
  const terrains = all.filter(file => ends(file, '.terrain.parquet'))
  const others = all.filter(file => !terrains.includes(file))
  const maps = others.filter(file => ends(file, '.city.parquet') || ends(file, '.glb'))
  // one file of another name is opened too: what it is, its first bytes tell
  const found = maps.length || others.length !== 1 ? maps : others
  if (found[0]?.name === 'set.json') throw new Error('a tile set is opened by its link (?file=\u2026/set.json), not dropped onto the page: its tiles are fetched from beside its set.json')
  if (found.length > 1) throw new Error(`one map is opened at a time, and these are ${found.length}: ${found.map(file => file.name).join(', ')}`)
  if (!found.length && terrains.length) throw new Error(`${terrains[0].name} is the ground of a map: drop or choose its .city.parquet file with it`)
  if (!found.length) throw new Error('none of these files is a map: a map ends in .city.parquet or .glb')
  const [file] = found
  if (ends(file, '.glb')) return { file, terrain: null } // it has its ground in it
  const own = terrains.find(ground => ground.name.replace(/\.terrain\.parquet$/i, '') === file.name.replace(/\.city\.parquet$/i, ''))
  return { file, terrain: own ?? (terrains.length === 1 ? terrains[0] : null) }
}

/** What main.js opens of it: { name, buffer, file, terrain }; of a GLB the files it was made from, where it holds them. */
export async function readMap ({ file, terrain }) {
  const { bytes, city, terrain: ground } = await readWithin(file.stream())
  if (!city) return { name: file.name, buffer: bytes, file, terrain }
  const own = part => new File([part], file.name)
  return { name: file.name, buffer: city, file: own(city), terrain: ground && own(ground) }
}

/** Lays a map (`mapOf`) aside for the page that is loaded next. */
export async function layFor (map) {
  await store('readwrite', s => s.put(map, PLACE))
  sessionStorage.setItem(WAITING, '1')
}

/** The map that was laid aside for this page, once; null without one. */
export async function waiting () {
  try {
    if (!sessionStorage.getItem(WAITING)) return null
    sessionStorage.removeItem(WAITING)
    const map = await store('readonly', s => s.get(PLACE))
    await store('readwrite', s => s.delete(PLACE))
    return map ?? null
  } catch {
    return null // a browser that keeps nothing: the list is shown
  }
}

/** Has files taken wherever on the page they are dropped: `take(files)`. While some are held over it the page
 * says so (`dropping` on the root). */
export function takeDrops (take) {
  const root = document.documentElement
  let end = null
  const over = on => {
    clearTimeout(end)
    root.classList.toggle('dropping', on)
    // a browser does not always tell that they were taken away again
    if (on) end = setTimeout(() => over(false), 400)
  }
  window.addEventListener('dragover', event => {
    if (![...event.dataTransfer.types].includes('Files')) return
    event.preventDefault()
    over(true)
  })
  window.addEventListener('drop', event => {
    if (!event.dataTransfer.files.length) return
    event.preventDefault()
    over(false)
    take(event.dataTransfer.files)
  })
}
