// City lighting is independent of the bake, file reader and camera controls.
import * as THREE from './vendor/three/three.module.js'
import { fogOf, plainFog } from './fog.js'

// A pixel at the rim of a triangle takes what is spread over the triangle at its own middle, which may lie
// far beside a sliver of ground seen from its edge. A colour below nothing has no root and comes out
// black: dark dots in mountains far away in the haze.
THREE.ShaderChunk.color_fragment = THREE.ShaderChunk.color_fragment.replaceAll('*= vColor', '*= max(vColor, 0.)').replaceAll('*= vColor.rgb', '*= max(vColor.rgb, 0.)')

export const palette = { ground: 0xe1e4df, water: 0x52adc0, green: 0x9dd8b6, land: 0xd6ece7 }
const direction = new THREE.Vector3(-2600, 3500, 1760).normalize()

// Keep a fixed shadow projection during small camera moves. Change scale by
// powers of two, with hysteresis so a slow zoom does not thrash at the boundary.
export function shadowRange (distance, previous = 0) {
  const desired = Math.max(2250, 1.36 * distance)
  if (previous >= desired && previous < distance * 1.36 * 2.2) return previous
  return 2250 * 2 ** Math.ceil(Math.log2(desired / 2250))
}

const across = new THREE.Vector3()
const along = new THREE.Vector3()
const middle = new THREE.Vector3()

/** Moves the middle of a shadow map to whole texels of it, as the light sees them, so that its
 * edges do not crawl when the map is drawn anew from beside: `way` is the way to the sun, `texel`
 * the size of one in metres. */
export function toTexels (centre, way, texel) {
  across.set(0, 1, 0).cross(way).normalize()
  along.crossVectors(way, across)
  const a = centre.dot(across)
  const b = centre.dot(along)
  return centre.addScaledVector(across, Math.round(a / texel) * texel - a).addScaledVector(along, Math.round(b / texel) * texel - b)
}

// The most texels to a side whose depths take two bytes. The depth of a map is four times its width at the most,
// so that a step of them is a thirtieth of a texel: less than what a shadow is drawn beside its face by.
const SHORT = 2048

/** The target of a sun's shadow map, as three.js would make it for PCFShadowMap. Its colours nobody
 * reads: `takeMap` makes none. */
export function shadowTarget ({ mapSize: { x, y } }) {
  const target = new THREE.WebGLRenderTarget(x, y, { format: THREE.RedFormat, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter })
  target.depthTexture = new THREE.DepthTexture(x, y, x > SHORT ? THREE.UnsignedIntType : THREE.UnsignedShortType)
  Object.assign(target.depthTexture, { format: THREE.DepthFormat, compareFunction: THREE.LessEqualCompare, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter })
  return target
}

// The shadow maps no light uses at the moment. They are the largest things on the graphics card, so each
// is made once, when it is first drawn into, and stays for as long as the map is open: the light of
// another look takes it over, and in a look without shadows it lies there for the next.
const spare = new WeakMap() // renderer -> targets

/** Gives a sun its shadow map, one that is left over or a new one. */
export function takeMap (renderer, shadow) {
  if (shadow.map) return
  const left = spare.get(renderer) ?? []
  const k = left.findIndex(({ width, height }) => width === shadow.mapSize.x && height === shadow.mapSize.y)
  shadow.map = k < 0 ? depthAlone(renderer, shadowTarget(shadow)) : left.splice(k, 1)[0]
}

/** Takes it away again. */
export function giveMap (renderer, shadow) {
  if (!shadow.map) return
  if (!spare.has(renderer)) spare.set(renderer, [])
  spare.get(renderer).push(shadow.map)
  shadow.map = null
}

/** Lets go of the little maps left over from trying out a look (`TRIAL`); whether there was one. */
export function dropMaps (renderer) {
  const left = spare.get(renderer) ?? []
  const stay = left.filter(({ width }) => width > TRIAL)
  if (stay.length === left.length) return false
  for (const target of left) {
    if (stay.includes(target)) continue
    target.depthTexture.dispose()
    target.dispose()
  }
  spare.set(renderer, stay)
  return true
}

// Without the part for the colours, which three.js always makes: a byte for every texel. It is not even made and
// let go of, since the driver keeps its place for seconds.
function depthAlone (renderer, target) {
  const gl = renderer.getContext()
  const { texImage2D } = gl
  gl.texImage2D = () => {}
  renderer.initRenderTarget(target)
  gl.texImage2D = texImage2D
  renderer.state.bindFramebuffer(gl.FRAMEBUFFER, renderer.properties.get(target).__webglFramebuffer)
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, null, 0)
  gl.deleteTexture(renderer.properties.get(target.texture).__webglTexture)
  renderer.state.bindFramebuffer(gl.FRAMEBUFFER, null)
  return target
}

/** What a sun's shadow map takes in: its frustum, with `sun`, the way to the sun. */
export function volumeOf (sun) {
  const frustum = sun.shadow.getFrustum()
  frustum.sun = (frustum.sun ?? new THREE.Vector3()).subVectors(sun.position, sun.target.position)
  return frustum
}

/** The circle a shadow map must cover for a whole map: { x, z, range }. */
export function wholeOf (map) {
  const mesh = map.grounds?.[0]
  if (!mesh) return null
  if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox()
  const { min, max } = mesh.geometry.boundingBox
  return { x: (min.x + max.x) / 2, z: (min.z + max.z) / 2, range: Math.hypot(max.x - min.x, max.z - min.z) / 2 }
}

/** From afar a shadow map covers the whole map and stands still: it is not drawn anew while the
 * camera moves, and keeps its sharpness while the camera comes nearer, down to where a smaller
 * one is clearly sharper. */
export const atMost = (want, whole) => (whole && whole.range > 0 && want.range >= WHOLE * whole.range ? whole : want)
export const WHOLE = 0.6
/** The texels of a shadow map that is made for the sake of its shaders. */
export const TRIAL = 16

export class CityLighting {
  constructor (scene, renderer, shadowSize = 4096) {
    this.renderer = renderer
    // where the fog is whole nothing is drawn, so it has the colour of what is behind
    this.fog = scene.fog = new THREE.Fog(0xe6eff2)
    this.setFog(fogOf(0))
    scene.background = new THREE.Color(0xe6eff2)
    const sun = this.sun = new THREE.DirectionalLight(0xfff5df, 1.98)
    sun.position.copy(direction).multiplyScalar(4700)
    scene.add(new THREE.HemisphereLight(0xd5eaff, 0x8299b5, 1.46), sun, sun.target)
    const size = Math.min(shadowSize, renderer.capabilities.maxTextureSize)
    sun.shadow.mapSize.set(size, size)
    sun.shadow.bias = -0.00009
    sun.shadow.normalBias = 0.26
    sun.shadow.radius = 1.4
    this.size = size
    this.receivers = []
    this.range = 0
    this.updates = 0
  }

  /** Shadow maps of a few texels, for a map that is only tried out; `small` false: the real ones. */
  tryOut (small) {
    const size = small ? TRIAL : this.size
    this.sun.shadow.mapSize.set(size, size)
  }

  // Ground and roads are unlit layers. Draw only the shadow on top of them,
  // reusing the actual flat or draped ground, including its trench stencil.
  attach (map, enabled) {
    this.detach()
    this.whole = wholeOf(map)
    if (!enabled || !map.solids.length) return
    this.solids = map.solids
    for (const mesh of this.solids) mesh.castShadow = mesh.receiveShadow = true
    const material = plainFog(new THREE.ShadowMaterial({
      color: 0x1c384b, opacity: 0.42, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
      stencilWrite: true, stencilWriteMask: 0, stencilRef: 1, stencilFunc: THREE.NotEqualStencilFunc
    }))
    for (const surface of map.grounds) {
      const receiver = new THREE.Mesh(surface.geometry, material)
      receiver.receiveShadow = true
      receiver.renderOrder = 500
      receiver.userData.of = surface
      this.receivers.push(receiver)
      map.group.add(receiver)
    }
    this.sun.castShadow = true
    Object.assign(this.renderer.shadowMap, { enabled: true, type: THREE.PCFShadowMap, autoUpdate: false })
    this.invalidate()
  }

  detach () {
    if (!this.sun.castShadow) return
    for (const mesh of this.solids) mesh.castShadow = mesh.receiveShadow = false
    this.solids = null
    for (const receiver of this.receivers) receiver.removeFromParent()
    this.receivers[0]?.material.dispose()
    this.receivers.length = 0
    this.sun.castShadow = false
    giveMap(this.renderer, this.sun.shadow)
    this.renderer.shadowMap.enabled = false
    this.renderer.shadowMap.needsUpdate = false
  }

  invalidate () {
    this.range = 0
  }

  /** Takes the renderer back when this scene is shown again after another used it. */
  resume () {
    const enabled = this.sun.castShadow
    Object.assign(this.renderer.shadowMap, { enabled, needsUpdate: false, ...(enabled && { type: THREE.PCFShadowMap, autoUpdate: false }) })
  }

  // Only a refresh needs the union of the eye and shadow camera volumes.
  // Three.js consumes the same index and instance buffers in both passes.
  refreshFrustum () {
    const { sun, renderer } = this
    if (!sun.castShadow || !renderer.shadowMap.needsUpdate) return null
    sun.target.updateMatrixWorld()
    sun.updateMatrixWorld()
    sun.shadow.updateMatrices(sun)
    return volumeOf(sun)
  }

  /** How far one sees: { near, far } of `fogOf` (fog.js). */
  setFog ({ near, far }) {
    Object.assign(this.fog, { near, far })
  }

  update (target, distance, visible = true) {
    const { sun } = this
    if (!visible || !sun.castShadow) return
    takeMap(this.renderer, sun.shadow)
    const { range, x, z } = atMost({ range: shadowRange(distance, this.range), x: target.x, z: target.z }, this.whole)
    target = middle.set(x, target.y, z)
    if (this.range === range && sun.target.position.distanceTo(target) < range / 4) return
    this.range = range
    toTexels(sun.target.position.copy(target), direction, 2 * range / sun.shadow.mapSize.x)
    sun.position.copy(sun.target.position).addScaledVector(direction, range * 2)
    const camera = sun.shadow.camera
    Object.assign(camera, { left: -range, right: range, top: range, bottom: -range, near: 1, far: range * 4 })
    camera.updateProjectionMatrix()
    this.renderer.shadowMap.needsUpdate = true
    this.updates++
  }
}
