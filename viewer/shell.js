// What the pages around a map share: the bar that leads between the maps and the bake panel,
// the look a map was last seen in, which every link to a map carries, and the settings file.

import { Told, say, withLanguage } from './language.js'
import { STYLES } from './params.js'

const LOOK = 'terrabake.look'
export const FIRST_LOOK = 'natural'

/** The look maps are opened in: the one last chosen, `natural` before any was; null: plain. */
export function rememberedLook (storage = globalThis.localStorage) {
  try {
    const kept = storage.getItem(LOOK)
    return kept === 'plain' ? null : Object.hasOwn(STYLES, kept) ? kept : FIRST_LOOK
  } catch {
    return FIRST_LOOK // a browser may refuse the storage
  }
}

/** Keep the look (`natural`, `model`, or null for plain) for the maps opened from now on. */
export function rememberLook (style, storage = globalThis.localStorage) {
  try {
    storage.setItem(LOOK, style || 'plain')
  } catch { /* not kept */ }
}

/** The text of settings.json beside this module, null without the file. */
export async function settingsText () {
  const response = await fetch(new URL('./settings.json', import.meta.url))
  if (response.status === 404) return null
  if (!response.ok) throw new Told(say('load.status', { file: 'viewer/settings.json', status: response.status }))
  return response.text()
}

/** The bar at the top of a page: the name, and the ways between "Maps" and "Bake". `active`
 * is the page it stands on; `bake` whether the server bakes, or a promise of it: without it
 * only the maps are offered; `button` that of the languages, if there is one. */
export function topBar (active, bake = true, button = null) {
  const bar = document.createElement('header')
  bar.className = 'top-bar'
  const mark = document.createElement('img')
  Object.assign(mark, { src: './mark.svg', alt: '', width: 30, height: 30 })
  const name = document.createElement('span')
  name.className = 'brand'
  name.append(mark, 'TerraBake')
  const nav = document.createElement('nav')
  nav.setAttribute('aria-label', say('page.pages'))
  const tab = (id, text, href) => {
    const a = document.createElement('a')
    a.textContent = text
    a.href = href
    if (id === active) a.setAttribute('aria-current', 'page')
    nav.append(a)
  }
  tab('maps', say('page.maps'), withLanguage(window.location.pathname))
  bar.append(name, nav, ...(button ? [button] : []))
  Promise.resolve(bake).then(offered => {
    if (offered) tab('bake', say('page.bake'), withLanguage('?bake=1'))
  })
  return bar
}
