// The edits of shaders that keep the picture steady while the camera moves.
//
// Surfaces in one plane: which of the two is seen (`before`).
//
// Houses smaller than a pixel: they draw nearer to the mean of the city (`calmAt`).
//
// What is narrower than a pixel: a road, a walk, a deck or a parapet that covers less than a pixel of
// the picture breaks into dots that come and go, because the graphics card asks only a few points of
// every pixel. So the vertex shader makes such a ribbon as wide as LEAST_PX and draws it paler by as
// much, over what lies under it: it fades steadily instead (`thin`). The vertices of a ribbon lie in
// pairs, one on each side of it (segments.js `strip`, `wall`), so a vertex needs the one before or
// after it. It is read from the same buffer, a vertex aside: the buffers have one vertex more at each
// end (`besides`), and lie on the graphics card once.
//
// An end that is cut along another way may run out into a wedge, whose pairs lie close together (joints.js).
// So the vertices hand on how wide the ribbon is there, and every pixel works out from it how pale it is:
// only the tip that is narrower than a pixel fades, not the whole piece up to the next pair.

import { THREE } from './three-of-page.js'

/**
 * The text of a vertex shader by which one of two surfaces in one plane is seen, at every place they
 * share and from everywhere: the one of the greater `rank` stands before the other, by `part` of the
 * distance from the eye and by some steps of the depth buffer (24 bits) for each. Its place in the
 * picture stays, and so little is far less than a pixel is wide. Nothing here may depend on where a
 * vertex lies: a wall or a roof that reaches behind the eye is cut by the near plane where it was.
 */
const STEPS = 3
export const before = (rank, part) => `gl_Position.z -= ${rank} * (${part.toExponential(1)} * -projectionMatrix[3][2] + ${(STEPS * 2 ** -23).toExponential(4)} * gl_Position.w);`
/** The text by which a shader knows how far in metres it may move `mvPosition` toward the eye (`room`): to
 * the middle of the way, and never past the near plane. */
export const ROOM = `float near = projectionMatrix[3][2] / (projectionMatrix[2][2] - 1.0), depth = -mvPosition.z;
    float room = length(mvPosition.xyz) * (depth > near ? min(0.5, 0.7 * (1.0 - near / depth)) : 0.5);`
/** How many ranks the stretches of decks have, and the part of the distance for each of them. */
export const DECKS = { ranks: 32, part: 2e-5 }
// By what a material tells its edited programs from others: nothing where it was not edited before, for
// which three.js names the text of the edit, too long to be a part of another name.
function keyOf (material) {
  const own = Object.hasOwn(material, 'customProgramCacheKey') && material.customProgramCacheKey
  return () => (own ? own.call(material) : '')
}
/** The edit of a material that lies on decks: before all of them. */
export function onDecks (material) {
  const edit = material.onBeforeCompile
  const key = keyOf(material)
  material.onBeforeCompile = (shader, renderer) => {
    edit.call(material, shader, renderer)
    shader.vertexShader = shader.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>\n  ${before(DECKS.ranks.toFixed(1), DECKS.part)}`)
  }
  material.customProgramCacheKey = () => 'decks|' + key()
  return material
}

/** How many metres a pixel covers a metre before the eye, for every material that grows calm. */
export const PIXEL = { value: 1 / 1086 }
// Houses that are less than some pixels large sparkle in the same way, each by its own colour and
// light. From CALM_M[0] metres a pixel on they draw nearer to the mean of the city around them.
const CALM_M = [5, 16]
/** The text of a shader: 0 to 1, how calm what lies at `depth` metres is; `farPixel` is PIXEL. */
export const calmAt = depth => `smoothstep(${CALM_M.map(v => v.toFixed(1)).join(', ')}, ${depth} * farPixel)`

/** A material of three.js's own for houses, whose light draws so near (0 to 1) to `mean`, the text of a
 * colour, where they are less than a pixel. */
export function calmMaterial (material, mean, near) {
  material.onBeforeCompile = shader => {
    shader.uniforms.farPixel = PIXEL
    shader.fragmentShader = 'uniform float farPixel;\n' + shader.fragmentShader.replace('#include <opaque_fragment>', `outgoingLight = mix(outgoingLight, ${mean}, ${near.toFixed(2)} * ${calmAt('vViewPosition.z')});\n#include <opaque_fragment>`)
  }
  material.customProgramCacheKey = () => 'calm'
  return material
}

/** Half the picture's width and height in pixels, for every material that draws ribbons. */
export const SCREEN = { value: THREE && new THREE.Vector2(800, 450) }
/** A ribbon is drawn at least so many pixels wide. */
export const LEAST_PX = 1.5
// How much paler: less than by its width alone, so that the streets of a city seen whole stay.
const PALER = 0.7
// How far to either side at most, of its distance: this is enough down to 0.8 degrees over the ribbon.
const MOST = 0.05
// How far a ribbon made wider is moved toward the eye, of what it grew: the ground beside it may rise.
const RISE = 0.25

/** How wide a ribbon of `pixels` is drawn, as a factor, and how much of its colour it keeps. */
export function thinned (pixels) {
  const wider = Math.max(1, LEAST_PX / pixels)
  return { wider, share: wider ** -PALER }
}
/** The same share between two pairs of a ribbon, of `from` and of `to` pixels, `t` of the way from the one to
 * the other, as the shader has it: by the width there. */
export const shareAlong = (from, to, t) => thinned(from + t * (to - from)).share

/** An array of `size` numbers a vertex with one vertex more before the first and after the last. */
export function besides (array, size) {
  // made with room for them already (segments.js `joinPacked`)
  if (array.byteOffset === size * array.BYTES_PER_ELEMENT && array.buffer.byteLength === (array.length + 2 * size) * array.BYTES_PER_ELEMENT) return new array.constructor(array.buffer)
  const out = new array.constructor(array.length + 2 * size)
  out.set(array, size)
  return out
}

/** Packed ribbons whose vertices can read those beside them. */
export const withBesides = data => (data.triangles ? { ...data, positions: besides(data.positions, 3), ...(data.asides && { asides: besides(data.asides, 4) }), beside: true } : data)

/** The attribute `name` of such an array, with `nameBefore` and `nameAfter`, those of the vertices
 * beside. */
export function setBesides (geometry, name, array, size, normalized = false) {
  const buffer = new THREE.InterleavedBuffer(array, size)
  for (const [tail, offset] of [['Before', 0], ['', size], ['After', 2 * size]]) geometry.setAttribute(name + tail, new THREE.InterleavedBufferAttribute(buffer, size, offset, normalized))
  return buffer
}

const number = v => v.toFixed(4)
/** The places of the vertices beside, as a shader declares them. */
export const BESIDE = 'attribute vec3 positionBefore;\nattribute vec3 positionAfter;'
/**
 * The edit of a shader that draws ribbons: `own`, the text by which it names the place of a vertex;
 * `beside(tail)`, the same of the vertex `Before` or `After`; `skip`: true of vertices that are none of
 * a ribbon's; `attributes`: declared before.
 */
export function thin (shader, { own = 'position', beside = tail => `position${tail}`, skip = 'false', attributes = BESIDE } = {}) {
  const names = own === 'position' ? /(?<![\w.])position(?!\w)/g : own
  shader.uniforms.thinScreen = SCREEN
  shader.vertexShader = `${attributes ?? ''}
uniform vec2 thinScreen;
varying float vThin; // how wide it is drawn here, in parts of LEAST_PX
flat varying vec3 vRibbon; // half the ribbon's own width in metres, and the way it goes over the ground
float thinMore = 0.;
vec3 thinPlace;
// how far a way goes in the picture from a place before the eye, in pixels
vec2 thinWay (vec3 from, vec3 way) {
  vec3 to = mat3(modelViewMatrix) * way;
  return (from.xy * to.z - to.xy * from.z) / (from.z * from.z) * vec2(projectionMatrix[0][0], projectionMatrix[1][1]) * thinScreen;
}
void placeThin () {
  vThin = 1.;
  vRibbon = vec3(0., 1., 0.);
  thinPlace = ${own};
  if (${skip}) return;
  bool second = (gl_VertexID & 1) == 1;
  vec3 other = second ? ${beside('Before')} : ${beside('After')};
  vec3 middle = .5 * (thinPlace + other);
  vec3 across = thinPlace - middle;
  float flat_ = dot(across.xz, across.xz);
  if (flat_ > 0.) vRibbon = vec3(sqrt(flat_), (second ? 1. : -1.) * vec2(across.z, -across.x) / sqrt(flat_));
  vec3 from = (modelViewMatrix * vec4(middle, 1.)).xyz;
  float upright = across.y * across.y;
  if (from.z >= 0.) vThin = 100.;
  if (from.z >= 0. || flat_ + upright < 1e-6) return;
  // wide enough even where it lies across the line of sight, as most do: no more to be asked
  float share = upright > flat_ ? .7 : abs(dot(from, modelViewMatrix[1].xyz)) / length(from);
  vThin = sqrt(flat_ + upright) * share * thinScreen.y * projectionMatrix[1][1] / (${number(LEAST_PX)} * -from.z);
  if (vThin > 1.) return;
  vec2 way = thinWay(from, across);
  if (upright > flat_) {
    // what stands is not made taller, and is paler by all that it lacks
    vThin = pow(2. * length(way) / ${number(LEAST_PX)}, ${number(1 / PALER)});
    return;
  }
  // as wide as it is seen from beside
  vec2 along = thinWay(from, vec3(-across.z, 0., across.x));
  float wide = 2. * abs(way.x * along.y - way.y * along.x) / max(length(along), 1e-6);
  // (but not so far that one at the height of the eye, seen from its edge, covers the picture)
  float wider = clamp(${number(LEAST_PX)} / max(wide, 1e-6), 1., clamp(${number(MOST)} * -from.z / vRibbon.x, 1., 100.));
  thinPlace = middle + across * wider;
  thinMore = ${number(RISE)} * vRibbon.x * (wider - 1.);
  vThin = max(wide / ${number(LEAST_PX)}, .01);
}
` + shader.vertexShader.replaceAll(names, 'thinPlace').replace('min(pull / rise', 'min((pull + thinMore) / rise').replace('void main() {', 'void thinMain() {') + `
void main() {
  placeThin();
  thinMain();
}
`
  shader.fragmentShader = '#define THIN\nvarying float vThin;\nflat varying vec3 vRibbon;\n' + shader.fragmentShader.replace('void main() {', 'void thinMain() {') + `
void main() {
  thinMain();
  if (vThin < 1.) gl_FragColor.a *= pow(max(vThin, 0.), ${number(PALER)});
}
`
}

/** The third byte of the colour of a line that is cut along the ground (drape.js), whose vertices do not
 * lie in pairs: its width in tenths of a metre. */
export const wideByte = metres => Math.max(1, Math.min(255, Math.round(10 * metres)))

/** A material of such lines: they are not made wider, only paler. */
export function fading (material) {
  const edit = material.onBeforeCompile
  const key = keyOf(material)
  material.onBeforeCompile = (shader, renderer) => {
    edit.call(material, shader, renderer)
    shader.uniforms.farPixel = PIXEL
    shader.vertexShader = '#ifndef USE_COLOR\nattribute vec3 color;\n#endif\nuniform float farPixel;\nvarying float vThin;\n' + shader.vertexShader.replace('void main() {', 'void fadingMain() {') + `
void main() {
  fadingMain();
  vThin = pow(clamp(color[2] * 25.5 / max(gl_Position.w * farPixel, 1e-4) / ${number(LEAST_PX)}, 0., 1.), ${number(PALER)});
}
`
    shader.fragmentShader = 'varying float vThin;\n' + shader.fragmentShader.replace('void main() {', 'void fadingMain() {') + '\nvoid main() {\n  fadingMain();\n  gl_FragColor.a *= vThin;\n}\n'
  }
  material.customProgramCacheKey = () => 'fading|' + key()
  material.blending = THREE.CustomBlending
  return material
}

/** A material of ribbons that has no other way to name its vertices (`thin`), and blends them where
 * they lie in the drawing order. */
export function thinMaterial (material) {
  const edit = material.onBeforeCompile
  const key = keyOf(material)
  material.onBeforeCompile = (shader, renderer) => {
    edit.call(material, shader, renderer)
    thin(shader)
  }
  material.customProgramCacheKey = () => 'thin|' + key()
  material.blending = THREE.CustomBlending
  return material
}
