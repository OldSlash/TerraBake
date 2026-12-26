import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { Pool } from './pool.js'
import { lookNeeds } from './prepare.js'
import { openCity } from './reader.js'
import { fileOrigin } from './tiles.js'

// scene.js names three.js as the page's import map does
registerHooks({ resolve: (name, context, next) => next(name === 'three' ? new URL('./vendor/three/three.module.js', import.meta.url).href : name, context) })
const { keep } = await import('./scene.js')

const renderer = { getContext: () => ({}), initTexture () {}, getRenderTarget: () => null, setRenderTarget () {}, render () {} }

// a golden file prepared for a look, but for what lies on no map: { held, names }
async function prepared (file, style, light) {
  const data = readFileSync(new URL(`../testdata/golden/${file}.city.parquet`, import.meta.url))
  const buffer = data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength)
  const { header, groups } = openCity(buffer)
  const { unit_m: unit, settings } = header
  const origin = fileOrigin(header)
  const held = new Pool({ here: true }).open({
    files: [{ label: null, groups: groups.map(({ layer, length }) => ({ layer, length })), terrain: null }],
    unit, origin, extent: header.extent_m.map((v, k) => v - origin[k % 2] * unit), header: { unit_m: unit, settings },
    sizeM: 0, terrainStep: 20, nodes: 200000, ownSnow: null, workers: 1, light,
    params: { layers: null, indoor: false, hide: [], colour: 'default', treeSteps: { plain: 20, model: 8 } }
  }, { 'city:0': buffer })
  const names = lookNeeds(held.plan, { style, flow: style ? 2 : 0, markings: true }).filter(name => !/^natural\/(noise|canopy|leaves|material)$/.test(name))
  await held.want(names)
  return { held, names }
}

for (const style of [null, 'natural', 'model']) {
  for (const light of [false, true]) {
    test(`an area without a road goes to the card (${style || 'plain'}${light ? ', light' : ''})`, async () => {
      const { held, names } = await prepared('buildings', style, light)
      const roads = ['city/segments', style ? 'city/bridges' : 'plain/standing', ...(style === 'model' ? ['model/tracks'] : [])]
      for (const name of roads) assert.equal(held.get(name), null, name)
      const kept = new Map()
      const taken = names.filter(name => keep(held, kept, name, renderer))
      for (const name of [...roads, 'city/buildings']) assert.ok(taken.includes(name), name)
      assert.ok(kept.get('city/buildings').walls.isBufferGeometry)
    })
  }
  // each file holds one kind of thing and lacks all the others
  test(`an area that lacks other layers goes to the card (${style || 'plain'})`, async () => {
    for (const file of ['green', 'infrastructure', 'land_use', 'segments', 'walls', 'water']) {
      const { held, names } = await prepared(file, style, false)
      const kept = new Map()
      for (const name of names) assert.doesNotThrow(() => keep(held, kept, name, renderer), `${file}: ${name}`)
      assert.ok(kept.size > 0, file)
    }
  })
}
