import assert from 'node:assert/strict'
import test from 'node:test'
import { bakeConfirmation } from './area.js'
import './tools/words.mjs'

test('discarding extras requires confirmation even after agreeing to replace files', () => {
  const area = { extras_lost: true, replaces: ['demo/'] }
  assert.match(bakeConfirmation(area, false), /omits extras.*\nContinue without extras\?\n\nReplace these outputs\?\ndemo\//)
  assert.match(bakeConfirmation(area, true), /omits extras.*\nContinue without extras\?$/)
  assert.equal(bakeConfirmation({ ...area, replaces: [] }, false), bakeConfirmation(area, true))
})

test('safe bakes only confirm outstanding replacements', () => {
  assert.equal(bakeConfirmation({ replaces: [] }, false), '')
  assert.equal(bakeConfirmation({ replaces: ['demo/'] }, true), '')
  assert.equal(bakeConfirmation({ replaces: ['demo/'] }, false), 'Replace these outputs?\ndemo/')
})
