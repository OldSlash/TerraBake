// The field of the bake panel that finds a town by its name, and its list of suggestions. The server
// searches the list of towns kept on this computer (`GET /api/towns`); here is what is asked, how a town is
// told from another, and the field itself, a combobox: the focus stays in it, and the marked line is named by
// `aria-activedescendant`. The page draws it once and hands over what a choice does.

import { formatPoint } from './point.js'
import { Told, language, say, toldBy } from './language.js'

const WAIT_MS = 120
const LETTERS = /[\p{L}\p{N}]/gu
// one sign of these says as much as two letters of the others
const DENSE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u

const plain = text => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim()

/** Whether a text is long enough to ask for towns. */
export const enough = text => DENSE.test(text) || (text.match(LETTERS) ?? []).length > 1

const known = new Map()
/** The names of the countries in a language, by their two letters, as the browser has them: every pair of
 * letters is asked for, so that no list of countries stands here. */
export function countries (code) {
  if (!known.has(code)) {
    const names = new Intl.DisplayNames(code, { type: 'region', fallback: 'none' })
    const letters = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ']
    known.set(code, new Map(letters.flatMap(a => letters.map(b => [a + b, names.of(a + b)])).filter(([, name]) => name)))
  }
  return known.get(code)
}

/** What the server is asked for a text: the name, and the countries that begin like what stands after the
 * last comma, in English or in the language of the page. */
export function asked (text, code = language()) {
  const comma = text.lastIndexOf(',')
  const start = comma < 0 ? '' : plain(text.slice(comma + 1))
  const found = start ? [...countries('en'), ...countries(code)].filter(([, name]) => plain(name).startsWith(start)).map(([letters]) => letters) : []
  const name = found.length || !start ? text.slice(0, comma < 0 ? undefined : comma) : text
  return { name: name.normalize('NFC').trim(), countries: [...new Set(found)] }
}

/** Every town with the text that tells where it is: its region and country, and its position too where
 * two would read the same. */
export function told (towns, code = language()) {
  const where = town => [town.region, countries(code).get(town.country) ?? town.country].filter(Boolean).join(', ')
  const read = towns.map(town => `${town.name}\n${where(town)}`)
  return towns.map((town, k) => ({
    town,
    name: town.name,
    where: where(town) + (read.filter(one => one === read[k]).length > 1 ? ` · ${formatPoint(town).replaceAll(' ', '\u00a0')}` : '') // in one piece on its line
  }))
}

/** The line marked after a key, of so many: the arrows go round, and from no line to the first or last. */
export function marked (at, key, count) {
  if (!count) return -1
  if (key === 'ArrowDown') return (at + 1) % count
  return at <= 0 ? count - 1 : at - 1
}

/** Asks for the towns of the text typed last: waits until the typing pauses, asks nothing twice at once for
 * one text, and drops an answer that comes after a newer text. `ask` gives the answer of the server to
 * `{ name, countries }`; `show` gets `{ text, answer }`, `{ text, error }`, or `{ text }` while it is asked. */
export class Search {
  constructor (ask, show, { wait = WAIT_MS, later = (f, ms) => setTimeout(f, ms), never = timer => clearTimeout(timer) } = {}) {
    Object.assign(this, { ask, show, wait, later, never, text: '', timer: null })
  }

  type (text) {
    this.never(this.timer)
    this.text = text
    if (!enough(asked(text).name)) return this.show({ text, answer: null })
    this.timer = this.later(() => this.now(), this.wait)
  }

  async now () {
    this.never(this.timer)
    const { text } = this
    this.show({ text })
    let answer = null
    let error = null
    try {
      answer = await this.ask(asked(text))
    } catch (e) {
      error = e
    }
    if (this.text === text) this.show(error ? { text, error } : { text, answer })
  }

  /** Forgets the text, and with it an answer on its way. */
  end () {
    this.never(this.timer)
    this.text = null
  }
}

/** The field in the page. `api` asks the server, `chosen` gets a town, `fetchList` starts the fetch of the
 * list. `node` is what to draw, `look` asks anew whether there is a list. */
export function townField ({ el, api, chosen, fetchList }) {
  let lines = []
  let at = -1
  let first = false // Enter was pressed before the answer: its first town is taken
  let settled = null // what a choice wrote into the field
  const input = el('input', {
    id: 'town', type: 'text', role: 'combobox', autocomplete: 'off', spellcheck: 'false', enterkeyhint: 'search',
    'aria-autocomplete': 'list', 'aria-expanded': 'false', 'aria-controls': 'town-list', 'aria-label': say('towns.find'), placeholder: say('towns.find')
  })
  const list = el('ul', { id: 'town-list', role: 'listbox', 'aria-label': say('towns.find') })
  const link = (href, text) => el('a', { href, target: '_blank', rel: 'noopener noreferrer', text })
  const credit = el('div', { id: 'town-credit' }, link('https://www.geonames.org', 'GeoNames'), ' · ', link('https://creativecommons.org/licenses/by/4.0/', 'CC BY 4.0'))
  const open = el('div', { id: 'town-open', hidden: true }, list, credit)
  const status = el('div', { id: 'town-status', class: 'note', role: 'status' })
  const heard = el('div', { class: 'heard', role: 'status' })
  const missing = el('div', { id: 'no-towns', hidden: true }, `${say('towns.missing')} `,
    el('button', { type: 'button', id: 'fetch-towns', text: say('towns.fetch'), onclick: () => fetchList().catch(fail) }))
  const node = el('div', { id: 'town-field' }, el('div', { class: 'town-box' }, input, open), status, heard, missing)

  function fail (error) {
    status.textContent = toldBy(error)
  }
  function mark (k) {
    at = k
    ;[...list.children].forEach((line, n) => line.setAttribute('aria-selected', String(n === at)))
    if (at < 0) return input.removeAttribute('aria-activedescendant')
    input.setAttribute('aria-activedescendant', `town-${at}`)
    list.children[at].scrollIntoView({ block: 'nearest' })
  }
  function close () {
    first = false
    open.hidden = true
    input.setAttribute('aria-expanded', 'false')
    mark(-1)
  }
  function take (line) {
    search.end()
    close()
    status.textContent = heard.textContent = ''
    input.value = settled = `${line.name}, ${line.where}`
    input.select() // the next name typed takes its place
    lines = []
    chosen(line.town)
  }
  function there (is) {
    missing.hidden = is
    input.disabled = !is
  }
  const search = new Search(({ name, countries }) => {
    const query = new URLSearchParams({ name })
    if (countries.length) query.set('countries', countries.join())
    return api('GET', `towns?${query}`)
  }, ({ text, answer, error }) => {
    if (answer === undefined && !error) {
      // the lines of the text before stay until the answer is there
      if (!lines.length) status.textContent = say('towns.searching')
      return
    }
    status.textContent = heard.textContent = ''
    lines = answer ? told(answer.towns) : []
    list.replaceChildren(...lines.map((line, k) => el('li', { id: `town-${k}`, role: 'option', 'aria-selected': 'false', onclick: () => take(line) },
      el('span', { class: 'town-name', text: line.name }), ' ', el('span', { class: 'town-where', text: line.where }))))
    if (error) {
      close()
      return fail(error)
    }
    if (answer && !answer.list) {
      close()
      return there(false)
    }
    if (first && lines.length) return take(lines[0])
    if (!lines.length) {
      close()
      if (answer) status.textContent = say('towns.none', { text: text.trim() })
      return
    }
    open.hidden = false
    input.setAttribute('aria-expanded', 'true')
    heard.textContent = say('towns.found', { count: lines.length })
    mark(-1)
  })

  input.addEventListener('input', () => {
    first = false
    search.type(input.value)
  })
  input.addEventListener('keydown', e => {
    if (e.isComposing) return // the keys belong to the choice of a Japanese or Chinese sign
    if (e.key === 'Escape') {
      search.end()
      close()
    } else if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && lines.length) {
      e.preventDefault()
      open.hidden = false
      input.setAttribute('aria-expanded', 'true')
      mark(marked(at, e.key, lines.length))
    } else if (e.key === 'Enter') {
      e.preventDefault()
      if (!open.hidden && at >= 0) take(lines[at])
      else if (input.value !== settled && enough(asked(input.value).name)) {
        // the list shown may be that of a shorter text
        first = true
        search.text = input.value
        search.now()
      }
    }
  })
  // a press on a line keeps the focus, so that the list is still there when it is let go
  list.addEventListener('pointerdown', e => e.preventDefault())
  list.addEventListener('mousedown', e => e.preventDefault())
  node.addEventListener('focusout', e => { if (!node.contains(e.relatedTarget)) close() })

  async function look () {
    try {
      there(Boolean((await api('GET', 'towns')).list))
    } catch (e) {
      if (!(e instanceof Told)) throw e
      fail(e)
    }
  }
  return { node, look }
}
