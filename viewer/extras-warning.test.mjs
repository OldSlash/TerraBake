import assert from 'node:assert/strict'
import test from 'node:test'
import { bakeConfirmation } from './area.js'

test('discarding extras requires confirmation even after agreeing to replace files', () => {
  const area = { extras_warning: 'Keep tiles to retain optional fields.', replaces: ['demo/'] }
  assert.match(bakeConfirmation(area, false), /Keep tiles.*\nContinue without extras\?\n\nReplace these outputs\?\ndemo\//)
  assert.equal(bakeConfirmation(area, true), area.extras_warning + '\nContinue without extras?')
  assert.equal(bakeConfirmation({ ...area, replaces: [] }, false), bakeConfirmation(area, true))
})

test('safe bakes only confirm outstanding replacements', () => {
  assert.equal(bakeConfirmation({ replaces: [] }, false), '')
  assert.equal(bakeConfirmation({ replaces: ['demo/'] }, true), '')
  assert.equal(bakeConfirmation({ replaces: ['demo/'] }, false), 'Replace these outputs?\ndemo/')
})
