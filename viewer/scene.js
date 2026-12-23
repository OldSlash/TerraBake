// The meshes of a map in one of its looks, made of the results of prepare.js: here nothing is
// worked out any more, buffers and pixels are only given to three.js with their materials.
import * as THREE from 'three'
import { ORDER } from './order.js'
import { palette } from './lighting.js'
import { DEFAULT_TREE_STEP_M, layerDrawn } from './params.js'
import { hiddenIds, visibleIndex, CONCRETE } from './segments.js'
import { landscapeMaterial, ReliefGrid } from './landscape.js'
import { resetInstances, usePrepared, usePreparedInstances } from './visibility.js'
import { siteCell, treeTemplate } from './prepare.js'
import { Ground } from './drape.js'

const bytesOf = data => ['positions', 'colours', 'index', 'facades', 'rises', 'pulls'].reduce((n, name) => n + (data[name]?.byteLength ?? 0), 0)

// Once a buffer or the pixels of a texture are on the graphics card, the page lets go of its
// own copy of them (a lost graphics context loads the page again, main.js).
function once (attribute) {
  attribute.onUpload(() => { attribute.array = null })
  return attribute
}
function onceTexture (texture) {
  texture.onUpdate = () => {
    texture.onUpdate = null
    texture.image.data = null
  }
}

function geometryOf (data) {
  const geometry = new THREE.BufferGeometry()
  const position = new THREE.BufferAttribute(data.positions, 3)
  // the places of what has classes are read again when a class is switched
  geometry.setAttribute('position', data.ranges || data.cls ? position : once(position))
  geometry.setAttribute('color', once(new THREE.BufferAttribute(data.colours, data.facades || data.rises ? 4 : 3, true)))
  if (data.facades) geometry.setAttribute('facade', once(new THREE.BufferAttribute(data.facades, 2)))
  if (data.rises) geometry.setAttribute('rise', once(new THREE.BufferAttribute(data.rises, 4)))
  if (data.pulls) geometry.setAttribute('pull', once(new THREE.BufferAttribute(data.pulls, 1)))
  geometry.setIndex(new THREE.BufferAttribute(data.index, 1))
  if (data.prepared) usePrepared(geometry, data.prepared)
  return geometry
}

// Shared border nodes of the loaded terrain ranges are bit-identical.
function groundMesh (extent, data, natural, site) {
  let geometry
  if (data) geometry = geometryOf(data)
  else {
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
    mvPosition.xyz += toCamera * min(pull / rise, 0.5 * length(mvPosition.xyz));
    gl_Position = projectionMatrix * mvPosition;
  }`)
  }
  material.customProgramCacheKey = () => 'pulled'
  return material
}

// The material of whatever stands: three.js's own, or a look's (`rise`: with the buildings'
// heights per vertex).
function solidMaterial (model, rise = false) {
  return model ? model.solid(rise) : new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, side: THREE.DoubleSide })
}

// Roads and rail in a fixed number of meshes: the ground ribbons (sorted by level and
// class rank), the bodies (decks, ramps, trenches, portals), the piers, the openings of the
// trenches, and the ghost tunnels. A class is switched off by rebuilding the indices.
function segmentMeshes (data, rails, params, onTerrain, { add, natural, site, model }) {
  const flat = natural ? natural.road(site, onTerrain, true) : new THREE.MeshBasicMaterial({ vertexColors: true, depthWrite: false, side: THREE.DoubleSide })
  const ribbon = material => (model ? model.flat(material, true) : material)
  const solid = natural ? natural.solid(site, true) : solidMaterial(model)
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
    ['bodies', data.bodies, solid, ORDER.raised],
    ['openings', data.openings, mask, ORDER.openings]
  ]) {
    if (!packed.triangles) continue
    meshes[name] = meshOf(packed, material, order)
    bytes += bytesOf(packed)
  }
  let tracks = null
  if (model) {
    // the openings are holes in the ground: filled with the tone of a trench, so that nothing
    // that lies beyond the ground shows where a trench is too far to be seen into
    if (meshes.openings) add(model.pit(meshes.openings.geometry))
    tracks = { meshes: [], classes: rails.classes }
    for (const [packed, raised] of [[rails.flat, false], [rails.bodies, true]]) {
      if (!packed.triangles) continue
      const mesh = meshOf(packed, model.track(onTerrain && !raised ? pulledMaterial() : flatMaterial(), raised), raised ? ORDER.raised + 0.5 : ORDER.ribbons + 0.5)
      tracks.meshes.push(mesh)
      add(mesh)
      bytes += bytesOf(packed)
    }
  }
  const box = new THREE.BoxGeometry(1, 1, 1)
  box.translate(0, 0.5, 0)
  // the natural look's piers are of weathered concrete; 140 carries no mark (natural.js MARKS)
  const colours = new Float32Array(box.attributes.position.count * 3).fill(natural ? 140 / 255 : 0.69)
  if (model) model.repaint({ colours: colours.fill(0).map((_, k) => CONCRETE[k % 3]) }).colours.forEach((c, k) => { colours[k] = c / 255 })
  box.setAttribute('color', new THREE.BufferAttribute(colours, 3))
  const piers = new THREE.InstancedMesh(box, solid, Math.max(data.piers.length, 1))
  piers.renderOrder = ORDER.raised
  piers.frustumCulled = false
  bytes += data.piers.length * 16 * 4
  const classes = data.classes
    .map(c => ({ ...c, visible: true }))
    .sort((a, b) => (a.group === b.group ? b.rank - a.rank : a.group.localeCompare(b.group)) || a.name.localeCompare(b.name))
  function select (mesh, hidden) {
    const index = visibleIndex(mesh.userData.packed, hidden)
    if (index === mesh.userData.selected) return
    mesh.userData.selected = index
    mesh.geometry.setIndex(new THREE.BufferAttribute(index, 1))
  }
  let hidden
  const setTunnels = enabled => {
    if (enabled && !meshes.ghosts && data.ghosts.triangles) {
      const material = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.45, depthWrite: false, side: THREE.DoubleSide })
      const mesh = meshOf(data.ghosts, material, ORDER.ghosts)
      select(mesh, hidden)
      meshes.ghosts = mesh
      add(mesh, bytesOf(data.ghosts))
    }
    if (meshes.ghosts) meshes.ghosts.visible = enabled
  }
  const switchOff = names => {
    hidden = hiddenIds(data.classes, names)
    for (const mesh of Object.values(meshes)) select(mesh, hidden)
    if (tracks) for (const mesh of tracks.meshes) select(mesh, hiddenIds(tracks.classes, names))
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
    resetInstances(piers)
    piers.instanceMatrix.needsUpdate = true
    for (const c of classes) c.visible = !hidden.has(c.id)
  }
  switchOff(new Set(params.hide))
  return { meshes: [...Object.values(meshes), piers], setTunnels, classes, bytes, counts: data.counts, switchOff }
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
  return group.children.filter(mesh => (mesh.material?.isMeshLambertMaterial || mesh.material?.userData.solid) && mesh.renderOrder === ORDER.raised)
}

/**
 * Every mesh of a map in one group, in metres from the scene origin.
 *
 * held: the preparation (pool.js) that holds what `lookNeeds` names for this look;
 * at: { unit, origin, extent, surface, borders, light }, `surface` the Ground or null;
 * look: { code, natural } the look's modules and, for the natural one, its NaturalLook;
 * shared: when only a tile of the map is built, the whole map, whose fields are used.
 */
export function buildMap (held, { unit, origin, extent, surface, borders = [], light = false }, params, look, shared = null) {
  const { code, natural = null } = look
  const style = params.style || 'plain'
  const has = name => held.has(name)
  const get = name => (held.has(name) ? held.get(name) : null)
  const drawn = name => layerDrawn(params.layers, name)
  const group = new THREE.Group()
  const offset = origin.map(x => x * unit)
  const relief = surface ? new ReliefGrid(surface, get('relief')) : null
  group.userData.relief = relief
  const result = { group, site: null, model: null, overlays: [], geometryBytes: 0, segments: null, markings: null, trees: null, walls: null, infrastructure: null }
  const add = (mesh, bytes = 0) => {
    result.geometryBytes += bytes
    group.add(mesh)
    return mesh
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

  let model = shared?.model || null
  if (style === 'model' && !model) {
    const covers = get('model/covers')
    const mountain = code.isMountain(surface)
    // a city's shores are drawn in its water only
    const shore = mountain || drawn('water_areas') || drawn('water_lines') ? get('model/shore') : null
    model = new code.ModelLook({
      unit,
      origin,
      surface,
      extent,
      ownSnow: ground?.ownSnow ?? null,
      climb: ground?.climb ?? 0,
      mountain,
      fields: { terrain: get('model/terrain'), rock: get('model/rock'), deep: get('model/deep'), kerb: get('model/kerb'), cover: covers?.cover, tint: covers?.tint, shore: shore?.shore, open: shore?.open }
    })
    model.setSnow(params.snow)
    model.textures.forEach(onceTexture)
  }
  result.model = model
  // the model look has a relief of its own
  if (!model) relief?.enable(params.relief || Boolean(natural))

  let site = shared?.site || null
  if (natural && !site) {
    const { data, lots, crowd, inside } = get('natural/site')
    const raster = new code.Raster(extent, siteCell(light))
    site = natural.site(extent, offset, { raster, data, lots, crowd }, relief, Boolean(ground?.high))
    if (site.high) {
      natural.line = ground.ownSnow
      natural.snowLine(surface.h, params.snow)
      if (natural.climb.value) natural.softWoods(site, { raster, inside: inside.slice() })
    }
    site.maps.forEach(onceTexture)
    group.userData.site = site
  }
  result.site = site
  const setWater = flow => {
    if (!shared) useFlow(result, held, flow, { extent, offset, unit })
  }
  setWater(look.flow)

  const floor = groundMesh(extent, surface ? get(`${params.style ? 'bare' : 'plain'}/ground`) : null, natural, site)
  if (model) {
    if (!surface) floor.material.color.set(code.GROUND)
    model.land(floor.material, 'ground')
  } else if (surface && !natural) landscapeMaterial(floor.material, 'ground', offset, params.relief, relief, floor.geometry)
  add(floor)
  // where the map ends the ground is cut, as a block of earth
  if (natural && !shared && surface && !surface.tiles) {
    const mesh = add(new THREE.Mesh(geometryOf(get('natural/edge')), natural.edge(site)))
    mesh.userData.unselected = true
    mesh.renderOrder = ORDER.ground
  }

  if (drawn('buildings')) {
    const own = params.colour === 'default'
    for (const part of ['', '/small']) {
      const mesh = layer(get(`${own ? style : 'plain'}/buildings${part}`), () => (natural ? (own ? natural.building(site) : natural.solid(site)) : solidMaterial(model, Boolean(model) && own)), ORDER.buildings)
      if (mesh && part) result.small = mesh
    }
  }
  const flat = params.style ? 'bare' : 'plain'
  if (drawn('segments') && get(`${style}/segments`)) {
    const built = segmentMeshes(get(`${style}/segments`), get('model/tracks'), params, Boolean(surface), { add, natural, site, model })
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
        const { counts, flat: lines, decks } = get(`${flat}/markings`)
        const deckMaterial = new THREE.MeshBasicMaterial({ vertexColors: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, side: THREE.DoubleSide })
        markings = { counts, meshes: [layer(lines, () => (surface ? pulledMaterial() : flatMaterial()), ORDER.markings), layer(decks, deckMaterial, ORDER.raised + 1)].filter(Boolean) }
        if (model) code.hazeAll(group)
      }
      for (const mesh of markings?.meshes || []) mesh.visible = on
      result.markings = on ? markings.counts : null
    }
    if (params.markings) result.setMarkings(true)
  }
  const waters = []
  const waterMaterial = line => {
    const material = natural
      ? natural.water(site, line)
      : model ? model.water(flatMaterial(), line) : landscapeMaterial(flatMaterial(palette.water), 'water', offset, params.water)
    if (model) material.setDetail(params.water)
    return material
  }
  for (const [name, order] of [['water_areas', ORDER.water], ['water_lines', ORDER.water + 0.5]]) {
    const mesh = drawn(name) && layer(get(`${flat}/${name}`), () => waterMaterial(name === 'water_lines'), order)
    if (mesh) waters.push([mesh, name === 'water_lines'])
  }
  /** The water with another flow (WaterFlow) or none (null), in the meshes that are there. */
  result.setFlow = flow => {
    setWater(flow)
    for (const [mesh, line] of waters) {
      const old = mesh.material
      mesh.material = waterMaterial(line)
      old.dispose()
    }
    if (model) code.hazeAll(group)
  }

  if (drawn('land_use')) {
    for (const [kind, order] of [['base', ORDER.landUseBase], ['surface', ORDER.landUseSurface]]) {
      const base = kind === 'base'
      if (model?.mountain && base) continue // painted on the ground itself
      const mesh = layer(get(`${style}/land:${kind}`), () => (natural ? natural.flat(site, 'land') : flatMaterial(!base || model ? undefined : palette.land)), order)
      if (!mesh) continue
      if (model) base ? model.land(mesh.material, 'land') : model.flat(mesh.material)
      else if (surface && base && !natural) landscapeMaterial(mesh.material, 'land', offset, params.relief, relief, mesh.geometry)
    }
  }
  if (drawn('green_areas')) {
    for (const [kind, order] of model?.mountain ? [] : [['meadow', ORDER.green], ['forest', ORDER.forest]]) {
      const mesh = layer(get(`${flat}/green:${kind}`), () => (natural ? natural.flat(site, kind) : flatMaterial(model ? undefined : palette.green)), order)
      if (!mesh) continue
      if (model) model.land(mesh.material, kind)
      else if (surface && !natural) landscapeMaterial(mesh.material, kind, offset, params.relief, relief, mesh.geometry)
    }
    if (!params.style && has('plain/trees')) plainTrees(result, get('plain/trees'), add)
  }
  if (natural && !shared) naturalTrees(result, held, { code, extent, offset, surface, params, site, light })
  if (model && !shared && has('model/crowns')) modelTrees(result, get('model/crowns'), add)
  if (drawn('walls')) {
    // cliffs: a band on the ground, drawn like a flat layer
    layer(get(`${style}/cliffs`), () => (natural ? natural.road(site) : flatMaterial()), ORDER.cliffs)
    const walls = get(`${model ? 'model' : 'plain'}/walls`)
    layer(walls, () => (natural ? natural.solid(site) : solidMaterial(model)), ORDER.buildings)
    if (walls) result.walls = walls.walls
  }
  const structures = drawn('infrastructure') && get(`${model ? 'model' : 'plain'}/structures`)
  if (structures) {
    layer(get(`${style}/works`), () => (natural ? natural.road(site) : flatMaterial()), ORDER.infrastructure)
    for (const part of [structures.lines, structures.towers]) layer(part, () => (natural ? natural.solid(site) : solidMaterial(model)), ORDER.buildings)
    result.infrastructure = structures.counts
  }
  if (params.tiles && borders.length) add(borderMesh(borders, unit, surface))
  result.ground = floor
  if (model) {
    // a part of the map leaves the fields to the whole one
    if (!shared) group.userData.model = model
    const mesh = add(model.overlay(floor.geometry))
    mesh.material.setDetail(params.relief)
    result.overlays.push(mesh)
    if (!shared) add(model.plinth())
  }
  if (result.setTrees) result.setTrees(params.trees)
  else result.solids = shadowCasters(group)
  if (model) code.hazeAll(group)
  return result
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

// The template trees of the plain look, drawn as instances.
function plainTrees (result, { count, matrices, prepared }, add) {
  let instances = null
  result.hasTrees = count > 0
  result.setTrees = enabled => {
    if (instances) {
      instances.removeFromParent()
      instances.dispose()
      instances.geometry.dispose()
      instances.material.dispose()
      result.geometryBytes -= count * 16 * 4
      instances = null
    }
    if (enabled && count) {
      instances = new THREE.InstancedMesh(treeTemplate(), new THREE.MeshLambertMaterial({ vertexColors: true }), 0)
      instances.count = count
      // the selection rewrites the matrices it is given
      instances.instanceMatrix = new THREE.InstancedBufferAttribute(matrices.slice(), 16)
      usePreparedInstances(instances, prepared)
      instances.renderOrder = ORDER.buildings
      instances.frustumCulled = false
      add(instances, count * 16 * 4)
    }
    result.trees = enabled ? count : 0
    result.solids = shadowCasters(result.group)
    result.treeMesh = instances
  }
}

// The trees of the model look: crowns over the whole map, near and far.
function modelTrees (result, crowns, add) {
  let field = null
  result.hasTrees = crowns.trees.length > 0
  result.setTrees = enabled => {
    if (enabled && !field) {
      field = result.model.trees(crowns)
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

// The trees of the natural look: the mapped ones, and forest trees around the camera.
function naturalTrees (result, held, { code, extent, offset, surface, params, site, light }) {
  const { forest: free, inside, squares, mapped } = held.get('natural/site')
  const forest = layerDrawn(params.layers, 'green_areas') ? free : null
  if (!mapped && !forest) return
  result.hasTrees = Boolean(mapped?.length || (forest && squares.size))
  const cells = new code.Raster(extent, siteCell(light))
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
        // the plain look's default grid is too wide for a wood; one asked for is kept
        spacing: params.treeStep === DEFAULT_TREE_STEP_M ? code.SPACING_M : params.treeStep,
        offset,
        mapped: mapped || [],
        extent
      })
      result.group.add(result.forest.group)
      result.geometryBytes += result.forest.bytes
    }
    result.trees = result.forest ? (mapped || []).length : 0
    result.solids = [...shadowCasters(result.group), ...(result.forest ? result.forest.meshes : [])]
    result.treeMesh = result.forest
  }
}

export function disposeGroup (group) {
  group.userData.relief?.enable(false)
  group.userData.model?.dispose()
  for (const map of group.userData.site?.maps || []) map.dispose()
  group.traverse(object => {
    if (object.isInstancedMesh) object.dispose()
    if (object.isBatchedMesh) object.dispose()
    else if (object.geometry) object.geometry.dispose()
    if (object.material) for (const m of [].concat(object.material)) m.dispose()
  })
}

/**
 * A map of nearly nothing with every material a look may need, so that the graphics driver can
 * build their shaders while the real map is still being worked out. `found`: the ground's
 * `surface` result of prepare.js, or null. Gives { map, done () }: `done` is called when the
 * real map has been drawn; until then the shaders are held.
 */
export function rehearse (found, params, look, flow) {
  const extent = [0, 0, 40, 40]
  const flatPiece = more => ({ triangles: 1, positions: Float32Array.of(0, 0, 0, 1, 0, 0, 0, 0, -1), colours: new Uint8Array(9), index: Uint32Array.of(0, 1, 2), ...more })
  const field = bytes => ({ pixels: new Uint8Array(bytes), w: 1, h: 1, at: [0, 0, 0, 0] })
  const top = found ? found.h.reduce((a, b) => Math.max(a, b), 0) : 0
  const surface = found && Ground.of({ ...found, nx: 3, ny: 3, x0: 0, y0: 0, step: 20, h: new Float32Array(9).fill(top), tiles: null, grid: { ...found.grid, pointsX: 3, pointsY: 3, heights: null } })
  const pull = surface ? { pulls: new Float32Array(3) } : {}
  const classes = [{ id: 0, group: 'road', name: 'path', rank: 0 }]
  const ribbons = { classes, counts: { tunnels: 0 }, piers: [{ cls: 0, x: 0, y: 0, bottom: 0, along: 1, height: 1, across: 1, angle: 0 }], flat: flatPiece({ ...pull, cls: new Uint8Array(1) }), bodies: flatPiece({ cls: new Uint8Array(1) }), openings: flatPiece({ cls: new Uint8Array(1) }), ghosts: { triangles: 0 } }
  const cells = look.natural ? new look.code.Raster(extent, siteCell(false)) : null
  const plane = n => new Uint8Array(n * cells.w * cells.h)
  const special = {
    surface: () => found,
    relief: () => null,
    'natural/site': () => ({ data: plane(4), lots: plane(2), crowd: { w: 1, h: 1, data: new Uint8Array(1) }, forest: plane(1), inside: found?.climb ? plane(1) : null, squares: new Set(), mapped: [] }),
    'model/terrain': () => new Uint8Array(36),
    'model/rock': () => new Uint8Array(9),
    'model/deep': () => field(2),
    'model/kerb': () => field(1),
    'model/covers': () => ({ cover: field(4), tint: field(4) }),
    'model/shore': () => ({ shore: field(1), open: field(1) }),
    'model/crowns': () => ({ trees: new Float32Array(4), cells: [] }),
    'model/tracks': () => ribbons,
    'plain/trees': () => ({ count: 1, matrices: Float32Array.of(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1), prepared: null })
  }
  const held = {
    has: name => !name.endsWith('/small'),
    get (name) {
      if (special[name]) return special[name]()
      if (/\/segments$/.test(name)) return ribbons
      if (/^natural\/buildings/.test(name)) return flatPiece({ colours: new Uint8Array(12), facades: new Uint16Array(6) })
      if (/^model\/buildings/.test(name)) return flatPiece({ colours: new Uint8Array(12), rises: new Uint8Array(12) })
      if (/^flow:/.test(name)) return { w: 1, h: 1, cell: 8, x0: 0, y0: 0, data: new Uint8Array(4) }
      if (/\/structures$/.test(name)) return { counts: {}, lines: flatPiece(), towers: flatPiece() }
      return flatPiece()
    }
  }
  const map = buildMap(held, { unit: 1, origin: [0, 0], extent, surface }, { ...params, markings: false, tiles: false }, { ...look, flow })
  return { map, done () { map.forest?.dispose(); disposeGroup(map.group) } }
}
