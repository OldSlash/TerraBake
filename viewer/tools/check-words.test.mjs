// Tests of tools/check-words.mjs: its options, and that what it measures with (fits.js) finds words made too
// long on purpose. The second is skipped where no browser is found.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { findBrowser, openPage, startBrowser } from './cdp.mjs'
import { SIZES, parseArgs } from './check-words.mjs'
import { faults } from './fits.js'
import { LANGUAGES } from './words.mjs'

test('without options every language is looked at in every window', () => {
  const args = parseArgs([])
  assert.deepEqual(args.languages, Object.keys(LANGUAGES))
  assert.deepEqual(args.widths, SIZES.map(([width]) => width))
  assert.deepEqual(parseArgs(['--languages', 'de,fi', '--widths', '375', '--pages', 'map']).widths, [375])
  assert.throws(() => parseArgs(['--languages', 'xx']), /no language xx/)
  assert.throws(() => parseArgs(['--widths', '400']), /widths are/)
  assert.throws(() => parseArgs(['--pages', 'other']), /pages are/)
  assert.throws(() => parseArgs(['--lang', 'de']), /unknown option --lang/)
})

let browser = null
try {
  browser = findBrowser()
} catch { /* none is installed */ }

test('words that do not fit are found, and those that fit are not', { skip: !browser && 'no browser is installed' }, async t => {
  const own = await startBrowser(browser)
  t.after(() => own.close())
  const page = await openPage(own.port)
  await page.send('Page.enable')
  await page.send('Emulation.setDeviceMetricsOverride', { width: 400, height: 300, deviceScaleFactor: 1, mobile: false })
  const { frameTree } = await page.send('Page.getFrameTree')
  const found = async html => {
    await page.send('Page.setDocumentContent', { frameId: frameTree.frame.id, html: `<!doctype html><style>body { margin: 0; font: 14px sans-serif } button { padding: 4px }</style>${html}` })
    const { result } = await page.send('Runtime.evaluate', { expression: `(${faults})()`, returnByValue: true })
    return [...new Set(result.value.map(fault => fault.kind))].sort()
  }
  const box = (style, text, tag = 'div') => `<${tag} style="${style}">${text}</${tag}>`
  assert.deepEqual(await found(box('', 'Roads', 'button') + box('', 'A line of words that may well take two lines of the window, since it is long', 'p')), [])
  assert.deepEqual(await found(box('width: 50px; white-space: nowrap', 'Straßenbeleuchtung', 'button')), ['out'])
  assert.deepEqual(await found(box('width: 50px; overflow: hidden; white-space: nowrap', 'Straßenbeleuchtung')), ['cut'])
  assert.deepEqual(await found(box('width: 60px; overflow-wrap: anywhere', 'Straßenbeleuchtung')), ['split'])
  assert.deepEqual(await found(box('position: absolute; left: 10px; top: 10px', 'Roads') + box('position: absolute; left: 20px; top: 12px', 'Water')), ['over'])
  assert.deepEqual(await found('<div style="display: flex">' + box('padding: 0; border: 0', 'Roads', 'button').repeat(2)), ['near'])
  assert.deepEqual(await found(box('position: absolute; left: 380px; top: 10px; white-space: nowrap', 'Straßen')), ['window'])
  assert.deepEqual(await found('<input style="width: 60px" placeholder="35.685, 139.753 or a link of a map">'), ['hint'])
  // the rest of a box that scrolls can be reached
  assert.deepEqual(await found(box('height: 40px; overflow-y: auto', 'word '.repeat(300))), [])
})
