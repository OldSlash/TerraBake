// The viewer page: load a city file or a tile set, draw its layers, move around. Nothing
// more. Without ?file= it lists a folder of city files and tile sets (?dir=, or default_dir
// of settings.json) and each map is a link to the page's address for it; a map leads back
// to its folder's list. A tile set (?file=…/set.json, a grid strip with &strip=) is drawn
// from its tiles, named by the server's listing of the tile folder and each checked by its
// own header, merged into one layer per name (tiles.js), every vertex less one scene origin; a set wider than
// ?window= is loaded around the camera's target and loaded again when the target moves.
// Under `citybake serve` the folder list offers the bake panel (?bake=1, panel.js) and a
// map the button "New area here"; neither is drawn with ?still=1 or under another server.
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
import { buildingGeometry, featuresBySquare, SOURCE_COLOURS } from './mesh.js'
import { segmentGeometry, ribbonPieces, visibleIndex, hiddenIds, DECK_THICKNESS_M, LIGHT_DECK_THICKNESS_M } from './segments.js'
import { greenGeometry, placeTrees, ribbonClearance, polygonClearance, TREE_HEIGHT_M, TREE_COLOUR, TRUNK_COLOUR } from './green.js'
import { waterAreaGeometry, waterLineGeometry, WATER_LINE_WIDTH } from './water.js'
import { cliffGeometry, wallGeometry } from './walls.js'
import { infrastructureGeometry } from './infrastructure.js'
import { landUseGeometry, surfaceClearance } from './landuse.js'
import { ORDER } from './order.js'
import { CityLighting, palette } from './lighting.js'
import { ViewMotion } from './motion.js'
import { landscapeMaterial, landscapeSky, ReliefGrid } from './landscape.js'
import { WATER_LINE_KINDS } from './reader.js'
import { parseParams, findView, cameraPose, layerDrawn, checkTerrainStep, checkTileStep, terrainMismatch, treeGrid } from './params.js'
import { forwardOf, inverseOf } from './projection.js'
import { bakeServerInfo, showPanel } from './panel.js'
import { readTerrain, terrainTileMismatch, terrainAnchorProblem } from './terrain.js'
import { Ground, cutToGround, liftToGround, buildingBases, segmentBases, levelLine, mergeTerrainTiles, terrainBorderProblem, LEVEL, FACE_COLOUR } from './drape.js'
import { markingGeometry } from './markings.js'
import { HEIGHT_SOURCES } from './reader.js'
import { backFolder, defaultFolder, entryLink, listAddress, listEntries, mapAddress, parentLink, readListing, setFileLink, stripFolders, sizeText } from './folders.js'
import { readSet, tileFolder, tilesOfListing, chooseTiles, loadedWhole, windowMoved, sceneOrigin, fileOrigin, tileProblem, tileError, mergeLayers, setCredit, borderLines, gridTiles, tileRange, setArea, sceneCamera, terrainCredit, SetError } from './tiles.js'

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

// The ground: a plane over the extent, or the terrain's mesh; on a tile set's terrain one
// mesh per terrain tile, their border nodes shared bit for bit.
function ground (extent, surface = null) {
  const ranges = surface ? surface.tileRanges() : null
  if (ranges) {
    const group = new THREE.Group()
    for (const range of ranges) group.add(groundMesh(extent, surface, range))
    return group
  }
  return groundMesh(extent, surface)
}

function groundMesh (extent, surface = null, range = null) {
  let geometry
  if (surface) {
    const mesh = surface.mesh(undefined, range)
    geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.BufferAttribute(mesh.positions, 3))
    geometry.setAttribute('color', new THREE.BufferAttribute(mesh.colours, 3, true))
    geometry.setIndex(new THREE.BufferAttribute(mesh.index, 1))
  } else {
    const [west, south, east, north] = extent
    geometry = new THREE.PlaneGeometry(east - west, north - south)
    geometry.rotateX(-Math.PI / 2)
    geometry.translate((west + east) / 2, 0, -(south + north) / 2)
  }
  // depth is written except where a trench's opening marked the stencil buffer
  const material = new THREE.MeshBasicMaterial({
    side: surface ? THREE.DoubleSide : THREE.FrontSide,
    // with terrain the colour, shaded by slope, comes per vertex from the ground mesh
    color: surface ? 0xffffff : palette.ground,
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
function flatMaterial (color = 0xffffff) {
  return new THREE.MeshBasicMaterial({ color, vertexColors: true, depthWrite: false, side: THREE.DoubleSide })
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
      params.hide = [...hidden]
      segments.switchOff(hidden)
    })
    label.append(box, document.createTextNode(` ${item.group} ${item.name}`))
    panel.append(label)
  }
  const tunnels = document.createElement('label')
  const tunnelBox = document.createElement('input')
  tunnelBox.type = 'checkbox'
  tunnelBox.checked = params.tunnels
  tunnelBox.addEventListener('change', () => {
    params.tunnels = tunnelBox.checked
    if (segments.ghosts) segments.ghosts.visible = params.tunnels
  })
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

function buildingMeshes (layer, unit, mode, surface = null, origin = [0, 0]) {
  const bases = surface ? buildingBases(layer, unit, surface) : null
  const material = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, side: THREE.DoubleSide })
  const meshes = []
  let bytes = 0
  for (const [, features] of featuresBySquare(layer, unit, origin)) {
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

// The terrain file named by ?terrain=, checked against the city file it is to lie under:
// its system and extent, and the cells of the anchors beyond the city file's cuts.
async function loadTerrain (params, city) {
  const header = city.header
  const response = await fetch(params.terrain)
  if (!response.ok) throw new Error(`cannot load the terrain file ${params.terrain}: HTTP ${response.status}`)
  const terrain = await readTerrain(await response.arrayBuffer())
  const field = terrainMismatch(header, terrain.header)
  if (field) throw new Error(`the terrain file ${params.terrain} does not belong to this city file: ${field} differs`)
  const anchors = terrainAnchorProblem(city, terrain.header)
  if (anchors) throw new Error(`the terrain file ${params.terrain} does not answer its city file's anchors (${anchors}); bake the terrain again with \`citybake bake-terrain\``)
  checkTerrainStep(params.terrainStep, terrain.header.cell_m)
  return terrain
}

// The terrain tiles of a set under its loaded city tiles: the terrain tile beside each
// (`<i>_<j>.terrain.parquet` in the same folder), fetched and checked against its city tile
// (`system` and the five `tile` fields); then the shared borders of every two loaded
// neighbours compared. `held` reuses tiles loaded already.
async function loadTerrainTiles (set, chosen, cities, step, held = new Map()) {
  if (!set.hasTerrain) throw new SetError(`terrain: the set ${set.link} has no terrain tiles; bake them with \`citybake bake-terrain\``)
  checkTileStep(step, set.sizeM)
  const tiles = await Promise.all(chosen.map(async (entry, n) => {
    const key = `${entry.i},${entry.j}`
    if (held.has(key)) return held.get(key)
    const file = set.folder + entry.terrainFile
    const buffer = await fetchBuffer(file)
    let terrain
    try {
      terrain = await readTerrain(buffer)
    } catch (error) {
      throw new Error(`${file}: ${error.message}`)
    }
    const field = terrainTileMismatch(terrain.header, cities[n].header)
    if (field) throw new SetError(`the terrain tile ${file} does not belong to its city tile: ${field} differs`)
    const anchors = terrainAnchorProblem(cities[n], terrain.header)
    if (anchors) throw new SetError(`the terrain tile ${file} does not answer the anchors of its city tile (${anchors}); bake the terrain again with \`citybake bake-terrain\``)
    checkTerrainStep(step, terrain.header.cell_m)
    return { i: entry.i, j: entry.j, terrain }
  }))
  const problem = terrainBorderProblem(tiles)
  if (problem) throw new SetError(problem)
  return tiles
}

// The terrain state of a set: its set.json, the terrain tiles loaded and the source keys
// they list; the terrain credit from their attributions, each once, in the order of the tiles.
function setTerrainState (set, tiles) {
  const sources = [...new Set(tiles.flatMap(t => t.terrain.header.sources.map(s => s.key)))]
  const credit = terrainCredit(tiles.map(t => t.terrain.header.attribution))
  return { file: set.link, tiles: tiles.length, sources, credit }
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
  // a subfolder holding a readable set.json of a point set with a city part is a set; in a
  // folder holding the grid's set.json, every strip folder is a set (opened with &strip=)
  const readSetFile = async link => {
    const answer = await fetch(link)
    if (!answer.ok) return null
    return answer.json()
  }
  const sets = new Map()
  await Promise.all(listing.folders.map(async name => {
    const sub = entryLink(folder, `${name}/`)
    try {
      const json = await readSetFile(sub + 'set.json')
      if (!json || json.mode !== 'point') return
      const set = readSet(json, sub + 'set.json')
      sets.set(name, { terrain: set.hasTerrain })
    } catch {
      // a set.json that cannot be read: the subfolder is listed as a folder
    }
  }))
  if (listing.hasSet) {
    try {
      const json = await readSetFile(entryLink(folder, 'set.json'))
      if (json && json.mode === 'grid' && json.city && typeof json.city === 'object') {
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
      }
    } catch {
      // a grid set.json that cannot be read: its folders are listed as folders
    }
  }
  const entriesOf = listEntries(listing, sets)
  const up = parentLink(folder, window.location.href)
  if (up) row(link('↑ up', listAddress(up)))
  for (const name of entriesOf.folders) row(link(`${name}/`, listAddress(entryLink(folder, `${name}/`))))
  const sizes = []
  for (const map of entriesOf.maps) {
    if (map.kind === 'set') {
      const file = setFileLink(folder, map)
      const size = document.createElement('span')
      size.className = 'size'
      size.textContent = 'tile set'
      const item = row(link(map.name, mapAddress(file, false, map.strip), 'set'), size)
      if (map.terrain) item.append(link('with terrain', mapAddress(file, true, map.strip), 'terrain'))
      continue
    }
    const file = entryLink(folder, map.file)
    const size = document.createElement('span')
    size.className = 'size'
    const item = row(link(map.name, mapAddress(file)), size)
    if (map.terrain) item.append(link('with terrain', mapAddress(file, true), 'terrain'))
    sizes.push([file, size])
  }
  $('empty').hidden = entriesOf.folders.length + entriesOf.maps.length > 0
  state.list = { folder, folders: entriesOf.folders, maps: entriesOf.maps.map(m => m.name), sets: entriesOf.maps.filter(m => m.kind === 'set').map(m => m.name) }
  state.state = 'list'
  root.dataset.state = 'list'
  for (const [file, cell] of sizes) {
    fetch(file, { method: 'HEAD' }).then(answer => {
      const length = answer.headers.get('content-length')
      if (answer.ok && length !== null && Number.isFinite(Number(length))) cell.textContent = sizeText(Number(length))
    }).catch(() => {})
  }
  // the bake panel's button, only under the bake server and never in a screenshot
  if (!params.still) {
    const info = await bakeServerInfo()
    if (info) {
      $('bake-row').hidden = false
      state.bakeServer = true
    }
  }
}

// The bake panel (?bake=1), drawn only under `citybake serve` and never with ?still=1.
async function bakePanel (params) {
  $('counters').hidden = true
  if (params.still) throw new Error('the bake panel is not drawn with still=1')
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
        if (file.name === 'set.json') {
          fail(new SetError('a tile set is opened by its link (?file=…/set.json), not dropped onto the page: its tiles are fetched from beside its set.json'))
          return
        }
        resolve({ name: file.name, buffer: await file.arrayBuffer() })
      }
    })
    showList(params).catch(fail)
  })
}

// Back to the list by the button in the top-left corner or the Escape key: the folder the
// file's link points into, or the default folder (the page without parameters) for a
// dropped file. No view option is carried. The button is not drawn with ?still=1.
function showBack (params, motion) {
  const target = params.file ? listAddress(backFolder(params.file, params.strip)) : window.location.pathname
  const leave = () => window.location.assign(target)
  window.addEventListener('keydown', e => {
    if (e.key !== 'Escape' || e.defaultPrevented) return
    if (motion.mode) motion.stop()
    else leave()
  })
  if (params.still) return
  const button = $('back')
  button.hidden = false
  button.addEventListener('click', leave)
  $('counters').style.left = `${Math.ceil(button.getBoundingClientRect().right) + 6}px`
}

async function fetchBuffer (link) {
  let response
  try {
    response = await fetch(link)
  } catch {
    throw new Error(`cannot load ${link}: the server refused the read or could not be reached`)
  }
  if (!response.ok) throw new Error(`cannot load ${link}: HTTP ${response.status}`)
  return response.arrayBuffer()
}

// The chosen tiles of a set, each fetched, read and checked by its own header against its
// file name, its folder and the set (`tile`, `unit_m`, and `system`: a point set's from its
// set.json, a strip's that of its first tile read). Tiles held already are reused.
async function loadTiles (set, chosen, held = new Map()) {
  return Promise.all(chosen.map(async entry => {
    const key = `${entry.i},${entry.j}`
    if (held.has(key)) return held.get(key)
    const tile = set.folder + entry.file
    const buffer = await fetchBuffer(tile)
    let city
    try {
      city = await readCity(buffer)
    } catch (error) {
      throw new Error(`${tile}: ${error.message}`)
    }
    const field = tileProblem(city.header, entry, set)
    if (field) throw tileError(tile, set.link, field)
    return city
  }))
}

// A set opened by the link of its set.json: the set.json read and checked, the tiles of its
// folder named by the server's listing, the first of them read for the system of a strip (a
// point set's system is its set.json's).
async function openSet (link, buffer, strip) {
  let json
  try {
    json = JSON.parse(new TextDecoder().decode(buffer))
  } catch (error) {
    throw new SetError(`${link} is not valid JSON: ${error.message}`)
  }
  const set = { ...readSet(json, link, strip), link }
  set.folder = tileFolder(link, set)
  let answer
  try {
    answer = await fetch(set.folder)
  } catch {
    throw new Error(`cannot read the folder ${set.folder}: the server refused the read or could not be reached`)
  }
  if (!answer.ok) throw new Error(`cannot read the folder ${set.folder}: HTTP ${answer.status}`)
  set.tiles = tilesOfListing(readListing(await answer.text()), set.folder)
  set.held = new Map()
  if (!set.system) {
    const [first] = await loadTiles(set, [set.tiles[0]])
    set.system = first.header.system
    set.held.set(`${set.tiles[0].i},${set.tiles[0].j}`, first)
  }
  return set
}

// The tile border lines in the scene: one LineSegments mesh over the flat layers, without
// writing depth, so that whatever stands hides it; on terrain each line follows the ground.
function borderMesh (lines, unit, surface = null) {
  const positions = []
  const step = 20
  for (const [x0, y0, x1, y1] of lines) {
    const ax = x0 * unit
    const ay = y0 * unit
    const bx = x1 * unit
    const by = y1 * unit
    const n = surface ? Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / step)) : 1
    for (let k = 0; k < n; k++) {
      const px = ax + (bx - ax) * k / n
      const py = ay + (by - ay) * k / n
      const qx = ax + (bx - ax) * (k + 1) / n
      const qy = ay + (by - ay) * (k + 1) / n
      positions.push(px, surface ? surface.heightAt(px, py) + 0.3 : 0.05, -py, qx, surface ? surface.heightAt(qx, qy) + 0.3 : 0.05, -qy)
    }
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(positions), 3))
  const mesh = new THREE.LineSegments(geometry, new THREE.LineBasicMaterial({ color: 0xd0247a, depthWrite: false }))
  mesh.renderOrder = ORDER.markings + 1
  mesh.frustumCulled = false
  return mesh
}

// Every mesh of the merged layers in one group, coordinates less the scene origin (units).
function buildMap (layers, header, unit, origin, surface, params, extent, borders) {
  const group = new THREE.Group()
  const add = mesh => group.add(mesh)
  const floor = ground(extent, surface)
  const offset = origin.map(x => x * unit)
  const grid = surface ? new ReliefGrid(surface) : null
  grid?.enable(params.relief)
  group.userData.relief = grid
  if (surface) floor.traverse(mesh => {
    if (mesh.isMesh) landscapeMaterial(mesh.material, 'ground', offset, params.relief, grid)
  })
  add(floor)
  const wanted = params.layers
  const result = { group, geometryBytes: 0, segments: null, markings: null, trees: null, walls: null, infrastructure: null }
  const layerOf = name => layers.find(l => l.name === name)
  // a flat layer's buffer, cut to the ground when there is terrain
  const onGround = data => (surface && data.triangles ? cutToGround(data, surface) : data)
  const buildings = layerOf('buildings')
  if (buildings && (!wanted || wanted.includes('buildings'))) {
    const { meshes, bytes } = buildingMeshes(buildings, unit, params.colour, surface, origin)
    for (const mesh of meshes) add(mesh)
    result.geometryBytes += bytes
  }
  const segments = layerOf('segments')
  if (segments && (!wanted || wanted.includes('segments'))) {
    const built = segmentMeshes(segments, unit, header, params, surface)
    for (const mesh of built.meshes) add(mesh)
    result.geometryBytes += built.bytes
    result.segments = built
    if (params.markings) {
      // ground markings after the ribbons without depth (with terrain on the level roads,
      // pulled as they are); deck markings with the depth buffer, pushed toward the camera
      // by polygon offset so they win over the deck they lie on
      const points = layerOf('road_points') || null
      const data = markingGeometry(segments, points, unit, surface ? f => segmentBases(segments, f, unit, surface) : null, surface ? levelOption(surface) : null)
      const deckMaterial = new THREE.MeshBasicMaterial({ vertexColors: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, side: THREE.DoubleSide })
      const groundMarkings = surface ? [data.ground, pulledMaterial(), ORDER.markings] : [data.ground, flatMaterial(), ORDER.markings]
      for (const [packed, material, order] of [groundMarkings, [data.decks, deckMaterial, ORDER.raised + 1]]) {
        if (!packed.triangles) continue
        const mesh = new THREE.Mesh(geometryOf(packed), material)
        mesh.renderOrder = order
        add(mesh)
        result.geometryBytes += packed.positions.byteLength + packed.colours.byteLength + packed.index.byteLength + (packed.pulls ? packed.pulls.byteLength : 0)
      }
      result.markings = data.counts
    }
  }
  for (const [name, build, order] of [['water_areas', waterAreaGeometry, ORDER.water], ['water_lines', waterLineGeometry, ORDER.water + 0.5]]) {
    const layer = layerOf(name)
    if (!layer || (wanted && !wanted.includes(name) && !wanted.includes('water'))) continue
    const data = onGround(build(layer, Array.from({ length: layer.featureCount }, (_, f) => f), unit))
    if (!data.triangles) continue
    const material = landscapeMaterial(flatMaterial(palette.water), 'water', offset, params.water)
    const mesh = new THREE.Mesh(geometryOf(data), material)
    mesh.renderOrder = order
    add(mesh)
    result.geometryBytes += data.positions.byteLength + data.colours.byteLength + data.index.byteLength
  }
  const landUse = layerOf('land_use')
  if (landUse && layerDrawn(wanted, 'land_use')) {
    const all = Array.from({ length: landUse.featureCount }, (_, f) => f)
    for (const [surfaceKinds, order] of [[false, ORDER.landUseBase], [true, ORDER.landUseSurface]]) {
      const data = onGround(landUseGeometry(landUse, all, unit, surfaceKinds))
      if (!data.triangles) continue
      const material = flatMaterial(surfaceKinds ? undefined : palette.land)
      if (surface && !surfaceKinds) landscapeMaterial(material, 'land', offset, params.relief, grid)
      const mesh = new THREE.Mesh(geometryOf(data), material)
      mesh.renderOrder = order
      add(mesh)
      result.geometryBytes += data.positions.byteLength + data.colours.byteLength + data.index.byteLength
    }
  }
  const green = layerOf('green_areas')
  if (green && (!wanted || wanted.includes('green_areas') || wanted.includes('green'))) {
    const all = Array.from({ length: green.featureCount }, (_, f) => f)
    for (const [forest, order] of [[false, ORDER.green], [true, ORDER.forest]]) {
      const data = onGround(greenGeometry(green, all, unit, forest))
      if (!data.triangles) continue
      const material = flatMaterial(palette.green)
      if (surface) landscapeMaterial(material, forest ? 'forest' : 'meadow', offset, params.relief, grid)
      const mesh = new THREE.Mesh(geometryOf(data), material)
      mesh.renderOrder = order
      add(mesh)
      result.geometryBytes += data.positions.byteLength + data.colours.byteLength + data.index.byteLength
    }
    let instances = null
    result.setTrees = enabled => {
      if (instances) {
        instances.removeFromParent()
        disposeGroup(instances)
        result.geometryBytes -= result.trees * 16 * 4
        instances = null
      }
      result.trees = 0
      if (enabled) {
        // the grid is the viewer's (?treestep=), counted from the system's origin whatever the
        // scene origin; a `tree_spacing` in an older file's header is not used
        const spacing = treeGrid(params.treeStep, header)
        const tests = []
        const drawn = name => !wanted || wanted.includes(name) || (name.startsWith('water') && wanted.includes('water'))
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
        const trees = placeTrees(green, all, spacing, (x, y) => tests.some(t => t(x, y)), origin)
        if (trees.length) {
          instances = treeMesh(trees, unit, surface)
          add(instances)
          result.geometryBytes += trees.length * 16 * 4
        }
        result.trees = trees.length
      }
      result.solids = shadowCasters(group)
    }
  }
  const walls = layerOf('walls')
  if (walls && layerDrawn(wanted, 'walls')) {
    const every = Array.from({ length: walls.featureCount }, (_, f) => f)
    // cliffs: a band on the ground, drawn like a flat layer
    const cliffs = onGround(cliffGeometry(walls, every, unit))
    if (cliffs.triangles) {
      const mesh = new THREE.Mesh(geometryOf(cliffs), flatMaterial())
      mesh.renderOrder = ORDER.cliffs
      add(mesh)
      result.geometryBytes += cliffs.positions.byteLength + cliffs.colours.byteLength + cliffs.index.byteLength
    }
    const built = wallGeometry(walls, every, unit)
    const data = surface && built.triangles ? liftToGround(built, surface) : built
    if (data.triangles) {
      const material = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, side: THREE.DoubleSide })
      const mesh = new THREE.Mesh(geometryOf(data), material)
      mesh.renderOrder = ORDER.buildings
      add(mesh)
      result.geometryBytes += data.positions.byteLength + data.colours.byteLength + data.index.byteLength
    }
    result.walls = data.walls
  }
  const infrastructure = layerOf('infrastructure')
  if (infrastructure && layerDrawn(wanted, 'infrastructure')) {
    // only the large structures are drawn (infrastructure.js); the rest is read and counted
    const built = infrastructureGeometry(infrastructure, unit)
    const flat = onGround(built.flat)
    if (flat.triangles) {
      const mesh = new THREE.Mesh(geometryOf(flat), flatMaterial())
      mesh.renderOrder = ORDER.infrastructure
      add(mesh)
      result.geometryBytes += flat.positions.byteLength + flat.colours.byteLength + flat.index.byteLength
    }
    for (const part of [built.lines, built.towers]) {
      const data = surface && part.triangles ? liftToGround(part, surface) : part
      if (!data.triangles) continue
      const material = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, side: THREE.DoubleSide })
      const mesh = new THREE.Mesh(geometryOf(data), material)
      mesh.renderOrder = ORDER.buildings
      add(mesh)
      result.geometryBytes += data.positions.byteLength + data.colours.byteLength + data.index.byteLength
    }
    result.infrastructure = built.counts
  }
  if (params.tiles && borders && borders.length) add(borderMesh(borders, unit, surface))
  result.ground = floor
  if (result.setTrees) result.setTrees(params.trees)
  else result.solids = shadowCasters(group)
  return result
}

function shadowCasters (group) {
  return group.children.filter(mesh => mesh.material?.isMeshLambertMaterial && mesh.renderOrder === ORDER.raised)
}

function disposeGroup (group) {
  group.userData.relief?.enable(false)
  group.traverse(object => {
    if (object.isInstancedMesh) object.dispose()
    if (object.geometry) object.geometry.dispose()
    if (object.material) for (const m of [].concat(object.material)) m.dispose()
  })
}

async function main () {
  const params = parseParams(window.location.search)
  if (params.bake) return bakePanel(params)
  const views = await loadViews()
  // a set: its set.json by its link, its tiles from the listing of their folder; a file: its
  // bytes by its link or dropped
  let set = null
  let source
  if (params.set) {
    const buffer = await fetchBuffer(params.file)
    set = await openSet(params.file, buffer, params.strip)
    source = { name: params.file, buffer }
  } else {
    source = await loadFile(params)
  }
  state.file = source.name
  state.sha256 = await sha256(source.buffer)

  // what the set's set.json and tiles or the file's header say of the system, the unit and the area
  let header = null
  let cities = null
  let chosen = null
  let whole = true
  let areaKey
  let unit
  let system
  if (set) {
    unit = set.unitM
    system = set.system
    areaKey = setArea(set, params.file, params.view)
  } else {
    cities = [await readCity(source.buffer)]
    header = cities[0].header
    unit = header.unit_m
    system = header.system
    areaKey = header.area && header.area.key
  }
  // the reader refused a file without `system` and `extent_m`; vertices are used as they
  // are, only a camera given in degrees goes through the projection
  const forward = forwardOf(system)

  // the camera in metres from the system's origin: ?cam=, a named view, the area's
  // overview, or else the centre of the loaded tiles (of the file's extent)
  let cam = params.cam
  if (params.view) cam = findView(views, areaKey, params.view).cam
  if (!cam && areaKey && views[areaKey] && views[areaKey].views.overview) cam = views[areaKey].views.overview.cam
  const targetOf = c => (c.x !== undefined ? [c.x, c.y] : forward(c.lon, c.lat))

  let origin
  let extentOf = null
  if (set) {
    whole = loadedWhole(set.tiles, set.sizeM, params.window)
    const [i0, i1, j0, j1] = tileRange(set.tiles)
    const centre = [(i0 + i1 + 1) / 2 * set.sizeM, (j0 + j1 + 1) / 2 * set.sizeM]
    chosen = chooseTiles(set.tiles, set.sizeM, params.window, cam ? targetOf(cam) : centre)
    if (!chosen.length) throw new SetError(`no tile of the set ${params.file} lies within the window around the camera's target`)
    cities = await loadTiles(set, chosen, set.held)
    header = cities[0].header
    origin = sceneOrigin(chosen, set.edge)
    extentOf = tiles => {
      const [a0, a1, b0, b1] = tileRange(tiles)
      return [a0 * set.sizeM, b0 * set.sizeM, (a1 + 1) * set.sizeM, (b1 + 1) * set.sizeM]
    }
  } else {
    origin = fileOrigin(header)
  }
  const originM = o => [o[0] * unit, o[1] * unit]
  const sceneExtent = (extent, o) => [extent[0] - o[0] * unit, extent[1] - o[1] * unit, extent[2] - o[0] * unit, extent[3] - o[1] * unit]
  const bordersOf = (tiles, o) => {
    if (set) return borderLines(tiles, set.edge, o)
    if (header.tile_grid) return borderLines(gridTiles(header), Math.round(header.tile_grid.size_m / unit), o)
    if (header.tile) return borderLines([{ i: header.tile.i, j: header.tile.j }], Math.round(header.tile.size_m / unit), o)
    return []
  }
  const creditOf = list => (set ? setCredit(list.map(c => c.header.attribution)) : header.attribution)

  let surface = null
  let terrainTiles = null
  if (params.terrain && set) {
    terrainTiles = await loadTerrainTiles(set, chosen, cities, params.terrainStep)
    surface = new Ground(mergeTerrainTiles(terrainTiles, set.sizeM), params.terrainStep, originM(origin))
    state.terrain = setTerrainState(set, terrainTiles)
  } else if (params.terrain) {
    const terrain = await loadTerrain(params, cities[0])
    surface = new Ground(terrain, params.terrainStep, originM(origin))
    state.terrain = { file: params.terrain, sources: terrain.header.sources.map(s => s.key) }
  }

  const renderer = makeRenderer()
  const scene = new THREE.Scene()
  const lighting = new CityLighting(scene, renderer)
  const setSky = landscapeSky(scene)
  setSky(Boolean(surface) && params.relief)

  let extent = sceneExtent(set ? extentOf(chosen) : header.extent_m, origin)
  let map = buildMap(mergeLayers(cities, origin), header, unit, origin, surface, params, extent, bordersOf(chosen || [], origin))
  scene.add(map.group)
  lighting.attach(map, params.shadows)
  const record = () => {
    state.origin = origin
    // the ground plane's rectangle in metres from the system's origin
    state.extent = [extent[0] + origin[0] * unit, extent[1] + origin[1] * unit, extent[2] + origin[0] * unit, extent[3] + origin[1] * unit]
    state.tiles = set ? { loaded: chosen.map(t => [t.i, t.j]), whole, window: params.window, origin } : null
    state.credit = creditOf(cities)
    if (map.segments) state.segments = map.segments.counts
    if (map.markings) state.markings = map.markings
    if (map.trees !== null) state.trees = map.trees
    if (map.walls !== null) state.walls = map.walls
    if (map.infrastructure !== null) state.infrastructure = map.infrastructure
  }
  record()
  function syncControls () {
    if (params.still) return
    $('classes').hidden = !map.segments
    if (map.segments) showClassSwitches(map.segments, params)
    $('assemble').hidden = Boolean(surface) || !(chosen?.length > 1)
    $('shadows').disabled = !map.solids.length
    $('relief').parentElement.hidden = !surface
    $('water').parentElement.hidden = !map.group.children.some(m => m.material?.userData.effect === 'water')
    $('trees').parentElement.hidden = !map.setTrees
  }
  syncControls()
  if (params.colour === 'height-source') showLegend()

  const camera = new THREE.PerspectiveCamera(45, window.innerWidth / window.innerHeight, 1, 100000)
  const [ox, oy] = originM(origin)
  const groundAt = surface ? (x, y) => surface.heightAt(x, y) : null
  let pose
  if (cam) {
    pose = cameraPose(sceneCamera(cam, forward, [ox, oy]), forward, groundAt)
  } else {
    const [west, south, east, north] = extent
    pose = cameraPose({ x: (west + east) / 2, y: (south + north) / 2, distance: 1.4 * Math.hypot(east - west, north - south), heading: 315, tilt: 45 }, forward, groundAt)
  }
  camera.position.set(...pose.position)
  const controls = new MapControls(camera, renderer.domElement)
  controls.enableDamping = false
  controls.target.set(...pose.target)
  controls.maxPolarAngle = Math.PI / 2 - 0.02
  controls.update()

  // a set wider than the window: the tiles around the target loaded again when it has moved
  // more than a quarter of the window, the old picture kept until the new one is built
  let chosenAt = set && !whole ? [controls.target.x + ox, -controls.target.z + oy] : null
  let loading = false
  const moveWindow = async target => {
    loading = true
    try {
      const next = chooseTiles(set.tiles, set.sizeM, params.window, target)
      if (!next.length) return
      const held = new Map([...set.held, ...chosen.map((t, k) => [`${t.i},${t.j}`, cities[k]])])
      const nextCities = await loadTiles(set, next, held)
      const nextOrigin = sceneOrigin(next, set.edge)
      const nextExtent = sceneExtent(extentOf(next), nextOrigin)
      let nextSurface = surface
      let nextTerrain = terrainTiles
      if (terrainTiles) {
        const heldTerrain = new Map(terrainTiles.map(t => [`${t.i},${t.j}`, t]))
        nextTerrain = await loadTerrainTiles(set, next, nextCities, params.terrainStep, heldTerrain)
        nextSurface = new Ground(mergeTerrainTiles(nextTerrain, set.sizeM), params.terrainStep, originM(nextOrigin))
      }
      const nextMap = buildMap(mergeLayers(nextCities, nextOrigin), nextCities[0].header, unit, nextOrigin, nextSurface, params, nextExtent, bordersOf(next, nextOrigin))
      // the camera moves by the change of origin, so that the picture stays where it was
      const dx = (origin[0] - nextOrigin[0]) * unit
      const dy = (origin[1] - nextOrigin[1]) * unit
      camera.position.x += dx
      camera.position.z -= dy
      controls.target.x += dx
      controls.target.z -= dy
      controls.update()
      lighting.attach(nextMap, params.shadows)
      scene.remove(map.group)
      disposeGroup(map.group)
      scene.add(nextMap.group)
      chosen = next
      cities = nextCities
      if (nextTerrain) {
        terrainTiles = nextTerrain
        surface = nextSurface
        state.terrain = setTerrainState(set, terrainTiles)
      }
      origin = nextOrigin
      extent = nextExtent
      map = nextMap
      chosenAt = target
      record()
      syncControls()
      invalidate()
    } catch (error) {
      fail(error)
    } finally {
      loading = false
    }
  }

  // Only active navigation and explicitly requested motion need more frames.
  let pending = false
  function invalidate () {
    if (pending) return
    pending = true
    requestAnimationFrame(frame)
  }
  const fly = keyboardFlight(camera, controls, invalidate)
  controls.addEventListener('change', invalidate)
  const motion = new ViewMotion(scene, camera, controls, invalidate, disposeGroup)
  showBack(params, motion)
  if (!params.still) {
    $('view-tools').hidden = false
    for (const key of ['shadows', 'relief', 'water', 'trees']) {
      $(key).checked = params[key]
      $(key).addEventListener('change', event => {
        motion.stop()
        const enabled = params[key] = event.target.checked
        if (key === 'relief') {
          setSky(enabled)
          map.group.userData.relief.enable(enabled)
        }
        if (key === 'trees') {
          lighting.detach()
          map.setTrees(enabled)
          state.trees = map.trees
          $('shadows').disabled = !map.solids.length
        }
        if (key === 'shadows' || key === 'trees') lighting.attach(map, params.shadows)
        else map.group.traverse(mesh => {
          if (mesh.material?.userData.effect === key) mesh.material.setDetail(enabled)
        })
        const url = new URL(location.href)
        if (enabled === (key === 'trees')) url.searchParams.delete(key)
        else url.searchParams.set(key, enabled ? '1' : '0')
        history.replaceState(history.state, '', url)
        invalidate()
      })
    }
    $('flyover').addEventListener('click', () => motion.fly(extent))
    $('assemble').addEventListener('click', () => {
      if (loading || surface || !chosen) return
      motion.assemble(map.group, chosen, extent, set.sizeM, i => {
        const tile = cities[i]
        const area = sceneExtent(extentOf([chosen[i]]), origin)
        return buildMap(mergeLayers([tile], origin), tile.header, unit, origin, null, params, area, []).group
      })
    })
    controls.addEventListener('start', () => motion.stop())
    window.addEventListener('keydown', event => {
      if (['w', 'a', 's', 'd', 'q', 'e'].includes(event.key.toLowerCase())) motion.stop()
    })
  }
  $('classes').addEventListener('change', () => {
    motion.stop()
    lighting.invalidate()
    invalidate()
  })
  renderer.domElement.addEventListener('webglcontextrestored', () => {
    lighting.attach(map, params.shadows)
    invalidate()
  })
  document.addEventListener('visibilitychange', () => { if (!document.hidden) invalidate() })
  let frames = 0
  let fpsStart = performance.now()
  let lastDraw = fpsStart
  const counters = $('counters')
  function frame (time) {
    pending = false
    fly()
    motion.step(time, surface)
    if (chosenAt && !loading && !motion.assembling) {
      const [cx, cy] = originM(origin)
      const target = [controls.target.x + cx, -controls.target.z + cy]
      if (windowMoved(chosenAt, target, params.window)) moveWindow(target)
    }
    const distance = camera.position.distanceTo(controls.target)
    lighting.update(controls.target, distance, map.group.visible)
    camera.near = Math.max(1, distance / 1000)
    camera.far = Math.max(50000, distance * 20)
    camera.updateProjectionMatrix()
    renderer.render(scene, camera)
    const now = performance.now()
    let fps = state.counters.fps
    if (now - lastDraw > 500) {
      fpsStart = now
      frames = 0
      fps = null
    }
    lastDraw = now
    frames++
    if (now - fpsStart > 500) {
      fps = Math.round(frames * 1000 / (now - fpsStart))
      frames = 0
      fpsStart = now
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
    const text = [
      `fps ${params.still ? '–' : (fps ?? '…')}`,
      `draw calls ${state.counters.drawCalls}`,
      `triangles ${state.counters.triangles.toLocaleString('en-US')}`,
      `geometry ${(map.geometryBytes / 2 ** 20).toFixed(1)} MiB`
    ].join('  ·  ')
    if (counters.textContent !== text) counters.textContent = text
  }
  window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight
    camera.updateProjectionMatrix()
    renderer.setSize(window.innerWidth, window.innerHeight)
    invalidate()
  })
  invalidate()
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      state.state = 'ready'
      root.dataset.state = 'ready'
      // the camera's target in metres from the system's origin, at the time of the click
      const targetOf = () => {
        const [cx, cy] = originM(origin)
        return [controls.target.x + cx, -controls.target.z + cy]
      }
      showNewArea(params, targetOf, system).catch(fail)
    })
  })
}

window.addEventListener('error', e => fail(e.error || e.message))
window.addEventListener('unhandledrejection', e => fail(e.reason))
main().catch(fail)
