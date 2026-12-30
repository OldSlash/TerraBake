// The viewer page: load a city file or a tile set, draw its layers, move around. Nothing
// more. Without ?file= it lists a folder of city files and tile sets (?dir=, or default_dir
// of settings.json) and each map is a link to the page's address for it; a map leads back
// to its folder's list. A tile set (?file=.../set.json, a grid strip with &strip=) is drawn
// from its tiles, named by an index or folder listing and each checked by its
// own header, merged into one layer per name (tiles.js), every vertex less one scene origin; a set wider than
// ?window= is loaded around the camera's target and loaded again when the target moves.
// Under `terrabake serve` the folder list offers the bake panel (?bake=1, panel.js) and a
// map the button "New area here"; neither is drawn with ?still=1 or under another server.
//
// The map is worked out in background threads (prepare.js, pool.js) and put together here
// (scene.js). Every look has a scene of its own, all drawn by one renderer with one camera:
// once a map is there the other looks are made ready behind it, and a change of look only
// changes the scene that is drawn.
//
// Drawing order (renderOrder, the table in order.js): the openings of trenches into the
// stencil buffer; the ground, writing depth (pushed back by polygon offset) except where a
// trench opens it, so that nothing below it shows through; then the flat layers, none
// writing depth, in a fixed order; then buildings, walls, decks, trenches and piers with
// the depth buffer. With terrain (?terrain=1), the ground is a mesh from the terrain file,
// the flat layers are cut to lie on it, and whatever stands is lifted onto it (drape.js).
import * as THREE from 'three'
import { MapControls } from './vendor/three/controls/MapControls.js'
import { SOURCE_COLOURS } from './mesh.js'
import { HEIGHT_SOURCES, isEnhanced } from './reader.js'
import { CityLighting, dropMaps } from './lighting.js'
import { ViewMotion } from './motion.js'
import { landscapeSky } from './landscape.js'
import { selectView } from './visibility.js'
import { Controls, lookName, offers } from './controls.js'
import { Told, hasWords, languageButton, loadLanguage, number, say, toldBy, withLanguage, worded } from './language.js'
import { OWN_TERRAIN, STYLES, layerDrawn, panelSearch, parseParams, findView, cameraPose, toolDefault } from './params.js'
import { forwardOf, inverseOf } from './projection.js'
import { bakeServerInfo, showPanel } from './panel.js'
import { layFor, mapOf, readMap, takeDrops, waiting } from './files.js'
import { sizeText } from './folders.js'
import { lookVeil, mapBackdrop, nameBack, rememberLook, showBack, showMaps } from './maps.js'
import { rememberedLook, topBar } from './shell.js'
import { SetError, sceneCamera, windowMoved, windowOf } from './tiles.js'
import { ChangedError, openSource } from './source.js'
import { tableOf } from './columns.js'
import { screenOf } from './screen.js'
import { Ground } from './drape.js'
import { Pool, workerCount } from './pool.js'
import { FAR, LAID, OWN, lookNeeds, stays } from './prepare.js'
import { RELIEF, buildMap, disposeGroup, disposeKept, deepAhead, edgesAhead, keep, keepOwn, rehearse, shadersAhead } from './scene.js'
import { focalOf } from './detail.js'
import { FULL, farPlane, fogOf } from './fog.js'
import { lean } from './lean.js'
import { nearPlane } from './skyline.js'
import { PIXEL, SCREEN } from './thin.js'
import { Flight, FrameRate, Glide, wheelStep } from './smooth.js'

const root = document.documentElement
const state = { state: 'loading', error: null, counters: {}, renderer: null, sha256: null, file: null }
window.viewerState = state
root.dataset.state = 'loading'

const $ = id => document.getElementById(id)

const words = loadLanguage() // kept once those of the page's language are there

// Lets the page answer what has come in the meantime.
const breath = () => new Promise(resolve => {
  const { port1, port2 } = new MessageChannel()
  port1.onmessage = () => {
    port1.close()
    resolve()
  }
  port2.postMessage(null)
})

// The code of the looks. The plain one needs none of it.
const LOOK_FILES = {
  natural: ['./natural.js', './natural-materials.js', './natural-trees.js'],
  model: ['./model.js', './model-fields.js', './model-paint.js']
}
const lookCode = new Map()
function codeOf (style) {
  if (!style) return {}
  if (!lookCode.has(style)) lookCode.set(style, Promise.all(LOOK_FILES[style].map(file => import(file))).then(all => Object.assign({}, ...all)))
  return lookCode.get(style)
}

// A map whose meshes hold more than this is not made ready in the other looks beforehand:
// each takes about as much memory again.
// How much of a hidden look is sent to the graphics card at a time.
const WARM_BYTES = 24 * 2 ** 20
// So much work, in the costs of the steps (several times their ms), the threads are given before the page waits for the driver to
// build a shader.
const STILL_MS = 1000

// The camera's place kept over a loading of the page that was not asked for.
const PLACE = 'terrabake.place'
function keptPlace () {
  try {
    const { address, place } = JSON.parse(sessionStorage.getItem(PLACE)) || {}
    return address === window.location.href ? place : null
  } catch {
    return null
  }
}
function takePlace () {
  const place = keptPlace()
  sessionStorage.removeItem(PLACE)
  return place
}

function fail (error) {
  const message = worded(error && error.message ? error.message : String(error))
  console.error(message)
  $('error').textContent = toldBy(error)
  $('error').hidden = false
  state.state = 'failed'
  state.error = message
  root.dataset.state = 'failed'
}

async function sha256 (buffer) {
  const digest = await crypto.subtle.digest('SHA-256', buffer)
  return [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, '0')).join('')
}

async function loadViews () {
  const response = await fetch(new URL('./views.json', import.meta.url))
  return response.ok ? response.json() : {}
}

// A telephone or a tablet: a finger and no pointer that hovers. Its browser closes a page that
// takes too much memory, so maps are drawn light there.
const byTouch = () => window.matchMedia('(hover: none) and (pointer: coarse)').matches
// Every thread takes memory of its own while a map is worked out: three where the device says it
// has plenty, two where it has less or does not say.
const MOVING_THREADS = 2
const lightThreads = () => (navigator.deviceMemory > 4 ? 3 : 2)
// The most pixels of a picture drawn light, on a screen that has more than one to a unit: on most telephones
// some 1.75 to a unit. They and their samples are the most memory a light map takes beside the city.
const LIGHT_PIXELS = 1e6
// How long a map begun for a card the pointer rested on is kept while nobody opens it.
const AHEAD_MS = 15000

// A map or a set of tiles whose data are not enhanced is drawn as they stand: what to do about that, until it is closed.
function showHint ({ header, set, name }, { file }) {
  if (set ? set.enhanced : !header || header.tile || isEnhanced(header)) return
  const box = $('hint')
  const text = document.createElement('p')
  const command = document.createElement('code')
  command.textContent = ['terrabake', 'enhance', file?.startsWith('/') ? decodeURI(file).slice(1).replace(/\/set\.json$/, '') : name].join(' ')
  const close = document.createElement('button')
  close.type = 'button'
  close.textContent = '×'
  close.addEventListener('click', () => { box.hidden = true })
  const tell = () => {
    text.textContent = say('page.enhance')
    close.ariaLabel = close.title = say('page.enhance.close')
  }
  tell()
  onLanguage(tell)
  box.replaceChildren(text, command, close)
  box.hidden = false
}

function makeRenderer ({ still }, light) {
  // without an alpha of its own: the soft edges of the trees would let the page shine through
  const make = more => {
    const canvas = document.createElement('canvas')
    // one pixel until the first frame (`fit`): its samples take as much memory as anything of the map
    canvas.width = canvas.height = 1
    const options = { alpha: false, antialias: true, depth: true, powerPreference: 'high-performance', preserveDrawingBuffer: !light || still, stencil: true, ...more }
    const context = canvas.getContext('webgl2', options)
    return { ...options, canvas, ...(context && { context }) }
  }
  // the graphics card of an Android telephone draws in tiles, whose samples take no memory
  const own = light && !still && !/Android/.test(navigator.userAgent) && make({ antialias: false, depth: false, stencil: false })
  const screen = own?.context ? screenOf(own.context) : null
  if (own && !screen) own.context?.getExtension('WEBGL_lose_context')?.loseContext()
  const renderer = new THREE.WebGLRenderer(screen ? { ...own, stencil: true } : make())
  const resize = () => {
    const { innerWidth: w, innerHeight: h, devicePixelRatio: ratio } = window
    renderer.setPixelRatio(light && !still ? Math.max(1, Math.min(ratio, 2, Math.sqrt(LIGHT_PIXELS / (w * h)))) : 1)
    renderer.setSize(w, h)
    screen?.fit()
  }
  renderer.fit = resize
  renderer.show = () => screen?.show()
  document.body.appendChild(renderer.domElement)
  const gl = renderer.getContext()
  lean(gl)
  // Direct3D takes what is the same all over a triangle from its first corner; to take it from the
  // last, as is the rule here, costs a step more for every triangle
  const corner = gl.getExtension('WEBGL_provoking_vertex')
  corner?.provokingVertexWEBGL(corner.FIRST_VERTEX_CONVENTION_WEBGL)
  const info = gl.getExtension('WEBGL_debug_renderer_info')
  state.renderer = info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)
  // which graphics card draws the map, for whoever wonders at its speed
  $('counters').title = state.renderer
  return renderer
}

function showLegend () {
  const legend = $('legend')
  legend.innerHTML = ''
  for (const [code, name] of Object.entries(HEIGHT_SOURCES)) {
    const row = document.createElement('div')
    const swatch = document.createElement('span')
    swatch.className = 'swatch'
    swatch.style.background = `rgb(${SOURCE_COLOURS[code].join(',')})`
    row.append(swatch, document.createTextNode(` ${code} ${hasWords(`height.${code}`) ? say(`height.${code}`) : name}`))
    legend.append(row)
  }
  legend.hidden = false
}

// What is done over a map when another language is chosen: the map itself stays as it is.
const renamed = []
const onLanguage = act => { renamed.push(act) }

// The words of what stands in index.html, and the button of the languages over a map.
function nameCorner () {
  Object.assign($('new-area'), { textContent: say('page.new_area'), title: say('page.new_area.hint') })
  if (!$('counters').textContent) $('counters').textContent = say('page.loading')
}
function offerLanguages () {
  nameCorner()
  const button = languageButton({
    changed () {
      nameCorner()
      nameBack()
      if (!$('legend').hidden) showLegend()
      for (const act of renamed) act()
    },
    failed: error => tellBriefly(toldBy(error))
  })
  if (button) $('language').replaceChildren(button)
}

// W, A, S and D fly over the map, E and Q up and down. `ground()`: the drawn ground, or null on a
// flat map. Gives what moves the camera on to the time of a frame.
function keyboardFlight (camera, controls, ground, invalidate) {
  const held = new Set()
  // Every change of the keys with its time, which may lie after that of the next frame: each frame
  // shows the camera where it is at the frame's own time.
  const changes = []
  let keys = [] // those held at the time the camera has come to
  let last = 0
  const flight = new Flight()
  // the direction the keys ask for, or null: opposite keys ask for nothing
  const wanted = () => {
    const forward = new THREE.Vector3()
    camera.getWorldDirection(forward)
    forward.y = 0
    if (forward.lengthSq() < 1e-9) forward.set(0, 0, -1)
    forward.normalize()
    const right = new THREE.Vector3(-forward.z, 0, forward.x)
    const move = new THREE.Vector3()
    if (keys.includes('w')) move.add(forward)
    if (keys.includes('s')) move.sub(forward)
    if (keys.includes('d')) move.add(right)
    if (keys.includes('a')) move.sub(right)
    if (keys.includes('e')) move.y += 1
    if (keys.includes('q')) move.y -= 1
    return move.lengthSq() < 1e-9 ? null : move.normalize().toArray()
  }
  // How far the camera, `way` further on, is from the ground it looks at; from its target where
  // it looks at none. Up and down leave the target where it is.
  const distanceAt = ([x, y, z]) => {
    const eye = [camera.position.x + x, camera.position.y + y, camera.position.z + z]
    const ray = [controls.target.x + x - eye[0], controls.target.y - eye[1], controls.target.z + z - eye[2]]
    const far = Math.hypot(...ray)
    const surface = ground()
    if (surface) return surface.distanceAlong([eye[0], -eye[2], eye[1]], [ray[0] / far, -ray[2] / far, ray[1] / far]) ?? far
    return ray[1] < 0 && eye[1] > 0 ? far * eye[1] / -ray[1] : far
  }
  const run = now => {
    const way = flight.step(now - last, wanted(), distanceAt)
    last = Math.max(last, now)
    if (!way.some(v => v)) return
    camera.position.add(new THREE.Vector3(...way))
    controls.target.add(new THREE.Vector3(way[0], 0, way[2]))
    controls.update()
  }
  const change = () => {
    changes.push([performance.now(), [...held]])
    invalidate()
  }
  window.addEventListener('keydown', e => {
    const key = e.key.toLowerCase()
    if (!['w', 'a', 's', 'd', 'e', 'q'].includes(key) || held.has(key)) return
    held.add(key)
    change()
  })
  window.addEventListener('keyup', e => {
    if (held.delete(e.key.toLowerCase())) change()
  })
  // nobody tells of a key let go of elsewhere, and a page that is not seen draws no frames
  const letGo = () => {
    if (!held.size) return
    held.clear()
    change()
  }
  window.addEventListener('blur', letGo)
  document.addEventListener('visibilitychange', () => { if (document.hidden) letGo() })
  return now => {
    while (changes.length && changes[0][0] <= now) {
      const [at, next] = changes.shift()
      run(at)
      keys = next
    }
    run(now)
    if (changes.length || flight.moving || wanted()) invalidate()
  }
}

// The bake panel (?bake=1), drawn only under `terrabake serve` and never with ?still=1.
async function bakePanel (params) {
  $('counters').hidden = true
  if (params.still) throw new Told(say('address.still_bake'))
  // the bar stands there before all else, and leads back also where the server does not answer
  $('panel').replaceChildren(topBar('bake'))
  $('panel').hidden = false
  const info = await bakeServerInfo()
  if (!info) throw new Told(say('page.no_server'))
  state.bakeServer = true
  await showPanel($('panel'), info, params, state)
  state.state = 'panel'
  root.dataset.state = 'panel'
}

// "New area here" on a shown map under the bake server: the panel with the camera's target
// as the point, in degrees through the inverse of the file's system. In the upper right corner,
// beside the languages; never drawn with ?still=1.
async function showNewArea (params, targetOf, system) {
  if (params.still) return
  const info = await bakeServerInfo()
  if (!info) return
  state.bakeServer = true
  const inverse = inverseOf(system)
  const button = $('new-area')
  button.hidden = false
  button.addEventListener('click', () => {
    const [x, y] = targetOf()
    const [lon, lat] = inverse(x, y)
    const r = v => Math.round(v * 1e7) / 1e7
    window.location.assign(window.location.pathname + panelSearch({ anchor: { lon: r(lon), lat: r(lat) } }))
  })
}

// Files dropped onto the page, wherever it stands, or chosen on it. On the page of maps they are opened there; a map
// that is open is left for them, as by the way back, and the page loaded then opens them.
let takeFiles = async files => {
  try {
    await layFor(mapOf(files))
    window.location.assign(withLanguage(window.location.pathname))
  } catch (error) {
    tellBriefly(toldBy(error))
  }
}

// What went wrong with files dropped onto a map, which stays as it is.
function tellBriefly (text) {
  $('error').textContent = text
  $('error').hidden = false
  setTimeout(() => { if (state.state !== 'failed') $('error').hidden = true }, 6000)
}

// The page of maps, which stands there until a map is opened from it or a file dropped onto it:
// { search } or { dropped }. `rest` is told the address of a card the pointer rests on.
function fromList (params, rest) {
  return new Promise(resolve => {
    let taken = false
    const leave = () => {
      taken = true
      $('maps').hidden = true
      $('error').hidden = true
      $('counters').hidden = false
      state.state = 'loading'
      state.error = null
      root.dataset.state = 'loading'
    }
    const onMap = takeFiles
    takeFiles = async files => {
      if (taken) return
      try {
        const map = mapOf(files)
        leave()
        takeFiles = onMap
        resolve({ dropped: await readMap(map) })
      } catch (error) {
        if (taken) fail(error)
        else tellBriefly(toldBy(error))
      }
    }
    const open = href => {
      if (taken) return
      takeFiles = onMap
      history.pushState(null, '', href)
      let backdrop
      const change = () => {
        leave()
        backdrop = mapBackdrop(parseParams(window.location.search))
      }
      if (document.startViewTransition && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        const moving = document.startViewTransition(change)
        moving.ready.catch(() => {}) // it may be skipped
        moving.updateCallbackDone.then(() => resolve({ backdrop }))
      } else {
        change()
        resolve({ backdrop })
      }
    }
    showMaps(params, state, { rest, open, files: files => takeFiles(files), tell: tellBriefly }).catch(fail)
  })
}

/**
 * The part of a source to draw, its files given to the threads of `pool`, and where it lies.
 * `params` and `search`, the address they are of, say how it is drawn.
 */
function openPart (source, part, { params, search, light, pool, ownSnow = null, given = {}, ground = null }) {
  const { unit, set } = source
  const treeStep = style => {
    const address = new URLSearchParams(search)
    if (style) address.set('style', style)
    else address.delete('style')
    return parseParams(address).treeStep
  }
  const origin = part.origin
  const [west, south, east, north] = part.extent
  const [ox, oy] = [origin[0] * unit, origin[1] * unit]
  const extent = [west - ox, south - oy, east - ox, north - oy]
  const { unit_m, settings } = part.header
  const task = {
    files: part.files.map(({ label, i, j, city, terrain }) => ({
      label,
      i,
      j,
      groups: city.groups.map(g => ({ layer: g.layer, length: g.length })),
      table: tableOf(city),
      header: { ...city.header, row_groups: undefined },
      terrain: terrain && { label: terrain.label, blocks: terrain.blocks.length, anchorProblem: terrain.anchorProblem }
    })),
    unit,
    origin,
    extent,
    header: { unit_m, settings },
    sizeM: set ? set.sizeM : 0,
    terrainStep: part.terrainStep,
    nodes: part.terrainStep ? (east - west) * (north - south) / part.terrainStep ** 2 : 0,
    light,
    packs: light && !part.apart,
    fitted: Boolean(given.fitted),
    // a second, simpler level where squares twice as wide fit the ground and the tiles
    far: !light && Boolean(part.terrainStep) && [east - west, north - south, ...(set ? [set.sizeM] : [])].every(m => Math.abs(m / (2 * part.terrainStep) % 1) < 1e-9),
    ownSnow,
    // into how many parts the long steps are cut: not by the threads there are, since the houses stand in the
    // order of the parts and two in one plane would show another
    workers: light ? pool.count : 8,
    params: {
      layers: params.layers,
      indoor: params.indoor,
      hide: params.hide,
      colour: params.colour,
      treeSteps: { plain: treeStep(null), model: treeStep('model') }
    }
  }
  // the bytes of the files under their names; let go of by `letFilesGo`, there again after `refill`
  const give = () => {
    part.files.forEach(({ city, terrain }, k) => {
      if (terrain && !set) terrain.buffer = source.held.terrain.buffer
      held.give({ [`city:${k}`]: city.buffer, ...(terrain && { [`terrain:${k}`]: terrain.buffer }) })
    })
  }
  part.files.forEach((file, k) => {
    // the footer as the reader gives it, thousands of small objects, is not asked for again
    file.city.metadata = null
    given[`city:${k}`] = file.city.buffer
    if (file.terrain) given[`terrain:${k}`] = file.terrain.buffer
  })
  const asked = JSON.stringify([task.params, part.terrainStep])
  if (ground?.asked === asked) Object.assign(given, ground.results)
  const held = pool.open(task, given)
  const refill = async () => {
    await source.refill(part.files)
    give()
  }
  return { ...part, refill, held, asked, far: task.far, at: { unit, origin, extent, borders: part.borders, surface: null, light, kept: new Map() }, offset: [ox, oy] }
}

/** What a look needs of a part, worked out, but for the names `skip` leaves out. Whether slopes
 * are painted on the ground, so that the outlines over it are not needed, is known once there
 * is a ground. */
async function workOut (part, wanted, urgent, { tell = null, skip = () => false } = {}) {
  const { held } = part
  const code = await codeOf(wanted.style)
  const needs = mountain => lookNeeds(held.plan, { ...wanted, mountain }).filter(name => !skip(name))
  if (held.lacks(needs(false))) await part.refill()
  if (part.terrain && !part.at.surface) {
    const first = held.want(needs(true), urgent)
    first.catch(() => {}) // told by the next
    await held.want(['surface'], urgent)
  }
  if (part.terrain) part.at.surface ??= Ground.of(held.get('surface'))
  await held.want(needs(Boolean(wanted.style === 'model' && code.isMountain(part.at.surface))), urgent, tell)
}

/** A map begun: its files opened and all that its first look needs given to the threads. It
 * needs nothing of the page, so it can begin before the map is asked for. */
async function begin (search, { params, light, pool, viewsRead, dropped = null }) {
  codeOf(params.style)?.catch?.(() => {}) // told where it is waited for
  const source = await openSource(params, dropped)
  if (source.glb) return { source }
  if (params.terrain === OWN_TERRAIN && !source.terrainFile) params.terrain = null
  const views = await viewsRead
  const { system, areaKey } = source
  // the reader refused a file without `system` and `extent_m`; vertices are used as they
  // are, only a camera given in degrees goes through the projection
  const forward = forwardOf(system)

  // the camera in metres from the system's origin: ?cam=, a named view, the area's
  // overview, or else the centre of the loaded tiles (of the file's extent)
  let cam = params.cam
  if (params.view) cam = findView(views, areaKey, params.view).cam
  // (of which a set wider than its window has a part alone)
  if (!cam && source.whole && areaKey && views[areaKey] && views[areaKey].views.overview) cam = views[areaKey].views.overview.cam
  const targetOf = c => (c.x !== undefined ? [c.x, c.y] : forward(c.lon, c.lat))

  // opened anew where it stood, a set needs the tiles there
  const place = keptPlace()
  const part = await source.choose(place ? [place[3], -place[5]] : cam && targetOf(cam), params)
  if (!part) throw new SetError(say('set.nothing_near', { file: params.file }))
  const now = openPart(source, part, { params, search, light, pool })
  workOut(now, params, 1).catch(() => {}) // told where it is waited for
  return { source, forward, cam, now }
}

// Of what only one look is drawn from the page keeps what the threads made, some thirty megabytes for a city, so that no thread has
// to be woken when the look is chosen again: a look is given copies, which go to the graphics card and
// are let go of there. The woods are only read.
const copiesOf = held => ({
  has: name => held.has(name),
  read: name => held.get(name),
  get: name => (OWN.test(name) && name !== 'natural/site' ? structuredClone(held.get(name)) : held.get(name))
})

// What is worked out from the ground of a map, and stays right for as long as the map is asked for alike.
const ON_GROUND = new RegExp(`^(surface(${FAR})?|heights|high|model/(terrain|rock|covers|crowns))$`)

/** One look on the page: its scene, its light and, once built, the map in it. */
class Look {
  constructor (style, code, renderer, pixels, shadowSize) {
    Object.assign(this, { style, code, renderer, map: null, params: null, ready: false })
    this.scene = new THREE.Scene()
    this.natural = style === 'natural' ? new code.NaturalLook(renderer, pixels) : null
    this.lighting = this.natural
      ? new code.NaturalLighting(this.scene, renderer, this.natural, shadowSize)
      : style === 'model' ? new code.ModelLighting(this.scene, renderer, shadowSize) : new CityLighting(this.scene, renderer, shadowSize)
    this.setSky = style ? () => {} : landscapeSky(this.scene)
  }

  /** The map of a preparation drawn in this look, in the place of the one before. */
  build (held, at, params, flow) {
    const { code, natural } = this
    if (natural && held.has('natural/material')) Object.assign(natural.ready, { material: held.get('natural/material') })
    const map = buildMap(copiesOf(held), at, params, { code, natural, flow, renderer: this.renderer })
    map.addFar()
    this.clear()
    this.map = map
    this.held = held
    this.params = { ...params, flow: flow?.variant ?? 0 }
    this.setSky(Boolean(at.surface) && params.relief)
    this.scene.add(map.group)
    this.lighting.attach(map, params.shadows)
  }

  clear () {
    const { map } = this
    this.ready = false
    if (!map) return
    this.lighting.detach()
    this.scene.remove(map.group)
    map.forest?.dispose()
    disposeGroup(map.group)
    // three.js would keep what it drew last of this scene, and with it all the map held
    this.renderer.renderLists.dispose()
    this.map = null
  }

  /** The simpler level of the map, once it is prepared. */
  addFar () {
    if (!this.map.addFar()) return
    this.lighting.detach()
    this.lighting.attach(this.map, this.params.shadows)
  }

  /** The map changed to what `next` asks for; `flow` the moving water of it, or null. */
  settle (next, flow) {
    const { map, lighting, natural, params: was } = this
    this.params = { ...next, flow: flow?.variant ?? 0 }
    if (next.relief !== was.relief) {
      this.setSky(Boolean(map.group.userData.relief) && next.relief)
      if (!this.style) map.group.userData.relief?.enable(next.relief)
    }
    Object.assign(map.detail, { relief: next.relief, water: next.water })
    if (this.params.flow !== was.flow) map.setFlow(flow)
    if (next.markings !== was.markings) map.setMarkings?.(next.markings)
    for (const key of ['relief', 'water']) {
      if (next[key] !== was[key]) map.group.traverse(mesh => { if (mesh.material?.userData.effect === key) mesh.material.setDetail(next[key]) })
    }
    if (next.snow !== was.snow) {
      if (natural) natural.snow.value = next.snow ?? natural.line
      map.model?.setSnow(next.snow)
    }
    const hide = next.hide.join() !== was.hide.join()
    if (map.segments && hide) map.segments.switchOff(new Set(next.hide))
    if (map.segments && next.tunnels !== was.tunnels) map.segments.setTunnels(next.tunnels)
    const trees = map.setTrees && next.trees !== was.trees
    if (trees) {
      lighting.detach()
      map.setTrees(next.trees)
    }
    if (trees || next.shadows !== was.shadows) lighting.attach(map, next.shadows)
    else if (hide || next.tunnels !== was.tunnels) lighting.invalidate()
  }
}

async function main () {
  let params = parseParams(window.location.search)
  if (params.bake) {
    await words
    return bakePanel(params)
  }
  takeDrops(files => takeFiles(files))
  const light = params.light ?? byTouch()
  let level = false // the map came without a terrain file of its own
  const read = search => {
    const given = parseParams(search)
    const asked = { ...given, light, window: windowOf(search, given.window, light) }
    return level && asked.terrain === OWN_TERRAIN ? { ...asked, terrain: null } : asked
  }
  params = read(window.location.search)
  let loading = params.file ? mapBackdrop(params) : null
  // (two at leisure: they take the pages the first ones left, which lie there for some seconds in any case)
  const threads = light ? { count: Math.min(lightThreads(), workerCount()), leisure: 2 } : {}
  let pool = params.file ? new Pool(threads) : null
  const viewsRead = loadViews()
  viewsRead.catch(() => {})
  // The map does not wait for the words: `terrabake serve` answers one request after another, and sends
  // nothing more while the file of the map, asked for by index.html, is not read.
  const named = words.then(() => {
    if (loading) {
      loading.words()
      if (!params.still) nameBack()
      offerLanguages()
    }
  })
  let dropped = null
  let ahead = null // a map begun before it is asked for: { href, begun, end () }
  if (!params.file) {
    const rest = href => {
      if (ahead?.href === href || navigator.connection?.saveData) return
      ahead?.end()
      pool ??= new Pool(threads)
      const { search } = new URL(href)
      const begun = begin(search, { params: read(search), light, pool, viewsRead })
      begun.catch(() => {}) // told if the map is opened
      const end = () => {
        clearTimeout(timer)
        ahead = null
        begun.then(({ now }) => now.held.close()).catch(() => {})
      }
      // nobody came: its memory and the threads are let go
      const timer = setTimeout(() => {
        end()
        pool.close()
        pool = null
      }, AHEAD_MS)
      ahead = { href, begun, end, keep: () => clearTimeout(timer) }
    }
    await named
    const laid = await waiting()
    const chosen = laid ? { dropped: await readMap(laid) } : await fromList(params, rest)
    dropped = chosen.dropped
    if (dropped) {
      // told in the address, but for the file itself, which has none: loaded anew, the page shows the list
      const url = new URL(window.location.href)
      if (!params.style && rememberedLook()) url.searchParams.set('style', rememberedLook())
      if (dropped.terrain) url.searchParams.set('terrain', '1')
      else url.searchParams.delete('terrain')
      history.replaceState(history.state, '', url)
    }
    params = read(window.location.search)
    loading = chosen.backdrop || mapBackdrop(params, dropped?.name)
    offerLanguages() // the page of maps had a button of its own
  }
  ahead?.keep()
  if (ahead && ahead.href !== window.location.href) ahead.end()
  pool ??= new Pool(threads)
  const [{ source, forward, cam, now: first }] = await Promise.all([ahead?.begun ?? begin(window.location.search, { params, light, pool, viewsRead, dropped }), named])
  state.file = source.name
  state.enhanced = source.set ? source.set.enhanced : Boolean(source.header && isEnhanced(source.header)) // whether its data are enhanced
  const hashed = sha256(source.bytes).then(hash => { state.sha256 = hash })
  if (source.glb) {
    pool.close()
    const { showGlb } = await import('./glb.js')
    // the city file's page with the camera where it stands here
    const carryPlace = (address, place) => sessionStorage.setItem(PLACE, JSON.stringify({ address, place }))
    return showGlb(source, { carryPlace, params, light, views: await viewsRead, state, root, loading, hashed, makeRenderer, keyboardFlight, onLanguage })
  }
  level = !source.terrainFile
  if (level && params.terrain === OWN_TERRAIN) params.terrain = null
  const { unit, system, set } = source

  // the address of a look: what it says of the tools holds in every look
  const styled = style => {
    const search = new URLSearchParams(window.location.search)
    if (style) search.set('style', style)
    else search.delete('style')
    return { ...read(search), hide: params.hide, tunnels: params.tunnels }
  }

  const open = (part, more = {}) => openPart(source, part, { params, search: window.location.search, light, pool, ...more })

  // of a look that is there already only what may still be added to it
  const prepared = (part, wanted, urgent, tell = null) => {
    if (!wanted.levels && part.at.kept.has('city/ground' + FAR)) wanted = { ...wanted, levels: ['', FAR] }
    const old = looks.get(wanted.style)
    const there = old?.map && old.held === part.held
    return workOut(part, wanted, urgent, {
      tell,
      skip: name => (there && !/^flow|(markings|tunnels)$/.test(name) && !name.endsWith(FAR)) ||
        // what another look draws alike is on the graphics card, and so are the pictures of a look
        part.at.kept.has(name === 'relief' ? RELIEF : name) || (looks.has('natural') && /^natural\/(noise|canopy|leaves|material)$/.test(name))
    })
  }

  const renderer = makeRenderer(params, light)
  const camera = new THREE.PerspectiveCamera(45, window.innerWidth / window.innerHeight, 1, 100000)
  const looks = new Map()
  const flows = new Map()
  let shown = null // the look that is drawn
  let fogSeen = fogOf(params.fog, 0) // the fog of the last frame, and who tells it
  let tellFog = () => {}
  let gone = false
  let clock = null

  const flowOf = async (held, variant) => {
    if (!variant) return null
    if (!flows.has(variant)) flows.set(variant, new (await import('./water-flow.js')).WaterFlow(variant, held.get('flow/pattern')))
    return flows.get(variant)
  }

  // A look with the map of `part` in it, as `next` asks; drawn before, it is only changed.
  // Null when the page wants something else by the time it is there (`valid`).
  const lookOf = (style, code, held) => {
    if (!looks.has(style)) looks.set(style, new Look(style, code, renderer, style === 'natural' ? { light, noise: held.get('natural/noise'), canopy: held.get('natural/canopy'), leaves: held.get('natural/leaves') } : null, light ? 2048 : 4096))
    return looks.get(style)
  }

  // The shaders of a look are built with a map of nearly nothing: of the first look while its map
  // is still being worked out, of the others once it is shown. The little map is kept, and with it
  // the shaders, so that no change of the look waits for them.
  const trials = new Map() // style -> { leave () }
  const tryOut = async (part, next, urgent) => {
    if (trials.has(next.style)) return
    const { held } = part
    const code = await codeOf(next.style)
    shadersAhead({ code, renderer }, next)
    const early = [part.terrain && 'surface', ...(next.style === 'natural' ? ['natural/noise', 'natural/canopy', 'natural/leaves', 'natural/material'] : []), ...(next.flow ? ['flow/pattern'] : [])].filter(Boolean)
    // The page will stand still for these shaders: by then the threads are to have the longest ways to the picture in hand, and
    // what they read is to be there of as many steps as may be: the layers, and all that the cuts of the roads wait for. That is the ground, for which
    // these shaders wait too, and how wide the streets are.
    if (!shown) held.hasten(name => name.startsWith('layer:') || name === 'fitted/cuts', urgent + 1)
    await held.want(early, urgent)
    const flow = await flowOf(held, next.flow)
    if (gone || trials.has(next.style) || looks.get(next.style)?.map) return
    const look = lookOf(next.style, code, held)
    if (look.natural) look.natural.ready.material = held.get('natural/material')
    if (!shown) pool.feed(STILL_MS)
    const { map } = rehearse(part.terrain ? held.get('surface') : null, next, { code, natural: look.natural, renderer }, flow, light)
    look.scene.add(map.group)
    look.lighting.tryOut(true)
    look.lighting.attach(map, next.shadows)
    let left = false
    trials.set(next.style, {
      leave () {
        if (left) return
        left = true
        look.lighting.detach()
        look.lighting.tryOut(false)
        dropMaps(renderer)
        look.scene.remove(map.group)
      }
    })
    // The first look's while the threads still work: one shader after another, so that the page can give them
    // their steps in between; all at once held it for some hundred milliseconds, and most of them stood idle.
    if (!shown) {
      const meshes = []
      look.scene.traverse(mesh => { if (mesh.material) meshes.push(mesh) })
      for (const mesh of meshes) {
        await breath()
        if (left || gone) return
        renderer.compile(mesh, camera, look.scene)
      }
    }
    const built = renderer.compileAsync(look.scene, camera)
    if (shown) shown.lighting.resume()
    await built
    if (left || gone) return
    // and those of the shadows, which are built only when they are drawn; by a camera of its own
    const eye = camera.clone()
    eye.position.set(20, 30, 20)
    eye.lookAt(20, 0, -20)
    const draw = () => {
      look.lighting.resume()
      look.lighting.update(new THREE.Vector3(20, 0, -20), 50, true, eye)
      renderer.setScissor(0, 0, 1, 1)
      renderer.setScissorTest(true)
      renderer.render(look.scene, eye)
      renderer.setScissorTest(false)
    }
    if (shown) draw()
    else {
      // the page stands still until the driver has built what is drawn: of the first look, whose map the threads
      // still work at, one mesh after another, so that they are given their steps in between
      const meshes = []
      look.scene.traverse(mesh => { if (mesh.isMesh && mesh.visible) meshes.push(mesh) })
      for (const one of meshes) {
        await breath()
        if (left || gone) return
        pool.feed(STILL_MS)
        const above = new Set([one])
        one.traverseAncestors(object => above.add(object))
        for (const mesh of meshes) mesh.visible = above.has(mesh)
        look.lighting.invalidate()
        draw()
        for (const mesh of meshes) mesh.visible = true
      }
    }
    trials.get(next.style).leave()
    if (shown) {
      shown.lighting.resume()
      invalidate()
    }
  }

  // `leave`: lets the map before go, called when this one is ready to be put together
  const makeLook = async (part, next, urgent, { valid = () => true, tell = null, leave = null } = {}) => {
    const { held, at } = part
    const code = await codeOf(next.style)
    await prepared(part, next, urgent, tell)
    // the threads are let go of before the map is put together: both at once is too much
    if (!shown) await whole
    pool.rest()
    const flow = await flowOf(held, next.flow)
    if (!valid()) return null
    const look = lookOf(next.style, code, held)
    trials.get(next.style)?.leave()
    if (!look.map || look.held !== held) {
      const gl = renderer.getContext()
      // The look before goes first, not to stand beside this one: its picture stays on the canvas, and
      // nothing is drawn before this one is there.
      if (shown && shown !== look && shown.held === held) {
        shown.clear()
        gl.finish()
        gl.flush()
      }
      if (leave) {
        leave()
        gl.finish()
        gl.flush()
      }
      look.build(held, at, next, flow)
      // what the pictures of the map were drawn over goes before the shadow maps are made
      if (shown) gl.finish()
      gl.flush()
    } else look.settle(next, flow)
    if (shown && shown !== look) shown.lighting.resume()
    return look
  }

  // The card gives nothing back before it is told that there is no more to come, and what it still
  // reads only the next time.
  const giveBack = () => {
    const gl = renderer.getContext()
    gl.flush()
    setTimeout(() => { if (!gone) gl.flush() }, 200)
  }

  // Once the card has done all it was told; the page goes on in the meantime.
  const cardDone = async () => {
    const gl = renderer.getContext()
    const told = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0)
    gl.flush()
    while (gl.clientWaitSync(told, 0, 0) === gl.TIMEOUT_EXPIRED) await new Promise(resolve => setTimeout(resolve, 1))
    gl.deleteSync(told)
    gl.flush()
  }

  let now = first
  // what all looks draw alike goes to the graphics card as it comes, and leaves the page
  const toCard = ({ held, at }) => {
    held.taker = name => keep(held, at.kept, name, renderer)
    held.offer()
  }
  toCard(now)
  // every layer is read, so that damage anywhere in the file is told
  const whole = now.held.want([...now.held.plan.steps.keys()].filter(name => name.startsWith('layer:')), 0.5)
  whole.catch(() => {})
  // what the shaders need comes before all else: the driver builds them while the threads still work, and
  // the first frame waits for whichever of the two is there last
  tryOut(now, params, 3).catch(() => {}) // the map is built without it
  shown = await makeLook(now, params, 2, { tell: share => loading.progress(share, say('page.building')) })
  if (now.terrain) source.matched = params.terrain // the terrain that is known to belong to the city file
  // what stands on the graphics card is let go of here, and what another look reads stays
  const release = part => part.held.release(name => stays(name, drawn => part.at.kept.has(drawn)))
  const others = [...Object.keys(STYLES), null]
  release(now)
  // every shader is given to the driver before the first is waited for: it builds them side by side
  renderer.compile(shown.scene, camera)

  const record = () => {
    const { map } = shown
    const { origin, extent } = now
    state.origin = origin
    // the ground plane's rectangle in metres from the system's origin
    state.extent = extent
    state.tiles = set ? { loaded: now.chosen.map(t => [t.i, t.j]), whole: source.whole, window: params.window, origin } : null
    state.credit = now.credit
    if (now.terrain) state.terrain = now.terrain
    else delete state.terrain
    for (const [key, value] of [['segments', map.segments?.counts], ['markings', map.markings], ['trees', map.trees], ['walls', map.walls], ['infrastructure', map.infrastructure]]) {
      if (value !== null && value !== undefined) state[key] = value
      else delete state[key]
    }
    state.style = shown.style
    state.times = now.held.times
  }
  record()
  if (params.colour === 'height-source') showLegend()

  const [ox, oy] = now.offset
  const groundAt = () => (now.at.surface ? (x, y) => now.at.surface.heightAt(x, y) : null)
  let pose
  if (cam) {
    pose = cameraPose(sceneCamera(cam, forward, [ox, oy]), forward, groundAt())
  } else {
    const [west, south, east, north] = now.at.extent
    pose = cameraPose({ x: (west + east) / 2, y: (south + north) / 2, distance: 1.4 * Math.hypot(east - west, north - south), heading: 315, tilt: 45 }, forward, groundAt())
  }
  camera.position.set(...pose.position)
  const controls = new MapControls(camera, renderer.domElement)
  controls.enableDamping = false
  controls.target.set(...pose.target)
  controls.maxPolarAngle = Math.PI / 2 - 0.02
  controls.update()
  const place = takePlace()
  if (place) {
    camera.position.set(place[0] - ox, place[1], place[2] + oy)
    controls.target.set(place[3] - ox, place[4], place[5] + oy)
    controls.update()
  }
  // where the camera stands, for the page loaded again
  const keepPlace = () => {
    const [x, y] = now.offset
    const { position: p, target: t } = { position: camera.position, target: controls.target }
    sessionStorage.setItem(PLACE, JSON.stringify({ address: window.location.href, place: [p.x + x, p.y, p.z - y, t.x + x, t.y, t.z - y] }))
  }
  // The wheel moves the camera in steps; they are made one motion, a frame at a time, in the
  // place of the controls' own answer to it.
  const glide = new Glide()
  renderer.domElement.addEventListener('wheel', event => {
    event.preventDefault()
    event.stopImmediatePropagation()
    motion.stop()
    glide.add(wheelStep(event), camera.position.distanceTo(controls.target))
    invalidate()
  }, { capture: true, passive: false })
  const slide = ms => {
    if (!glide.moving) return
    camera.position.sub(controls.target).multiplyScalar(glide.step(ms)).add(controls.target)
    controls.update()
    moved = performance.now()
    invalidate()
  }
  // the camera's target in metres from the system's origin
  const targetNow = () => [controls.target.x + now.offset[0], -controls.target.z + now.offset[1]]

  // Only active navigation and explicitly requested motion need more frames.
  let pending = false
  let moved = performance.now()
  function invalidate () {
    if (pending || gone) return
    pending = true
    requestAnimationFrame(frame)
  }
  const fly = keyboardFlight(camera, controls, () => now.at.surface, invalidate)
  controls.addEventListener('change', () => {
    moved = performance.now()
    invalidate()
  })
  const motion = new ViewMotion(shown.scene, camera, controls, invalidate, disposeGroup, renderer.extensions.has('WEBGL_multi_draw'))
  showBack(params, motion)

  // the moving water keeps its time from look to look; only the shown one's runs
  const runClock = async () => {
    const flow = flows.get(shown.params.flow) || null
    if (clock?.flow === flow) return
    clock?.stop()
    if (clock && flow) flow.setTime(clock.flow.time)
    clock = null
    if (flow) {
      const { FRAME_MS, runWater } = await import('./water-flow.js')
      if (flows.get(shown.params.flow) === flow && !clock) clock = { flow, ...runWater(flow, invalidate, { still: params.still, ...(light && { every: 2 * FRAME_MS }) }) }
    }
  }
  await runClock()

  // Another part of the source, or the same with or without its terrain, in the shown look:
  // the picture before stays until the new one is built.
  let busy = false
  let coming = null // what is being worked out for it
  const giveUp = () => {
    if (!coming) return
    coming.held.close()
    disposeKept(coming.at.kept)
    coming = null
  }
  // What a file is that was baked anew while its map stood open: the map is opened anew as well, where it
  // stands; a dropped one has no address, so it is told.
  const failed = error => {
    if (!(error instanceof ChangedError) || error.dropped) return fail(error)
    keepPlace()
    window.location.reload()
  }
  // All that is drawn is worked out: the files' bytes go, until something more is asked of them.
  const letFilesGo = part => {
    // (the tiles of an assembly that was stopped may still be worked out)
    if (![...pool.maps.values()].every(map => map.idle) || !source.letGo(part.files)) return
    for (const { terrain } of part.files) if (terrain) terrain.buffer = null
    part.held.release(name => !/^(city|terrain):\d+$/.test(name))
  }

  const redraw = async (target, next) => {
    busy = true
    const turn = ++turns
    giveUp()
    const waiting = setTimeout(() => $('controls').setAttribute('aria-busy', 'true'), 150)
    // Moving on, drawn light: the map before stands beside all that is worked out for the next one, and can be looked at meanwhile, so
    // that takes one thread less and a little longer.
    const on = light && set && Boolean(next.terrain) === Boolean(now.terrain)
    pool.limit = on ? MOVING_THREADS : Infinity
    try {
      // the threads read their code while the files are read
      pool.start()
      // (of a set that moves on the tiles in both windows alone are wanted again: `choose`)
      if (!set) await source.refill()
      const chosen = await source.choose(target, next, Boolean(next.terrain) === Boolean(now.terrain))
      if (turn !== turns) return
      if (!chosen) {
        // beyond the last tiles the map stays as it is, and is asked for again farther on, not in every frame
        windowAt &&= targetNow()
        pool.rest()
        return
      }
      const before = now
      // the snow and the fog follow the hand, whatever is under way
      params = next = { ...next, snow: params.snow, fog: params.fog }
      const ownSnow = before.held.has('surface') ? before.held.get('surface').ownSnow : null
      // Of the same files what does not lie on a ground is worked out already: the layers, and the roads as wide as
      // there is room. Not where this terrain was never drawn: the roads are what it is checked by.
      const same = !set && (!chosen.terrain || source.matched === next.terrain)
      const given = same ? before.held.shared(name => /^layer:|^fitted$/.test(name)) : {}
      // And the ground itself with what is worked out from it alone, two or three megabytes, waits for its return
      // while the map is flat; for the same map only, with the same roads off.
      if (before.terrain) source.ground = set ? null : { asked: before.asked, results: before.held.shared(name => ON_GROUND.test(name)) }
      const after = open(chosen, { ownSnow, given, ground: same && chosen.terrain ? source.ground : null })
      if (after.terrain) source.ground = null
      coming = after
      toCard(after)
      const style = next.style
      const old = looks.get(style)
      // the camera moves by the change of origin, so that the picture stays where it was, and
      // with the ground under its target
      const heightOf = (p, x, y) => (p.at.surface ? p.at.surface.heightAt(x, y) : 0)
      // its last picture stays on the canvas while the next map is put together
      const leave = on && (() => {
        for (const other of looks.values()) other.clear()
        disposeKept(before.at.kept)
      })
      const look = await makeLook(after, next, 2, { valid: () => turn === turns, leave })
      if (!look) return
      coming = null
      const [dx, dy] = [before.offset[0] - after.offset[0], before.offset[1] - after.offset[1]]
      const { x, z } = controls.target
      const rise = Boolean(before.terrain) === Boolean(after.terrain) ? 0 : heightOf(after, x + dx, dy - z) - heightOf(before, x, -z)
      for (const point of [camera.position, controls.target]) point.set(point.x + dx, point.y + rise, point.z - dy)
      controls.update()
      now = after
      if (after.terrain) source.matched = next.terrain
      // by where the tiles were chosen: the camera may have gone on meanwhile
      windowAt = set && !source.whole ? target : null
      for (const other of looks.values()) if (other !== look) other.clear()
      before.held.close()
      disposeKept(before.at.kept)
      if (old !== shown || look !== shown) shown = look
      if (params.snow !== next.snow) shown.settle(params, flows.get(shown.params.flow) || null)
      present()
    } catch (error) {
      if (turn === turns) failed(error)
    } finally {
      clearTimeout(waiting)
      if (turn === turns) {
        pool.limit = Infinity
        busy = false
        $('controls').removeAttribute('aria-busy')
      }
    }
  }

  // The look on the page and all that the page says of it.
  const present = () => {
    motion.scene = shown.scene
    // one look at a time: the one before goes as soon as this one is there
    for (const look of looks.values()) if (look !== shown) look.clear()
    release(now)
    giveBack()
    shown.lighting.resume()
    record()
    syncControls()
    runClock().catch(fail)
    invalidate()
    makeReady()
  }

  // The page as another address or setting asks: at once where the look is ready.
  let turns = 0
  let choosing = 0 // the turn in which a look is being made; nothing is made ahead or let go of beside it
  const veil = lookVeil()
  const change = async (own, search = {}) => {
    motion.stop()
    const url = new URL(window.location.href)
    for (const [key, value] of Object.entries(search)) value === null ? url.searchParams.delete(key) : url.searchParams.set(key, value)
    history.replaceState(history.state, '', url)
    const next = { ...read(url.search), hide: params.hide, tunnels: params.tunnels, ...own }
    // beside what is drawn, not beside what was asked for last and may still be under way
    if (Boolean(next.terrain) !== Boolean(now.terrain)) {
      veil.hide()
      return redraw(targetNow(), next)
    }
    const turn = ++turns
    busy = false
    pool.limit = Infinity
    choosing = turn
    giveUp()
    params = next
    // another look takes a moment: the map goes out of focus until it is there
    const other = next.style !== shown.style
    if (other) veil.show(lookName(next.style))
    const waiting = other ? null : setTimeout(() => $('controls').setAttribute('aria-busy', 'true'), 150)
    try {
      const look = await makeLook(now, next, 2, { valid: () => turn === turns, tell: other ? share => veil.progress(share) : null })
      if (!look) return
      shown = look
      present()
    } catch (error) {
      if (turn === turns) failed(error)
    } finally {
      clearTimeout(waiting)
      if (turn === choosing) choosing = 0
      if (turn === turns) {
        $('controls').removeAttribute('aria-busy')
        // once the new look has been drawn
        requestAnimationFrame(() => requestAnimationFrame(() => { if (turn === turns) veil.hide() }))
      }
    }
  }

  // What is made while nothing else is asked for: the simpler level of the shown look, and the
  // shaders of the others. Nothing else of a look that is not shown is held.
  let making = false
  // the threads and their memory are let go until something is asked for again
  const restThreads = () => pool.rest()
  const quiet = () => new Promise(resolve => {
    const wait = () => {
      if (!motion.mode && !busy && !choosing && !document.hidden && performance.now() - moved > 400) requestIdleCallback(resolve, { timeout: 500 })
      else setTimeout(wait, 200)
    }
    wait()
  })
  const makeReady = async () => {
    if (making || params.still) return
    making = true
    const part = now
    const look = shown
    const turn = turns
    const valid = () => part === now && shown === look && turn === turns && !gone
    try {
      if (part.far && !look.map.hasFar) {
        await prepared(part, { ...look.params, levels: ['', FAR] }, 0)
        await quiet()
        if (valid()) {
          look.addFar()
          release(now)
          await warm(look, valid)
        }
      }
      // What the other looks are drawn from, by threads which end before anything else is made: a change of
      // the look is then a matter of the page and the graphics card alone. Drawn light, the largest of what they
      // read is pressed by them first and laid aside: after them only the ground switched on or off, the markings and
      // the tunnels ask for it.
      if (light) {
        const laid = part.held.layAside(LAID)
        await Promise.all([laid, ...others.filter(style => style !== shown.style).map(style => prepared(part, styled(style), 0))])
      }
      for (const style of others) {
        if (style !== shown.style && valid()) await prepared(part, styled(style), 0)
      }
      // the files' bytes go with the threads
      if (restThreads()) {
        await quiet()
        if (valid()) letFilesGo(part)
      }
      for (const style of others) {
        if (trials.has(style)) continue
        await quiet()
        if (!valid()) break
        await tryOut(part, styled(style), 0)
        if (valid()) keepOwn(part.held, part.at, style, await codeOf(style), renderer)
      }
      // the kerbs and the shore of the model look, which are drawn once for a map
      if (others.includes('model')) {
        const code = await codeOf('model')
        await quiet()
        if (valid() && await edgesAhead(part.held, part.at, styled('model'), { code, renderer, cardDone })) {
          shown.lighting.resume()
          if (valid()) release(part)
        }
        await quiet()
        if (valid() && deepAhead(part.at, renderer)) shown.lighting.resume()
      }
      state.ready = [...trials.keys()].map(style => style || 'plain')
      giveBack()
      await quiet()
      if (valid() && restThreads()) letFilesGo(part)
    } catch (error) {
      if (gone || part !== now) return // closed for another map
      if (now.held.error) console.warn(error)
      else throw error
    } finally {
      making = false
      restThreads()
      if (!gone && !valid()) makeReady()
    }
  }

  // Draws a hidden look into one pixel of the canvas, a few meshes more each time, and the
  // shown one over it.
  const unseen = act => {
    renderer.setScissor(0, 0, 1, 1)
    renderer.setScissorTest(true)
    act()
    renderer.setScissorTest(false)
  }
  const warm = async (look, valid) => {
    look.lighting.resume()
    const compiled = renderer.compileAsync(look.scene, camera)
    shown.lighting.resume()
    await compiled
    const meshes = []
    look.scene.traverse(mesh => { if (mesh.isMesh && (mesh.visible || mesh.userData.far)) meshes.push(mesh) })
    const bytes = mesh => Object.values(mesh.geometry.attributes).reduce((n, a) => n + (a.array?.byteLength ?? 0), mesh.geometry.index?.array?.byteLength ?? 0)
    for (let k = 0; k < meshes.length;) {
      await quiet()
      if (gone || !valid() || look.map === null) return
      let size = 0
      const some = new Set()
      while (k < meshes.length && (!size || size + bytes(meshes[k]) <= WARM_BYTES)) {
        size += bytes(meshes[k])
        some.add(meshes[k++])
      }
      const was = meshes.map(mesh => mesh.visible)
      for (const mesh of meshes) mesh.visible = some.has(mesh)
      unseen(() => draw(look, false))
      meshes.forEach((mesh, k) => { mesh.visible = was[k] })
      // the shadow maps were drawn of these few meshes
      look.lighting.invalidate()
      shown.lighting.resume()
      draw(shown)
    }
    look.ready = true
  }

  // The snow follows the hand: the line is moved in the picture at once, and the address told
  // when the hand lets go (a browser refuses to be told at every step).
  const moveSnow = (value, done) => {
    motion.stop()
    params = { ...params, snow: value }
    shown.settle(params, flows.get(shown.params.flow) || null)
    invalidate()
    if (!done) return
    const url = new URL(window.location.href)
    if (value === null) url.searchParams.delete('snow')
    else url.searchParams.set('snow', value)
    history.replaceState(history.state, '', url)
  }

  // So does the fog, which the next frame draws.
  const moveFog = (value, done) => {
    motion.stop()
    params = { ...params, fog: value }
    invalidate()
    if (!done) return
    const url = new URL(window.location.href)
    if (value === FULL) url.searchParams.delete('fog')
    else url.searchParams.set('fog', value)
    history.replaceState(history.state, '', url)
  }

  // A look is begun when the pointer comes to its button, before it is asked for. Not asked for, it
  // is let go of again.
  let begun = 0
  const beginLook = async style => {
    if (busy || style === shown.style) return
    const [part, turn] = [now, turns]
    const mine = ++begun
    await prepared(part, styled(style), 1).catch(() => {}) // told if it is asked for
    const leave = () => {
      if (gone || part !== now || turn !== turns || mine !== begun) return
      if (making) setTimeout(leave, 1000)
      else {
        release(part)
        restThreads()
      }
    }
    setTimeout(leave, 5000)
  }

  // the bar over the map, made of what this map has
  const controls3d = params.still
    ? null
    : new Controls($('controls'), {
      near: beginLook,
      look (style) {
        rememberLook(style)
        change({}, { style })
      },
      tool (key, on) {
        // a GLB lies on the terrain in it unless told otherwise
        const own = key === 'terrain' ? Boolean(params.file && source.terrainFile) : key === 'markings' ? false : toolDefault(params.style, key)
        change({}, { [key]: on === own ? null : on ? '1' : '0' })
      },
      flow: variant => change({}, { flow: variant }),
      snow: moveSnow,
      fog: moveFog,
      hide: hide => change({ hide }),
      tunnels: tunnels => change({ tunnels }),
      fly: () => motion.fly(now.at.extent),
      assemble: () => assemble()
    })
  let terrainThere = Boolean(params.terrain)
  function syncControls () {
    if (!controls3d) return
    const { map, style } = shown
    const { held, at } = now
    const heights = at.surface?.h ?? null
    const waterLines = layerDrawn(params.layers, 'water_lines') && held.has('layer:water_lines') ? held.get('layer:water_lines') : null
    controls3d.update({
      look: style,
      offer: offers({
        style,
        heights,
        terrain: terrainThere,
        trees: Boolean(map.hasTrees),
        solids: map.solids.length > 0,
        water: map.group.children.some(m => m.material?.userData.effect === 'water'),
        lines: waterLines?.kind,
        classes: map.segments?.classes,
        tunnels: map.segments?.counts.tunnels,
        tiles: now.chosen?.length
      }),
      on: { terrain: Boolean(now.terrain), relief: params.relief, trees: params.trees, shadows: params.shadows, water: params.water, markings: params.markings },
      flow: params.flow,
      snow: heights && { value: params.snow, line: held.get('surface').ownSnow, heights },
      fog: params.fog,
      hide: params.hide,
      tunnels: params.tunnels
    })
    tellFog = () => controls3d.see(fogSeen)
    tellFog()
  }
  syncControls()
  onLanguage(() => {
    motion.stop() // it writes on its button
    const reopen = controls3d.rename()
    syncControls()
    reopen()
    nameCounters()
  })
  if (controls3d && !terrainThere) {
    source.hasTerrain(params).then(there => {
      terrainThere = there
      syncControls()
    }).catch(() => {}) // not offered
  }

  // The tiles of the set come together: each a small map of its own, worked out first.
  const assemble = () => {
    if (busy || now.at.surface || !now.chosen) return
    const { map, code, natural, params: drawn } = shown
    // the trees of a look stand on the whole map
    const wanted = { ...drawn, trees: drawn.trees && !drawn.style, part: true }
    let parts = []
    const close = () => {
      for (const tile of parts) tile.held.close()
      parts = []
    }
    let wait = null
    if (!motion.mode) {
      const { chosen, files, header, origin } = now
      // the bytes of the tiles may have gone
      wait = source.refill(files).then(() => {
        parts = chosen.map((tile, k) => open({ files: [files[k]], header, origin, extent: source.extentOf([tile]), borders: [], chosen: null, terrain: null, apart: true }))
        return Promise.all(parts.map(tile => tile.held.want(lookNeeds(tile.held.plan, wanted), 2)))
      })
      wait.catch(error => { if (motion.assembling || error instanceof ChangedError) failed(error) })
    }
    const make = k => {
      const { held, at } = parts[k]
      const { group } = buildMap(held, { ...at, kept: null, part: true }, wanted, { code, natural, renderer }, map.site || map.model ? map : null)
      held.close()
      return group
    }
    motion.assemble(map.group, now.chosen, now.at.extent, set.sizeM, make, wait)
    // stopped, or begun once more, before they were there
    wait?.finally(() => { if (!motion.assembling || motion.makePart !== make) close() }).catch(() => {})
    wait?.finally(() => { if (!making && !busy && pool.rest()) letFilesGo(now) }).catch(() => {})
  }

  if (!params.still) {
    controls.addEventListener('start', () => motion.stop())
    window.addEventListener('keydown', event => {
      if (['w', 'a', 's', 'd', 'q', 'e'].includes(event.key.toLowerCase())) motion.stop()
    })
  }
  // the page keeps no copy of what was on the graphics card: the map is loaded again, seen from
  // the same place
  renderer.domElement.addEventListener('webglcontextlost', () => { if (!gone) keepPlace() })
  renderer.domElement.addEventListener('webglcontextrestored', () => { if (!gone) window.location.reload() })
  document.addEventListener('visibilitychange', () => { if (!document.hidden) invalidate() })
  // A page that is left may be kept by the browser to come back to. This one is not worth its
  // memory there: it lets all go, and is loaded again if it is come back to.
  window.addEventListener('pagehide', () => {
    gone = true
    turns++
    clock?.stop()
    pool.close()
    for (const look of looks.values()) look.clear()
    looks.clear()
    renderer.dispose()
    renderer.forceContextLoss()
  })
  window.addEventListener('pageshow', event => { if (event.persisted) window.location.reload() })
  window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight
    camera.updateProjectionMatrix()
    renderer.fit()
    invalidate()
  })

  // `level`: whether the level of detail follows the camera
  function draw ({ map, lighting, scene }, level = true) {
    const distance = camera.position.distanceTo(controls.target)
    const { x, y, z } = camera.position
    const fog = fogOf(params.fog, distance, y - (now.at.surface?.heightAt(x, -z) ?? 0))
    lighting.setFog(fog)
    fogSeen = fog
    lighting.update(controls.target, distance, map.group.visible, camera)
    // as far out as the nearest thing allows: what lies far away is then told apart
    const corner = Math.tan(camera.fov * Math.PI / 360) * Math.hypot(1, camera.aspect)
    camera.near = map.group.visible && map.skyline ? nearPlane(map.skyline, camera.position, distance, corner) : Math.max(1, distance / 1000)
    camera.far = farPlane(fog, distance)
    camera.updateProjectionMatrix()
    // as if a pixel were next to nothing: then nothing is drawn otherwise for being far away
    const focal = params.asis ? 1e9 : focalOf(renderer.domElement.height, camera.fov)
    if (level) {
      // on a screen with more than one pixel to a unit an error of one and a half is as hard to see
      map.setLevel(camera.position, focal / (renderer.getPixelRatio() > 1.4 ? 1.5 : 1))
      for (const receiver of lighting.receivers) receiver.visible = receiver.userData.of.visible
    }
    const shadowVolume = lighting.refreshFrustum()
    const seen = selectView(map, camera, shadowVolume, distance)
    if (seen) map.forest?.select(camera, seen, shadowVolume, distance)
    if (seen) map.field?.select(camera, seen, shadowVolume)
    SCREEN.value.set(renderer.domElement.width / 2, renderer.domElement.height / 2).multiplyScalar(params.asis ? 1e6 : 1)
    PIXEL.value = 1 / focal
    renderer.render(scene, camera)
    renderer.show()
    if (lighting.due) invalidate()
  }

  // a set wider than the window: the tiles around the target loaded again when it has moved
  // more than a quarter of the window
  let windowAt = set && !source.whole ? targetNow() : null
  const rate = new FrameRate()
  let lastFrame = 0
  let goesOn = false // the last frame asked for another
  let toldAt = 0
  let resting = null
  const counters = $('counters')
  function nameCounters () {
    $('counters').title = `${say('counters.hint')}\n${state.renderer}`
    if (state.counters.drawCalls !== undefined) tell()
  }
  nameCounters()
  function frame (time) {
    pending = false
    if (gone || !shown.map) return
    // from frame to frame, the drawing included: else the wheel moves the slower the longer a frame takes
    const since = goesOn ? time - lastFrame : 1000 / 60
    lastFrame = time
    fly(time)
    slide(since)
    motion.step(time, now.at.surface)
    if (windowAt && !busy && !choosing && !motion.assembling && windowMoved(windowAt, targetNow(), params.window)) redraw(targetNow(), params)
    draw(shown)
    tellFog()
    if (dropMaps(renderer)) giveBack()
    const { map, lighting } = shown
    const drawnAt = performance.now()
    const fps = rate.frame(drawnAt, goesOn)
    goesOn = pending
    state.counters = {
      fps,
      drawCalls: renderer.info.render.calls,
      triangles: renderer.info.render.triangles,
      geometryBytes: map.geometryBytes
    }
    state.camera = { position: camera.position.toArray(), target: controls.target.toArray() }
    state.shadows = { enabled: lighting.sun.castShadow, updates: lighting.updates, size: lighting.sun.shadow.map?.width ?? 0 }
    state.motion = motion.mode
    state.treeInstances = map.treeMesh?.count ?? 0
    clearTimeout(resting)
    counters.classList.remove('resting')
    // a number that can be read; the last one of a motion stands
    if (params.still || drawnAt - toldAt > 200) tell()
    if (!params.still) {
      resting = setTimeout(() => {
        tell()
        counters.classList.add('resting')
      }, 300)
    }
  }
  function tell () {
    toldAt = performance.now()
    const { fps, drawCalls, triangles, geometryBytes } = state.counters
    const text = [
      ...(params.still || fps === null ? [] : [say('counters.fps', { count: fps })]),
      say('counters.calls', { count: drawCalls }),
      say('counters.triangles', { count: number(triangles, { grouped: true }) }),
      say('counters.geometry', { size: sizeText(geometryBytes) })
    ].join('  ·  ')
    if (counters.textContent !== text) counters.textContent = text
  }
  shown.lighting.resume()
  // for the tool that moves the camera and looks at every frame (tools/record.mjs)
  window.viewerRig = { camera, controls, renderer, frame, draw: () => draw(shown), get look () { return shown }, get part () { return now } }
  await hashed
  // what the map was made of on the card goes before the shadow maps and the canvas are made
  // await cardDone()
  renderer.fit()
  invalidate()
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      state.state = 'ready'
      root.dataset.state = 'ready'
      loading.done()
      showNewArea(params, targetNow, system).catch(fail)
      if (!params.still) showHint(source, params)
      if (params.still) pool.rest()
      else makeReady().catch(fail)
    })
  })
}

// a map is opened within the page of maps (fromList); the way back, or forward, loads the page
window.addEventListener('popstate', () => window.location.reload())
window.addEventListener('error', e => fail(e.error || e.message))
window.addEventListener('unhandledrejection', e => fail(e.reason))
main().catch(async error => {
  // It is told in the language of the page, once its words are there: a file of the map that nobody reads now
  // may keep the server from sending them.
  for (const [link, asked] of Object.entries(window.early)) if (!link.startsWith('./words/')) asked.then(answer => answer.body?.cancel()).catch(() => {})
  await words
  fail(error)
})
