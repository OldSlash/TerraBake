// The "natural" look (?style=natural): its shaders, textures and light. One light for
// everything: a low-saturation sky light and a warm sun, the same constants in every shader,
// so that ground, walls, roofs and trees agree. Flat layers are lit by the relief grid's
// normals and get their shadows from one pass that multiplies them (`shade`); what stands
// samples the shadow maps itself. The haze takes the sky's colour in the same direction, so
// the ground has no edge against the sky. No clock and no chance: every pattern is a
// texture made from integer hashes.
import * as THREE from './vendor/three/three.module.js'
import { freeWhenSent } from './free.js'
import { TRIAL, WHOLE, atMost, giveMap, takeMap, toTexels, volumeOf, wholeOf } from './lighting.js'
import { LANE_M, NO_LANE } from './lanes.js'
import { GLADES, WAY, gladeUniforms } from './natural.js'
import { FLOW_GLSL } from './water-flow.js'
import { LOWEST_M, autoSnowLine } from './snow-line.js'
import { PIXEL, ROOM, calmAt } from './thin.js'
import { CITY, MOUNTAIN, SIZE, laidTogether, materialPixels } from './natural-textures.js'
import { layeredTexture } from './levels.js'
import { SUN_WAY, canopyPixels, noisePixels } from './natural-pixels.js'

export { canopyPixels, noisePixels }

export const SUN = new THREE.Vector3(...SUN_WAY)

// ------------------------------------------------------------------ textures

function texture (pixels, n = Math.sqrt(pixels.length / 4)) {
  const map = new THREE.DataTexture(pixels, n, n)
  map.wrapS = map.wrapT = THREE.RepeatWrapping
  map.magFilter = THREE.LinearFilter
  map.minFilter = THREE.LinearMipmapLinearFilter
  map.generateMipmaps = true
  map.anisotropy = 4
  map.needsUpdate = true
  return freeWhenSent(map)
}

// ------------------------------------------------------------------ shaders

const vec = (r, g, b) => `vec3(${[r, g, b].map(v => Math.pow(v / 255, 2.2).toFixed(4)).join(',')})`
// how much houses smaller than a pixel take of the mean of the city
const CALM = 0.6
// how much of the haze lies before the fog in the mountains
const AIR = 0.2
const display = (r, g, b) => `vec3(${[r, g, b].map(v => (v / 255).toFixed(4)).join(',')})`

const common = `
#include <common>
varying vec3 vWorld;
uniform vec4 uHaze;   // where it starts, where it is whole, the sky's low and high sine
uniform vec4 uExtent; // west, north, east, south in scene metres
uniform float uAir;   // how much of the haze lies in the air before the fog, in the mountains
const vec3 SUN = vec3(${SUN.toArray().map(v => v.toFixed(6)).join(',')});
vec3 daylight(vec3 n, float sun) {
  // a cool sky, the light the ground throws back on walls, a warm sun
  return vec3(.250,.345,.510) * (.70 + .30 * n.y) + vec3(.150,.125,.095) * (1. - abs(n.y))
    + vec3(2.06,1.70,1.20) * max(dot(n, SUN), 0.) * sun;
}
// the colour of the sky in a direction, as shown on the screen: near the horizon warmer
// towards the sun and bluer away from it
vec3 skyColour(vec3 ray) {
  float t = clamp((ray.y - uHaze.z) / (uHaze.w - uHaze.z), 0., 1.);
  float toward = smoothstep(-.7, .9, dot(ray.xz, SUN.xz) / ${Math.hypot(SUN.x, SUN.z).toFixed(4)});
  vec3 c = mix(mix(${display(190, 211, 230)}, ${display(228, 224, 212)}, toward), ${display(146, 190, 224)}, smoothstep(0., .5, t));
  return mix(c, ${display(80, 146, 206)}, smoothstep(.36, 1., t));
}
// from light to the screen: a soft shoulder, then a curve with real darks and clean lights
vec3 shown(vec3 c) {
  c = mix(vec3(dot(c, vec3(.2126, .7152, .0722))), c, 1.10) * 1.30;
  c = max(c * (1. + .10 * c) / (1. + .34 * c), vec3(0.));
  c = pow(min(c, vec3(1.)), vec3(.4545));
  return mix(c, c * c * (3. - 2. * c), .42);
}
float hazeAt(vec3 ray, float far) {
  float f = smoothstep(uHaze.x, uHaze.y, far);
  // the map's own end lies in the haze when seen from low, but nothing before the haze sets in
  vec2 gap = min(vWorld.xz - uExtent.xy, uExtent.zw - vWorld.xz);
  float rim = (1. - smoothstep(0., 1500., min(gap.x, gap.y))) * (1. - smoothstep(.06, .3, -ray.y));
  // ridges behind one another: a little of it from somewhat beyond what the camera looks at
  f = max(f, uAir * smoothstep(.60 * uHaze.x, 1.35 * uHaze.x, far));
  return max(f, rim * smoothstep(uHaze.x, mix(uHaze.x, uHaze.y, .5), far));
}
// air takes the red out of what is far before it covers it (at the rim of a triangle the haze of its
// corners may come out over 1, and less than nothing has no power)
vec3 hazed(vec3 c, vec3 air, float haze) {
  return mix(c, air, 1. - pow(vec3(max(0., 1. - haze)), vec3(.80, 1., 1.24)));
}
vec3 finish(vec3 light) {
  vec3 ray = vWorld - cameraPosition;
  float far = length(ray);
  ray /= far;
  return hazed(shown(light), skyColour(ray), hazeAt(ray, far));
}
`

// Both shadow maps: the near one where it reaches, the far one beyond.
const shadows = `
uniform vec3 uTexel; // by how many metres a point is moved off its face for each of the two maps, one over their size
#ifdef USE_SHADOWMAP
uniform mat4 directionalShadowMatrix[ NUM_DIR_LIGHT_SHADOWS ];
uniform sampler2DShadow directionalShadowMap[ NUM_DIR_LIGHT_SHADOWS ];
#ifdef HIGH
uniform float uReach; // how far forest trees are drawn
// The shadows of a forest go before its trees do, which a map drawn a moment ago may still hold.
float woodless(vec3 at) { return step(1., uReach) * smoothstep(.52 * uReach, .68 * uReach, distance(at, cameraPosition)); }
#else
float woodless(vec3 at) { return 0.; }
#endif
float sunAt(vec3 at, vec3 n) {
  vec3 c = (directionalShadowMatrix[1] * vec4(at + n * uTexel.y + SUN * .25, 1.)).xyz;
  vec2 m = abs(c.xy - .5);
  float o = uTexel.z * .75;
  float s = 1.;
  // the near map fades into the far one, so that its edge does not show when it moves
  float near = 1. - smoothstep(.36, .495, max(m.x, m.y));
  if (near > 0.) {
    s = .25 * (texture(directionalShadowMap[1], c + vec3(-o, -o, 0.)) + texture(directionalShadowMap[1], c + vec3(o, -o, 0.))
      + texture(directionalShadowMap[1], c + vec3(-o, o, 0.)) + texture(directionalShadowMap[1], c + vec3(o, o, 0.)));
  }
  if (near < 1.) {
    c = (directionalShadowMatrix[0] * vec4(at + n * uTexel.x + SUN * .6, 1.)).xyz;
    m = abs(c.xy - .5);
    float far = 1.;
    if (max(m.x, m.y) <= .5) {
      far = .5 * (texture(directionalShadowMap[0], c + vec3(-o, o, 0.)) + texture(directionalShadowMap[0], c + vec3(o, -o, 0.)));
      far = mix(far, 1., smoothstep(.44, .5, max(m.x, m.y)));
    }
    s = mix(far, s, near);
  }
  return mix(s, 1., woodless(at));
}
// one sample, for a value read at every vertex
float sunOnce(vec3 at) {
  vec3 c = (directionalShadowMatrix[1] * vec4(at, 1.)).xyz;
  vec2 m = abs(c.xy - .5);
  float near = 1. - smoothstep(.36, .495, max(m.x, m.y));
  float s = near > 0. ? texture(directionalShadowMap[1], c) : 0.;
  if (near < 1.) {
    c = (directionalShadowMatrix[0] * vec4(at, 1.)).xyz;
    m = abs(c.xy - .5);
    float far = max(m.x, m.y) <= .5 ? texture(directionalShadowMap[0], c) : 1.;
    s = mix(mix(far, 1., smoothstep(.44, .5, max(m.x, m.y))), s, near);
  }
  return mix(s, 1., woodless(at));
}
#else
float sunOnce(vec3 at) { return 1.; }
float sunAt(vec3 at, vec3 n) { return 1.; }
#endif
`

const flatVertex = `
#include <common>
#include <batching_pars_vertex>
varying vec3 vWorld;
#ifdef USE_COLOR
varying vec3 vTint;
#endif
#ifdef MARKED
varying float vSide; // across the ribbon, -1 to 1: the parity of a vertex's number
varying float vMark; // natural.js MARKS, from the low bits of the colour
#endif
#ifdef LANES
flat varying vec2 vLane; // from one dash to the next where the way along the ribbon is 0, and whether it has lines (lanes.js)
#endif
#ifdef LAND
varying vec2 vAlong; // the way a land use area lies (natural.js landTurn)
#endif
#ifdef PULLED
attribute float pull;
#endif
void main() {
  #include <batching_vertex>
  vec4 at = vec4(position, 1.);
  #ifdef USE_INSTANCING
  at = instanceMatrix * at;
  #endif
  vWorld = at.xyz;
  #ifdef USE_COLOR
  vTint = pow(color.rgb, vec3(2.2));
  #endif
  #ifdef MARKED
  vSide = float(gl_VertexID & 1) * 2. - 1.;
  vMark = mod(floor(color.b * 255. + .5), 4.);
  #ifndef LAND
  // a road in one direction (natural.js oneWay)
  if (vMark == 1. && mod(floor(color.g * 255. + .5), 2.) == 1.) vMark = .75;
  #endif
  #endif
  #ifdef LANES
  // counted from the corner that says how the ribbon goes (thin.js)
  vLane = vec2(laneCode() / ${NO_LANE.toFixed(1)} - dot(vWorld.xz, vRibbon.yz) / ${LANE_M.period.toFixed(1)}, step(laneCode(), ${(NO_LANE - 0.5).toFixed(1)}));
  #endif
  #ifdef LAND
  vec2 low = mod(floor(color.rg * 255. + .5), 4.);
  float turn = (low.x + 4. * low.y) * ${(Math.PI / 32).toFixed(6)};
  vAlong = vec2(cos(turn), sin(turn));
  #endif
  #ifdef USE_BATCHING
  at = batchingMatrix * at;
  #endif
  vec4 mvPosition = modelViewMatrix * at;
  #ifdef PULLED
  // as the plain look's level roads: along the line of sight toward the camera
  vec3 toCamera = normalize(-mvPosition.xyz);
  float rise = max(dot(toCamera, normalize((viewMatrix * vec4(0., 1., 0., 0.)).xyz)), .25);
  ${ROOM}
  mvPosition.xyz += toCamera * min(pull / rise, room);
  #endif
  gl_Position = projectionMatrix * mvPosition;
}
`

// natural-textures.js: MOUNTAIN on mountain maps (slope, light, height), CITY elsewhere (light
// and grain in the last two)
const tiled = `uniform sampler2DArray uMaterial;
// light and grain of a layer; of a city two layers lie in one (natural-textures.js \`laidTogether\`)
vec2 materialAt(vec2 at, float layer) {
  #ifdef HIGH
  return texture(uMaterial, vec3(at, layer)).ba;
  #else
  vec4 two = texture(uMaterial, vec3(at, floor(layer * .5)));
  return fract(layer * .5) < .25 ? two.rg : two.ba;
  #endif
}`

const surface = `
${tiled}
uniform sampler2D uNoise;
uniform sampler2D uSite;
uniform sampler2D uBroad;
uniform vec4 uSiteUv;
uniform vec4 uWide;
// how built up a place is and the water within a wider way, each a smooth curve by its cells
vec2 broadCell(vec2 at) {
  vec4 v = textureLod(uBroad, at, 0.);
  return (v.rb * 65280. + v.ga * 255.) / 65535. * 1.5 - .25;
}
vec2 broadly(vec2 at) {
  vec2 all_ = vec2(textureSize(uBroad, 0));
  vec2 p = at * uWide.xy + uWide.zw;
  vec2 f = fract(p);
  vec2 i = floor(p);
  vec2 w0 = (1. - f) * (1. - f) * (1. - f) / 6.;
  vec2 g0 = w0 + (4. - 6. * f * f + 3. * f * f * f) / 6.;
  vec2 a = (i + .5 - w0 / g0) / all_;
  vec2 b = (i + 1.5 + f * f * f / 6. / (1. - g0)) / all_;
  return clamp(mix(mix(broadCell(b), broadCell(vec2(a.x, b.y)), g0.x), mix(broadCell(vec2(b.x, a.y)), broadCell(a), g0.x), g0.y), 0., 1.);
}
uniform vec2 uOrigin;
#ifdef RELIEF
uniform sampler2D uRelief;
uniform vec4 uReliefUv;
#endif
#ifdef USE_COLOR
varying vec3 vTint;
#endif
`

// The mountains keep the plain look's rules for rock, snow and forest by slope and height,
// with grain added close by.
const mountain = `
#ifdef CANOPY
const float ROCKY = .36;
#else
const float ROCKY = .275;
#endif
uniform float uSnow;  // metres where snow begins to lie
uniform float uClimb; // how much higher rock and meadows reach here than where the rules were made
float randomCell(vec2 p) {
  vec3 q = fract(vec3(mod(p, 4096.0).xyx) * vec3(.1031, .1030, .0973));
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
float field(vec2 uv) {
  vec2 i = floor(uv);
  vec2 f = fract(uv);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(randomCell(i), randomCell(i + vec2(1,0)), f.x),
             mix(randomCell(i + vec2(0,1)), randomCell(i + vec2(1)), f.x), f.y);
}
`

const filters = `
// the share of a pixel of width w at x that is covered, a pane of width d in every unit:
// exact at any distance, so that panes melt into their mean instead of shimmering
float panes(float x, float w, float d) {
  float o = .5 - .5 * d;
  vec2 e = vec2(x - .5 * w, x + .5 * w);
  vec2 s = floor(e) * d + clamp(fract(e) - o, 0., d);
  return (s.y - s.x) / w;
}
`

// Built-up ground: a pavement along the roads, and behind it lots, each with the tone of the
// building it belongs to: slabs, gravel, dark courts or trodden green. `kind` is the land
// use's own tone over the common one. The distance to the road is a distance field, so the
// pavement's edge is sharp between the raster's cells.
const plots = `
uniform sampler2D uLots;
${filters}
// Slabs, or fields of asphalt laid at different times, each of its own tone, with joints
// \`joint\` metres wide between them: a factor of light. They melt into their mean far off.
float slabs(vec2 q, vec2 size, float footprint, float joint, float uneven) {
  vec2 u = q / size;
  vec2 w = max(vec2(footprint) / size, vec2(.001));
  vec2 cell = floor(u);
  vec3 r = fract(vec3(mod(cell, 512.), size.x) * vec3(.1031, .1130, .0973));
  r += dot(r, r.yzx + 33.33);
  float near = 1. - smoothstep(.15, .7, max(w.x, w.y));
  float laid_ = panes(u.x, w.x, 1. - joint / size.x) * panes(u.y, w.y, 1. - joint / size.y);
  return (1. + (fract((r.x + r.y) * r.z) - .5) * uneven * near) * (.70 + .30 * laid_);
}
float kerb(float way) { return way * ${(255 / WAY.scale).toFixed(4)} - ${WAY.inside.toFixed(1)}; }
// what a place is laid with: slabs on the pavement and in the paler yards, asphalt, gravel
float laidWith(vec2 lots) {
  return kerb(lots.r) < 2.4 || lots.g < .26 ? 4. : lots.g < .59 ? 5. : 1.;
}
vec3 plot(vec3 kind, vec3 grass, vec2 lots, vec4 close, vec4 middle, vec4 broad, float town, float footprint, float laid_) {
  float d = kerb(lots.r);
  float w = .5 * footprint + .15;
  // ordered from pale to earthy to green, so that between two lots nothing foreign shows
  vec3 yard = mix(${vec(153, 152, 149)}, ${vec(135, 137, 138)}, smoothstep(.20, .32, lots.g));
  yard = mix(yard, ${vec(143, 138, 128)}, smoothstep(.50, .68, lots.g));
  yard *= kind * (.50 + .82 * close.r) * laid_;
  // worn in places: darker, damp or oily spots with a soft edge, and dust
  yard *= .90 + .10 * smoothstep(.36, .52, middle.r) + .10 * smoothstep(.58, .72, middle.r);
  // green where a lot leaves room for it, less in the dense quarters
  float green = smoothstep(.74, .88, lots.g + (middle.g - .5) * .16) * (1. - .75 * smoothstep(.30, .55, town));
  green = max(green, smoothstep(.12, .03, town + (broad.g - .5) * .08));
  yard = mix(yard, grass, green * .85);
  vec3 pavement = ${vec(166, 165, 161)} * (.52 + .84 * close.r);
  return mix(pavement, yard, smoothstep(2.4 - w, 2.4 + w, d));
}
`

const groundFragment = `
${common}
${surface}
#if !defined(HIGH) && !defined(CANOPY) && !defined(MEADOW)
#define PLOTS
${plots}
#endif
#if defined(LAND) && defined(PLOTS)
varying float vMark;
varying vec2 vAlong;
#endif
#ifdef SOFT
uniform sampler2D uWood;
#endif
#ifdef CANOPY
uniform float uReach; // how far trees stand on the forest floor
uniform sampler2D uCanopy;
#endif
#ifdef HIGH
${mountain}
#endif
#ifdef LOOSE
uniform sampler2D uLoose; // where loose rock lies
#endif
#ifdef CANOPY
${GLADES}
#endif
void main() {
  vec2 p = vWorld.xz + uOrigin;
  vec4 broad = texture2D(uNoise, p / 1024.);
  vec4 middle = texture2D(uNoise, p / 128. + .37);
  vec4 site = texture2D(uSite, vWorld.xz * uSiteUv.xy + uSiteUv.zw);
  #ifdef PLOTS
  vec2 lots = site.ba;
  vec4 close = materialAt(p / 16., laidWith(lots)).xyxy;
  #else
  vec4 close = texture2D(uNoise, p / 16.);
  #endif
  site.b = broadly(vWorld.xz * uSiteUv.xy + uSiteUv.zw).x;
  float footprint = max(length(dFdx(vWorld.xz)), length(dFdy(vWorld.xz)));
  #ifdef RELIEF
  #ifdef HIGH
  // The relief is known every terrain step only. Read a little aside, by a noise of several
  // sizes, so that no border between rock and grass runs along the terrain's triangles.
  vec2 aside = (vec2(middle.r, broad.g) - .5) * 46. + (vec2(middle.g, close.r) - .5) * 14.;
  #else
  const vec2 aside = vec2(0.);
  #endif
  vec4 grid = texture2D(uRelief, (vWorld.xz + aside) * uReliefUv.xy + uReliefUv.zw);
  vec3 n = normalize(grid.xyz - 128.0 / 255.0);
  #else
  vec4 grid = vec4(.5);
  vec3 n = vec3(0., 1., 0.);
  #endif
  vec3 grass = mix(${vec(74, 98, 56)}, ${vec(114, 126, 80)}, clamp(.5 + (broad.r - .5) * .9 + (middle.r - .5) * 1.1, 0., 1.));
  // a small lawn in a street is drier and more trodden than a park
  grass = mix(grass, ${vec(110, 116, 86)}, .42 * smoothstep(.10, .34, site.b));
  grass *= .70 + .34 * close.g + .24 * middle.g;
  #ifdef CANOPY
  // crowns from above; two scales, so that the tile does not show from afar
  vec4 crown = texture2D(uCanopy, p / 128.);
  float farther = texture2D(uCanopy, mat2(.8, .6, -.6, .8) * p / 304.).r;
  float floorSeen = 1. - smoothstep(.55, .92, distance(vWorld, cameraPosition) / max(uReach, 1.));
  vec3 leaf = mix(${vec(42, 68, 38)}, ${vec(86, 104, 58)}, clamp(crown.g * .55 + (middle.r - .5) * .7 + (broad.r - .5) * .9 + .22, 0., 1.));
  vec3 forest = leaf * (.42 + 1.02 * crown.r) * (.78 + .5 * farther);
  forest = mix(forest, ${vec(52, 62, 38)} * (.7 + .6 * close.g), floorSeen * .8);
  float glade = smoothstep(-.035, .045, gladeAt(vec2(vWorld.x, -vWorld.z)));
  forest = mix(forest, grass * .74, glade * .9);
  #endif
  #ifdef HIGH
    float slope = 1.0 - n.y;
    float coarse = field(p / 256.0);
    float grain = field(p / 32.0);
    float fine = field(p / 8.0);
    float variation = (coarse - .5) * .65 + (grain - .5) * .28 + (fine - .5) * .15;
    // a wood holds on to slopes that grass has slid off
    #ifdef CANOPY
    float steep = smoothstep(.25, .45, slope + variation * .15);
    #else
    float steep = smoothstep(.15, .40, slope + variation * .15);
    #endif
    float h = vWorld.y + variation * 390.0;
    #ifdef LOOSE
    float loose_ = texture2D(uLoose, (vWorld.xz + aside * .45) * uReliefUv.xy + uReliefUv.zw).r;
    #else
    const float loose_ = 0.;
    #endif
    float high = smoothstep(1850., 2490., h - uClimb);
    float rock = max(steep, smoothstep(2280., 2650., h - uClimb));
    float snow = smoothstep(uSnow, uSnow + 400., h - slope * 1500.0 - n.z * 180.);
    vec3 meadow = mix(vec3(.200,.290,.118), vec3(.42,.41,.205), .4 + variation);
    vec3 pine = mix(vec3(.030,.090,.042), vec3(.138,.232,.084), .46 + variation);
    vec3 stone = mix(vec3(.112,.122,.145), vec3(.372,.348,.312), .47 + variation);
    float detail = 1. - smoothstep(1.2, 9., footprint);
    // Up close the ground is one of four materials with an edge between them: bedrock on the
    // steepest faces and on ribs, scree below and in the hollows, scrub, then what grows.
    // Bedrock is seen from the side: two upright projections, blended where a face stands
    // between them, and in two sizes, so that a face has buttresses as well as blocks.
    float facing = smoothstep(.36, .64, abs(n.x) / (abs(n.x) + abs(n.z) + 1e-4));
    // leaning into the slope a little, so that a flatter top shows no streaks
    // and bent by a noise wider than the pattern, that no row of cracks runs on over a whole face
    vec2 bent = (broad.rg - .5) * 36. + (middle.gr - .5) * 6.;
    vec2 alongX = vec2(p.x, vWorld.y * 1.25 + p.y * .55) + bent;
    vec2 alongZ = vec2(p.y + 211., vWorld.y * 1.25 + p.x * .55) + bent;
    vec4 small_ = mix(texture(uMaterial, vec3(alongX / 64., 0.)), texture(uMaterial, vec3(alongZ / 64., 0.)), facing);
    // the larger one leans across the smaller
    const mat2 across = mat2(.94, .34, -.34, .94);
    vec4 large_ = mix(texture(uMaterial, vec3(across * alongX / 283. + .4, 0.)), texture(uMaterial, vec3(across * alongZ / 283. + .4, 0.)), facing);
    float crags = mix(texture(uMaterial, vec3(across * alongX / 1210., 0.)).b, texture(uMaterial, vec3(across * alongZ / 1210., 0.)).b, facing);
    vec4 scree = texture(uMaterial, vec3(p / 32., 1.));
    vec4 brushes = texture(uMaterial, vec3(p / 52., 2.));
    float edge = 1. - abs(2. * rock - 1.);
    float grown = rock + ((middle.r - .5) * .75 + (broad.g - .5) * .5) * edge;
    float isScrub = detail * smoothstep(-.17, .17, grown - .24 + (brushes.a - .5) * .12 + (middle.g - .5) * .30);
    // loose rock has a ragged edge: tongues of it between what grows, and single stones
    float ragged = loose_ + (middle.r - .5) * .42 + (grain - .5) * .16 + (scree.a - .5) * .22 * detail;
    // near the tops little holds on between the stones, but where it is nearly level
    float barren = smoothstep(2230., 2620., h - uClimb);
    ragged += .60 * barren * smoothstep(.035, .13, slope);
    float isScree = smoothstep(.44 - .10 * (1. - detail), .50 + .16 * (1. - detail), ragged);
    float isRock = detail * smoothstep(-.035, .035, slope - ROCKY + (grid.w - .5) * .22 + (small_.a - .5) * .14 + (large_.a - .5) * .18 + (middle.g - .5) * .16) * smoothstep(.24, .36, grown);
    vec3 bedrock = mix(stone, vec3(.262,.250,.228), .5) * (.10 + 1.70 * small_.b) * (.30 + 1.32 * large_.b);
    // paler than the face it fell from, for its sides are fresh
    vec3 loose = mix(stone, vec3(.43,.418,.395), .72) * mix(.92, .42 + 1.05 * scree.b, detail) * (.80 + .40 * middle.g);
    meadow *= mix(1., (.40 + .95 * brushes.b) * (.80 + .34 * middle.g) * .94, detail);
    #ifdef CANOPY
    // from far above a wood is a dark, calm green with the grain of its stands
    vec3 stands = mix(vec3(dot(pine, vec3(.30, .55, .15))), pine, .74) * (.25 + .40 * farther + .44 * middle.g);
    pine = mix(stands, pine * (.54 + 1.16 * crown.r), detail);
    // with the trees switched off the forest is a dull, rough green, not single crowns
    vec3 brush = vec3(.062,.098,.040) * (.40 + .62 * close.g + .56 * middle.g + .24 * crown.r);
    pine = mix(pine, brush, .85 * step(uReach, 1.) * detail);
    pine = mix(pine, mix(vec3(.066,.060,.036), vec3(.034,.056,.022), smoothstep(.20, .90, brushes.a + (middle.r - .5) * .7)) * (.45 + .82 * brushes.b), floorSeen * .9);
    vec3 base = mix(pine, meadow * vec3(.42, .52, .40), glade * .85);
    #else
    vec3 base = meadow;
    #endif
    #ifdef LAND
    base = mix(vTint * (.8 + .4 * close.g), stone, smoothstep(380., 1250., h) * .85);
    #endif
    base = mix(base, vec3(.33,.33,.20), high * .66);
    vec3 scrub = mix(vec3(.140,.138,.080), vec3(.066,.098,.040), smoothstep(.25, .95, brushes.a)) * (.55 + .90 * brushes.b);
    base = mix(base, stone * (.44 + 1.06 * crags), rock * (1. - detail));
    // and what does is thin, with the stones between it
    base = mix(base, mix(scrub, loose * vec3(.62, .64, .52), .68 * barren), isScrub);
    base = mix(base, loose, isScree);
    base = mix(base, bedrock, isRock);
    // stones washed up beside a river
    float washed = smoothstep(.10, .26, site.r + (middle.g - .5) * .16) * detail * (1. - rock);
    base = mix(base, ${vec(158, 154, 144)} * (.45 + .95 * scree.b), washed);
    base = mix(base, vec3(.78,.85,.91), snow);
    // the materials' own slopes: from above for what lies loose, on the face for bedrock
    vec2 lying = ((brushes.rg - .502) * isScrub * (1. - isScree) + (scree.rg - .502) * max(isScree * detail, washed)) * (1. - isRock);
    vec2 facet = ((small_.rg - .502) * 4.6 + (large_.rg - .502) * 3.6) * isRock;
    n = normalize(n - vec3(lying.x, 0., lying.y) * 2.4 - vec3(facet.x * (1. - facing), facet.y, facet.x * facing));
    float sun = dot(n, SUN);
    vec3 skyLight = vec3(.270,.390,.560) * (.73 + .27*n.y);
    vec3 sunlight = vec3(1.30,1.08,.76) * smoothstep(-.05,1.,sun);
    vec3 colour = base * (skyLight + sunlight) * (.96 + variation * .43 + (grid.w - .5) * .55);
  #else
    #ifdef CANOPY
    vec3 base = forest;
    #elif defined(LAND)
    vec3 base = vTint * (.76 + .20 * close.g + .18 * middle.r + .12 * broad.r);
    #ifdef PLOTS
    vec2 q = vec2(dot(p, vAlong), dot(p, vec2(-vAlong.y, vAlong.x)));
    if (vMark > 2.5) base = plot(vTint / ${vec(146, 144, 138)}, grass, lots, close, middle, broad, max(site.b, .13), footprint, slabs(q, vec2(23., 14.), footprint, .25, .20) * slabs(q + 5., vec2(6., 4.), footprint, .12, .09));
    else if (vMark > 1.5) base *= slabs(q, vec2(9., 9.), footprint, .30, .10) * slabs(q, vec2(3., 3.), footprint, .10, .08);
    else if (vMark > .5) {
      // parking: bays on both sides of a lane, parted by lines, the asphalt worn paler in the lane
      float r = fract(q.y / 16.5) * 16.5;
      float w = max(footprint, .02);
      float lane = clamp((3.25 - abs(r - 8.25)) / w + .5, 0., 1.);
      base *= slabs(q, vec2(31., 16.5), footprint, .0, .14) * mix(.92, 1.10, lane);
      float line = (1. - panes(q.x / 2.5 + .5, w / 2.5, .944)) * (1. - lane);
      base = mix(base, ${vec(206, 206, 202)}, .8 * line);
    }
    #endif
    #elif defined(MEADOW)
    vec3 base = grass;
    #else
    vec3 base = plot(vec3(1.), grass, lots, close, middle, broad, site.b, footprint, 1.);
    #endif
    vec3 colour = base * daylight(n, 1.) * (1. + (grid.w - .5) * .4);
  #endif
  float cover = 1.;
  #ifdef SOFT
  // half at the outline of the forest, full some forty metres inside; broken into tongues,
  // clearings and single tufts
  float inside = texture2D(uWood, vWorld.xz * uSiteUv.xy + uSiteUv.zw).r;
  float broken = (field(p / 74.) - .5) * .42 + (grain - .5) * .24 + (fine - .5) * .12 + (brushes.a - .5) * .14 * detail;
  cover = smoothstep(-.09, .13, inside - .74 + broken) * smoothstep(.49, .58, inside);
  #endif
  gl_FragColor = vec4(finish(colour), cover);
}
`

// Roads, tracks and flat structures: their colour with the wear of asphalt or paving.
// What is painted or laid on a ribbon, worked out in metres from its centre line, every
// line as the exact share of the pixel it covers: far off they melt into the road.
const marks = `
#ifdef LANES
flat varying vec2 vLane;
#endif
#ifdef MARKED
varying float vSide;
varying float vMark;
float band(float x, float c, float half_, float w) {
  return clamp((min(x + .5 * w, c + half_) - max(x - .5 * w, c - half_)) / w, 0., 1.);
}
vec3 laid(vec3 tint, float grit) {
  vec2 dx = vec2(dFdx(vWorld.x), dFdy(vWorld.x));
  vec2 dz = vec2(dFdx(vWorld.z), dFdy(vWorld.z));
  vec2 ds = vec2(dFdx(vSide), dFdy(vSide));
  float det = dx.x * dz.y - dz.x * dx.y;
  if (abs(det) < 1e-9) return tint;
  vec2 across = vec2(ds.x * dz.y - dz.x * ds.y, dx.x * ds.y - dx.y * ds.x) / det;
  float slope = length(across);
  if (slope < .01) return tint;
  float half_ = 1. / slope;
  float x = abs(vSide) * half_;
  float w = max(fwidth(vSide) * half_, .01);
  // the way along it, of the ribbon itself where it is known: a hair off moves its dashes
  #ifdef THIN
  vec2 way = vRibbon.yz;
  #else
  vec2 way = vec2(-across.y, across.x) / slope;
  #endif
  if (vMark > 2.5) {
    // stairs: treads across the way, each with the shade of its riser, until they are smaller than a pixel
    float tread = dot(mod(vWorld.xz + uOrigin, 128.), way) / .6;
    float wide = max(length(vec2(dot(vec2(dx.x, dz.x), way), dot(vec2(dx.y, dz.y), way))) / .6, .01);
    float riser = clamp((.2 - abs(fract(tread) - .5)) / wide + .5, 0., 1.);
    return tint * (1. + .16 * band(x, half_, .4, w)) * mix(1.06 - .4 * riser, .9, smoothstep(.3, .8, wide));
  }
  if (vMark > 1.5) {
    // A track: sleepers on ballast and two rails. Far off a rail is drawn as wide as a third of
    // a pixel, then the pair as one line, and both sink into the ballast slowly.
    float ties = dot(mod(vWorld.xz + uOrigin, 128.), way) / .8;
    float tie = max(length(vec2(dot(vec2(dx.x, dz.x), way), dot(vec2(dx.y, dz.y), way))) / .8, .01);
    float sleeper = clamp((.18 - abs(fract(ties) - .5)) / tie + .5, 0., 1.);
    tint *= (.84 + .32 * grit) * (1. - .22 * band(x, 0., 1.5, w));
    tint = mix(tint, ${vec(128, 122, 114)}, .55 * sleeper * band(x, 0., 1.25, w) * (1. - smoothstep(.25, .6, tie)));
    float rail = mix(band(x, .75, max(.08, .34 * w), w), band(x, 0., .62, w), smoothstep(.5, 1.1, w));
    return mix(tint, ${vec(196, 194, 190)}, rail * .85 * (1. - .9 * smoothstep(.3, 3.4, w)));
  }
  // the kerb's shade, and on larger roads the lines
  tint *= 1. + .16 * band(x, half_, .4, w);
  // none on a road of one lane
  #ifdef THIN
  bool lined = vMark > .5 && vRibbon.x > ${(LANE_M.two / 2).toFixed(2)};
  #else
  bool lined = vMark > .5;
  #endif
  #ifdef LANES
  if (lined && vLane.y > .5) {
    // dashes, counted from the middle between two openings
    float along = dot(vWorld.xz, way) / ${LANE_M.period.toFixed(1)} + vLane.x;
  #else
  if (lined) {
    // dashes, along the ribbon's own direction
    float along = dot(mod(vWorld.xz + uOrigin, 128.), way) / 10.;
  #endif
    float long_ = max(length(vec2(dot(vec2(dx.x, dz.x), way), dot(vec2(dx.y, dz.y), way))) / 10., .01);
    float dash = mix(clamp((.26 - abs(fract(along) - .5)) / long_ + .5, 0., 1.), .52, smoothstep(.2, .6, long_));
    // a wide road is parted by a whole line and its lanes, of 3.25 m and more within its edges, by dashes, one in one direction and a narrow one
    // by dashes alone; asked of the ribbon itself, since what the pixels make of it wavers
    #ifdef THIN
    float wide = vRibbon.x;
    #else
    float wide = half_;
    #endif
    bool single = vMark < .9;
    float line = band(x, 0., .17, w) * (wide > 5.4 ? 1. : dash);
    if (single || wide > 5.4) {
      float lanes = single ? clamp(floor((2. * wide - 1.) / 3.25), 2., 6.) : 2. * clamp(floor((wide - .5) / 3.25), 1., 4.);
      float lane = 2. * half_ / lanes;
      float between = min(x, half_ - .5 * lane);
      float dashes = dash * band(abs(mod(between + (mod(lanes, 2.) < .5 ? .5 * lane : 0.), lane) - .5 * lane), 0., .15, w);
      line = single ? dashes : max(line, dashes);
    }
    tint = mix(tint, ${vec(214, 213, 207)}, .85 * line);
  }
  #ifdef HIGH
  // from far above a road is a pale thread, but no trail in the snow of a ridge
  tint = mix(tint, ${vec(214, 200, 164)}, .85 * smoothstep(5., 13., w) * (1. - smoothstep(uSnow - 680., uSnow - 280., vWorld.y)));
  #endif
  return tint;
}
#else
vec3 laid(vec3 tint, float grit) { return tint; }
#endif
`

const roadFragment = `
${common}
${surface}
uniform sampler2D uLots;
#ifdef HIGH
uniform float uSnow;
#endif
${marks}
void main() {
  vec2 p = vWorld.xz + uOrigin;
  // beside a street that lies higher or lower than the ground stands a wall of stone, in courses
  vec3 n = normalize(cross(dFdx(vWorld), dFdy(vWorld)));
  if (abs(n.y) < .3) {
    if (dot(n, cameraPosition - vWorld) < 0.) n = -n;
    vec2 q = vec2(dot(p, normalize(vec2(-n.z, n.x))), vWorld.y);
    float course = floor(q.y / .5);
    vec2 stone = vec2(q.x / 1.1 + .37 * course, q.y / .5);
    vec2 w = fwidth(stone);
    vec2 near = 1. - smoothstep(.25, .6, w);
    float each_ = mix(.5, textureLod(uNoise, (floor(stone) + .5) / 61., 0.).r, min(near.x, near.y));
    vec2 joint = smoothstep(vec2(.5) - vec2(.05, .1) - w, vec2(.5), abs(fract(stone) - .5)) * near;
    vec3 tint = mix(vTint, vec3(dot(vTint, vec3(.333))), .85) * (.62 + .3 * each_ + .1 * texture2D(uNoise, q / 9.).g) * (1. - .28 * max(joint.x, joint.y));
    // rough stone takes less of the sun's colour than a smooth front
    vec3 light = daylight(n, .6);
    light = mix(light, vec3(dot(light, vec3(.333))), .8) * 1.3 + .1;
    gl_FragColor = vec4(finish(tint * light), 1.);
    return;
  }
  #ifdef HIGH
  float wear = texture2D(uNoise, p / 64.).r;
  float grit = texture2D(uNoise, p / 9.).g;
  vec3 tint = laid(vTint * (.80 + .24 * wear + .14 * grit), grit);
  #else
  vec2 worn = materialAt(p / 16., 5.);
  float grit = worn.y;
  vec3 tint = laid(vTint * (.62 + .74 * worn.x), grit);
  #endif
  #if defined(MARKED) && !defined(HIGH)
  // a path thinner than two pixels takes on some of what it crosses: beside a road the
  // pavement, away from it, in a park, the lawn
  float thin = smoothstep(.45, 1.1, fwidth(vSide)) * step(vMark, .5);
  if (thin > 0.) {
    vec2 at = vWorld.xz * uSiteUv.xy + uSiteUv.zw;
    float town = broadly(at).x;
    float away = smoothstep(.85, 1., textureLod(uLots, at, 0.).b);
    tint = mix(tint, mix(${vec(160, 159, 154)}, ${vec(108, 118, 78)}, away), .62 * thin * mix(1., 1. - smoothstep(.16, .36, town), away));
  }
  #endif
  vec3 colour = tint * daylight(vec3(0., 1., 0.), 1.);
  gl_FragColor = vec4(finish(colour), 1.);
}
`

const waterFragment = `
${common}
${surface}
#ifdef FLOW
${FLOW_GLSL}
#endif
void main() {
  vec2 p = vWorld.xz + uOrigin;
  vec4 site = texture2D(uSite, vWorld.xz * uSiteUv.xy + uSiteUv.zw);
  site.a = broadly(vWorld.xz * uSiteUv.xy + uSiteUv.zw).y;
  float inner = site.r;
  // wind has less hold on a moat or a stream than on a wide river
  float open = smoothstep(.45, .97, site.a);
  #ifdef HIGH
  open = max(open, .34); // a mountain river runs fast
  #endif
  float broad = texture2D(uNoise, p / 1024.).r;
  vec3 view = normalize(cameraPosition - vWorld);
  #ifdef FLOW
  // moving water (?flow=): its waves in place of the still ones
  Flow flow = waterFlow(vWorld.xz);
  vec2 slope = flow.slope * mix(.6, 1., open) + (texture2D(uNoise, p / 420. + .5).ba - .502) * mix(.02, .10, open);
  #else
  // small waves drawn out towards the sun
  vec2 to = normalize(SUN.xz);
  vec4 ripple = texture2D(uNoise, vec2(dot(p, to) / 52., dot(p, vec2(-to.y, to.x)) / 19.));
  // the slopes average out with distance in the mipmaps, so far water does not sparkle
  vec2 slope = (texture2D(uNoise, p * vec2(1., .72) / 74.).ba - .502) * mix(.035, .105, open)
    + (ripple.ba - .502) * mix(.045, .095, open)
    + (texture2D(uNoise, p / 420. + .5).ba - .502) * mix(.02, .13, open);
  #ifdef HIGH
  slope += (texture2D(uNoise, p / 10.).ba - .502) * .20;
  #else
  // the finest ones, seen from close by alone
  slope += (texture2D(uNoise, p * vec2(1., .8) / 9.).ba - .502) * .055;
  #endif
  #endif
  #ifdef HIGH
  // a wide lake shows no bed, and from afar the river's small patterns would stand in rows:
  // waves of three sizes that lie askew and never meet again, in broad gusts
  float lake = smoothstep(.75, .97, site.a);
  vec2 askew = vec2(.819 * p.x - .574 * p.y, .574 * p.x + .819 * p.y), aslant = vec2(.454 * p.x + .891 * p.y, -.891 * p.x + .454 * p.y);
  vec4 gust = texture2D(uNoise, askew / 1373.);
  #ifndef FLOW
  vec2 wind = (texture2D(uNoise, askew * vec2(1., .55) / 97.).ba - .502) * .11 + (texture2D(uNoise, aslant * vec2(.6, 1.) / 41.).ba - .502) * .09
    + (texture2D(uNoise, aslant / 311.).ba - .502) * .10;
  slope = mix(slope, wind * (.35 + 1.3 * gust.r), lake);
  #endif
  #endif
  vec3 n = normalize(vec3(slope.x, 1., slope.y));
  float facing = clamp(dot(n, view), 0., 1.);
  // waves turn some of the surface to the eye even where one looks along it: it never is all sky
  #ifdef HIGH
  float fresnel = .06 + .80 * pow(1. - facing, 3.6);
  #else
  // and a moat between walls and trees shows those, not the sky
  float fresnel = .06 + mix(.32, .58, open) * pow(1. - facing, 3.6);
  #endif
  // a city's river is dark and hardly green, its margin a narrow, paler line along the wall or the bank
  float shore = 1. - smoothstep(.50, .80, inner);
  vec3 deep = mix(${vec(22, 52, 68)}, ${vec(32, 70, 82)}, broad);
  deep = mix(${vec(38, 68, 68)}, deep, smoothstep(.2, .7, site.a));
  vec3 body = mix(deep, ${vec(80, 106, 98)}, shore * .62);
  #ifdef HIGH
  // clear water over stones: pools and shallows, and a rim of gravel
  float close = 1. - smoothstep(5., 13., length(dFdx(vWorld.xz)));
  float bed = texture2D(uNoise, p / 61.).r;
  float stones = texture2D(uNoise, p / 7.).g;
  bed = mix(bed, .10 + .35 * gust.r, lake);
  stones = mix(stones, .5, lake * smoothstep(.56, .70, inner));
  float shallow = (1. - smoothstep(.55, .76, inner)) * .6 + bed * .5;
  body = mix(${vec(22, 74, 84)}, ${vec(102, 136, 118)}, smoothstep(.22, .92, shallow)) * (.78 + .44 * stones);
  #ifndef LINE
  float rim = (1. - smoothstep(.50, .62, inner + (stones - .5) * .10)) * close;
  body = mix(body, ${vec(158, 154, 144)} * (.6 + .7 * stones), rim * .85);
  #endif
  body = mix(${vec(58, 138, 168)}, body, .2 + .8 * close);
  body *= 1. + 2.2 * close * (slope.x * SUN.x + slope.y * SUN.z);
  #endif
  body *= .92 + 1.1 * (slope.x * SUN.x + slope.y * SUN.z);
  vec3 mirror = reflect(-view, n);
  vec3 sky = mix(${vec(206, 224, 234)}, ${vec(108, 160, 208)}, smoothstep(.05, .75, mirror.y));
  // the sun's road: a soft patch of light on the calm mean of the water, broken into short
  // sparkles that lie along the way to the sun and melt into it far off
  #ifdef FLOW
  // whole in the middle, broken by the waves at its edges only
  float road = pow(max(normalize(view + SUN).y, 0.), 42.);
  float lit = road * smoothstep(0., .45, road - .55 * flow.grain * (1. - road));
  vec3 colour = mix(body, sky, fresnel) + vec3(1., .88, .66) * lit * .24;
  colour = mix(colour, vec3(.80, .86, .88), flow.white);
  #else
  float glow = pow(max(dot(normalize(view + SUN), normalize(vec3(slope.x * .3, 1., slope.y * .3))), 0.), 42.);
  float spark = smoothstep(.40, 1., ripple.g);
  vec3 colour = mix(body, sky, fresnel) + vec3(1., .90, .70) * glow * (.15 + .24 * spark * open);
  #endif
  gl_FragColor = vec4(finish(colour), 1.);
}
`

// What the sun does not reach and what stands close to walls, multiplied over the flat
// layers in one pass over the ground. The product nearly holds in the screen's encoding.
const shadeFragment = `
${common}
${surface}
uniform sampler2D uCrowd;
uniform float farPixel;
${shadows}
void main() {
  vec4 site = texture2D(uSite, vWorld.xz * uSiteUv.xy + uSiteUv.zw);
  vec3 up = vec3(0., 1., 0.);
  float sun = sunAt(vWorld, up);
  #if defined(HIGH) && defined(RELIEF)
  // a slope the sun only grazes has little light to lose: no long dark lines behind trees
  vec3 n = normalize(texture2D(uRelief, vWorld.xz * uReliefUv.xy + uReliefUv.zw).xyz - 128.0 / 255.0);
  sun = mix(1., sun, smoothstep(.05, .45, dot(n, SUN)));
  #endif
  vec3 ray = vWorld - cameraPosition;
  float far = length(ray);
  // the shade between houses smaller than a pixel runs together into that of the quarter
  float calm = ${calmAt('far')};
  if (calm > 0.) {
    float built = smoothstep(0., 7., 127.5 * textureLod(uCrowd, vWorld.xz * uSiteUv.xy + uSiteUv.zw, 0.).r);
    sun = mix(sun, 1. - .62 * built, .5 * calm);
    site.g = mix(site.g, .62 * built, .9 * calm);
  }
  vec3 lit = mix(daylight(up, 0.) / daylight(up, 1.), vec3(1.), sun);
  // water shows the sky in the shade as well, but under a bridge there is little of it
  float wet = smoothstep(.60, .92, site.r);
  lit = mix(lit, vec3(1.), .24 * wet);
  // and it takes no shade of a wall that stands beside it
  site.g *= 1. - wet;
  lit *= 1. - vec3(.46, .42, .36) * smoothstep(.06, .92, site.g);
  // steeper than the encoding alone, by the slope of the tone curve in its middle
  gl_FragColor = vec4(mix(pow(lit, vec3(.53)), vec3(1.), hazeAt(ray / far, far)), 1.);
}
`

const solidFragment = `
${common}
${surface}
${shadows}
${marks}
void main() {
  vec3 n = normalize(cross(dFdx(vWorld), dFdy(vWorld)));
  if (dot(n, cameraPosition - vWorld) < 0.) n = -n;
  float grit = texture2D(uNoise, (vWorld.xz + uOrigin + vWorld.y) / 24.).g;
  vec3 tint = vTint * (.86 + .24 * grit);
  vec3 at = vWorld;
  if (n.y > .7) tint = laid(tint, grit);
  #ifdef MARKED
  // the sides of raised tracks are lit as the bed they stand in: a yard is one surface
  else if (vMark > 1.5 && vMark < 2.5) {
    n = vec3(0., 1., 0.);
    at.y += 2.;
    tint *= .94;
  }
  #endif
  float sun = dot(n, SUN) > 0. ? sunAt(at, n) : 0.;
  gl_FragColor = vec4(finish(tint * daylight(n, sun)), 1.);
}
`

const edgeFragment = `
${common}
${surface}
void main() {
  vec3 n = normalize(cross(dFdx(vWorld), dFdy(vWorld)));
  if (dot(n, cameraPosition - vWorld) < 0.) n = -n;
  // one plain cut through the ground, a little uneven in tone
  float along = dot(vWorld.xz + uOrigin, vec2(1., 1.));
  vec3 earth = mix(${vec(104, 97, 89)}, ${vec(118, 110, 101)}, texture2D(uNoise, vec2(along, vWorld.y) / 4096.).r);
  gl_FragColor = vec4(finish(earth * daylight(n, 1.)), 1.);
}
`

// the wall of a trench in the shade
const pitFragment = `
${common}
${surface}
void main() {
  float grit = texture2D(uNoise, (vWorld.xz + uOrigin) / 24.).g;
  gl_FragColor = vec4(finish(${vec(128, 126, 121)} * (.86 + .24 * grit) * daylight(vec3(0., 1., 0.), 0.)), 1.);
}
`

const buildingVertex = `
#include <common>
uniform vec2 uOrigin;
varying vec3 vWorld;
varying vec3 vTint;
varying vec4 vFacade; // walls: bays, floors, height over the foot, the wall's height; roofs: along, across, the roof's height
// the same all over a wall or a roof: taken from one corner, since a number that is a hair off in some
// pixels makes another pattern there
flat varying vec4 vKind;   // type (a quarter more with balconies), roof, hash, count of floors
flat varying vec2 vDuty;   // the glazed share of a bay and of a floor
// The tone of the quarter, how much of its mean light is taken, and how much of its roof's a wall takes
// that is seen from its edge
varying vec3 vMean;
#ifdef BLOCK_WALLS
flat varying uint vRoof; // the colour of the roof
flat varying float vBase; // how much of the wall at the foot has no windows, in metres
#endif
uniform float farPixel;
void main() {
  vWorld = position;
  vTint = pow(color.rgb, vec3(2.2));
  float code = floor(color.a * 255. + .5);
  float seed = floor(code / 16.);
  code -= seed * 16.;
  float roof = step(7.5, code);
  float type = code - 8. * roof;
  vec2 far = mod(facade, 2.);
  vec2 whole = (facade - far) / 20.; // the wall's length and height
  float jitter = seed / 15.;
  // width of a bay, height of a floor
  vec2 size = vec2(3.2, 3.3);
  vDuty = vec2(.56, .46);
  if (type < .5) { size = vec2(3.4 + jitter, 2.8); vDuty = vec2(.36, .40); }
  else if (type < 1.5) {
    // offices, or flats: balconies along the long sides, small windows on the short ones
    size = vec2(2.9 + jitter, 3.3);
    vDuty = vec2(.56 + .16 * jitter, .50);
    if (jitter > .5 && roof < .5) {
      if (whole.x > 13.) { size = vec2(6. + jitter, 3.); vDuty = vec2(.95, .56); type = 1.25; }
      else vDuty = vec2(.34, .44);
    }
  }
  else if (type < 2.5) { size = vec2(2.5 + .5 * jitter, 3.4); vDuty = vec2(.40, .54); }
  else if (type < 3.5) { size = vec2(1.5 + .6 * jitter, 3.9); vDuty = vec2(.90, .80); }
  else if (type < 4.5) { size = vec2(6., 5.); vDuty = vec2(.55, .22); }
  else if (type < 5.5) { size = vec2(4.5, 3.6); vDuty = vec2(.95, .46); }
  else vDuty = vec2(0.); // plain stone
  float floors = max(1., floor((whole.y - .5) / size.y));
  float base = 0.;
  #ifdef BLOCK_WALLS
  // on a slope the storeys hang from the roof; what is left under them of what it has added is a base
  vBase = base = clamp(whole.y - .25 - floors * size.y, 0., blockLift);
  #endif
  float bays = floor(whole.x / size.x + .35);
  float rise = far.y * whole.y;
  // a roof's height is in the high bits of its two shares
  vec2 high = floor(facade / 4096.);
  vFacade = roof > .5 ? vec4((facade - high * 4096.) / 4095., high.x + 16. * high.y, 0.) : vec4(far.x * bays, (rise - base - .25) / size.y, rise, whole.y);
  vKind = vec4(type, roof, jitter, floors);
  vec4 at = modelViewMatrix * vec4(position, 1.);
  gl_Position = projectionMatrix * at;
  // where a building is a few pixels wide its colour gives way to that of its quarter: one
  // calm tone for roofs and a lighter one for walls, towers less so
  float calm = smoothstep(.9, 4.2, length(at.xyz) / (500. * projectionMatrix[1][1]));
  calm *= roof > .5 ? .72 : .72 - .40 * smoothstep(30., 70., whole.y);
  vec2 q = position.xz + uOrigin;
  float quarter = sin(q.x / 290. + 1.7 * sin(q.y / 430.)) * sin(q.y / 350. + 1.3 * sin(q.x / 510. + 2.));
  vec3 mean = roof > .5 ? (type < .5 ? ${vec(100, 94, 90)} : ${vec(124, 121, 116)}) : ${vec(194, 182, 162)};
  mean *= 1. + quarter * vec3(.24, .16, .06);
  #ifdef HIGH
  calm = 0.;
  #endif
  if (type > 2.5 && type < 3.5) mean = vTint;
  vTint = mix(vTint, mean, calm);
  vMean = vec3(quarter, 0., 0.);
  #ifdef BLOCK_WALLS
  // a low wall of which less than a pixel shows, seen from over it, would be a row of dots
  vec3 sight = position - cameraPosition;
  float away = length(sight), long_ = max(length(blockAlong), 1e-3);
  sight /= away;
  vec3 way = blockAlong / long_;
  float side = sqrt(max(1. - dot(sight, way) * dot(sight, way), 1e-4));
  // in pixels: how wide the strip is that shows of it
  float shows = blockHigh * abs(sight.x * way.z - sight.z * way.x) / (side * away * farPixel);
  vRoof = blockRoof;
  vMean.z = (1. - smoothstep(.5, 1.6, shows)) * (1. - smoothstep(5., 9., away * farPixel)) * step(blockHigh * sqrt(1. - sight.y * sight.y), long_ * side);
  #endif
  // and where it is less than a pixel, its light to that of the city around
  vMean.y = ${CALM.toFixed(2)} * ${calmAt('gl_Position.w')} * (1. - .5 * smoothstep(30., 70., roof > .5 ? vFacade.z : whole.y));
}
`

const buildingFragment = `
${common}
${tiled}
uniform sampler2D uCrowd; // the mean height of the buildings around, half a metre a step
uniform vec4 uSiteUv;
uniform vec2 uOrigin;
varying vec3 vTint;
varying vec4 vFacade;
flat varying vec4 vKind;
flat varying vec2 vDuty;
varying vec3 vMean;
#ifdef BLOCK_WALLS
flat varying uint vRoof;
flat varying float vBase;
#endif
${shadows}
${filters}
// the share of a pixel of size w that lies in the box of half size h around c
float boxed(vec2 x, vec2 c, vec2 h, vec2 w) {
  vec2 s = clamp((min(x + .5 * w, c + h) - max(x - .5 * w, c - h)) / w, 0., 1.);
  return s.x * s.y;
}
// What stands on a flat roof, painted: the shade it casts and its own light top. x is in
// metres from a corner of the building's box, \`size\` that box, \`away\` where shade falls.
vec3 plant(vec3 tint, vec2 x, vec2 size, vec2 w, vec2 away, float own, float metres) {
  float small_ = min(size.x, size.y);
  // the machine room of a larger building, with louvres
  if (small_ > 17. && own > .2) {
    vec2 h = size * vec2(.13 + .10 * own, .17 + .05 * fract(own * 7.));
    vec2 c = size * vec2(.36 + .28 * fract(own * 3.7), .5);
    tint *= 1. - .30 * boxed(x, c + away * 1.6, h, w);
    float top = boxed(x, c, h, w);
    float louvre = panes(x.x / 1.6, w.x / 1.6, .5);
    tint = mix(tint, vTint * mix(1.13, .97 + .16 * louvre, boxed(x, c, h - 1.2, w)), top);
  }
  // hatches, ducts and skylights: now and then one, on a wide grid
  float seen = 1. - smoothstep(.55, 1.5, metres);
  if (seen > 0. && small_ > 8.) {
    vec2 cell = floor(x / 6.);
    vec3 q = fract(vec3(cell + 7., own * 31.) * vec3(.1031, .1130, .0973));
    q += dot(q, q.yzx + 33.33);
    vec3 r = fract((q.xxy + q.yzz) * q.zyx);
    vec2 h = vec2(.45 + 1.1 * r.y, .45 + .7 * r.z);
    vec2 c = cell * 6. + 3. + (vec2(r.z, r.y) - .5) * 2.4;
    float room = step(.24, 1. - r.x) < .5 ? 1. : 0.;
    room *= step(2.2, min(c.x, c.y)) * step(max(c.x - size.x, c.y - size.y), -2.2) * seen;
    tint *= 1. - .30 * room * boxed(x, c + away * .55, h, w);
    tint = mix(tint, vTint * (r.y > .5 ? 1.20 : .74), room * .85 * boxed(x, c, h, w));
  }
  return tint;
}
void main() {
  vec3 ray = normalize(vWorld - cameraPosition);
  float type = floor(vKind.x + .5);
  vec3 colour;
  float crowd = 127.5 * texture2D(uCrowd, vWorld.xz * uSiteUv.xy + uSiteUv.zw).r;
  if (vKind.y > .5) {
    // a roof: vFacade holds metres along and across the building, and its sides
    vec3 n = vec3(0., 1., 0.);
    // how the two shares grow over the ground gives the building's own axes and its size
    vec2 gx = dFdx(vWorld.xz); vec2 gy = dFdy(vWorld.xz);
    float det = gx.x * gy.y - gx.y * gy.x;
    det = abs(det) < 1e-9 ? 1e-9 : det;
    vec4 grow = vec4(dFdx(vFacade.xy), dFdy(vFacade.xy));
    vec2 along = vec2(grow.x * gy.y - grow.z * gx.y, grow.z * gx.x - grow.x * gy.x) / det;
    vec2 across = vec2(grow.y * gy.y - grow.w * gx.y, grow.w * gx.x - grow.y * gy.x) / det;
    vec2 size = 1. / max(vec2(length(along), length(across)), vec2(1e-5));
    vec2 x = vFacade.xy * size;
    vec2 w = max(fwidth(vFacade.xy), vec2(1e-6));
    float metres = max(length(gx), length(gy));
    // tiles or sheet on houses, sheet on halls, strips or gravel on flat roofs
    float layer = type < .5 ? (vKind.z > .25 ? 3. : 2.) : type > 3.5 && type < 4.5 ? 2. : fract(vKind.z * 5.7) < .55 ? 0. : 1.;
    vec3 tint = vTint * (.48 + 1. * materialAt(x / (layer == 3. ? 8. : 16.) + vKind.z * 3., layer).x);
    if (type < .5) {
      // the two sides of a small house's roof, told apart as a pitched one's would be
      float ridge = max(w.y, .012);
      vec2 down = across * (smoothstep(.5 - ridge, .5 + ridge, vFacade.y) - .5) * size.y;
      // of a roof a few pixels wide the sides would be a stripe each, that comes and goes
      down *= 1. - smoothstep(.14, .5, w.y);
      n = normalize(vec3(.95 * down.x, 1., .95 * down.y));
    } else {
      // laid in a few sections, each of its own faint tone
      float parts = 2. + floor(vKind.z * 4.9);
      float at = vFacade.x * parts;
      float part = floor(at);
      float tone = fract((part + 1.) * .618 + vKind.z * 7.);
      float next = fract((part + 2.) * .618 + vKind.z * 7.);
      tint *= .955 + .09 * mix(tone, next, clamp((fract(at) - 1.) / max(w.x * parts, 1e-6) + 1., 0., 1.));
      vec2 pixel = max(w * size, vec2(.02));
      if (layer == 2.) {
        // rows of roof lights on both sides of a hall's ridge
        float lights = panes(x.x / 9., pixel.x / 9., .14) * (boxed(vec2(vFacade.y), vec2(.29), vec2(.11), w.yy) + boxed(vec2(vFacade.y), vec2(.71), vec2(.11), w.yy));
        tint = mix(tint, vec3(.52,.58,.62), .5 * lights * step(16., size.x) * (1. - smoothstep(1.5, 4., metres)));
      } else if (metres < 4.) {
        vec2 away = -vec2(dot(SUN.xz, along * size.x), dot(SUN.xz, across * size.y));
        tint = mix(tint, plant(tint, x, size, pixel, away, vKind.z, metres), 1. - smoothstep(2., 4., metres));
      }
      // the parapet: a light edge and the shade behind it, close by
      vec2 rim = min(vFacade.xy, 1. - vFacade.xy) / w;
      float edge = min(rim.x, rim.y);
      float close = (1. - smoothstep(.4, 1.8, metres)) * (1. - smoothstep(.07, .22, max(w.x, w.y)));
      float wide = max(.6 / metres, 1.);
      tint *= 1. - .22 * close * (1. - smoothstep(1.8 * wide, 3.4 * wide, edge));
      tint = mix(tint, vTint * 1.28, .8 * close * (1. - smoothstep(wide - .5, wide + .5, edge)));
    }
    colour = tint * daylight(n, sunAt(vWorld, vec3(0., 1., 0.)));
    // a roof among higher buildings sees less of the sky
    colour *= 1. - .40 * smoothstep(0., 1.4, (crowd - .8 * vFacade.z) / (.6 * vFacade.z + 6.));
  } else {
    vec3 n = normalize(cross(dFdx(vWorld), dFdy(vWorld)));
    if (dot(n, ray) > 0.) n = -n;
    float sun = dot(n, SUN) > 0. ? sunAt(vWorld, n) : 0.;
    vec2 w = max(fwidth(vFacade.xy), vec2(.001));
    float row = vFacade.y;
    float inside = step(row, vKind.w) * step(0., row);
    // the panes melt into their mean, slowly, before they are as small as a pixel
    vec2 clear = 1. - smoothstep(vec2(.06), vec2(.95), w);
    // the ground floor of a larger building is shops and doors: taller, wider panes, two bays
    // to one, under a plain band
    float shop = step(2.5, vKind.w) * step(.5, type) * (1. - step(3.5, type) * step(type, 4.5)) * step(type, 5.5);
    float street = shop * clamp((1. - row) / w.y + .5, 0., 1.) * step(0., row);
    vec2 upper = vec2(mix(vDuty.x, panes(vFacade.x, w.x, vDuty.x), clear.x), mix(vDuty.y, panes(row, w.y, vDuty.y), clear.y));
    float glazed = mix(upper.x * upper.y, .88 * panes(.5 * vFacade.x, .5 * w.x, .90) * panes(row + .08, w.y, .74), street) * inside;
    vec3 light = daylight(n, sun);
    vec3 wall = vTint;
    // every window a little its own: a blind, a dark room, one that catches the sky
    vec2 cell = floor(vec2(vFacade.x, row));
    vec3 q = fract(vec3(cell + 11., dot(cell, vec2(.37, .73)) + 41. * vKind.z) * vec3(.1031, .1130, .0973));
    q += dot(q, q.yzx + 33.33);
    float own = mix(.5, fract((q.x + q.y) * q.z), clear.x * clear.y * (1. - street) * (type > 4.5 ? .45 : 1.));
    // a pane mirrors the houses across the street, and the sky above their roofs or where it
    // is seen from the side
    float graze = pow(1. - abs(dot(ray, n)), 3.);
    float sky = clamp(.08 + .52 * smoothstep(.6 * crowd, 2.6 * crowd + 40., vFacade.z) + .8 * graze + .24 * (own - .5), 0., 1.);
    vec3 pane;
    if (type > 2.5 && type < 3.5) {
      // a glass wall has the tone of its glass, lighter where it mirrors the sky
      pane = vTint * (.34 + 1.05 * sky) * (.46 + .44 * light) + vec3(.02,.035,.05) * (.4 + 1.6 * sky);
      wall = vTint * .62;
    } else {
      pane = mix(vec3(.028,.036,.046), vec3(.26,.37,.50), sky) * (.60 + .40 * dot(light, vec3(.333)));
      pane = mix(pane, wall * light * .62, .16 + .50 * smoothstep(.74, .80, own) * clear.x * clear.y);
      // on a balcony the wall lies back in the shade, over a light parapet
      float balcony = step(.1, vKind.x - type) * (1. - street);
      pane = mix(pane, .55 * pane + .22 * wall * light, balcony);
      wall *= 1. + .10 * balcony;
    }
    // the sun stands above: the head of a window throws its shade on the pane
    float head = .5 + .5 * vDuty.y;
    float shade = clamp((min(fract(row) + .5 * w.y, head) - max(fract(row) - .5 * w.y, head - .13)) / w.y, 0., 1.);
    pane *= 1. - .45 * shade * clear.y * (.4 + .6 * sun) * (1. - street);
    // shops and lobbies: dark glass with some light behind it
    pane = mix(pane, vec3(.080,.070,.058) + .30 * pane, .75 * street);
    colour = mix(wall * light, pane, glazed);
    float metres = max(fwidth(vFacade.z), .01);
    #ifdef BLOCK_WALLS
    // the base, of plain stone
    if (vBase > 0.) {
      vec3 stone = mix(vTint * .8, vec3(.30, .28, .25), .7) * (.7 + .6 * materialAt(vec2(vFacade.x * 3., vFacade.z) / 8., 1.).x);
      colour = mix(colour, stone * light, clamp((vBase - vFacade.z) / metres + .5, 0., 1.));
    }
    #endif
    // the top floor of a tower stands behind louvres
    colour *= 1. - .30 * step(8.5, vKind.w) * inside * clamp((row - vKind.w + 1.1) / w.y + .5, 0., 1.);
    // the band over the ground floor
    colour *= 1. + .22 * shop * clamp((min(row + .5 * w.y, 1.14) - max(row - .5 * w.y, .88)) / w.y, 0., 1.);
    // the coping, a light line along the top of the wall
    float coping = clamp((vFacade.z - vFacade.w + .9) / metres + .5, 0., 1.) * (1. - smoothstep(.5, 1.6, metres));
    colour = mix(colour, vTint * 1.12 * light, .7 * coping);
    // less light reaches the foot of a wall, the less the higher and closer the city around
    colour *= 1. - .56 * crowd / (crowd + 7.) * pow(clamp(1. - vFacade.z / (1.7 * crowd + 4.), 0., 1.), 1.5);
    colour *= mix(.80, 1., smoothstep(-.5, 3., vFacade.z));
    #ifdef BLOCK_WALLS
    if (vMean.z > 0.) colour = mix(colour, pow(vec3(uvec3(vRoof, vRoof >> 8, vRoof >> 16) & 255u) / 255., vec3(2.2)) * daylight(vec3(0., 1., 0.), sunOnce(vWorld + vec3(0., uTexel.x, 0.) + SUN * .6)), vMean.z);
    #endif
  }
  if (vMean.y > 0.) colour = mix(colour, ${vec(136, 130, 121)} * (1. + vMean.x * vec3(.24, .16, .06)), vMean.y);
  gl_FragColor = vec4(finish(colour), 1.);
}
`

const skyVertex = `
varying vec3 vRay;
varying vec3 vWorld;
void main() {
  vWorld = vec3(0.);
  vRay = transpose(mat3(viewMatrix)) * vec3(position.x / projectionMatrix[0][0], position.y / projectionMatrix[1][1], -1.);
  gl_Position = vec4(position.xy, 1., 1.);
}
`
const skyFragment = `
varying vec3 vRay;
${common}
void main() {
  // half a step of noise, so that the slow gradient shows no bands
  float grain = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715)))) - .5;
  gl_FragColor = vec4(skyColour(normalize(vRay)) + grain / 255., 1.);
}
`

// ------------------------------------------------------------------ the look

const DEFINES = {
  ground: {}, land: { LAND: 1, MARKED: 1 }, meadow: { MEADOW: 1 }, forest: { CANOPY: 1 }
}

/** The uniforms every material of the look shares, and the materials themselves. */
// how wide the edge of the woods is, in cells of the site raster: the radius of its blur
export const WOODS_BLUR = 26

export class NaturalLook {
  /**
   * `ready`: pixels made beforehand, each made here where it is missing: `noise` and `canopy`
   * of noisePixels() and canopyPixels(), `material` the layers of materialPixels() for the map
   * at hand, `leaves` [boughPixels(), sprayPixels()]; `light`: its pictures of trees are small.
   */
  constructor (renderer = null, ready = {}) {
    this.renderer = renderer
    this.ready = ready
    this.noise = texture(ready.noise ?? noisePixels(), 256)
    this.canopy = texture(ready.canopy ?? canopyPixels())
    this.haze = { value: new THREE.Vector4(1e9, 2e9, 0, 0.6) }
    this.texel = { value: new THREE.Vector3(1, 1, 1 / 4096) }
    // how far forest trees are drawn, set by natural-trees.js
    this.reach = { value: 0 }
    // the height where snow begins: that of the area, or one set by hand (?snow=)
    this.snow = { value: LOWEST_M }
    this.climb = { value: 0 }
    this.maxAnisotropy = renderer ? Math.min(4, renderer.capabilities.getMaxAnisotropy()) : 1
    this.noise.anisotropy = this.canopy.anisotropy = this.maxAnisotropy
  }

  /** The tiled materials of mountain ground or of a city, made when first needed. */
  materials (high) {
    const held = this.tiled ??= {}
    if (held[high]) return held[high]
    const { material } = this.ready
    const { pixels, count, size = SIZE } = material?.high === high ? material : laidTogether(materialPixels(high ? MOUNTAIN : CITY), high)
    const map = held[high] = layeredTexture(pixels, size, count)
    map.anisotropy = this.maxAnisotropy
    return map
  }

  /** The snow line: `metres`, or by itself from the terrain's heights. The area's own line is
   * that of the terrain loaded first, so that it does not jump when a tile window moves. */
  snowLine (heights, metres = null) {
    this.line ??= autoSnowLine(heights)
    this.climb.value = this.line - LOWEST_M
    this.snow.value = metres ?? this.line
  }

  /** The edge of the woods is soft and broken: how far inside a place lies, as a texture for
   * the ground and as `woods.inside` for the trees, kept where it is there already
   * (raster.blur(wood, WOODS_BLUR)). Only where the line climbs: there bare ground lies beside a
   * forest's outline, elsewhere grass. */
  softWoods (site, woods) {
    const { raster } = woods
    woods.inside ??= raster.blur(woods.wood, WOODS_BLUR)
    const map = new THREE.DataTexture(woods.inside, raster.w, raster.h, THREE.RedFormat)
    map.magFilter = map.minFilter = THREE.LinearFilter
    map.unpackAlignment = 1
    map.needsUpdate = true
    site.maps.push(map)
    site.woods = { uWood: { value: map } }
  }

  /** Where loose rock lies on mountain ground (natural.js `loosePixels`), on the grid of the relief. */
  looseRock (site, { pixels, w, h }) {
    const map = new THREE.DataTexture(pixels, w, h, THREE.RedFormat)
    map.magFilter = map.minFilter = THREE.LinearFilter
    map.unpackAlignment = 1
    map.needsUpdate = true
    site.maps.push(map)
    site.loose = { uLoose: { value: map } }
  }

  /** What belongs to one loaded map: its extent, origin, site raster and relief. */
  site (extent, offset, site, grid, high) {
    const { raster, data, crowd, broad } = site
    // pictures the card drew (card-pictures.js `sitePictures`)
    const maps = [data, crowd, broad]
    const w = raster.w * raster.cell
    const h = raster.h * raster.cell
    const [west, south, east, north] = extent
    // patterns repeat over 1024 m or a whole part of it, so the origin counts modulo that
    const wrap = v => ((v % 8192) + 8192) % 8192
    return {
      look: this,
      sun: SUN,
      high,
      grid,
      maps,
      uniforms: {
        uHaze: this.haze,
        uTexel: this.texel,
        farPixel: PIXEL,
        uReach: this.reach,
        uSnow: this.snow,
        uClimb: this.climb,
        uNoise: { value: this.noise },
        uCanopy: { value: this.canopy },
        uSite: { value: data.texture },
        uLots: { value: data.texture }, // in its last two numbers
        uCrowd: { value: crowd.texture },
        uBroad: { value: broad.texture },
        // from the site's place to the cells of it, the middle of the first at 0
        uWide: { value: new THREE.Vector4(raster.w * raster.cell / broad.grid.cell, raster.h * raster.cell / broad.grid.cell, (raster.x0 - broad.grid.x0) / broad.grid.cell - .5, (raster.y0 - broad.grid.y0) / broad.grid.cell - .5) },
        uSiteUv: { value: new THREE.Vector4(1 / w, -1 / h, -raster.x0 / w, -raster.y0 / h) },
        uOrigin: { value: new THREE.Vector2(wrap(offset[0]), wrap(-offset[1])) },
        uGlade: { value: gladeUniforms(offset).cells },
        uGladeRest: { value: new THREE.Vector4(...gladeUniforms(offset).rest) },
        uAir: { value: high ? AIR : 0 },
        uExtent: { value: new THREE.Vector4(west, -north, east, -south) },
        uMaterial: { value: this.materials(high) },
        ...(grid ? { uRelief: grid.texture, uReliefUv: grid.uv } : {})
      }
    }
  }

  make (site, name, options) {
    const { lights = false, uniforms = {}, ...rest } = options
    const material = new THREE.ShaderMaterial({
      uniforms: { ...(lights ? THREE.UniformsUtils.clone(THREE.UniformsLib.lights) : {}), ...site.uniforms, ...uniforms },
      lights,
      ...rest
    })
    material.userData.effect = `natural-${name}`
    return material
  }

  /** A flat layer: ground, land, meadow or forest, lit by the relief. */
  flat (site, kind, options = {}) {
    const defines = { ...DEFINES[kind] }
    if (site.grid) defines.RELIEF = 1
    if (site.high) defines.HIGH = 1
    // blended without being sorted among what is transparent: roads and water lie over it
    const soft = kind === 'forest' && site.woods
    if (soft) defines.SOFT = 1
    if (site.loose) defines.LOOSE = 1
    return this.make(site, kind, {
      uniforms: { ...site.loose, ...(soft && site.woods) },
      ...(soft && { blending: THREE.CustomBlending }),
      vertexShader: flatVertex, fragmentShader: groundFragment, defines, vertexColors: kind === 'land', depthWrite: false, side: THREE.DoubleSide, ...options
    })
  }

  /** Roads and what is laid flat; `marked`: ribbons of segments.js, with lines and rails. */
  road (site, pulled = false, marked = false, options = {}) {
    return this.make(site, 'road', {
      vertexShader: flatVertex, fragmentShader: roadFragment, defines: { ...(pulled ? { PULLED: 1 } : {}), ...(marked ? { MARKED: 1, LANES: 1 } : {}), ...(site.high ? { HIGH: 1 } : {}) }, vertexColors: true, depthWrite: false, side: THREE.DoubleSide, ...options
    })
  }

  /** Water; `line`: streams drawn as ribbons, too narrow for a rim of gravel. */
  water (site, line = false) {
    return this.make(site, 'water', { vertexShader: flatVertex, fragmentShader: waterFragment, defines: { ...(site.high ? { HIGH: 1 } : {}), ...(line ? { LINE: 1 } : {}), ...(site.flow ? { FLOW: site.flow, ...(line ? { FLOW_LINE: 1 } : {}) } : {}) }, uniforms: site.waterUniforms, depthWrite: false, side: THREE.DoubleSide })
  }

  /** What stands and is no building: decks, walls, towers, piers. */
  solid (site, marked = false) {
    const material = this.make(site, 'solid', { vertexShader: flatVertex, fragmentShader: solidFragment, defines: marked ? { MARKED: 1 } : {}, vertexColors: true, side: THREE.DoubleSide, lights: true })
    material.userData.solid = true
    return material
  }

  /** What shows through an opening in the ground that is not covered by its trench. */
  pit (site) {
    return this.make(site, 'pit', { vertexShader: flatVertex, fragmentShader: pitFragment, depthWrite: false, side: THREE.DoubleSide })
  }

  /** The cut sides of the ground (natural.js `naturalEdge`). */
  edge (site) {
    return this.make(site, 'edge', { vertexShader: flatVertex, fragmentShader: edgeFragment, side: THREE.DoubleSide })
  }

  building (site) {
    const material = this.make(site, 'building', { vertexShader: buildingVertex, fragmentShader: buildingFragment, defines: site.high ? { HIGH: 1 } : {}, vertexColors: true, side: THREE.DoubleSide, lights: true })
    material.userData.solid = true
    return material
  }

  shade (site) {
    return this.make(site, 'shade', {
      vertexShader: flatVertex,
      fragmentShader: shadeFragment,
      defines: { ...(site.grid ? { RELIEF: 1 } : {}), ...(site.high ? { HIGH: 1 } : {}) },
      lights: true,
      depthWrite: false,
      transparent: true,
      blending: THREE.CustomBlending,
      blendSrc: THREE.ZeroFactor,
      blendDst: THREE.SrcColorFactor,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
      stencilWrite: true,
      stencilWriteMask: 0,
      stencilRef: 1,
      stencilFunc: THREE.NotEqualStencilFunc
    })
  }

  /** A triangle over the whole picture behind everything, coloured by direction. */
  sky () {
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3))
    const mesh = new THREE.Mesh(geometry, new THREE.ShaderMaterial({
      uniforms: { uHaze: this.haze, uAir: { value: 0 }, uExtent: { value: new THREE.Vector4() } }, vertexShader: skyVertex, fragmentShader: skyFragment, depthTest: false, depthWrite: false
    }))
    mesh.frustumCulled = false
    mesh.renderOrder = -1000
    return mesh
  }
}

export { common as COMMON_GLSL, shadows as SHADOWS_GLSL }

// ------------------------------------------------------------------ light

/** How the sky lies for a camera: the sines [low, high] between which it goes from pale to blue. */
export function skyOf (distance, pitchSine, halfView = Math.PI / 8) {
  const top = Math.sin(Math.min(Math.PI / 2, Math.asin(pitchSine) + halfView))
  // over a city the air is pale at the picture's top; a whole map lies against a full sky
  const whole = THREE.MathUtils.smoothstep(distance, 5000, 13000)
  const low = Math.min(0, top - (0.10 + 0.34 * whole))
  return [low, low + 0.74]
}

const step2 = v => 2 ** (Math.ceil(4 * Math.log2(v)) / 4)
const [NEAR, FAR] = [{ least: 120, share: 0.52 }, { least: 1200, share: 1.5 }]

/**
 * The shadow maps for a camera at `eye` looking at `target`: the near one covers the
 * foreground up to and past the target, the far one the picture as far as shadows can be
 * told apart. Ranges go by steps, so that small moves keep the maps.
 */
export function cascades (target, eye) {
  const dx = eye.x - target.x
  const dz = eye.z - target.z
  const distance = Math.hypot(dx, dz, eye.y - target.y)
  const [near, far] = [NEAR, FAR].map(({ least, share }) => step2(Math.max(least, share * distance)))
  return [
    { range: far, x: target.x - 0.3 * dx, z: target.z - 0.3 * dz },
    { range: near, x: target.x + 0.22 * dx, z: target.z + 0.22 * dz }
  ]
}

// How many of its texels a point is moved off its face, so that the face throws no shadow on itself.
// What is lower than that throws none.
const OFF = 1.4
/**
 * By how many metres points are moved off their faces for the two maps, [far, near], for a camera
 * `distance` from its target: no less than the texels ask for, but without a step where the ranges
 * have one, and gently up to those of the map of `whole` metres that is taken from afar, lest the
 * shadows of all low houses come or go in one frame.
 */
export function offFaces (distance, whole, size) {
  return [FAR, NEAR].map(({ least, share }) => {
    let range = 2 ** 0.25 * Math.max(least, share * distance)
    if (whole) {
      // from here on the whole map is taken (`atMost`)
      const from = 2 ** ((Math.ceil(4 * Math.log2(WHOLE * whole) - 1e-9) - 1) / 4) / share
      const t = THREE.MathUtils.smoothstep(distance, 0.6 * from, from)
      range = Math.min(range, whole) * (1 - t) + whole * t
    }
    return OFF * 2 * range / size
  })
}

/** The light of the natural look, in place of CityLighting: two shadow maps, the haze. */
export class NaturalLighting {
  constructor (scene, renderer, look, shadowSize = 4096) {
    this.renderer = renderer
    this.look = look
    scene.background = new THREE.Color(0xdee9ee)
    this.sky = look.sky()
    scene.add(this.sky)
    const size = Math.min(shadowSize, renderer.capabilities.maxTextureSize)
    look.texel.value.z = 1 / size
    this.suns = [0, 1].map(() => {
      const sun = new THREE.DirectionalLight(0xffffff, 1)
      sun.shadow.mapSize.set(size, size)
      sun.shadow.autoUpdate = false
      scene.add(sun, sun.target)
      return sun
    })
    this.sun = this.suns[0]
    this.size = size
    this.receivers = []
    this.held = [null, null]
    this.updates = 0
  }

  /** Shadow maps of a few texels, for a map that is only tried out; `small` false: the real ones. */
  tryOut (small) {
    const size = small ? TRIAL : this.size
    for (const sun of this.suns) sun.shadow.mapSize.set(size, size)
  }

  attach (map, enabled) {
    this.detach()
    this.whole = wholeOf(map)
    const material = this.look.shade(map.site)
    for (const surface of map.grounds) {
      const receiver = new THREE.Mesh(surface.geometry, material)
      receiver.receiveShadow = true
      receiver.renderOrder = 500
      receiver.userData.unselected = true
      receiver.userData.of = surface
      this.receivers.push(receiver)
      map.group.add(receiver)
    }
    if (!enabled || !map.solids.length) return
    this.solids = map.solids
    for (const mesh of this.solids) mesh.castShadow = mesh.receiveShadow = true
    for (const sun of this.suns) {
      sun.castShadow = true
    }
    Object.assign(this.renderer.shadowMap, { enabled: true, type: THREE.PCFShadowMap, autoUpdate: false })
    this.invalidate()
  }

  detach () {
    for (const receiver of this.receivers) receiver.removeFromParent()
    if (this.receivers.length) {
      // the last one stays until there is another: with it its shader does, for the next map and the next return
      this.lastShade?.dispose()
      this.lastShade = this.receivers[0].material
    }
    this.receivers.length = 0
    if (!this.sun.castShadow) return
    for (const mesh of this.solids) mesh.castShadow = mesh.receiveShadow = false
    this.solids = null
    this.share(false)
    for (const sun of this.suns) {
      sun.castShadow = false
      giveMap(this.renderer, sun.shadow)
    }
    this.renderer.shadowMap.enabled = false
    this.renderer.shadowMap.needsUpdate = false
  }

  invalidate () { this.held = [null, null] }

  // Seen from afar both maps would be the whole map, the same to the last texel: then there is one, and
  // the second is made when the camera first comes near. It stays from then on.
  share (one) {
    if (one === Boolean(this.shared)) return
    const { shadow } = this.suns[1]
    if (one) this.shared = { own: shadow.map }
    else {
      shadow.map = this.shared.own
      this.shared = null
    }
    this.held[1] = null
  }

  /** Takes the renderer back when this scene is shown again after another used it: its shadow
   * settings, and a refresh of the maps that still wait for one. The maps drawn stay. */
  resume () {
    const enabled = this.sun.castShadow
    Object.assign(this.renderer.shadowMap, {
      enabled,
      ...(enabled && { type: THREE.PCFShadowMap, autoUpdate: false }),
      needsUpdate: enabled && this.suns.some(sun => sun.shadow.needsUpdate)
    })
  }

  // the volume to draw for a refresh: of the widest map that is refreshed
  refreshFrustum () {
    if (!this.sun.castShadow || !this.renderer.shadowMap.needsUpdate) return null
    const sun = this.suns.find(s => s.shadow.needsUpdate)
    if (!sun) return null
    sun.target.updateMatrixWorld()
    sun.updateMatrixWorld()
    sun.shadow.updateMatrices(sun)
    return volumeOf(sun)
  }

  /** How far one sees: { near, far } of `fogOf` (fog.js). */
  setFog ({ near, far }) {
    Object.assign(this.look.haze.value, { x: near, y: far })
  }

  update (target, distance, visible = true, camera = null) {
    const eye = camera ? camera.position : target
    const half = camera ? camera.fov * Math.PI / 360 : Math.PI / 8
    const { value: haze } = this.look.haze
    haze.set(haze.x, haze.y, ...skyOf(distance, (target.y - eye.y) / Math.max(distance, 1e-6), half))
    this.sky.visible = visible
    if (!visible || !this.sun.castShadow) return
    const wants = cascades(target, eye).map(want => atMost(want, this.whole))
    const [far, near] = this.suns
    this.share(wants[0] === wants[1])
    takeMap(this.renderer, far.shadow)
    if (this.shared) near.shadow.map = far.shadow.map
    else takeMap(this.renderer, near.shadow)
    // one map a frame: each takes what lies in its own volume; the other waits for the next frame
    const waits = this.held[0] !== null && this.held[1] !== null
    let drawn = 0
    this.due = false
    wants.forEach((want, k) => {
      if (k && this.shared) return
      const held = this.held[k]
      if (held && held.range === want.range && Math.abs(held.y - target.y) < want.range / 4 &&
          Math.hypot(held.x - want.x, held.z - want.z) < want.range / 5) return
      if (drawn++ && waits) {
        this.due = true
        return
      }
      this.held[k] = { ...want, y: target.y }
      const { range } = want
      const sun = this.suns[k]
      // far enough toward the sun that a tower beside the map still casts into it
      const away = Math.max(2 * range, 1500)
      toTexels(sun.target.position.set(want.x, target.y, want.z), SUN, 2 * range / this.size)
      sun.position.copy(sun.target.position).addScaledVector(SUN, away)
      Object.assign(sun.shadow.camera, { left: -range, right: range, top: range, bottom: -range, near: 1, far: 2 * away })
      sun.shadow.camera.updateProjectionMatrix()
      sun.shadow.needsUpdate = true
      this.renderer.shadowMap.needsUpdate = true
      this.updates++
    })
    if (this.shared && this.held[1] !== this.held[0]) {
      this.held[1] = this.held[0]
      near.position.copy(far.position)
      near.target.position.copy(far.target.position)
      const { left, right, top, bottom, near: first, far: last } = far.shadow.camera
      Object.assign(near.shadow.camera, { left, right, top, bottom, near: first, far: last })
      near.shadow.camera.updateProjectionMatrix()
      near.target.updateMatrixWorld()
      near.updateMatrixWorld()
      near.shadow.updateMatrices(near)
      near.shadow.needsUpdate = false
    }
    offFaces(distance, this.whole?.range, this.size).forEach((metres, k) => {
      this.look.texel.value.setComponent(k, Math.max(metres, OFF * 2 * this.held[k].range / this.size))
    })
  }
}
