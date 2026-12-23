// City lighting is independent of the bake, file reader and camera controls.
import * as THREE from './vendor/three/three.module.js'

export const palette = { ground: 0xe1e4df, water: 0x52adc0, green: 0x9dd8b6, land: 0xd6ece7 }
const direction = new THREE.Vector3(-2600, 3500, 1760).normalize()

// Keep a fixed shadow projection during small camera moves. Change scale by
// powers of two, with hysteresis so a slow zoom does not thrash at the boundary.
export function shadowRange (distance, previous = 0) {
  const desired = Math.max(2250, 1.36 * distance)
  if (previous >= desired && previous < distance * 1.36 * 2.2) return previous
  return 2250 * 2 ** Math.ceil(Math.log2(desired / 2250))
}

export class CityLighting {
  constructor (scene, renderer, shadowSize = 4096) {
    this.renderer = renderer
    this.fog = scene.fog = new THREE.Fog(0xdbebf1)
    scene.background = new THREE.Color(0xe6eff2)
    const sun = this.sun = new THREE.DirectionalLight(0xfff5df, 1.98)
    sun.position.copy(direction).multiplyScalar(4700)
    scene.add(new THREE.HemisphereLight(0xd5eaff, 0x8299b5, 1.46), sun, sun.target)
    const size = Math.min(shadowSize, renderer.capabilities.maxTextureSize)
    sun.shadow.mapSize.set(size, size)
    sun.shadow.bias = -0.00009
    sun.shadow.normalBias = 0.26
    sun.shadow.radius = 1.4
    this.receivers = []
    this.range = 0
    this.updates = 0
  }

  // Ground and roads are unlit layers. Draw only the shadow on top of them,
  // reusing the actual flat or draped ground, including its trench stencil.
  attach (map, enabled) {
    this.detach()
    if (!enabled || !map.solids.length) return
    this.solids = map.solids
    for (const mesh of this.solids) mesh.castShadow = mesh.receiveShadow = true
    const material = new THREE.ShadowMaterial({
      color: 0x1c384b, opacity: 0.42, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
      stencilWrite: true, stencilWriteMask: 0, stencilRef: 1, stencilFunc: THREE.NotEqualStencilFunc
    })
    map.ground.traverse(surface => {
      if (!surface.isMesh) return
      const receiver = new THREE.Mesh(surface.geometry, material)
      receiver.receiveShadow = true
      receiver.renderOrder = 500
      this.receivers.push(receiver)
      map.group.add(receiver)
    })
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
    this.sun.shadow.dispose()
    this.sun.shadow.map = null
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
    return sun.shadow.getFrustum()
  }

  update (target, distance, visible = true) {
    this.fog.near = distance * 1.12 + 70
    this.fog.far = distance * 2.58 + 400
    const { sun } = this
    if (!visible || !sun.castShadow) return
    const range = shadowRange(distance, this.range)
    if (this.range === range && sun.target.position.distanceTo(target) < range / 4) return
    this.range = range
    sun.target.position.copy(target)
    sun.position.copy(target).addScaledVector(direction, range * 2)
    const camera = sun.shadow.camera
    Object.assign(camera, { left: -range, right: range, top: range, bottom: -range, near: 1, far: range * 4 })
    camera.updateProjectionMatrix()
    this.renderer.shadowMap.needsUpdate = true
    this.updates++
  }
}
