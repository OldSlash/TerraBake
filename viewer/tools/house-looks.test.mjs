// Whether the houses the GLB export is held to are of the rules the viewer has now, and its textures too.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { FILE, rulesOf } from './house-looks.mjs'
import { LANES, differing, makeTextures } from './glb-textures.mjs'

test('the houses in glb/tests are of the rules of now', () => {
  const { rules, houses } = JSON.parse(readFileSync(FILE, 'utf8'))
  assert.equal(rules, rulesOf(), 'run node viewer/tools/house-looks.mjs, and make the change in glb/src/looks/houses.rs too')
  assert.ok(houses.length > 1000)
})

test('the textures of the GLB are what the viewer\'s patterns give', () => {
  const textures = makeTextures()
  assert.deepEqual(differing(textures), [], 'run node viewer/tools/glb-textures.mjs')
  for (const { name } of LANES) assert.ok(textures[`natural-${name}`])
})
