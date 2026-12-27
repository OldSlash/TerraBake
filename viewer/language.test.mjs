// Tests of the languages (language.js, words/): how a page finds its own, and that every translation is
// whole.
import { readFileSync, readdirSync } from 'node:fs'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Told, languageOf, matching, number, say, toldBy, useWords, withLanguage } from './language.js'
import { LANGUAGES, wordsOf } from './tools/words.mjs'

const CODES = Object.keys(LANGUAGES)
const english = wordsOf('en')
const file = name => readFileSync(new URL(name, import.meta.url), 'utf8')

// ------------------------------------------------------------------ which language

test('a language is found in any case of letters and by its first part, Chinese by its script', () => {
  const found = { de: 'de', 'PT-br': 'pt-BR', pt: 'pt', 'pt-AO': 'pt', 'de-AT': 'de', 'zh-hant': 'zh-Hant', 'zh-TW': 'zh-Hant', 'zh-HK': 'zh-Hant', 'zh-Hant-HK': 'zh-Hant', zh: 'zh-Hans', 'zh-CN': 'zh-Hans', 'zh-Hans-SG': 'zh-Hans', en_US: 'en' }
  for (const [asked, code] of Object.entries(found)) assert.equal(matching(CODES, asked), code, asked)
  for (const asked of ['xx', '', 'is', null]) assert.equal(matching(CODES, asked), null)
})

test('the address goes before the choice kept, that before the browser, and English comes last', () => {
  const browser = ['is', 'hu-HU', 'en']
  assert.equal(languageOf(CODES, { lang: 'pt-BR', kept: 'pl', browser }), 'pt-BR')
  assert.equal(languageOf(CODES, { lang: 'xx', kept: 'pl', browser }), 'en')
  assert.equal(languageOf(CODES, { kept: 'ko', browser }), 'ko')
  assert.equal(languageOf(CODES, { kept: 'gone', browser }), 'hu')
  assert.equal(languageOf(CODES, { browser }), 'hu')
  assert.equal(languageOf(CODES, { browser: ['is'] }), 'en')
})

test('a picture is English on every computer unless its address says otherwise', () => {
  assert.equal(languageOf(CODES, { still: true, kept: 'ko', browser: ['de'] }), 'en')
  assert.equal(languageOf(CODES, { still: true, lang: 'fr', browser: ['de'] }), 'fr')
})

test('the links of a page carry on the language its address gave', () => {
  assert.equal(withLanguage('?dir=../x/', '?lang=fr&file=a'), '?dir=../x/&lang=fr')
  assert.equal(withLanguage('/viewer/index.html', '?lang=zh-Hant'), '/viewer/index.html?lang=zh-Hant')
  assert.equal(withLanguage('?bake=1', '?file=a'), '?bake=1')
})

// ------------------------------------------------------------------ the words

test('a text takes its values, numbers as the language writes them, and the form of its number', () => {
  useWords('pl', { tiles: { one: '{count} kafelek', few: '{count} kafelki', many: '{count} kafelków', other: '{count} kafelka' }, step: 'krok {step} m' })
  assert.deepEqual([1, 3, 5, 22, 1.5].map(count => say('tiles', { count })), ['1 kafelek', '3 kafelki', '5 kafelków', '22 kafelki', '1,5 kafelka'])
  assert.equal(say('step', { step: 0.25 }), 'krok 0,25 m')
  assert.equal(say('missing'), 'missing')
  useWords('en', english)
  assert.equal(say('address.no_views', { area: '{view}' }), 'There are no views for area "{view}".')
  assert.equal(number(13323288, { grouped: true }), '13,323,288')
  assert.equal(number(5.38931, { digits: 1 }), '5.4')
})

test('an error is told in the language of the page, with the reason under a sentence where it is not', () => {
  assert.equal(toldBy(new Told('Es fehlt.')), 'Es fehlt.')
  assert.equal(toldBy(Object.assign(new Error('checksum mismatch'), { damaged: true })), `${english['error.damaged']}\nchecksum mismatch`)
  assert.equal(toldBy('gone'), `${english['error.other']}\ngone`)
})

// ------------------------------------------------------------------ whole translations

const placesIn = text => [...String(text).matchAll(/\{(\w+)\}/g)].map(m => m[1]).sort()
const formsOf = text => (typeof text === 'object' ? Object.values(text) : [text])

test('every language of the list has its file, and every file stands in the list', () => {
  const files = readdirSync(new URL('./words/', import.meta.url)).map(name => name.replace(/\.json$/, '')).filter(name => name !== 'languages')
  assert.deepEqual(files.sort(), [...CODES].sort())
})

for (const code of CODES) {
  test(`${LANGUAGES[code]} is whole`, () => {
    const words = wordsOf(code)
    const wrong = []
    for (const key of Object.keys(english)) if (!Object.hasOwn(words, key)) wrong.push(`${key}: missing`)
    const plurals = new Intl.PluralRules(code).resolvedOptions().pluralCategories
    for (const [key, text] of Object.entries(words)) {
      if (!Object.hasOwn(english, key)) { wrong.push(`${key}: unknown`); continue }
      if (typeof text !== typeof english[key]) { wrong.push(`${key}: of another kind`); continue }
      if (typeof text === 'object' && [...plurals].sort().join() !== Object.keys(text).sort().join()) wrong.push(`${key}: forms ${Object.keys(text)}, the language has ${plurals}`)
      const places = placesIn(formsOf(english[key]).at(-1)).join()
      for (const form of formsOf(text)) {
        if (!form.trim()) wrong.push(`${key}: empty`)
        if (placesIn(form).join() !== places) wrong.push(`${key}: values {${placesIn(form)}}, needs {${places}}`)
      }
    }
    assert.deepEqual(wrong, [], code)
  })
}

test('the help of every setting, option and rule is the one the server describes', () => {
  const { files, options, rules } = JSON.parse(file('../testdata/viewer/settings.json'))
  const own = {}
  for (const entry of Object.values(files).flat()) own[`help.${entry.path}`] = entry.help
  for (const [command, list] of Object.entries(options)) for (const option of list) own[`help.option.${command}.${option.name}`] = option.help
  for (const rule of rules) own[`rule.${rule.paths.join('+')}`] = rule.text
  assert.deepEqual(Object.fromEntries(Object.entries(english).filter(([key]) => /^(help|rule)\./.test(key))), own)
})

test('every refusal of the server has a text with its values', () => {
  const refusals = JSON.parse(file('../testdata/viewer/refusals.json'))
  const own = Object.fromEntries(Object.entries(english).filter(([key]) => key.startsWith('refusal.')).map(([key, text]) => [key.slice(8), placesIn(text)]))
  assert.deepEqual(own, Object.fromEntries(Object.entries(refusals).map(([code, values]) => [code, [...values].sort()])))
})

// ------------------------------------------------------------------ no words in the code

// the modules that write on the page; the reasons of the file readers and of the console are no words of it
const WRITING = ['main.js', 'maps.js', 'shell.js', 'panel.js', 'controls.js', 'glb.js', 'motion.js', 'form.js', 'point.js', 'towns.js', 'area.js', 'files.js', 'folders.js', 'params.js', 'tiles.js', 'source.js', 'map-layer.js']

/** The texts in a module that look like words for the page: two words, or one with a capital, given to a
 * text, a hint or an error that is told. */
export function wordsLeft (code) {
  const bare = code.replace(/^\s*(\/\/|\*|\/\*).*$/gm, '').replace(/([^:'"`])\/\/ .*$/gm, '$1')
  const text = String.raw`(['"\`])((?:(?!\1).)*?[A-Za-z]{2}(?:(?!\1).)*)\1`
  const given = new RegExp(String.raw`(?:\b(?:text|title|placeholder|textContent)\s*[:=]\s*|'aria-label'[:,]\s*|new (?:Told|\w*Error)\(|confirm\(|alert\()${text}`, 'g')
  return [...bare.matchAll(given)].map(m => m[2]).filter(words => /[A-Za-z]{2,}/.test(words.replace(/\$\{say\(.*$/, '').replace(/\$\{[^}]*\}+/g, '')) && !/^(GLB|terrabake bake <area>|\.toml)$/.test(words))
}

test('no module that writes on the page has words of its own', () => {
  assert.deepEqual(wordsLeft('el(\'button\', { text: \'Save area\' })\nthrow new Told(`the area ${a} is gone`)'), ['Save area', 'the area ${a} is gone'])
  // these are told as the reason under a sentence, or name a fault in the code
  const reasons = [/^the GLB cannot be read/, /^a span ends at/, /is not typed as text$/, /has no TOML form$/, /^\$\{link\}: /, /^the page of maps was left$/, /^not drawn in time$/, /^the picture could not be read$/, /^\$\{g\.file\}\.toml$/, /^terrabake \$/]
  for (const name of WRITING) assert.deepEqual(wordsLeft(file(name)).filter(words => !reasons.some(r => r.test(words))), [], name)
})

test('every key the code names has a text', () => {
  const missing = []
  for (const name of WRITING) {
    for (const [, key] of file(name).matchAll(/\bsay\('([^']+)'/g)) if (!Object.hasOwn(english, key)) missing.push(`${name}: ${key}`)
  }
  assert.deepEqual(missing, [])
})
