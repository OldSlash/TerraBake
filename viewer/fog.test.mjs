import test from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from './vendor/three/three.module.js'
import { FULL, farPlane, fogOf, inFog, plainFog, roundly } from './fog.js'
import { HeldView, viewPoints } from './visibility.js'

test('the fog stays where it is while the camera comes nearer to what it looks at', () => {
  for (const distance of [5, 50, 200, 375]) assert.deepEqual(fogOf(FULL, distance, 100), { near: 750, far: 1500 })
})

test('from afar and from high up the fog begins well behind the target and the ground', () => {
  for (const [distance, height] of [[1250, 680], [2000, 400], [17000, 12000], [40, 3000]]) {
    const { near, far } = fogOf(FULL, distance, height)
    assert.ok(near >= 2 * distance && near >= 2.5 * height && far > near)
  }
})

test('less fog lies farther off, alike from every distance, and never nearer than all of it', () => {
  for (const [distance, height] of [[5, 2], [400, 100], [1250, 680], [9000, 6000], [40, 3000]]) {
    const { far } = fogOf(FULL, distance, height)
    assert.equal(fogOf(50, distance, height).far, 2 * far)
    let last = 0
    for (let percent = FULL; percent > 0; percent--) {
      const now = fogOf(percent, distance, height).far
      assert.ok(now > last && now >= far)
      last = now
    }
  }
})

test('nothing is drawn beyond whole fog; without fog all is', () => {
  assert.equal(farPlane(fogOf(FULL, 200, 50), 200), 1500)
  const none = fogOf(0, 200, 50)
  assert.ok(none.near > 1e6)
  assert.equal(farPlane(none, 200), 50000)
  assert.equal(farPlane(none, 10000), 200000)
  // a trace of fog does not put it farther off than without
  assert.equal(farPlane(fogOf(1, 200, 50), 200), 50000)
})

test('a distance is told to two figures or so', () => {
  assert.deepEqual([1500, 1537, 4980, 12400].map(roundly), [1500, 1500, 5000, 12000])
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
