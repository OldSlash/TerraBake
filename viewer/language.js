// The language of the page and its words. Every text of the interface stands in `words/<code>.json`
// under a key, and `say(key, values)` gives it in the language of the page: a value stands in braces
// (`{name}`), and a text that depends on a number is an object by plural form, chosen by its `count`.
// `words/languages.json` names the languages, each by the name it has in itself.
//
// The language is the one the address gives (`?lang=de`), else the one kept on this computer, else the
// first of the browser's that there is, else English. With `lang` in the address the page neither reads
// nor keeps a choice and offers none: whoever opened it has chosen. Pictures (`?still=1`) are English
// unless told otherwise, so that they are the same on every computer.
//
// Nothing of the browser is used when the module is read: the threads and the tests under Node read it too.

const FOLDER = './words/'
const KEPT = 'terrabake.language'
const CHINESE = { hant: 'zh-Hant', tw: 'zh-Hant', hk: 'zh-Hant', mo: 'zh-Hant' }

let words = {}
let code = 'en'
let plurals = null
let names = { en: 'English' }
let offered = false // whether the page lets a language be chosen
let server = false // whether the server keeps the choice, else the browser does

/** An error whose message is in the language of the page: it is shown as it is (`told`). */
export class Told extends Error {}

// ------------------------------------------------------------------ which language

/** The language of `codes` that is asked for, or null: the same in any case of letters, else by its
 * first part (`de-AT` is `de`); Chinese by its script. */
export function matching (codes, asked) {
  const parts = String(asked ?? '').toLowerCase().split(/[-_]/)
  const of = wanted => codes.find(c => c.toLowerCase() === wanted.toLowerCase())
  if (parts[0] === 'zh') return of(CHINESE[parts.slice(1).find(p => CHINESE[p])] ?? 'zh-Hans') ?? null
  return of(parts.join('-')) ?? of(parts[0]) ?? null
}

/** The language of a page: `lang` and `still` of its address, `kept` on this computer, and the
 * languages the browser asks for, in their order. */
export function languageOf (codes, { lang = null, still = false, kept = null, browser = [] }) {
  if (lang) return matching(codes, lang) ?? 'en'
  if (still) return 'en'
  return [kept, ...browser].map(asked => (asked ? matching(codes, asked) : null)).find(Boolean) ?? 'en'
}

// ------------------------------------------------------------------ the words

/** Takes the words of a language, as its file holds them. */
export function useWords (language, texts) {
  code = language
  words = texts
  plurals = new Intl.PluralRules(language)
}

/** Whether there is a text of this key. */
export const hasWords = key => Object.hasOwn(words, key)

/** A number as the language writes it, thousands apart only with `grouped`. */
export function number (value, { digits = null, grouped = false } = {}) {
  const fixed = digits === null ? { maximumFractionDigits: 20 } : { minimumFractionDigits: digits, maximumFractionDigits: digits }
  return new Intl.NumberFormat(code, { useGrouping: grouped, ...fixed }).format(value)
}

// What is said before the words are there, or in a thread, which has none, stands between two of these as
// its key and values until it is told (`worded`).
const LATER = '\u0001'

/** A text with everything in it that was said without words said now. */
export const worded = text => text.replace(/\u0001(.*?)\u0001/gs, (whole, said) => (plurals ? worded(say(...JSON.parse(said))) : whole))

/** The text of a key with its values; the key itself where there is none. */
export function say (key, values = {}) {
  if (!plurals) return LATER + JSON.stringify([key, values]) + LATER
  let text = words[key]
  if (text === undefined) return key
  if (typeof text === 'object') text = text[plurals.select(values.count)] ?? text.other
  return text.replace(/\{(\w+)\}/g, (whole, name) => {
    if (!Object.hasOwn(values, name)) return whole
    return typeof values[name] === 'number' ? number(values[name]) : String(values[name])
  })
}

/** The code of the page's language. */
export const language = () => code

// ------------------------------------------------------------------ errors

/** What an error says on the page: one in the language of the page its own message, any other a
 * sentence and its reason under it. A file that cannot be read marks its error `damaged`. */
export function toldBy (error) {
  const reason = worded(error?.message || String(error))
  if (error instanceof Told || error?.told || !hasWords('error.other')) return reason
  return `${say(error?.damaged ? 'error.damaged' : 'error.other')}\n${reason}`
}

// ------------------------------------------------------------------ on a page

// What a file of the viewer or the API answers as JSON, or null. The page's head may have asked for it.
async function read (link) {
  try {
    const early = globalThis.early?.[link]
    if (early) delete globalThis.early[link]
    const answer = await (early || fetch(new URL(link, import.meta.url)))
    return answer.ok ? await answer.json() : null
  } catch {
    return null
  }
}

async function load (language) {
  const texts = await read(`${FOLDER}${language}.json`)
  if (texts) useWords(language, texts)
  return Boolean(texts)
}

async function kept () {
  const answer = await read('/api/viewer')
  server = Boolean(answer && Object.hasOwn(answer, 'language'))
  if (server) return answer.language
  try {
    return globalThis.localStorage.getItem(KEPT)
  } catch {
    return null // a browser may refuse the storage
  }
}

/** Finds the language of the page and loads its words, English where they cannot be loaded. */
export async function loadLanguage () {
  const params = new URLSearchParams(window.location.search)
  const [lang, still] = [params.get('lang'), params.get('still') === '1']
  offered = !lang && !still
  const [all, own] = await Promise.all([read(`${FOLDER}languages.json`), offered ? kept() : null])
  names = all ?? names
  const wanted = languageOf(Object.keys(names), { lang, still, kept: own, browser: navigator.languages })
  if (!await load(wanted) && (wanted === 'en' || !await load('en'))) console.error('the words of the page could not be loaded')
  mark()
}

function mark () {
  const root = document.documentElement
  root.lang = code
  root.dataset.drop = say('page.drop')
}

/** An address of the page with the language it was given, which every link of it carries on. */
export function withLanguage (address, search = globalThis.window?.location.search ?? '') {
  const lang = new URLSearchParams(search).get('lang')
  if (!lang) return address
  const [path, query = ''] = address.split('?')
  return `${path}?${query}${query ? '&' : ''}lang=${encodeURIComponent(lang)}`
}

// Keeps the choice: on this computer by the server, else in the browser.
async function keep (language) {
  if (server) {
    const answer = await fetch('/api/viewer', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ language }) })
    if (!answer.ok) throw new Told(say('language.not_kept'))
    return
  }
  try {
    globalThis.localStorage.setItem(KEPT, language)
  } catch { /* it holds for this page alone */ }
}

const GLOBE = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 2.7 4.4 5.7 4.4 9s-1.4 6.3-4.4 9c-3-2.7-4.4-5.7-4.4-9S9 5.7 12 3z"/></svg>'

/**
 * The button that offers the languages, or null where the address gave one. The browser's own list lies
 * over it. `changed` is called with the words of the chosen language there; `may()` false leaves
 * everything as it is; `failed` is told an error.
 */
export function languageButton ({ changed, may = () => true, failed }) {
  if (!offered) return null
  const box = document.createElement('label')
  box.className = 'language'
  const picture = document.createElement('span')
  picture.className = 'language-globe'
  picture.innerHTML = GLOBE
  const name = document.createElement('span')
  name.className = 'language-name'
  const list = document.createElement('select')
  for (const [value, text] of Object.entries(names)) list.append(Object.assign(document.createElement('option'), { value, textContent: text, lang: value }))
  const tell = () => {
    name.textContent = names[code] ?? code
    list.value = code
    list.title = say('language.choose')
    list.setAttribute('aria-label', say('language.choose'))
  }
  tell()
  list.addEventListener('change', async () => {
    const { value } = list
    if (!may()) return tell()
    try {
      if (!await load(value)) throw new Told(say('language.not_loaded'))
      mark()
      await keep(value)
      changed()
    } catch (error) {
      failed(error)
    }
    tell()
  })
  box.append(picture, name, list)
  return box
}
