import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from './vendor/three/three.module.js'
import { landscapeMaterial, landscapeSky, ReliefGrid } from './landscape.js'
import { parseParams } from './params.js'

test('landscape effects remain independent of the terrain input and shadows', () => {
  const p = parseParams('?water=1&relief=1&trees=0')
  assert.equal(p.terrain, null)
  assert.equal(p.shadows, false)
  assert.equal(p.water, true)
  assert.equal(p.relief, true)
  assert.equal(p.trees, false)
  const q = parseParams('?file=/data/baked/test/set.json&terrain=1&shadows=1')
  assert.equal(q.relief, false)
  assert.equal(q.water, false)
  assert.equal(q.trees, true)
})

test('one normal field spans adjacent tiles and is freed when disabled', () => {
  const surface = {
    nx: 5, ny: 3, step: 20, x0: -40, y0: -20,
    h: Float32Array.from({ length: 15 }, (_, i) => 300 + (i % 5) * 20 + Math.floor(i / 5) * 20)
  }
  const grid = new ReliefGrid(surface)
  assert.equal(grid.texture.value, null)
  grid.enable(true)
  const tex = grid.texture.value
  const { x, y, z, w } = grid.uv.value
  assert.equal(z, 0.5)
  assert.equal(w, 0.5)
  assert.equal(x, 1 / 100)
  assert.equal(y, -1 / 60)
  // Rising east and north gives a west/up/south normal in Three.js.
  const data = tex.image.data
  for (const i of [6, 7, 8]) assert.deepEqual([...data.slice(i * 4, i * 4 + 3)], [55, 201, 201])
  grid.enable(true)
  assert.equal(tex, grid.texture.value)
  let releases = 0
  tex.addEventListener('dispose', () => releases++)
  grid.enable(false)
  grid.enable(false)
  assert.equal(releases, 1)
  assert.equal(grid.texture.value, null)
})

test('the landscape normal texture respects the size cap even for wide sets', () => {
  const grid = new ReliefGrid({ nx: 4101, ny: 2, step: 10, x0: 0, y0: 0, h: new Float32Array(8202) })
  grid.enable(true)
  const image = grid.texture.value.image
  assert.ok(image.width <= 2048)
  assert.equal(image.height, 1)
  assert.deepEqual([...image.data.slice(-4)], [128, 255, 128, 128])
  grid.enable(false)
})

test('low terrain uses a distinct shader only if all drawn vertices fit the bound', () => {
  const grid = new ReliefGrid({ nx: 2, ny: 2, step: 10, x0: 0, y0: 0, h: new Float32Array(4) })
  grid.enable(true)
  for (const kind of ['land', 'ground', 'meadow', 'forest']) {
    const keys = []
    for (const top of [160, 161, 3000]) {
      const g = new THREE.BufferGeometry()
      g.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 0, 0, 10, 20, top, 0], 3))
      const m = new THREE.MeshBasicMaterial()
      const original = m.customProgramCacheKey()
      landscapeMaterial(m, kind, [0, 0], false, grid, g)
      assert.equal(g.boundingBox, null)
      m.setDetail(true)
      keys.push(m.customProgramCacheKey())
      const shader = { uniforms: {}, vertexShader: '#include <begin_vertex>', fragmentShader: '#include <color_fragment>' }
      m.onBeforeCompile(shader)
      assert.equal(shader.fragmentShader.includes('#define LOW_TERRAIN'), top === 160)
      assert.equal(shader.uniforms.reliefNormals, grid.texture)
      m.setDetail(false)
      assert.equal(m.customProgramCacheKey(), original)
      const plain = { uniforms: {}, vertexShader: 'vertex', fragmentShader: 'fragment' }
      m.onBeforeCompile(plain)
      assert.equal(plain.uniforms.reliefNormals, grid.texture)
      assert.equal(plain.uniforms.reliefUv, grid.uv)
      assert.equal(plain.fragmentShader, 'fragment')
      assert.equal(plain.vertexShader, 'vertex')
      m.setDetail(true)
      assert.equal(m.customProgramCacheKey(), keys.at(-1))
    }
    assert.notEqual(keys[0], keys[1])
    assert.equal(keys[1], keys[2])
  }
  grid.enable(false)
})

test('reverting the effect restores the plain material and sky', () => {
  const m = new THREE.MeshBasicMaterial({ vertexColors: true })
  const original = m.customProgramCacheKey()
  landscapeMaterial(m, 'water', [1234, 456], false)
  assert.equal(m.customProgramCacheKey(), original)
  m.setDetail(true)
  const shader = { uniforms: {}, vertexShader: '#include <begin_vertex>', fragmentShader: '#include <color_fragment>' }
  m.onBeforeCompile(shader)
  assert.deepEqual(shader.uniforms.landscapeOrigin.value.toArray(), [1234, -456])
  assert.ok(!shader.fragmentShader.includes('reliefNormals'))
  m.setDetail(false)
  assert.equal(m.customProgramCacheKey(), original)
  const scene = new THREE.Scene()
  const bg = scene.background = new THREE.Color()
  const sky = landscapeSky(scene)
  sky(true)
  assert.ok(scene.background.isDataTexture)
  sky(false)
  assert.equal(scene.background, bg)
})
