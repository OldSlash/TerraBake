// The "model" look (?style=model): the map as an architectural model on a table. Matte
// blocks of card on a quiet ground, turquoise water with a light line along its shore, round
// and pointed crowns, carved rock, a low warm sun over one soft backdrop.
//
// How it is lit: the flat layers are drawn in plain colours; one pass over the ground then
// multiplies the picture by the light that falls there (the slope of the terrain, its own
// shadow and hollows, how deep the place lies between buildings, the shadow map), so that
// roads, water and land take the same light however many of them overlap. Whatever stands is
// lit by the same function in its own material. The fields it reads are worked out once from
// the map (model-fields.js), in a worker or here, and kept as small textures.
import * as THREE from './vendor/three/three.module.js'
import { CityLighting, atMost, takeMap, wholeOf } from './lighting.js'
import { ORDER } from './order.js'
import { SHORE_GLSL, TILES_GLSL } from './card-pictures.js'
import { SHORE_LAND, SHORE_STEPS } from './raster.js'
import { KERB_IN, ROCK_STEPS, SUN as TOWARD_SUN, modelRoadWidth, paintModel, placeOnGround, plinthData, rockPixels, terrainPixels } from './model-fields.js'
import { TRACK, linear } from './model-paint.js'
import { BAY_STEPS, EDGE_STEPS, ROOF } from './blocks.js'
import { CUTS } from './model-buildings.js'
import { CONIFER, LEADER, TreeField, crownShapes } from './model-trees.js'
import { LOWEST_M } from './snow-line.js'
import { PIXEL, calmAt, onDecks } from './thin.js'
import { FLOW_GLSL } from './water-flow.js'

export { terrainPixels, rockPixels }
export const SUN = new THREE.Vector3(TOWARD_SUN.x, TOWARD_SUN.y, TOWARD_SUN.z)

const vec = v => `vec3(${v.map(x => x.toFixed(4)).join(', ')})`
const colour = hex => vec(linear(hex).map(c => c / 255))
const shown = hex => vec([1, 3, 5].map(k => parseInt(hex.slice(k, k + 2), 16) / 255))

// Level ground in the open sun is lit by 1: its colour shows as it is in the palette.
const LIGHT = `
const vec3 SUN = ${vec(SUN.toArray())};
vec3 modelLight(vec3 n, float sun) {
  // the sky from above, light thrown back by the table from the side away from the sun
  vec3 sky = mix(vec3(.385, .345, .315), vec3(.472, .437, .388), n.y * .5 + .5) + vec3(.075, .065, .055) * dot(n.xz, vec2(.86, -.5));
  return sky + vec3(1.055, .99, .885) * (max(dot(n, SUN), 0.) * sun);
}
// How much light is left where the buildings around stand 'deep' metres high on average.
vec3 modelHollow(float deep) {
  float open = 1. - .56 * deep / (deep + 9.);
  return pow(vec3(open), vec3(.94, 1., 1.05));
}
`

// The backdrop: one soft sweep by the height of the line of sight ('up', the sine of its
// angle above the horizon), warm where one looks down on the table, the tone of the haze at
// the horizon and cooler above. The haze has one tone however the camera is tilted; it takes
// the colour out of everything alike, then the thing itself. 'modelCalm' goes from 0 to 1 as
// it sets in: roofs, walls, shadows and streets too small to be told apart draw nearer to one
// tone, so that the distance lies calm instead of breaking into grains.
const HAZE = '#c6d1d2'
const BACKDROP = `
vec3 modelBackdrop(float up) {
  vec3 c = mix(${shown('#e6d8c3')}, ${shown('#f3e8d7')}, smoothstep(-.80, -.30, up));
  c = mix(c, ${shown(HAZE)}, smoothstep(-.42, -.12, up));
  return mix(c, ${shown('#94b0c0')}, smoothstep(-.02, .5, up));
}
`
// how calm what is smaller than a pixel grows by that alone
const CALM = 0.75
const calm = depth => `max(smoothstep(.6 * fogNear, mix(fogNear, fogFar, .32), ${depth}), ${CALM.toFixed(2)} * ${calmAt(depth)})`
const FOG = {
  fog_pars_vertex: '#ifdef USE_FOG\n varying vec3 vHaze;\n#endif',
  fog_vertex: '#ifdef USE_FOG\n vHaze = mvPosition.xyz;\n#endif',
  fog_pars_fragment: `#ifdef USE_FOG
  uniform vec3 fogColor;
  uniform float fogNear;
  uniform float fogFar;
  uniform float farPixel;
  varying vec3 vHaze;
  ${BACKDROP}
  float hazeAmount() {
    float t = max(0., (-vHaze.z - .82 * fogNear) / (fogFar - .82 * fogNear));
    return .94 * (1. - exp(-1.9 * pow(t, 1.5)));
  }
  float modelCalm() { return ${calm('-vHaze.z')}; }
#endif`,
  fog_fragment: `#ifdef USE_FOG\n float haze = hazeAmount();\n gl_FragColor.rgb = mix(mix(gl_FragColor.rgb, vec3(dot(gl_FragColor.rgb, vec3(.3, .59, .11))), .5 * haze), ${shown(HAZE)}, haze);\n#endif`
}

// The materials that have the haze already.
const hazed = new WeakSet()

/** A material whose fog is the haze of this look; what else is edited into its shader is edited
 * before. Once is enough. Returns the material. */
export function haze (material) {
  if (hazed.has(material)) return material
  hazed.add(material)
  const before = material.onBeforeCompile
  // a key of its own is asked for each time; without one it is the text of the edit itself
  const own = Object.hasOwn(material, 'customProgramCacheKey') && material.customProgramCacheKey
  const plain = material.customProgramCacheKey()
  material.onBeforeCompile = (shader, renderer) => {
    before.call(material, shader, renderer)
    shader.uniforms.farPixel = PIXEL
    for (const [name, text] of Object.entries(FOG)) {
      const part = name.endsWith('vertex') ? 'vertexShader' : 'fragmentShader'
      shader[part] = shader[part].replace(`#include <${name}>`, () => text)
    }
  }
  material.customProgramCacheKey = () => 'haze ' + (own ? own.call(material) : plain)
  return material
}

/** `haze` for every material of a group. */
export function hazeAll (group) {
  group.traverse(o => { for (const material of [o.material || []].flat()) haze(material) })
  return group
}

// The shadow map read with a 5 by 5 tent of nine filtered samples, without noise. The point
// is moved off its face by the face's own normal (the meshes store none), which keeps a
// face from shading itself in stripes; the shadow fades out before the map's edge.
const SHADOW = `
#if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
uniform mat4 directionalShadowMatrix[NUM_DIR_LIGHT_SHADOWS];
#endif
float modelShadow(vec3 n) {
#if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
  if (!receiveShadow) return 1.;
  vec3 c = vDirectionalShadowCoord[0].xyz + mat3(directionalShadowMatrix[0]) * (n * directionalLightShadows[0].shadowNormalBias);
  c.z += directionalLightShadows[0].shadowBias;
  vec2 edge = abs(c.xy - .5) * 2.;
  float fade = smoothstep(.86, .98, max(edge.x, edge.y));
  if (fade >= 1. || c.z > 1.) return 1.;
  vec2 size = directionalLightShadows[0].shadowMapSize;
  vec2 uv = c.xy * size;
  vec2 base = floor(uv + .5);
  vec2 f = uv + .5 - base;
  base = (base - .5) / size;
  vec3 wx = vec3(4. - 3. * f.x, 7., 1. + 3. * f.x);
  vec3 wy = vec3(4. - 3. * f.y, 7., 1. + 3. * f.y);
  vec3 px = (vec3(3. - 2. * f.x, 3. + f.x, f.x) / wx + vec3(-2., 0., 2.)) / size.x + base.x;
  vec3 py = (vec3(3. - 2. * f.y, 3. + f.y, f.y) / wy + vec3(-2., 0., 2.)) / size.y + base.y;
  #define TAP(i, j) wx[i] * wy[j] * textureLod(directionalShadowMap[0], vec3(px[i], py[j], c.z), 0.)
  float lit = TAP(0,0) + TAP(1,0) + TAP(2,0) + TAP(0,1) + TAP(1,1) + TAP(2,1) + TAP(0,2) + TAP(1,2) + TAP(2,2);
  return mix(lit / 144., 1., fade);
#else
  return 1.;
#endif
}
`

// Smooth noise from 0 to 1 over the plane.
const SWELL = `
float swellAt(vec2 p) { return fract(52.9829189 * fract(dot(mod(p, 289.), vec2(.06711056, .00583715)))); }
float modelSwell(vec2 p) {
  vec2 i = floor(p), f = p - i;
  f *= f * (3. - 2. * f);
  return mix(mix(swellAt(i), swellAt(i + vec2(1., 0.)), f.x), mix(swellAt(i + vec2(0., 1.)), swellAt(i + 1.), f.x), f.y);
}
`

// The tone a far part of the city draws together into.
const MASS = '#c6bfb1'

const FIELDS = `
uniform sampler2D terrainField;
uniform vec4 terrainAt;
`
// How high the houses around a place stand, in metres, and the share of the ground they cover.
const AROUND = `
uniform sampler2D deepField;
uniform vec4 deepAt;
vec2 housesAround(vec2 at) { return texture2D(deepField, at * deepAt.xy + deepAt.zw).rg * vec2(63.75, 1.); }
`
// The same of pictures with cells twice as wide (card-pictures.js `deepPicture`, `half`).
const AROUND_HALF = `
uniform sampler2D deepField;
uniform sampler2D deepRest;
uniform sampler2D deepCover;
uniform vec4 deepAt;
uniform vec2 deepCells;
float heightOf(ivec2 cell) {
  cell = min(cell, ivec2(deepCells) - 1);
  vec2 two = (cell.x + cell.y & 1) == 0 ? texelFetch(deepField, cell >> 1, 0).rg : texelFetch(deepRest, cell >> 1, 0).rg;
  return (cell.y & 1) == 0 ? two.x : two.y;
}
vec2 housesAround(vec2 place) {
  vec2 at = clamp(place * deepAt.xy + deepAt.zw, vec2(.5), deepCells - .5) - .5;
  vec2 f = fract(at);
  ivec2 first = ivec2(at);
  float high = mix(mix(heightOf(first), heightOf(first + ivec2(1, 0)), f.x), mix(heightOf(first + ivec2(0, 1)), heightOf(first + 1), f.x), f.y) * 63.75;
  // of sixteen cells around, the inner ones whole
  first -= 1;
  vec4 wx = vec4(1. - f.x, 1., 1., f.x);
  vec4 wy = vec4(1. - f.y, 1., 1., f.y);
  ivec2 from = max(first, ivec2(0)) / ivec2(2, 4);
  ivec2 to = min((first + 3) / ivec2(2, 4), textureSize(deepCover, 0) - 1);
  float share = 0.;
  for (int y = from.y; y <= to.y; y++) for (int x = from.x; x <= to.x; x++) {
    int bits = int(texelFetch(deepCover, ivec2(x, y), 0).r * 255. + .5);
    if (bits == 0) continue;
    for (int k = 0; k < 8; k++) {
      ivec2 c = ivec2(2 * x + (k & 1), 4 * y + (k >> 1)) - first;
      if ((bits >> k & 1) == 1 && all(greaterThanEqual(c, ivec2(0))) && all(lessThan(c, ivec2(4)))) share += wx[c.x] * wy[c.y];
    }
  }
  return vec2(high, share / 9.);
}
`

function field (pixels, w, h, format) {
  const map = new THREE.DataTexture(pixels, w, h, format)
  map.magFilter = THREE.LinearFilter
  map.minFilter = THREE.LinearFilter
  map.needsUpdate = true
  return map
}

const STREAM = colour('#69bcc0')

// Snow begins at the snow line (snow-line.js) and covers level ground this far above it (m): the
// edge is firmer than a natural one, in the middle of where such a one would thin out.
const SNOW_WHOLE = 220
// The forest turns from the valley's green to this toward the tree line.
const HIGH_FOREST = '#5c7b62'
// At 1950 m, a slope steeper than this (1 less the normal's rise) is rock.
const ROCK = 0.245
// The slopes of a mountain in broad, soft washes. 'landTone': around .5, a tone that wanders over
// the slope, its finer part going out with the distance. 'modelRock': above 0 rock, below it
// green, the line between them swaying a little. 'modelSnow': the share of snow, by the
// height, less on rock and none on the steepest faces of a winter's slope.
const SLOPES = `
uniform sampler2D rockField;
uniform vec4 rockAt;
uniform vec2 landFrom;
uniform float snowLine;
uniform float climb;
float landTone(vec3 place, float depth) {
  vec2 at = place.xz + landFrom;
  float fine = modelSwell(at.yx / 21.) - .5;
  return .5 + .75 * (modelSwell(at / 64.) - .5) + .45 * fine * (1. - smoothstep(900., 2600., depth));
}
float modelRock(vec3 place, float tone) {
  vec2 at = place.xz + landFrom;
  float rock = (texture2D(rockField, place.xz * rockAt.xy + rockAt.zw).r * 255. - 128.) / ${ROCK_STEPS.toFixed(1)};
  return rock + (tone - .5) * .020 + (modelSwell(at / 38.) - .5) * .026;
}
float modelSnow(vec3 place, float rock, float tone) {
  float over = place.y - snowLine - ${SNOW_WHOLE.toFixed(1)} - rock * 450. + 60. * (tone - .5);
  return smoothstep(-14., 24., over) * (1. - .8 * smoothstep(.075, .115, rock));
}
`

// The covers of the slopes at a place: x land use, y meadow, z forest, w glacier, each from 0 to 1
// over a few metres. The outlines sway a little; what a cover lies upon goes on beneath it.
const COVERS = `
uniform sampler2D coverField;
uniform vec4 coverAt;
vec4 modelCovers(vec3 place) {
  vec4 share = texture2D(coverField, place.xz * coverAt.xy + coverAt.zw);
  share.y += share.z;
  share.x += share.y;
  vec2 at = place.xz + landFrom;
  float sway = (modelSwell(at / 58. + 20.) - .5) * .30 + (modelSwell(at.yx / 23.) - .5) * .14;
  float soft = clamp(.02 * length(fwidth(place.xz)), .035, .12);
  return smoothstep(.5 - soft, .5 + soft, share + sway * smoothstep(0., .2, share) * (1. - smoothstep(.8, 1., share)));
}
`

// What a building's wall is cut by (model-buildings.js): worked out once per vertex, the
// same at every vertex of a building.
const CUT_VERTEX = `varying vec4 vRise;
varying vec4 vCut;
varying vec4 vStorey;
void cutWall() {
  const vec4 cuts[${2 * CUTS.length}] = vec4[${2 * CUTS.length}](${CUTS.map(c => `vec4(${[c.wide, c.from, c.to, c.shop].map(v => v.toFixed(3)).join()}), vec4(${[c.bay || 1, c.storey, c.ground, 0].map(v => v.toFixed(3)).join()})`).join(', ')});
  int kind = int(color.a * 255. + .5);
  // the lower five bits are 16 and more on a roof
  bool roof = (kind & 16) != 0;
  kind = roof ? 0 : 2 * kind;
  vCut = cuts[kind];
  vec4 size = cuts[kind + 1];
  float high = (rise.x + rise.y) * .1;
  // whole storeys between the ground floor and a plain band at the top
  float ground = high < size.z + size.y ? min(high * .94, size.z + 1.) : size.z;
  float room = high - ground - .35 * size.y;
  float storeys = max(0., floor(room / size.y + .4));
  vStorey = vec4(ground, storeys, storeys > 0. ? room / storeys : 1., size.x);
  vRise = roof ? rise / ${EDGE_STEPS.toFixed(1)} : vec4(rise.xy * .1, rise.z / ${BAY_STEPS.toFixed(1)}, rise.w);
}
`
const CUT_FRAGMENT = `varying vec4 vRise;
varying vec4 vCut;
varying vec4 vStorey;
// The share of a pixel 'f' wide that lies in the opening of its cell, from 'a' to 'b' of it.
float cutSum(float x, float a, float b) { return floor(x) * (b - a) + clamp(fract(x) - a, 0., b - a); }
float cutShare(float x, float a, float b, float f) { return (cutSum(x + .5 * f, a, b) - cutSum(x - .5 * f, a, b)) / f; }
// A wall with its recessed openings, as a factor around 1: the openings darker, a shade in
// them below the head and along the side toward the sun, the wall between them lighter by as
// much, so that the wall keeps its tone however far away it is.
float cutFacade(vec3 up) {
  if (vCut.x <= 0.) return 1.;
  float bay = max(length(vec2(dFdx(vRise.z), dFdy(vRise.z))), 1e-4);
  float rise = max(length(vec2(dFdx(vRise.x), dFdy(vRise.x))), 1e-4);
  bool shop = vRise.x < vStorey.x;
  float size = shop ? vStorey.x : vStorey.z;
  float y = shop ? vRise.x / size : (vRise.x - vStorey.x) / size;
  float f = rise / size;
  float fade = 1. - smoothstep(.25, .5, max(bay, f));
  if (fade <= 0. || (!shop && y > vStorey.y)) return 1.;
  float wide = shop ? vCut.w : vCut.x;
  float from = shop ? .10 : vCut.y;
  float to = shop ? .80 : vCut.z;
  float left = .5 - .5 * wide;
  float right = .5 + .5 * wide;
  // how deep the shade reaches into an opening, in metres
  float faces = dot(up, SUN);
  float along = up.z * SUN.x - up.x * SUN.z;
  float lit = smoothstep(0., .25, faces) * vSun;
  float down = mix(.28, clamp(.30 * SUN.y / max(faces, .1), .2, .7), lit) / size;
  float side = mix(.14, clamp(.30 * abs(along) / max(faces, .1), .08, .6), lit) / vStorey.w;
  float x = vRise.z;
  float open = cutShare(x, left, right, bay) * cutShare(y, from, to, f);
  float clear = (along > 0. ? cutShare(x, left, right - side, bay) : cutShare(x, left + side, right, bay)) * cutShare(y, from, to - down, f);
  float dark = mix(.24, .18, lit);
  float shade = mix(.16, .36, lit);
  float whole = wide * (to - from);
  float bare = (wide - side) * (to - from - down);
  float tone = (1. - dark * open - shade * (open - clear)) / (1. - .8 * (dark * whole + shade * (whole - bare)));
  return mix(1., tone, fade);
}
// A flat roof: the parapet around it in the light, the shade it throws inside, and on large
// roofs scored panels or the painted outline of the plant.
float cutRoof(float tall) {
  int kind = int(mod(vColor.a * 255. + .5, 32.));
  if (kind == ${ROOF.plain}) return 1.;
  bool seams = kind == ${ROOF.seams};
  vec4 dx = dFdx(vRise), dy = dFdy(vRise);
  vec4 f = sqrt(dx * dx + dy * dy) + 1e-4;
  float coarse = seams ? max(f.x, max(f.y, f.z)) : max(max(f.x, f.y), max(f.z, f.w));
  bool low = kind == ${ROOF.low};
  float fade = low ? 1. - smoothstep(.5, 1.2, coarse) : 1. - smoothstep(.9, 2.2, coarse);
  if (fade <= 0.) return 1.;
  vec4 d = vRise;
  if (seams) d.w = 1e4;
  // the parapet, and the same edges seen from a step toward the sun: what lies past them
  // there lies in the parapet's shade
  float wide = low ? .30 : tall > 30. ? .8 : .55;
  vec2 px = dFdx(vPlace.xz), py = dFdy(vPlace.xz);
  float area = px.x * py.y - px.y * py.x;
  vec2 to = SUN.xz / SUN.y * (low ? .4 : 1.) * min(1., tall * .1);
  vec2 go = vec2(to.x * py.y - to.y * py.x, px.x * to.y - px.y * to.x) / (abs(area) < 1e-9 ? 1e-9 : area);
  vec4 off = d + go.x * dx + go.y * dy;
  if (seams) off.w = 1e4;
  vec4 on = clamp((wide - d) / f + .5, 0., 1.);
  vec4 under = clamp((wide - off) / f + .5, 0., 1.);
  float rim = max(max(on.x, on.y), max(on.z, on.w));
  float shade = max(max(under.x, under.y), max(under.z, under.w)) * (1. - rim) * vSun;
  float tone = mix(.93, 1.07, rim) * (1. - .36 * shade);
  float inner = min(min(d.x, d.y), min(d.z, d.w));
  // a line keeps a pixel's width and pales instead
  vec4 pen = max(vec4(.16), f);
  vec4 pale = min(vec4(1.), .30 / f);
  float clear = smoothstep(1.6, 2., inner) * (1. - smoothstep(.6, 1.5, coarse));
  if (clear > 0.) {
    if (seams) tone *= 1. - clear * .17 * pale.w * cutShare(vRise.w / 4.8, 0., pen.w / 4.8, f.w / 4.8);
    else if (kind == ${ROOF.panels}) {
      vec2 line = vec2(cutShare(d.x / 6., 0., pen.x / 6., f.x / 6.), cutShare(d.y / 6., 0., pen.y / 6., f.y / 6.)) * pale.xy;
      tone *= 1. - clear * .17 * max(line.x, line.y);
    } else if (kind == ${ROOF.plant}) {
      vec2 size = vec2(d.x + d.z, d.y + d.w);
      vec2 a = abs(d.xy - size * vec2(.40, .5)) - size * vec2(.17, .22);
      vec2 b = abs(d.xy - size * vec2(.74, .42)) - size * vec2(.08, .14);
      float box = min(max(a.x, a.y), max(b.x, b.y));
      float g = max(f.x, f.y);
      tone *= 1. - clear * (.08 * clamp(.5 - box / g, 0., 1.) + .24 * clamp((.5 * max(.22, g) - abs(box)) / g + .5, 0., 1.) * min(1., .5 / g));
    }
  }
  return mix(1., tone, fade);
}
`

export class ModelLook {
  /** `fields`: what is known of the map, each null or missing where it has none: { terrain, rock }
   * (bytes per node of the ground; `ground`: the texture of the first where another keeps it) and { cover, tint } (model-fields.js), { deep, kerb, shore, open },
   * pictures the card drew (card-pictures.js), let go of with the look. `mountain`, `ownSnow`, `climb`: what `modelLand` gives. */
  constructor ({ unit, origin, surface = null, extent, ownSnow = null, climb = 0, mountain = false, fields }) {
    this.unit = unit
    this.origin = origin
    this.surface = surface
    this.extent = extent
    this.ownSnow = ownSnow
    this.mountain = mountain
    this.textures = []
    this.relief = { value: 1 }
    this.snow = { value: (mountain ? ownSnow : null) ?? LOWEST_M }
    // how much higher than usual the zones of forest, meadow and rock lie, by the terrain's own
    // snow line: they stay when the line is set by hand
    this.climb = { value: climb }
    this.uniforms = { reliefOn: this.relief, snowLine: this.snow, climb: this.climb }
    const { terrain, ground, rock, deep, edges, cover, tint } = fields
    if (surface) {
      const at = new THREE.Vector4(...placeOnGround(surface))
      if (ground) Object.assign(this.uniforms, { terrainField: { value: ground }, terrainAt: { value: at } })
      else this.#keep('terrain', field(terrain, surface.nx, surface.ny, THREE.RGBAFormat), at)
      if (mountain) {
        this.#keep('rock', field(rock, surface.nx, surface.ny, THREE.RedFormat), at)
        this.uniforms.landFrom = { value: new THREE.Vector2(origin[0] * unit, -origin[1] * unit) }
      }
    } else this.#keep('terrain', field(Uint8Array.of(128, 128, 255, 128), 1, 1, THREE.RGBAFormat), new THREE.Vector4())
    this.targets = []
    const draw = (name, picture) => {
      if (!picture) return
      this.targets.push(picture.target)
      Object.assign(this.uniforms, { [name + 'Field']: { value: picture.texture }, [name + 'At']: { value: new THREE.Vector4(...picture.at) } })
    }
    const keep = (name, f, format) => f && this.#keep(name, f.texture ?? field(f.pixels, f.w, f.h, format), new THREE.Vector4(...f.at))
    draw('deep', deep)
    this.around = deep?.cover ? AROUND_HALF : AROUND
    if (deep?.cover) {
      this.targets.push(deep.cover, deep.rest)
      Object.assign(this.uniforms, { deepCover: { value: deep.cover.texture }, deepRest: { value: deep.rest.texture }, deepCells: { value: new THREE.Vector2(...deep.cells) } })
    }
    if (mountain) {
      keep('cover', cover, THREE.RGBAFormat)
      keep('tint', tint, THREE.RGBAFormat)
    }
    // the kerbs and the shore (card-pictures.js `edgePictures`)
    for (const [name, value] of Object.entries(edges?.uniforms ?? {})) this.uniforms[name] = { value }
  }

  #keep (name, texture, at) {
    if (!texture.userData.kept) this.textures.push(texture)
    this.uniforms[name + 'Field'] = { value: texture }
    if (at) this.uniforms[name + 'At'] = { value: at }
  }

  /** The snow line in metres; null: the terrain's own. */
  setSnow (metres) {
    this.snow.value = metres ?? this.ownSnow ?? LOWEST_M
  }

  /** Moving water (water-flow.js) for the map of this look, given before its water is made:
   * { variant, texture, uniforms }, or null for still water; in place of what was set before,
   * whose texture is let go. */
  setFlow (flow) {
    const at = this.textures.indexOf(this.flow?.texture)
    if (at >= 0) this.textures.splice(at, 1)[0].dispose()
    this.flow = flow && { variant: flow.variant, texture: flow.texture, uniforms: flow.uniforms }
    if (flow) this.textures.push(flow.texture)
  }

  repaint (data) {
    return paintModel(data)
  }

  roadWidth (style) {
    return modelRoadWidth(style, this.mountain)
  }

  // --- materials

  #patch (material, key, edit) {
    const before = material.onBeforeCompile
    const plain = material.customProgramCacheKey()
    material.onBeforeCompile = (shader, renderer) => {
      before.call(material, shader, renderer)
      Object.assign(shader.uniforms, this.uniforms)
      edit(shader)
    }
    material.customProgramCacheKey = () => `model-${key}-${plain.length > 40 ? '' : plain}`
    return haze(material)
  }

  /** The ground, the land use and (`ribbon`) the roads of a city: far away the ground between
   * the houses takes their common tone, and the roads go out over what lies under them. */
  flat (material, ribbon = false) {
    // blended, but in its own place in the drawing order: before whatever stands
    if (ribbon) material.blending = THREE.CustomBlending
    const kerb = !ribbon && Boolean(this.uniforms.kerbField)
    return this.#patch(material, ribbon ? (this.mountain ? 'ribbon-carved' : 'ribbon') : kerb ? 'flat-kerb' : 'flat', shader => {
      shader.vertexShader = 'varying vec3 vPlace;\n' + shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vPlace = position;')
      shader.fragmentShader = FIELDS + this.around + (kerb ? TILES_GLSL + 'uniform highp usampler2D kerbField;\nuniform vec4 kerbAt;\nuniform vec2 kerbSize;\n' : '') + 'varying vec3 vPlace;\n' + shader.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
  {
    float calm = modelCalm();
    ${kerb ? `float wide = max(.3, .7 * length(fwidth(vPlace.xz)));
    float off = tileAt(kerbField, 0., vPlace.xz * kerbAt.xy + kerbAt.zw, kerbSize, 0.) * 12.75 - ${KERB_IN.toFixed(1)};
    // the pavement: a light band along the road
    float walk = clamp((3.4 - off) / max(wide, 1.6) + .5, 0., 1.) * min(1., 3.4 / wide);
    diffuseColor.rgb = mix(diffuseColor.rgb, ${colour('#cfcbbf')}, .9 * walk);` : ''}
    ${ribbon ? `diffuseColor.a *= ${this.mountain ? '1. - .6 * smoothstep(1000., 3000., -vHaze.z)' : '1. - .45 * calm'};` : `float built = smoothstep(.2, 1.6, housesAround(vPlace.xz).x);
    diffuseColor.rgb = mix(diffuseColor.rgb, ${colour(MASS)} * .86, .6 * calm * built);`}
  }`)
    })
  }

  /** The ground of a mountain landscape with the land use, the meadows and the forests that
   * cover it: rock where it is steep, snow high up and on glaciers, each in one clean colour.
   * Elsewhere the ground and every cover are drawn as they are. */
  land (material) {
    if (!this.mountain) return this.flat(material)
    return this.#patch(material, 'land', shader => {
      shader.vertexShader = 'varying vec3 vPlace;\n' + shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vPlace = position;')
      shader.fragmentShader = 'varying vec3 vPlace;\n' + SHORE_GLSL + 'uniform sampler2D tintField;\n' + SWELL + SLOPES + COVERS + shader.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
  {
    float tone = landTone(vPlace, -vHaze.z);
    float rock = modelRock(vPlace, tone);
    float broad = modelSwell((vPlace.xz + landFrom) / 170.);
    float high = vPlace.y - climb;
    vec4 covers = modelCovers(vPlace);
    vec3 base = mix(${colour('#a9bd84')}, ${colour('#98b07f')}, smoothstep(1560., 1900., high));
    vec3 forest = mix(${colour('#69885a')}, ${colour(HIGH_FOREST)}, smoothstep(1560., 1900., high));
    base = mix(base, forest, covers.z);
    base = mix(base, ${colour('#abb189')}, smoothstep(2060., 2330., high + 60. * (broad - .5)));
    float open = covers.x * (1. - covers.y);
    base = mix(base, texture2D(tintField, vPlace.xz * coverAt.xy + coverAt.zw).rgb, open);
    base *= 1. + (tone - .5) * .10 + (broad - .5) * .12;
    float soft = clamp(.8 * fwidth(rock), .004, .016);
    vec3 stone = mix(${colour('#8d867b')}, ${colour('#726c63')}, smoothstep(.03, .12, rock));
    stone *= 1. + (tone - .5) * .22 + (broad - .5) * .16;
    // thin turf here and there, and scrub where the green ends
    stone = mix(stone, ${colour('#7c8064')}, .55 * smoothstep(.56, .70, tone) * (1. - smoothstep(.04, .10, rock)));
    base = mix(base, ${colour('#8f926c')} * (1. + (tone - .5) * .16), mix(.75, .25, open) * smoothstep(-.036, -.002, rock));
    base = mix(base, stone, smoothstep(-soft, soft, rock));
    base = mix(base, ${colour('#eef0f0')}, max(modelSnow(vPlace, rock, tone), covers.w));
    // a rim of gravel along the water, and the water itself rounded off at its bends
    float shore = shoreOf(vPlace.xz) * ${(255 / SHORE_STEPS).toFixed(2)} - ${SHORE_LAND.toFixed(1)};
    // a pixel's width, but never so wide that ground out of the field's reach counts as wet
    float wide = max(.4, .7 * length(fwidth(vPlace.xz)));
    base = mix(base, ${colour('#cfc5ae')}, .9 * smoothstep(-6., -4., shore + 2.4 * (broad - .5) + 1.2 * (tone - .5)));
    diffuseColor.rgb = mix(base, ${colour('#6cc4c5')}, clamp(shore / min(wide, ${(1.6 * SHORE_LAND).toFixed(1)}) + .5, 0., 1.));
  }`)
    })
  }

  /** Water as poured resin: light where it is shallow, deep out in the open, a thin pale line
   * along the shore, a trace of the backdrop where the line of sight runs flat over it, all
   * of it faintly uneven. A stream drawn as a line (`ribbon`) lies in no water area and has one
   * tone. Moving water carries its waves as light and shade and its foam in the shore's tone. */
  water (material, ribbon = false) {
    material.color.set(0xffffff)
    material.vertexColors = false
    const on = { value: 1 }
    material.userData.effect = 'water'
    material.setDetail = enabled => { on.value = Number(enabled) }
    const lines = !this.uniforms.shoreField
    const { flow } = this
    if (flow) material.defines = { FLOW: flow.variant, ...(ribbon ? { FLOW_LINE: 1 } : {}) }
    const moving = flow ? `
  Flow flow = waterFlow(vPlace.xz);
  shade *= 1. + 1.5 * dot(flow.slope, ${`vec2(${[SUN.x, SUN.z].map(v => (v / Math.hypot(SUN.x, SUN.z)).toFixed(4)).join()})`});
  shade = mix(shade, ${colour('#d3ebe6')}, .8 * flow.white);` : ''
    return this.#patch(material, 'water' + (lines ? '-plain' : '') + (flow ? '-flow' : ''), shader => {
      if (flow) Object.assign(shader.uniforms, flow.uniforms)
      shader.uniforms.bandsOn = on
      shader.vertexShader = 'varying vec3 vPlace;\n' + shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vPlace = position;')
      shader.fragmentShader = 'varying vec3 vPlace;\nuniform float bandsOn;\n' + (lines ? '' : SHORE_GLSL + 'uniform sampler2D openField;\nuniform vec4 openAt;\n') + SWELL + (flow ? FLOW_GLSL : '') +
        shader.fragmentShader.replace('#include <color_fragment>', lines
          ? `vec3 shade = ${STREAM};${moving}\n  diffuseColor.rgb = shade;`
          : `
  float out_ = shoreOf(vPlace.xz) * ${(255 / SHORE_STEPS).toFixed(2)} - ${SHORE_LAND.toFixed(1)};
  float wide = max(.5, length(fwidth(vPlace.xz)));
  float uneven = modelSwell(vPlace.xz / 74.) * .6 + modelSwell(vPlace.zx / 27. + 40.) * .4 - .5;
  float open = texture2D(openField, vPlace.xz * openAt.xy + openAt.zw).r + uneven * .10;
  vec3 shade = mix(${colour('#6cc4c5')}, ${colour('#4fb0b9')}, 1. - exp(-max(out_, 0.) / 9.));
  shade = mix(shade, ${colour('#2f8a9e')}, smoothstep(.42, 1., open));
  shade *= 1. + .07 * uneven;
  shade = mix(shade, ${colour('#c4e2dc')}, .5 * (1. - smoothstep(1., 1. + wide, out_)) * (1. - smoothstep(1.5, 5., wide)));
  shade = mix(${STREAM}, shade, smoothstep(-6., -3., out_));${moving}
  float down = max(0., -dot(normalize(vHaze), viewMatrix[1].xyz)) + uneven * .03;
  shade = mix(shade, pow(modelBackdrop(max(down, 0.)), vec3(2.2)), .6 * pow(1. - clamp(down, 0., 1.), 4.));
  diffuseColor.rgb = mix(${colour('#4fb0b9')}, shade, bandsOn);`)
    })
  }

  /** Whatever stands: matte, lit by the same light as the ground. With `rise`, a building:
   * darker toward its foot and in narrow gaps, a light line along the top of its walls. */
  solid (rise = false) {
    // a building shows its outer sides only: walls that touch do not fight for the picture
    const material = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, side: rise ? THREE.FrontSide : THREE.DoubleSide, shadowSide: THREE.DoubleSide })
    return this.#patch(material, rise ? 'building' : 'solid', shader => {
      shader.vertexShader = FIELDS + 'varying vec3 vPlace;\nvarying float vSun;\n' + (rise ? CUT_VERTEX : '') +
        shader.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
  vec4 place = vec4(position, 1.);
  #ifdef USE_INSTANCING
  place = instanceMatrix * place;
  #endif
  vPlace = place.xyz;
  vSun = texture2D(terrainField, place.xz * terrainAt.xy + terrainAt.zw).z;
  ${rise ? 'cutWall();' : ''}`)
      this.#lit(shader, rise
        ? `
  // what stands high above the rest keeps its form longer
  // a wall looks out from ten metres before it, a roof up from where it lies
  float wall = 1. - step(.5, up.y);
  float root = floor(vColor.a * 255. / 32. + .01);
  float tall = wall > 0. ? vRise.x + vRise.y : 1.6 * root * root;
  // the middle of a pixel may lie far under or over a wall that covers only a part of it
  float stands_ = wall > 0. ? clamp(vRise.x, 0., tall) : tall;
  calm *= 1. - .45 * smoothstep(25., 60., tall);
  float deep = housesAround(vPlace.xz + up.xz * 10. * wall).x;
  deep = wall > 0. ? 1.35 * deep * exp(-stands_ / (4. + .45 * deep)) : max(0., deep - stands_);
  vec3 left = mix(modelHollow(deep), vec3(.86), .7 * calm) * (1. - wall * (1. - calm) * (.24 * exp(-stands_ * .45) + .12 * exp(-stands_ * .09)));
  diffuseColor.rgb = mix(diffuseColor.rgb, ${colour(MASS)}, .5 * calm);
  float fine = fwidth(vRise.y);
  float rim = max(.45, fine * .9);
  // the low roofs of platforms and sheds stay without it, too narrow for a line on each side
  float line = wall * smoothstep(4., 8., tall) * (1. - smoothstep(rim, rim + fine + .05, vRise.y)) * (1. - smoothstep(1.2, 3.5, fine)) * (1. - calm);
  if (calm < .98) left *= mix(wall > 0. ? mix(cutFacade(up), 1., line) : cutRoof(tall), 1., calm);
  // the edge is rounded off a little: it takes the light of the roof
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1., .97, .91), .35 * line);
  up = normalize(mix(up, vec3(0., 1., 0.), .8 * line));`
        : 'vec3 left = vec3(1.);')
    })
  }

  // The light of a standing thing in place of three.js's: `before` gives \`left\`, the part of
  // the light its surroundings leave it, from \`up\`, its normal in the scene.
  #lit (shader, before) {
    shader.fragmentShader = FIELDS + this.around + LIGHT + 'varying vec3 vPlace;\nvarying float vSun;\n' + shader.fragmentShader
      .replace('#include <shadowmap_pars_fragment>', '#include <shadowmap_pars_fragment>\n' + SHADOW + (before.includes('vRise') ? CUT_FRAGMENT : ''))
      .replace('#include <lights_lambert_fragment>', '')
      .replace('#include <lights_fragment_maps>', '')
      .replace('#include <lights_fragment_end>', '')
      .replace('#include <lights_fragment_begin>', `
  vec3 up = normalize((vec4(normal, 0.) * viewMatrix).xyz);
  float calm = modelCalm();
  ${before}
  float sun = dot(up, SUN) > 0. ? vSun : 0.;
  if (sun > 0. && calm < .98) sun *= modelShadow(up);
  vec3 seen = diffuseColor.rgb * left * mix(modelLight(up, sun), vec3(.84, .82, .78), .6 * calm);
  // a soft shoulder, so that sunlit card stays short of plain white
  vec3 over = max(seen - .62, 0.);
  reflectedLight.directDiffuse = min(seen, .62) + .36 * (1. - exp(-over / .36));`)
  }

  /** The materials of the crowns: what is seen, and what casts the shadow. */
  #crown (reach) {
    // the shape that goes shrinks into the other one, the one that comes grows out of it
    const share = far => (far
      ? `smoothstep(${(reach.near - reach.cross).toFixed(1)}, ${(reach.near - reach.cross / 2).toFixed(1)}, gone)`
      : `1. - smoothstep(${(reach.near - reach.cross / 2).toFixed(1)}, ${reach.near.toFixed(1)}, gone)`)
    const shapeOf = beyond => `
  float seed = fract(abs(tree.w));
  float code = floor(abs(tree.w));
  float conifer = step(${CONIFER.toFixed(1)}, code);
  float size = (code - conifer * ${CONIFER.toFixed(1)}) / 64.;
  bool single = tree.w < 0.;
  float gone = distance(crownEye, tree.xyz);
  float far = smoothstep(${reach.lead[0].toFixed(1)}, ${reach.lead[1].toFixed(1)}, gone);
  vec2 grow = single ? vec2(3.9, 8.4) : vec2(4.9, 8.8);
  grow = mix(grow, vec2(3.5, 15.5), conifer);
  if (!single) grow *= seed < ${LEADER.toFixed(2)} ? vec2(1. + .5 * far, 1. + .06 * far) : vec2(1. - .6 * far);
  vec3 foot = tree.xyz;
  // the others sink among those that stand for them
  if (!single && seed >= ${LEADER.toFixed(2)}) foot.y -= 9. * far;
  grow *= size * (1. - smoothstep(${(reach.end * 0.8).toFixed(1)}, ${reach.end.toFixed(1)}, gone));
  float turn = seed * 43.98;
  vec2 round_ = mat2(cos(turn), sin(turn), -sin(turn), cos(turn)) * mix(position.xz, cone.xz, conifer);
  float there = ${share(beyond)};
  grow *= there > 0. ? mix(.72, 1., there) : 0.;
  // a trunk is too thin for the shadow map: a stout one ties a crown to its shadow
  if (position.y < .31 && dot(position.xz, position.xz) < .012) round_ *= trunkWide;
  vec3 transformed = foot + vec3(round_.x * grow.x, mix(position.y, cone.y, conifer) * grow.y, round_.y * grow.x);`
    const declare = wide => `attribute vec4 tree;\nattribute vec3 cone;\nuniform vec3 crownEye;\nuniform float climb;\nconst float trunkWide = ${wide};\n`
    return far => {
      const eye = { value: null }
      const shape = shapeOf(far)
      const draw = this.#patch(new THREE.MeshLambertMaterial({ flatShading: true, side: THREE.FrontSide }), far ? 'crown-far' : 'crown', shader => {
        shader.uniforms.crownEye = eye
        shader.vertexShader = FIELDS + declare('1.15') + 'varying vec3 vPlace;\nvarying float vSun;\nvarying vec4 vCrown;\nvarying float vCalm;\nuniform float fogNear;\nuniform float fogFar;\nuniform float farPixel;\n' + SWELL + shader.vertexShader.replace('#include <begin_vertex>', `${shape}
  vPlace = tree.xyz;
  vSun = texture2D(terrainField, tree.xz * terrainAt.xy + terrainAt.zw).z;
  // a stand has its own tone, and every tree in it a little of its own
  float hue = .62 * modelSwell(tree.xz / 70.) + .38 * fract(seed * 17.);
  vCrown.rgb = mix(mix(${colour('#5b8754')}, ${colour('#86a767')}, hue), mix(${colour('#477457')}, ${colour('#6a9468')}, hue), conifer);
  vCrown.rgb = mix(vCrown.rgb, vCrown.rgb * vec3(.80, .88, 1.02), smoothstep(1560., 1900., tree.y - climb));
  // far away the crowns draw together into one mass
  vCalm = ${calm('gone')};
  vCrown.rgb = mix(vCrown.rgb, mix(${colour('#557f57')}, ${colour('#6c915f')}, hue), .5 * vCalm);
  if (position.y < .31 && length(position.xz) < .1) vCrown.rgb = ${colour('#a98a68')};
  vCrown.a = mix(mix(.60, 1.06, smoothstep(.1, .95, position.y)), .92, .85 * vCalm);`)
        shader.fragmentShader = 'varying vec4 vCrown;\nvarying float vCalm;\n' + shader.fragmentShader.replace('#include <color_fragment>', 'diffuseColor.rgb = vCrown.rgb;')
        // the faces of a crown lean toward the light of the whole, the more the smaller it is
        this.#lit(shader, 'calm = vCalm;\n  up = normalize(mix(up, vec3(0., 1., 0.), .36 + .6 * calm));\n  vec3 left = vec3(vCrown.a);')
      })
      const depth = new THREE.MeshDepthMaterial()
      depth.onBeforeCompile = shader => {
        shader.uniforms.crownEye = eye
        shader.vertexShader = declare('3.6') + shader.vertexShader.replace('#include <begin_vertex>', shape)
      }
      depth.customProgramCacheKey = () => (far ? 'model-crown-far-depth' : 'model-crown-depth')
      return { draw, depth, eye }
    }
  }

  /** What shows through an opening in the ground that is not covered by its trench. */
  pit () { return haze(new THREE.MeshBasicMaterial({ color: '#8d9391', depthWrite: false, side: THREE.DoubleSide })) }

  /** The tracks on a railway bed: quiet lines that go out where they get thinner than a pixel. */
  track (material, raised = false) {
    // on a deck just before its surface
    if (raised) Object.assign(onDecks(material), { polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 })
    material.color.set(TRACK)
    material.vertexColors = false
    material.blending = THREE.CustomBlending
    return this.#patch(material, 'track', shader => {
      shader.vertexShader = 'varying vec3 vPlace;\n' + shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vPlace = position;')
      shader.fragmentShader = 'varying vec3 vPlace;\n' + shader.fragmentShader.replace('#include <color_fragment>', 'diffuseColor.a = .75 * (1. - smoothstep(.35, 1.3, length(fwidth(vPlace.xz))));\n if (diffuseColor.a <= 0.) discard;')
    })
  }

  /** The light on the ground: the ground's own mesh once more, multiplying what is drawn. */
  overlay (geometry) {
    const material = new THREE.ShadowMaterial({
      depthWrite: false,
      transparent: true,
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.DstColorFactor,
      blendDst: THREE.SrcColorFactor,
      polygonOffset: true,
      // just before the ground (4), behind the foot of whatever stands on it (0)
      polygonOffsetFactor: 3,
      polygonOffsetUnits: 3,
      stencilWrite: true,
      stencilWriteMask: 0,
      stencilRef: 1,
      stencilFunc: THREE.NotEqualStencilFunc
    })
    material.userData.effect = 'relief'
    material.setDetail = on => { this.relief.value = Number(on) }
    const wet = Boolean(this.uniforms.shoreField)
    this.#patch(material, 'overlay' + (this.mountain ? '-carved' : '') + (wet ? '-wet' : ''), shader => {
      // the ground casts no shadow: read where it lies, so that a shadow begins at the foot of
      // what throws it
      shader.vertexShader = 'varying vec3 vPlace;\n' + shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vPlace = position;')
        .replace('#include <shadowmap_vertex>', '#if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0\n vDirectionalShadowCoord[0] = directionalShadowMatrix[0] * worldPosition;\n#endif')
      shader.fragmentShader = FIELDS + this.around + LIGHT + (this.mountain ? SWELL + SLOPES + COVERS : '') + (wet ? SHORE_GLSL : '') + 'varying vec3 vPlace;\nuniform float reliefOn;\n' + shader.fragmentShader
        .replace('#include <shadowmask_pars_fragment>', SHADOW)
        .replace('gl_FragColor = vec4( color, opacity * ( 1.0 - getShadowMask() ) );', `
  vec4 land = texture2D(terrainField, vPlace.xz * terrainAt.xy + terrainAt.zw);
  vec3 up = vec3((land.x * 255. - 128.) / 127., 0., (land.y * 255. - 128.) / 127.) * reliefOn;
  up.y = sqrt(max(.05, 1. - dot(up, up)));
  vec2 around = housesAround(vPlace.xz);
  float calm = modelCalm();
  // near by, a slope shows the faces it is built of
  vec3 face = normalize(cross(dFdx(vPlace), dFdy(vPlace)));
  face *= sign(face.y);
  float facet = ${this.mountain ? '0.' : '.95'} * reliefOn * smoothstep(.035, .12, 1. - up.y) * (1. - smoothstep(1.5, 6., length(fwidth(vPlace.xz))));
  up = mix(up, face, facet);
  // water lies level whatever the ground under it does
  ${wet ? `float wet = smoothstep(-.5, 1.5, shoreOf(vPlace.xz) * ${(255 / SHORE_STEPS).toFixed(2)} - ${SHORE_LAND.toFixed(1)});` : 'const float wet = 0.;'}
  ${this.mountain ? `float tone = landTone(vPlace, -vHaze.z);
  float rock = modelRock(vPlace, tone);
  float stone = smoothstep(-.012, .012, rock);
  float snow = max(modelSnow(vPlace, rock, tone), modelCovers(vPlace).w) * (1. - wet);` : ''}
  up = mix(up, vec3(0., 1., 0.), wet);
  float shadow = calm > .98 ? .85 : modelShadow(vec3(0.));
  // deep between houses the sun comes through in scraps: they run together into one shade
  float lane = max(smoothstep(.10, .42, around.g), smoothstep(4., 16., around.r));
  shadow = mix(mix(shadow, .34, .72 * lane * (1. - wet)), .85, calm);
  vec3 light = modelLight(normalize(up), mix(1., land.z, reliefOn * (1. - wet)) * shadow);
  // the hollow between buildings, and a firm dark line where they meet the ground
  light *= mix(modelHollow(around.r), vec3(1.), .8 * calm) * (1. - .42 * smoothstep(.02, .55, around.g) * (1. - calm) * (1. - wet));
  light *= 1. + (land.w - .5) * ${this.mountain ? 'mix(.9, 1.15, stone)' : '.9'} * reliefOn * (1. - wet);
${this.mountain ? `  // carved rock shows its form harder than turf
  light = mix(light, pow(max(light, 0.), vec3(1.45)) * .92, stone * reliefOn);
` : ''}  // slopes facing the sun keep their colour
  ${this.mountain ? 'vec3 dim = min(light, .66) + .34 * (1. - exp(-max(light - .66, 0.) / .34));\n  ' : ''}light = min(light, 1.) + .5 * (1. - exp(-max(light - 1., 0.) / .5));
${this.mountain ? '  // sunlit snow stays short of plain white\n  light = mix(light, dim, snow);\n' : ''}  // the picture holds colours as they show: the light goes in the same way, halved, since
  // the blend adds source times picture twice
  light = pow(max(light, 0.), vec3(1. / 2.2));
  light = mix(light, vec3(1.), hazeAmount());
  gl_FragColor = vec4(light * .5, 1.);`)
        .replace('#include <tonemapping_fragment>', '')
        .replace('#include <colorspace_fragment>', '')
        .replace('#include <fog_fragment>', '')
    })
    const mesh = new THREE.Mesh(geometry, material)
    mesh.renderOrder = 500
    return mesh
  }

  // --- trees

  /** The crowns of the trees (`joinCrowns` of model-fields.js), as a field of two meshes. */
  trees (crowns, geometries) {
    const reach = { near: 440, cross: 100, lead: [1100, 1900], end: 6500 }
    const eyes = []
    const make = this.#crown(reach)
    const field = new TreeField(crowns, far => {
      const m = make(far)
      eyes.push(m.eye)
      return m
    }, reach, geometries)
    for (const eye of eyes) eye.value = field.eye
    for (const mesh of field.meshes) mesh.renderOrder = ORDER.buildings
    return field
  }

  // --- the model's own edge

  /** The sides of the model down to its base and its soft shadow on the table; `kept`: the map's own. */
  plinth (kept = null) {
    const group = new THREE.Group()
    const shapes = kept?.get('model/plinth') ?? plinthShapes(this.surface, this.extent)
    if (!shapes) return group
    const { base, bounds: [west, south, east, north], sides: geometry, table: plane, reach } = shapes
    const walls = new THREE.Mesh(geometry, this.solid())
    walls.renderOrder = ORDER.ground
    group.add(walls)
    // the table: only the shadow the model throws on it
    const w = (east - west) / 2
    const h = (north - south) / 2
    const shade = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      fog: true,
      uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), size: { value: new THREE.Vector2(w, h) }, reach: { value: reach } },
      vertexShader: '#include <fog_pars_vertex>\nvarying vec2 at; void main() { at = position.xz; vec4 mvPosition = modelViewMatrix * vec4(position, 1.); gl_Position = projectionMatrix * mvPosition;\n#include <fog_vertex>\n}',
      fragmentShader: `#include <fog_pars_fragment>
varying vec2 at; uniform vec2 size; uniform float reach;
float away(vec2 p) { vec2 q = max(abs(p) - size, 0.); return length(q) / reach; }
void main() {
  // under the model it is never seen, but from far off the depth would not tell them apart
  if (away(at) == 0.) discard;
  float close = 1. - smoothstep(0., .16, away(at));
  float thrown = 1. - smoothstep(0., .62, away(at - vec2(${(-SUN.x).toFixed(3)}, ${(-SUN.z).toFixed(3)}) * reach * .30));
  gl_FragColor = vec4(.36, .29, .24, (.20 * close * close + .30 * thrown * thrown) * (1. - smoothstep(.1, .7, hazeAmount())));
}`
    })
    const table = new THREE.Mesh(plane, haze(shade))
    table.position.set((west + east) / 2, base, -(south + north) / 2)
    table.renderOrder = -0.5
    group.add(table)
    return group
  }

  dispose () {
    for (const texture of this.textures) texture.dispose()
    for (const target of this.targets) if (!target.kept) target.dispose()
    this.edges?.leave()
  }
}

export { crownShapes }

/** The covers and the tint of a mountain's slopes (model-fields.js `coverFields`) as pictures that a map keeps. */
export const keptCovers = covers => Object.fromEntries(['cover', 'tint'].filter(name => covers[name]).map(name => {
  const { pixels, w, h, at } = covers[name]
  const texture = field(pixels, w, h, THREE.RGBAFormat)
  texture.userData.kept = true
  return [name, { texture, at }]
}))

/** The shapes of the model's own edge: { sides, table, base, bounds, reach }, or null. */
export function plinthShapes (surface, extent) {
  const data = plinthData(surface, extent)
  if (!data) return null
  const { positions, colours, index, base, bounds } = data
  const [west, south, east, north] = bounds
  const sides = new THREE.BufferGeometry()
  sides.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  sides.setAttribute('color', new THREE.BufferAttribute(colours, 3, true))
  sides.setIndex(new THREE.BufferAttribute(index, 1))
  const reach = 0.34 * Math.max(east - west, north - south)
  return { sides, table: new THREE.PlaneGeometry(east - west + 2 * reach, north - south + 2 * reach).rotateX(-Math.PI / 2), base, bounds, reach }
}

const CLEAR = 0xe6e4dc

/** The sun and the backdrop of the look, in the place of CityLighting; its haze is in the
 * materials (`haze`). */
export class ModelLighting extends CityLighting {
  constructor (scene, renderer, shadowSize) {
    super(scene, renderer, shadowSize)
    scene.background = null
    renderer.setClearColor(CLEAR)
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.BufferAttribute(Float32Array.of(-1, -1, 0, 3, -1, 0, -1, 3, 0), 3))
    this.backdrop = new THREE.Mesh(geometry, new THREE.ShaderMaterial({
      depthTest: false,
      depthWrite: false,
      vertexShader: 'varying vec3 ray; void main() { ray = (inverse(projectionMatrix) * vec4(position.xy, 1., 1.)).xyz; gl_Position = vec4(position.xy, 1., 1.); }',
      // half a step of fixed grain keeps the gradient from showing bands
      fragmentShader: `varying vec3 ray;\n${BACKDROP}
void main() {
  float grain = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715)))) - .5;
  gl_FragColor = vec4(modelBackdrop(dot(normalize(ray), viewMatrix[1].xyz)) + grain / 255., 1.);
}`
    }))
    this.backdrop.renderOrder = -1000
    this.backdrop.frustumCulled = false
    scene.add(this.backdrop)
    this.centre = new THREE.Vector3()
    this.ahead = new THREE.Vector3()
    this.right = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), SUN).normalize()
    this.up = new THREE.Vector3().crossVectors(SUN, this.right)
  }

  attach (map, enabled) {
    this.detach()
    this.whole = wholeOf(map)
    if (!enabled || !map.solids.length) return
    this.solids = map.solids
    for (const mesh of this.solids) mesh.castShadow = mesh.receiveShadow = true
    this.lit = map.overlays
    for (const mesh of this.lit) mesh.receiveShadow = true
    this.sun.castShadow = true
    Object.assign(this.renderer.shadowMap, { enabled: true, type: THREE.PCFShadowMap, autoUpdate: false })
    this.invalidate()
  }

  detach () {
    for (const mesh of this.lit || []) mesh.receiveShadow = false
    this.lit = null
    super.detach()
  }

  /** What is one for all looks on the renderer, as this one needs it: called when its scene is
   * shown again. */
  resume () {
    super.resume()
    this.renderer.setClearColor(CLEAR)
    this.renderer.shadowMap.needsUpdate = this.sun.castShadow
  }

  // The shadow map covers the ground from behind the camera to where the haze closes, in
  // steps of the fourth root of 2, so that its texels stay about as fine as the picture's.
  update (target, distance, visible = true, camera = null) {
    this.fog.near = distance * 1.2 + 150
    this.fog.far = distance * 3.2 + 900
    const { sun } = this
    if (!visible || !sun.castShadow) return
    takeMap(this.renderer, sun.shadow)
    this.centre.copy(target)
    if (camera) this.centre.addScaledVector(camera.getWorldDirection(this.ahead).setY(0).normalize(), distance * 0.35)
    const { range, x, z } = atMost({ range: modelRange(distance, this.range), x: this.centre.x, z: this.centre.z }, this.whole)
    this.centre.set(x, target.y, z)
    if (this.range === range && sun.target.position.distanceTo(this.centre) < range * 0.16) return
    this.range = range
    // whole texels across the light, so that a still edge does not crawl
    const texel = 2 * range / sun.shadow.mapSize.x
    const a = this.centre.dot(this.right)
    const b = this.centre.dot(this.up)
    this.centre.addScaledVector(this.right, Math.round(a / texel) * texel - a).addScaledVector(this.up, Math.round(b / texel) * texel - b)
    sun.target.position.copy(this.centre)
    const back = range * 1.5 + 1200
    sun.position.copy(this.centre).addScaledVector(SUN, back)
    sun.shadow.bias = -0.35 * texel / (2 * back)
    sun.shadow.normalBias = texel * 2.8
    Object.assign(sun.shadow.camera, { left: -range, right: range, top: range, bottom: -range, near: 1, far: 2 * back })
    sun.shadow.camera.updateProjectionMatrix()
    this.renderer.shadowMap.needsUpdate = true
    this.updates++
  }
}

/** Half the width of the shadow map in metres for a camera `distance` from its target, kept
 * at `previous` while that still fits. */
export function modelRange (distance, previous = 0) {
  const wanted = Math.max(320, 1.6 * distance)
  if (previous >= wanted && previous < wanted * 1.45) return previous
  return 320 * 2 ** (Math.ceil(4 * Math.log2(wanted / 320) - 1e-9) / 4)
}
