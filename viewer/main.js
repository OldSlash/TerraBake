// The viewer page: load a city file or a tile set, draw its layers, move around. Nothing
// more. Without ?file= it lists a folder of city files and tile sets (?dir=, or default_dir
// of settings.json) and each map is a link to the page's address for it; a map leads back
// to its folder's list. A tile set (?file=…/set.json, a grid strip with &strip=) is drawn
// from its tiles, named by an index or folder listing and each checked by its
// own header, merged into one layer per name (tiles.js), every vertex less one scene origin; a set wider than
// ?window= is loaded around the camera's target and loaded again when the target moves.
// Under `citybake serve` the folder list offers the bake panel (?bake=1, panel.js) and a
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
import { Controls, offers } from './controls.js'
import { STYLES, layerDrawn, parseParams, findView, cameraPose, toolDefault } from './params.js'
import { forwardOf, inverseOf } from './projection.js'
import { bakeServerInfo, showPanel } from './panel.js'
import { mapBackdrop, rememberLook, showBack, showMaps } from './maps.js'
import { rememberedLook, topBar } from './shell.js'
import { SetError, sceneCamera, windowMoved } from './tiles.js'
import { openSource } from './source.js'
import { Ground } from './drape.js'
import { Pool } from './pool.js'
import { lookNeeds } from './prepare.js'
import { buildMap, disposeGroup } from './scene.js'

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
const READY_BYTES = 400 * 2 ** 20
// How much of a hidden look is sent to the graphics card at a time.
const WARM_BYTES = 24 * 2 ** 20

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

function makeRenderer () {
  // without an alpha of its own: the soft edges of the trees would let the page shine through
  const canvas = document.createElement('canvas')
  const options = { alpha: false, antialias: true, depth: true, preserveDrawingBuffer: true, stencil: true }
  const context = canvas.getContext('webgl2', options)
  const renderer = new THREE.WebGLRenderer({ ...options, canvas, ...(context && { context }) })
  renderer.setPixelRatio(1)
  renderer.setSize(window.innerWidth, window.innerHeight)
  document.body.appendChild(renderer.domElement)
  const gl = renderer.getContext()
  const info = gl.getExtension('WEBGL_debug_renderer_info')
  state.renderer = info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)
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

function keyboardFlight (camera, controls, invalidate) {
  const held = new Set()
  let last = performance.now()
  window.addEventListener('keydown', e => {
    const key = e.key.toLowerCase()
    if (!['w', 'a', 's', 'd', 'e', 'q'].includes(key)) return
    if (!held.size) last = performance.now()
    held.add(key)
    invalidate()
  })
  window.addEventListener('keyup', e => {
    if (held.delete(e.key.toLowerCase()) && held.size) invalidate()
  })
  window.addEventListener('blur', () => held.clear())
  return () => {
    const now = performance.now()
    const dt = Math.min((now - last) / 1000, 0.1)
    last = now
    if (!held.size) return
    const speed = Math.max(20, camera.position.y) * dt
    const forward = new THREE.Vector3()
    camera.getWorldDirection(forward)
    forward.y = 0
    if (forward.lengthSq() < 1e-9) forward.set(0, 0, -1)
    forward.normalize()
    const right = new THREE.Vector3(-forward.z, 0, forward.x)
    const move = new THREE.Vector3()
    if (held.has('w')) move.add(forward)
    if (held.has('s')) move.sub(forward)
    if (held.has('d')) move.add(right)
    if (held.has('a')) move.sub(right)
    if (held.has('e')) move.y += 1
    if (held.has('q')) move.y -= 1
    if (move.lengthSq() === 0) return
    move.normalize().multiplyScalar(speed)
    camera.position.add(move)
    controls.target.add(new THREE.Vector3(move.x, 0, move.z))
    controls.update()
    invalidate()
  }
}

// The bake panel (?bake=1), drawn only under `citybake serve` and never with ?still=1.
async function bakePanel (params) {
  $('counters').hidden = true
  if (params.still) throw new Error('the bake panel is not drawn with still=1')
  // the bar stands in the first frame, and leads back also where the server does not answer
  $('panel').replaceChildren(topBar('bake'))
  $('panel').hidden = false
  const info = await bakeServerInfo()
  if (!info) throw new Error('Baking from the page needs the bake server: run `citybake serve` at the repository root and open the address it prints. This server only serves files.')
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

// A file dropped onto the page of maps, which stands there until then.
function droppedFile (params) {
  return new Promise(resolve => {
    let taken = false
    window.addEventListener('dragover', e => e.preventDefault())
    window.addEventListener('drop', async e => {
      e.preventDefault()
      const file = e.dataTransfer.files[0]
      if (file && !taken) {
        taken = true
        $('maps').hidden = true
        $('error').hidden = true
        $('counters').hidden = false
        state.state = 'loading'
        state.error = null
        root.dataset.state = 'loading'
        if (file.name === 'set.json') {
          fail(new SetError('a tile set is opened by its link (?file=…/set.json), not dropped onto the page: its tiles are fetched from beside its set.json'))
          return
        }
        resolve({ name: file.name, buffer: await file.arrayBuffer() })
      }
    })
    showMaps(params, state).catch(fail)
  })
}

/** One look on the page: its scene, its light and, once built, the map in it. */
class Look {
  constructor (style, code, renderer, pixels) {
    Object.assign(this, { style, code, renderer, map: null, params: null, ready: false })
    this.scene = new THREE.Scene()
    this.natural = style === 'natural' ? new code.NaturalLook(renderer, pixels) : null
    this.lighting = this.natural
      ? new code.NaturalLighting(this.scene, renderer, this.natural)
      : style === 'model' ? new code.ModelLighting(this.scene, renderer) : new CityLighting(this.scene, renderer)
    this.setSky = style ? () => {} : landscapeSky(this.scene)
  }

  /** The map of a preparation drawn in this look, in the place of the one before. */
  build (held, at, params, flow) {
    const { code, natural } = this
    if (natural && held.has('natural/material')) Object.assign(natural.ready, { material: held.get('natural/material') })
    const map = buildMap(held, at, params, { code, natural, flow })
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

  /** The map changed to what `next` asks for; `flow` the moving water of it, or null. */
  settle (next, flow) {
    const { map, lighting, natural, params: was } = this
    this.params = { ...next, flow: flow?.variant ?? 0 }
    if (next.relief !== was.relief) {
      this.setSky(Boolean(map.group.userData.relief) && next.relief)
      if (!this.style) map.group.userData.relief?.enable(next.relief)
    }
    if (this.params.flow !== was.flow) map.setFlow(flow)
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
  const backdrop = params.file ? mapBackdrop(params) : null
  // beside the map's own files
  codeOf(params.style)?.catch?.(() => {}) // told where it is waited for
  let pool = params.file ? new Pool() : null
  const viewsRead = loadViews()
  viewsRead.catch(() => {})
  const dropped = params.file ? null : await droppedFile(params)
  if (dropped && !params.style && rememberedLook()) {
    const url = new URL(window.location.href)
    url.searchParams.set('style', rememberedLook())
    history.replaceState(history.state, '', url)
    params = parseParams(url.search)
  }
  const loading = backdrop || mapBackdrop(params, dropped.name)
  pool ??= new Pool()
  const source = await openSource(params, dropped)
  state.file = source.name
  const hashed = sha256(source.bytes).then(hash => { state.sha256 = hash })
  const views = await viewsRead
  const { unit, system, areaKey, set } = source
  // the reader refused a file without `system` and `extent_m`; vertices are used as they
  // are, only a camera given in degrees goes through the projection
  const forward = forwardOf(system)

  // the camera in metres from the system's origin: ?cam=, a named view, the area's
  // overview, or else the centre of the loaded tiles (of the file's extent)
  let cam = params.cam
  if (params.view) cam = findView(views, areaKey, params.view).cam
  if (!cam && areaKey && views[areaKey] && views[areaKey].views.overview) cam = views[areaKey].views.overview.cam
  const targetOf = c => (c.x !== undefined ? [c.x, c.y] : forward(c.lon, c.lat))

  // the address of a look: what it says of the tools holds in every look
  const styled = style => {
    const search = new URLSearchParams(window.location.search)
    if (style) search.set('style', style)
    else search.delete('style')
    return { ...parseParams(search), hide: params.hide, tunnels: params.tunnels }
  }

  // The part of the source drawn: its files under preparation, and where it lies.
  const open = (part, { ownSnow = null, given = {} } = {}) => {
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
      terrainStep: params.terrainStep,
      nodes: (east - west) * (north - south) / params.terrainStep ** 2,
      ownSnow,
      workers: pool.count,
      params: {
        layers: params.layers,
        indoor: params.indoor,
        hide: params.hide,
        colour: params.colour,
        treeSteps: { plain: styled(null).treeStep, model: styled('model').treeStep }
      }
    }
    part.files.forEach((file, k) => {
      given[`city:${k}`] = file.city.buffer
      if (file.terrain) given[`terrain:${k}`] = file.terrain.buffer
    })
    const held = pool.open(task, given)
    return { ...part, held, at: { unit, origin, extent, borders: part.borders, surface: null }, offset: [ox, oy], terrainStep: params.terrainStep }
  }

  // what a look needs of the part, worked out; whether slopes are painted on the ground, so
  // that the outlines over it are not needed, is known once there is a ground
  const prepared = async (part, wanted, code, urgent, tell = null) => {
    const { held } = part
    const needs = mountain => lookNeeds(held.plan, { ...wanted, mountain })
    if (part.terrain && !part.at.surface) {
      const first = held.want(needs(true), urgent)
      first.catch(() => {}) // told by the next
      await held.want(['surface'], urgent)
    }
    if (part.terrain) part.at.surface ??= Ground.of(held.get('surface'))
    await held.want(needs(Boolean(wanted.style === 'model' && code.isMountain(part.at.surface))), urgent, tell)
  }

  const renderer = makeRenderer()
  const camera = new THREE.PerspectiveCamera(45, window.innerWidth / window.innerHeight, 1, 100000)
  const looks = new Map()
  const flows = new Map()
  let shown = null // the look that is drawn
  let clock = null

  const flowOf = async (held, variant) => {
    if (!variant) return null
    if (!flows.has(variant)) flows.set(variant, new (await import('./water-flow.js')).WaterFlow(variant, held.get('flow/pattern')))
    return flows.get(variant)
  }

  // A look with the map of `part` in it, as `next` asks; drawn before, it is only changed.
  // Null when the page wants something else by the time it is there (`valid`).
  const makeLook = async (part, next, urgent, { valid = () => true, tell = null } = {}) => {
    const { held, at } = part
    const code = await codeOf(next.style)
    await prepared(part, next, code, urgent, tell)
    const flow = await flowOf(held, next.flow)
    if (!valid()) return null
    let look = looks.get(next.style)
    if (!look) {
      look = new Look(next.style, code, renderer, next.style === 'natural' ? { noise: held.get('natural/noise'), canopy: held.get('natural/canopy'), leaves: held.get('natural/leaves') } : null)
      looks.set(next.style, look)
    }
    if (!look.map || look.held !== held || look.params.markings !== next.markings) look.build(held, at, next, flow)
    else look.settle(next, flow)
    if (shown && shown !== look) shown.lighting.resume()
    return look
  }

  let part = await source.choose(cam && targetOf(cam), params)
  if (!part) throw new SetError(`no tile of the set ${params.file} lies within the window around the camera's target`)
  let now = open(part)
  // every layer is read, so that damage anywhere in the file is told
  const whole = now.held.want([...now.held.plan.steps.keys()].filter(name => name.startsWith('layer:')), 0.5)
  whole.catch(() => {})
  shown = await makeLook(now, params, 2, { tell: share => loading.progress(share, 'Building the map…') })
  // the looks that are not shown, in the order they are made ready: a wholly other one first
  const others = [...Object.keys(STYLES), null]
  if (!params.still && shown.map.geometryBytes <= READY_BYTES) {
    // the threads go on with them while the page puts this one together
    const { style } = shown
    for (const other of others) if (other !== style) Promise.resolve(codeOf(other)).then(code => prepared(now, styled(other), code, 0)).catch(() => {})
  }
  await whole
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
  // the camera's target in metres from the system's origin
  const targetNow = () => [controls.target.x + now.offset[0], -controls.target.z + now.offset[1]]

  // Only active navigation and explicitly requested motion need more frames.
  let gone = false
  let pending = false
  let moved = performance.now()
  function invalidate () {
    if (pending || gone) return
    pending = true
    requestAnimationFrame(frame)
  }
  const fly = keyboardFlight(camera, controls, invalidate)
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
      const { runWater } = await import('./water-flow.js')
      if (flows.get(shown.params.flow) === flow && !clock) clock = { flow, ...runWater(flow, invalidate, { still: params.still }) }
    }
  }
  await runClock()

  // Another part of the source, or the same with or without its terrain, in the shown look:
  // the picture before stays until the new one is built.
  let busy = false
  const redraw = async (target, next) => {
    busy = true
    const turn = ++turns
    const waiting = setTimeout(() => $('controls').setAttribute('aria-busy', 'true'), 150)
    try {
      const chosen = await source.choose(target, next)
      if (!chosen || turn !== turns) return
      const before = now
      params = next
      const after = open(chosen, { ownSnow: before.held.has('surface') ? before.held.get('surface').ownSnow : null })
      const style = next.style
      const old = looks.get(style)
      // the camera moves by the change of origin, so that the picture stays where it was, and
      // with the ground under its target
      const heightOf = (p, x, y) => (p.at.surface ? p.at.surface.heightAt(x, y) : 0)
      const look = await makeLook(after, next, 2, { valid: () => turn === turns })
      if (!look) {
        after.held.close()
        return
      }
      const [dx, dy] = [before.offset[0] - after.offset[0], before.offset[1] - after.offset[1]]
      const { x, z } = controls.target
      const rise = Boolean(before.terrain) === Boolean(after.terrain) ? 0 : heightOf(after, x + dx, dy - z) - heightOf(before, x, -z)
      for (const point of [camera.position, controls.target]) point.set(point.x + dx, point.y + rise, point.z - dy)
      controls.update()
      now = after
      windowAt = set && !source.whole ? targetNow() : null
      for (const other of looks.values()) if (other !== look) other.clear()
      before.held.close()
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
    shown.lighting.resume()
    record()
    syncControls()
    runClock().catch(fail)
    invalidate()
    makeReady()
  }

  // The page as another address or setting asks: at once where the look is ready.
  let turns = 0
  const change = async (own, search = {}) => {
    motion.stop()
    const url = new URL(window.location.href)
    for (const [key, value] of Object.entries(search)) value === null ? url.searchParams.delete(key) : url.searchParams.set(key, value)
    history.replaceState(history.state, '', url)
    const next = { ...parseParams(url.search), hide: params.hide, tunnels: params.tunnels, ...own }
    // beside what is drawn, not beside what was asked for last and may still be under way
    if (Boolean(next.terrain) !== Boolean(now.terrain)) return redraw(targetNow(), next)
    const turn = ++turns
    busy = false
    params = next
    const waiting = setTimeout(() => $('controls').setAttribute('aria-busy', 'true'), 150)
    try {
      const look = await makeLook(now, next, 2, { valid: () => turn === turns })
      if (!look) return
      shown = look
      present()
    } catch (error) {
      if (turn === turns) fail(error)
    } finally {
      clearTimeout(waiting)
      if (turn === turns) $('controls').removeAttribute('aria-busy')
    }
  }

  // The looks that are not shown, made while nothing else is asked for: worked out, built,
  // their shaders compiled and, a little at a time, sent to the graphics card.
  let making = false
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
    try {
      for (;;) {
        const part = now
        if (shown.map.geometryBytes > READY_BYTES) return
        const style = others.find(s => !looks.get(s)?.map || !looks.get(s).ready && looks.get(s) !== shown)
        if (style === undefined) return
        const valid = () => part === now && shown.style !== style
        const wanted = styled(style)
        try {
          await prepared(part, wanted, await codeOf(style), 0)
        } catch (error) {
          if (part !== now) continue // closed for another map
          throw error
        }
        await quiet()
        if (gone) return
        if (!valid()) continue
        const look = await makeLook(part, wanted, 0, { valid })
        if (look) await warm(look, valid)
      }
    } catch (error) {
      // told when the look is asked for
      if (gone) return
      if (now.held.error) console.warn(error)
      else throw error
    } finally {
      making = false
      // the threads and their memory are let go until something is asked for again
      pool.rest()
    }
  }

  // Draws a hidden look into one pixel of the canvas, a few meshes more each time, and the
  // shown one over it.
  const warm = async (look, valid) => {
    look.lighting.resume()
    const compiled = renderer.compileAsync(look.scene, camera)
    shown.lighting.resume()
    await compiled
    const meshes = []
    look.scene.traverse(mesh => { if (mesh.isMesh && mesh.visible) meshes.push(mesh) })
    const bytes = mesh => Object.values(mesh.geometry.attributes).reduce((n, a) => n + a.array.byteLength, mesh.geometry.index?.array.byteLength ?? 0)
    for (let k = 0; k < meshes.length;) {
      await quiet()
      if (gone || !valid() || look.map === null) return
      let size = 0
      const some = new Set()
      while (k < meshes.length && (!size || size + bytes(meshes[k]) <= WARM_BYTES)) {
        size += bytes(meshes[k])
        some.add(meshes[k++])
      }
      const seen = meshes.filter(mesh => mesh.visible)
      for (const mesh of seen) mesh.visible = some.has(mesh)
      renderer.setScissor(0, 0, 1, 1)
      renderer.setScissorTest(true)
      draw(look)
      renderer.setScissorTest(false)
      for (const mesh of seen) mesh.visible = true
      shown.lighting.resume()
      draw(shown)
    }
    look.ready = true
    state.ready = [...looks.values()].filter(l => l.ready).map(l => l.style || 'plain')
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

  // the bar over the map, made of what this map has
  const controls3d = params.still
    ? null
    : new Controls($('controls'), {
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
      const given = drawn.style === 'model' ? { 'model/shore': { ...now.held.get('model/shore'), extent: now.at.extent } } : {}
      parts = chosen.map((tile, k) => open({ files: [files[k]], header, origin, extent: source.extentOf([tile]), borders: [], chosen: null, terrain: null }, { given: { ...given } }))
      wait = Promise.all(parts.map(tile => tile.held.want(lookNeeds(tile.held.plan, wanted), 2)))
      wait.catch(error => { if (motion.assembling) fail(error) })
    }
    motion.assemble(map.group, now.chosen, now.at.extent, set.sizeM, k => {
      const { held, at } = parts[k]
      const { group } = buildMap(held, at, wanted, { code, natural }, map.site || map.model ? map : null)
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
  renderer.domElement.addEventListener('webglcontextrestored', () => {
    for (const look of looks.values()) if (look.map) look.lighting.attach(look.map, look.params.shadows)
    shown.lighting.resume()
    invalidate()
  })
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
    renderer.setSize(window.innerWidth, window.innerHeight)
    invalidate()
  })

  function draw ({ map, lighting, scene }) {
    const distance = camera.position.distanceTo(controls.target)
    lighting.update(controls.target, distance, map.group.visible, camera)
    camera.near = Math.max(1, distance / 1000)
    camera.far = Math.max(50000, distance * 20)
    camera.updateProjectionMatrix()
    const shadowVolume = lighting.refreshFrustum()
    const seen = selectView(map, camera, shadowVolume, distance)
    if (seen) map.forest?.select(camera, seen, shadowVolume, distance)
    if (seen) map.field?.select(camera, seen, shadowVolume)
    renderer.render(scene, camera)
  }

  // a set wider than the window: the tiles around the target loaded again when it has moved
  // more than a quarter of the window
  let windowAt = set && !source.whole ? targetNow() : null
  let frames = 0
  let fpsStart = performance.now()
  let lastDraw = fpsStart
  const counters = $('counters')
  function frame (time) {
    pending = false
    if (gone) return
    fly()
    motion.step(time, now.at.surface)
    if (windowAt && !busy && !motion.assembling && windowMoved(windowAt, targetNow(), params.window)) redraw(targetNow(), params)
    draw(shown)
    const { map, lighting } = shown
    const drawnAt = performance.now()
    let fps = state.counters.fps
    if (drawnAt - lastDraw > 500) {
      fpsStart = drawnAt
      frames = 0
      fps = null
    }
    lastDraw = drawnAt
    frames++
    if (drawnAt - fpsStart > 500) {
      fps = Math.round(frames * 1000 / (drawnAt - fpsStart))
      frames = 0
      fpsStart = drawnAt
    }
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
    const text = [
      `fps ${params.still ? '–' : (fps ?? '…')}`,
      `draw calls ${state.counters.drawCalls}`,
      `triangles ${state.counters.triangles.toLocaleString('en-US')}`,
      `geometry ${(map.geometryBytes / 2 ** 20).toFixed(1)} MiB`
    ].join('  ·  ')
    if (counters.textContent !== text) counters.textContent = text
  }
  shown.lighting.resume()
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

window.addEventListener('error', e => fail(e.error || e.message))
window.addEventListener('unhandledrejection', e => fail(e.reason))
main().catch(fail)
