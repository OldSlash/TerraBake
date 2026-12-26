// The page of maps: a card with a picture per area of a folder, read from its server's
// listing. The pictures are drawn by the viewer itself, one map after another in a hidden
// frame, and kept in the browser; they also stand behind a map while it loads.

import { areaCards, backFolder, defaultFolder, entryLink, listAddress, listEntries, mapAddress, parentLink, readListing, setFileLink, sizeText, stripFolders, titleOf } from './folders.js'
import { Told, hasWords, languageButton, number, say, toldBy, withLanguage } from './language.js'
import { bakeServerInfo } from './panel.js'
import { inverseOf } from './projection.js'
import { openCity } from './reader.js'
import { FIRST_LOOK, rememberLook, rememberedLook, settingsText, topBar } from './shell.js'
import { readSet } from './tiles.js'

export { rememberLook, rememberedLook }

const $ = id => document.getElementById(id)

function el (tag, attrs = {}, ...children) {
  const node = document.createElement(tag)
  for (const [key, value] of Object.entries(attrs)) {
    if (value === null || value === undefined || value === false) continue
    if (key === 'text') node.textContent = value
    else if (key.startsWith('on')) node.addEventListener(key.slice(2), value)
    else node.setAttribute(key, value === true ? '' : value)
  }
  node.append(...children.flat().filter(Boolean))
  return node
}

/** The default folder from settings.json beside this module; without the file, the built-in
 * one. */
export async function loadDefaultFolder () {
  return defaultFolder(await settingsText())
}

// ------------------------------------------------------------------ the page

/** The maps of a folder (`params.dir`, or the default one), from its server's listing: a card
 * per area, and the ways to other folders below them. `state` is told what is listed; `act`,
 * where the page opens a map itself: `rest(href)` when the pointer rests on a card, `open(href)`
 * when a link to a map is pressed, `files(files)` when some of this computer are chosen, and
 * `tell(text)` what went wrong while the page stays. */
export async function showMaps (params, state, act = {}) {
  const root = document.documentElement
  $('counters').hidden = true
  const page = $('maps')
  const input = el('input', { id: 'dir', type: 'text', spellcheck: 'false', autocomplete: 'off', placeholder: say('maps.folder.hint'), 'aria-label': say('maps.folder') })
  const entries = el('div', { id: 'entries' })
  const places = el('ul', { id: 'places' })
  const folders = el('details', { id: 'folders' },
    el('summary', { text: say('maps.other_folders') }),
    el('form', { id: 'dir-form', onsubmit: e => {
      e.preventDefault()
      const link = input.value.trim()
      window.location.assign(link ? listAddress(link) : withLanguage(window.location.pathname))
    } }, input, el('button', { type: 'submit', text: say('maps.open') })),
    places,
    )
  const chooser = el('input', { id: 'choose', type: 'file', multiple: true, hidden: true, accept: '.parquet,.glb', onchange: () => { if (chooser.files.length) act.files?.([...chooser.files]); chooser.value = '' } })
  const own = el('button', { id: 'open-file', type: 'button', text: say('maps.open_file'), title: say('maps.open_file.hint'), onclick: () => chooser.click() })
  const server = params.still ? Promise.resolve(null) : bakeServerInfo()
  const looks = lookChoice()
  const button = languageButton({ changed: () => window.location.reload(), failed: error => act.tell?.(toldBy(error)) })
  page.replaceChildren(topBar('maps', server.then(Boolean), button), el('main', {}, el('div', { class: 'maps-head' }, el('h1', { text: say('page.maps') }), act.files && own, looks), entries, folders, chooser))
  page.hidden = false
  try {
    const { folder, list } = await readFolder(params, link => { input.value = link })
    const cards = areaCards(list.maps)
    const up = parentLink(folder, window.location.href)
    const place = (text, href) => places.append(el('li', {}, el('a', { href, text })))
    if (up) place(`↑ ${say('maps.up')}`, listAddress(up))
    for (const name of list.folders) place(`${name}/`, listAddress(entryLink(folder, `${name}/`)))
    const shown = cards.map(card => showCard(card, folder, act))
    entries.append(...shown.map(c => c.node))
    looks.hidden = !cards.length
    folders.open = !cards.length
    if (!cards.length) {
      const [before, after] = say('maps.empty', { command: '\n' }).split('\n')
      entries.append(el('p', { id: 'empty' }, before, el('code', { text: 'terrabake bake <area>' }), after))
    }
    looks.addEventListener('change', () => shown.forEach(c => c.link()))
    state.list = { folder, folders: list.folders, maps: list.maps.filter(m => m.kind !== 'glb').map(m => m.name), glbs: list.maps.filter(m => m.kind === 'glb').map(m => m.name), sets: list.maps.filter(m => m.kind === 'set').map(m => m.name) }
    state.state = 'list'
    root.dataset.state = 'list'
    showPictures(shown, folder, params, state).catch(error => console.warn(`no previews: ${error.message}`))
    if (await server) {
      state.bakeServer = true
      entries.append(el('a', { id: 'bake-open', class: 'card', href: withLanguage('?bake=1') }, el('span', { class: 'plus', text: '+' }), el('strong', { text: say('maps.bake') }), el('span', { text: say('maps.bake.hint') })))
    }
  } catch (error) {
    folders.open = true
    throw error
  }
}

async function readFolder (params, told) {
  const folder = params.dir || await loadDefaultFolder()
  told(folder)
  let response
  try {
    response = await fetch(folder)
  } catch {
    // a refusal by another server and an unreachable one look the same to the page
    throw new Told(say('folder.refused', { folder }))
  }
  if (!response.ok) throw new Told(say('folder.status', { folder, status: response.status }))
  const listing = readListing(await response.text())
  return { folder, list: listEntries(listing, await setsOf(folder, listing)) }
}

// A subfolder holding a readable set.json of a point set with a city part is a set; in a
// folder holding the grid's set.json, every strip folder is a set (opened with &strip=).
async function setsOf (folder, listing) {
  const sets = new Map()
  const readJson = async link => {
    const answer = await fetch(link)
    return answer.ok ? answer.json() : null
  }
  await Promise.all(listing.folders.map(async name => {
    const link = `${entryLink(folder, `${name}/`)}set.json`
    try {
      const json = await readJson(link)
      if (json?.mode === 'point') sets.set(name, { terrain: readSet(json, link).hasTerrain })
    } catch {
      // a set.json that cannot be read: the subfolder is listed as a folder
    }
  }))
  if (!listing.hasSet) return sets
  try {
    const json = await readJson(entryLink(folder, 'set.json'))
    if (json?.mode !== 'grid' || !json.city || typeof json.city !== 'object') return sets
    await Promise.all(stripFolders(listing).map(async name => {
      let terrain = false
      if (json.terrain && typeof json.terrain === 'object') {
        try {
          const answer = await fetch(entryLink(folder, `${name}/`))
          terrain = answer.ok && readListing(await answer.text()).hasTerrainTiles
        } catch {
          // a strip folder that cannot be listed is a set without a terrain link
        }
      }
      sets.set(name, { strip: true, terrain })
    }))
  } catch {
    // a grid set.json that cannot be read: its folders are listed as folders
  }
  return sets
}

function lookChoice () {
  const now = rememberedLook() || 'plain'
  return el('fieldset', { id: 'looks', hidden: true }, el('legend', { text: say('maps.open_as') }), ...['natural', 'model', 'plain'].map(value =>
    el('label', {}, el('input', { type: 'radio', name: 'look', value, checked: value === now, onchange: () => rememberLook(value === 'plain' ? null : value) }), el('span', { text: say(`look.${value}`) }))))
}

const REST_MS = 120 // the pointer rests on a card

// what a map is told to be that is no city file
const kindOf = ({ kind }) => (kind === 'set' ? say('maps.tile_set') : kind === 'glb' ? 'GLB' : '')

const linkOf = (folder, map) => (map.kind === 'set' ? setFileLink(folder, map) : entryLink(folder, map.file))

function showCard (card, folder, act) {
  const file = linkOf(folder, card)
  const picture = el('div', { class: 'picture' })
  const title = el('a', { class: 'open', text: titleOf(card) })
  const place = el('p', { class: 'place' })
  const facts = el('span', { class: 'facts', text: kindOf(card) })
  const flat = card.terrain && el('a', { text: say('maps.flat'), title: say('maps.flat.hint') })
  const tiles = card.tiles && el('a', { text: say('maps.tiles'), title: say('maps.tiles.hint') })
  const glb = card.glb && el('a', { text: 'GLB', title: say('maps.glb.hint') })
  const node = el('article', { class: 'card' }, picture, el('h2', {}, title), place, el('div', { class: 'line' }, facts, el('span', { class: 'ways' }, flat, tiles, glb)))
  const link = () => {
    const look = rememberedLook()
    title.href = mapAddress(file, card.terrain, card.strip, look)
    if (flat) flat.href = mapAddress(file, false, card.strip, look)
    if (tiles) tiles.href = mapAddress(linkOf(folder, card.tiles), card.tiles.terrain, null, look)
    if (glb) glb.href = mapAddress(linkOf(folder, card.glb), false, null, look)
  }
  link()
  // the map begins to load when the pointer rests on its card, before it is pressed
  let resting = null
  node.addEventListener('pointerenter', event => {
    if (event.pointerType === 'mouse') resting = setTimeout(() => act.rest?.(title.href), REST_MS)
  })
  node.addEventListener('pointerleave', () => clearTimeout(resting))
  for (const a of [title, flat, tiles, glb].filter(Boolean)) {
    a.addEventListener('click', event => {
      carry(picture, a === tiles ? linkOf(folder, card.tiles) : a === glb ? linkOf(folder, card.glb) : file, card.strip)
      if (!act.open || event.button || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return
      event.preventDefault()
      act.open(a.href)
    })
  }
  return { card, file, node, picture, place, facts, title, link }
}

// ------------------------------------------------------------------ the pictures

const PICTURE = { width: 800, height: 500, version: 1 }
const LARGEST = 60 * 2 ** 20 // bytes of a file: a larger one is not drawn for its picture
const WAIT_MS = 60000 // for one map to be drawn
const TRIES = 2 // before a map is left without a picture, until its file changes

const absolute = (link, strip) => new URL(link, window.location.href).href + (strip ? `#${strip}` : '')

/** Something done in the browser's own store, which holds the pictures of the cards. */
export function store (mode, act) {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open('terrabake', 1)
    open.onupgradeneeded = () => open.result.createObjectStore('pictures')
    open.onerror = () => reject(open.error)
    open.onsuccess = () => {
      const db = open.result
      const work = db.transaction('pictures', mode)
      const request = act(work.objectStore('pictures'))
      work.oncomplete = () => { db.close(); resolve(request.result) }
      work.onerror = work.onabort = () => { db.close(); reject(work.error) }
    }
  })
}
const kept = key => store('readonly', s => s.get(key))
const keep = (key, value) => store('readwrite', s => s.put(value, key))

/** A short sum of a text or of bytes (FNV-1a), to tell whether a file has changed. */
export function sumOf (data) {
  let h = 0x811c9dc5
  for (let k = 0; k < data.length; k++) h = Math.imul(h ^ (typeof data === 'string' ? data.charCodeAt(k) : data[k]), 0x01000193)
  return (h >>> 0).toString(16)
}

// What is known of a map without opening it: its size, its bake report, and a stamp that
// changes when it is baked again. A server need not tell when a file was changed, so the
// reports beside it and its terrain, written by every bake, count too.
async function look (link, card) {
  const ask = async (url, init) => {
    try {
      const answer = await fetch(url, init)
      return answer.ok ? answer : null
    } catch {
      return null
    }
  }
  const beside = card.kind !== 'file' ? null : link.replace(/\.city\.parquet$/, '')
  const [head, report, ground] = await Promise.all([
    ask(link, { method: 'HEAD' }),
    beside && ask(`${beside}.report.json`),
    beside && card.terrain && ask(`${beside}.terrain.report.json`)
  ])
  const text = report ? await report.text() : ''
  let facts = null
  try { facts = JSON.parse(text) } catch { /* a map without a report has its file name alone */ }
  const length = Number(head?.headers.get('content-length')) || facts?.sizes?.file_bytes || 0
  const signs = [head?.headers.get('last-modified'), ground && sumOf(await ground.text())]
  if (!text && !head?.headers.get('last-modified')) {
    const whole = length <= LARGEST && await ask(link)
    if (whole) signs.push(sumOf(new Uint8Array(await whole.arrayBuffer())))
  }
  return { length, facts, stamp: [PICTURE.version, length, sumOf(text), ...signs].join('|') }
}

const kilometres = m => number(m / 1000, { digits: m < 9950 && m % 1000 ? 1 : 0 })

// Fill in the cards, first with what is at hand, then with new pictures, one after another.
async function showPictures (shown, folder, params, state) {
  const told = state.previews = { kept: 0, drawn: 0, failed: 0, left: shown.length, done: false }
  // nothing is drawn from another server, for a screenshot, or where data is to be saved
  const own = new URL(folder, window.location.href).origin === window.location.origin
  const draw = own && !params.still && !navigator.connection?.saveData
  const missing = []
  await Promise.all(shown.map(async item => {
    const { card, file } = item
    const key = absolute(file, card.strip)
    const [known, old] = await Promise.all([look(file, card), kept(key).catch(() => null)])
    const { facts } = known
    // the report's name says more than the file's: "Tokyo, around the Imperial Palace"
    const [name, ...more] = typeof facts?.name === 'string' ? facts.name.split(', ') : []
    if (name) item.title.textContent = name
    item.place.textContent = more.join(', ')
    const [w, s, e, n] = facts?.extent_m || []
    item.facts.textContent = [e > w && say('unit.km', { n: `${kilometres(e - w)} × ${kilometres(n - s)}` }), known.length && sizeText(known.length), kindOf(card)].filter(Boolean).join('  ·  ')
    if (old?.blob) setPicture(item.picture, old.blob)
    const fresh = old?.stamp === known.stamp
    if (fresh && old.blob) told.kept++
    if ((fresh && (old.blob || old.failed >= TRIES)) || known.length > LARGEST) {
      told.left--
      return
    }
    missing.push({ item, key, known, failed: fresh ? old.failed : 0 })
  }))
  // drawing holds the page up for moments at a time, so it waits while the page is being used
  let stopped = false
  let used = performance.now()
  window.addEventListener('pagehide', () => { stopped = true })
  for (const type of ['pointermove', 'pointerdown', 'wheel', 'keydown']) window.addEventListener(type, () => { used = performance.now() }, { passive: true })
  if (draw && missing.length) {
    const views = await fetch(new URL('./views.json', import.meta.url)).then(a => (a.ok ? a.json() : {})).catch(() => ({}))
    missing.sort((a, b) => shown.indexOf(a.item) - shown.indexOf(b.item))
    for (const { item, key, known, failed } of missing) {
      while (performance.now() - used < 700) await new Promise(resolve => setTimeout(resolve, 200))
      if (stopped || $('maps').hidden) return
      item.picture.classList.add('drawing')
      try {
        const blob = await drawPicture(item, known.facts, views)
        await keep(key, { stamp: known.stamp, blob })
        setPicture(item.picture, blob)
        told.drawn++
      } catch (error) {
        if ($('maps').hidden) return // a map was opened meanwhile
        console.warn(`no preview of ${item.file}: ${error.message}`)
        told.failed++
        await keep(key, { stamp: known.stamp, failed: failed + 1 }).catch(() => {})
      }
      item.picture.classList.remove('drawing')
      told.left--
    }
  }
  told.done = true
}

function setPicture (box, blob) {
  const image = el('img', { alt: '', src: URL.createObjectURL(blob) })
  image.decode().then(() => {
    const old = box.querySelector('img')
    if (old) old.replaceWith(image)
    else box.append(image)
  }).catch(() => {})
}

// The camera of a map's picture: over its first named place, or over its middle, low enough
// that what stands is seen and near enough that it fills the picture.
async function cameraOf ({ card, file, name = card.name }, facts, views) {
  const known = Object.entries(views[facts?.area ?? name]?.views || {})
  const [, view] = known.find(([key]) => key !== 'overview') || []
  if (view?.cam.lon !== undefined) {
    const { lon, lat, distance, heading, tilt } = view.cam
    return [lon, lat, Math.max(1100, 1.8 * distance), heading, Math.min(66, Math.max(56, tilt))]
  }
  if (card.kind !== 'file') return null
  const { header } = openCity(await (await fetch(file)).arrayBuffer())
  const [w, s, e, n] = header.extent_m
  const [lon, lat] = inverseOf(header.system)((w + e) / 2, (s + n) / 2)
  return [lon.toFixed(6), lat.toFixed(6), Math.round(0.3 * Math.min(e - w, n - s)), 330, 60]
}

async function drawPicture (item, facts, views) {
  const camera = await cameraOf(item, facts, views)
  const frame = el('iframe', { class: 'studio', tabindex: '-1', 'aria-hidden': 'true', width: PICTURE.width, height: PICTURE.height })
  frame.src = mapAddress(absolute(item.file), item.card.terrain, item.card.strip, FIRST_LOOK) + `&still=1${camera ? `&cam=${camera.join(',')}` : ''}`
  document.body.append(frame)
  try {
    const until = performance.now() + WAIT_MS
    for (;;) {
      await new Promise(resolve => setTimeout(resolve, 120))
      const inner = frame.contentWindow?.viewerState
      if (inner?.state === 'failed') throw new Error(inner.error)
      if (inner?.state === 'ready') break
      if ($('maps').hidden) throw new Error('the page of maps was left')
      if (performance.now() > until) throw new Error('not drawn in time')
    }
    const canvas = frame.contentDocument.querySelector('canvas')
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/webp', 0.84))
    if (!blob) throw new Error('the picture could not be read')
    return blob
  } finally {
    frame.src = 'about:blank' // lets go of its graphics memory now
    frame.remove()
  }
}

// ------------------------------------------------------------------ from a card to its map

const OPENING = 'terrabake.opening'

// The picture of the card goes with the visitor: the next page has it before its first frame,
// and the browser moves the one into the other.
function carry (box, file, strip) {
  const image = box.querySelector('img')
  try {
    sessionStorage.removeItem(OPENING)
    if (!image) return
    image.style.viewTransitionName = 'map-picture'
    const canvas = el('canvas', { width: image.naturalWidth / 2, height: image.naturalHeight / 2 })
    canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height)
    sessionStorage.setItem(OPENING, JSON.stringify({ file: absolute(file, strip), title: box.parentNode.querySelector('h2').textContent, picture: canvas.toDataURL('image/webp', 0.8) }))
  } catch { /* the map then loads without its picture behind it */ }
}
globalThis.window?.addEventListener('pageshow', () => {
  for (const image of document.querySelectorAll('.picture img')) image.style.viewTransitionName = ''
})

/**
 * What stands on the page while a map loads: its kept picture, out of focus, its name and a
 * thin line that fills. Call it before the first `await` of the page, so that it is there in
 * the first frame: its words come with `words`, once those of the page are there. Returns
 * { words(), progress(share from 0 to 1, text), done() }; `done` once the map is drawn fades it
 * out. Nothing is shown with `still`, nor after a failure.
 */
export function mapBackdrop (params, name = params.file) {
  if (params.still) return { words () {}, progress () {}, done () {} }
  const key = params.file ? absolute(params.file, params.strip) : null
  let opened = null
  try { opened = JSON.parse(sessionStorage.getItem(OPENING)) } catch { /* none */ }
  if (opened?.file !== key) opened = null
  const bare = decodeURIComponent(String(name || '').split('/').filter(part => part && part !== 'set.json').at(-1) || '').replace(/(\.city\.parquet|\.glb)$/i, '')
  const title = el('strong')
  const line = el('i')
  const text = el('span')
  const words = () => {
    title.textContent = opened?.title || titleOf({ name: bare, strip: params.strip })
    text.textContent = say('page.opening')
  }
  const picture = el('div', { class: 'backdrop-picture' })
  const node = el('div', { id: 'backdrop', role: 'status' }, picture, el('div', { class: 'backdrop-text' }, title, el('div', { class: 'backdrop-line' }, line), text))
  if (hasWords('page.opening')) words()
  else title.textContent = opened?.title || (params.strip === null ? titleOf({ name: bare }) : bare)
  const place = url => {
    picture.style.backgroundImage = `url("${url}")`
    node.classList.add('pictured')
  }
  if (opened) place(opened.picture)
  else if (key && globalThis.indexedDB) {
    // a tile set has the picture of the joined file beside its folder, a GLB that of the city file beside it
    const beside = key.replace(/(\/set\.json|\.glb)$/, '.city.parquet')
    Promise.all([kept(key), kept(beside)]).then(found => {
      const old = found.find(p => p?.blob)
      if (old && node.isConnected) place(URL.createObjectURL(old.blob))
    }).catch(() => {})
  }
  document.body.append(node)
  if (params.file) offerBack(params)
  return {
    words,
    progress (share, what) {
      line.style.transform = `scaleX(${Math.min(1, Math.max(0, share))})`
      if (what) text.textContent = what
    },
    done () {
      if (node.classList.contains('gone')) return
      line.style.transform = 'scaleX(1)'
      node.classList.add('gone')
      setTimeout(() => node.remove(), 500)
    }
  }
}

// ------------------------------------------------------------------ from a map back

let leave = null

function offerBack (params) {
  if (leave) return leave
  const target = params.file ? listAddress(backFolder(params.file, params.strip)) : withLanguage(window.location.pathname)
  leave = () => window.location.assign(target)
  if (!params.still) {
    const button = $('back')
    button.hidden = false
    button.addEventListener('click', leave)
    nameBack()
  }
  return leave
}

/** The words of the way back and of the counters beside it, once those of the page are there and when
 * another language is chosen. */
export function nameBack () {
  const button = $('back')
  button.textContent = hasWords('page.maps') ? `← ${say('page.maps')}` : '←'
  button.title = hasWords('page.back') ? say('page.back') : ''
  $('counters').style.left = `${Math.ceil(button.getBoundingClientRect().right) + 6}px`
}

/** Back to the list by the button in the top-left corner or the Escape key: the folder the
 * file's link points into, or the default folder (the page without parameters) for a dropped
 * file. No view option is carried. The button is not drawn with ?still=1. */
export function showBack (params, motion) {
  offerBack(params)
  window.addEventListener('keydown', e => {
    if (e.key !== 'Escape' || e.defaultPrevented) return
    if (motion.mode) motion.stop()
    else leave()
  })
}

/**
 * What stands over the map while another look of it is made: the map before out of focus, and the
 * name of the look with a line that fills. { show(name), progress(share from 0 to 1), hide() }; shown
 * again before it is gone, it goes on with the new name.
 */
export function lookVeil () {
  let node = null
  let parts = null
  return {
    show (name) {
      if (!node?.isConnected || node.classList.contains('gone')) {
        node?.remove()
        parts = { title: el('strong'), line: el('i') }
        node = el('div', { id: 'veil', role: 'status' }, el('div', { class: 'backdrop-text' }, parts.title, el('div', { class: 'backdrop-line' }, parts.line)))
        document.body.append(node)
      }
      parts.title.textContent = name
      this.progress(0)
    },
    progress (share) {
      if (node) parts.line.style.transform = `scaleX(${Math.min(1, Math.max(0.04, share))})`
    },
    hide () {
      if (!node || node.classList.contains('gone')) return
      const old = node
      this.progress(1)
      old.classList.add('gone')
      setTimeout(() => old.remove(), 300)
    }
  }
}
