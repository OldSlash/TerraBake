// The meshes of a map in one of its looks, made of the results of prepare.js: here nothing is
// worked out any more, buffers and pixels are only given to three.js with their materials.
import * as THREE from 'three'
import { ORDER } from './order.js'
import { free } from './free.js'
import { palette } from './lighting.js'
import { DEFAULT_TREE_STEP_M, layerDrawn } from './params.js'
import { asideDepth, painted, plainPaints } from './paints.js'
import { hiddenIds, visibleCells, visibleIndex, CONCRETE, TRENCH } from './segments.js'
import { landscapeMaterial, ReliefGrid } from './landscape.js'
import { boxesOf, resetInstances, usePrepared, usePreparedInstances } from './visibility.js'
import { Skyline, TREE_M } from './skyline.js'
import { FAR, siteCell, treeTemplate } from './prepare.js'
import { Shapes, blockMeshes, bytesOfBlocks, cityOf, joinBlocks, paintHouses, roofsFromAbove, selectBlocks, selectRoofs } from './blocks.js'
import { plainHouses } from './mesh.js'
import { Pictures, TALL_M, deepPicture, kerbPicture, shorePictures, sitePictures } from './card-pictures.js'
import { Levels, boxDistance, smallReach } from './detail.js'
import { Ground } from './drape.js'
import { PIXEL, ROOM, calmMaterial, fading, onDecks, setBesides, thinMaterial, withBesides } from './thin.js'
import { SHORE_LAND, SHORE_STEPS, SHORE_WATER } from './raster.js'

const bytesOf = data => data.bytes ?? ['positions', 'colours', 'index', 'pulls', 'asides'].reduce((n, name) => n + (data[name]?.byteLength ?? 0), 0)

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

function geometryOf (data) {
  if (data.geometry) return data.geometry
  const geometry = new THREE.BufferGeometry()
  let position
  if (data.beside) {
    position = setBesides(geometry, 'position', data.positions, 3)
    if (data.asides) once(setBesides(geometry, 'aside', data.asides, 4))
    geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), Infinity) // until it is prepared
    Object.assign(geometry.userData, { beside: true, ...(data.cls && { places: data.positions.subarray(3, data.positions.length - 3) }) })
  } else geometry.setAttribute('position', position = new THREE.BufferAttribute(data.positions, 3))
  // the places of what has classes are read again when a class is switched
  if (!data.ranges && !data.cls) once(position)
  geometry.setAttribute('color', once(new THREE.BufferAttribute(data.colours, 3, true)))
  if (data.pulls) geometry.setAttribute('pull', once(new THREE.BufferAttribute(data.pulls, 1)))
  if (data.asides && !data.beside) geometry.setAttribute('aside', once(new THREE.BufferAttribute(data.asides, 4)))
  geometry.setIndex(new THREE.BufferAttribute(data.index, 1))
  geometry.userData.paint = data.paint
  if (data.prepared) usePrepared(geometry, data.prepared)
  if (data.blocks) Object.assign(geometry.userData, { grid: data.blocks, cells: data.cells })
  return geometry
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
function solidMaterial (model, rise = false) {
  return model ? model.solid(rise) : new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, side: THREE.DoubleSide })
}

// the houses of the plain look, far away of the tone of its city
const plainHouse = () => calmMaterial(solidMaterial(null), 'vec3(.55, .60, .59)', 0.65)

// Roads and rail in a fixed number of meshes: the ground ribbons (sorted by level and
// class rank), the bodies (decks, ramps, trenches, portals), the piers, the openings of the
// trenches, and the ghost tunnels. A class is switched off by rebuilding the indices.
function segmentMeshes (data, rails, params, onTerrain, { add, natural, site, model }) {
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
  if (model && meshes.bodies && data.bodies.paint) meshes.bodies.customDepthMaterial = asideDepth('model')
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
  const box = new THREE.BoxGeometry(1, 1, 1)
  box.translate(0, 0.5, 0)
  // the natural look's piers are of weathered concrete; 140 carries no mark (natural.js MARKS)
  const colours = new Float32Array(box.attributes.position.count * 3).fill(natural ? 140 / 255 : 0.69)
  if (model) model.repaint({ colours: colours.fill(0).map((_, k) => CONCRETE[k % 3]) }).colours.forEach((c, k) => { colours[k] = c / 255 })
  box.setAttribute('color', new THREE.BufferAttribute(colours, 3))
  // the bodies' material is edited for what they are: with kinds in place of colours, and with vertices
  // that know those beside them, which the piers have not
  const piers = new THREE.InstancedMesh(box, stone(), Math.max(data.piers.length, 1))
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
    mesh.geometry.setIndex(new THREE.BufferAttribute(visibleIndex(mesh.userData.packed, hidden), 1))
    if (mesh.geometry.userData.grid) mesh.geometry.userData.cells = visibleCells(mesh.userData.packed, hidden)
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
 * shared: when only a tile of the map is built, the whole map, whose fields are used.
 */
export function buildMap (held, { unit, origin, extent, surface, borders = [], light = false, kept = null }, params, look, shared = null) {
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
  // What all the looks draw alike is there once, for as long as the map is open: a change of the
  // look finds it on the graphics card.
  const city = name => {
    if (!kept) return get(name)
    if (!kept.has(name) && held.has(name)) {
      const data = held.get(name)
      for (const part of shapesOf(data)) {
        if (!part?.triangles) continue
        Object.assign(part, { bytes: bytesOf(part), geometry: geometryOf(part) })
        part.geometry.userData.kept = true
      }
      kept.set(name, data)
    }
    return kept.get(name) ?? null
  }
  // kinds take the look's colours
  const paints = natural ? code.naturalPaints(Boolean(surface && get('surface').high)) : style === 'model' ? code.modelPaints() : plainPaints()
  const paintAll = () => group.traverse(({ geometry, material }) => {
    const { paint, beside } = geometry?.userData ?? {}
    if (paint && !material.userData.paint) painted(material, style, paints, paint, beside)
    else if (beside && !paint && !material.userData.thin) thinMaterial(material).userData.thin = true
  })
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
  const houses = !drawn('buildings') ? [] : ['', '/small'].flatMap(part => {
    const name = `city/buildings${part}`
    let shapes = kept?.get(name)
    if (!shapes) {
      const data = get(name)
      shapes = data?.triangles ? cityOf(data, onceTexture, kept ? 1 : 0) : { triangles: 0 }
      if (kept && data) kept.set(name, shapes)
    }
    if (!shapes.triangles) return []
    const houses = own && natural ? code.naturalHouses(Boolean(surface && get('surface').high), unit) : own && style === 'model' ? code.modelHouses() : plainHouses(params.colour)
    return [{ part, shapes, painted: paintHouses(pictures, shapes, houses), form: own && style !== 'plain' ? style : null, roofs: style === 'model' && own ? get('model/roofs' + part) : null }]
  })

  let model = shared?.model || null
  if (style === 'model' && !model) {
    const covers = get('model/covers')
    const mountain = code.isMountain(surface)
    // a city's shores are drawn in its water only
    const shore = mountain || drawn('water_areas') || drawn('water_lines') ? get('model/shore') : null
    // what the shaders read of the map around a place, the card draws from the map itself
    const grids = code.pictureGrids(extent)
    const kerb = get('model/kerb')
    const roofs = houses.flatMap(({ shapes }) => roofsFromAbove(shapes, `vec4(min(tall / ${(10 * TALL_M).toFixed(1)}, 1.), 1., 0., 1.)`, true))
    const drawnByCard = {
      deep: deepPicture(pictures, roofs, grids.deep),
      kerb: kerb && kerbPicture(pictures, kerb, grids.kerb, code.KERB_IN),
      ...(shore && shorePictures(pictures, shore, grids.shore, extent, { land: SHORE_LAND, water: SHORE_WATER, steps: SHORE_STEPS }))
    }
    for (const roof of roofs) roof.dispose()
    model = new code.ModelLook({
      unit,
      origin,
      surface,
      extent,
      ownSnow: ground?.ownSnow ?? null,
      climb: ground?.climb ?? 0,
      mountain,
      fields: { terrain: get('model/terrain'), rock: get('model/rock'), cover: covers?.cover, tint: covers?.tint, ...drawnByCard }
    })
    model.setSnow(params.snow)
    model.textures.forEach(onceTexture)
  }
  result.model = model
  // the model look has a relief of its own
  if (!model) relief?.enable(params.relief || Boolean(natural))

  let site = shared?.site || null
  if (natural && !site) {
    const { inside, mapped } = get('natural/site')
    const raster = new code.Raster(extent, siteCell(light))
    // the card draws the map from above, of which the shaders read what lies around a place
    const roofs = houses.flatMap(({ shapes }) => roofsFromAbove(shapes, 'vec4(1., float(1u + mix32(hash ^ 0x3c6ef372u) % 255u) / 255., min(.32 * tall / 255., 1.), min(tall / 1275., 1.))', false))
    const trees = Float32Array.from((mapped || []).flat())
    site = natural.site(extent, offset, { raster, ...sitePictures(pictures, { ...get('natural/lines'), trees, roofs }, raster, code.WAY) }, relief, Boolean(ground?.high))
    for (const roof of roofs) roof.dispose()
    if (site.high) {
      natural.line = ground.ownSnow
      natural.snowLine(surface.h, params.snow)
      if (natural.climb.value) natural.softWoods(site, { raster, inside: inside.slice() })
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
    const mesh = add(new THREE.Mesh(geometryOf(get('natural/edge')), natural.edge(site)))
    mesh.userData.unselected = true
    mesh.renderOrder = ORDER.ground
  }

  const small = { value: new THREE.Vector4(0, 0, 0, 1e9) }
  for (const { part, shapes, ...looks } of houses) {
    const meshes = blockMeshes(shapes, { ...looks, small: part ? small : null }, () => (natural ? (own ? natural.building(site) : natural.solid(site)) : model ? solidMaterial(model, own) : own ? plainHouse() : solidMaterial(null)), once)
    for (const mesh of meshes) add(mesh).renderOrder = ORDER.buildings
    result.geometryBytes += shapes.bytes + bytesOfBlocks(looks.roofs)
    if (part) result.small = meshes
  }
  // the looks that draw the fitted roads share their bridges, but for the openings and the piers
  const bridges = drawn('segments') && (params.style ? city('city/bridges') : get('plain/standing'))
  if (bridges) {
    const stands = params.style ? { ...bridges, openings: bridges.openings[style], piers: bridges.piers[style] } : bridges
    const built = segmentMeshes({ ...stands, flat: city('city/segments'), ghosts: () => get(`${style}/tunnels`) }, get('model/tracks'), params, Boolean(surface), { add, natural, site, model })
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
        const { counts, flat: lines, decks } = get(`${params.style ? 'fitted' : 'plain'}/markings`)
        const deckMaterial = onDecks(new THREE.MeshBasicMaterial({ vertexColors: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, side: THREE.DoubleSide }))
        markings = { counts, meshes: [layer(lines, () => (surface ? pulledMaterial() : flatMaterial()), ORDER.markings), layer(decks, deckMaterial, ORDER.raised + 1)].filter(Boolean) }
        if (model) code.hazeAll(group)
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
    if (model) code.hazeAll(group)
  }

  if (drawn('green_areas')) {
    if (!params.style && has('plain/trees')) plainTrees(result, get('plain/trees'), add)
  }
  if (natural && !shared) naturalTrees(result, held, { code, extent, offset, surface, params, site, light })
  if (model && !shared && has('model/crowns')) modelTrees(result, get('model/crowns'), add)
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
    add(model.plinth())
  }
  if (result.segments) near.push(...result.segments.lying)
  // The levels of detail: the full one, and a simpler one, made when it is prepared. Every block
  // of the map is drawn in one of them (detail.js); until there is a simpler one, in full.
  let far = null
  const levels = surface?.blocks ? new Levels(surface.blocks) : null
  const inLevel = (meshes, level, of = levels) => { for (const mesh of meshes) Object.assign(mesh.geometry.userData, { levels: of, level }) }
  inLevel(near, 0, null)
  const box = surface && [extent[0], -Infinity, -extent[3], extent[2], surface.h.reduce((a, b) => Math.max(a, b), -Infinity), -extent[1]]
  /** The simpler level, where it is prepared: whether it was made now. */
  result.addFar = () => {
    if (far || !levels || !has('surface' + FAR) || !(kept?.has('city/ground' + FAR) || has('city/ground' + FAR))) return false
    far = lay(FAR)
    result.hasFar = true
    if (result.segments) far.push(...result.segments.addLevel(city('city/segments' + FAR), get('model/tracks' + FAR)))
    inLevel(near, 0)
    inLevel(far, 1)
    inLevel(result.markingMeshes || [], 0)
    levels.measure(get('surface' + FAR).measure)
    for (const mesh of far) mesh.userData.far = true
    paintAll()
    if (model) code.hazeAll(group)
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
  if (model) code.hazeAll(group)
  return result
}

// How high the ground and what stands on it reach, kept from look to look: each adds what it draws.
// Trees stand on the ground that is there, wherever a square may have one.
function skylineOf (held, kept, houses, group, style, code) {
  let skyline = kept?.get('city/skyline')
  if (!skyline) {
    skyline = Skyline.of(held.get('city/skyline'))
    skyline.bare = skyline.highs.slice()
    for (const { shapes } of houses) if (shapes.skyline) skyline.add(shapes.skyline)
    kept?.set('city/skyline', skyline)
  }
  const trees = (x0, z0, x1, z1) => skyline.raise(x0, z0, x1, z1, TREE_M, skyline.bare)
  for (const mesh of group.children) {
    if (mesh.isMesh && !mesh.isInstancedMesh && mesh.renderOrder >= ORDER.raised && !mesh.userData.blocks) boxesOf(mesh.geometry, (x0, y0, z0, x1, y1, z1) => skyline.raise(x0, z0, x1, z1, y1))
  }
  const of = (look, name) => (style === look && held.has(name) ? held.get(name) : null)
  const site = of('natural', 'natural/site')
  if (site) {
    for (const square of site.squares) {
      const [i, j] = square.split(',').map(Number)
      trees(i * code.CELL_M, -(j + 1) * code.CELL_M, (i + 1) * code.CELL_M, -j * code.CELL_M)
    }
    for (const [x, y] of site.mapped || []) trees(x - 6, -y - 6, x + 6, -y + 6)
  }
  for (const { box: [x0, , z0, x1, , z1] } of of('model', 'model/crowns')?.cells ?? []) trees(x0, z0, x1, z1)
  const plain = of('plain', 'plain/trees')
  for (let k = 0; k < (plain?.count ?? 0); k++) trees(plain.matrices[16 * k + 12] - 3, plain.matrices[16 * k + 14] - 3, plain.matrices[16 * k + 12] + 3, plain.matrices[16 * k + 14] + 3)
  return skyline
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
      instances = new THREE.InstancedMesh(treeTemplate(), farther(new THREE.MeshLambertMaterial({ vertexColors: true })), 0)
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

// The parts of a result that are drawn each by itself.
const shapesOf = data => [data, data?.lines, data?.towers, data?.bodies, ...Object.values(data?.openings ?? {})]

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
  group.userData.relief?.enable(false)
  group.userData.model?.dispose()
  for (const map of group.userData.site?.maps || []) map.dispose()
  group.traverse(object => {
    if (object.isInstancedMesh) object.dispose()
    if (object.isBatchedMesh) object.dispose()
    else if (object.userData.blocks) object.userData.blocks.dispose()
    else if (object.geometry && !object.geometry.userData.kept) object.geometry.dispose()
    if (object.material) for (const m of [].concat(object.material)) m.dispose()
    if (!object.userData.blocks) object.customDepthMaterial?.dispose()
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
  const ribbons = { classes, counts: { tunnels: 0 }, piers: [{ cls: 0, x: 0, y: 0, bottom: 0, along: 1, height: 1, across: 1, angle: 0 }], bodies: withBesides(flatPiece({ cls: new Uint8Array(1) })), openings: flatPiece({ cls: new Uint8Array(1) }) }
  const cells = look.natural ? new look.code.Raster(extent, siteCell(false)) : null
  const plane = n => new Uint8Array(n * cells.w * cells.h)
  const special = {
    surface: () => found,
    'city/skyline': () => ({ ...new Skyline(extent) }),
    relief: () => null,
    'natural/lines': () => ({ triangles: Float32Array.of(0, 0, 9, 0, 0, 9), rivers: Float32Array.of(0, 0, 9, 0, 2), ways: Float32Array.of(0, 0, 9, 0, 2) }),
    'natural/site': () => ({ forest: plane(1), inside: found?.climb ? plane(1) : null, squares: new Set(), mapped: [[1, 1]] }),
    'model/terrain': () => new Uint8Array(36),
    'model/rock': () => new Uint8Array(9),
    'model/kerb': () => Float32Array.of(0, 0, 9, 0, 2),
    'model/covers': () => ({ cover: field(4), tint: field(4) }),
    'model/shore': () => ({ triangles: Float32Array.of(0, 0, 9, 0, 0, 9), edges: Float32Array.of(0, 0, 9, 0), rivers: Float32Array.of(0, 0, 9, 0, 2) }),
    'model/roofs/small': () => special['model/roofs'](),
    'model/roofs': () => ({ corners: Uint32Array.of(0, 1, 2), rises: new Uint16Array(12), ...selectRoofs(Uint32Array.of(0, 1, 2), place) }),
    'model/crowns': () => ({ trees: new Float32Array(4), cells: [] }),
    'model/tracks': () => ({ ...ribbons, bodies: flatPiece({ cls: new Uint8Array(1) }), flat: flatPiece({ ...pull, cls: new Uint8Array(1) }) }),
    'city/segments': () => withBesides(flatPiece({ ...pull, cls: new Uint8Array(1), asides: new Int16Array(12), paint: 'ribbon' })),
    'city/walls': () => withBesides(flatPiece({ paint: 'standing' })),
    'city/structures': () => ({ counts: {}, lines: withBesides(flatPiece({ paint: 'standing' })), towers: flatPiece({ paint: 'standing' }) }),
    'plain/trees': () => ({ count: 1, matrices: Float32Array.of(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1), prepared: null })
  }
  const held = {
    has: name => !name.endsWith(FAR),
    get (name) {
      if (special[name]) return special[name]()
      if (/\/standing$/.test(name)) return ribbons
      if (name === 'city/bridges') {
        const { bodies, openings, piers, ...rest } = ribbons
        return { ...rest, bodies: { ...bodies, asides: new Int16Array(20), paint: 'ribbon' }, openings: { natural: openings, model: openings }, piers: { natural: piers, model: piers } }
      }
      if (/\/buildings/.test(name)) return city()
      if (/^flow:/.test(name)) return { w: 1, h: 1, cell: 8, x0: 0, y0: 0, data: new Uint8Array(4) }
      return flatPiece(/^city\//.test(name) ? lying : {})
    }
  }
  const map = buildMap(held, { unit: 1, origin: [0, 0], extent, surface }, { ...params, markings: false, tiles: false }, { ...look, flow })
  return { map, done () { map.forest?.dispose(); disposeGroup(map.group) } }
}
