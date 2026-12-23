// Tests of the page of maps (maps.js, shell.js): what is worked out without a page.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { sumOf } from './maps.js'
import { rememberLook, rememberedLook } from './shell.js'

const storage = (kept = {}) => ({ getItem: k => kept[k] ?? null, setItem: (k, v) => { kept[k] = String(v) } })

test('maps open in the natural look until another is chosen', () => {
  const box = storage()
  assert.equal(rememberedLook(box), 'natural')
  rememberLook('model', box)
  assert.equal(rememberedLook(box), 'model')
  rememberLook(null, box)
  assert.equal(rememberedLook(box), null)
  assert.equal(rememberedLook(storage({ 'terrabake.look': 'gone' })), 'natural')
})

test('a refused storage is no error', () => {
  const refused = { getItem () { throw new Error('refused') }, setItem () { throw new Error('refused') } }
  rememberLook('model', refused)
  assert.equal(rememberedLook(refused), 'natural')
})

test('the sum of a text and of its bytes tells a change', () => {
  assert.equal(sumOf('abc'), '1a47e90b')
  assert.equal(sumOf(Uint8Array.of(97, 98, 99)), sumOf('abc'))
  assert.notEqual(sumOf('abd'), sumOf('abc'))
})
