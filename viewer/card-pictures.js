// The pictures of a map from above that the model look reads in its shaders, drawn by the graphics
// card itself from outlines and lines when the look is asked for: how far a place lies from a kerb
// and from a shore, how open the water around it is, how high and how close the houses around it
// stand. Nothing of them is worked out before or kept after the look.

import * as THREE from './vendor/three/three.module.js'

/** How a picture lies on the scene: x and z in metres times the first two, and the others added. */
const placeOf = r => [1 / r.cell / r.w, -1 / r.cell / r.h, -r.x0 / r.cell / r.w, -r.y0 / r.cell / r.h]

const HEAD = 'precision highp float;\nprecision highp int;\nuniform vec4 grid; // west, south, the width of a cell\nuniform vec2 size;\n'
const FLAT = `${HEAD}in vec2 at;
void main() { gl_Position = vec4((at - grid.xy) / grid.z / size * 2. - 1., 0., 1.); }`
// Every cell once.
const ALL = `${HEAD}void main() { gl_Position = vec4(vec2(gl_VertexID & 1, gl_VertexID >> 1) * 4. - 1., 0., 1.); }`
// A piece of a line with all that lies less than `far` metres from it; `skip`: not drawn.
const around = (far, more = '', skip = 'false') => `${HEAD}in vec4 ends;
in float side;
in float corner;
in float halfWide;
flat out vec4 line;
flat out float wide;
${more}
void main() {
  line = ends;
  wide = halfWide;
  vec2 along = ends.zw - ends.xy;
  float long_ = length(along);
  along = long_ > 0. ? along / long_ : vec2(1., 0.);
  vec2 at = (corner < 0. ? ends.xy : ends.zw) + (along * corner + vec2(-along.y, along.x) * side) * (${far} + 2. * grid.z);
  gl_Position = ${skip} ? vec4(2., 2., 2., 1.) : vec4((at - grid.xy) / grid.z / size * 2. - 1., 0., 1.);
}`
const AWAY = `${HEAD}flat in vec4 line;
flat in float wide;
out vec4 value;
// the metres from the middle of this cell to the line
float away() {
  vec2 along = line.zw - line.xy;
  vec2 from = grid.xy + gl_FragCoord.xy * grid.z - line.xy;
  float long_ = dot(along, along);
  return length(from - along * (long_ > 0. ? clamp(dot(from, along) / long_, 0., 1.) : 0.));
}
`
const READ = `${HEAD}uniform sampler2D from;
out vec4 value;
`

// The names of the shaders are their keys: each is built once for a renderer.
const SHADERS = {
  mask: () => [FLAT, `${HEAD}out vec4 value;\nvoid main() { value = vec4(1.); }`],
  kerb: ({ inside }) => [around('halfWide + 6.'), `${AWAY}void main() {
  float d = away();
  if (d > wide + 6.) discard;
  value = vec4(clamp((d - wide + ${inside.toFixed(1)}) * 20., 0., 255.) / 255.);
}`, THREE.MinEquation],
  // an edge with water on both sides is no shore, nor is one along the cut of the map
  shore: ({ water }) => [around(water.toFixed(1), `uniform sampler2D from;
uniform vec4 box;
bool isWet(vec2 at) {
  ivec2 cell = ivec2(floor((at - grid.xy) / grid.z));
  return any(lessThan(cell, ivec2(0))) || any(greaterThanEqual(cell, ivec2(size))) || texelFetch(from, cell, 0).x > .5;
}
bool inner() {
  vec2 along = normalize(ends.zw - ends.xy);
  vec2 off = vec2(-along.y, along.x) * grid.z * .9;
  vec2 middle = (ends.xy + ends.zw) / 2.;
  return any(lessThan(middle - box.xy, vec2(1.))) || any(lessThan(box.zw - middle, vec2(1.))) || (isWet(middle + off) && isWet(middle - off));
}`, 'inner()'), `${AWAY}void main() {
  float d = away();
  if (d > ${water.toFixed(1)}) discard;
  value = vec4(min(d * 5., 255.) / 255.);
}`, THREE.MinEquation],
  sides: ({ land, steps }) => [ALL, `${READ}uniform sampler2D far;
void main() {
  ivec2 cell = ivec2(gl_FragCoord.xy);
  float d = floor(texelFetch(far, cell, 0).x * 255. + .5) / 5.;
  value = vec4(clamp(floor(((texelFetch(from, cell, 0).x > .5 ? d : -d) + ${land.toFixed(1)}) * ${steps.toFixed(1)} + .5), 0., 255.) / 255.);
}`],
  // on a narrow river the metres count for more, so that its bank is narrower
  river: ({ land, steps }) => [around(`halfWide + ${land.toFixed(1)}`), `${AWAY}void main() {
  float bank = max(1., 5. / wide);
  float d = away();
  if (d > wide + ${land.toFixed(1)} / bank) discard;
  value = vec4(clamp(((wide - d) * bank + ${land.toFixed(1)}) * ${steps.toFixed(1)}, 0., 255.) / 255.);
}`, THREE.MaxEquation],
  // the share of water in cells `times` as wide, and the share of them that lies on the map
  coarse: () => [ALL, `${READ}uniform int times;
void main() {
  ivec2 first = ivec2(gl_FragCoord.xy) * times;
  ivec2 most = textureSize(from, 0);
  vec2 sum = vec2(0.);
  for (int j = 0; j < times; j++) for (int i = 0; i < times; i++) {
    ivec2 cell = first + ivec2(i, j);
    if (all(lessThan(cell, most))) sum += vec2(texelFetch(from, cell, 0).x > .5 ? 1. : 0., 1.);
  }
  value = vec4(sum / float(times * times), 0., 1.);
}`],
  // the cells whose middle lies in a line `wide` metres to either side
  stroke: () => [around('halfWide'), `${AWAY}void main() { if (away() > wide) discard; value = vec4(1.); }`],
  // the distance from a road's edge
  way: ({ inside, scale }) => [around(`halfWide + ${(255 / scale - inside).toFixed(3)}`), `${AWAY}void main() {
  float d = away();
  if (d > wide + ${(255 / scale - inside).toFixed(3)}) discard;
  value = vec4(clamp((d - wide + ${inside.toFixed(1)}) * ${scale.toFixed(1)}, 0., 255.) / 255.);
}`, THREE.MinEquation],
  // a single tree darkens its cell
  tree: () => [`${HEAD}in vec2 at;
void main() {
  gl_Position = vec4((floor((at - grid.xy) / grid.z) + .5) / size * 2. - 1., 0., 1.);
  gl_PointSize = 1.;
}`, `${HEAD}out vec4 value;\nvoid main() { value = vec4(110. / 255.); }`, THREE.AddEquation],
  // two numbers of a picture of four, to be smoothed
  pick: () => [ALL, `${READ}uniform ivec2 which;
void main() { vec4 v = texelFetch(from, ivec2(gl_FragCoord.xy), 0); value = vec4(v[which.x], v[which.y], 0., 1.); }`],
  // as `mean`, but beyond the edge its cells go on
  smooth: () => [ALL, `${READ}uniform ivec2 way;
uniform ivec2 reach;
void main() {
  ivec2 cell = ivec2(gl_FragCoord.xy);
  ivec2 most = textureSize(from, 0) - 1;
  vec2 sum = vec2(0.);
  int far = max(reach.x, reach.y);
  for (int k = -far; k <= far; k++) sum += texelFetch(from, clamp(cell + k * way, ivec2(0), most), 0).xy * vec2(lessThanEqual(ivec2(abs(k)), reach));
  value = vec4(sum / vec2(2 * reach + 1), 0., 1.);
}`],
  // a cell without a house takes the tone of the nearest one up to 40 m away, of two as near the
  // one farther south, with the way to it in cells
  spread: () => [ALL, `${READ}uniform int hop;
uniform float most;
void main() {
  ivec2 cell = ivec2(gl_FragCoord.xy);
  ivec2 end = textureSize(from, 0);
  value = texelFetch(from, cell, 0);
  vec2 way = floor(value.yz * 255. + .5) - 128.;
  float least = value.x > 0. ? dot(way, way) : 1e9;
  if (least == 0.) return;
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    ivec2 at = cell + ivec2(i, j) * hop;
    if (any(lessThan(at, ivec2(0))) || any(greaterThanEqual(at, end))) continue;
    vec4 other = texelFetch(from, at, 0);
    if (other.x == 0.) continue;
    vec2 there = floor(other.yz * 255. + .5) - 128. + vec2(ivec2(i, j) * hop);
    float far = dot(there, there);
    if (far <= most && (far < least || (far == least && (there.y < way.y || (there.y == way.y && there.x < way.x))))) { least = far; way = there; value = vec4(other.x, (there + 128.) / 255., 1.); }
  }
}`],
  seed: () => [ALL, `${READ}void main() { value = vec4(texelFetch(from, ivec2(gl_FragCoord.xy), 0).y, vec2(128. / 255.), 1.); }`],
  lots: ({ bare }) => [ALL, `${READ}uniform sampler2D ways;
void main() {
  ivec2 cell = ivec2(gl_FragCoord.xy);
  float lot = texelFetch(from, cell, 0).x;
  value = vec4(texelFetch(ways, cell, 0).x, lot > 0. ? lot : ${bare.toFixed(1)} / 255., 0., 1.);
}`],
  // the mean of the fourth number over cells `times` as wide, of those that lie on the map
  storeys: () => [ALL, `${READ}uniform int times;
void main() {
  ivec2 first = ivec2(gl_FragCoord.xy) * times;
  ivec2 most = textureSize(from, 0);
  vec2 sum = vec2(0.);
  for (int j = 0; j < times; j++) for (int i = 0; i < times; i++) {
    ivec2 cell = first + ivec2(i, j);
    if (all(lessThan(cell, most))) sum += vec2(texelFetch(from, cell, 0).w, 1.);
  }
  value = vec4(sum.x / sum.y, 0., 0., 1.);
}`],
  one: () => [ALL, `${READ}void main() { value = vec4(texelFetch(from, ivec2(gl_FragCoord.xy), 0).x); }`],
  // water, the ground beside houses and trees, how built up a place is, water over a wider way
  site: () => [ALL, `${READ}uniform sampler2D houses;
uniform sampler2D town;
uniform sampler2D trees;
void main() {
  ivec2 cell = ivec2(gl_FragCoord.xy);
  vec2 water = texelFetch(from, cell, 0).xy;
  vec2 foot = texelFetch(houses, cell, 0).xy;
  value = vec4(water.x, min(1., .72 * min(1., foot.x + texelFetch(trees, cell, 0).x) + foot.y), texelFetch(town, cell, 0).x, water.y);
}`],
  // the mean over `reach` cells to either side, of the two numbers of a cell each its own; beyond the edge lies nothing
  mean: () => [ALL, `${READ}uniform ivec2 way;
uniform ivec2 reach;
void main() {
  ivec2 cell = ivec2(gl_FragCoord.xy);
  ivec2 most = textureSize(from, 0);
  vec2 sum = vec2(0.);
  int far = max(reach.x, reach.y);
  for (int k = -far; k <= far; k++) {
    ivec2 at = cell + k * way;
    if (any(lessThan(at, ivec2(0))) || any(greaterThanEqual(at, most))) continue;
    sum += texelFetch(from, at, 0).xy * vec2(lessThanEqual(ivec2(abs(k)), reach));
  }
  value = vec4(sum / vec2(2 * reach + 1), 0., 1.);
}`],
  share: () => [ALL, `${READ}void main() { vec2 v = texelFetch(from, ivec2(gl_FragCoord.xy), 0).xy; value = vec4(v.x / v.y); }`],
  // heights lie from 0 to 1 for `tall` metres; as bytes in quarter metres
  heights: ({ tall }) => [ALL, `${READ}void main() { vec2 v = texelFetch(from, ivec2(gl_FragCoord.xy), 0).xy; value = vec4(min(v.x * ${(tall * 4).toFixed(1)} / 255., 1.), v.y, 0., 1.); }`]
}
const kept = new WeakMap() // renderer -> its materials

/** Draws pictures of a map with a renderer; `done` puts the renderer back as it was. */
export class Pictures {
  constructor (renderer) {
    this.renderer = renderer
    if (!kept.has(renderer)) kept.set(renderer, new Map())
    this.materials = kept.get(renderer)
    this.scene = new THREE.Scene()
    this.camera = new THREE.Camera()
    this.spent = []
    this.before = { target: renderer.getRenderTarget(), clear: renderer.autoClear, colour: renderer.getClearColor(new THREE.Color()), alpha: renderer.getClearAlpha() }
    renderer.autoClear = false
    // heights and shares are smoothed as halves of floats where the card can draw them
    this.fine = renderer.extensions.has('EXT_color_buffer_float') || renderer.extensions.has('EXT_color_buffer_half_float') ? THREE.HalfFloatType : THREE.UnsignedByteType
  }

  /** An empty picture over a grid (raster.js); `fine`: of two smooth numbers, only read by a pass. */
  picture (grid, { format = THREE.RedFormat, fine = false, linear = false, mipmaps = false, stays = false } = {}) {
    const filter = linear ? THREE.LinearFilter : THREE.NearestFilter
    const target = new THREE.WebGLRenderTarget(grid.w, grid.h, { format: fine ? THREE.RGFormat : format, type: fine ? this.fine : THREE.UnsignedByteType, magFilter: filter, minFilter: mipmaps ? THREE.LinearMipmapLinearFilter : filter, generateMipmaps: mipmaps, depthBuffer: false })
    target.grid = grid
    if (!stays) this.spent.push(target)
    return target
  }

  /** A table of whole numbers, w wide and h high, that shaders read by its cells. */
  numbers ({ w, h }, internalFormat) {
    const [format, type] = internalFormat === 'RG16UI' ? [THREE.RGIntegerFormat, THREE.UnsignedShortType] : [THREE.RGBAIntegerFormat, THREE.UnsignedIntType]
    const target = new THREE.WebGLRenderTarget(w, h, { format, type, internalFormat, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false })
    target.grid = { w, h, x0: 0, y0: 0, cell: 1 }
    return target
  }

  /** Works out every cell of a table by the shader `fragment`, built once under its `key`. */
  paint (target, key, fragment, uniforms) {
    if (!this.materials.has(key)) this.materials.set(key, new THREE.RawShaderMaterial({ name: key, glslVersion: THREE.GLSL3, vertexShader: ALL, fragmentShader: 'precision highp float;\nprecision highp int;\n' + fragment, uniforms: {}, depthTest: false, depthWrite: false, side: THREE.DoubleSide, blending: THREE.NoBlending }))
    const material = this.materials.get(key)
    for (const [name, value] of Object.entries(uniforms)) (material.uniforms[name] ??= { value: null }).value = value
    material.uniforms.grid ??= { value: null }
    material.uniforms.size ??= { value: null }
    this.render(target, new THREE.Mesh(everyCell, material))
  }

  /** Draws into a picture: `name` one of SHADERS, `geometry` null for every cell; `clear`: what it holds before (0 or 1). */
  draw (target, name, geometry, uniforms = {}, { clear = null, of = {}, as = null } = {}) {
    if (!this.materials.has(name)) {
      const [vertexShader, fragmentShader, blendEquation] = SHADERS[name](of)
      this.materials.set(name, new THREE.RawShaderMaterial({ name, glslVersion: THREE.GLSL3, vertexShader, fragmentShader, uniforms: {}, depthTest: false, depthWrite: false, side: THREE.DoubleSide, blending: blendEquation ? THREE.CustomBlending : THREE.NoBlending, ...(blendEquation && { blendEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor }) }))
    }
    const material = this.materials.get(name)
    material.uniforms.grid ??= { value: null }
    material.uniforms.size ??= { value: null }
    for (const [key, value] of Object.entries(uniforms)) (material.uniforms[key] ??= { value: null }).value = value
    if (as) as.material = material
    this.render(target, as ?? new THREE.Mesh(geometry ?? everyCell, material), clear)
    return target
  }

  render (target, mesh, clear = null) {
    const { renderer, scene, camera } = this
    renderer.setRenderTarget(target)
    if (clear !== null) {
      renderer.setClearColor(clear ? 0xffffff : 0x000000, clear)
      renderer.clear(true, false, false)
    }
    const { x0, y0, cell, w, h } = target.grid
    const { grid, size } = mesh.material?.uniforms ?? {}
    if (grid) {
      grid.value = new THREE.Vector4(x0, y0, cell, 0)
      size.value = new THREE.Vector2(w, h)
    }
    mesh.frustumCulled = false
    scene.add(mesh)
    renderer.render(scene, camera)
    scene.remove(mesh)
  }

  done () {
    const { renderer, before } = this
    renderer.setRenderTarget(before.target)
    renderer.autoClear = before.clear
    renderer.setClearColor(before.colour, before.alpha)
    for (const target of this.spent) target.dispose()
  }
}

const everyCell = new THREE.BufferGeometry()
everyCell.setDrawRange(0, 3)

// Lines as rectangles: `numbers` of them each x1, y1, x2, y2 and, of five, half a width.
function linesOf (list, numbers) {
  const geometry = new THREE.InstancedBufferGeometry()
  geometry.setAttribute('side', new THREE.BufferAttribute(Float32Array.of(-1, 1, -1, 1), 1))
  geometry.setAttribute('corner', new THREE.BufferAttribute(Float32Array.of(-1, -1, 1, 1), 1))
  geometry.setIndex([0, 1, 2, 2, 1, 3])
  const all = new THREE.InstancedInterleavedBuffer(list, numbers)
  geometry.setAttribute('ends', new THREE.InterleavedBufferAttribute(all, 4, 0))
  geometry.setAttribute('halfWide', numbers > 4 ? new THREE.InterleavedBufferAttribute(all, 1, 4) : new THREE.InstancedBufferAttribute(new Float32Array(list.length / numbers), 1))
  geometry.instanceCount = list.length / numbers
  return geometry
}

const result = target => ({ target, texture: target.texture, w: target.width, h: target.height, at: placeOf(target.grid) })

/** How far a place lies from the edge of the nearest road; `edges`: what `kerbEdges` gives. */
export function kerbPicture (pictures, edges, grid, inside) {
  const lines = linesOf(edges, 5)
  const out = pictures.draw(pictures.picture(grid, { linear: true, stays: true }), 'kerb', lines, {}, { clear: 1, of: { inside } })
  lines.dispose()
  return result(out)
}

/** The shore and the open water: { shore, open }; `given`: what `shoreEdges` gives; `land`,
 * `water`, `steps`: how the metres from the shore are written (raster.js). */
export function shorePictures (pictures, { triangles, edges, rivers }, grid, extent, { land, water, steps }) {
  const of = { land, water, steps }
  const ground = new THREE.BufferGeometry()
  ground.setAttribute('at', new THREE.BufferAttribute(triangles, 2))
  // without places of its own three.js does not know how much there is
  ground.setDrawRange(0, triangles.length / 2)
  const [shores, streams] = [linesOf(edges, 4), linesOf(rivers, 5)]
  const wet = pictures.picture(grid)
  pictures.render(wet, new THREE.Group(), 0)
  if (triangles.length) pictures.draw(wet, 'mask', ground)
  const far = pictures.picture(grid)
  pictures.render(far, new THREE.Group(), 1)
  if (edges.length) pictures.draw(far, 'shore', shores, { from: wet.texture, box: new THREE.Vector4(...extent) }, { of })
  const shore = pictures.draw(pictures.picture(grid, { linear: true, mipmaps: true, stays: true }), 'sides', null, { from: wet.texture, far: far.texture }, { of })
  if (rivers.length) pictures.draw(shore, 'river', streams, {}, { of })
  // the share of water within some 200 m, over cells of about 16 m
  const times = Math.max(1, Math.round(16 / grid.cell))
  const wide = { cell: grid.cell * times, x0: grid.x0, y0: grid.y0, w: Math.ceil(grid.w / times), h: Math.ceil(grid.h / times) }
  let [a, b] = [pictures.picture(wide, { fine: true }), pictures.picture(wide, { fine: true })]
  pictures.draw(a, 'coarse', null, { from: wet.texture, times })
  for (const way of [[1, 0], [0, 1], [1, 0], [0, 1]]) {
    pictures.draw(b, 'mean', null, { from: a.texture, way, reach: [5, 5] })
    ;[a, b] = [b, a]
  }
  const open = pictures.draw(pictures.picture(wide, { linear: true, stays: true }), 'share', null, { from: a.texture })
  for (const geometry of [ground, shores, streams]) geometry.dispose()
  return { shore: result(shore), open: result(open) }
}

export const TALL_M = 90 // a house counts as no higher

/** The mean height of the houses around a place and the share of the ground they cover close by.
 * `roofs`: meshes that write the height of a roof (of TALL_M) and 1, the higher one staying. */
export function deepPicture (pictures, roofs, grid) {
  let [a, b] = [pictures.picture(grid, { fine: true }), pictures.picture(grid, { fine: true })]
  pictures.render(a, new THREE.Group(), 0)
  for (const mesh of roofs) pictures.render(a, mesh)
  for (const [way, reach] of [[[1, 0], [2, 1]], [[0, 1], [2, 1]], [[1, 0], [2, 0]], [[0, 1], [2, 0]]]) {
    pictures.draw(b, 'mean', null, { from: a.texture, way, reach })
    ;[a, b] = [b, a]
  }
  return result(pictures.draw(pictures.picture(grid, { format: THREE.RGFormat, linear: true, stays: true }), 'heights', null, { from: a.texture }, { of: { tall: TALL_M } }))
}

/**
 * What the natural look reads of the map from above: { data, lots, crowd }. `data`: water, smoothed
 * so that its shore falls off; how near a house or a single tree stands; how built up the place is;
 * and water again over a wider way. `lots`: the metres from the edge of a road with a pavement,
 * `inside` it at first, `scale` to a metre; and the tone of the nearest house within 40 m, that of bare
 * earth where there is none. `crowd`: how high the city stands around, its streets counted in, over
 * cells four times as wide. `triangles` of the water and `rivers` as `shorePictures` takes them, `ways`:
 * the pieces of those roads, `trees`: places of single trees, `roofs` (blocks.js `roofsFromAbove`)
 * write of a house: 1, its tone, the shade at its foot and its height, half a metre a step.
 */
export function sitePictures (pictures, { triangles, rivers, ways, trees, roofs }, grid, { inside, scale }) {
  const cells = metres => Math.max(1, Math.round(metres / grid.cell))
  const flat = (list, size) => {
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('at', new THREE.BufferAttribute(list, size))
    geometry.setDrawRange(0, list.length / size)
    return geometry
  }
  // two numbers smoothed over that many metres each, twice
  const smooth = (from, which, metres, times = 2, over = from.grid) => {
    let [a, b] = [pictures.picture(over, { fine: true }), pictures.picture(over, { fine: true })]
    pictures.draw(a, 'pick', null, { from: from.texture, which })
    const reach = metres.map(m => (m ? Math.max(1, Math.round(m / over.cell)) : 0))
    for (let k = 0; k < times; k++) {
      for (const way of [[1, 0], [0, 1]]) {
        pictures.draw(b, 'smooth', null, { from: a.texture, way, reach })
        ;[a, b] = [b, a]
      }
    }
    return a
  }
  const [water, streams, roads, single] = [flat(triangles, 2), linesOf(rivers, 5), linesOf(ways, 5), new THREE.BufferGeometry()]
  const wet = pictures.picture(grid)
  pictures.render(wet, new THREE.Group(), 0)
  if (triangles.length) pictures.draw(wet, 'mask', water)
  if (rivers.length) pictures.draw(wet, 'stroke', streams)
  const shore = smooth(wet, [0, 0], [12, 48])
  const houses = pictures.picture(grid, { format: THREE.RGBAFormat })
  pictures.render(houses, new THREE.Group(), 0)
  for (const mesh of roofs) pictures.render(houses, mesh)
  const near = smooth(houses, [0, 2], [6, 16])
  const town = smooth(houses, [0, 0], [90, 90])
  const planted = pictures.picture(grid)
  pictures.render(planted, new THREE.Group(), 0)
  if (trees.length) {
    single.setAttribute('at', new THREE.BufferAttribute(trees, 2))
    single.setDrawRange(0, trees.length / 2)
    const points = new THREE.Points(single)
    pictures.draw(planted, 'tree', single, {}, { as: points })
  }
  const data = pictures.draw(pictures.picture(grid, { format: THREE.RGBAFormat, linear: true, stays: true }), 'site', null, { from: shore.texture, houses: near.texture, town: town.texture, trees: planted.texture })
  const way = pictures.picture(grid)
  pictures.render(way, new THREE.Group(), 1)
  if (ways.length) pictures.draw(way, 'way', roads, {}, { of: { inside, scale } })
  let [a, b] = [pictures.picture(grid, { format: THREE.RGBAFormat }), pictures.picture(grid, { format: THREE.RGBAFormat })]
  pictures.draw(a, 'seed', null, { from: houses.texture })
  const most = (40 / grid.cell) ** 2 + 1e-3
  for (let hop = 2 ** Math.ceil(Math.log2(cells(40) + 1) - 1); hop >= 1; hop /= 2) {
    pictures.draw(b, 'spread', null, { from: a.texture, hop, most })
    ;[a, b] = [b, a]
  }
  pictures.draw(b, 'spread', null, { from: a.texture, hop: 1, most })
  const lots = pictures.draw(pictures.picture(grid, { format: THREE.RGFormat, linear: true, stays: true }), 'lots', null, { from: b.texture, ways: way.texture }, { of: { bare: 150 } })
  const wide = { cell: 4 * grid.cell, x0: grid.x0, y0: grid.y0, w: Math.ceil(grid.w / 4), h: Math.ceil(grid.h / 4) }
  const storeys = pictures.draw(pictures.picture(wide, { fine: true }), 'storeys', null, { from: houses.texture, times: 4 })
  const crowd = pictures.draw(pictures.picture(wide, { linear: true, stays: true }), 'one', null, { from: smooth(storeys, [0, 0], [16, 16], 3).texture })
  for (const geometry of [water, streams, roads, single]) geometry.dispose()
  return { data, lots, crowd }
}
