// The meshes of a map in one of its looks, made of the results of prepare.js: here nothing is
// worked out any more, buffers and pixels are only given to three.js with their materials.
import * as THREE from 'three'
import { ORDER } from './order.js'
import { blocksOf, free } from './free.js'
import { fourBytes, lean, still } from './lean.js'
import { palette } from './lighting.js'
import { ofGroup, plainFog } from './fog.js'
import { DEFAULT_TREE_STEP_M, layerDrawn } from './params.js'
import { asideDepth, painted, plainPaints } from './paints.js'
import { hiddenIds, packPiers, piersOf, CONCRETE, TRENCH } from './segments.js'
import { landscapeMaterial, ReliefGrid } from './landscape.js'
import { boxesOf, dropSpares, layMatrices, leaveOut, lendInstances, resetInstances, usePrepared, usePreparedInstances, usePreparedPlaces } from './visibility.js'
import { Skyline, TREE_M } from './skyline.js'
import { FAR, ON_CARD, siteCell, treeTemplate } from './prepare.js'
import { Shapes, blockMeshes, cityOf, housesText, joinBlocks, paintHouses, roofsFromAbove, selectBlocks, selectRoofs, cutRoofs } from './blocks.js'
import { plainHouses } from './mesh.js'
import { Pictures, TALL_M, deepPicture, edgePictures, siteAhead, sitePictures } from './card-pictures.js'
import { Levels, boxDistance, smallReach } from './detail.js'
import { Ground } from './drape.js'
import { packSpots, spotGrid } from './roads.js'
import { PIXEL, ROOM, calmMaterial, fading, onDecks, setBesides, thinMaterial, withBesides } from './thin.js'
import { Raster, SHORE_LAND, SHORE_STEPS, SHORE_WATER } from './raster.js'

// the greatest of many numbers
function highestOf (list) {
  let most = -Infinity
  for (let k = 0; k < list.length; k++) if (list[k] > most) most = list[k]
  return most
}
const bytesOf = data => data.bytes ?? ['positions', 'colours', 'index', 'pulls', 'asides', 'spots'].reduce((n, name) => n + (data[name]?.byteLength ?? 0), 0)

// Once a buffer or the pixels of a texture are on the graphics card, the page lets go of its
// own copy of them (a lost graphics context loads the page again, main.js).
function once (attribute) {
  attribute.onUpload(() => {
    free(attribute.array)
    attribute.array = null
  })
  return attribute
}
function onceTexture (texture) {
  texture.onUpdate = () => {
    texture.onUpdate = null
    free(texture.image.data)
    texture.image.data = null
  }
}

// `short`: what is selected by was prepared, and nobody reads its index again: it takes two bytes a number.
function geometryOf (data, short = false) {
  if (data.geometry) return data.geometry
  data.bytes = bytesOf(data)
  const geometry = new THREE.BufferGeometry()
  if (data.spots) {
    once(setBesides(geometry, 'spot', data.spots, 4))
    geometry.setIndex(still(new THREE.BufferAttribute(data.index, 1), short && Boolean(data.prepared)))
    Object.assign(geometry.userData, { beside: true, paint: data.paint, spots: data.spotGrid })
    geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), Infinity)
    if (data.prepared) usePrepared(geometry, data.prepared)
    if (data.blocks) Object.assign(geometry.userData, { grid: data.blocks, cells: data.cells })
    return geometry
  }
  let position
  if (data.beside) {
    position = setBesides(geometry, 'position', data.positions, 3)
    if (data.asides) once(setBesides(geometry, 'aside', data.asides, 4))
    geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), Infinity) // until it is prepared
    geometry.userData.beside = true
  } else geometry.setAttribute('position', position = new THREE.BufferAttribute(data.positions, 3))
  if (!data.ranges) once(position)
  const colours = once(new THREE.InterleavedBuffer(fourBytes(data.colours), 4))
  geometry.setAttribute('color', new THREE.InterleavedBufferAttribute(colours, 3, 0, true))
  free(data.colours)
  if (data.pulls) geometry.setAttribute('pull', once(new THREE.BufferAttribute(data.pulls, 1)))
  if (data.asides && !data.beside) geometry.setAttribute('aside', once(new THREE.BufferAttribute(data.asides, 4)))
  geometry.setIndex(still(new THREE.BufferAttribute(data.index, 1), short && Boolean(data.prepared)))
  geometry.userData.paint = data.paint
  if (data.prepared) usePrepared(geometry, data.prepared)
  if (data.blocks) Object.assign(geometry.userData, { grid: data.blocks, cells: data.cells })
  return geometry
}

// The name by which the pictures of the map from above that the natural look reads are kept.
const ABOVE = 'natural/above'
// In the place of a result nobody reads any more. One for all, made here: one made where a map is built
// would hold that map.
const NOTHING = { leave () {} }
// And that by which the kerbs and the shore of the model look are: they are drawn once.
const EDGES = 'model/edges'
// The name by which the ways the ground faces are kept.
export const RELIEF = 'ground/faces'
// What the model look reads of the houses from above (`deep`) lies in one of two numbers a cell (`heights`), over
// cells of four metres (`light`: of eight, card-pictures.js `deepPicture`); it is read for every pixel, of
// which each reads another place from afar, so it is as small as it can be. Each is null until it is drawn.
function aboveOf (kept) {
  if (!kept.has(ABOVE)) kept.set(ABOVE, { data: null, heights: null, crowd: null, broad: null, deep: null, leave () { for (const target of [this.data, this.heights, this.crowd, this.broad]) target?.dispose() } })
  return kept.get(ABOVE)
}
// The meshes for it: of a house its height, the higher one staying, and 1.
const heightsFromAbove = (pictures, houses) => houses.flatMap(({ shapes }) => roofsFromAbove(pictures, shapes, `vec4(min(tall / ${(10 * TALL_M).toFixed(1)}, 1.), 1., 0., 1.)`, true))
function deepOf (pictures, houses, extent, light, kept) {
  const roofs = heightsFromAbove(pictures, houses)
  const grid = new Raster(extent, 4, 2560)
  const above = kept && aboveOf(kept)
  if (above && !above.heights) {
    above.heights = pictures.picture(new Raster(extent, siteCell(light), 2560), { format: THREE.RGFormat, stays: true })
    above.heights.kept = true
  }
  const deep = deepPicture(pictures, roofs, grid, above?.heights, light)
  if (above) above.deep = deep
  for (const roof of roofs) roof.dispose()
  return deep
}

// A result that all the looks draw alike as geometry, for as long as the map is open.
function shape (kept, name, data) {
  if (/^city\/buildings/.test(name)) data = data.triangles ? cityOf(data, onceTexture, 1) : { triangles: 0 }
  else if (/^model\/roofs/.test(name)) {
    const cut = data && cutRoofs(data, onceTexture)
    if (cut) {
      cut.geometry.userData.kept = true
      free(data.index, data.corners, data.rises, data.edges) // the table holds them now
    }
    data = { cut, leave () { cut?.dispose() } }
  } else {
    for (const part of shapesOf(data)) {
      if (!part?.triangles) continue
      part.geometry = geometryOf(part, true)
      part.geometry.userData.kept = true
    }
  }
  kept.set(name, data)
  return data
}

const nothing = { scene: new THREE.Scene(), camera: new THREE.Camera(), target: null, material: null }
// three.js sends what it draws: so all of it is drawn once, without one triangle, into a picture of one pixel
function send (renderer, meshes) {
  nothing.material ??= new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: 'void main() { gl_Position = vec4(0.); }', fragmentShader: 'precision lowp float;\nout vec4 none;\nvoid main() { none = vec4(0.); }', depthTest: false, depthWrite: false })
  nothing.target ??= new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false })
  const was = meshes.map(mesh => mesh.geometry.drawRange.count)
  for (const mesh of meshes) {
    mesh.material = nothing.material
    mesh.frustumCulled = false
    mesh.geometry.setDrawRange(0, 0)
    nothing.scene.add(mesh)
  }
  const before = renderer.getRenderTarget()
  renderer.setRenderTarget(nothing.target)
  renderer.render(nothing.scene, nothing.camera)
  renderer.setRenderTarget(before)
  nothing.scene.clear()
  meshes.forEach((mesh, k) => mesh.geometry.setDrawRange(0, was[k]))
}
/**
 * Sends a result of the threads that all the looks draw alike (`city/...`) to the graphics card and
 * lets go of what it held on the page, as soon as it is there: `held` the preparation (pool.js), `kept`
 * the map's own. Only the shapes; what is no shape (`city/skyline`) waits for `buildMap`. Whether it
 * was taken.
 */
export function keep (held, kept, name, renderer) {
  if (!ON_CARD.test(name)) return false
  if (kept.has(name)) return true
  lean(renderer.getContext())
  const data = shape(kept, name, held.get(name))
  const geometries = data?.walls?.isBufferGeometry ? [data.walls, ...data.roofs.map(roof => roof.geometry)] : shapesOf(data).map(part => part?.geometry).filter(Boolean)
  for (const { value } of Object.values(data?.walls?.isBufferGeometry ? { ...data.uniforms, ...data.known } : {})) if (value.isTexture) renderer.initTexture(value)
  if (data?.cut) renderer.initTexture(data.cut.map)
  if (!geometries.length) return true
  send(renderer, geometries.map(geometry => new THREE.Mesh(geometry)))
  return true
}

// Shared border nodes of the loaded terrain ranges are bit-identical.
function groundMesh (extent, given, natural, site) {
  const data = Boolean(given)
  let geometry = given
  if (!given) {
    const [west, south, east, north] = extent
    geometry = new THREE.PlaneGeometry(east - west, north - south)
    geometry.rotateX(-Math.PI / 2)
    geometry.translate((west + east) / 2, 0, -(south + north) / 2)
  }
  // depth is written except where a trench's opening marked the stencil buffer
  const options = {
    side: data ? THREE.DoubleSide : THREE.FrontSide,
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
  }
  const material = natural
    ? natural.flat(site, 'ground', options)
    // with terrain the colour, shaded by slope, comes per vertex from the ground mesh
    : new THREE.MeshBasicMaterial({ ...options, color: data ? 0xffffff : palette.ground, vertexColors: Boolean(data) })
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
    ${ROOM}
    mvPosition.xyz += toCamera * min(pull / rise, room);
    gl_Position = projectionMatrix * mvPosition;
  }`)
  }
  material.customProgramCacheKey = () => 'pulled'
  return material
}

// The material of whatever stands: three.js's own, or a look's (`rise`: with the buildings'
// heights per vertex).
export function solidMaterial (model, rise = false) {
  return model ? model.solid(rise) : new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, side: THREE.DoubleSide })
}

// the houses of the plain look, far away of the tone of its city
export const plainHouse = () => calmMaterial(solidMaterial(null), 'vec3(.55, .60, .59)', 0.65)

// Roads and rail in a fixed number of meshes: the ground ribbons (sorted by level and
// class rank), the bodies (decks, ramps, trenches, portals), the piers, the openings of the
// trenches, and the ghost tunnels. A class is switched off by leaving out its triangles.
function segmentMeshes (data, rails, params, onTerrain, { add, natural, site, model, kept }) {
  const flat = natural ? natural.road(site, onTerrain, true) : new THREE.MeshBasicMaterial({ vertexColors: true, depthWrite: false, side: THREE.DoubleSide })
  const ribbon = material => (model ? model.flat(material, true) : material)
  const stone = () => (natural ? natural.solid(site, true) : solidMaterial(model))
  const solid = stone()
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
  const meshOf = (packed, material, order) => {
    const mesh = new THREE.Mesh(geometryOf(packed), material)
    mesh.renderOrder = order
    mesh.userData.packed = packed
    return mesh
  }
  let bytes = 0
  for (const [name, packed, material, order] of [
    ['ground', data.flat, onTerrain && !natural ? ribbon(pulledMaterial()) : natural ? flat : ribbon(flat), ORDER.ribbons],
    ['bodies', data.bodies, solid, ORDER.decks],
    ['openings', data.openings, mask, ORDER.openings]
  ]) {
    if (!packed.triangles) continue
    meshes[name] = meshOf(packed, material, order)
    bytes += bytesOf(packed)
  }
  // the vertices are where the natural look has them; a shadow falls from where this one does
  const packed = meshes.bodies?.geometry.userData.spots
  if (meshes.bodies && (packed || (model && data.bodies.paint))) meshes.bodies.customDepthMaterial = asideDepth(model ? 'model' : natural ? 'natural' : 'plain', packed)
  // the openings are holes in the ground: filled with the tone of a trench, so that the sky does not
  // show where the ground beside a trench lies higher than its walls reach, or where it is too far to
  // be seen into
  if (meshes.openings) {
    const pit = new THREE.Mesh(meshes.openings.geometry, model ? model.pit() : natural ? natural.pit(site) : new THREE.MeshBasicMaterial({ color: new THREE.Color(...TRENCH.map(v => v / 255)), depthWrite: false, side: THREE.DoubleSide }))
    pit.renderOrder = ORDER.pits
    add(pit)
  }
  let tracks = null
  if (model) {
    tracks = { meshes: [], classes: rails.classes }
    for (const [packed, raised] of [[rails.flat, false], [rails.bodies, true]]) {
      if (!packed.triangles) continue
      const mesh = meshOf(packed, model.track(onTerrain && !raised ? pulledMaterial() : flatMaterial(), raised), raised ? ORDER.raised + 0.5 : ORDER.ribbons + 0.5)
      tracks.meshes.push(mesh)
      add(mesh)
      bytes += bytesOf(packed)
    }
  }
  // They are there once for all the looks, which write over where they stand and their colour. The natural
  // look's are of weathered concrete; 140 carries no mark (natural.js MARKS).
  const concrete = natural ? [140, 140, 140] : model ? model.repaint({ colours: [...CONCRETE] }).colours : [175.95, 175.95, 175.95]
  const most = Math.max(data.piers.length, 1)
  let piers = kept?.get('piers:mesh')?.mesh
  if (!piers || piers.instanceMatrix.count < most) {
    kept?.get('piers:mesh')?.leave()
    const box = new THREE.BoxGeometry(1, 1, 1)
    box.translate(0, 0.5, 0)
    box.setAttribute('color', new THREE.BufferAttribute(new Float32Array(box.attributes.position.count * 3), 3))
    // with room for those of another look, which states other widths
    const mesh = piers = new THREE.InstancedMesh(box, null, kept ? Math.ceil(1.1 * most) : most)
    if (kept) {
      mesh.userData.kept = box.userData.kept = true
      kept.set('piers:mesh', { mesh, leave () { mesh.dispose(); box.dispose() } })
    }
  }
  const tone = piers.geometry.attributes.color
  tone.array.forEach((_, k) => { tone.array[k] = concrete[k % 3] / 255 })
  tone.needsUpdate = true
  // the bodies' material is edited for what they are: with kinds in place of colours, and with vertices
  // that know those beside them, which the piers have not
  piers.material = stone()
  piers.renderOrder = ORDER.raised
  piers.frustumCulled = false
  bytes += data.piers.length * 16 * 4
  const classes = data.classes
    .map(c => ({ ...c, visible: true }))
    .sort((a, b) => (a.group === b.group ? b.rank - a.rank : a.group.localeCompare(b.group)) || a.name.localeCompare(b.name))
  function select (mesh, hidden) {
    const { userData } = mesh.geometry
    const names = [...hidden].sort().join()
    if (names === (userData.hidden ?? '')) return
    userData.hidden = names
    leaveOut(mesh.geometry, mesh.userData.packed.cls, hidden)
  }
  let hidden
  let hideNames = []
  const setTunnels = enabled => {
    const ghosts = enabled && !meshes.ghosts && data.ghosts()
    if (ghosts?.triangles) {
      const material = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.45, depthWrite: false, side: THREE.DoubleSide })
      const mesh = meshOf(ghosts, material, ORDER.ghosts)
      select(mesh, hidden)
      meshes.ghosts = mesh
      add(mesh, bytesOf(ghosts))
    }
    if (meshes.ghosts) meshes.ghosts.visible = enabled
  }
  const switchOff = names => {
    hidden = hiddenIds(data.classes, names)
    hideNames = [...names]
    for (const mesh of Object.values(meshes)) select(mesh, hidden)
    if (tracks) for (const mesh of tracks.meshes) select(mesh, hiddenIds(tracks.classes, names))
    const matrix = new THREE.Matrix4()
    const rotation = new THREE.Quaternion()
    const up = new THREE.Vector3(0, 1, 0)
    const [foot, size] = [new THREE.Vector3(), new THREE.Vector3()]
    let n = 0
    for (const pier of piersOf(data.piers)) {
      if (hidden.has(pier.cls)) continue
      // the box's x along the deck, z across it; the deck runs at `angle` east of x, north up
      rotation.setFromAxisAngle(up, pier.angle)
      matrix.compose(foot.set(pier.x, pier.bottom || 0, -pier.y), rotation, size.set(pier.along, pier.height, pier.across))
      piers.setMatrixAt(n++, matrix)
    }
    piers.count = n
    resetInstances(piers)
    piers.instanceMatrix.needsUpdate = true
    for (const c of classes) c.visible = !hidden.has(c.id)
  }
  switchOff(new Set(params.hide))
  const lying = [meshes.ground, ...(tracks ? tracks.meshes.slice(0, rails.flat.triangles ? 1 : 0) : [])].filter(Boolean)
  /** The ribbons and tracks of a simpler level, with the materials of the full ones. */
  const addLevel = (ribbon, lines) => {
    const out = []
    if (ribbon?.triangles && meshes.ground) {
      meshes.far = meshOf(ribbon, meshes.ground.material, ORDER.ribbons)
      select(meshes.far, hidden)
      out.push(meshes.far)
    }
    if (tracks && lines?.flat.triangles && rails.flat.triangles) {
      const mesh = meshOf(lines.flat, tracks.meshes[0].material, tracks.meshes[0].renderOrder)
      select(mesh, hiddenIds(tracks.classes, new Set(hideNames)))
      tracks.meshes.push(mesh)
      out.push(mesh)
    }
    for (const mesh of out) add(mesh, bytesOf(mesh.userData.packed))
    return out
  }
  return { meshes: [...Object.values(meshes), piers], lying, addLevel, setTunnels, classes, bytes, counts: data.counts, switchOff }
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

export function shadowCasters (group) {
  return group.children.filter(mesh => (mesh.material?.isMeshLambertMaterial || mesh.material?.userData.solid) && (mesh.renderOrder === ORDER.raised || mesh.renderOrder === ORDER.decks))
}

/**
 * Every mesh of a map in one group, in metres from the scene origin.
 *
 * held: the preparation (pool.js) that holds what `lookNeeds` names for this look;
 * at: { unit, origin, extent, surface, borders, light }, `surface` the Ground or null;
 * look: { code, natural } the look's modules and, for the natural one, its NaturalLook;
 * shared: when only a tile of the map is built (`part`), the whole map, whose fields are used.
 */
export function buildMap (held, { unit, origin, extent, surface, borders = [], light = false, kept = null, part = false }, params, look, shared = null) {
  const { code, natural = null } = look
  lean(look.renderer.getContext())
  const style = params.style || 'plain'
  const has = name => held.has(name)
  const get = name => (held.has(name) ? held.get(name) : null)
  const drawn = name => layerDrawn(params.layers, name)
  const group = new THREE.Group()
  const offset = origin.map(x => x * unit)
  let relief = kept?.get(RELIEF) ?? null
  if (surface && !relief) {
    relief = new ReliefGrid(surface, get('relief'))
    if (kept) kept.set(RELIEF, relief.keep())
  }
  group.userData.relief = relief
  const result = { group, site: null, model: null, overlays: [], geometryBytes: 0, segments: null, markings: null, trees: null, walls: null, infrastructure: null }
  const add = (mesh, bytes = 0) => {
    result.geometryBytes += bytes
    group.add(mesh)
    return mesh
  }
  // What all the looks draw alike is there once, for as long as the map is open: a change of the
  // look finds it on the graphics card.
  const city = name => {
    if (!kept) return get(name)
    if (!kept.has(name) && held.has(name)) shape(kept, name, held.get(name))
    return kept.get(name) ?? null
  }
  // kinds take the look's colours
  const paints = natural ? code.naturalPaints(Boolean(surface && get('surface').high)) : style === 'model' ? code.modelPaints() : plainPaints()
  const paintAll = () => group.traverse(({ geometry, material }) => {
    const { paint, beside, spots } = geometry?.userData ?? {}
    if (paint && !material.userData.paint) painted(material, style, paints, paint, beside, spots)
    else if (beside && !paint && !material.userData.thin) thinMaterial(material).userData.thin = true
  })
  // the fog of the look; the natural one has it in its shaders
  const fogAll = () => {
    if (style === 'model') code.hazeAll(group)
    else if (!natural) ofGroup(group, plainFog)
  }
  // a prepared layer as a mesh, or nothing where it is empty
  const layer = (data, material, order) => {
    if (!data?.triangles) return null
    const mesh = new THREE.Mesh(geometryOf(data), typeof material === 'function' ? material() : material)
    mesh.renderOrder = order
    if (data.ranges) mesh.userData.packed = data
    return add(mesh, bytesOf(data))
  }
  const ground = surface ? get('surface') : null

  // the shapes of the buildings stay on the graphics card from look to look; how they look it paints
  // when the look is asked for
  const own = params.colour === 'default'
  const pictures = new Pictures(look.renderer)
  const cutOf = name => (kept ? city(name)?.cut : has(name) && get(name) ? cutRoofs(get(name), onceTexture) : null) ?? null
  const houses = !drawn('buildings') ? [] : ['', '/small'].flatMap(part => {
    const name = `city/buildings${part}`
    let shapes = kept?.get(name)
    if (!shapes) {
      const data = get(name)
      if (kept && data) shapes = shape(kept, name, data)
      else shapes = data?.triangles ? cityOf(data, onceTexture) : { triangles: 0 }
    }
    if (!shapes.triangles) return []
    const houses = own && natural ? code.naturalHouses(Boolean(surface && get('surface').high), unit) : own && style === 'model' ? code.modelHouses() : plainHouses(params.colour)
    return [{ part, shapes, painted: paintHouses(pictures, shapes, houses), form: own && style !== 'plain' ? style : null, roofs: style === 'model' && own ? cutOf('model/roofs' + part) : null }]
  })

  let model = shared?.model || null
  if (style === 'model' && !model) {
    const covers = kept?.get('model/covers') ?? get('model/covers')
    const mountain = code.isMountain(surface)
    // a city's shores are drawn in its water only
    const shore = mountain || drawn('water_areas') || drawn('water_lines') ? get('model/shore') : null
    // what the shaders read of the map around a place, the card draws from the map itself
    const kerb = get('model/kerb')
    const edges = kept?.get(EDGES) ?? drawEdges(pictures, { kerb, shore }, extent, code, light)
    if (edges) keepEdges(kept, edges)
    const drawnByCard = { deep: kept?.get(ABOVE)?.deep ?? deepOf(pictures, houses, extent, light, kept), edges }
    model = new code.ModelLook({
      unit,
      origin,
      surface,
      extent,
      ownSnow: ground?.ownSnow ?? null,
      climb: ground?.climb ?? 0,
      mountain,
      fields: { terrain: get('model/terrain'), ground: surface && relief.lend(get('model/terrain'), surface.nx, surface.ny), rock: get('model/rock'), cover: covers?.cover, tint: covers?.tint, ...drawnByCard }
    })
    if (!kept) model.edges = edges // its own then, not the map's
    model.setSnow(params.snow)
    model.textures.forEach(onceTexture)
    if (relief?.kept?.lent) onceTexture(relief.kept.map)
  }
  result.model = model
  // the model look has a relief of its own
  // the one of all looks as this one needs it
  if (!model) relief?.enable(params.relief || Boolean(natural))

  let site = shared?.site || null
  if (natural && !site) {
    const { inside } = get('natural/site')
    const raster = new code.Raster(extent, siteCell(light))
    // the card draws the map from above, of which the shaders read what lies around a place
    const drawnAbove = kept?.get(ABOVE)
    const roofs = drawnAbove?.data ? [] : houses.flatMap(({ shapes }) => roofsFromAbove(pictures, shapes, 'vec4(1., float(1u + mix32(hash ^ 0x3c6ef372u) % 255u) / 255., min(.32 * tall / 255., 1.), min(tall / 1275., 1.))', false))
    const trees = Float32Array.from((has('trees') && get('trees')?.places) || [])
    // it does so once: to draw them takes four times the memory they lie in while another look is shown
    const lines = drawnAbove?.data ? null : get('natural/lines')
    const above = drawnAbove?.data ? drawnAbove : sitePictures(pictures, { ...lines, trees, roofs }, raster, code.WAY, Boolean(kept) && !drawnAbove?.heights)
    if (kept && !drawnAbove?.data) {
      for (const target of Object.values(above)) target.kept = true
      Object.assign(aboveOf(kept), above)
      // the lines they were drawn from are read by nobody else
      kept.set('natural/lines', NOTHING)
      free(...blocksOf([lines, held.read?.('natural/lines')]))
    }
    site = natural.site(extent, offset, { raster, ...above }, relief, Boolean(ground?.high))
    for (const roof of roofs) roof.dispose()
    if (site.high) {
      natural.line = ground.ownSnow
      natural.snowLine(surface.h, params.snow)
      if (natural.climb.value) natural.softWoods(site, { raster, inside: inside.slice() })
      const loose = has('natural/loose') && get('natural/loose')
      if (loose) natural.looseRock(site, loose)
    }
    // but for the pictures of the card, nobody reads them again on the page
    site.maps.filter(map => map.isDataTexture).forEach(onceTexture)
    group.userData.site = site
  }
  result.site = site
  pictures.done()
  const setWater = flow => {
    if (!shared) useFlow(result, held, flow, { extent, offset, unit })
  }
  setWater(look.flow)

  // what is made later (the simpler level) is made as the switches stand by then
  const detail = result.detail = { relief: params.relief, water: params.water }
  const waters = []
  const waterMaterial = line => {
    const material = natural
      ? natural.water(site, line)
      : model ? model.water(flatMaterial(), line) : landscapeMaterial(flatMaterial(palette.water), 'water', offset, detail.water)
    if (model) material.setDetail(detail.water)
    return line ? fading(material) : material
  }
  // The ground and what lies on it but the roads, at one level of detail ('' the full one).
  const grounds = []
  const lay = tail => {
    const made = []
    const put = (name, material, order) => {
      const mesh = layer(city(name + tail), material, order)
      if (mesh) made.push(mesh)
      return mesh
    }
    const data = surface ? city('city/ground' + tail) : null
    const floor = groundMesh(extent, data && geometryOf(data), natural, site)
    if (model) {
      if (!surface) floor.material.color.set(code.GROUND)
      model.land(floor.material, 'ground')
    } else if (surface && !natural) landscapeMaterial(floor.material, 'ground', offset, detail.relief, relief, floor.geometry)
    made.push(add(floor))
    grounds.push(floor)
    for (const [name, order] of [['water_areas', ORDER.water], ['water_lines', ORDER.water + 0.5]]) {
      const line = name === 'water_lines'
      const mesh = drawn(name) && put(`city/${name}`, () => waterMaterial(line), order)
      if (mesh) waters.push([mesh, line])
    }
    if (drawn('land_use')) {
      for (const [kind, order] of [['base', ORDER.landUseBase], ['surface', ORDER.landUseSurface]]) {
        const base = kind === 'base'
        if (model?.mountain && base) continue // painted on the ground itself
        const mesh = put(`city/land:${kind}`, () => (natural ? natural.flat(site, 'land') : flatMaterial(!base || model ? undefined : palette.land)), order)
        if (!mesh) continue
        if (model) base ? model.land(mesh.material, 'land') : model.flat(mesh.material)
        else if (surface && base && !natural) landscapeMaterial(mesh.material, 'land', offset, detail.relief, relief, mesh.geometry)
      }
    }
    if (drawn('green_areas')) {
      for (const [kind, order] of model?.mountain ? [] : [['meadow', ORDER.green], ['forest', ORDER.forest]]) {
        const mesh = put(`city/green:${kind}`, () => (natural ? natural.flat(site, kind) : flatMaterial(model ? undefined : palette.green)), order)
        if (!mesh) continue
        if (model) model.land(mesh.material, kind)
        else if (surface && !natural) landscapeMaterial(mesh.material, kind, offset, detail.relief, relief, mesh.geometry)
      }
    }
    // cliffs: a band on the ground, drawn like a flat layer
    if (drawn('walls')) put('city/cliffs', () => (natural ? natural.road(site) : flatMaterial()), ORDER.cliffs)
    if (drawn('infrastructure')) put('city/works', () => (natural ? natural.road(site) : flatMaterial()), ORDER.infrastructure)
    if (model) {
      const mesh = add(model.overlay(floor.geometry))
      mesh.material.setDetail(detail.relief)
      result.overlays.push(mesh)
      made.push(mesh)
    }
    return made
  }
  const near = lay('')
  const floor = grounds[0]
  // where the map ends the ground is cut, as a block of earth
  if (natural && !shared && surface && !surface.tiles) {
    const mesh = add(new THREE.Mesh((city('natural/edge')?.geometry ?? geometryOf(get('natural/edge'))), natural.edge(site)))
    mesh.userData.unselected = true
    mesh.renderOrder = ORDER.ground
  }

  const small = { value: new THREE.Vector4(0, 0, 0, 1e9) }
  for (const { part, shapes, ...looks } of houses) {
    const meshes = blockMeshes(shapes, { ...looks, small: part ? small : null }, () => (natural ? (own ? natural.building(site) : natural.solid(site)) : model ? solidMaterial(model, own) : own ? plainHouse() : solidMaterial(null)), once)
    for (const mesh of meshes) add(mesh).renderOrder = ORDER.buildings
    result.geometryBytes += shapes.bytes + (looks.roofs?.bytes ?? 0)
    if (part) result.small = meshes
  }
  // the looks that draw the fitted roads share their bridges, but for the openings and the piers
  const bridges = drawn('segments') && (params.style ? city('city/bridges') : city('plain/standing'))
  if (bridges) {
    const stands = params.style ? { ...bridges, openings: bridges.openings[style], piers: bridges.piers[style] } : bridges
    const built = segmentMeshes({ ...stands, flat: city('city/segments'), ghosts: () => get(`${style}/tunnels`) }, city('model/tracks'), params, Boolean(surface), { add, natural, site, model, kept })
    for (const mesh of built.meshes) add(mesh)
    result.geometryBytes += built.bytes
    built.setTunnels(params.tunnels)
    result.segments = built
    let markings = null
    /** Road markings, made when they are first asked for (prepared by then). */
    result.setMarkings = on => {
      if (on && !markings) {
        // ground markings after the ribbons without depth (with terrain on the level roads,
        // pulled as they are); deck markings with the depth buffer, pushed toward the camera
        // by polygon offset so they win over the deck they lie on
        const { counts, flat: lines, decks } = get('fitted/markings')
        const deckMaterial = onDecks(new THREE.MeshBasicMaterial({ vertexColors: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, side: THREE.DoubleSide }))
        markings = { counts, meshes: [layer(lines, () => (surface ? pulledMaterial() : flatMaterial()), ORDER.markings), layer(decks, deckMaterial, ORDER.raised + 1)].filter(Boolean) }
        fogAll()
      }
      const lying = markings?.meshes || []
      result.markingMeshes = lying.filter(mesh => mesh.geometry.userData.grid)
      for (const mesh of markings?.meshes || []) mesh.visible = on
      if (result.hasFar) inLevel(result.markingMeshes, 0)
      result.markings = on ? markings.counts : null
    }
    if (params.markings) result.setMarkings(true)
  }
  /** The water with another flow (WaterFlow) or none (null), in the meshes that are there. */
  result.setFlow = flow => {
    setWater(flow)
    for (const [mesh, line] of waters) {
      const old = mesh.material
      mesh.material = waterMaterial(line)
      old.dispose()
    }
    paintAll()
    fogAll()
  }

  if (drawn('green_areas')) {
    if (!params.style && has('plain/trees')) plainTrees(result, (kept?.has('plain/trees:mesh') && held.read ? held.read : get)('plain/trees'), add, kept, part)
  }
  if (natural && !shared) naturalTrees(result, held, { code, extent, offset, surface, params, site, light })
  // the trees themselves and no copy: they are only read
  if (model && !shared && has('model/crowns')) modelTrees(result, (held.read ?? get)('model/crowns'), add, kept)
  if (drawn('walls')) {
    const walls = city('city/walls')
    layer(walls, () => (natural ? natural.solid(site) : solidMaterial(model)), ORDER.decks)
    if (walls) result.walls = walls.walls
  }
  const structures = drawn('infrastructure') && city('city/structures')
  if (structures) {
    for (const [part, order] of [[structures.lines, ORDER.decks], [structures.towers, ORDER.buildings]]) layer(part, () => (natural ? natural.solid(site) : solidMaterial(model)), order)
    result.infrastructure = structures.counts
  }
  if (params.tiles && borders.length) add(borderMesh(borders, unit, surface))
  result.grounds = grounds
  if (model && !shared) {
    // a part of the map leaves the fields to the whole one
    group.userData.model = model
    add(model.plinth(kept))
  }
  if (result.segments) near.push(...result.segments.lying)
  // The levels of detail: the full one, and a simpler one, made when it is prepared. Every block
  // of the map is drawn in one of them (detail.js); until there is a simpler one, in full.
  let far = null
  const levels = surface?.blocks ? new Levels(surface.blocks) : null
  const inLevel = (meshes, level, of = levels) => { for (const mesh of meshes) Object.assign(mesh.geometry.userData, { levels: of, level }) }
  inLevel(near, 0, null)
  const box = surface && [extent[0], -Infinity, -extent[3], extent[2], highestOf(surface.h), -extent[1]]
  /** The simpler level, where it is prepared: whether it was made now. */
  result.addFar = () => {
    if (far || !levels || !has('surface' + FAR) || !(kept?.has('city/ground' + FAR) || has('city/ground' + FAR))) return false
    far = lay(FAR)
    result.hasFar = true
    if (result.segments) far.push(...result.segments.addLevel(city('city/segments' + FAR), city('model/tracks' + FAR)))
    inLevel(near, 0)
    inLevel(far, 1)
    inLevel(result.markingMeshes || [], 0)
    levels.measure(get('surface' + FAR).measure)
    for (const mesh of far) mesh.userData.far = true
    paintAll()
    fogAll()
    return true
  }
  /** The levels for an eye at that place, on a picture of that focal length in pixels. */
  result.setLevel = (eye, focal) => {
    const distance = box ? boxDistance(eye, box) : 0
    if (result.small) {
      const reach = smallReach(focal)
      if (box) small.value.set(eye.x, eye.y, eye.z, reach)
      for (const mesh of result.small) mesh.visible = distance < reach
    }
    if (far) levels.look(eye, focal, 0.05 * Math.max(distance, eye.y - (box?.[4] ?? 0), 100))
  }
  if (result.setTrees) result.setTrees(params.trees)
  else result.solids = shadowCasters(group)
  if (!shared && (kept?.has('city/skyline') || has('city/skyline'))) result.skyline = skylineOf(held, kept, houses, group, style, code)
  paintAll()
  fogAll()
  return result
}

// How high the ground and what stands on it reach, kept from look to look: each adds what it draws.
// Trees stand on the ground that is there, wherever a square may have one.
function skylineOf (held, kept, houses, group, style, code) {
  let skyline = kept?.get('city/skyline')
  if (!skyline) {
    skyline = Skyline.of(held.get('city/skyline'))
    skyline.bare = skyline.highs.slice()
    for (const { shapes } of houses) {
      if (shapes.skyline) skyline.add(shapes.skyline)
      if (kept) shapes.skyline = null // it is in there now
    }
    skyline.raised = new Set() // by which looks
    kept?.set('city/skyline', skyline)
  }
  // what a look adds stays, so it does so once; with its trees, which may be asked for later
  const wooded = look => `${look} with trees`
  const now = held.has({ natural: 'natural/site', model: 'model/crowns', plain: 'plain/trees' }[style]) ? wooded(style) : style
  if (skyline.raised.has(now)) return skyline
  skyline.raised.add(now)
  const trees = (x0, z0, x1, z1) => skyline.raise(x0, z0, x1, z1, TREE_M, skyline.bare)
  for (const mesh of group.children) {
    if (mesh.isMesh && !mesh.isInstancedMesh && mesh.renderOrder >= ORDER.raised && !mesh.userData.blocks) boxesOf(mesh.geometry, (x0, y0, z0, x1, y1, z1) => skyline.raise(x0, z0, x1, z1, y1))
  }
  // only read here, so the results themselves and no copies (main.js `copiesOf`)
  const of = (look, name) => (style === look && held.has(name) ? (held.read ?? held.get)(name) : null)
  const site = of('natural', 'natural/site')
  if (site) {
    for (const square of site.squares) {
      const [i, j] = square.split(',').map(Number)
      trees(i * code.CELL_M, -(j + 1) * code.CELL_M, (i + 1) * code.CELL_M, -j * code.CELL_M)
    }
    const { places = [] } = of('natural', 'trees') ?? {}
    for (let k = 0; k < places.length; k += 2) trees(places[k] - 6, -places[k + 1] - 6, places[k] + 6, -places[k + 1] + 6)
  }
  for (const { box: [x0, , z0, x1, , z1] } of of('model', 'model/crowns')?.cells ?? []) trees(x0, z0, x1, z1)
  const plain = of('plain', 'plain/trees')
  if (plain) raisePlainTrees(skyline, plain)
  // every look has: the bare heights are asked for no more
  if (kept && ['natural', 'model', 'plain'].every(look => skyline.raised.has(wooded(look)))) skyline.bare = null
  return skyline
}

function raisePlainTrees (skyline, { count, places }) {
  for (let k = 0; places && k < count; k++) skyline.raise(places[4 * k] - 3, places[4 * k + 2] - 3, places[4 * k] + 3, places[4 * k + 2] + 3, TREE_M, skyline.bare)
}

// The moving water of a look: its field given to the look before the water is made.
function useFlow ({ site, model }, held, flow, map) {
  if (!site && !model) return
  const own = site || model
  if (own.flowField) {
    own.flowField.dispose()
    if (site) site.maps.splice(site.maps.indexOf(own.flowField), 1)
    own.flowField = null
  }
  if (site) Object.assign(site, { flow: 0, waterUniforms: undefined })
  if (!flow) {
    model?.setFlow(null)
    return
  }
  const field = flow.field(map, held.get(`flow:${flow.variant}`))
  own.flowField = field.texture
  if (model) model.setFlow({ variant: flow.variant, ...field })
  else {
    site.flow = flow.variant
    site.waterUniforms = field.uniforms
    site.maps.push(field.texture)
  }
}

// A material of trees that shrink where they are about a pixel wide, over the forest's own green,
// from so many metres a pixel to as many.
const TREES_GO_M = [3, 6]
function farther (material) {
  material.onBeforeCompile = shader => {
    shader.uniforms.farPixel = PIXEL
    shader.vertexShader = 'uniform float farPixel;\n' + shader.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
  transformed *= 1. - smoothstep(${TREES_GO_M.map(v => v.toFixed(1)).join(', ')}, distance((modelMatrix * instanceMatrix[3]).xyz, cameraPosition) * farPixel);`)
  }
  material.customProgramCacheKey = () => 'farther'
  return material
}

// The same trees with four numbers each in the place of a matrix of sixteen, for all but the maps that are put
// together of tiles (assembly.js).
const placed = size => `#include <begin_vertex>
  transformed = transformed * (${size}) + treeAt.xyz;`
function placedTrees ({ count, places, prepared }) {
  const geometry = new THREE.InstancedBufferGeometry().copy(treeTemplate())
  const treeAt = new THREE.InstancedBufferAttribute(places.slice(), 4)
  geometry.setAttribute('treeAt', treeAt)
  geometry.instanceCount = count
  usePreparedPlaces(treeAt, prepared)
  const mesh = new THREE.Mesh(geometry)
  Object.defineProperty(mesh, 'count', { get: () => geometry.instanceCount })
  return mesh
}
function placedMaterial (material) {
  material.onBeforeCompile = shader => {
    shader.uniforms.farPixel = PIXEL
    shader.vertexShader = 'attribute vec4 treeAt;\nuniform float farPixel;\n' + shader.vertexShader.replace('#include <begin_vertex>', placed(`treeAt.w * (1. - smoothstep(${TREES_GO_M.map(v => v.toFixed(1)).join(', ')}, distance((modelMatrix * vec4(treeAt.xyz, 1.)).xyz, cameraPosition) * farPixel))`))
  }
  material.customProgramCacheKey = () => 'placed'
  return material
}
function placedDepth () {
  const material = new THREE.MeshDepthMaterial()
  material.onBeforeCompile = shader => { shader.vertexShader = 'attribute vec4 treeAt;\n' + shader.vertexShader.replace('#include <begin_vertex>', placed('treeAt.w')) }
  material.customProgramCacheKey = () => 'placed'
  return material
}

// `places`: x, y, z and size of each tree; `prepared`: by what they are chosen, or null.
function treesMesh ({ count, places, prepared }) {
  const mesh = new THREE.InstancedMesh(treeTemplate(), null, 0)
  mesh.count = count
  const matrices = new Float32Array(16 * count)
  layMatrices(places, matrices)
  mesh.instanceMatrix = new THREE.InstancedBufferAttribute(matrices, 16)
  usePreparedInstances(mesh, prepared)
  return mesh
}

/** Makes what a look has of its own beside its geometry, so that a change to it makes nothing: the trees of
 * the plain look, the crowns and the edge of the model look. `code`: its modules. */
export function keepOwn (held, { kept, surface, extent }, style, code, renderer) {
  const put = (name, meshes, more) => {
    for (const mesh of meshes) mesh.userData.kept = mesh.geometry.userData.kept = true
    send(renderer, meshes)
    kept.set(name, { ...more, leave () { for (const mesh of meshes) { mesh.dispose?.(); mesh.geometry.dispose() } } })
  }
  if (!style && held.has('plain/trees') && !kept.has('plain/trees:mesh')) {
    const data = held.get('plain/trees')
    if (!data.count) return
    const mesh = placedTrees(data)
    lendInstances({ instanceMatrix: mesh.geometry.attributes.treeAt })
    put('plain/trees:mesh', [mesh], { mesh })
    // the mesh has them now, and the skyline gets them here
    const skyline = kept.get('city/skyline')
    if (skyline?.bare) {
      raisePlainTrees(skyline, data)
      data.places = data.prepared = null
    }
  }
  if (style === 'model' && !kept.has('model/plinth')) {
    const shapes = code.plinthShapes(surface, extent)
    if (shapes) put('model/plinth', [shapes.sides, shapes.table].map(geometry => new THREE.Mesh(geometry)), shapes)
  }
  if (style === 'model' && code.isMountain(surface) && held.has('model/covers') && !kept.has('model/covers')) {
    const covers = code.keptCovers(held.get('model/covers'))
    const pictures = Object.values(covers).map(({ texture }) => texture)
    for (const texture of pictures) {
      onceTexture(texture)
      renderer.initTexture(texture)
    }
    kept.set('model/covers', { ...covers, leave () { for (const texture of pictures) texture.dispose() } })
  }
  if (style === 'model' && held.has('model/crowns') && !kept.has('model/crowns:shapes')) {
    const { trees } = held.get('model/crowns')
    if (!trees.length) return
    const geometries = code.crownShapes(trees.length)
    put('model/crowns:shapes', geometries.map(geometry => new THREE.Mesh(geometry)), { geometries })
  }
}

// The template trees of the plain look, drawn as instances. `part`: of a map of one tile among others.
function plainTrees (result, { count, places, prepared }, add, kept, part) {
  const bytes = count * (part ? 64 : 16)
  let instances = null
  result.hasTrees = count > 0
  result.setTrees = enabled => {
    if (instances) {
      instances.removeFromParent()
      if (!instances.userData.kept) {
        instances.dispose()
        instances.geometry.dispose()
      }
      instances.material.dispose()
      instances.customDepthMaterial?.dispose()
      result.geometryBytes -= bytes
      instances = null
    }
    if (enabled && count) {
      instances = kept?.get('plain/trees:mesh')?.mesh ?? (part ? treesMesh : placedTrees)({ count, places, prepared })
      const material = new THREE.MeshLambertMaterial({ vertexColors: true })
      instances.material = part ? farther(material) : placedMaterial(material)
      if (!part) instances.customDepthMaterial = placedDepth()
      instances.renderOrder = ORDER.buildings
      instances.frustumCulled = false
      add(instances, bytes)
    }
    result.trees = enabled ? count : 0
    result.solids = shadowCasters(result.group)
    result.treeMesh = instances
  }
}

// The trees of the model look: crowns over the whole map, near and far.
function modelTrees (result, crowns, add, kept) {
  let field = null
  result.hasTrees = crowns.trees.length > 0
  result.setTrees = enabled => {
    if (enabled && !field) {
      field = result.model.trees(crowns, kept?.get('model/crowns:shapes')?.geometries)
      for (const mesh of field.meshes) add(mesh)
      result.geometryBytes += field.bytes
    }
    if (field) for (const mesh of field.meshes) mesh.visible = enabled
    result.field = enabled ? field : null
    result.trees = enabled ? field.total : 0
    result.solids = shadowCasters(result.group)
    result.treeMesh = result.field
  }
}

// About how many trees stand in a forest, one to a square of `spacing` metres: by its cells, and by its
// squares, of which those of a map tried out has none. A fifth more, as they do not stand evenly.
const counted = new WeakMap() // a forest -> its cells that hold trees
function mostTrees (forest, cell, spacing, squares, side) {
  if (!forest) return 0
  if (!counted.has(forest)) {
    let n = 0
    for (let k = 0; k < forest.length; k++) if (forest[k]) n++
    counted.set(forest, n)
  }
  const there = counted.get(forest)
  return Math.ceil(1.2 * Math.min(there * (cell / spacing) ** 2, squares * (side / spacing + 1) ** 2))
}

// The trees of the natural look: the mapped ones, and forest trees around the camera.
function naturalTrees (result, held, { code, extent, offset, surface, params, site, light }) {
  const { forest: free, inside, squares } = held.get('natural/site')
  const mapped = held.has('trees') ? held.get('trees') : null
  const single = mapped?.seeds.length ?? 0
  const forest = layerDrawn(params.layers, 'green_areas') ? free : null
  if (!mapped && !forest) return
  result.hasTrees = Boolean(single || (forest && squares.size))
  const cells = new code.Raster(extent, siteCell(light))
  const loose = site.high && surface && held.has('natural/loose') ? (held.read ?? held.get)('natural/loose') : null
  const stands = (x, y) => {
    const v = cells.at(forest, x, y)
    if (!v) return 0
    if (inside) {
      // thinned in patches towards a soft edge, with the smaller ones outermost
      const depth = cells.at(inside, x, y) / 255
      const edge = 0.46 + 0.22 * code.patch(x + offset[0], y + offset[1], 70) + 0.16 * code.patch(x + offset[0], y + offset[1], 19)
      if (depth < edge) return 0
      if (depth < edge + 0.12) return v === code.YOUNG ? 0.45 : 0.7
    }
    return v === code.YOUNG ? 0.5 : 1
  }
  result.setTrees = enabled => {
    if (result.forest) {
      result.geometryBytes -= result.forest.bytes
      result.forest.dispose()
      result.forest = null
    }
    if (enabled) {
      result.forest = new code.NaturalTrees(site, {
        stands: forest && stands,
        holds: (i, j) => squares.has(`${i},${j}`),
        heightAt: surface ? (x, y) => surface.heightAt(x, y) : () => 0,
        step: surface ? surface.step : 20,
        high: site.high,
        climb: site.look.climb.value,
        looseAt: loose && ((x, y) => loose.pixels[Math.max(0, Math.min(loose.h - 1, Math.round((y - surface.y0) / surface.step))) * loose.w + Math.max(0, Math.min(loose.w - 1, Math.round((x - surface.x0) / surface.step)))] / 255),
        // the plain look's default grid is too wide for a wood; one asked for is kept
        spacing: params.treeStep === DEFAULT_TREE_STEP_M ? code.SPACING_M : params.treeStep,
        offset,
        mapped,
        most: mostTrees(forest && squares.size ? forest : null, cells.cell, params.treeStep === DEFAULT_TREE_STEP_M ? code.SPACING_M : params.treeStep, squares.size, code.CELL_M) + single,
        extent
      })
      result.group.add(result.forest.group)
      result.geometryBytes += result.forest.bytes
    }
    result.trees = result.forest ? single : 0
    result.solids = [...shadowCasters(result.group), ...(result.forest ? result.forest.meshes : [])]
    result.treeMesh = result.forest
  }
}

// The kerbs and the shore for the model look, drawn by the card in tiles.
const edgeSteps = (pictures, { kerb, shore }, extent, code, light) => (shore || kerb ? edgePictures(pictures, { kerbs: kerb, shores: shore }, code.edgeGrid(extent), extent, { inside: code.KERB_IN, land: SHORE_LAND, water: SHORE_WATER, steps: SHORE_STEPS, kerbSize: light ? 2 : 1 }) : null)
const drawEdges = (...given) => {
  const steps = edgeSteps(...given)
  steps?.next()
  return steps?.next().value ?? null
}
const keepEdges = (kept, edges) => {
  if (!kept || kept.has(EDGES)) return
  kept.set(EDGES, edges)
  // what they were drawn from is read by nobody else
  for (const name of ['model/kerb', 'model/shore']) kept.set(name, NOTHING)
}

/** Draws them before the model look is chosen, once its results are there: whether there was anything to draw.
 * `cardDone`: waited for before the card is asked what it drew. */
export async function edgesAhead (held, { extent, surface, light, kept }, params, { code, renderer, cardDone }) {
  const drawn = name => layerDrawn(params.layers, name)
  const get = name => (held.has(name) ? held.get(name) : null)
  if (kept.has(EDGES)) return false
  const pictures = new Pictures(renderer)
  const steps = edgeSteps(pictures, { kerb: get('model/kerb'), shore: code.isMountain(surface) || drawn('water_areas') || drawn('water_lines') ? get('model/shore') : null }, extent, code, light)
  steps?.next()
  pictures.pause()
  if (steps) await cardDone()
  pictures.resume()
  const edges = steps?.next().value
  pictures.done()
  if (!edges) return false
  // chosen in the meantime, the look has drawn its own
  if (kept.has(EDGES)) edges.leave()
  else keepEdges(kept, edges)
  free(...blocksOf([get('model/kerb'), get('model/shore')]))
  return true
}
/** Draws what the model look reads of the houses from above, once for a map; whether it had to. */
export function deepAhead ({ extent, light, kept }, renderer) {
  const houses = ['', '/small'].map(part => ({ shapes: kept.get('city/buildings' + part) })).filter(({ shapes }) => shapes?.triangles)
  if (kept.get(ABOVE)?.deep || !houses.length) return false
  const pictures = new Pictures(renderer)
  deepOf(pictures, houses, extent, light, kept)
  pictures.done()
  return true
}

// The parts of a result that are drawn each by itself.
const shapesOf = data => [data, data?.cut, data?.lines, data?.towers, data?.flat, data?.bodies, ...(data?.openings?.positions ? [data.openings] : Object.values(data?.openings ?? {}))]

/** What the looks of a map had in common, let go of with the map. */
export function disposeKept (kept) {
  for (const data of kept.values()) {
    // the shapes of the buildings know who draws them (blocks.js `cityOf`)
    if (data?.leave) data.leave()
    else for (const part of shapesOf(data)) part?.geometry?.dispose()
  }
  kept.clear()
}

export function disposeGroup (group) {
  dropSpares()
  const { relief } = group.userData
  if (!relief?.kept) relief?.enable(false)
  group.userData.model?.dispose()
  for (const map of group.userData.site?.maps || []) if (!map.kept) map.dispose()
  group.traverse(object => {
    if (object.isInstancedMesh && !object.userData.kept) object.dispose()
    if (object.isBatchedMesh) object.dispose()
    else if (object.userData.blocks) object.userData.blocks.dispose()
    else if (object.geometry && !object.geometry.userData.kept) object.geometry.dispose()
    if (object.material) for (const m of [].concat(object.material)) m.dispose()
    if (!object.userData.blocks) object.customDepthMaterial?.dispose()
  })
}

/** Has the shaders built side by side with which the pictures and the colours of a look's map are drawn, for one
 * after the other is waited for: as soon as its `code` is there, and in the mountains (`high`) those of their houses. */
export function shadersAhead ({ code, renderer }, params, high = false) {
  if (code.naturalHouses) siteAhead(renderer, code.WAY, params.colour === 'default' ? [housesText(code.naturalHouses(high, 1))] : [])
}

/**
 * A map of nearly nothing with every material a look may need, so that the graphics driver can
 * build their shaders while the real map is still being worked out. `found`: the ground's
 * `surface` result of prepare.js, or null. Gives { map, done () }: `done` is called when the
 * real map has been drawn; until then the shaders are held. `packs`: the ribbons come packed (prepare.js).
 */
export function rehearse (found, params, look, flow, light = false) {
  const extent = [0, 0, 40, 40]
  const flatPiece = more => ({ triangles: 1, positions: Float32Array.of(0, 0, 0, 1, 0, 0, 0, 0, -1), colours: new Uint8Array(9), index: Uint32Array.of(0, 1, 2), ...more })
  // one building of three corners, its roof once as one of four corners is drawn and once as others
  const corner = { partOffsets: [0, 1], vertexOffsets: [0, 3], x: [0, 1, 0], y: [0, 0, 1] }
  const walk = blocks => blocks.ring(corner.x, corner.y, 0, 3, 0, () => 0)
  const city = () => {
    const shapes = new Shapes(corner, [0])
    shapes.building(corner, 0, 0, 0, 10)
    const roof = Uint32Array.from(walk(shapes))
    return joinBlocks([selectBlocks(shapes.data(roof, roof.slice()), 1)], 1)
  }
  const place = (n, out) => { out[0] = corner.x[n]; out[1] = 1; out[2] = -corner.y[n] }
  const field = bytes => ({ pixels: new Uint8Array(bytes), w: 1, h: 1, at: [0, 0, 0, 0] })
  const top = found ? found.h.reduce((a, b) => Math.max(a, b), 0) : 0
  const surface = found && Ground.of({ ...found, nx: 3, ny: 3, x0: 0, y0: 0, step: 20, h: new Float32Array(9).fill(top), tiles: null, grid: { ...found.grid, pointsX: 3, pointsY: 3, heights: null } })
  const pull = surface ? { pulls: new Float32Array(3) } : {}
  const lying = { paint: surface ? 'lying' : 'standing' }
  const classes = [{ id: 0, group: 'road', name: 'path', rank: 0 }]
  const beside = data => (light ? packSpots(data, spotGrid(extent)) : withBesides(data))
  const ribbons = { classes, counts: { tunnels: 0 }, piers: packPiers([{ cls: 0, x: 0, y: 0, bottom: 0, along: 1.5, height: 1, across: 1, angle: 0 }]), bodies: withBesides(flatPiece({ cls: new Uint8Array(1) })), openings: flatPiece({ cls: new Uint8Array(1) }) }
  const cells = look.natural ? new look.code.Raster(extent, siteCell(light)) : null
  const plane = n => new Uint8Array(n * cells.w * cells.h)
  const special = {
    surface: () => found,
    'city/skyline': () => ({ ...new Skyline(extent) }),
    relief: () => null,
    'natural/lines': () => ({ triangles: Float32Array.of(0, 0, 9, 0, 0, 9), rivers: Float32Array.of(0, 0, 9, 0, 2), ways: Float32Array.of(0, 0, 9, 0, 2) }),
    'natural/loose': () => ({ pixels: new Uint8Array(4), w: 2, h: 2 }),
    'natural/site': () => ({ forest: plane(1), inside: found?.climb ? plane(1) : null, squares: new Set() }),
    trees: () => ({ places: Float64Array.of(1, 1), seeds: Uint32Array.of(1) }),
    'model/terrain': () => new Uint8Array(36),
    'model/rock': () => new Uint8Array(9),
    'model/kerb': () => Float32Array.of(0, 0, 9, 0, 2),
    'model/covers': () => ({ cover: field(4), tint: field(4) }),
    'model/shore': () => ({ triangles: Float32Array.of(0, 0, 9, 0, 0, 9), edges: Float32Array.of(0, 0, 9, 0), rivers: Float32Array.of(0, 0, 9, 0, 2) }),
    'model/roofs/small': () => special['model/roofs'](),
    'model/roofs': () => ({ corners: Uint32Array.of(0, 1, 2), rises: new Uint16Array(12), edges: Uint32Array.of(1, 0), ...selectRoofs(Uint32Array.of(0, 1, 2), place) }),
    'model/crowns': () => ({ trees: new Float32Array(4), cells: [] }),
    'model/tracks': () => ({ ...ribbons, bodies: flatPiece({ cls: new Uint8Array(1) }), flat: flatPiece({ ...pull, cls: new Uint8Array(1) }) }),
    'city/segments': () => beside(flatPiece({ ...pull, cls: new Uint8Array(1), asides: new Int16Array(12), paint: 'lanes' })),
    'city/walls': () => withBesides(flatPiece({ paint: 'standing' })),
    'city/structures': () => ({ counts: {}, lines: withBesides(flatPiece({ paint: 'standing' })), towers: flatPiece({ paint: 'standing' }) }),
    'plain/trees': () => ({ count: 1, places: Float32Array.of(0, 0, 0, 1), prepared: null })
  }
  const held = {
    has: name => !name.endsWith(FAR),
    get (name) {
      if (special[name]) return special[name]()
      if (/\/standing$/.test(name)) return ribbons
      if (name === 'city/bridges') {
        const { openings, piers, ...rest } = ribbons
        return { ...rest, bodies: beside(flatPiece({ cls: new Uint8Array(1), asides: new Int16Array(12), paint: 'ribbon' })), openings: { natural: openings, model: openings }, piers: { natural: piers, model: piers } }
      }
      if (/\/buildings/.test(name)) return city()
      if (/^flow:/.test(name)) return { w: 1, h: 1, cell: 8, x0: 0, y0: 0, data: new Uint8Array(4) }
      return flatPiece(/^city\//.test(name) ? lying : {})
    }
  }
  shadersAhead(look, params, Boolean(surface?.high))
  const map = buildMap(held, { unit: 1, origin: [0, 0], extent, surface, light }, { ...params, markings: false, tiles: false }, { ...look, flow })
  return { map, done () { map.forest?.dispose(); disposeGroup(map.group) } }
}
