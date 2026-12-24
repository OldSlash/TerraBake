// The viewer page: load a city file or a tile set, draw its layers, move around. Nothing
// more. Without ?file= it lists a folder of city files and tile sets (?dir=, or default_dir
// of settings.json) and each map is a link to the page's address for it; a map leads back
// to its folder's list. A tile set (?file=…/set.json, a grid strip with &strip=) is drawn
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
import { HEIGHT_SOURCES } from './reader.js'
import { CityLighting } from './lighting.js'
import { ViewMotion } from './motion.js'
import { landscapeSky } from './landscape.js'
import { selectView } from './visibility.js'
import { Controls, LOOKS, offers } from './controls.js'
import { STYLES, layerDrawn, parseParams, findView, cameraPose, toolDefault } from './params.js'
import { forwardOf, inverseOf } from './projection.js'
import { bakeServerInfo, showPanel } from './panel.js'
import { lookVeil, mapBackdrop, rememberLook, showBack, showMaps } from './maps.js'
import { rememberedLook, topBar } from './shell.js'
import { SetError, sceneCamera, windowMoved } from './tiles.js'
import { openSource } from './source.js'
import { Ground } from './drape.js'
import { Pool, workerCount } from './pool.js'
import { FAR, lookNeeds } from './prepare.js'
import { buildMap, disposeGroup, disposeKept, rehearse } from './scene.js'
import { focalOf } from './detail.js'
import { nearPlane } from './skyline.js'
import { PIXEL, SCREEN } from './thin.js'
import { Flight, FrameRate, Glide, wheelStep } from './smooth.js'

const root = document.documentElement
const state = { state: 'loading', error: null, counters: {}, renderer: null, sha256: null, file: null }
window.viewerState = state
root.dataset.state = 'loading'

const $ = id => document.getElementById(id)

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

// The camera's place kept over a loading of the page that was not asked for.
const PLACE = 'terrabake.place'
function takePlace () {
  try {
    const { address, place } = JSON.parse(sessionStorage.getItem(PLACE)) || {}
    sessionStorage.removeItem(PLACE)
    return address === window.location.href ? place : null
  } catch {
    return null
  }
}

function fail (error) {
  const message = error && error.message ? error.message : String(error)
  console.error(message)
  $('error').textContent = message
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
const lightThreads = () => (navigator.deviceMemory > 4 ? 3 : 2)
// The most pixels of a picture drawn light, on a screen that has more than one to a unit.
const LIGHT_PIXELS = 1.8e6
// How long a map begun for a card the pointer rested on is kept while nobody opens it.
const AHEAD_MS = 15000

function makeRenderer ({ still }, light) {
  // without an alpha of its own: the soft edges of the trees would let the page shine through
  const canvas = document.createElement('canvas')
  const options = { alpha: false, antialias: true, depth: true, powerPreference: 'high-performance', preserveDrawingBuffer: !light || still, stencil: true }
  const context = canvas.getContext('webgl2', options)
  const renderer = new THREE.WebGLRenderer({ ...options, canvas, ...(context && { context }) })
  const resize = () => {
    const { innerWidth: w, innerHeight: h, devicePixelRatio: ratio } = window
    renderer.setPixelRatio(light && !still ? Math.max(1, Math.min(ratio, 2, Math.sqrt(LIGHT_PIXELS / (w * h)))) : 1)
    renderer.setSize(w, h)
  }
  resize()
  renderer.fit = resize
  document.body.appendChild(renderer.domElement)
  const gl = renderer.getContext()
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
    row.append(swatch, document.createTextNode(` ${code} ${name}`))
    legend.append(row)
  }
  legend.hidden = false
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
  if (params.still) throw new Error('the bake panel is not drawn with still=1')
  // the bar stands in the first frame, and leads back also where the server does not answer
  $('panel').replaceChildren(topBar('bake'))
  $('panel').hidden = false
  const info = await bakeServerInfo()
  if (!info) throw new Error('Baking from the page needs the bake server: run `terrabake serve` at the repository root and open the address it prints. This server only serves files.')
  state.bakeServer = true
  await showPanel($('panel'), info, params, state)
  state.state = 'panel'
  root.dataset.state = 'panel'
}

// "New area here" on a shown map under the bake server: the panel with the camera's target
// as the point, in degrees through the inverse of the file's system. Bottom-left, clear of
// the back button, the counters and the switches; never drawn with ?still=1.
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
    window.location.assign(`${window.location.pathname}?bake=1&anchor=${r(lon)},${r(lat)}`)
  })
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
    window.addEventListener('dragover', e => e.preventDefault())
    window.addEventListener('drop', async e => {
      e.preventDefault()
      const file = e.dataTransfer.files[0]
      if (file && !taken) {
        leave()
        if (file.name === 'set.json') {
          fail(new SetError('a tile set is opened by its link (?file=…/set.json), not dropped onto the page: its tiles are fetched from beside its set.json'))
          return
        }
        resolve({ dropped: { name: file.name, buffer: await file.arrayBuffer() } })
      }
    })
    const open = href => {
      if (taken) return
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
    showMaps(params, state, { rest, open }).catch(fail)
  })
}

/**
 * The part of a source to draw, its files given to the threads of `pool`, and where it lies.
 * `params` and `search`, the address they are of, say how it is drawn.
 */
function openPart (source, part, { params, search, light, pool, ownSnow = null, given = {} }) {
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
    // a second, simpler level where squares twice as wide fit the ground and the tiles
    far: !light && Boolean(part.terrainStep) && [east - west, north - south, ...(set ? [set.sizeM] : [])].every(m => Math.abs(m / (2 * part.terrainStep) % 1) < 1e-9),
    ownSnow,
    workers: pool.count,
    params: {
      layers: params.layers,
      indoor: params.indoor,
      hide: params.hide,
      colour: params.colour,
      treeSteps: { plain: treeStep(null), model: treeStep('model') }
    }
  }
  part.files.forEach((file, k) => {
    given[`city:${k}`] = file.city.buffer
    if (file.terrain) given[`terrain:${k}`] = file.terrain.buffer
  })
  const held = pool.open(task, given)
  return { ...part, held, far: task.far, at: { unit, origin, extent, borders: part.borders, surface: null, light, kept: new Map() }, offset: [ox, oy] }
}

/** What a look needs of a part, worked out, but for the names `skip` leaves out. Whether slopes
 * are painted on the ground, so that the outlines over it are not needed, is known once there
 * is a ground. */
async function workOut (part, wanted, urgent, { tell = null, skip = () => false } = {}) {
  const { held } = part
  const code = await codeOf(wanted.style)
  const needs = mountain => lookNeeds(held.plan, { ...wanted, mountain }).filter(name => !skip(name))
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
  const views = await viewsRead
  const { system, areaKey } = source
  // the reader refused a file without `system` and `extent_m`; vertices are used as they
  // are, only a camera given in degrees goes through the projection
  const forward = forwardOf(system)

  // the camera in metres from the system's origin: ?cam=, a named view, the area's
  // overview, or else the centre of the loaded tiles (of the file's extent)
  let cam = params.cam
  if (params.view) cam = findView(views, areaKey, params.view).cam
  if (!cam && areaKey && views[areaKey] && views[areaKey].views.overview) cam = views[areaKey].views.overview.cam
  const targetOf = c => (c.x !== undefined ? [c.x, c.y] : forward(c.lon, c.lat))

  const part = await source.choose(cam && targetOf(cam), params)
  if (!part) throw new SetError(`no tile of the set ${params.file} lies within the window around the camera's target`)
  const now = openPart(source, part, { params, search, light, pool })
  workOut(now, params, 1).catch(() => {}) // told where it is waited for
  return { source, forward, cam, now }
}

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
    const map = buildMap(held, at, params, { code, natural, flow, renderer: this.renderer })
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
  if (params.bake) return bakePanel(params)
  const light = params.light ?? byTouch()
  const read = search => ({ ...parseParams(search), light })
  params = read(window.location.search)
  let loading = params.file ? mapBackdrop(params) : null
  const threads = light ? { count: Math.min(lightThreads(), workerCount()) } : {}
  let pool = params.file ? new Pool(threads) : null
  const viewsRead = loadViews()
  viewsRead.catch(() => {})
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
    const chosen = await fromList(params, rest)
    dropped = chosen.dropped
    if (dropped && !params.style && rememberedLook()) {
      const url = new URL(window.location.href)
      url.searchParams.set('style', rememberedLook())
      history.replaceState(history.state, '', url)
    }
    params = read(window.location.search)
    loading = chosen.backdrop || mapBackdrop(params, dropped?.name)
  }
  ahead?.keep()
  if (ahead && ahead.href !== window.location.href) ahead.end()
  pool ??= new Pool(threads)
  const { source, forward, cam, now: first } = await (ahead?.begun ?? begin(window.location.search, { params, light, pool, viewsRead, dropped }))
  state.file = source.name
  const hashed = sha256(source.bytes).then(hash => { state.sha256 = hash })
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
        part.at.kept.has(name) || (looks.has('natural') && /^natural\/(noise|canopy|leaves|material)$/.test(name))
    })
  }

  const renderer = makeRenderer(params, light)
  const camera = new THREE.PerspectiveCamera(45, window.innerWidth / window.innerHeight, 1, 100000)
  const looks = new Map()
  const flows = new Map()
  let shown = null // the look that is drawn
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
    if (!looks.has(style)) looks.set(style, new Look(style, code, renderer, style === 'natural' ? { noise: held.get('natural/noise'), canopy: held.get('natural/canopy'), leaves: held.get('natural/leaves') } : null, light ? 2048 : 4096))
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
    const early = [part.terrain && 'surface', ...(next.style === 'natural' ? ['natural/noise', 'natural/canopy', 'natural/leaves', 'natural/material'] : []), ...(next.flow ? ['flow/pattern'] : [])].filter(Boolean)
    await held.want(early, urgent)
    const flow = await flowOf(held, next.flow)
    if (gone || trials.has(next.style) || looks.get(next.style)?.map) return
    const look = lookOf(next.style, code, held)
    if (look.natural) look.natural.ready.material = held.get('natural/material')
    const { map } = rehearse(part.terrain ? held.get('surface') : null, next, { code, natural: look.natural, renderer }, flow)
    look.scene.add(map.group)
    look.lighting.attach(map, next.shadows)
    let left = false
    trials.set(next.style, {
      leave () {
        if (left) return
        left = true
        look.lighting.detach()
        look.scene.remove(map.group)
      }
    })
    if (shown) shown.lighting.resume()
    await renderer.compileAsync(look.scene, camera)
    if (left || gone) return
    // and those of the shadows, which are built only when they are drawn; by a camera of its own
    const eye = camera.clone()
    eye.position.set(20, 30, 20)
    eye.lookAt(20, 0, -20)
    look.lighting.resume()
    look.lighting.update(new THREE.Vector3(20, 0, -20), 50, true, eye)
    renderer.setScissor(0, 0, 1, 1)
    renderer.setScissorTest(true)
    renderer.render(look.scene, eye)
    renderer.setScissorTest(false)
    trials.get(next.style).leave()
    if (shown) {
      shown.lighting.resume()
      invalidate()
    }
  }

  const makeLook = async (part, next, urgent, { valid = () => true, tell = null } = {}) => {
    const { held, at } = part
    const code = await codeOf(next.style)
    await prepared(part, next, urgent, tell)
    // the threads are let go of before the map is put together: both at once is too much
    if (!shown) await whole
    if (light) pool.rest()
    const flow = await flowOf(held, next.flow)
    if (!valid()) return null
    const look = lookOf(next.style, code, held)
    trials.get(next.style)?.leave()
    if (!look.map || look.held !== held) look.build(held, at, next, flow)
    else look.settle(next, flow)
    if (shown && shown !== look) shown.lighting.resume()
    return look
  }

  let now = first
  // every layer is read, so that damage anywhere in the file is told
  const whole = now.held.want([...now.held.plan.steps.keys()].filter(name => name.startsWith('layer:')), 0.5)
  whole.catch(() => {})
  tryOut(now, params, 2).catch(() => {}) // the map is built without it
  shown = await makeLook(now, params, 2, { tell: share => loading.progress(share, 'Building the map…') })
  // What stands on the graphics card is let go of here; the layers stay, for another look, and
  // what a set's tiles are assembled from.
  const release = part => part.held.release(name => /^(layer:|city:|city\/order|terrain:|surface|flow)/.test(name) || (!light && /^(heights|fitted)$/.test(name)))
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
    coming?.held.close()
    coming = null
  }
  const redraw = async (target, next) => {
    busy = true
    const turn = ++turns
    giveUp()
    const waiting = setTimeout(() => $('controls').setAttribute('aria-busy', 'true'), 150)
    try {
      const chosen = await source.choose(target, next)
      if (!chosen || turn !== turns) return
      const before = now
      params = next
      const after = open(chosen, { ownSnow: before.held.has('surface') ? before.held.get('surface').ownSnow : null })
      coming = after
      const style = next.style
      const old = looks.get(style)
      // the camera moves by the change of origin, so that the picture stays where it was, and
      // with the ground under its target
      const heightOf = (p, x, y) => (p.at.surface ? p.at.surface.heightAt(x, y) : 0)
      const look = await makeLook(after, next, 2, { valid: () => turn === turns })
      if (!look) return
      coming = null
      const [dx, dy] = [before.offset[0] - after.offset[0], before.offset[1] - after.offset[1]]
      const { x, z } = controls.target
      const rise = Boolean(before.terrain) === Boolean(after.terrain) ? 0 : heightOf(after, x + dx, dy - z) - heightOf(before, x, -z)
      for (const point of [camera.position, controls.target]) point.set(point.x + dx, point.y + rise, point.z - dy)
      controls.update()
      now = after
      windowAt = set && !source.whole ? targetNow() : null
      for (const other of looks.values()) if (other !== look) other.clear()
      before.held.close()
      disposeKept(before.at.kept)
      if (old !== shown || look !== shown) shown = look
      present()
    } catch (error) {
      if (turn === turns) fail(error)
    } finally {
      clearTimeout(waiting)
      if (turn === turns) {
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
    shown.lighting.resume()
    record()
    syncControls()
    runClock().catch(fail)
    invalidate()
    makeReady()
  }

  // The page as another address or setting asks: at once where the look is ready.
  let turns = 0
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
    giveUp()
    params = next
    // another look takes a moment: the map goes out of focus until it is there
    const other = next.style !== shown.style
    if (other) veil.show(LOOKS.find(([value]) => value === (next.style || ''))[1])
    const waiting = other ? null : setTimeout(() => $('controls').setAttribute('aria-busy', 'true'), 150)
    try {
      const look = await makeLook(now, next, 2, { valid: () => turn === turns, tell: other ? share => veil.progress(share) : null })
      if (!look) return
      shown = look
      present()
    } catch (error) {
      if (turn === turns) fail(error)
    } finally {
      clearTimeout(waiting)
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
  // the threads and their memory are let go until something is asked for again; empty ones take their
  // place, since a thread is slow to wake, but on a telephone, which has no memory to spare
  const restThreads = () => { if (pool.rest() && !light && !params.still) pool.start() }
  const quiet = () => new Promise(resolve => {
    const wait = () => {
      if (!motion.mode && !busy && !document.hidden && performance.now() - moved > 400) requestIdleCallback(resolve, { timeout: 500 })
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
      for (const style of others) {
        if (trials.has(style)) continue
        await quiet()
        if (!valid()) break
        await tryOut(part, styled(style), 0)
      }
      state.ready = [...trials.keys()].map(style => style || 'plain')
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
    const bytes = mesh => Object.values(mesh.geometry.attributes).reduce((n, a) => n + (a.array?.byteLength ?? 0), mesh.geometry.index?.array.byteLength ?? 0)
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

  // A look is begun when the pointer comes to its button, before it is asked for. Not asked for, it
  // is let go of again.
  let begun = 0
  const beginLook = async style => {
    pool.start()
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
        const own = key === 'terrain' || key === 'markings' ? false : toolDefault(params.style, key)
        change({}, { [key]: on === own ? null : on ? '1' : '0' })
      },
      flow: variant => change({}, { flow: variant }),
      snow: moveSnow,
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
      hide: params.hide,
      tunnels: params.tunnels
    })
  }
  syncControls()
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
      parts = chosen.map((tile, k) => open({ files: [files[k]], header, origin, extent: source.extentOf([tile]), borders: [], chosen: null, terrain: null }))
      wait = Promise.all(parts.map(tile => tile.held.want(lookNeeds(tile.held.plan, wanted), 2)))
      wait.catch(error => { if (motion.assembling) fail(error) })
    }
    motion.assemble(map.group, now.chosen, now.at.extent, set.sizeM, k => {
      const { held, at } = parts[k]
      const { group } = buildMap(held, { ...at, kept: null }, wanted, { code, natural, renderer }, map.site || map.model ? map : null)
      held.close()
      return group
    }, wait)
    wait?.finally(() => { if (!motion.assembling) close() }).catch(() => {})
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
    lighting.update(controls.target, distance, map.group.visible, camera)
    // as far out as the nearest thing allows: what lies far away is then told apart
    const corner = Math.tan(camera.fov * Math.PI / 360) * Math.hypot(1, camera.aspect)
    camera.near = map.group.visible && map.skyline ? nearPlane(map.skyline, camera.position, distance, corner) : Math.max(1, distance / 1000)
    camera.far = Math.max(50000, distance * 20)
    camera.updateProjectionMatrix()
    if (level) {
      // on a screen with more than one pixel to a unit an error of one and a half is as hard to see
      map.setLevel(camera.position, focalOf(renderer.domElement.height, camera.fov) / (renderer.getPixelRatio() > 1.4 ? 1.5 : 1))
      for (const receiver of lighting.receivers) receiver.visible = receiver.userData.of.visible
    }
    const shadowVolume = lighting.refreshFrustum()
    const seen = selectView(map, camera, shadowVolume, distance)
    if (seen) map.forest?.select(camera, seen, shadowVolume, distance)
    if (seen) map.field?.select(camera, seen, shadowVolume)
    SCREEN.value.set(renderer.domElement.width / 2, renderer.domElement.height / 2)
    PIXEL.value = 1 / focalOf(renderer.domElement.height, camera.fov)
    renderer.render(scene, camera)
    if (lighting.due) invalidate()
  }

  // a set wider than the window: the tiles around the target loaded again when it has moved
  // more than a quarter of the window
  let windowAt = set && !source.whole ? targetNow() : null
  const rate = new FrameRate()
  let lastDraw = 0
  let goesOn = false // the last frame asked for another
  let toldAt = 0
  let resting = null
  const counters = $('counters')
  counters.title = `Frames a second while the map moves; at rest none is drawn and the last number stands.\n${state.renderer}`
  function frame (time) {
    pending = false
    if (gone) return
    const since = goesOn ? performance.now() - lastDraw : 1000 / 60
    fly(time)
    slide(since)
    motion.step(time, now.at.surface)
    if (windowAt && !busy && !motion.assembling && windowMoved(windowAt, targetNow(), params.window)) redraw(targetNow(), params)
    draw(shown)
    const { map, lighting } = shown
    const drawnAt = performance.now()
    const fps = rate.frame(drawnAt, goesOn)
    lastDraw = drawnAt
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
      ...(params.still || fps === null ? [] : [`${fps} fps`]),
      `draw calls ${drawCalls}`,
      `triangles ${triangles.toLocaleString('en-US')}`,
      `geometry ${(geometryBytes / 2 ** 20).toFixed(1)} MiB`
    ].join('  ·  ')
    if (counters.textContent !== text) counters.textContent = text
  }
  shown.lighting.resume()
  // for the tool that moves the camera and looks at every frame (tools/record.mjs)
  window.viewerRig = { camera, controls, renderer, frame, draw: () => draw(shown), get look () { return shown }, get part () { return now } }
  await hashed
  invalidate()
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      state.state = 'ready'
      root.dataset.state = 'ready'
      loading.done()
      showNewArea(params, targetNow, system).catch(fail)
      if (params.still) pool.rest()
      else makeReady().catch(fail)
    })
  })
}

// a map is opened within the page of maps (fromList); the way back, or forward, loads the page
window.addEventListener('popstate', () => window.location.reload())
window.addEventListener('error', e => fail(e.error || e.message))
window.addEventListener('unhandledrejection', e => fail(e.reason))
main().catch(fail)
