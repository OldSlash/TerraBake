import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from './vendor/three/three.module.js'
import { DECKS, LEAST_PX, ROOM, before, besides, onDecks, setBesides, shareAlong, thin, thinMaterial, thinned, withBesides } from './thin.js'

test('what is as wide as the least is left as it is, what is narrower is widened to it and paler', () => {
  assert.deepEqual(thinned(LEAST_PX), { wider: 1, share: 1 })
  assert.deepEqual(thinned(40), { wider: 1, share: 1 })
  let before = 1
  for (const pixels of [1.2, 0.8, 0.4, 0.1, 0.02]) {
    const { wider, share } = thinned(pixels)
    assert.ok(Math.abs(wider * pixels - LEAST_PX) < 1e-12)
    // steadily paler, but never less than its own share of the pixels it is drawn on
    assert.ok(share < before && share >= pixels / LEAST_PX)
    before = share
  }
})

test('an end that runs out into a wedge fades at its tip alone', () => {
  // a deck 60 pixels wide whose cut brings its two edges together
  for (const tip of [0, 0.02, 0.5]) {
    assert.ok(shareAlong(tip, 60, 0) < 0.6)
    for (const t of [0.03, 0.1, 0.5, 1]) assert.equal(shareAlong(tip, 60, t), 1)
  }
  // and one that is narrower than a pixel everywhere is as pale as it was
  assert.equal(shareAlong(0.4, 0.4, 0.5), thinned(0.4).share)
  // the shader hands on a width, and no share, from vertex to vertex
  const shader = { uniforms: {}, vertexShader: 'void main() {\n vec4 p = vec4( position, 1.0 );\n}', fragmentShader: 'void main() {\n gl_FragColor = vec4(1.);\n}' }
  thin(shader)
  assert.doesNotMatch(shader.vertexShader, /vThin = pow\(wider/)
  assert.match(shader.vertexShader, /vThin = max\(wide \/ 1\.5000, \.01\)/)
})

test('a road at the height of the eye, seen from its edge, does not grow into a sheet', () => {
  const shader = { uniforms: {}, vertexShader: 'void main() {\n vec4 p = vec4( position, 1.0 );\n}', fragmentShader: 'void main() {\n gl_FragColor = vec4(1.);\n}' }
  thin(shader)
  const text = shader.vertexShader.match(/float wider = (.*);/)[1].replaceAll('vRibbon.x', 'half').replaceAll('from.z', 'z')
  const wider = new Function('wide', 'half', 'z', `const clamp = (v, a, b) => Math.min(b, Math.max(a, v)), max = Math.max; return ${text}`)
  // 7 m wide, 300 m away and thinner than a thousandth of a pixel: 15 m to either side at most
  assert.ok(Math.abs(3.5 * wider(0.0001, 3.5, -300) - 15) < 1e-9)
  // from above it grows as it did, near and far
  for (const [wide, z] of [[0.5, -2000], [0.1, -9000], [1.4, -700]]) assert.ok(Math.abs(wide * wider(wide, 3.5, z) - LEAST_PX) < 1e-9)
  assert.equal(wider(40, 3.5, -20), 1)
  assert.equal(wider(0.0001, 3.5, -2), 1, 'nor does it get narrower')
})

// the texts of a shader that are JavaScript as well
const camera = new THREE.PerspectiveCamera(50, 16 / 9, 5, 50000)
const projectionMatrix = [0, 1, 2, 3].map(c => camera.projectionMatrix.elements.slice(4 * c, 4 * c + 4))
const clip = z => ({ z: projectionMatrix[2][2] * z + projectionMatrix[3][2], w: -z })

test('a wall that reaches behind the eye is cut by the near plane where it was', () => {
  const text = new Function('gl_Position', 'projectionMatrix', before('15.', DECKS.part))
  const moved = z => { const at = clip(z); text(at, projectionMatrix); return at }
  // where on its way from before the eye to behind it an edge meets the near plane
  const cut = (a, b) => (a.z + a.w) / (a.z + a.w - b.z - b.w)
  assert.ok(Math.abs(cut(moved(-300), moved(40)) - cut(clip(-300), clip(40))) < 1e-4)
  for (const z of [-20, -300, -9000]) assert.ok(moved(z).z < clip(z).z, 'it stands before the other')
})

test('an edited material keeps a short name of its own', () => {
  const material = onDecks(new THREE.MeshBasicMaterial())
  assert.equal(material.customProgramCacheKey(), 'decks|')
  assert.equal(thinMaterial(material).customProgramCacheKey(), 'thin|decks|')
})

test('a road is pulled toward the eye, but not past the near plane', () => {
  const text = new Function('mvPosition', 'projectionMatrix', `const length = v => Math.hypot(v.x, v.y, v.z), min = Math.min; mvPosition.xyz = mvPosition; ${ROOM.replace('float near', 'let near').replace('float room', 'let room')} return room`)
  const room = z => text({ x: 0, y: 0, z }, projectionMatrix)
  assert.ok(room(-6) > 0 && 6 - room(-6) > 5)
  assert.equal(room(-1000), 500)
  assert.equal(room(1000), 500, 'behind the eye as ever')
})

test('a vertex reads the one before and the one after it from the same buffer', () => {
  const positions = Float32Array.from({ length: 12 }, (_, k) => k)
  const geometry = new THREE.BufferGeometry()
  const buffer = setBesides(geometry, 'position', besides(positions, 3), 3)
  const { position, positionBefore, positionAfter } = geometry.attributes
  assert.ok([position, positionBefore, positionAfter].every(a => a.data === buffer))
  for (let v = 0; v < 4; v++) assert.deepEqual([position.getX(v), position.getY(v), position.getZ(v)], [3 * v, 3 * v + 1, 3 * v + 2])
  assert.deepEqual([positionAfter.getX(0), positionBefore.getX(1), positionBefore.getX(0)], [3, 0, 0])
  const ribbons = withBesides({ triangles: 2, positions, asides: new Int16Array(16), index: Uint32Array.of(0, 1, 2, 1, 3, 2) })
  assert.deepEqual([ribbons.positions.length, ribbons.asides.length, ribbons.beside], [18, 24, true])
  assert.deepEqual(withBesides({ triangles: 0 }), { triangles: 0 })
})

test('the edit takes the place of a vertex wherever the shader names it, and of nothing else', () => {
  const shader = { uniforms: {}, vertexShader: 'void main() {\n vec4 p = vec4( position, 1.0 ); vec3 q = light.position; float positions;\n}', fragmentShader: 'void main() {\n gl_FragColor = vec4(1.);\n}' }
  thin(shader)
  const main = shader.vertexShader.slice(shader.vertexShader.indexOf('void thinMain'))
  assert.match(main, /vec4\( thinPlace, 1\.0 \); vec3 q = light\.position; float positions;/)
  assert.equal(shader.vertexShader.split('void main() {').length, 2)
  assert.match(shader.fragmentShader, /if \(vThin < 1\.\) gl_FragColor\.a \*= pow\(/)
})
