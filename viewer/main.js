// The viewer page: load a city file, draw its layers, move around. Nothing more.
//
// Drawing order (renderOrder): the ground first, then flat layers by kind and rank, none
// writing depth; then buildings and raised bridge stretches, which use the depth buffer.
// A ray that meets the ground cannot meet a building behind it, so flat layers never need
// depth against buildings, only an order among themselves.
import * as THREE from 'three'
import { MapControls } from './vendor/three/controls/MapControls.js'
import { readCity } from './reader.js'
import { buildingGeometry, featuresByBlock, SOURCE_COLOURS } from './mesh.js'
import { segmentGeometry, ribbonPieces } from './segments.js'
import { greenGeometry, placeTrees, ribbonClearance, polygonClearance, TREE_HEIGHT_M, TREE_COLOUR, TRUNK_COLOUR } from './green.js'
import { waterAreaGeometry, waterLineGeometry, WATER_LINE_WIDTH } from './water.js'
import { WATER_LINE_KINDS } from './reader.js'
import { parseParams, findView, cameraPose } from './params.js'
import { HEIGHT_SOURCES } from './reader.js'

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
  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true })
  renderer.setPixelRatio(1)
  renderer.setSize(window.innerWidth, window.innerHeight)
  document.body.appendChild(renderer.domElement)
  const gl = renderer.getContext()
  const info = gl.getExtension('WEBGL_debug_renderer_info')
  state.renderer = info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)
  return renderer
}

function ground (width, height) {
  const geometry = new THREE.PlaneGeometry(width, height)
  geometry.rotateX(-Math.PI / 2)
  geometry.translate(width / 2, 0, -height / 2)
  const material = new THREE.MeshBasicMaterial({
    color: 0xe9e6df,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: 4,
    polygonOffsetUnits: 4
  })
  const mesh = new THREE.Mesh(geometry, material)
  mesh.renderOrder = ORDER.ground
  return mesh
}

const ORDER = { ground: 0, green: 1, forest: 2, water: 3, ribbons: 10, raised: 100, buildings: 100 }

// A flat layer on the ground: drawn in its order, without writing depth.
function flatMaterial () {
  return new THREE.MeshBasicMaterial({ vertexColors: true, depthWrite: false, side: THREE.DoubleSide })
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
function treeMesh (trees, unit) {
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
    matrix.setPosition(t.x * unit, 0, -t.y * unit)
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
  geometry.setIndex(new THREE.BufferAttribute(data.index, 1))
  return geometry
}

// One ground mesh and one raised mesh per class, so that a class can be switched off.
function segmentMeshes (layer, unit, hidden) {
  const features = Array.from({ length: layer.featureCount }, (_, f) => f)
  const { byClass, counts } = segmentGeometry(layer, features, unit, new Set())
  const flat = new THREE.MeshBasicMaterial({ vertexColors: true, depthWrite: false, side: THREE.DoubleSide })
  const raised = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide })
  const classes = []
  let bytes = 0
  for (const [name, data] of byClass) {
    const meshes = []
    if (data.ground.triangles) {
      const mesh = new THREE.Mesh(geometryOf(data.ground), flat)
      mesh.renderOrder = ORDER.ribbons + data.rank
      meshes.push(mesh)
    }
    if (data.raised.triangles) {
      const mesh = new THREE.Mesh(geometryOf(data.raised), raised)
      mesh.renderOrder = ORDER.raised
      meshes.push(mesh)
    }
    for (const part of [data.ground, data.raised]) bytes += part.positions.byteLength + part.colours.byteLength + part.index.byteLength
    const visible = !hidden.has(name) && !hidden.has(data.group)
    for (const mesh of meshes) mesh.visible = visible
    classes.push({ name, group: data.group, rank: data.rank, meshes, visible })
  }
  classes.sort((a, b) => (a.group === b.group ? b.rank - a.rank : a.group.localeCompare(b.group)) || a.name.localeCompare(b.name))
  return { classes, bytes, counts }
}

function showClassSwitches (classes, onChange) {
  const panel = $('classes')
  panel.innerHTML = '<summary>Roads and rail</summary>'
  for (const item of classes) {
    const label = document.createElement('label')
    const box = document.createElement('input')
    box.type = 'checkbox'
    box.checked = item.visible
    box.addEventListener('change', () => {
      for (const mesh of item.meshes) mesh.visible = box.checked
      onChange()
    })
    label.append(box, document.createTextNode(` ${item.group} ${item.name}`))
    panel.append(label)
  }
  panel.hidden = false
}

function buildingMeshes (layer, unit, mode) {
  const material = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, side: THREE.DoubleSide })
  const meshes = []
  let bytes = 0
  for (const [, features] of featuresByBlock(layer)) {
    const data = buildingGeometry(layer, features, unit, mode)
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

async function loadFile (params) {
  if (params.file) {
    const response = await fetch(params.file)
    if (!response.ok) throw new Error(`cannot load ${params.file}: HTTP ${response.status}`)
    return { name: params.file, buffer: await response.arrayBuffer() }
  }
  $('hint').hidden = false
  return new Promise(resolve => {
    window.addEventListener('dragover', e => e.preventDefault())
    window.addEventListener('drop', async e => {
      e.preventDefault()
      const file = e.dataTransfer.files[0]
      if (file) {
        $('hint').hidden = true
        resolve({ name: file.name, buffer: await file.arrayBuffer() })
      }
    })
  })
}

async function main () {
  const params = parseParams(window.location.search)
  const views = await loadViews()
  const { name, buffer } = await loadFile(params)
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

  const renderer = makeRenderer()
  const scene = new THREE.Scene()
  scene.background = new THREE.Color(0xc9d6e3)
  scene.add(new THREE.HemisphereLight(0xffffff, 0x8a8478, 1.6))
  const sun = new THREE.DirectionalLight(0xffffff, 1.6)
  sun.position.set(-0.5, 1.0, 0.35)
  scene.add(sun)
  scene.add(ground(width, height))

  const wanted = params.layers
  let geometryBytes = 0
  const buildings = city.layers.find(l => l.name === 'buildings')
  if (buildings && (!wanted || wanted.includes('buildings'))) {
    const { meshes, bytes } = buildingMeshes(buildings, unit, params.colour)
    for (const mesh of meshes) scene.add(mesh)
    geometryBytes += bytes
  }
  const segments = city.layers.find(l => l.name === 'segments')
  if (segments && (!wanted || wanted.includes('segments'))) {
    const { classes, bytes } = segmentMeshes(segments, unit, new Set(params.hide))
    for (const item of classes) for (const mesh of item.meshes) scene.add(mesh)
    geometryBytes += bytes
    if (!params.still) showClassSwitches(classes, () => {})
  }
  for (const [name, build, order] of [['water_areas', waterAreaGeometry, ORDER.water], ['water_lines', waterLineGeometry, ORDER.water + 0.5]]) {
    const layer = city.layers.find(l => l.name === name)
    if (!layer || (wanted && !wanted.includes(name) && !wanted.includes('water'))) continue
    const data = build(layer, Array.from({ length: layer.featureCount }, (_, f) => f), unit)
    if (!data.triangles) continue
    const mesh = new THREE.Mesh(geometryOf(data), flatMaterial())
    mesh.renderOrder = order
    scene.add(mesh)
    geometryBytes += data.positions.byteLength + data.colours.byteLength + data.index.byteLength
  }
  const green = city.layers.find(l => l.name === 'green_areas')
  if (green && (!wanted || wanted.includes('green_areas') || wanted.includes('green'))) {
    const all = Array.from({ length: green.featureCount }, (_, f) => f)
    for (const [forest, order] of [[false, ORDER.green], [true, ORDER.forest]]) {
      const data = greenGeometry(green, all, unit, forest)
      if (!data.triangles) continue
      const mesh = new THREE.Mesh(geometryOf(data), flatMaterial())
      mesh.renderOrder = order
      scene.add(mesh)
      geometryBytes += data.positions.byteLength + data.colours.byteLength + data.index.byteLength
    }
    const spacing = header.tree_spacing
    if (Number.isInteger(spacing) && spacing > 0) {
      const tests = []
      const drawn = name => !wanted || wanted.includes(name) || (name.startsWith('water') && wanted.includes('water'))
      const layerOf = name => city.layers.find(l => l.name === name)
      const every = layer => Array.from({ length: layer.featureCount }, (_, f) => f)
      if (segments && drawn('segments')) tests.push(ribbonClearance(ribbonPieces(segments, every(segments), unit, new Set(params.hide))))
      for (const name of ['water_areas', 'buildings']) {
        const layer = layerOf(name)
        if (layer && drawn(name)) tests.push(polygonClearance(layer, every(layer)))
      }
      const waterLines = layerOf('water_lines')
      if (waterLines && drawn('water_lines')) tests.push(ribbonClearance(waterLinePieces(waterLines, unit)))
      const trees = placeTrees(green, all, spacing, (x, y) => tests.some(t => t(x, y)))
      if (trees.length) {
        scene.add(treeMesh(trees, unit))
        geometryBytes += trees.length * 16 * 4
      }
      state.trees = trees.length
    }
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
  const pose = cameraPose(cam, header.origin, header.m_per_degree)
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
