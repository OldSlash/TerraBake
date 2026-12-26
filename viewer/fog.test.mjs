import test from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from './vendor/three/three.module.js'
import { DEFAULT_FOG_M, LEAST_M, MOST_M, SLIDER, farPlane, fogAt, fogOf, inFog, isFog, placeOf, plainFog } from './fog.js'
import { HeldView, viewPoints } from './visibility.js'

test('the fog stays where it is while the camera comes nearer to what it looks at', () => {
  for (const distance of [5, 50, 300, 750]) assert.deepEqual(fogOf(1500, distance, 100), { near: 750, far: 1500 })
})

test('from afar and from high up the fog begins no nearer than the target and the ground', () => {
  for (const [distance, height] of [[2000, 400], [17000, 12000], [40, 3000]]) {
    const { near, far } = fogOf(1500, distance, height)
    assert.ok(near >= distance && near >= height && far > near)
  }
})

test('nothing is drawn beyond whole fog; without fog all is', () => {
  const fog = fogOf(1500, 200, 50)
  assert.ok(isFog(fog))
  assert.equal(farPlane(fog, 200), 1500)
  const none = fogOf(0, 200, 50)
  assert.ok(!isFog(none) && none.near > 1e6)
  assert.equal(farPlane(none, 200), 50000)
  assert.equal(farPlane(none, 10000), 200000)
})

test('the slider goes from the least distance by round numbers to no fog', () => {
  assert.equal(fogAt(0), LEAST_M)
  assert.equal(fogAt(SLIDER), 0)
  assert.equal(placeOf(0), SLIDER)
  let last = 0
  for (let place = 0; place < 96; place += 0.5) {
    const m = fogAt(place)
    assert.ok(m >= last && m % 50 === 0 && m <= MOST_M, `${place}: ${m}`)
    last = m
  }
  for (const m of [LEAST_M, DEFAULT_FOG_M, 3000, 8000, MOST_M]) assert.equal(fogAt(placeOf(m)), m)
  // from the address may come any other
  for (const m of [100, 90000]) assert.ok(fogAt(placeOf(m)) > 0)
})

test('a material takes the fog of a look once, after its own edits', () => {
  const material = new THREE.MeshBasicMaterial()
  material.onBeforeCompile = shader => { shader.fragmentShader += '// own\n' }
  assert.equal(plainFog(material), material)
  const edit = material.onBeforeCompile
  plainFog(material)
  inFog(material, 'other', {})
  assert.equal(material.onBeforeCompile, edit)
  const shader = { uniforms: {}, vertexShader: '#include <fog_vertex>', fragmentShader: '#include <fog_fragment>\n' }
  material.onBeforeCompile(shader)
  assert.ok(shader.fragmentShader.includes('behind') && shader.fragmentShader.endsWith('// own\n') && shader.uniforms.skyOn)
  assert.ok(!shader.vertexShader.includes('#include'))
})

test('a held view reaches a little past the far plane, and no longer holds when the fog comes nearer', () => {
  const camera = new THREE.PerspectiveCamera(45, 1.6, 1, 8000)
  camera.position.set(0, 100, 0)
  const look = turn => {
    camera.lookAt(500 * Math.sin(turn), 0, -500 * Math.cos(turn))
    camera.updateProjectionMatrix()
    camera.updateMatrixWorld()
    return viewPoints(camera)
  }
  look(0)
  const view = new HeldView(camera, 510)
  assert.ok(view.frustum.containsPoint(new THREE.Vector3(0, 0, -8000)) && !view.frustum.containsPoint(new THREE.Vector3(0, 0, -9500)))
  assert.ok(view.holds(camera, 510, look(0.05)))
  camera.far = 1500
  assert.equal(view.holds(camera, 510, look(0)), false)
})
