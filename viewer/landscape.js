import { THREE } from './three-of-page.js'
import { SKY, SKY_ON, SKY_ROWS } from './fog.js'

// Periodic coordinates keep the pattern fixed across tile-window rebases, even
// when the projected grid origin is far from the map. Work in linear RGB.
const varying = 'varying vec3 vLandscape;\n'
const noise = `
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

/**
 * One normal per ground node: { pixels, w, h, uv }, `uv` the scale and offset from the scene to
 * the texture. A two-sided height difference also works at interior tile boundaries. Cap
 * the texture at 2048 per side and store broad ridge/valley curvature in A.
 */
export function reliefPixels ({ nx, ny, step, h, x0, y0 }) {
  const stride = Math.ceil(Math.max(nx, ny) / 2048)
  const w = Math.ceil(nx / stride)
  const height = Math.ceil(ny / stride)
  const pixels = new Uint8Array(w * height * 4)
  const radius = Math.max(stride, Math.round(120 / step))
  const at = (x, y) => h[Math.min(ny - 1, Math.max(0, y)) * nx + Math.min(nx - 1, Math.max(0, x))]
  let k = 0
  for (let j = 0; j < ny; j += stride) {
    for (let i = 0; i < nx; i += stride) {
      const dx = at(i - stride, j) - at(i + stride, j)
      const dz = at(i, j + stride) - at(i, j - stride)
      const up = 2 * step * stride
      const scale = 127 / Math.sqrt(dx * dx + dz * dz + up * up)
      const sum = at(i - radius, j) + at(i + radius, j) + at(i, j - radius) + at(i, j + radius)
      const ridge = (4 * at(i, j) - sum) / (radius * step)
      pixels[k++] = Math.round(128 + dx * scale)
      pixels[k++] = Math.round(128 + up * scale)
      pixels[k++] = Math.round(128 + dz * scale)
      pixels[k++] = Math.max(0, Math.min(255, 128 + 110 * ridge))
    }
  }
  const d = step * stride
  return { pixels, w, h: height, uv: [1 / (d * w), -1 / (d * height), (.5 - x0 / d) / w, (.5 - y0 / d) / height] }
}

// The relief as a texture, shared by every material over the same window.
export class ReliefGrid {
  /** `ready`: what reliefPixels(surface) gives, made when first needed where it is missing. */
  constructor (surface, ready = null) {
    this.surface = surface
    this.ready = ready
    this.texture = { value: null }
    this.uv = { value: new THREE.Vector4() }
    this.kept = null
  }

  /** From now on its picture is made once and stays on the card until `leave`, for every look. */
  keep () {
    this.kept = { map: null, lent: false }
    return this
  }

  /** Its picture with other bytes for every node of the ground, for a look that does not read which way
   * the ground faces: `enable` writes its own over them. Null where it has another size or is not kept. */
  lend (pixels, w, h) {
    const there = this.kept?.map?.image
    if (!this.kept || (there && (there.width !== w || there.height !== h))) return null
    this.texture.value = null
    this.kept.lent = true
    return this.#put(pixels, w, h)
  }

  // The one picture with these bytes: written over on the card, not made anew.
  #put (data, width, height) {
    const map = this.kept?.map ?? new THREE.DataTexture(null, width, height)
    map.image = { data, width, height }
    map.minFilter = map.magFilter = THREE.LinearFilter
    map.onUpdate = null
    map.needsUpdate = true
    if (this.kept) this.kept.map = map
    return map
  }

  leave () {
    this.kept?.map?.dispose()
    this.kept = this.texture.value = null
  }

  enable (enabled) {
    if (enabled === Boolean(this.texture.value)) return
    if (!enabled) {
      if (!this.kept) this.texture.value.dispose()
      this.texture.value = null
      return
    }
    if (this.kept?.map && !this.kept.lent) {
      this.texture.value = this.kept.map
      return
    }
    const { pixels, w, h, uv } = this.ready ?? reliefPixels(this.surface)
    this.uv.value.set(...uv)
    if (this.kept) {
      const { width = w, height = h } = this.kept.map?.image ?? {}
      if (width !== w || height !== h) {
        this.kept.map.dispose()
        this.kept.map = null
      }
      this.kept.lent = false
    }
    this.texture.value = this.#put(pixels, w, h)
  }
}

// Rock and high-altitude snow are illustrative colours, never height edits.
const relief = `
  vec4 grid = texture2D(reliefNormals, vLandscape.xz * reliefUv.xy + reliefUv.zw);
  vec3 n = normalize(grid.xyz - 128.0 / 255.0);
  float slope = 1.0 - n.y;
  vec2 p = vLandscape.xz + landscapeOrigin;
  float coarse = field(p / 256.0);
  float grain = field(p / 32.0);
  float fine = field(p / 8.0);
  float variation = (coarse - .5) * .65 + (grain - .5) * .28 + (fine - .5) * .15;
  float steep = smoothstep(.105, .38, slope + variation * .13);
  #ifdef LOW_TERRAIN
  float rock = steep;
  #else
  float h = vLandscape.y + variation * 390.0;
  float high = smoothstep(1850., 2490., h);
  float rock = max(steep, smoothstep(2280., 2650., h));
  float snow = smoothstep(2620., 3060., h - slope * 1680.0 - n.z * 180.);
  #endif
  vec3 meadow = mix(vec3(.235,.405,.186), vec3(.53,.53,.28), .4 + variation);
  vec3 pine = mix(vec3(.028,.144,.115), vec3(.164,.376,.18), .46 + variation);
  vec3 stone = mix(vec3(.106,.125,.162), vec3(.47,.384,.286), .49 + variation);
  vec3 base = mix(meadow, pine, forestWeight);
  #ifdef BASE_LAND
    #ifdef LOW_TERRAIN
    base = diffuseColor.rgb;
    #else
    base = mix(diffuseColor.rgb, stone, smoothstep(380., 1250., h) * .85);
    #endif
  #endif
  #ifndef LOW_TERRAIN
  base = mix(base, vec3(.35,.36,.235), high * .66);
  #endif
  base = mix(base, stone, rock);
  #ifndef LOW_TERRAIN
  base = mix(base, vec3(.78,.85,.91), snow);
  #endif
  float sun = dot(n, normalize(vec3(-.83,.77,.45)));
  vec3 skyLight = vec3(.315,.426,.565) * (.73 + .27*n.y);
  vec3 sunlight = vec3(1.08,.945,.735) * smoothstep(-.05,1.,sun);
  diffuseColor.rgb = base * (skyLight + sunlight) * (.96 + variation * .43 + (grid.w - .5) * .55);
`

// View-dependent ripples. No clock, reflection pass or frame loop. Fade out
// subpixel detail as the camera pulls back to avoid sparkling at map scale.
const water = `
  vec2 p = vLandscape.xz + landscapeOrigin;
  float footprint = max(length(dFdx(vLandscape.xz)), length(dFdy(vLandscape.xz)));
  vec3 viewDir = normalize(cameraPosition - vLandscape);
  float broad = field(p / 512.) * .64 + field(p / vec2(256.,64.)) * .36;
  float ripple = field(p * vec2(.0625, .5));
  float small = field(p * vec2(.25, 2.));
  float weight = 1. - smoothstep(.18, 1.6, footprint);
  float wave = (ripple - .5) * (1. - smoothstep(.9, 5., footprint)) + (small - .5) * weight * .6;
  vec3 normal = normalize(vec3(.10*(broad-.5), 1., wave * .32));
  float fresnel = pow(1.0 - clamp(dot(viewDir, normal), 0., 1.), 3.);
  vec3 tint = mix(vec3(.013,.145,.23), vec3(.033,.445,.483), broad * .71 + .10 + wave * .12);
  float glint = smoothstep(.24, .54, wave) * (.28 + .72 * fresnel);
  diffuseColor.rgb = mix(tint, vec3(.62,.84,.95), fresnel * .8) + vec3(.62,.79,.78) * glint + wave * .046;
`

export function landscapeMaterial (material, kind, origin, enabled, grid = null, geometry = null) {
  const waterLayer = kind === 'water'
  let low = false
  const weight = { ground: '0.0', land: '0.0', meadow: '0.24', forest: '1.0' }[kind]
  const offset = new THREE.Vector2(origin[0] % 1048576, -origin[1] % 1048576)
  const plainKey = material.customProgramCacheKey()
  material.onBeforeCompile = shader => {
    // Three.js reuses the material's last uniform table when switching
    // back to a cached program. Keep the bindings even on the plain
    // variant. The inactive shader does not sample or allocate a texture.
    shader.uniforms.landscapeOrigin = { value: offset }
    if (grid) {
      shader.uniforms.reliefNormals = grid.texture
      shader.uniforms.reliefUv = grid.uv
    }
    if (!material.userData.detail) return
    shader.vertexShader = varying + shader.vertexShader.replace(
      '#include <begin_vertex>',
      '#include <begin_vertex>\n vLandscape = position;')
    let defines = kind === 'land' ? '#define BASE_LAND\n' : ''
    if (grid) {
      if (low) defines += '#define LOW_TERRAIN\n'
      defines += 'uniform sampler2D reliefNormals;\nuniform vec4 reliefUv;\n'
    }
    shader.fragmentShader = defines + varying + 'uniform vec2 landscapeOrigin;\n' + noise + shader.fragmentShader.replace(
      '#include <color_fragment>',
      '#include <color_fragment>\n' + (waterLayer ? water : relief.replace('forestWeight', weight)))
  }
  material.userData.effect = waterLayer ? 'water' : 'relief'
  material.customProgramCacheKey = () => material.userData.detail
    ? 'landscape-' + kind + (low ? '-low' : '')
    : plainKey
  material.setDetail = on => {
    if (material.userData.detail === on) return
    // Variation raises a fragment by at most (.65 + .28 + .15) * .5 * 390
    // = 210.6 m. The first altitude ramp starts at 380 m. Use the drawn
    // vertices because draping can extend beyond the grid's edge.
    if (on && grid && geometry) {
      if (!geometry.boundingBox) geometry.computeBoundingBox()
      low = geometry.boundingBox.max.y <= 160
    }
    material.userData.detail = on
    material.needsUpdate = true
  }
  material.setDetail(enabled)
  return material
}

// A small gradient behind the ridges, which the fog ends in (fog.js). Allocate it only for relief views.
export function landscapeSky (scene) {
  const plain = scene.background
  let sky = null
  return enabled => {
    SKY_ON.value = Number(enabled)
    if (enabled === Boolean(sky)) return
    if (enabled) {
      const pixels = new Uint8Array(SKY_ROWS * 4)
      for (let i = 0; i < SKY_ROWS; i++) {
        const t = THREE.MathUtils.smoothstep(i, SKY.from, SKY.to)
        pixels.set([...SKY.low.map((low, k) => low + (SKY.high[k] - low) * t), 255], i * 4)
      }
      sky = new THREE.DataTexture(pixels, 1, SKY_ROWS)
      sky.colorSpace = THREE.SRGBColorSpace
      sky.magFilter = THREE.LinearFilter
      sky.needsUpdate = true
    } else {
      sky.dispose()
      sky = null
    }
    scene.background = sky || plain
  }
}
