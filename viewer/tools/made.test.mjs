import test from 'node:test'
import assert from 'node:assert/strict'
import { findBrowser } from './cdp.mjs'
import { ROUND, changesOf, parseArgs, summed, told } from './made.mjs'

// What a change still makes, by its code. The list only gets shorter: a line nothing answers to any
// more has to go, and with the last one a change makes nothing.
const LEFT = {
  'shapes that one look alone draws': /^gl\.bufferData lean\.js:\d+ < draw/,
  'small textures of the model look, on a map without terrain': /^draw main\.js/
}

test('the round makes every one of the six changes once', () => {
  const pairs = ROUND.slice(1).map((to, k) => `${ROUND[k]} ${to}`)
  assert.equal(new Set(pairs).size, 6)
  assert.ok(pairs.every(pair => new Set(pair.split(' ')).size === 2))
})

test('what is made is put together by its size and its code, the largest first', () => {
  const [a, b] = [{ kind: 'buffer', size: '', bytes: 10, by: ['one a.js:1'] }, { kind: 'texture', size: '2 x 2', bytes: 16, by: ['two b.js:2'] }]
  const rows = summed([a, b, a])
  assert.deepEqual(rows.map(({ times, bytes }) => [times, bytes]), [[2, 20], [1, 16]])
  assert.match(told([{ from: 'plain', to: 'model', made: rows, held: 2e6 }]).join('\n'), /plain to model: 3 made, 0\.000 MB; 2\.0 MB on the card\n.*2 x buffer.*one a\.js:1/)
  assert.match(told([{ from: 'model', to: 'plain', made: [], held: 2e6 }])[0], /nothing made/)
})

test('an area names its file, and an unknown option is refused', () => {
  assert.equal(parseArgs(['--area', 'tokyo', '--light']).file, '/data/baked/tokyo.city.parquet')
  assert.throws(() => parseArgs(['--areas', 'tokyo']), /unknown option/)
  assert.throws(() => parseArgs([]), /is needed/)
})

let browser = null
try { browser = findBrowser() } catch { /* none here */ }

for (const light of [false, true]) {
  test(`a change of the look makes nothing on the card but what is left to do${light ? ', on a telephone' : ''}`, { skip: !browser && 'no browser' }, async t => {
    const [, ...changes] = await changesOf({ file: '/testdata/golden/full.city.parquet', flat: true, light, browser })
    const found = new Set()
    for (const { from, to, made } of changes) {
      for (const row of made) {
        const code = row.by.join(' < ')
        const left = Object.keys(LEFT).find(name => LEFT[name].test(code))
        assert.ok(left, `${from} to ${to} makes a ${row.kind} ${row.size} of ${row.bytes} bytes: ${code}`)
        found.add(left)
      }
    }
    assert.deepEqual([...found].sort(), Object.keys(LEFT).sort(), 'done, to be taken off LEFT')
    for (const name of found) t.diagnostic(`left: ${name}`)
    // a look holds the same whenever it is chosen, once every look has been there
    for (const look of new Set(ROUND)) {
      const held = changes.slice(1).filter(({ to }) => to === look).map(({ held }) => held)
      assert.ok(held.every(bytes => bytes === held[0]), `${look}: ${held.join(', ')} bytes on the card`)
    }
  })
}
