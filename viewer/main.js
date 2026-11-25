// The viewer page: load a city file, draw its layers, move around. Nothing more. Without
// ?file= it lists a folder of city files (?dir=, or default_dir of settings.json) and
// each map is a link to the page's address for it; a map leads back to its folder's list.
//
// Drawing order (renderOrder, the table in order.js): the openings of trenches into the
// stencil buffer; the ground, writing depth (pushed back by polygon offset) except where a
// trench opens it, so that nothing below it shows through; then the flat layers, none
// writing depth, in a fixed order; then buildings, walls, decks, trenches and piers with
// the depth buffer. With terrain (?terrain=1), the ground is a mesh from the terrain file,
// the flat layers are cut to lie on it, and whatever stands is lifted onto it (drape.js).
import * as THREE from 'three'
import { MapControls } from './vendor/three/controls/MapControls.js'
import { readCity } from './reader.js'
import { buildingGeometry, featuresByBlock, SOURCE_COLOURS } from './mesh.js'
import { segmentGeometry, ribbonPieces, visibleIndex, hiddenIds, DECK_THICKNESS_M, LIGHT_DECK_THICKNESS_M } from './segments.js'
import { greenGeometry, placeTrees, ribbonClearance, polygonClearance, TREE_HEIGHT_M, TREE_COLOUR, TRUNK_COLOUR } from './green.js'
import { waterAreaGeometry, waterLineGeometry, WATER_LINE_WIDTH } from './water.js'
import { wallGeometry } from './walls.js'
import { landUseGeometry, surfaceClearance } from './landuse.js'
import { ORDER } from './order.js'
import { WATER_LINE_KINDS } from './reader.js'
import { parseParams, findView, cameraPose, layerDrawn, checkTerrainStep, terrainMismatch, treeGrid } from './params.js'
import { readTerrain } from './terrain.js'
import { Ground, cutToGround, liftToGround, buildingBases, segmentBases, levelLine, LEVEL, FACE_COLOUR } from './drape.js'
import { markingGeometry } from './markings.js'
import { HEIGHT_SOURCES } from './reader.js'
import { defaultFolder, entryLink, folderOf, listAddress, mapAddress, parentLink, readListing, sizeText } from './folders.js'

const root = document.documentElement
const state = { state: 'loading', error: null, counters: {}, renderer: null, sha256: null, file: null }
window.viewerState = state
root.dataset.state = 'loading'

const $ = id => document.getElementById(id)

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
  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true, stencil: true })
  renderer.setPixelRatio(1)
  renderer.setSize(window.innerWidth, window.innerHeight)
  document.body.appendChild(renderer.domElement)
  const gl = renderer.getContext()
  const info = gl.getExtension('WEBGL_debug_renderer_info')
  state.renderer = info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)
  return renderer
}

function ground (width, height, surface = null) {
  let geometry
  if (surface) {
    const mesh = surface.mesh()
    geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.BufferAttribute(mesh.positions, 3))
    geometry.setAttribute('color', new THREE.BufferAttribute(mesh.colours, 3, true))
    geometry.setIndex(new THREE.BufferAttribute(mesh.index, 1))
  } else {
    geometry = new THREE.PlaneGeometry(width, height)
    geometry.rotateX(-Math.PI / 2)
    geometry.translate(width / 2, 0, -height / 2)
  }
  // depth is written except where a trench's opening marked the stencil buffer
  const material = new THREE.MeshBasicMaterial({
    side: surface ? THREE.DoubleSide : THREE.FrontSide,
    // with terrain the colour, shaded by slope, comes per vertex from the ground mesh
    color: surface ? 0xffffff : 0xe9e6df,
    vertexColors: Boolean(surface),
    depthWrite: true,
    polygonOffset: true,
    polygonOffsetFactor: 4,
    polygonOffsetUnits: 4,
    stencilWrite: true,
    stencilRef: 1,
    stencilFunc: THREE.NotEqualStencilFunc,
    stencilWriteMask: 0,
    stencilFail: THREE.KeepStencilOp,
    stencilZFail: THREE.KeepStencilOp,
    stencilZPass: THREE.KeepStencilOp
  })
  const mesh = new THREE.Mesh(geometry, material)
  mesh.renderOrder = ORDER.ground
  return mesh
}

// A flat layer on the ground: drawn in its order, without writing depth.
function flatMaterial () {
  return new THREE.MeshBasicMaterial({ vertexColors: true, depthWrite: false, side: THREE.DoubleSide })
}

// The least sine of a line of sight's angle above the horizon that a pull is divided by.
const PULL_MIN_RISE = 0.25

// A level road on terrain (drape.js `levelLine`): drawn as a flat layer, every vertex moved
// toward the camera along its line of sight by its `pull` attribute (metres) divided by the
// sine of that line's angle above the horizon. A point moved along its own line of sight
// stays on the same pixel; only the depth test against the ground changes, so the slope a
// road lies on does not hide it while hills farther along the line of sight still do.
function pulledMaterial () {
  const material = flatMaterial()
  material.onBeforeCompile = shader => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float pull;')
      .replace('#include <project_vertex>', `#include <project_vertex>
  {
    vec3 toCamera = normalize(-mvPosition.xyz);
    vec3 upward = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
    float rise = max(dot(toCamera, upward), ${PULL_MIN_RISE.toFixed(2)});
    mvPosition.xyz += toCamera * min(pull / rise, 0.5 * length(mvPosition.xyz));
    gl_Position = projectionMatrix * mvPosition;
  }`)
  }
  material.customProgramCacheKey = () => 'pulled'
  return material
}

function waterLinePieces (layer, unit) {
  const out = []
  for (let f = 0; f < layer.featureCount; f++) {
    const half = (WATER_LINE_WIDTH[WATER_LINE_KINDS[layer.kind[f]]] || WATER_LINE_WIDTH.unknown) / 2 / unit
    for (let p = layer.partOffsets[f]; p < layer.partOffsets[f + 1]; p++) {
      for (let v = layer.vertexOffsets[p]; v < layer.vertexOffsets[p + 1] - 1; v++) out.push([layer.x[v], layer.y[v], layer.x[v + 1], layer.y[v + 1], half])
    }
  }
  return out
}

// One template tree, a cone on a short trunk, 8 m tall at size 1, drawn as instances.
function treeMesh (trees, unit, surface = null) {
  const cone = new THREE.ConeGeometry(2.2, 6, 7).toNonIndexed()
  cone.translate(0, 5, 0)
  const trunk = new THREE.CylinderGeometry(0.35, 0.35, 2, 5).toNonIndexed()
  trunk.translate(0, 1, 0)
  const positions = new Float32Array([...cone.attributes.position.array, ...trunk.attributes.position.array])
  const normals = new Float32Array([...cone.attributes.normal.array, ...trunk.attributes.normal.array])
  const colours = new Float32Array(positions.length)
  const coneVertices = cone.attributes.position.count
  for (let v = 0; v < positions.length / 3; v++) {
    const c = v < coneVertices ? TREE_COLOUR : TRUNK_COLOUR
    colours.set([c[0] / 255, c[1] / 255, c[2] / 255], 3 * v)
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3))
  geometry.setAttribute('color', new THREE.BufferAttribute(colours, 3))
  geometry.scale(TREE_HEIGHT_M / 8, TREE_HEIGHT_M / 8, TREE_HEIGHT_M / 8)
  const mesh = new THREE.InstancedMesh(geometry, new THREE.MeshLambertMaterial({ vertexColors: true }), trees.length)
  const matrix = new THREE.Matrix4()
  trees.forEach((t, n) => {
    matrix.makeScale(t.size, t.size, t.size)
    matrix.setPosition(t.x * unit, surface ? surface.heightAt(t.x * unit, t.y * unit) : 0, -t.y * unit)
    mesh.setMatrixAt(n, matrix)
  })
  mesh.instanceMatrix.needsUpdate = true
  mesh.renderOrder = ORDER.buildings
  mesh.frustumCulled = false
  return mesh
}

function geometryOf (data) {
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(data.positions, 3))
  geometry.setAttribute('color', new THREE.BufferAttribute(data.colours, 3, true))
  if (data.pulls) geometry.setAttribute('pull', new THREE.BufferAttribute(data.pulls, 1))
  geometry.setIndex(new THREE.BufferAttribute(data.index, 1))
  return geometry
}

// With terrain, ground ribbons and ground markings are drawn level (drape.js `levelLine`).
function levelOption (surface) {
  return {
    line: (xs, ys, half) => levelLine(xs, ys, surface, half),
    groundAt: (x, y) => surface.heightAt(x, y),
    face: LEVEL.face,
    faceColour: FACE_COLOUR
  }
}

// Roads and rail in a fixed number of meshes: the ground ribbons (sorted by level and
// class rank), the bodies (decks, ramps, trenches, portals), the piers, the openings of the
// trenches, and the ghost tunnels. A class is switched off by rebuilding the indices.
function segmentMeshes (layer, unit, header, params, surface = null) {
  const heights = (header.settings && header.settings.heights) || {}
  const data = segmentGeometry(layer, Array.from({ length: layer.featureCount }, (_, f) => f), unit, {
    showIndoor: params.indoor,
    thickness: heights.deck_thickness_m ?? DECK_THICKNESS_M,
    lightThickness: heights.light_deck_thickness_m ?? LIGHT_DECK_THICKNESS_M,
    base: surface ? f => segmentBases(layer, f, unit, surface) : undefined,
    groundAt: surface ? (x, y) => surface.heightAt(x, y) : undefined,
    level: surface ? levelOption(surface) : undefined
  })
  if (surface) {
    // ribbons are level (data.level); trench openings and ghost tunnels lie on the ground
    for (const name of ['openings', 'ghosts']) {
      if (data[name].triangles) data[name] = cutToGround(data[name], surface)
    }
  }
  const flat = new THREE.MeshBasicMaterial({ vertexColors: true, depthWrite: false, side: THREE.DoubleSide })
  const solid = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, side: THREE.DoubleSide })
  const ghost = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.45, depthWrite: false, side: THREE.DoubleSide })
  const mask = new THREE.MeshBasicMaterial({
    colorWrite: false,
    depthWrite: false,
    side: THREE.DoubleSide,
    stencilWrite: true,
    stencilRef: 1,
    stencilFunc: THREE.AlwaysStencilFunc,
    stencilZPass: THREE.ReplaceStencilOp
  })
  const meshes = {}
  let bytes = 0
  for (const [name, packed, material, order] of [
    surface ? ['ground', data.level, pulledMaterial(), ORDER.ribbons] : ['ground', data.ground, flat, ORDER.ribbons],
    ['bodies', data.bodies, solid, ORDER.raised],
    ['ghosts', data.ghosts, ghost, ORDER.ghosts],
    ['openings', data.openings, mask, ORDER.openings]
  ]) {
    if (!packed.triangles) continue
    const mesh = new THREE.Mesh(geometryOf(packed), material)
    mesh.renderOrder = order
    mesh.userData.packed = packed
    meshes[name] = mesh
    bytes += packed.positions.byteLength + packed.colours.byteLength + packed.index.byteLength + (packed.pulls ? packed.pulls.byteLength : 0)
  }
  if (meshes.ghosts) meshes.ghosts.visible = params.tunnels
  const box = new THREE.BoxGeometry(1, 1, 1).toNonIndexed()
  box.translate(0, 0.5, 0)
  const colours = new Float32Array(box.attributes.position.count * 3).fill(0.69)
  box.setAttribute('color', new THREE.BufferAttribute(colours, 3))
  const piers = new THREE.InstancedMesh(box, solid, Math.max(data.piers.length, 1))
  piers.renderOrder = ORDER.raised
  piers.frustumCulled = false
  bytes += data.piers.length * 16 * 4
  const classes = data.classes
    .map(c => ({ ...c, visible: true }))
    .sort((a, b) => (a.group === b.group ? b.rank - a.rank : a.group.localeCompare(b.group)) || a.name.localeCompare(b.name))
  const apply = hidden => {
    for (const mesh of Object.values(meshes)) {
      mesh.geometry.setIndex(new THREE.BufferAttribute(visibleIndex(mesh.userData.packed, hidden), 1))
    }
    const matrix = new THREE.Matrix4()
    const rotation = new THREE.Quaternion()
    const up = new THREE.Vector3(0, 1, 0)
    let n = 0
    for (const pier of data.piers) {
      if (hidden.has(pier.cls)) continue
      // the box's x along the deck, z across it; the deck runs at `angle` east of x, north up
      rotation.setFromAxisAngle(up, pier.angle)
      matrix.compose(new THREE.Vector3(pier.x, pier.bottom || 0, -pier.y), rotation, new THREE.Vector3(pier.along, pier.height, pier.across))
      piers.setMatrixAt(n++, matrix)
    }
    piers.count = n
    piers.instanceMatrix.needsUpdate = true
    for (const c of classes) c.visible = !hidden.has(c.id)
  }
  const switchOff = names => apply(hiddenIds(data.classes, names))
  switchOff(new Set(params.hide))
  return { meshes: [...Object.values(meshes), piers], ghosts: meshes.ghosts, classes, bytes, counts: data.counts, switchOff }
}

function showClassSwitches (segments, params) {
  const panel = $('classes')
  panel.innerHTML = '<summary>Roads and rail</summary>'
  const hidden = new Set(params.hide)
  for (const item of segments.classes) {
    const label = document.createElement('label')
    const box = document.createElement('input')
    box.type = 'checkbox'
    box.checked = item.visible
    box.addEventListener('change', () => {
      if (box.checked) hidden.delete(item.name)
      else hidden.add(item.name)
      segments.switchOff(hidden)
    })
    label.append(box, document.createTextNode(` ${item.group} ${item.name}`))
    panel.append(label)
  }
  const tunnels = document.createElement('label')
  const tunnelBox = document.createElement('input')
  tunnelBox.type = 'checkbox'
  tunnelBox.checked = params.tunnels
  tunnelBox.addEventListener('change', () => { if (segments.ghosts) segments.ghosts.visible = tunnelBox.checked })
  tunnels.append(tunnelBox, document.createTextNode(' tunnels (as ghosts)'))
  panel.append(tunnels)
  // terrain switches by loading the page again with or without ?terrain=1
  const terrain = document.createElement('label')
  const terrainBox = document.createElement('input')
  terrainBox.type = 'checkbox'
  terrainBox.checked = Boolean(params.terrain)
  terrainBox.addEventListener('change', () => {
    const address = new URL(window.location.href)
    if (terrainBox.checked) address.searchParams.set('terrain', '1')
    else address.searchParams.delete('terrain')
    window.location.assign(address.toString())
  })
  terrain.append(terrainBox, document.createTextNode(' terrain (reloads)'))
  panel.append(terrain)
  // road markings switch the same way, with or without ?markings=1
  const markings = document.createElement('label')
  const markingsBox = document.createElement('input')
  markingsBox.type = 'checkbox'
  markingsBox.checked = params.markings
  markingsBox.addEventListener('change', () => {
    const address = new URL(window.location.href)
    if (markingsBox.checked) address.searchParams.set('markings', '1')
    else address.searchParams.delete('markings')
    window.location.assign(address.toString())
  })
  markings.append(markingsBox, document.createTextNode(' road markings (reloads)'))
  panel.append(markings)
  const indoor = document.createElement('label')
  indoor.append(document.createTextNode(`indoor and covered: ${params.indoor ? 'shown' : 'hidden'} (?indoor=1)`))
  panel.append(indoor)
  panel.hidden = false
}

function buildingMeshes (layer, unit, mode, surface = null) {
  const bases = surface ? buildingBases(layer, unit, surface) : null
  const material = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, side: THREE.DoubleSide })
  const meshes = []
  let bytes = 0
  for (const [, features] of featuresByBlock(layer)) {
    const data = buildingGeometry(layer, features, unit, mode, bases)
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.BufferAttribute(data.positions, 3))
    geometry.setAttribute('color', new THREE.BufferAttribute(data.colours, 3, true))
    geometry.setIndex(new THREE.BufferAttribute(data.index, 1))
    bytes += data.positions.byteLength + data.colours.byteLength + data.index.byteLength
    const mesh = new THREE.Mesh(geometry, material)
    mesh.renderOrder = ORDER.buildings
    meshes.push(mesh)
  }
  return { meshes, bytes }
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

function keyboardFlight (camera, controls, onMove) {
  const held = new Set()
  window.addEventListener('keydown', e => { held.add(e.key.toLowerCase()) })
  window.addEventListener('keyup', e => { held.delete(e.key.toLowerCase()) })
  let last = performance.now()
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
    onMove()
  }
}

// The terrain file named by ?terrain=, checked against the city file it is to lie under.
async function loadTerrain (params, header) {
  const response = await fetch(params.terrain)
  if (!response.ok) throw new Error(`cannot load the terrain file ${params.terrain}: HTTP ${response.status}`)
  const terrain = await readTerrain(await response.arrayBuffer())
  const field = terrainMismatch(header, terrain.header)
  if (field) throw new Error(`the terrain file ${params.terrain} does not belong to this city file: ${field} differs`)
  checkTerrainStep(params.terrainStep, terrain.header.cell_m)
  return terrain
}

// The default folder from settings.json beside this module; without the file, the
// built-in one.
async function loadDefaultFolder () {
  const response = await fetch(new URL('./settings.json', import.meta.url))
  if (response.status === 404) return defaultFolder(null)
  if (!response.ok) throw new Error(`cannot load viewer/settings.json: HTTP ${response.status}`)
  return defaultFolder(await response.text())
}

// The list of a folder read from its server's listing: the folder's link in a field, an
// up link, its folders, and its maps with their sizes (one HEAD request each, filled in
// as they arrive) and a terrain link where a terrain file lies beside them.
async function showList (params) {
  const input = $('dir')
  $('counters').hidden = true
  $('maps').hidden = false
  $('dir-form').addEventListener('submit', e => {
    e.preventDefault()
    const link = input.value.trim()
    window.location.assign(link ? listAddress(link) : window.location.pathname)
  })
  const folder = params.dir || await loadDefaultFolder()
  input.value = folder
  let response
  try {
    response = await fetch(folder)
  } catch {
    // a refusal by another server and an unreachable one look the same to the page
    throw new Error(`cannot read the folder ${folder}: the server refused the read or could not be reached`)
  }
  if (!response.ok) throw new Error(`cannot read the folder ${folder}: HTTP ${response.status}`)
  const listing = readListing(await response.text())
  const entries = $('entries')
  const row = (...nodes) => {
    const item = document.createElement('li')
    item.append(...nodes)
    entries.append(item)
    return item
  }
  const link = (text, href, className = '') => {
    const a = document.createElement('a')
    a.textContent = text
    a.href = href
    if (className) a.className = className
    return a
  }
  const up = parentLink(folder, window.location.href)
  if (up) row(link('↑ up', listAddress(up)))
  for (const name of listing.folders) row(link(`${name}/`, listAddress(entryLink(folder, `${name}/`))))
  const sizes = []
  for (const map of listing.maps) {
    const file = entryLink(folder, map.file)
    const size = document.createElement('span')
    size.className = 'size'
    const item = row(link(map.name, mapAddress(file)), size)
    if (map.terrain) item.append(link('with terrain', mapAddress(file, true), 'terrain'))
    sizes.push([file, size])
  }
  $('empty').hidden = listing.folders.length + listing.maps.length > 0
  state.list = { folder, folders: listing.folders, maps: listing.maps.map(m => m.name) }
  state.state = 'list'
  root.dataset.state = 'list'
  for (const [file, cell] of sizes) {
    fetch(file, { method: 'HEAD' }).then(answer => {
      const length = answer.headers.get('content-length')
      if (answer.ok && length !== null && Number.isFinite(Number(length))) cell.textContent = sizeText(Number(length))
    }).catch(() => {})
  }
}

// The file named by ?file=, or, without it, the folder list and a file dropped onto it.
async function loadFile (params) {
  if (params.file) {
    const response = await fetch(params.file)
    if (!response.ok) throw new Error(`cannot load ${params.file}: HTTP ${response.status}`)
    return { name: params.file, buffer: await response.arrayBuffer() }
  }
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
        resolve({ name: file.name, buffer: await file.arrayBuffer() })
      }
    })
    showList(params).catch(fail)
  })
}

// Back to the list by the button in the top-left corner or the Escape key: the folder the
// file's link points into, or the default folder (the page without parameters) for a
// dropped file. No view option is carried. The button is not drawn with ?still=1.
function showBack (params) {
  const target = params.file ? listAddress(folderOf(params.file)) : window.location.pathname
  const leave = () => window.location.assign(target)
  window.addEventListener('keydown', e => { if (e.key === 'Escape') leave() })
  if (params.still) return
  const button = $('back')
  button.hidden = false
  button.addEventListener('click', leave)
  $('counters').style.left = `${Math.ceil(button.getBoundingClientRect().right) + 6}px`
}

// The credit, the licence link and the file's hash: in a strip at the bottom for
// screenshots (?still=1), otherwise behind a button in the bottom-right corner.
function showCredit (still) {
  const strip = $('strip')
  const button = $('about')
  if (still) {
    strip.hidden = false
    return
  }
  strip.classList.add('beside-button')
  button.hidden = false
  button.addEventListener('click', () => {
    strip.hidden = !strip.hidden
    button.setAttribute('aria-expanded', String(!strip.hidden))
  })
}

async function main () {
  const params = parseParams(window.location.search)
  const views = await loadViews()
  const { name, buffer } = await loadFile(params)
  showCredit(params.still)
  showBack(params)
  state.file = name
  state.sha256 = await sha256(buffer)
  const city = await readCity(buffer)
  const header = city.header
  const unit = header.unit_m
  const [mx, my] = header.m_per_degree
  const [west, south, east, north] = header.box
  const width = (east - west) * mx
  const height = (north - south) * my

  $('credit').textContent = header.attribution
  $('hash').textContent = `SHA-256 ${state.sha256}`
  let surface = null
  if (params.terrain) {
    const terrain = await loadTerrain(params, header)
    surface = new Ground(terrain, params.terrainStep)
    state.terrain = { file: params.terrain, sources: terrain.header.sources.map(s => s.key) }
    $('terrain-credit').textContent = `Terrain: ${terrain.header.attribution}`
    $('terrain-credit').hidden = false
  }
  // a flat layer's buffer, cut to the ground when there is terrain
  const onGround = data => (surface && data.triangles ? cutToGround(data, surface) : data)

  const renderer = makeRenderer()
  const scene = new THREE.Scene()
  scene.background = new THREE.Color(0xc9d6e3)
  scene.add(new THREE.HemisphereLight(0xffffff, 0x8a8478, 1.6))
  const sun = new THREE.DirectionalLight(0xffffff, 1.6)
  sun.position.set(-0.5, 1.0, 0.35)
  scene.add(sun)
  scene.add(ground(width, height, surface))

  const wanted = params.layers
  let geometryBytes = 0
  const buildings = city.layers.find(l => l.name === 'buildings')
  if (buildings && (!wanted || wanted.includes('buildings'))) {
    const { meshes, bytes } = buildingMeshes(buildings, unit, params.colour, surface)
    for (const mesh of meshes) scene.add(mesh)
    geometryBytes += bytes
  }
  const segments = city.layers.find(l => l.name === 'segments')
  if (segments && (!wanted || wanted.includes('segments'))) {
    const built = segmentMeshes(segments, unit, header, params, surface)
    for (const mesh of built.meshes) scene.add(mesh)
    geometryBytes += built.bytes
    state.segments = built.counts
    if (!params.still) showClassSwitches(built, params)
    if (params.markings) {
      // ground markings after the ribbons without depth (with terrain on the level roads,
      // pulled as they are); deck markings with the depth buffer, pushed toward the camera
      // by polygon offset so they win over the deck they lie on
      const points = city.layers.find(l => l.name === 'road_points') || null
      const data = markingGeometry(segments, points, unit, surface ? f => segmentBases(segments, f, unit, surface) : null, surface ? levelOption(surface) : null)
      const deckMaterial = new THREE.MeshBasicMaterial({ vertexColors: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, side: THREE.DoubleSide })
      const groundMarkings = surface ? [data.ground, pulledMaterial(), ORDER.markings] : [data.ground, flatMaterial(), ORDER.markings]
      for (const [packed, material, order] of [groundMarkings, [data.decks, deckMaterial, ORDER.raised + 1]]) {
        if (!packed.triangles) continue
        const mesh = new THREE.Mesh(geometryOf(packed), material)
        mesh.renderOrder = order
        scene.add(mesh)
        geometryBytes += packed.positions.byteLength + packed.colours.byteLength + packed.index.byteLength + (packed.pulls ? packed.pulls.byteLength : 0)
      }
      state.markings = data.counts
    }
  }
  for (const [name, build, order] of [['water_areas', waterAreaGeometry, ORDER.water], ['water_lines', waterLineGeometry, ORDER.water + 0.5]]) {
    const layer = city.layers.find(l => l.name === name)
    if (!layer || (wanted && !wanted.includes(name) && !wanted.includes('water'))) continue
    const data = onGround(build(layer, Array.from({ length: layer.featureCount }, (_, f) => f), unit))
    if (!data.triangles) continue
    const mesh = new THREE.Mesh(geometryOf(data), flatMaterial())
    mesh.renderOrder = order
    scene.add(mesh)
    geometryBytes += data.positions.byteLength + data.colours.byteLength + data.index.byteLength
  }
  const landUse = city.layers.find(l => l.name === 'land_use')
  if (landUse && layerDrawn(wanted, 'land_use')) {
    const all = Array.from({ length: landUse.featureCount }, (_, f) => f)
    for (const [surfaceKinds, order] of [[false, ORDER.landUseBase], [true, ORDER.landUseSurface]]) {
      const data = onGround(landUseGeometry(landUse, all, unit, surfaceKinds))
      if (!data.triangles) continue
      const mesh = new THREE.Mesh(geometryOf(data), flatMaterial())
      mesh.renderOrder = order
      scene.add(mesh)
      geometryBytes += data.positions.byteLength + data.colours.byteLength + data.index.byteLength
    }
  }
  const green = city.layers.find(l => l.name === 'green_areas')
  if (green && (!wanted || wanted.includes('green_areas') || wanted.includes('green'))) {
    const all = Array.from({ length: green.featureCount }, (_, f) => f)
    for (const [forest, order] of [[false, ORDER.green], [true, ORDER.forest]]) {
      const data = onGround(greenGeometry(green, all, unit, forest))
      if (!data.triangles) continue
      const mesh = new THREE.Mesh(geometryOf(data), flatMaterial())
      mesh.renderOrder = order
      scene.add(mesh)
      geometryBytes += data.positions.byteLength + data.colours.byteLength + data.index.byteLength
    }
    // the grid is the viewer's (?treestep=), counted from the file's origin; a
    // `tree_spacing` in an older file's header is not used
    const spacing = treeGrid(params.treeStep, header)
    {
      const tests = []
      const drawn = name => !wanted || wanted.includes(name) || (name.startsWith('water') && wanted.includes('water'))
      const layerOf = name => city.layers.find(l => l.name === name)
      const every = layer => Array.from({ length: layer.featureCount }, (_, f) => f)
      if (segments && drawn('segments')) tests.push(ribbonClearance(ribbonPieces(segments, every(segments), unit, new Set(params.hide), params.indoor)))
      for (const name of ['water_areas', 'buildings']) {
        const layer = layerOf(name)
        if (layer && drawn(name)) tests.push(polygonClearance(layer, every(layer)))
      }
      // no tree on a pitch, playground, plaza or parking lot, drawn or not
      if (landUse) tests.push(surfaceClearance(landUse))
      const waterLines = layerOf('water_lines')
      if (waterLines && drawn('water_lines')) tests.push(ribbonClearance(waterLinePieces(waterLines, unit)))
      const trees = placeTrees(green, all, spacing, (x, y) => tests.some(t => t(x, y)))
      if (trees.length) {
        scene.add(treeMesh(trees, unit, surface))
        geometryBytes += trees.length * 16 * 4
      }
      state.trees = trees.length
    }
  }
  const walls = city.layers.find(l => l.name === 'walls')
  if (walls && layerDrawn(wanted, 'walls')) {
    const built = wallGeometry(walls, Array.from({ length: walls.featureCount }, (_, f) => f), unit)
    const data = surface && built.triangles ? liftToGround(built, surface) : built
    if (data.triangles) {
      const material = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, side: THREE.DoubleSide })
      const mesh = new THREE.Mesh(geometryOf(data), material)
      mesh.renderOrder = ORDER.buildings
      scene.add(mesh)
      geometryBytes += data.positions.byteLength + data.colours.byteLength + data.index.byteLength
    }
    state.walls = data.walls
  }
  if (params.colour === 'height-source') showLegend()

  const camera = new THREE.PerspectiveCamera(45, window.innerWidth / window.innerHeight, 1, 100000)
  const areaKey = header.area && header.area.key
  let cam = params.cam
  if (params.view) cam = findView(views, areaKey, params.view).cam
  if (!cam) {
    const overview = views[areaKey] && views[areaKey].views.overview
    cam = overview ? overview.cam : { lon: (west + east) / 2, lat: (south + north) / 2, distance: 1.4 * Math.hypot(width, height), heading: 315, tilt: 45 }
  }
  const pose = cameraPose(cam, header.origin, header.m_per_degree, surface ? (x, y) => surface.heightAt(x, y) : null)
  camera.position.set(...pose.position)
  const controls = new MapControls(camera, renderer.domElement)
  controls.enableDamping = false
  controls.target.set(...pose.target)
  controls.maxPolarAngle = Math.PI / 2 - 0.02
  controls.update()

  const fly = keyboardFlight(camera, controls, () => controls.update())
  let frames = 0
  let fpsStart = performance.now()
  const counters = $('counters')
  function frame () {
    fly()
    const distance = camera.position.distanceTo(controls.target)
    camera.near = Math.max(1, distance / 1000)
    camera.far = Math.max(50000, distance * 20)
    camera.updateProjectionMatrix()
    renderer.render(scene, camera)
    frames++
    const now = performance.now()
    let fps = state.counters.fps
    if (now - fpsStart > 500) {
      fps = Math.round(frames * 1000 / (now - fpsStart))
      frames = 0
      fpsStart = now
    }
    state.counters = {
      fps,
      drawCalls: renderer.info.render.calls,
      triangles: renderer.info.render.triangles,
      geometryBytes
    }
    state.camera = { position: camera.position.toArray(), target: controls.target.toArray() }
    counters.textContent = [
      `fps ${params.still ? '–' : (fps ?? '…')}`,
      `draw calls ${state.counters.drawCalls}`,
      `triangles ${state.counters.triangles.toLocaleString('en-US')}`,
      `geometry ${(geometryBytes / 2 ** 20).toFixed(1)} MiB`
    ].join('  ·  ')
    requestAnimationFrame(frame)
  }
  window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight
    camera.updateProjectionMatrix()
    renderer.setSize(window.innerWidth, window.innerHeight)
  })
  requestAnimationFrame(() => {
    frame()
    requestAnimationFrame(() => {
      state.state = 'ready'
      root.dataset.state = 'ready'
    })
  })
}

window.addEventListener('error', e => fail(e.error || e.message))
window.addEventListener('unhandledrejection', e => fail(e.reason))
main().catch(fail)
