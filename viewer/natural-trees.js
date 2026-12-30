// The trees of the "natural" look (?style=natural): forest trees set out on the viewer's own
// grid, cell by cell, only around the camera, and the mapped trees of the `trees` layer.
// Close cells are drawn as models whose foliage is cut out of a texture, far ones as one
// upright picture each, taken once from those models from several heights of view; beyond the
// reach the ground's crown texture stands in for them. A tree's place, height and tone come
// from integer hashes of its grid cell, so a forest is the same every time it is built.
import * as THREE from './vendor/three/three.module.js'
import { freeWhenSent } from './free.js'
import { mix32 } from './green.js'
import { CELL_M, gladeAt, patch } from './natural.js'
import { COMMON_GLSL, SHADOWS_GLSL } from './natural-materials.js'
import { boughPixels, hash01, sprayPixels } from './natural-textures.js'
import { farthest } from './detail.js'

export { CELL_M }
export const SPACING_M = 7.6
// Trees nearer than this are models, farther ones pictures. Over the metres before it both stand
// there: first the picture comes, behind the model, then the model goes.
const FULL_M = 200
const CROSS_M = 50
// How far the middle of a picture bulges toward the eye, of half its width, so that where two crowns
// grow into one another each keeps its side, as round ones do.
const BULGE = 0.35
// how many trees of a shape are drawn at most: as models, and as pictures
const CAPACITY = [24000, 220000]
const LEAST = 64
const EDGE_M = 11 // so near its rim a wood is thinner

/** Which shapes the trees of a square are drawn in whose nearest and farthest places are so many metres
 * from the eye: models (0), pictures (1), or both while some change from one to the other. */
export const shapesAt = (nearest, last) => SHAPES[Number(nearest < FULL_M) + 2 * Number(last > FULL_M - CROSS_M)]
const SHAPES = [[], [0], [1], [0, 1]]
/** How much of a tree so far away is the model and how much the picture: { model, picture }, 0 to 1; one
 * of the two is always whole. */
export const sharesAt = far => ({ model: 1 - smooth(FULL_M - CROSS_M / 2, FULL_M, far), picture: smooth(FULL_M - CROSS_M, FULL_M - CROSS_M / 2, far) })
/** How far the place (x, y) of a picture, from -1 to 1 across it and up it, is moved toward the eye, in
 * halves of its width: a low pyramid of four faces. */
export const bulgeAt = (x, y) => BULGE * (1 - Math.max(Math.abs(x), Math.abs(y)))

const smooth = (a, b, v) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t) }
const byte = (h, shift) => (h >>> shift) & 255

/**
 * The trees of one square of the map, [x, y) from (i, j) · CELL_M from the scene origin:
 * { conifers, broadleaf }, each { places: Float32Array of x, height of the foot, z, height;
 * kinds: Uint8Array of tone, turn, rank, mapped }. `stands(x, y)` says where a forest tree may
 * stand and how large one grows there (0 to 1); trees of a kind and an age stand together.
 * `high`: a map of mountains, whose tree line lies `climb` metres higher than the rule's.
 * `looseAt(x, y)`: how much loose rock lies there, 0 to 1 (natural.js `loosePixels`), or null.
 * `offset` is the scene origin in metres, so that the grid stays with the ground when the
 * origin moves. `mapped`: x, y and the seed of each mapped tree there (trunks.js).
 */
export function squareTrees (i, j, { stands, heightAt, step = 20, high = false, climb = 0, spacing = SPACING_M, offset = [0, 0], mapped = [], looseAt = null }) {
  const out = [{ places: [], kinds: [] }, { places: [], kinds: [] }]
  const add = (x, y, h, share, base, isMapped) => {
    const kind = byte(h, 0) / 255 < share ? 0 : 1
    const ground = heightAt(x, y)
    // most of a middle height, a few that stand out
    const tall = byte(h, 8) / 255
    const size = base * (0.56 + 0.46 * tall + 0.34 * tall ** 4) * (kind ? 0.98 : 1.18)
    out[kind].places.push(x, ground, -y, size)
    // the tone of its group, and a little of its own
    const tone = 255 * (0.68 * patch(x + offset[0] + 900, y + offset[1], 55) + 0.32 * byte(h, 16) / 255)
    out[kind].kinds.push(tone, byte(h, 24), byte(mix32(h), 3), isMapped ? 255 : 0)
  }
  const x0 = i * CELL_M; const y0 = j * CELL_M
  if (stands) {
    const a0 = Math.floor((x0 + offset[0]) / spacing) - 1
    const a1 = Math.floor((x0 + CELL_M + offset[0]) / spacing) + 1
    const b0 = Math.floor((y0 + offset[1]) / spacing) - 1
    const b1 = Math.floor((y0 + CELL_M + offset[1]) / spacing) + 1
    for (let b = b0; b <= b1; b++) {
      for (let a = a0; a <= a1; a++) {
        const h = mix32((Math.imul(a, 73856093) ^ Math.imul(b, 19349663)) >>> 0)
        const x = (a + 0.12 + 0.76 * (h & 0xffff) / 65536) * spacing - offset[0]
        const y = (b + 0.12 + 0.76 * (h >>> 16) / 65536) * spacing - offset[1]
        if (x < x0 || y < y0 || x >= x0 + CELL_M || y >= y0 + CELL_M) continue
        const grown = Number(stands(x, y))
        if (!grown || gladeAt(x + offset[0], y + offset[1]) > 0) continue
        const group = patch(x + offset[0], y + offset[1], 90)
        const pick = mix32(h ^ 0x51ed270b)
        // at its rim a wood is thinner and lower, unevenly
        const open = Number(!stands(x + EDGE_M, y)) + Number(!stands(x - EDGE_M, y)) + Number(!stands(x, y + EDGE_M)) + Number(!stands(x, y - EDGE_M))
        if (open && byte(pick, 20) / 255 < 0.16 * open) continue
        // stands of one kind, with a few of the other in them
        let share = 0.04 + 0.62 * smooth(0.60, 0.74, group)
        let base = (7.6 + 4.2 * patch(x + offset[0] - 300, y + offset[1] + 500, 60)) * (open ? 0.82 : 1)
        if (high) {
          // rock faces and heights above the tree line stay almost bare
          const at = heightAt(x, y) - climb
          const dx = (heightAt(x + step, y) - heightAt(x - step, y)) / (2 * step)
          const dy = (heightAt(x, y + step) - heightAt(x, y - step)) / (2 * step)
          const slope = 1 - 1 / Math.hypot(dx, dy, 1)
          const bare = Math.max(0.97 * smooth(0.24, 0.42, slope), smooth(2100, 2480, at))
          if (byte(pick, 12) / 255 < bare) continue
          if (looseAt && looseAt(x, y) > 0.38 + 0.2 * byte(pick, 4) / 255) continue
          // the higher and the steeper, the more of the stands are of conifers
          const cold = 0.62 * smooth(1450, 2050, at) + 0.20 * smooth(0.06, 0.22, slope)
          share = 0.05 + 0.90 * smooth(0.52, 0.66, group + cold)
          base = (11 + 5 * patch(x + offset[0] - 300, y + offset[1] + 500, 60)) * (1 - 0.42 * smooth(1700, 2450, at)) * (1 - 0.35 * bare) * (open ? 0.82 : 1)
        }
        add(x, y, pick, share, base * grown, false)
      }
    }
  }
  for (const [x, y, seed] of mapped) add(x, y, seed, 0.08, 8.6, true)
  return out.map(({ places, kinds }) => ({ places: new Float32Array(places), kinds: new Uint8Array(kinds) }))
}

// ------------------------------------------------------------------ models, one unit high

// What a vertex carries besides its place and normal: where it lies in the foliage texture,
// or BARK or DARK (the unlit inside of a crown) in place of that, and how much light gets there.
const BARK = -2
const DARK = -1

const model = () => ({ position: [], normal: [], leaf: [], index: [] })
function corner (out, x, y, z, normal, u, v, shade) {
  const n = Math.hypot(...normal) || 1
  out.position.push(x, y, z)
  out.normal.push(normal[0] / n, normal[1] / n, normal[2] / n)
  out.leaf.push(u, v, shade)
  return out.position.length / 3 - 1
}

/** A closed or pointed body of rings [height, radius], without a texture, or with `what`
 * null under the closed middle of the foliage's, there and back from side to side. */
function body (out, rings, sides, what, shade) {
  const base = out.position.length / 3
  rings.forEach(([y, r], k) => {
    for (let s = 0; s < sides; s++) {
      const a = s / sides * 2 * Math.PI
      corner(out, r * Math.cos(a), y, r * Math.sin(a), [Math.cos(a), 0.4, Math.sin(a)], what ?? 0.34 + 0.32 * (s % 2), what === null ? 0.34 + 0.32 * (k % 2) : 0, shade)
    }
  })
  for (let k = 0; k + 1 < rings.length; k++) {
    for (let s = 0; s < sides; s++) {
      const a = base + k * sides + s; const b = base + k * sides + (s + 1) % sides
      if (rings[k][1]) out.index.push(a, a + sides, b)
      if (rings[k + 1][1]) out.index.push(b, a + sides, b + sides)
    }
  }
}

/** A conifer: skirts of drooping boughs, each narrower than the one below, round a dark core. */
export function conifer () {
  const out = model()
  body(out, [[0, 0.020], [0.16, 0.018]], 3, BARK, 0.7)
  body(out, [[0.09, 0.105], [0.90, 0]], 5, DARK, 0.34)
  const tiers = 9
  for (let t = 0; t < tiers; t++) {
    const low = 0.085 + 0.80 * Math.pow(t / (tiers - 1), 0.94)
    const wide = 0.255 * Math.pow(1 - low, 0.90) * (0.86 + 0.26 * hash01(t, 1, 801)) + 0.012
    const top = Math.min(1, low + 0.055 + 0.55 * wide + (t === tiers - 1 ? 0.06 : 0))
    const sides = t < 5 ? 8 : 6
    const repeat = t < 3 ? 2 : 1
    const base = out.position.length / 3
    for (let s = 0; s <= sides; s++) {
      const k = s % sides
      const a = (k + 0.5 * (t % 2)) / sides * 2 * Math.PI
      const c = Math.cos(a); const d = Math.sin(a)
      const far = wide * (0.84 + 0.34 * hash01(k, t, 811))
      const u = s / sides * repeat + 0.37 * t
      corner(out, 0.10 * wide * c, top, 0.10 * wide * d, [0.5 * c, 0.9, 0.5 * d], u, 0.04, 0.24 + 0.3 * low)
      corner(out, far * c, low - 0.02 * hash01(k, t, 821), far * d, [c, 0.55, d], u, 1, (0.86 + 0.34 * low) * (0.78 + 0.44 * hash01(k, t, 823)))
    }
    for (let s = 0; s < sides; s++) {
      const a = base + 2 * s
      out.index.push(a, a + 1, a + 2, a + 2, a + 1, a + 3)
    }
  }
  return out
}

/** A broadleaf tree: sprays of leaves all over an uneven crown, round a dark core. */
export function broadleaf () {
  const out = model()
  body(out, [[0, 0.026], [0.36, 0.020]], 3, BARK, 0.8)
  body(out, [[0.25, 0.10], [0.42, 0.25], [0.64, 0.25], [0.80, 0.12], [0.85, 0]], 8, null, 0.62)
  // limbs of uneven height and reach, each with its own head of leaves, close enough together
  // for a closed, rounded crown
  const heads = [[0.02, 0.74, 0.03, 0.21], [0.21, 0.63, 0.07, 0.20], [-0.11, 0.60, 0.20, 0.20], [-0.21, 0.65, -0.06, 0.20], [0.07, 0.58, -0.22, 0.20], [0.18, 0.47, 0.21, 0.17], [-0.20, 0.45, -0.20, 0.17]]
  const each = 12
  for (let k = 0; k < each * heads.length; k++) {
    const [hx, hy, hz, reach] = heads[Math.floor(k / each)]
    // spread over a head from its top to its shaded underside
    const up = 1 - 1.45 * (k % each + 0.4) / each
    const flat = Math.sqrt(1 - up * up)
    const a = 2.39996 * k + 0.9 * hash01(k, 1, 831)
    const dir = [flat * Math.cos(a), up, flat * Math.sin(a)]
    const far = reach * (0.72 + 0.30 * hash01(k, 2, 831))
    const at = [hx + far * dir[0], hy + 0.85 * far * dir[1], hz + far * dir[2]]
    const size = 0.078 + 0.036 * hash01(k, 3, 831)
    // each spray lies along the crown's surface, tilted a little its own way
    const face = new THREE.Vector3(dir[0] + 0.9 * (hash01(k, 4, 831) - 0.5), dir[1] + 0.35, dir[2] + 0.9 * (hash01(k, 5, 831) - 0.5)).normalize()
    const right = new THREE.Vector3(0, 1, 0).cross(face)
    if (right.lengthSq() < 0.01) right.set(1, 0, 0)
    right.normalize()
    const over = face.clone().cross(right)
    const turn = 2 * Math.PI * hash01(k, 6, 831)
    const base = out.position.length / 3
    for (const [p, q] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      const u = size * (p * Math.cos(turn) - q * Math.sin(turn)); const v = size * (p * Math.sin(turn) + q * Math.cos(turn))
      const x = at[0] + right.x * u + over.x * v; const y = at[1] + right.y * u + over.y * v; const z = at[2] + right.z * u + over.z * v
      // lit as part of the whole crown, of its head, and a little by itself
      const lit = [x + 1.3 * (x - hx) + 0.12 * face.x, 0.9 * (y - 0.48) + 1.3 * (y - hy) + 0.12 * face.y, z + 1.3 * (z - hz) + 0.12 * face.z]
      corner(out, x, y, z, lit, (p + 1) / 2, (q + 1) / 2, (0.42 + 0.50 * smooth(0.26, 0.82, y) + 0.24 * smooth(-0.6, 0.9, (y - hy) / reach)) * (0.84 + 0.32 * hash01(k, 7, 831)))
    }
    out.index.push(base, base + 1, base + 2, base, base + 2, base + 3)
  }
  return out
}

// ------------------------------------------------------------------ pictures of the models

// A sheet of pictures, HEIGHTS rows from level with a tree to straight above it and TURNS
// columns for each kind. A picture holds which way the foliage faces, its light and its outline.
const TURNS = 4
const HEIGHTS = 5
const PICTURE = 128
const LIGHT = 1.6 // what the light is divided by to fit a byte
// half the width of a kind's picture; half its height follows from the height of view
const HALF = [0.30, 0.57]

const halfHigh = (rise, half) => 0.5 * Math.cos(rise) + half * Math.sin(rise) + 0.015
/** How much of its pictures a model fills, from the middle: { wide, up, down }, the last two by the rows
 * of the sheet. So the pictures are no larger than what is on them. */
export function pictured (data, half) {
  const out = { wide: 0, up: [], down: [] }
  for (let row = 0; row < HEIGHTS; row++) {
    const rise = row / (HEIGHTS - 1) * Math.PI / 2
    let [up, down] = [0, 0]
    for (let k = 0; k < data.position.length; k += 3) {
      const [x, y, z] = [data.position[k], data.position[k + 1] - 0.5, data.position[k + 2]]
      for (let turn = 0; turn < TURNS; turn++) {
        const [c, s] = [Math.cos(turn * Math.PI / 2), Math.sin(turn * Math.PI / 2)]
        const high = (y * Math.cos(rise) - (x * s + z * c) * Math.sin(rise)) / halfHigh(rise, half)
        up = Math.max(up, high)
        down = Math.max(down, -high)
        out.wide = Math.max(out.wide, Math.abs(x * c - z * s) / half)
      }
    }
    out.up.push(up)
    out.down.push(down)
  }
  return out
}

// `made`: of `pictured`, the two kinds
const glsl = made => `
const vec2 SHEET = vec2(${(2 * TURNS).toFixed(1)}, ${HEIGHTS.toFixed(1)});
#ifdef CONIFER
const float HALF_WIDE = ${HALF[0].toFixed(3)};
const float COLUMN = 0.;
${made ? filled(made[0]) : ''}
#else
const float HALF_WIDE = ${HALF[1].toFixed(3)};
const float COLUMN = ${TURNS.toFixed(1)};
${made ? filled(made[1]) : ''}
#endif
float halfHigh(float rise) { return .5 * cos(rise) + HALF_WIDE * sin(rise) + .015; }
`
// what a picture is filled of, with a little room for the edges that its smaller copies blur
const filled = ({ wide, up, down }) => {
  const list = values => `float[${HEIGHTS}](${values.map(v => Math.min(1, v + 0.05).toFixed(3)).join(', ')})`
  return `const float FILLED = ${Math.min(1, wide + 0.05).toFixed(3)};\nconst float UP[${HEIGHTS}] = ${list(up)};\nconst float DOWN[${HEIGHTS}] = ${list(down)};`
}
// the share of a pixel that foliage covers, and its light, for models and their pictures
const foliage = `
uniform sampler2D uLeaf;
varying vec3 vLeaf;
vec2 foliage() {
  vec2 t = texture2D(uLeaf, vLeaf.xy).ra;
  float cut = clamp((t.y * 1.12 - .5) / max(fwidth(t.y), .02) + .5, 0., 1.);
  return vLeaf.x < -.5 ? vec2(vLeaf.z, 1.) : vec2(vLeaf.z * (.30 + 1.10 * t.x), cut);
}
`
const pictureVertex = `
attribute vec3 leaf;
attribute vec2 cell;
varying vec3 vLeaf;
varying vec3 vNormal_;
${glsl()}
vec3 seen(vec3 p, float turn, float rise) {
  p = vec3(p.x * cos(turn) - p.z * sin(turn), p.y, p.x * sin(turn) + p.z * cos(turn));
  return vec3(p.x, p.y * cos(rise) - p.z * sin(rise), p.y * sin(rise) + p.z * cos(rise));
}
void main() {
  float turn = cell.x * 1.5708;
  float rise = cell.y / (SHEET.y - 1.) * 1.5708;
  vec3 p = seen(position - vec3(0., .5, 0.), turn, rise);
  vNormal_ = seen(normal, turn, rise);
  vLeaf = leaf;
  vec2 at = (vec2(COLUMN, 0.) + cell + .5 + .49 * p.xy / vec2(HALF_WIDE, halfHigh(rise))) / SHEET;
  gl_Position = vec4(at * 2. - 1., -.5 * p.z, 1.);
}
`
const pictureFragment = `
varying vec3 vNormal_;
${foliage}
void main() {
  vec2 f = foliage();
  if (f.y < .5) discard;
  gl_FragColor = vec4(normalize(vNormal_).xy * .5 + .5, f.x / ${LIGHT.toFixed(1)}, 1.);
}
`

function geometryOf (data) {
  const geometry = new THREE.InstancedBufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(data.position, 3))
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(data.normal, 3))
  geometry.setAttribute('leaf', new THREE.Float32BufferAttribute(data.leaf, 3))
  geometry.setIndex(data.index)
  return geometry
}

// The places and kinds of so many trees, those there were first.
function makeRoom (geometry, room, places = null, kinds = null) {
  const [place, kind] = [new Float32Array(4 * room), new Uint8Array(4 * room)]
  if (places) place.set(places)
  if (kinds) kind.set(kinds)
  geometry.setAttribute('place', new THREE.InstancedBufferAttribute(place, 4).setUsage(THREE.DynamicDrawUsage))
  geometry.setAttribute('kind', new THREE.InstancedBufferAttribute(kind, 4, true).setUsage(THREE.DynamicDrawUsage))
}

/** The textures of foliage and the sheet of pictures, made once for a look, of its ready
 * `leaves` if it has them. The renderer is left as it was found. */
export function foliageOf (look) {
  if (look.foliage) return look.foliage
  const leaves = (look.ready?.leaves ?? [boughPixels(), sprayPixels()]).map((pixels, k) => {
    const map = new THREE.DataTexture(pixels, 256, 256)
    if (!k) map.wrapS = THREE.RepeatWrapping
    map.magFilter = THREE.LinearFilter
    map.minFilter = THREE.LinearMipmapLinearFilter
    map.generateMipmaps = true
    map.anisotropy = look.maxAnisotropy
    map.needsUpdate = true
    return freeWhenSent(map)
  })
  const { renderer } = look
  const side = look.ready?.light ? PICTURE / 2 : PICTURE
  const [across, down] = [2 * TURNS * side, HEIGHTS * side]
  // drawn with several samples a pixel, then kept as a plain texture with its mipmaps
  const drawn = new THREE.WebGLRenderTarget(across, down, { samples: 4, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter })
  const sheet = new THREE.WebGLRenderTarget(across, down, { depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter })
  const scene = new THREE.Scene()
  const cells = Float32Array.from({ length: 2 * TURNS * HEIGHTS }, (_, k) => k % 2 ? Math.floor(k / 2 / TURNS) : (k / 2) % TURNS)
  ;[conifer(), broadleaf()].forEach((data, k) => {
    const geometry = geometryOf(data)
    geometry.setAttribute('cell', new THREE.InstancedBufferAttribute(cells, 2))
    geometry.instanceCount = TURNS * HEIGHTS
    const mesh = new THREE.Mesh(geometry, new THREE.ShaderMaterial({ uniforms: { uLeaf: { value: leaves[k] } }, defines: k ? {} : { CONIFER: 1 }, vertexShader: pictureVertex, fragmentShader: pictureFragment, side: THREE.DoubleSide }))
    mesh.frustumCulled = false
    scene.add(mesh)
  })
  const held = { target: [renderer.getRenderTarget(), renderer.getActiveCubeFace(), renderer.getActiveMipmapLevel()], colour: renderer.getClearColor(new THREE.Color()), alpha: renderer.getClearAlpha() }
  renderer.setRenderTarget(drawn)
  // around a tree: foliage that faces the viewer, of a middle light, not there
  renderer.setClearColor(new THREE.Color().setRGB(0.5, 0.5, 0.6), 0)
  renderer.clear()
  const { autoClear } = renderer
  renderer.autoClear = false
  renderer.render(scene, new THREE.Camera())
  const copy = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
    uniforms: { uDrawn: { value: drawn.texture } },
    vertexShader: 'void main() { gl_Position = vec4(position.xy, 0., 1.); }',
    fragmentShader: 'uniform sampler2D uDrawn; void main() { gl_FragColor = texelFetch(uDrawn, ivec2(gl_FragCoord.xy), 0); }',
    depthTest: false,
    depthWrite: false
  }))
  copy.frustumCulled = false
  renderer.setRenderTarget(sheet)
  renderer.render(new THREE.Scene().add(copy), new THREE.Camera())
  renderer.autoClear = autoClear
  renderer.setRenderTarget(...held.target)
  renderer.setClearColor(held.colour, held.alpha)
  drawn.dispose()
  for (const mesh of [...scene.children, copy]) { mesh.geometry.dispose(); mesh.material.dispose() }
  look.foliage = { leaves, sheet }
  return look.foliage
}

// ------------------------------------------------------------------ drawing

const place = made => `
attribute vec4 place;
attribute vec4 kind;
uniform vec4 uStand; // the eye, and how far forest trees are drawn
uniform float uMapped;
varying float vThere; // 0 to 1: how much of a tree is this model or this picture
#ifdef PICTURE
varying vec3 vSide;
varying vec3 vToward;
varying vec3 vAt; // across the picture and up it, in each of two rows of the sheet
flat varying vec3 vRow; // column and lower row, and how much of the row above
float bulge;
${glsl(made)}
#endif
float thereOf() {
  float far = distance(place.xyz, uStand.xyz);
  #ifdef PICTURE
  return smoothstep(${(FULL_M - CROSS_M).toFixed(1)}, ${(FULL_M - CROSS_M / 2).toFixed(1)}, far);
  #else
  return 1. - smoothstep(${(FULL_M - CROSS_M / 2).toFixed(1)}, ${FULL_M.toFixed(1)}, far);
  #endif
}
float sizeOf() {
  // the farther, the fewer: each tree sinks away at its own distance
  float far = distance(place.xyz, uStand.xyz);
  float reach = mix(uStand.w * (.74 + .24 * kind.z), uMapped, kind.w);
  // those of the data stand alone and go over a wider stretch
  return place.w * (1. - smoothstep(reach * mix(.92, .78, kind.w), reach, far));
}
// a tree's vertex; for a picture also where on the sheet it lies, by the height of view
vec3 stand(vec3 toward) {
  vThere = thereOf();
  float size = vThere > 0. ? sizeOf() : 0.;
  float wide = size * (.84 + .32 * fract(kind.y * 5.3 + kind.x));
  #ifdef PICTURE
  vec3 middle = place.xyz + vec3(0., .5 * size, 0.);
  toward = normalize(toward * step(.5, dot(toward, toward)) + (cameraPosition - middle) * step(dot(toward, toward), .5));
  // the height of view in rows: between two of them one picture turns into the other
  float rows = clamp(asin(clamp(toward.y, 0., 1.)) / 1.5708 * (SHEET.y - 1.) + (kind.z - .5) * .6, 0., SHEET.y - 1.001);
  float row = floor(rows);
  float above = smoothstep(.40, .60, rows - row);
  vec2 high = vec2(halfHigh(row / (SHEET.y - 1.) * 1.5708), halfHigh((row + 1.) / (SHEET.y - 1.) * 1.5708));
  // as high as what is seen of the two
  int low = int(row);
  vec2 reach = high * (position.y > 0. ? vec2(UP[low], UP[low + 1]) : vec2(DOWN[low], DOWN[low + 1])) * vec2(1. - step(1., above), 1. - step(above, 0.));
  float y = position.y * max(reach.x, reach.y);
  vec3 side = normalize(vec3(toward.z, 0., -toward.x) + vec3(1e-5, 0., 0.));
  vSide = side;
  vToward = toward;
  vRow = vec3(COLUMN + floor(kind.y * 3.999), row, above);
  float x = position.x * FILLED;
  vAt = vec3(x, y / high);
  bulge = ${BULGE.toFixed(2)} * position.z * HALF_WIDE * wide;
  return middle + side * x * HALF_WIDE * wide + cross(toward, side) * y * size;
  #else
  float a = kind.y * 6.2832;
  vec2 turn = vec2(cos(a), sin(a));
  return vec3((position.x * turn.x - position.z * turn.y) * wide, position.y * size, (position.x * turn.y + position.z * turn.x) * wide) + place.xyz;
  #endif
}
`

const treeVertex = made => `
${COMMON_GLSL}
${SHADOWS_GLSL}
${place(made)}
varying vec3 vTone;
varying vec4 vFar;
varying float vSun;
#ifndef PICTURE
attribute vec3 leaf;
varying vec3 vLeaf;
varying vec3 vNormal_;
#endif
vec3 tint(vec3 c) { return pow(c / 255., vec3(2.2)); }
void main() {
  vWorld = stand(vec3(0.));
  // the tone of its group, with a few that differ: yellower, bluer, darker
  float own = fract(kind.y * 7.1 + kind.z * 3.7);
  #ifdef CONIFER
  vec3 tone = mix(tint(vec3(34., 60., 44.)), tint(vec3(76., 98., 58.)), kind.x);
  tone = mix(tone, tint(vec3(52., 74., 62.)), .55 * smoothstep(.72, .95, own));
  #else
  vec3 tone = mix(tint(vec3(44., 68., 44.)), tint(vec3(70., 86., 56.)), kind.x);
  tone = mix(tone, tint(vec3(90., 98., 66.)), .35 * smoothstep(.76, .98, own));
  tone = mix(tone, tint(vec3(46., 74., 54.)), .5 * smoothstep(.30, .05, own));
  #endif
  vSun = sunOnce(place.xyz + vec3(0., place.w * 1.02, 0.));
  #ifndef PICTURE
  float a = kind.y * 6.2832;
  vNormal_ = vec3(normal.x * cos(a) - normal.z * sin(a), normal.y, normal.x * sin(a) + normal.z * cos(a));
  vLeaf = leaf;
  tone = mix(tone, tint(vec3(104., 90., 74.)), step(leaf.x, -1.5));
  #endif
  vTone = tone;
  vec3 ray = vWorld - cameraPosition;
  float far = length(ray);
  ray /= far;
  vFar = vec4(skyColour(ray), hazeAt(ray, far));
  gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.);
  #ifdef PICTURE
  // nearer by so much, at the same place in the picture
  gl_Position.z = max(-gl_Position.w, gl_Position.z + projectionMatrix[3][2] * bulge / max(gl_Position.w - bulge, 1.));
  #endif
}
`
// a picture's normal, light and outline
const picture = `
uniform sampler2D uSheet;
#ifndef FINEST
#define FINEST 0.
#endif
varying vec3 vSide;
varying vec3 vToward;
varying vec3 vAt;
flat varying vec3 vRow;
vec4 rowOf(float row, float y, float level) {
  vec4 t = textureLod(uSheet, (vec2(vRow.x, row) + .5 + .49 * vec2(vAt.x, clamp(y, -1., 1.))) / vec2(${(2 * TURNS).toFixed(1)}, ${HEIGHTS.toFixed(1)}), level - FINEST);
  t.a *= step(abs(y), 1.);
  return t;
}
vec4 pictured() {
  vec2 dx = dFdx(vAt.xy) * vec2(1., 1.6); vec2 dy = dFdy(vAt.xy) * vec2(1., 1.6);
  // not beyond the size at which the pictures of the sheet run into each other
  float level = clamp(.5 * log2(max(dot(dx, dx), dot(dy, dy)) * ${((0.49 * PICTURE) ** 2).toFixed(1)}), 0., 4.);
  vec4 t = vRow.z < 1. ? rowOf(vRow.y, vAt.y, level) : vec4(0.);
  if (vRow.z > 0.) t = mix(t, rowOf(vRow.y + 1., vAt.z, level), vRow.z);
  t.a *= 1. + .16 * level;
  // the mean of a small picture holds the dark inside of the crown, which the eye does not see
  t.b *= 1. + .09 * level;
  return t;
}
`
const treeFragment = `
${COMMON_GLSL}
varying vec3 vTone;
varying vec4 vFar;
varying float vSun;
varying float vThere;
#ifdef PICTURE
${picture}
#else
${foliage}
varying vec3 vNormal_;
#endif
void main() {
  #ifdef PICTURE
  vec4 t = pictured();
  float cover = clamp((t.a - .5) / max(fwidth(t.a), .08) + .5, 0., 1.) * vThere;
  if (cover < .06) discard;
  vec2 q = (t.rg * 2. - 1.);
  vec3 n = normalize(vSide * q.x + cross(vToward, vSide) * q.y + vToward * sqrt(max(1. - dot(q, q), .02)));
  vec2 f = vec2(t.b * ${LIGHT.toFixed(1)}, cover);
  #else
  vec2 f = foliage();
  f.y *= vThere;
  if (f.y < .06) discard;
  vec3 n = normalize(vNormal_);
  #endif
  // light comes through a crown: its shaded side is not black
  float lit = max(dot(n, SUN) * .86 + .16, 0.);
  vec3 light = vec3(.255,.340,.440) * (1.2 - .35 * vSun) * (.62 + .38 * n.y) + vec3(.10,.12,.09) * (1. - vSun) + vec3(1.96,1.62,1.08) * lit * vSun;
  gl_FragColor = vec4(hazed(shown(vTone * light * f.x), vFar.rgb, vFar.a), f.y);
}
`
const depthVertex = made => `
${place(made)}
#ifndef PICTURE
attribute vec3 leaf;
varying vec3 vLeaf;
#endif
uniform vec3 uSun;
void main() {
  #ifndef PICTURE
  vLeaf = leaf;
  #endif
  gl_Position = projectionMatrix * viewMatrix * vec4(stand(uSun), 1.);
}
`
const depthFragment = `
#ifdef PICTURE
${picture}
#else
${foliage}
#endif
void main() {
  #ifdef PICTURE
  if (pictured().a < .5) discard;
  #else
  if (foliage().y < .5) discard;
  #endif
  gl_FragColor = vec4(1.);
}
`
// a picture: its four corners, and its middle, which bulges
const CARD = { position: [-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0, 0, 0, 1], normal: new Array(5).fill([0, 0, 1]).flat(), leaf: new Array(15).fill(0), index: [0, 1, 4, 1, 2, 4, 2, 3, 4, 3, 0, 4] }

const NONE = { places: [], seeds: [] }
let shaped = null // the two models and how much of their pictures they fill, the same for every map

/** The trees around the camera, as four instanced meshes in `group`. */
export class NaturalTrees {
  constructor (site, trees) {
    this.trees = trees
    // the squares of the map in rows from its south-west corner: their trees, worked out when first
    // needed, and the places of the mapped ones. A frame asks for thousands, so by a number and not a name.
    const [west, south, east, north] = trees.extent
    this.grid = { i: Math.floor(west / CELL_M), j: Math.floor(south / CELL_M) }
    this.grid.w = Math.max(1, Math.floor(east / CELL_M) - this.grid.i + 1)
    this.grid.h = Math.max(1, Math.floor(north / CELL_M) - this.grid.j + 1)
    this.cells = new Array(this.grid.w * this.grid.h).fill(null)
    this.mapped = new Map()
    this.isMapped = new Uint8Array(this.cells.length)
    const { places, seeds } = trees.mapped ?? NONE
    for (let n = 0; n < seeds.length; n++) {
      const [x, y] = [places[2 * n], places[2 * n + 1]]
      const [i, j] = [Math.floor(x / CELL_M) - this.grid.i, Math.floor(y / CELL_M) - this.grid.j]
      if (i < 0 || j < 0 || i >= this.grid.w || j >= this.grid.h) continue
      const k = j * this.grid.w + i
      if (!this.mapped.has(k)) this.mapped.set(k, [])
      this.mapped.get(k).push([x, y, seeds[n]])
      this.isMapped[k] = 1
    }
    this.chosen = [] // used again by every frame
    this.drawn = null // the squares and shapes drawn last, a number each
    this.reach = { value: new THREE.Vector4() }
    this.mappedReach = { value: 0 }
    this.group = new THREE.Group()
    this.count = 0
    this.matrix = new THREE.Matrix4()
    this.floor = site.uniforms.uReach
    const { leaves, sheet } = foliageOf(site.look)
    shaped ??= (models => ({ models, made: models.map((data, k) => pictured(data, HALF[k])) }))([conifer(), broadleaf()])
    const { models, made } = shaped
    this.meshes = ['conifer', 'coniferPicture', 'broadleaf', 'broadleafPicture'].map((name, k) => {
      const far = k % 2
      const geometry = geometryOf(far ? CARD : models[k >> 1])
      // for the trees there are, where that is known; more is made when more are to be drawn
      const room = Math.min(CAPACITY[far], Math.max(LEAST, trees.most ?? Infinity))
      makeRoom(geometry, room)
      geometry.instanceCount = 0
      const uniforms = { uStand: this.reach, uMapped: this.mappedReach, uSun: { value: site.sun }, ...(far ? { uSheet: { value: sheet.texture } } : { uLeaf: { value: leaves[k >> 1] } }) }
      const defines = { ...(k < 2 ? { CONIFER: 1 } : {}), ...(far ? { PICTURE: 1, ...(sheet.width < 2 * TURNS * PICTURE && { FINEST: '1.' }) } : {}), ...(site.high ? { HIGH: 1 } : {}) }
      const material = new THREE.ShaderMaterial({
        uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.lights), ...site.uniforms, ...uniforms },
        defines,
        vertexShader: treeVertex(made),
        fragmentShader: treeFragment,
        side: THREE.DoubleSide,
        alphaToCoverage: true, // soft outlines without sorting
        lights: true
      })
      material.userData.solid = true
      material.userData.effect = `natural-${name}`
      const mesh = new THREE.Mesh(geometry, material)
      mesh.customDepthMaterial = new THREE.ShaderMaterial({ uniforms, defines, vertexShader: depthVertex(made), fragmentShader: depthFragment, side: THREE.DoubleSide })
      mesh.frustumCulled = false
      // before the ground, so that depth spares the ground hidden under a forest
      mesh.renderOrder = -10
      mesh.userData.unselected = true
      mesh.userData.room = room
      this.group.add(mesh)
      return mesh
    })
  }

  // Square (i, j), whose number is k.
  cell (i, j, k) {
    let cell = this.cells[k]
    if (cell) return cell
    const { stands, holds, mapped, ...rest } = this.trees
    const kinds = squareTrees(i, j, { ...rest, stands: stands && holds(i, j) ? stands : null, mapped: this.mapped.get(k) || [] })
    let low = Infinity; let high = -Infinity
    for (const { places } of kinds) {
      for (let k = 1; k < places.length; k += 4) {
        low = Math.min(low, places[k])
        high = Math.max(high, places[k] + places[k + 2])
      }
    }
    cell = { kinds, empty: low === Infinity, box: new THREE.Box3(new THREE.Vector3(i * CELL_M - 6, low, -(j + 1) * CELL_M - 6), new THREE.Vector3((i + 1) * CELL_M + 6, high, -j * CELL_M + 6)) }
    this.cells[k] = cell
    return cell
  }

  // Room for `n` trees in mesh k, twice as much as there was at least; what lies there stays.
  grow (k, n) {
    const { geometry, userData } = this.meshes[k]
    const { place, kind } = geometry.attributes
    userData.room = Math.min(CAPACITY[k % 2], Math.max(n, 2 * userData.room))
    // the buffers on the card go with the attributes
    geometry.dispose()
    makeRoom(geometry, userData.room, place.array, kind.array)
  }

  /** Choose the cells the camera or a shadow map being drawn sees, nearest first. */
  select (camera, frustum, shadow, distance) {
    const eye = camera.position
    const reach = Math.min(4800, 2000 + 1.6 * distance)
    this.reach.value.set(eye.x, eye.y, eye.z, reach)
    this.mappedReach.value = 6500
    this.floor.value = this.trees.stands ? reach : 0
    const [west, south, east, north] = this.trees.extent
    const far = Math.max(reach, this.mapped.size ? 6500 : 0)
    const i0 = Math.floor(Math.max(west, eye.x - far) / CELL_M); const i1 = Math.floor(Math.min(east, eye.x + far) / CELL_M)
    const j0 = Math.floor(Math.max(south, -eye.z - far) / CELL_M); const j1 = Math.floor(Math.min(north, -eye.z + far) / CELL_M)
    const { grid, chosen, isMapped } = this
    let count = 0
    for (let j = j0; j <= j1; j++) {
      const ez = Math.max(j * CELL_M + eye.z, -eye.z - (j + 1) * CELL_M, 0)
      for (let i = i0; i <= i1; i++) {
        const ex = Math.max(i * CELL_M - eye.x, eye.x - (i + 1) * CELL_M, 0)
        const flat = Math.sqrt(ex * ex + ez * ez)
        const k = (j - grid.j) * grid.w + i - grid.i
        if (flat > (isMapped[k] ? far : reach)) continue
        const cell = this.cells[k] ?? this.cell(i, j, k)
        if (cell.empty) continue
        const over = eye.y - Math.min(eye.y, cell.box.max.y)
        const d = Math.sqrt(flat * flat + over * over)
        if (d > far || !(frustum.intersectsBox(cell.box) || (shadow && shadow.intersectsBox(cell.box)))) continue
        if (count === chosen.length) chosen.push({ cell: null, k: 0, d: 0, shapes: null })
        const one = chosen[count++]
        one.cell = cell
        one.k = k
        one.d = d
        one.shapes = shapesAt(d, farthest(cell.box, eye))
      }
    }
    const near = chosen.slice(0, count).sort((a, b) => a.d - b.d)
    // the same as in the frame before: nothing to send
    const { drawn } = this
    const told = ({ k, shapes }) => 4 * k + SHAPES.indexOf(shapes)
    if (drawn?.length === count && near.every((one, n) => drawn[n] === told(one))) return
    this.drawn = Int32Array.from(near, told)
    const counts = [0, 0, 0, 0]
    for (const { cell, shapes } of near) {
      cell.kinds.forEach(({ places, kinds }, species) => {
        const n = places.length / 4
        for (const shape of shapes) {
          const k = 2 * species + shape
          if (counts[k] + n > CAPACITY[shape]) continue
          if (counts[k] + n > this.meshes[k].userData.room) this.grow(k, counts[k] + n)
          const { attributes } = this.meshes[k].geometry
          attributes.place.array.set(places, 4 * counts[k])
          attributes.kind.array.set(kinds, 4 * counts[k])
          counts[k] += n
        }
      })
    }
    this.count = 0
    this.meshes.forEach((mesh, k) => {
      const { geometry } = mesh
      geometry.instanceCount = counts[k]
      mesh.visible = counts[k] > 0
      this.count += counts[k]
      for (const name of ['place', 'kind']) {
        const attribute = geometry.attributes[name]
        attribute.clearUpdateRanges()
        attribute.addUpdateRange(0, 4 * counts[k])
        attribute.needsUpdate = true
      }
    })
  }

  /** Bytes held for the drawn trees: the instance buffers. */
  get bytes () { return this.meshes.reduce((n, m) => n + m.userData.room * 20, 0) }

  dispose () {
    this.group.removeFromParent()
    this.floor.value = 0
    for (const mesh of this.meshes) {
      mesh.geometry.dispose()
      mesh.material.dispose()
      mesh.customDepthMaterial.dispose()
      for (const name of ['place', 'kind']) mesh.geometry.deleteAttribute(name)
    }
    // whoever still knows of this forest does not hold its trees
    this.cells = []
    this.chosen = []
    this.mapped.clear()
  }
}
