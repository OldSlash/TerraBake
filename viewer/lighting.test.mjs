import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from './vendor/three/three.module.js'
import { CityLighting, TRIAL, dropMaps, giveMap, shadowRange, takeMap } from './lighting.js'
import { flightOffset } from './motion.js'
import { parseParams } from './params.js'

function fixture () {
  const gl = { framebufferTexture2D () {}, deleteTexture () {} }
  const renderer = { shadowMap: { enabled: false }, capabilities: { maxTextureSize: 2048 }, initRenderTarget () {}, getContext: () => gl, properties: { get: () => ({}) }, state: { bindFramebuffer () {} } }
  const light = new CityLighting(new THREE.Scene(), renderer)
  const group = new THREE.Group()
  const ground = new THREE.Group()
  ground.add(new THREE.Mesh(), new THREE.Mesh())
  const solid = new THREE.Mesh()
  group.add(ground, solid)
  return { light, renderer, map: { grounds: ground.children, group, solids: [solid] }, solid }
}

test('shadows are opt-in and unavailable without casters', () => {
  const { light, map, renderer } = fixture()
  assert.equal(parseParams('?shadows=1&still=1').shadows, true)
  assert.equal(parseParams('?shadows=0').shadows, false)
  light.attach(map, parseParams('').shadows)
  light.update(new THREE.Vector3(), 1000)
  assert.equal(light.updates, 0)
  light.setFog({ near: 750, far: 1500 })
  assert.deepEqual([light.fog.near, light.fog.far], [750, 1500])
  light.attach({ ...map, solids: [] }, true)
  assert.equal(renderer.shadowMap.enabled, false)
  assert.equal(light.sun.shadow.map, null)
})

test('shadow receivers reuse terrain and detach without freeing shared geometry', () => {
  const { light, map, solid, renderer } = fixture()
  light.attach(map, true)
  assert.equal(solid.castShadow, true)
  assert.equal(light.receivers.length, 2)
  assert.equal(light.receivers[1].geometry, map.grounds[1].geometry)
  assert.equal(light.sun.shadow.mapSize.x, 2048)
  const target = light.sun.shadow.map = new THREE.WebGLRenderTarget()
  let disposed = 0
  target.addEventListener('dispose', () => disposed++)
  light.receivers[0].geometry.addEventListener('dispose', () => assert.fail('shared geometry disposed'))
  light.attach(map, false)
  assert.equal(light.sun.shadow.map, null)
  // left over: another light takes it, and only then it is let go of
  const { shadow } = new CityLighting(new THREE.Scene(), renderer).sun
  shadow.mapSize.set(target.width, target.height)
  target.depthTexture = new THREE.DepthTexture()
  takeMap(renderer, shadow)
  assert.equal(shadow.map, target)
  assert.equal(dropMaps(renderer), false)
  light.attach(map, true)
  light.sun.shadow.map = target
  light.detach()
  assert.equal(disposed, 0)
  assert.equal(dropMaps(renderer), true)
  assert.equal(disposed, 1)
  assert.equal(solid.receiveShadow, false)
  assert.equal(map.group.children.length, 2)
  assert.equal(renderer.shadowMap.enabled, false)
})

test('small motions reuse shadows and moving, zooming or replacing tiles invalidates them', () => {
  const { light, map } = fixture()
  const v = new THREE.Vector3()
  light.attach(map, true)
  light.update(v, 1000)
  light.update(v.setX(10), 900)
  assert.equal(light.updates, 1)
  light.update(v.setX(800), 900)
  light.update(v, 4000)
  assert.equal(light.updates, 3)
  light.invalidate()
  light.update(v, 4000, false)
  assert.equal(light.updates, 3)
  light.update(v, 4000)
  light.attach(map, true)
  light.update(v, 4000)
  assert.equal(light.updates, 5)
  assert.equal(shadowRange(1000, 4500), 2250)
  assert.equal(shadowRange(1600, 4500), 4500)
  assert.equal(shadowRange(3200, 9000), 9000)
})

test('flight starts at the original pose and ends above the ground', () => {
  const start = new THREE.Spherical(800, 1.2, -0.48)
  assert.deepEqual(flightOffset(start, 500, 0), start)
  const middle = flightOffset(start, 500, 0.5)
  assert.ok(middle.radius > 500 && middle.radius < 800)
  const end = flightOffset(start, 500, 1)
  assert.equal(end.radius, 500)
  assert.ok(end.phi > 0 && end.phi < Math.PI / 2)
})

test('a shadow map stays for the next look, one tried out does not', () => {
  const { renderer } = fixture()
  const maps = [2048, TRIAL].map(size => {
    const map = new THREE.WebGLRenderTarget(size, size)
    map.depthTexture = new THREE.DepthTexture()
    return map
  })
  const gone = []
  for (const map of maps) {
    map.addEventListener('dispose', () => gone.push(map.width))
    giveMap(renderer, { map })
  }
  assert.equal(dropMaps(renderer), true)
  assert.deepEqual(gone, [TRIAL])
  assert.equal(dropMaps(renderer), false)
  const shadow = { map: null, mapSize: new THREE.Vector2(2048, 2048) }
  takeMap(renderer, shadow)
  assert.equal(shadow.map, maps[0])
})
