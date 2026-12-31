// A map as a GLB on the page: opened with three.js's own loader and drawn in the plain look. This
// module and the loader are asked for only when such a file is opened (main.js).
//
// A GLB of the project's export says so in its `asset.extras.terrabake`: the area, the coordinate
// system and the origin, by which the named views and `&cam=` are found, and whether it lies on
// terrain. Its layers are the named nodes of the scene. What lies on the ground has an unlit
// material and is one surface without anything under it, so a layer of it that is switched off is
// painted as bare ground; what stands is taken away. A GLB that was exported in the natural or the model look names it
// (`style`): it is drawn in its own materials under a light of that look, and says by `ground` in the extras of a material what lies
// on the ground. A GLB of another origin is drawn as it is.
import * as THREE from 'three'
import { GLTFLoader } from './vendor/three/loaders/GLTFLoader.js'
import { MapControls } from './vendor/three/controls/MapControls.js'
import { CityLighting, palette } from './lighting.js'
import { GROUND_COLOUR, SHADE_GAIN, SHADE_MAX, SHADE_MIN, SUN } from './drape.js'
import { DEFAULT_TERRAIN_STEP_M, cameraPose, findView, layerDrawn } from './params.js'
import { forwardOf } from './projection.js'
import { sceneCamera } from './tiles.js'
import { plainHouse, solidMaterial } from './scene.js'
import { focalOf } from './detail.js'
import { farPlane, fogOf } from './fog.js'
import { PIXEL } from './thin.js'
import { showBack } from './maps.js'
import { mapAddress } from './folders.js'
import { hasWords, number, say } from './language.js'
import { rememberedLook } from './shell.js'
import { SUN_WAY } from './natural-pixels.js'
import { SUN as MODEL_SUN } from './model-fields.js'

const JSON_CHUNK = 0x4E4F534A
// the reason why a file is told to be damaged
const unreadable = why => Object.assign(new Error(`the GLB cannot be read: ${why}`), { damaged: true })

/** The JSON of a GLB, once its parts are found to be whole. */
export function glbJson (buffer) {
  const refuse = why => { throw unreadable(why) }
  const view = new DataView(buffer)
  if (buffer.byteLength < 20) refuse('it is cut off')
  if (view.getUint32(4, true) !== 2) refuse(`it is of version ${view.getUint32(4, true)}, and only version 2 is read`)
  const length = view.getUint32(8, true)
  if (length > buffer.byteLength) refuse(`it is cut off, ${buffer.byteLength} of its ${length} bytes are there`)
  let json = null
  for (let at = 12; at < length;) {
    if (at + 8 > length || at + 8 + view.getUint32(at, true) > length) refuse('a part of it is longer than the file')
    const size = view.getUint32(at, true)
    if (!json && view.getUint32(at + 4, true) === JSON_CHUNK) {
      try {
        json = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, at + 8, size)))
      } catch (error) {
        refuse(error.message)
      }
    }
    at += 8 + size
  }
  return json ?? refuse('it holds no scene')
}

/** What the export writes of a map: { area, system, origin_m, extent_m, terrain }, or null. */
export const entryOf = json => json.asset?.extras?.terrabake ?? null

/** Whether a layer of a GLB is drawn: by `&layers=` and `&hide=` by its name, the trees by `&trees=`. The
 * template trees go with the forests they stand in, as in the plain look. */
export function drawn (name, { layers, hide, trees }) {
  if (name === 'ground') return true
  if (hide.includes(name)) return false
  if (name === 'template_trees') return trees && (layerDrawn(layers, 'green_areas') || layerDrawn(layers, name))
  return (name !== 'trees' || trees) && layerDrawn(layers, name)
}

/** The camera of the address in metres from the origin of the GLB: `&cam=`, a named view, the area's
 * overview, or else the whole map. */
export function cameraOf (entry, params, views) {
  const { area, system, origin_m: origin, extent_m: [west, south, east, north] } = entry
  const cam = params.cam ?? (params.view ? findView(views, area, params.view).cam : views[area]?.views.overview?.cam)
  if (cam) return sceneCamera(cam, forwardOf(system), origin)
  return { x: (west + east) / 2 - origin[0], y: (south + north) / 2 - origin[1], distance: 1.4 * Math.hypot(east - west, north - south), heading: 315, tilt: 45 }
}

// The offset by which the plain look keeps the ground under what stands on it.
const UNDER = { polygonOffset: true, polygonOffsetFactor: 4, polygonOffsetUnits: 4 }

// Bare ground in the place of a layer that is switched off, on terrain as bright as its slope.
function bareGround (terrain) {
  const material = new THREE.MeshBasicMaterial({ ...UNDER, side: THREE.DoubleSide, color: palette.ground })
  if (!terrain) return material
  material.color.setRGB(...GROUND_COLOUR.map(v => v / 255))
  material.onBeforeCompile = shader => {
    shader.vertexShader = 'varying vec3 vPlace;\n' + shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n  vPlace = (modelMatrix * vec4(position, 1.)).xyz;')
    shader.fragmentShader = 'varying vec3 vPlace;\n' + shader.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
  vec3 up = normalize(cross(dFdx(vPlace), dFdy(vPlace)));
  if (up.y < 0.) up = -up;
  diffuseColor.rgb *= clamp(1. + ${SHADE_GAIN.toFixed(2)} * (dot(up, vec3(${[SUN[0], SUN[2], -SUN[1]].map(v => v.toFixed(6)).join()})) - ${SUN[2].toFixed(6)}), ${SHADE_MIN}, ${SHADE_MAX});`)
  }
  material.customProgramCacheKey = () => 'bare ground'
  return material
}

// The light of a look for the shapes of a file that has it: of the sky from above and from below, of the sun, and what is behind the map.
// Level ground in the open is as bright in it as in the look itself.
const LIGHTS = {
  natural: { sky: 0xdfeaff, below: 0x8a8272, up: 2, sun: 0xfff1dc, strong: 4.2, way: SUN_WAY, behind: 0xbdd3e6, curve: THREE.ACESFilmicToneMapping, bare: '#96928a' },
  model: { sky: 0xfff6ea, below: 0xb9a68e, up: 1.45, sun: 0xffefd8, strong: 2.6, way: [MODEL_SUN.x, MODEL_SUN.y, MODEL_SUN.z], behind: 0xe6dccb, curve: THREE.NoToneMapping, bare: '#b1ac9f' }
}
/** The look a GLB of a map was exported in, 'natural' or 'model', or null. */
export const styleOf = entry => (entry && Object.hasOwn(LIGHTS, entry.style ?? '') ? entry.style : null)

// That light in place of the plain look's.
function lightLook (style, scene, renderer, lighting) {
  const { sky, below, up, sun, strong, way, behind, curve } = LIGHTS[style]
  for (const light of scene.children.filter(child => child.isHemisphereLight)) light.removeFromParent()
  scene.add(new THREE.HemisphereLight(sky, below, up))
  lighting.sun.color.set(sun)
  lighting.sun.intensity = strong
  lighting.sun.position.set(...way).multiplyScalar(4700)
  scene.background.set(behind)
  lighting.fog.color.set(behind)
  renderer.toneMapping = curve
}

// The meshes of a layer; what stands many times, a tree in each of thousands of nodes, is drawn at once.
function gather (node) {
  const by = new Map()
  node.traverse(mesh => {
    if (!mesh.isMesh) return
    if (!by.has(mesh.geometry)) by.set(mesh.geometry, [])
    by.get(mesh.geometry).push(mesh)
  })
  const back = node.matrixWorld.clone().invert()
  return [...by.values()].flatMap(same => {
    if (same.length < 2) return same
    const all = new THREE.InstancedMesh(same[0].geometry, same[0].material, same.length)
    same.forEach((mesh, k) => {
      all.setMatrixAt(k, mesh.matrixWorld.premultiply(back))
      mesh.removeFromParent()
    })
    node.add(all)
    return [all]
  })
}

/** The layers of an exported map, dressed as the plain look has them, or with a `style` in the materials of the file: name ->
 * { meshes, features, show (on) }. A mesh that lies on the ground has `userData.lies`. */
export function layersOf (scene, terrain, style = null) {
  const layers = new Map()
  const bare = style ? new THREE.MeshLambertMaterial({ color: LIGHTS[style].bare, side: THREE.DoubleSide, flatShading: true }) : bareGround(terrain)
  const dressed = new Map() // a material of the file and the layer -> that of the plain look
  const lies = material => (style ? Boolean(material.userData.ground) : material.isMeshBasicMaterial)
  const dress = (name, material) => {
    if (style) return material
    const lying = lies(material)
    const key = `${lying || name === 'buildings' ? name : ''}/${material.uuid}`
    if (dressed.has(key)) return dressed.get(key)
    let out = material
    if (lying) Object.assign(material, UNDER)
    else {
      out = name === 'buildings' ? plainHouse() : solidMaterial(null)
      out.color.copy(material.color)
      out.vertexColors = material.vertexColors
      out.flatShading = material.flatShading
    }
    dressed.set(key, out)
    return out
  }
  for (const node of scene.children) {
    const meshes = gather(node)
    for (const mesh of meshes) {
      mesh.userData.lies = lies(mesh.material)
      mesh.userData.own = mesh.material = dress(node.name, mesh.material)
    }
    layers.set(node.name, {
      meshes,
      features: node.userData.features ?? null,
      show (on) {
        for (const mesh of meshes) {
          if (mesh.userData.lies) mesh.material = on ? mesh.userData.own : bare
          else mesh.visible = on
        }
      }
    })
  }
  return layers
}

const DOWN = new THREE.Vector3(0, -1, 0)
// How far around a point of the ground mesh its height is looked for, in metres: so near every triangle
// of the mesh that is met has the point for a corner, or would have.
const AROUND = [0.001, 0.1, 1, 3, 6, 10, 14]

/**
 * How high the ground mesh lies at a place (x east, y north) on a map on terrain, as `heightAt` of
 * drape.js gives it. Its points lie every 20 m from the south-west corner of the map; their heights are
 * read from what lies on the ground, but not from the roads, which lie level beside it. A point under a
 * road or over a trench gets its height from the planes around it, to a few centimetres.
 */
export function groundAt (layers, { origin_m: origin, extent_m: [west, south, east, north] }, x, y) {
  const step = DEFAULT_TERRAIN_STEP_M
  const lying = [...layers].flatMap(([name, { meshes }]) => (name === 'segments' ? [] : meshes.filter(mesh => mesh.userData.lies)))
  const ray = new THREE.Raycaster()
  const corners = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()]
  const point = (i, j) => {
    const [px, pz] = [west - origin[0] + i * step, -(south - origin[1] + j * step)]
    let found = null
    for (const far of AROUND) {
      for (let k = 0; k < 16; k++) {
        const way = (k + 0.5) * Math.PI / 8
        ray.set(new THREE.Vector3(px + far * Math.cos(way), 1e5, pz + far * Math.sin(way)), DOWN)
        const hit = ray.intersectObjects(lying, false)[0]
        if (!hit) continue
        corners.forEach((corner, n) => corner.fromBufferAttribute(hit.object.geometry.attributes.position, hit.face['abc'[n]]).applyMatrix4(hit.object.matrixWorld))
        const [a, b, c] = corners
        const normal = b.sub(a).cross(c.sub(a))
        // the largest triangle tells the plane best
        const size = Math.abs(normal.y)
        if (size > (found?.size ?? 0)) found = { size, height: hit.point.y - (normal.x * (px - hit.point.x) + normal.z * (pz - hit.point.z)) / normal.y }
        if (size > 1) return found.height
      }
    }
    return found?.height ?? 0
  }
  const [gx, gy] = [(x - west + origin[0]) / step, (y - south + origin[1]) / step]
  const [i, j] = [[gx, east - west], [gy, north - south]].map(([g, size]) => Math.max(0, Math.min(Math.ceil(size / step) - 1, Math.floor(g))))
  const [fx, fy] = [gx - i, gy - j]
  const [low, high] = [point(i, j), point(i + 1, j + 1)]
  const side = fx >= fy ? point(i + 1, j) : point(i, j + 1)
  return fx >= fy ? low + fx * (side - low) + fy * (high - side) : low + fx * (high - side) + fy * (side - low)
}

// The page of the map a GLB was made from, with all looks: from the files in it, or from those beside it; or null.
async function cityOf (link, { terrain, source }) {
  if (!link || !/\.glb$/i.test(link)) return null
  if (source) return mapAddress(link, false, null, rememberedLook())
  const there = file => fetch(file, { method: 'HEAD' }).then(answer => answer.ok, () => false)
  const [city, ground] = ['.city.parquet', '.terrain.parquet'].map(end => link.replace(/(-flat)?\.glb$/i, end))
  if (!await there(city)) return null
  return mapAddress(city, terrain && await there(ground), null, rememberedLook())
}

// The bar at the foot: one button a layer, and the way to the map itself, which has all looks.
function switches (root, layers, state, params, invalidate, city) {
  const pills = document.createElement('div')
  pills.className = 'pills layers'
  pills.setAttribute('role', 'group')
  pills.setAttribute('aria-label', say('tools.drawn'))
  root.setAttribute('aria-label', say('page.map'))
  for (const [name, layer] of layers) {
    if (name === 'ground' || !layer.meshes.length) continue
    const pill = Object.assign(document.createElement('button'), { type: 'button', className: 'pill', textContent: hasWords(`glb.${name}`) ? say(`glb.${name}`) : name })
    pill.dataset.layer = name
    const tell = on => {
      layer.show(on)
      state.layers[name] = on
      pill.setAttribute('aria-pressed', String(on))
    }
    pill.addEventListener('click', () => {
      tell(!state.layers[name])
      invalidate()
    })
    tell(state.layers[name])
    pills.append(pill)
  }
  const bar = document.createElement('div')
  bar.className = 'bar'
  bar.append(pills)
  if (city) {
    const whole = Object.assign(document.createElement('button'), { type: 'button', className: 'pill whole', textContent: `${say('glb.all_looks')} →`, title: say('glb.all_looks.hint') })
    whole.addEventListener('click', city)
    pills.append(whole)
  }
  root.replaceChildren(bar)
  root.hidden = params.still || pills.childElementCount === 0
}

/** A GLB { name, bytes } on the page. `page`: what main.js gives of its own; `onLanguage` is told what
 * to do when another language is chosen. */
export async function showGlb (source, { carryPlace, params, light, views, state, root, loading, hashed, makeRenderer, keyboardFlight, onLanguage }) {
  const entry = entryOf(glbJson(source.bytes))
  const renderer = makeRenderer(params, light)
  const { scene: model } = await new GLTFLoader().parseAsync(source.bytes, '').catch(error => { throw unreadable(error.message) })
  source.bytes = null
  const scene = new THREE.Scene()
  const lighting = new CityLighting(scene, renderer)
  const style = styleOf(entry)
  if (style) lightLook(style, scene, renderer, lighting)
  scene.add(model)
  model.updateMatrixWorld(true)

  let pose
  let layers = new Map()
  if (entry) {
    layers = layersOf(model, entry.terrain, style)
    state.style = style ?? 'plain'
    state.layers = {}
    for (const [name, layer] of layers) {
      state.layers[name] = drawn(name, params)
      layer.show(state.layers[name])
    }
    state.features = Object.fromEntries([...layers].map(([name, { features }]) => [name, features]))
    state.origin = entry.origin_m
    state.extent = entry.extent_m
    pose = cameraPose(cameraOf(entry, params, views), null, entry.terrain && ((x, y) => groundAt(layers, entry, x, y)))
  } else {
    const box = new THREE.Box3().setFromObject(model)
    const { x, y, z } = box.getCenter(new THREE.Vector3())
    pose = cameraPose({ x, y: -z, distance: 1.4 * box.getSize(new THREE.Vector3()).length() || 1, heading: 315, tilt: 45 }, null, () => y)
  }

  const camera = new THREE.PerspectiveCamera(45, window.innerWidth / window.innerHeight, 1, 100000)
  camera.position.set(...pose.position)
  const controls = new MapControls(camera, renderer.domElement)
  controls.enableDamping = false
  controls.target.set(...pose.target)
  controls.maxPolarAngle = Math.PI / 2 - 0.02
  controls.update()

  let pending = false
  const invalidate = () => {
    if (pending) return
    pending = true
    requestAnimationFrame(frame)
  }
  controls.addEventListener('change', invalidate)
  const fly = keyboardFlight(camera, controls, () => ({ distanceAlong: () => null }), invalidate)
  const counters = document.getElementById('counters')
  function frame (time) {
    pending = false
    fly(time)
    const distance = camera.position.distanceTo(controls.target)
    // a file of another program may be of any size: no fog fits it
    const fog = fogOf(entry ? params.fog : 0, distance, camera.position.y - controls.target.y)
    lighting.setFog(fog)
    lighting.update(controls.target, distance)
    camera.near = entry ? Math.max(1, distance / 1000) : distance / 1000
    camera.far = entry ? farPlane(fog, distance) : distance * 20
    camera.updateProjectionMatrix()
    PIXEL.value = params.asis ? 0 : 1 / focalOf(renderer.domElement.height, camera.fov)
    renderer.render(scene, camera)
    renderer.show()
    const { calls, triangles } = renderer.info.render
    state.counters = { drawCalls: calls, triangles }
    state.camera = { position: camera.position.toArray(), target: controls.target.toArray() }
    counters.textContent = [say('counters.calls', { count: calls }), say('counters.triangles', { count: number(triangles, { grouped: true }) })].join('  ·  ')
  }
  // for the tool that puts the camera where the city file's page has it (tools/compare-glb.mjs)
  window.viewerRig = { camera, controls, draw: () => frame(performance.now()) }
  window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight
    renderer.fit()
    invalidate()
  })
  window.addEventListener('pagehide', () => renderer.dispose())
  window.addEventListener('pageshow', event => { if (event.persisted) window.location.reload() })
  const city = entry && !params.still ? await cityOf(params.file, entry) : null
  const toCity = city && (() => {
    const [[x, y], { position: p, target: t }] = [entry.origin_m, { position: camera.position, target: controls.target }]
    carryPlace(new URL(city, window.location.href).href, [p.x + x, p.y, p.z - y, t.x + x, t.y, t.z - y])
    window.location.assign(city)
  })
  const bar = () => switches(document.getElementById('controls'), layers, state, params, invalidate, toCity)
  bar()
  onLanguage(() => {
    bar()
    invalidate()
  })
  showBack(params, { mode: null })
  await hashed
  renderer.fit() // the canvas is one pixel until here
  invalidate()
  requestAnimationFrame(() => requestAnimationFrame(() => {
    state.state = root.dataset.state = 'ready'
    loading.done()
  }))
}
