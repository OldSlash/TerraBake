// The words of the viewer under Node, read from their files: `import './tools/words.mjs'` gives a test
// the English ones, as the page has them.

import { readFileSync } from 'node:fs'
import { useWords } from '../language.js'

const read = file => JSON.parse(readFileSync(new URL(`../words/${file}.json`, import.meta.url), 'utf8'))

/** The languages, code -> the name each has in itself. */
export const LANGUAGES = read('languages')
/** The words of a language, as its file holds them. */
export const wordsOf = code => read(code)

useWords('en', wordsOf('en'))
