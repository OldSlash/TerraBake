// Tests of the search of a town (towns.js): what is asked, how a town is told, and answers that come late.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import './tools/words.mjs'
import { Search, asked, countries, enough, marked, told } from './towns.js'

const boston = { name: 'Boston', region: 'Massachusetts', country: 'US', lat: 42.35843, lon: -71.05977, people: 653833 }

test('two letters are asked for, or one sign of Chinese, Japanese or Korean', () => {
  for (const text of ['bo', 'bo ', 'бо', 'S-H', 'กร', '東', 'バ', '방', 'ㅂ']) assert.ok(enough(text), text)
  for (const text of ['', ' ', 'b', 'б', 'b-', '--']) assert.ok(!enough(text), text)
})

test('a country after a comma is read in English and in the language of the page', () => {
  assert.deepEqual(asked('Boston', 'en'), { name: 'Boston', countries: [] })
  // a browser may know a second pair of letters for a country (UK beside GB), which no town has
  assert.deepEqual(asked('boston, united k', 'en').countries.filter(c => c !== 'UK'), ['GB'])
  assert.deepEqual(asked('boston,vereinigte st', 'de'), { name: 'boston', countries: ['US'] })
  assert.deepEqual(asked('boston, united s', 'de').countries, ['US'])
  assert.deepEqual(asked('Paris, frankreich', 'en'), { name: 'Paris, frankreich', countries: [] })
  assert.ok(asked('san jose, cote d’iv', 'fr').countries.includes('CI'))
  assert.deepEqual(asked('boston, ', 'en'), { name: 'boston', countries: [] })
  assert.equal(asked('Ło\u0301dz\u0301', 'en').name, 'Łódź')
})

test('every country a browser can name has its letters, in every language of the page', () => {
  for (const code of ['en', 'de', 'ja', 'zh-Hant']) {
    const names = countries(code)
    assert.ok(names.size > 240, code)
    for (const letters of ['US', 'TH', 'JP', 'XK', 'GL']) assert.ok(names.get(letters), `${code} ${letters}`)
  }
  assert.equal(countries('de').get('JP'), 'Japan')
  assert.equal(countries('ja').get('TH'), 'タイ')
})

test('a town is told with its region and country, two that read the same with their positions', () => {
  const other = { ...boston, lat: 36, lon: 10 }
  const bare = { ...boston, region: null, country: 'GB' }
  assert.deepEqual(told([boston, bare], 'en').map(t => t.where), ['Massachusetts, United States', 'United Kingdom'])
  assert.equal(told([boston], 'de')[0].where, 'Massachusetts, Vereinigte Staaten')
  const both = told([boston, other, bare], 'en')
  assert.equal(both[0].where, 'Massachusetts, United States · 42.35843°\u00a0N,\u00a071.05977°\u00a0W')
  assert.equal(both[2].where, 'United Kingdom')
  assert.equal(new Set(both.map(t => t.where)).size, 3)
  assert.equal(both[1].town, other)
})

test('the arrows mark a line and go round', () => {
  assert.deepEqual([-1, 0, 2].map(at => marked(at, 'ArrowDown', 3)), [0, 1, 0])
  assert.deepEqual([-1, 0, 2].map(at => marked(at, 'ArrowUp', 3)), [2, 2, 1])
  assert.equal(marked(-1, 'ArrowDown', 0), -1)
})

/** A search with a clock and a server of the test: `run` ends the wait, `asks` holds what was asked. */
function made () {
  const shown = []
  const asks = []
  let waiting = null
  const search = new Search(what => new Promise((resolve, reject) => asks.push({ ...what, resolve, reject })), one => shown.push(one), {
    later: f => { waiting = f; return f },
    never: f => { if (waiting === f) waiting = null }
  })
  return { search, shown, asks, run: () => { const f = waiting; waiting = null; f?.() } }
}
const settle = () => new Promise(resolve => setImmediate(resolve))

test('a text is asked for when the typing pauses, and one too short not at all', async () => {
  const { search, shown, asks, run } = made()
  for (const text of ['b', 'bo', 'bos']) search.type(text)
  run()
  assert.deepEqual(asks.map(a => a.name), ['bos'])
  asks[0].resolve({ list: {}, towns: [boston] })
  await settle()
  assert.deepEqual(shown.at(-1), { text: 'bos', answer: { list: {}, towns: [boston] } })
  search.type('b')
  run()
  assert.equal(asks.length, 1)
  assert.deepEqual(shown.at(-1), { text: 'b', answer: null })
})

test('an answer to an older text is dropped, and an error of one too', async () => {
  const { search, shown, asks, run } = made()
  search.type('bo')
  run()
  search.type('bos')
  run()
  search.type('bost')
  run()
  asks[2].resolve('newest')
  await settle()
  asks[0].resolve('oldest')
  asks[1].reject(new Error('gone'))
  await settle()
  assert.deepEqual(shown.filter(one => one.answer || one.error), [{ text: 'bost', answer: 'newest' }])
  search.type('boston')
  run()
  search.end()
  asks[3].resolve('after the end')
  await settle()
  assert.ok(!shown.some(one => one.answer === 'after the end'))
})

test('an error of the text shown is told', async () => {
  const { search, shown, asks, run } = made()
  search.type('bo')
  run()
  const error = new Error('no server')
  asks[0].reject(error)
  await settle()
  assert.deepEqual(shown.at(-1), { text: 'bo', error })
})
