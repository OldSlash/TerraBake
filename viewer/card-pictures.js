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
const AWAY = `${HEAD}uniform vec2 begin; // the cell of the map a draft begins with
flat in vec4 line;
flat in float wide;
out vec4 value;
// the metres from the middle of this cell to the line
float away() {
  vec2 along = line.zw - line.xy;
  vec2 from = grid.xy + (gl_FragCoord.xy + begin) * grid.z - line.xy;
  float long_ = dot(along, along);
  return length(from - along * (long_ > 0. ? clamp(dot(from, along) / long_, 0., 1.) : 0.));
}
`
const READ = `${HEAD}uniform sampler2D from;
out vec4 value;
`

// How far a place lies from a kerb or a shore is written to 2.5 m, but beyond some metres it is all the same:
// so only the tiles that hold something are kept, each with the first cells of the next ones, that the card
// smooths between cells within a tile. A table says where a tile lies in the store.
const TILE = 16
const ACROSS = 240 // tiles side by side in the store
const DRAFT = 512 // what is drawn at a time, with
const ROOM = 32 // cells around it
const COPIES = 64
const COPY_STEP = 32

const ONE = 65280 // from here on a number in the table is the one value of all cells of the tile, not its place

/** Reads such a picture in a shader; `at`: the place, 0 to 1 over the whole, `most`: its cells; 0 to 1. */
export const TILES_GLSL = `
uniform sampler2D tileStore;
uniform sampler2D acrossSteps;
uniform sampler2D downSteps;
float tileAt(highp usampler2D table, float first, vec2 at, vec2 most, float level) {
  // How far the place lies between two cells the card is asked, since it goes in steps and finds them by the number
  // of cells: every other cell of these holds 1.
  vec2 part = vec2(textureLod(acrossSteps, vec2(at.x, .5), level).x, textureLod(downSteps, vec2(.5, at.y), level).x);
  vec2 p = clamp(at * most, vec2(.5), most - .5) - .5;
  ivec2 cell = ivec2(p);
  part = abs(part - vec2(cell & 1));
  ivec2 tile = cell / ${TILE};
  int slot = int(texelFetch(table, tile, 0).x);
  if (slot >= ${ONE}) return float(slot - ${ONE}) / 255.;
  slot += int(first);
  ivec2 to = ivec2(slot % ${ACROSS}, slot / ${ACROSS}) * ${TILE + 1} + cell - tile * ${TILE};
  return mix(mix(texelFetch(tileStore, to, 0).x, texelFetch(tileStore, to + ivec2(1, 0), 0).x, part.x), mix(texelFetch(tileStore, to + ivec2(0, 1), 0).x, texelFetch(tileStore, to + 1, 0).x, part.x), part.y);
}
`
/** The shore as a picture with smaller copies gives it, in a `place` on the scene: the two finest in tiles. */
export const SHORE_GLSL = `${TILES_GLSL}
uniform highp usampler2D shoreField;
uniform highp usampler2D shoreHalf;
uniform sampler2D shoreFar;
uniform sampler2D copies;
uniform vec4 shoreAt;
uniform vec2 shoreSize;
uniform vec2 shoreFirst;
float shoreOf(vec2 place) {
  vec2 at = place * shoreAt.xy + shoreAt.zw;
  // which of the copies the card itself would read here: it is asked of a picture whose copies hold their number
  float level = texture2D(copies, at * shoreSize / ${COPIES}.).x * ${(255 / COPY_STEP).toFixed(6)};
  float value = texture2D(shoreFar, at).x;
  if (level < 2.) {
    vec2 most = floor(shoreSize / 2.);
    float next = level > 0. ? tileAt(shoreHalf, shoreFirst.y, at, most, 1.) : 0.;
    value = level < 1. ? mix(tileAt(shoreField, shoreFirst.x, at, shoreSize, 0.), next, level) : mix(next, value, level - 1.);
  }
  return value;
}
`
// A picture whose smaller copies hold 0, 1, 2 and so on, COPY_STEP apart.
let numbered = null
function copyNumbers () {
  if (numbered) return numbered
  const mipmaps = []
  for (let side = COPIES, k = 0; side >= 1; side /= 2, k++) mipmaps.push({ data: new Uint8Array(side * side).fill(k * COPY_STEP), width: side, height: side })
  numbered = new THREE.DataTexture(mipmaps[0].data, COPIES, COPIES, THREE.RedFormat)
  Object.assign(numbered, { mipmaps, generateMipmaps: false, unpackAlignment: 1, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, magFilter: THREE.LinearFilter, minFilter: THREE.LinearMipmapLinearFilter, needsUpdate: true })
  return numbered
}

// A row of `n` cells of which every other holds 1, and the same of half as many; `down`: a column.
function everyOther (n, down = false) {
  const mipmaps = []
  for (let k = 0, side = n; ; k++, side = Math.floor(side / 2)) {
    const [width, height] = down ? [1, side] : [side, 1]
    mipmaps.push({ data: Uint8Array.from({ length: side }, (_, i) => (k < 2 ? 255 * (i & 1) : 0)), width, height })
    if (side <= 1) break
  }
  const map = new THREE.DataTexture(mipmaps[0].data, mipmaps[0].width, mipmaps[0].height, THREE.RedFormat)
  return Object.assign(map, { mipmaps, generateMipmaps: false, unpackAlignment: 1, magFilter: THREE.LinearFilter, minFilter: THREE.LinearMipmapNearestFilter, needsUpdate: true })
}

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
uniform vec2 begin;
bool isWet(vec2 at) {
  ivec2 cell = ivec2(floor((at - grid.xy) / grid.z));
  return any(lessThan(cell, ivec2(0))) || any(greaterThanEqual(cell, ivec2(size))) || texelFetch(from, cell - ivec2(begin), 0).x > .5;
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
uniform vec2 begin;
uniform vec2 whole;
void main() {
  ivec2 first = ivec2(gl_FragCoord.xy) * times;
  ivec2 most = ivec2(whole);
  vec2 sum = vec2(0.);
  for (int j = 0; j < times; j++) for (int i = 0; i < times; i++) {
    ivec2 cell = first + ivec2(i, j);
    if (all(lessThan(cell, most))) sum += vec2(texelFetch(from, cell - ivec2(begin), 0).x > .5 ? 1. : 0., 1.);
  }
  value = vec4(sum / float(times * times), 0., 1.);
}`],
  // the tiles of a draft laid into the store, each where its number says
  lay: () => [`${HEAD}uniform highp usampler2D list;
flat out ivec2 shift;
void main() {
  int n = gl_VertexID / 6;
  int k = gl_VertexID % 6;
  ivec2 tile = ivec2(texelFetch(list, ivec2(n % 256, n / 256), 0).xy);
  ivec2 slot = ivec2(n % ${ACROSS}, n / ${ACROSS}) * ${TILE + 1};
  ivec2 to = slot + ivec2(k == 1 || k > 3, k == 2 || k == 3 || k == 5) * ${TILE + 1};
  shift = tile * ${TILE} - slot;
  gl_Position = vec4(vec2(to) / size * 2. - 1., 0., 1.);
}`, `${READ}uniform vec2 begin;
flat in ivec2 shift;
void main() { value = vec4(texelFetch(from, ivec2(gl_FragCoord.xy) + shift - ivec2(begin), 0).x); }`],
  // a cell for four of the draft it is read from
  half: () => [ALL, `${READ}uniform vec2 begin;
void main() {
  ivec2 cell = 2 * ivec2(gl_FragCoord.xy) - ivec2(begin);
  value = vec4((texelFetch(from, cell, 0).x + texelFetch(from, cell + ivec2(1, 0), 0).x + texelFetch(from, cell + ivec2(0, 1), 0).x + texelFetch(from, cell + 1, 0).x) * .25);
}`],
  // of every tile: whether it holds more than one value, and the first of them
  sum: () => [ALL, `${READ}uniform vec2 begin;
uniform int below; // the row the tiles of this picture begin with
void main() {
  ivec2 cell = (ivec2(gl_FragCoord.xy) - ivec2(0, below)) * ${TILE} - ivec2(begin);
  float first = texelFetch(from, cell, 0).x;
  float more = 0.;
  for (int j = 0; j <= ${TILE}; j++) for (int i = 0; i <= ${TILE}; i++) more += abs(texelFetch(from, cell + ivec2(i, j), 0).x - first);
  value = vec4(more > 0. ? 1. : 0., first, 0., 1.);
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
uniform int above;
void main() { vec4 v = texelFetch(from, ivec2(gl_FragCoord.xy) + ivec2(0, above), 0); value = vec4(v[which.x], v[which.y], 0., 1.); }`],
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
  // a number for the first of a cell's four and for the third, another for the last
  put: () => [ALL, `${READ}uniform int above;
void main() { vec2 v = texelFetch(from, ivec2(gl_FragCoord.xy) - ivec2(0, above), 0).xy; value = vec4(v.x, 0., v.x, v.y); }`],
  // one of two numbers over cells `times` as wide, of what lies at their middles, as two bytes from -1/4 to 5/4
  middles: () => [ALL, `${READ}uniform int above;
uniform int times;
uniform int second;
void main() {
  ivec2 first = ivec2(gl_FragCoord.xy) * times + times / 2 - 1 - ivec2(0, above);
  ivec2 most = textureSize(from, 0) - 1;
  vec2 sum = texelFetch(from, min(first, most), 0).xy + texelFetch(from, min(first + ivec2(1, 0), most), 0).xy + texelFetch(from, min(first + ivec2(0, 1), most), 0).xy + texelFetch(from, min(first + 1, most), 0).xy;
  float v = floor(((second == 0 ? sum.x : sum.y) / 4. + .25) / 1.5 * 65535. + .5);
  value = vec4(floor(v / 256.), mod(v, 256.), floor(v / 256.), mod(v, 256.)) / 255.;
}`],
  // two such numbers, so that a smooth curve drawn by them (natural-materials.js `broadly`) passes through
  // them, with a cell more on every side, where it goes on as it bends. A pass of its own: in one text with
  // `middles` the driver took 190 ms to build it, for which the page waits.
  broad: () => [ALL, `${READ}vec2 at(ivec2 cell) {
  vec4 v = floor(texelFetch(from, cell, 0) * 255. + .5);
  return (v.rb * 256. + v.ga) / 65535. * 1.5 - .25;
}
vec2 goesOn(ivec2 cell, ivec2 most) {
  ivec2 near = clamp(cell, ivec2(0), most);
  ivec2 off = cell - near;
  return 3. * (at(near) - at(max(near - off, 0))) + at(max(near - 2 * off, 0));
}
void main() {
  ivec2 cell = ivec2(gl_FragCoord.xy) - 1;
  ivec2 most = textureSize(from, 0) - 1;
  ivec2 near = clamp(cell, ivec2(0), most);
  vec2 bend = 4. * at(near) - goesOn(near + ivec2(1, 0), most) - goesOn(near - ivec2(1, 0), most) - goesOn(near + ivec2(0, 1), most) - goesOn(near - ivec2(0, 1), most);
  vec2 v = floor((goesOn(cell, most) + bend / 6. + .25) / 1.5 * 65535. + .5);
  value = vec4(floor(v.x / 256.), mod(v.x, 256.), floor(v.y / 256.), mod(v.y, 256.)) / 255.;
}`],
  // which of eight cells, two by four, a house covers
  covered: () => [ALL, `${READ}uniform int above;
void main() {
  ivec2 first = ivec2(gl_FragCoord.xy) * ivec2(2, 4) - ivec2(0, above);
  ivec2 most = textureSize(from, 0);
  int bits = 0;
  for (int k = 0; k < 8; k++) {
    ivec2 at = first + ivec2(k & 1, k >> 1);
    if (all(lessThan(at, most)) && texelFetch(from, at, 0).y > .5) bits |= 1 << k;
  }
  value = vec4(float(bits) / 255.);
}`],
  // two of four cells each, `corners`: which of them; heights as `heights` writes them
  corners: ({ tall }) => [ALL, `${READ}uniform int above;
uniform ivec4 corners;
float high(ivec2 corner) {
  ivec2 cell = min(ivec2(gl_FragCoord.xy) * 2 + corner - ivec2(0, above), textureSize(from, 0) - 1);
  return min(texelFetch(from, cell, 0).x * ${(tall * 4).toFixed(1)} / 255., 1.);
}
void main() { value = vec2(high(corners.xy), high(corners.zw)).xyxy; }`],
  // the ground beside houses and trees
  beside: () => [ALL, `${READ}uniform sampler2D trees;
uniform int above;
void main() {
  ivec2 cell = ivec2(gl_FragCoord.xy);
  vec2 foot = texelFetch(from, cell - ivec2(0, above), 0).xy;
  value = vec4(0., min(1., .72 * min(1., foot.x + texelFetch(trees, cell, 0).x) + foot.y), 0., 0.);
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
  heights: ({ tall }) => [ALL, `${READ}uniform int above;
void main() { vec2 v = texelFetch(from, ivec2(gl_FragCoord.xy) - ivec2(0, above), 0).xy; value = vec4(min(v.x * ${(tall * 4).toFixed(1)} / 255., 1.), v.y, 0., 1.); }`]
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
    this.free = [] // of them those that may be drawn over
    this.before = { target: renderer.getRenderTarget(), clear: renderer.autoClear, colour: renderer.getClearColor(new THREE.Color()), alpha: renderer.getClearAlpha() }
    renderer.autoClear = false
    // heights and shares are smoothed as halves of floats where the card can draw them
    this.fine = renderer.extensions.has('EXT_color_buffer_float') || renderer.extensions.has('EXT_color_buffer_half_float') ? THREE.HalfFloatType : THREE.UnsignedByteType
  }

  /** A picture over a grid (raster.js), empty or with what was left in it; `fine`: of two smooth numbers,
   * only read by a pass; `stays`: not let go of by `done`. Shaders read cells without a filter, so that one
   * that is only drawn over has the filter of one that stays, and may become it. */
  picture (grid, { format = THREE.RedFormat, fine = false, mipmaps = false, stays = false } = {}) {
    const k = this.free.findIndex(({ width, height, texture }) => width === grid.w && height === grid.h && !mipmaps &&
      (fine ? texture.type === this.fine && texture.format === THREE.RGFormat : texture.type === THREE.UnsignedByteType && texture.format === format))
    if (k >= 0) {
      const [target] = this.free.splice(k, 1)
      if (stays) this.spent.splice(this.spent.indexOf(target), 1)
      return Object.assign(target, { grid })
    }
    const filter = fine ? THREE.NearestFilter : THREE.LinearFilter
    const target = new THREE.WebGLRenderTarget(grid.w, grid.h, { format: fine ? THREE.RGFormat : format, type: fine ? this.fine : THREE.UnsignedByteType, magFilter: filter, minFilter: mipmaps ? THREE.LinearMipmapLinearFilter : filter, generateMipmaps: mipmaps, depthBuffer: false })
    target.grid = grid
    if (!stays) this.spent.push(target)
    return target
  }

  /** Pictures that nobody reads any more: the next of their kind are drawn over them, so that no more
   * of them stand on the card at once than are read at once. */
  drop (...targets) { this.free.push(...targets) }

  /** Lets go of the pictures that may be drawn over: none of their kind is drawn again. */
  clear () {
    for (const target of this.free) target.dispose()
    this.spent = this.spent.filter(target => !this.free.includes(target))
    this.free.length = 0
    // the card gives nothing back before it is told that there is no more to come
    this.renderer.getContext().flush()
  }

  /** A table of whole numbers, w wide and h high, that shaders read by its cells. */
  numbers ({ w, h }, internalFormat) {
    const [format, type] = internalFormat === 'R16UI' ? [THREE.RedIntegerFormat, THREE.UnsignedShortType] : [THREE.RGIntegerFormat, THREE.UnsignedIntType]
    const target = new THREE.WebGLRenderTarget(w, h, { format, type, internalFormat, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false })
    target.grid = { w, h, x0: 0, y0: 0, cell: 1 }
    this.renderer.initRenderTarget(target)
    return target
  }

  /** The material of a shader that works out every cell, by its `key`; of one of SHADERS by its name. */
  painter (key, fragment) {
    if (!this.materials.has(key)) this.materials.set(key, new THREE.RawShaderMaterial({ name: key, glslVersion: THREE.GLSL3, vertexShader: ALL, fragmentShader: 'precision highp float;\nprecision highp int;\n' + fragment, uniforms: {}, depthTest: false, depthWrite: false, side: THREE.DoubleSide, blending: THREE.NoBlending }))
    return this.materials.get(key)
  }

  drawer (name, of = {}) {
    if (!this.materials.has(name)) {
      const [vertexShader, fragmentShader, blendEquation] = SHADERS[name](of)
      this.materials.set(name, new THREE.RawShaderMaterial({ name, glslVersion: THREE.GLSL3, vertexShader, fragmentShader, uniforms: {}, depthTest: false, depthWrite: false, side: THREE.DoubleSide, blending: blendEquation ? THREE.CustomBlending : THREE.NoBlending, ...(blendEquation && { blendEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor }) }))
    }
    return this.materials.get(name)
  }

  /** Has the driver build such shaders side by side, before each is waited for in its turn. */
  ahead (materials) {
    const all = new THREE.Scene()
    for (const material of materials) all.add(new THREE.Mesh(everyCell, material))
    this.renderer.compile(all, this.camera)
  }

  /** Works out every cell of a table by the shader `fragment`, built once under its `key`. */
  paint (target, key, fragment, uniforms) {
    const material = this.painter(key, fragment)
    for (const [name, value] of Object.entries(uniforms)) (material.uniforms[name] ??= { value: null }).value = value
    material.uniforms.grid ??= { value: null }
    material.uniforms.size ??= { value: null }
    this.render(target, new THREE.Mesh(everyCell, material))
  }

  /** Draws into a picture: `name` one of SHADERS, `geometry` null for every cell; `clear`: what it holds before (0 or 1);
   * `only`: which of its four numbers are written; `rows`: the first row that is written and how many. */
  draw (target, name, geometry, uniforms = {}, { clear = null, of = {}, as = null, only = null, rows = null, columns = null } = {}) {
    const material = this.drawer(name, of)
    material.uniforms.grid ??= { value: null }
    material.uniforms.size ??= { value: null }
    material.uniforms.above ??= { value: 0 }
    material.uniforms.above.value = 0
    material.uniforms.begin ??= { value: null }
    material.uniforms.begin.value = [0, 0]
    for (const [key, value] of Object.entries(uniforms)) (material.uniforms[key] ??= { value: null }).value = value
    if (as) as.material = material
    const gl = this.renderer.getContext()
    if (rows) {
      target.scissor.set(columns?.[0] ?? 0, rows[0], columns?.[1] ?? target.width, rows[1])
      target.scissorTest = true
    }
    if (only) {
      // three.js writes all of them or none, and tells the card only when that changes
      this.renderer.state.buffers.color.setMask(true)
      gl.colorMask(...only)
    }
    this.render(target, as ?? new THREE.Mesh(geometry ?? everyCell, material), clear)
    if (only) gl.colorMask(true, true, true, true)
    target.scissorTest = false
    return target
  }

  /** Two numbers of the picture `from` (`which`) taken through `passes` of the shader `name`, [way, reach] each, in
   * strips `high` rows high, so that only two such strips stand on the card and not two whole pictures.
   * `use` (texture, above, rows): called for each strip; `above`: the row of the map its first row is. */
  inStrips (from, which, name, passes, high, use) {
    const { grid } = from
    // what lies beyond the rows a strip is made for: as far as its passes reach
    const beyond = passes.reduce((sum, [way, reach]) => sum + way[1] * Math.max(...reach), 0)
    const rows = high < grid.h ? high - 2 * beyond : grid.h
    const strip = { ...grid, h: Math.min(high, grid.h) }
    let [a, b] = [this.picture(strip, { fine: true }), this.picture(strip, { fine: true })]
    for (let y = 0; y < grid.h; y += rows) {
      const above = Math.max(0, Math.min(y - beyond, grid.h - strip.h))
      this.draw(a, 'pick', null, { from: from.texture, which, above })
      for (const [way, reach] of passes) {
        this.draw(b, name, null, { from: a.texture, way, reach })
        ;[a, b] = [b, a]
      }
      use(a.texture, above, [y, Math.min(rows, grid.h - y)])
    }
    this.drop(a, b)
  }

  /** Draws (`act`) into a draft as into the whole picture over `grid`, of which it holds the cells from `corner` on. */
  part (draft, grid, [x, y], act) {
    const own = draft.grid
    draft.grid = grid
    draft.viewport.set(-x, -y, grid.w, grid.h)
    act()
    draft.grid = own
    draft.viewport.set(0, 0, own.w, own.h)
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

  /** Between two pictures the renderer is another's (`pause`), then this one's again. */
  pause () {
    this.renderer.setRenderTarget(this.before.target)
    this.renderer.autoClear = this.before.clear
    this.renderer.setClearColor(this.before.colour, this.before.alpha)
  }

  resume () { this.renderer.autoClear = false }

  done () {
    const { renderer, before } = this
    renderer.setRenderTarget(before.target)
    renderer.autoClear = before.clear
    renderer.setClearColor(before.colour, before.alpha)
    for (const target of this.spent) target.dispose()
    renderer.getContext().flush()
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

/**
 * The kerbs and the shore of a map for the model look, in tiles: { store, kerb, shore, open }. `kerbs`: what
 * `kerbEdges` gives, or null; `shores`: what `shoreEdges` gives, or null; `grids`: { kerb, shore }, of the same cells.
 * `inside`: the metres a kerb is written from inside its road; `land`, `water`, `steps`: how the metres from the
 * shore are written (raster.js). Everything is drawn in drafts of DRAFT cells, one after the other.
 */
export function * edgePictures (pictures, { kerbs, shores }, grids, extent, { inside, land, water, steps }) {
  const grid = grids.shore
  const of = { inside, land, water, steps }
  const [across, down] = [Math.ceil(grid.w / TILE), Math.ceil(grid.h / TILE)]
  const layers = [kerbs && { name: 'kerb', size: 1 }, shores && { name: 'shore', size: 1 }, shores && { name: 'half', size: 2 }].filter(Boolean)
  let below = 0
  for (const layer of layers) {
    Object.assign(layer, { below, across: Math.ceil(across / layer.size), down: Math.ceil(down / layer.size) })
    below += layer.down
  }
  const drafts = []
  for (let y = 0; y < grid.h; y += DRAFT) for (let x = 0; x < grid.w; x += DRAFT) drafts.push({ x, y, ranges: {} })
  const lines = { kerb: kerbs && linesOf(kerbs, 5), shore: shores && linesOf(shores.edges, 4), river: shores && linesOf(shores.rivers, 5) }
  const flat = new THREE.BufferGeometry()
  if (shores) {
    flat.setAttribute('at', new THREE.BufferAttribute(shores.triangles, 2))
    // without places of its own three.js does not know how much there is
    flat.setDrawRange(0, shores.triangles.length / 2)
  }
  const wide = side => ({ ...grid, w: side, h: side })
  const box = new THREE.Vector4(...extent)
  // Every draft, `use` (name, picture, the cell it begins with, draft) told of what is in it; `wet`: of the water in it.
  const drawn = (use, wetted = null) => {
    for (const at of drafts) {
      const begin = [at.x - ROOM, at.y - ROOM]
      const [wet, metres, picture] = [0, 1, 2].map(() => pictures.picture(wide(DRAFT + 2 * ROOM)))
      const half = pictures.picture(wide(DRAFT / 2 + ROOM))
      if (kerbs) {
        pictures.part(picture, grids.kerb, begin, () => pictures.draw(picture, 'kerb', lines.kerb, { begin }, { clear: 1, of }))
        use('kerb', picture, begin, at)
      }
      if (shores) {
        pictures.part(wet, grid, begin, () => {
          pictures.render(wet, new THREE.Group(), 0)
          if (shores.triangles.length) pictures.draw(wet, 'mask', flat)
        })
        pictures.part(metres, grid, begin, () => {
          pictures.render(metres, new THREE.Group(), 1)
          if (shores.edges.length) pictures.draw(metres, 'shore', lines.shore, { from: wet.texture, box, begin }, { of })
        })
        pictures.draw(picture, 'sides', null, { from: wet.texture, far: metres.texture }, { of })
        if (shores.rivers.length) pictures.part(picture, grid, begin, () => pictures.draw(picture, 'river', lines.river, { begin }, { of }))
        use('shore', picture, begin, at)
        pictures.draw(half, 'half', null, { from: picture.texture })
        use('half', half, begin.map(v => v / 2), at)
        wetted?.(wet, half, begin, at)
      }
      pictures.drop(wet, metres, picture, half)
    }
  }
  // the share of water within some 200 m, over cells of about 16 m
  const times = Math.max(1, Math.round(16 / grid.cell))
  const coarse = { cell: grid.cell * times, x0: grid.x0, y0: grid.y0, w: Math.ceil(grid.w / times), h: Math.ceil(grid.h / times) }
  let [a, b] = shores ? [pictures.picture(coarse, { fine: true }), pictures.picture(coarse, { fine: true })] : []
  // cells of four times the width, and the smaller copies of them
  const far = shores && pictures.picture({ ...grid, cell: 4 * grid.cell, w: Math.max(1, grid.w >> 2), h: Math.max(1, grid.h >> 2) }, { mipmaps: true, stays: true })
  if (far) far.texture.mipmapsAutoUpdate = false
  // First only what every tile holds is asked: one that holds a single value needs no place.
  const sums = pictures.picture({ ...grid, w: across, h: below }, { format: THREE.RGBAFormat })
  drawn((name, picture, begin, at) => {
    const layer = layers.find(layer => layer.name === name)
    const side = DRAFT / TILE / layer.size
    const [i, j] = [at.x / TILE / layer.size, at.y / TILE / layer.size]
    const [w, h] = [Math.min(side, layer.across - i), Math.min(side, layer.down - j)]
    pictures.draw(sums, 'sum', null, { from: picture.texture, begin, below: layer.below }, { columns: [i, w], rows: [layer.below + j, h] })
  }, (wet, half, begin, at) => {
    far.texture.mipmapsAutoUpdate = at === drafts.at(-1)
    pictures.draw(far, 'half', null, { from: half.texture, begin: begin.map(v => v / 2) }, { columns: [at.x / 4, DRAFT / 4], rows: [at.y / 4, DRAFT / 4] })
    const [i, j] = [Math.ceil(at.x / times), Math.ceil(at.y / times)]
    pictures.draw(a, 'coarse', null, { from: wet.texture, times, begin, whole: [grid.w, grid.h] }, { columns: [i, Math.ceil((at.x + DRAFT) / times) - i], rows: [j, Math.ceil((at.y + DRAFT) / times) - j] })
  })
  // the card is asked when it has done with it
  yield
  const held = new Uint8Array(4 * across * below)
  pictures.renderer.readRenderTargetPixels(sums, 0, 0, across, below, held)
  // the tiles in the order the drafts are drawn, those of a draft one after another; the tables that say where
  const places = []
  for (const layer of layers) {
    layer.table = new Uint16Array(layer.across * layer.down)
    layer.first = places.length / 2
    const side = DRAFT / TILE / layer.size
    for (const { x, y, ranges } of drafts) {
      const from = places.length / 2
      const [i0, j0] = [x / TILE / layer.size, y / TILE / layer.size]
      for (let j = j0; j < Math.min(j0 + side, layer.down); j++) {
        for (let i = i0; i < Math.min(i0 + side, layer.across); i++) {
          const k = 4 * ((layer.below + j) * across + i)
          layer.table[j * layer.across + i] = held[k] ? places.length / 2 - layer.first : ONE + held[k + 1]
          if (held[k]) places.push(i, j)
        }
      }
      ranges[layer.name] = [from, places.length / 2 - from]
    }
  }
  const count = Math.max(1, places.length / 2)
  const store = pictures.picture({ w: ACROSS * (TILE + 1), h: Math.ceil(count / ACROSS) * (TILE + 1), x0: 0, y0: 0, cell: 1 }, { stays: true })
  // a table has two bytes for a tile
  const table = (data, w, h, format, type, internalFormat) => {
    const map = new THREE.DataTexture(data, w, h, format, type)
    Object.assign(map, { internalFormat, unpackAlignment: 1, needsUpdate: true })
    return map
  }
  const listed = new Uint8Array(2 * 256 * Math.ceil(count / 256))
  listed.set(places)
  const list = table(listed, 256, listed.length / 512, THREE.RGIntegerFormat, THREE.UnsignedByteType, 'RG8UI')
  const tables = Object.fromEntries(layers.map(layer => [layer.name, table(layer.table, layer.across, layer.down, THREE.RedIntegerFormat, THREE.UnsignedShortType, 'R16UI')]))
  const tiles = new THREE.BufferGeometry()
  drawn((name, picture, begin, { ranges }) => {
    const [first, many] = ranges[name]
    if (!many) return
    tiles.setDrawRange(6 * first, 6 * many)
    pictures.draw(store, 'lay', tiles, { from: picture.texture, list, begin })
  })
  let open = null
  if (shores) {
    for (const way of [[1, 0], [0, 1], [1, 0], [0, 1]]) {
      pictures.draw(b, 'mean', null, { from: a.texture, way, reach: [5, 5] })
      ;[a, b] = [b, a]
    }
    open = pictures.draw(pictures.picture(coarse, { stays: true }), 'share', null, { from: a.texture })
    pictures.drop(a, b)
  }
  pictures.drop(sums)
  pictures.clear()
  list.dispose()
  for (const geometry of [flat, tiles, ...Object.values(lines)]) geometry?.dispose()
  const [size, at] = [new THREE.Vector2(grid.w, grid.h), new THREE.Vector4(...placeOf(grid))]
  const [acrossSteps, downSteps] = [everyOther(grid.w), everyOther(grid.h, true)]
  return {
    // what the shaders read, by its name in them
    uniforms: {
      tileStore: store.texture,
      acrossSteps,
      downSteps,
      ...(kerbs && { kerbField: tables.kerb, kerbAt: at, kerbSize: size }),
      ...(shores && { shoreField: tables.shore, shoreHalf: tables.half, shoreFar: far.texture, copies: copyNumbers(), shoreAt: at, shoreSize: size, shoreFirst: new THREE.Vector2(...layers.slice(-2).map(layer => layer.first)), openField: open.texture, openAt: new THREE.Vector4(...placeOf(coarse)) })
    },
    tiles: count,
    leave: leaving([store, far, open, acrossSteps, downSteps, ...Object.values(tables)])
  }
}

// Made apart, so that it holds these alone and not the lines they were drawn from.
const leaving = list => () => { for (const one of list) one?.dispose() }

// The rows of a strip in which two numbers are smoothed: whole cells of a picture four times as coarse.
const cellsOf = (grid, metres) => Math.max(1, Math.round(metres / grid.cell))
const stripHigh = grid => 4 * Math.ceil(grid.h / 16) + 4 * cellsOf(grid, 90) + 16

export const TALL_M = 90 // a house counts as no higher

/** The mean height of the houses around a place and the share of the ground they cover close by: the
 * two numbers of `into`, a picture at least as wide and high, whose cells from the first on are those of
 * `grid` (null: a picture of its own).
 * `half`: `into` has cells twice as wide: of the four of `grid` in one of them two lie there, along the
 * diagonal, the other two in `rest`, and in `cover` which of them a house covers, eight in a byte
 * (model.js `housesAround`).
 * `roofs`: meshes that write the height of a roof (of TALL_M) and 1, the higher one staying. */
export function deepPicture (pictures, roofs, grid, into = null, half = false) {
  const coarse = { ...grid, cell: 2 * grid.cell, w: Math.ceil(grid.w / 2), h: Math.ceil(grid.h / 2) }
  const deep = into ?? pictures.picture(half ? coarse : grid, { format: THREE.RGFormat, stays: true })
  // in strips, the houses too: what lies beyond the rows a strip is made for is as far as the four means reach
  const passes = [[[1, 0], [2, 1]], [[0, 1], [2, 1]], [[1, 0], [2, 0]], [[0, 1], [2, 0]]]
  const beyond = 4
  const cover = half ? pictures.picture({ ...coarse, h: Math.ceil(grid.h / 4) }, { stays: true }) : null
  const rest = half ? pictures.picture(coarse, { format: THREE.RGFormat, stays: true }) : null
  // as high as those of `sitePictures`, to be drawn over them
  const strip = { ...grid, h: Math.min(grid.h, stripHigh(grid)) }
  const rows = strip.h < grid.h ? strip.h - 2 * beyond : grid.h
  let [a, b] = [pictures.picture(strip, { fine: true }), pictures.picture(strip, { fine: true })]
  for (let y = 0; y < grid.h; y += rows) {
    const above = Math.max(0, Math.min(y - beyond, grid.h - strip.h))
    // drawn as on the whole picture, of which the strip is a part
    a.grid = grid
    a.viewport.set(0, -above, grid.w, grid.h)
    pictures.render(a, new THREE.Group(), 0)
    for (const mesh of roofs) pictures.render(a, mesh)
    a.grid = strip
    a.viewport.set(0, 0, strip.w, strip.h)
    const n = Math.min(rows, grid.h - y)
    if (half) pictures.draw(cover, 'covered', null, { from: a.texture, above }, { rows: [y / 4, Math.ceil(n / 4)] })
    for (const [way, reach] of passes) {
      pictures.draw(b, 'mean', null, { from: a.texture, way, reach })
      ;[a, b] = [b, a]
    }
    if (!half) pictures.draw(deep, 'heights', null, { from: a.texture, above }, { of: { tall: TALL_M }, rows: [y, n] })
    else {
      const part = { of: { tall: TALL_M }, rows: [y / 2, Math.ceil(n / 2)] }
      pictures.draw(deep, 'corners', null, { from: a.texture, above, corners: [0, 0, 1, 1] }, part)
      pictures.draw(rest, 'corners', null, { from: a.texture, above, corners: [1, 0, 0, 1] }, part)
    }
  }
  pictures.drop(a, b)
  pictures.clear()
  const at = placeOf(grid)
  // counted in cells
  if (half) return { ...result(deep), cover, rest, cells: [grid.w, grid.h], at: [at[0] * grid.w, at[1] * grid.h, at[2] * grid.w, at[3] * grid.h] }
  const [x, y] = [grid.w / deep.width, grid.h / deep.height]
  return { ...result(deep), at: [at[0] * x, at[1] * y, at[2] * x, at[3] * y] }
}

/**
 * What the natural look reads of the map from above: { data, crowd, broad }. `data`: water, smoothed
 * so that its shore falls off; how near a house or a single tree stands; the metres from the edge of a road with a pavement,
 * `inside` it at first, `scale` to a metre; and the tone of the nearest house within 40 m, that of bare
 * earth where there is none. `crowd`: how high the city stands around, its streets counted in, over
 * cells four times as wide. `broad`: how built up the place is and water again over a wider way, over cells of about 16 m. `triangles` of the water and `rivers` as `shorePictures` takes them, `ways`:
 * the pieces of those roads, `trees`: places of single trees, `roofs` (blocks.js `roofsFromAbove`)
 * write of a house: 1, its tone, the shade at its foot and its height, half a metre a step.
 * `lend`: the picture of two numbers that the metres were worked out in comes with them (`heights`), for
 * `deepPicture` to draw over.
 */
const BARE = 150 // how bare earth is written among the houses' tones
/** Has the shaders of `sitePictures` built ahead, side by side, with those of `others` ([key, text] each). */
export function siteAhead (renderer, way, others) {
  const pictures = new Pictures(renderer)
  const plain = ['seed', 'spread', 'storeys', 'pick', 'smooth', 'one', 'mask', 'stroke', 'tree', 'beside', 'put', 'middles', 'broad']
  pictures.ahead([...others.map(one => pictures.painter(...one)), pictures.drawer('way', way), pictures.drawer('lots', { bare: BARE }), ...plain.map(name => pictures.drawer(name))])
  pictures.done()
}

export function sitePictures (pictures, { triangles, rivers, ways, trees, roofs }, grid, { inside, scale }, lend = false) {
  const cells = metres => cellsOf(grid, metres)
  const flat = (list, size) => {
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('at', new THREE.BufferAttribute(list, size))
    geometry.setDrawRange(0, list.length / size)
    return geometry
  }
  // two numbers smoothed over that many metres each, twice
  const high = stripHigh(grid)
  const smooth = (from, which, metres, use, times = 2) => {
    const reach = metres.map(m => Math.max(1, Math.round(m / from.grid.cell)))
    pictures.inStrips(from, which, 'smooth', Array.from({ length: times }, () => [[[1, 0], reach], [[0, 1], reach]]).flat(), high, use)
  }
  const [water, streams, roads, single] = [flat(triangles, 2), linesOf(rivers, 5), linesOf(ways, 5), new THREE.BufferGeometry()]
  // One after the other, each let go of as soon as it is read, and `data` drawn over while it is still
  // empty: whole pictures are the largest things on the card while a map is made.
  const data = pictures.picture(grid, { format: THREE.RGBAFormat, stays: true })
  const houses = pictures.picture(grid, { format: THREE.RGBAFormat })
  const city = () => {
    pictures.render(houses, new THREE.Group(), 0)
    for (const mesh of roofs) pictures.render(houses, mesh)
  }
  city()
  pictures.draw(data, 'seed', null, { from: houses.texture })
  let [a, b] = [data, houses]
  const most = (40 / grid.cell) ** 2 + 1e-3
  for (let hop = 2 ** Math.ceil(Math.log2(cells(40) + 1) - 1); hop >= 1; hop /= 2) {
    pictures.draw(b, 'spread', null, { from: a.texture, hop, most })
    ;[a, b] = [b, a]
  }
  pictures.draw(b, 'spread', null, { from: a.texture, hop: 1, most })
  const way = pictures.picture(grid)
  pictures.render(way, new THREE.Group(), 1)
  if (ways.length) pictures.draw(way, 'way', roads, {}, { of: { inside, scale } })
  // worked out beside `data`, which may be what they are read from, and laid into its other two numbers
  const lots = pictures.draw(pictures.picture(grid, { format: THREE.RGFormat, stays: lend }), 'lots', null, { from: b.texture, ways: way.texture }, { of: { bare: BARE } })
  pictures.draw(data, 'put', null, { from: lots.texture, above: 0 }, { only: [false, false, true, true] })
  pictures.drop(way)
  if (!lend) pictures.drop(lots)
  // the houses once more: they were drawn over
  city()
  const wide = { cell: 4 * grid.cell, x0: grid.x0, y0: grid.y0, w: Math.ceil(grid.w / 4), h: Math.ceil(grid.h / 4) }
  const storeys = pictures.draw(pictures.picture(wide, { fine: true }), 'storeys', null, { from: houses.texture, times: 4 })
  const crowd = pictures.picture(wide, { stays: true })
  const times = grid.cell > 6 ? 2 : 4
  const broad = pictures.picture({ cell: times * grid.cell, x0: grid.x0 - times * grid.cell, y0: grid.y0 - times * grid.cell, w: Math.ceil(grid.w / times) + 2, h: Math.ceil(grid.h / times) + 2 }, { format: THREE.RGBAFormat, stays: true })
  const middles = pictures.picture({ ...broad.grid, w: broad.width - 2, h: broad.height - 2 }, { format: THREE.RGBAFormat })
  const broadly = second => (from, above, [y, n]) => pictures.draw(middles, 'middles', null, { from, above, times, second: Number(second) }, { only: [!second, !second, second, second], rows: [y / times, Math.ceil(n / times)] })
  smooth(storeys, [0, 0], [16, 16], from => pictures.draw(crowd, 'one', null, { from }), 3)
  // the ground beside houses and trees
  const planted = pictures.picture(grid)
  pictures.render(planted, new THREE.Group(), 0)
  if (trees.length) {
    single.setAttribute('at', new THREE.BufferAttribute(trees, 2))
    single.setDrawRange(0, trees.length / 2)
    const points = new THREE.Points(single)
    pictures.draw(planted, 'tree', single, {}, { as: points })
  }
  smooth(houses, [0, 2], [6, 16], (from, above, rows) => pictures.draw(data, 'beside', null, { from, above, trees: planted.texture }, { only: [false, true, false, false], rows }))
  pictures.drop(planted)
  // how built up a place is
  smooth(houses, [0, 0], [90, 90], broadly(false))
  // water, and water over a wider way
  const wet = pictures.picture(grid)
  pictures.render(wet, new THREE.Group(), 0)
  if (triangles.length) pictures.draw(wet, 'mask', water)
  if (rivers.length) pictures.draw(wet, 'stroke', streams)
  smooth(wet, [0, 0], [12, 48], (from, above, rows) => {
    pictures.draw(data, 'put', null, { from, above }, { only: [true, false, false, false], rows })
    broadly(true)(from, above, rows)
  })
  pictures.draw(broad, 'broad', null, { from: middles.texture })
  for (const geometry of [water, streams, roads, single]) geometry.dispose()
  return { data, crowd, broad, ...(lend && { heights: lots }) }
}
