// How far one sees: up to a distance from the camera, the same however near it stands to what it looks
// at. From half of it on fog sets in, at the end of it the fog is whole and has the colour of what lies
// behind the map, and nothing farther off is drawn. Pure but for the materials, which are only edited.

/** How far one sees when nothing is said, in metres (?fog=); 0 is no fog, and all is drawn. */
export const DEFAULT_FOG_M = 1500
/** The part of that distance that is clear. */
export const CLEAR = 0.5
// What the camera looks at is never lost in the fog: from afar one sees so many times as far as to its
// target, and as the camera stands over the ground
const OF_DISTANCE = 2
const OF_HEIGHT = 3
// no fog: it begins farther off than anything is
const NEVER = { near: 1e9, far: 2e9 }

/**
 * The fog { near, far } in metres from the camera, `far` where it is whole: `chosen` of ?fog=, for a camera
 * `distance` from its target and `height` over the ground.
 */
export function fogOf (chosen, distance, height = 0) {
  if (!chosen) return NEVER
  const far = Math.max(chosen, OF_DISTANCE * distance, OF_HEIGHT * height)
  return { near: CLEAR * far, far }
}

/** Whether there is any. */
export const isFog = fog => fog.far < NEVER.far

/** The far plane of the camera: where the fog is whole, or else beyond the map. */
export const farPlane = (fog, distance) => (isFog(fog) ? fog.far : Math.max(50000, distance * 20))

// ------------------------------------------------------------------ the slider

/** The distances of the slider, in metres; each step to the right is a part more. */
export const LEAST_M = 500
export const MOST_M = 20000
/** The slider goes from 0 to this; from OFF_FROM on there is no fog. */
export const SLIDER = 100
const OFF_FROM = 96

/** The distance the slider stands for, to a round number; 0 at its right end: no fog. */
export function fogAt (place) {
  if (place >= OFF_FROM) return 0
  const m = LEAST_M * (MOST_M / LEAST_M) ** (Math.max(0, place) / OFF_FROM)
  const step = m < 1000 ? 50 : m < 5000 ? 100 : 500
  return Math.round(m / step) * step
}

/** Where the slider stands for a distance. */
export function placeOf (m) {
  if (!m) return SLIDER
  return Math.min(OFF_FROM - 0.1, Math.max(0, OFF_FROM * Math.log(m / LEAST_M) / Math.log(MOST_M / LEAST_M)))
}

// ------------------------------------------------------------------ the materials

const edited = new WeakSet()

/** A material with `chunks` in the place of three.js's own of these names; what else is edited into its
 * shader is edited before. Once is enough. Returns the material. */
export function inFog (material, key, chunks, uniforms = {}) {
  if (edited.has(material)) return material
  edited.add(material)
  const before = material.onBeforeCompile
  // a key of its own is asked for each time; without one it is the text of the edit itself
  const own = Object.hasOwn(material, 'customProgramCacheKey') && material.customProgramCacheKey
  const plain = material.customProgramCacheKey()
  material.onBeforeCompile = (shader, renderer) => {
    before.call(material, shader, renderer)
    Object.assign(shader.uniforms, uniforms)
    for (const [name, text] of Object.entries(chunks)) {
      const part = name.endsWith('vertex') ? 'vertexShader' : 'fragmentShader'
      shader[part] = shader[part].replace(`#include <${name}>`, () => text)
    }
  }
  material.customProgramCacheKey = () => key + ' ' + (own ? own.call(material) : plain)
  return material
}

/** `edit` for every material of a group. */
export function ofGroup (group, edit) {
  group.traverse(o => { for (const material of [o.material || []].flat()) edit(material) })
  return group
}

/** The sky behind the relief of the plain look, from the foot of the picture to its top in SKY_ROWS rows:
 * the colour below row `from`, above row `to`, and how it goes from one to the other. */
export const SKY_ROWS = 128
export const SKY = { from: 56, to: 136, low: [222, 237, 240], high: [122, 185, 223] }
/** Whether that sky is there (1), or one colour, that of the fog itself (0). */
export const SKY_ON = { value: 0 }
const colour = c => `vec3(${c.map(v => (v / 255).toFixed(4)).join(', ')})`
const PLAIN = {
  fog_pars_vertex: '#ifdef USE_FOG\n varying float vFogDepth;\n varying vec2 vFogAt;\n#endif',
  fog_vertex: '#ifdef USE_FOG\n vFogDepth = -mvPosition.z;\n vFogAt = gl_Position.yw;\n#endif',
  fog_pars_fragment: '#ifdef USE_FOG\n uniform vec3 fogColor;\n uniform float fogNear;\n uniform float fogFar;\n uniform float skyOn;\n varying float vFogDepth;\n varying vec2 vFogAt;\n#endif',
  fog_fragment: `#ifdef USE_FOG
  float skyRow = ${SKY_ROWS.toFixed(1)} * (.5 + .5 * vFogAt.x / vFogAt.y) - .5;
  vec3 behind = mix(fogColor, mix(${colour(SKY.low)}, ${colour(SKY.high)}, smoothstep(${SKY.from.toFixed(1)}, ${SKY.to.toFixed(1)}, skyRow)), skyOn);
  gl_FragColor.rgb = mix(gl_FragColor.rgb, behind, smoothstep(fogNear, fogFar, vFogDepth));
#endif`
}

/** A material of the plain look, whose fog ends in the colour of the sky behind it. */
export const plainFog = material => inFog(material, 'fog', PLAIN, { skyOn: SKY_ON })
