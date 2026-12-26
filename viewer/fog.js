// How far one sees. The fog begins behind what the camera looks at and is whole some way farther on; there
// it has the colour of what lies behind the map, and nothing beyond is drawn. By hand it can be put farther
// off or away, never nearer. Pure but for the materials, which are only edited.

/** All the fog there may be, in percent (?fog=); 0 is none. */
export const FULL = 100
/** How far from the camera the fog is whole at the nearest, in metres: near the ground. */
export const NEAREST_M = 1500
/** The part of the way to whole fog that is clear. */
export const CLEAR = 0.5
// from afar one sees so many times as far as to the target, and as the camera stands over the ground
const OF_DISTANCE = 4
const OF_HEIGHT = 5
// no fog: it begins farther off than anything is
const NEVER = { near: 1e9, far: 2e9 }

/**
 * The fog { near, far } in metres from the camera, `far` where it is whole, for a camera `distance` from its
 * target and `height` over the ground. `percent` of the fog there may be: at 100 it lies at the nearest, at 50
 * twice as far off, at 0 there is none; so it counts alike from every distance.
 */
export function fogOf (percent, distance, height = 0) {
  if (!percent) return NEVER
  // the height counts too: the target may hang in the air close by
  const far = Math.max(NEAREST_M, OF_DISTANCE * distance, OF_HEIGHT * height) * FULL / percent
  return { near: CLEAR * far, far }
}

/** The far plane of the camera: where the fog is whole, or beyond the map if that is nearer. */
export const farPlane = (fog, distance) => Math.min(fog.far, Math.max(50000, distance * 20))

/** A distance in metres as it is told: to two figures or so. */
export function roundly (m) {
  const step = m < 10000 ? 100 : 1000
  return Math.round(m / step) * step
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
