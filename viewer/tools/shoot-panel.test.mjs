import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseArgs } from './shoot-panel.mjs'

test('the arguments: all areas by default, widths from wide to narrow, wrong ones refused', () => {
  assert.deepEqual([parseArgs([]).towns, parseArgs(['--towns']).towns], [false, true])
  const { areas, widths, ratio, check } = parseArgs([])
  assert.deepEqual([areas.length, widths[0], widths.at(-1), ratio, check], [5, 1500, 2.5, 1, false])
  const args = parseArgs(['--areas', 'tokyo,boston', '--widths', '5,200,20', '--ratio', '1.5', '--with', 'grid', '--check'])
  assert.deepEqual([args.areas, args.widths, args.ratio, args.with, args.check], [['tokyo', 'boston'], [200, 20, 5], 1.5, 'grid', true])
  for (const wrong of [['tokyo'], ['--area', 'tokyo'], ['--widths'], ['--widths', '5,x'], ['--ratio', '0'], ['--with', 'area']]) assert.throws(() => parseArgs(wrong), Error, wrong.join(' '))
})
