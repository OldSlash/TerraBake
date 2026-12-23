// The controls over a map: the look, what is drawn of the map, and the settings that open
// above the bar (snow, water, roads). Only what the map at hand has is offered (`offers`),
// and nothing moves under the hand: every value has a place of a fixed width.
import { MARKED_CLASSES } from './markings.js'
import { SNOW_FROM_M, STEP_M, snowRange } from './snow-line.js'

const ROAD_NAMES = { living_street: 'Living street', unclassified: 'Minor road', standard_gauge: 'Railway', narrow_gauge: 'Narrow gauge', light_rail: 'Light rail', unknown: 'Other' }
const FLOWING = new Set([1, 2, 3]) // reader.js WATER_LINE_KINDS: river, stream, canal

export const roadName = name => ROAD_NAMES[name] || (name[0].toUpperCase() + name.slice(1)).replaceAll('_', ' ')

/**
 * What the bar offers for a map in a look: { terrain, relief, trees, shadows, water, flow, snow,
 * roads: null | { title, groups, tunnels, markings }, assemble }.
 *
 * style: the look or null; heights: of the drawn ground, or null; terrain: whether the map
 * can be drawn with and without one; trees: whether the look has trees to draw; solids:
 * whether anything casts a shadow; water: whether the look's water has details to switch;
 * lines: the kinds of the water lines; classes: the road classes, tunnels: how many.
 */
export function offers ({ style = null, heights = null, terrain = false, trees = false, solids = false, water = false, lines = [], classes = [], tunnels = 0, tiles = 0 }) {
  const flow = Boolean(style) && Array.prototype.some.call(lines, kind => FLOWING.has(kind))
  const groups = ['road', 'rail'].map(name => ({ name, classes: classes.filter(c => c.group === name) })).filter(g => g.classes.length)
  return {
    terrain,
    relief: Boolean(heights) && style !== 'natural',
    trees,
    shadows: solids,
    water,
    flow,
    snow: Boolean(style && heights) && heights.some(h => h >= SNOW_FROM_M),
    roads: groups.length
      ? {
          title: groups.map(g => (g.name === 'road' ? 'Roads' : 'Rail')).join(' & '),
          groups,
          tunnels: tunnels > 0,
          markings: classes.some(c => MARKED_CLASSES.has(c.name))
        }
      : null,
    assemble: !heights && tiles > 1
  }
}

const icon = paths => `<svg viewBox="0 0 24 24" aria-hidden="true">${paths}</svg>`
const ICONS = {
  terrain: icon('<path d="m2.5 19 6.2-11 4 6.6L15 11l6.5 8z"/><path d="m7 11 1.7 1.7L10.5 11"/>'),
  relief: icon('<circle cx="12" cy="12" r="8.5"/><path class="full" d="M12 3.5a8.5 8.5 0 0 1 0 17z"/>'),
  trees: icon('<path d="M8.5 3 4 10h2.4L3 15.5h11L10.6 10H13z"/><path d="M8.5 15.5V21M17.5 21v-5"/><circle cx="17.5" cy="12.5" r="3.5"/>'),
  shadows: icon('<path d="M5 17.5V8l5-3 5 3v9.5z"/><path class="full" d="m15 17.5 6 2.5H9l-4-2.5z"/>'),
  water: icon('<path d="M2.5 8c2.4-2 4.7-2 7.1 0s4.7 2 7.1 0 3.2-1.5 4.8-.9M2.5 13c2.4-2 4.7-2 7.1 0s4.7 2 7.1 0 3.2-1.5 4.8-.9M2.5 18c2.4-2 4.7-2 7.1 0s4.7 2 7.1 0 3.2-1.5 4.8-.9"/>'),
  snow: icon('<path d="M12 2.5v19M3.8 7.25l16.4 9.5M20.2 7.25l-16.4 9.5M9.5 4 12 6.2 14.5 4M9.5 20l2.5-2.2 2.5 2.2M3.7 10.5l3-1-.6-3.2M20.3 13.5l-3 1 .6 3.2M20.3 10.5l-3-1 .6-3.2M3.7 13.5l3 1-.6 3.2"/>'),
  roads: icon('<path d="M8.5 3 4 21M15.5 3 20 21M12 4v3M12 10.5v3M12 17v3.5"/>'),
  flyover: icon('<path d="M21 3 3 10.5l7 3 3 7z"/><path d="m10 13.5 4.5-4.5"/>'),
  assemble: icon('<path d="M4 4h6.5v6.5H4zM13.5 4H20v6.5h-6.5zM4 13.5h6.5V20H4z"/><path d="M16.75 13.5v6.5M13.5 16.75H20"/>')
}
// a small picture of each look in its own colours
const picture = (sky, hill, land, water, walls, roofs) => `<svg viewBox="0 0 56 32" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
<path fill="${sky}" d="M0 0h56v32H0z"/><path fill="${hill}" d="M0 17 11 7l7 6 9-9 13 13 6-4 10 6v13H0z"/><path fill="${land}" d="M0 20q26-6 56 0v12H0z"/><path fill="${water}" d="M56 23q-19 0-26 9h26z"/>
<path fill="${walls[0]}" d="M10 13h6v12h-6zM18 17h7v9h-7zM28 11h5v12h-5z"/><path fill="${walls[1]}" d="M16 13l3 2v2h-1v8h-2zM25 17l3 2v7h-3zM33 11l3 2v10h-3z"/><path fill="${roofs}" d="m10 13 3-1.6 6 1.6v2l-3-2zM28 11l3-1.6 5 1.6v2l-3-2z"/></svg>`
export const LOOKS = [
  ['natural', 'Natural', picture('#bcd6ea', '#6f8166', '#46682f', '#2d6f92', ['#cbbfae', '#8f8a84'], '#8a5a48')],
  ['model', 'Model', picture('#ece7da', '#c9c19f', '#9ec07a', '#57b3ba', ['#fbf4e6', '#d9c7a6'], '#fffaf0')],
  ['', 'Plain', picture('#e6eff2', '#cfe3da', '#9dd8b6', '#52adc0', ['#e9eaea', '#b4babd'], '#f6f7f7')]
]
// what is done with the map, not a switch of what is drawn: buttons of their own beside the bar
const ACTIONS = ['assemble', 'flyover']
const FLOWS = [['', 'Still', 'The water stands still'], ['1', 'Current', 'The water moves downstream'], ['2', 'Streaks', 'The current is drawn as moving streaks']]

function el (tag, attrs = {}, ...children) {
  const node = document.createElement(tag)
  for (const [key, value] of Object.entries(attrs)) {
    if (key === 'html') node.innerHTML = value
    else if (key.startsWith('on')) node.addEventListener(key.slice(2), value)
    else if (value !== false && value !== null) node.setAttribute(key, value === true ? '' : value)
  }
  node.append(...children)
  return node
}
const press = (button, on) => button.setAttribute('aria-pressed', String(Boolean(on)))

/** The bar on the page. `act`: what is done when a control is used: { look (style), tool (key,
 * on), flow (variant or null), snow (metres or null for auto, whether the hand let go), hide
 * (names), tunnels (on), fly (), assemble () }. */
export class Controls {
  constructor (root, act) {
    this.root = root
    this.act = act
    this.open = null
    this.looks = LOOKS.map(([value, name, html]) => el('button', { type: 'button', class: 'look', 'data-look': value, onpointerenter: () => act.near?.(value || null), onclick: () => act.look(value || null) }, el('span', { class: 'look-picture', html }), name))
    const tool = (id, name, title, onclick, attrs = {}) => el('button', { type: 'button', id, class: 'tool', title, onclick, ...attrs }, el('span', { class: 'icon', html: ICONS[id] }), el('span', { class: 'name' }, name))
    const toggle = (id, name, title) => tool(id, name, title, () => act.tool(id, this.state.on[id] !== true))
    const sheet = (id, name, title) => tool(id, name, title, () => this.show(this.open === id ? null : id), { 'aria-expanded': 'false', 'aria-controls': 'sheet' })
    this.tools = {
      terrain: toggle('terrain', 'Terrain', 'The ground with its hills and mountains, or flat'),
      relief: toggle('relief', 'Relief', 'Light and shade on the slopes'),
      trees: toggle('trees', 'Trees', 'Trees'),
      shadows: toggle('shadows', 'Shadows', 'Shadows of what stands'),
      water: tool('water', 'Water', 'Water', () => (this.state.offer.flow ? this.show(this.open === 'water' ? null : 'water') : act.tool('water', !this.state.on.water)), { 'aria-controls': 'sheet' }),
      snow: sheet('snow', 'Snow', 'How far down the snow lies'),
      roads: sheet('roads', 'Roads', 'Which roads and railways are drawn'),
      flyover: tool('flyover', 'Fly over', 'A slow flight over the map', () => act.fly(), { 'aria-pressed': 'false' }),
      assemble: tool('assemble', 'Assemble', 'The tiles of the map come together', () => act.assemble(), { 'aria-pressed': 'false' })
    }
    this.sheet = el('div', { id: 'sheet', role: 'region', hidden: true })
    this.sheets = { water: this.#water(), snow: this.#snow(), roads: el('div', { class: 'roads' }) }
    this.bar = el('div', { class: 'bar' }, el('div', { class: 'looks', role: 'group', 'aria-label': 'Look' }, ...this.looks), el('div', { class: 'tools', role: 'group', 'aria-label': 'What is drawn' }, ...Object.values(this.tools).filter(b => !ACTIONS.includes(b.id))))
    this.actions = el('div', { class: 'actions', role: 'group', 'aria-label': 'Motion' }, ...ACTIONS.map(id => this.tools[id]))
    root.replaceChildren(this.sheet, el('div', { class: 'foot' }, this.bar, this.actions))
    // Escape closes what is open before it leads back to the maps
    window.addEventListener('keydown', event => {
      if (event.key !== 'Escape' || !this.open) return
      event.preventDefault()
      const { open } = this
      this.show(null)
      this.tools[open].focus()
    }, true)
  }

  #water () {
    this.flows = FLOWS.map(([value, name, title]) => el('button', { type: 'button', title, 'data-flow': value, onclick: () => this.act.flow(value || null) }, name))
    this.detail = this.#switch('Ripples and depth', on => this.act.tool('water', on))
    return el('div', {}, el('div', { class: 'segments', role: 'group', 'aria-label': 'Moving water' }, ...this.flows), this.detail)
  }

  #snow () {
    this.slider = el('input', { type: 'range', id: 'snow-line', 'aria-label': 'Height of the snow line in metres' })
    this.metres = el('output', { id: 'snow-value', for: 'snow-line' })
    this.auto = el('button', { type: 'button', id: 'snow-auto', class: 'pill', title: 'The summer snow line of these mountains', onclick: () => this.#moveSnow(null, true) }, 'Auto')
    const moved = done => () => this.#moveSnow(Math.round(Number(this.slider.value) / STEP_M) * STEP_M, done)
    // the thumb is where the hand is; only the number is rounded
    this.slider.addEventListener('input', moved(false))
    this.slider.addEventListener('change', () => { if (this.state.snow.value !== null) moved(true)() })
    this.ends = [el('span'), el('span')]
    return el('div', {}, el('div', { class: 'sheet-row' }, el('strong', {}, 'Snow above'), this.metres, this.auto), this.slider, el('div', { class: 'ends' }, ...this.ends))
  }

  #moveSnow (value, done) {
    const { snow } = this.state
    if (value !== null && snow.value === null && this.slider.valueAsNumber === this.#place(null)) return // touched, not moved
    snow.value = value
    if (value === null) this.slider.value = this.#place(null)
    this.#tellSnow()
    this.act.snow(value, done)
  }

  // where the thumb stands: at the line that is drawn, also when that is the area's own
  #place (value) {
    const { range, line } = this.state.snow
    return Math.min(Math.max(value ?? line, range.min), Math.max(range.max, value ?? 0))
  }

  #tellSnow () {
    const { value, line } = this.state.snow
    this.metres.textContent = `${value ?? line} m`
    press(this.auto, value === null)
    const { min, max } = this.slider
    this.slider.style.setProperty('--at', (this.slider.value - min) / (max - min))
  }

  #switch (name, set) {
    const input = el('input', { type: 'checkbox', role: 'switch', onchange: () => set(input.checked) })
    return el('label', { class: 'switch' }, name, input, el('i'))
  }

  // the switches of the roads are made once for the classes of a map, and then only set
  #roads ({ groups, tunnels, markings }) {
    const key = JSON.stringify([groups.map(g => g.classes.map(c => c.name)), tunnels, markings])
    if (this.roadsKey === key) return
    this.roadsKey = key
    this.pills = new Map()
    const hide = (names, off) => {
      const hidden = new Set(this.state.hide)
      // a kind hidden as a whole (?hide=rail) is taken for its classes
      for (const group of groups) if (hidden.delete(group.name)) for (const c of group.classes) hidden.add(c.name)
      for (const name of names) off ? hidden.add(name) : hidden.delete(name)
      this.act.hide([...hidden])
    }
    const parts = groups.map(({ name, classes }) => {
      const names = classes.map(c => c.name)
      const all = el('button', { type: 'button', class: 'all', onclick: () => hide(names, names.some(n => !this.state.hidden(n, name))) })
      this.pills.set(name, { all, names, group: name })
      const pills = classes.map(c => {
        const pill = el('button', { type: 'button', class: 'pill', 'data-road': c.name, onclick: () => hide([c.name], !this.state.hidden(c.name, name)) }, roadName(c.name))
        this.pills.set(`${name}/${c.name}`, { pill, name: c.name, group: name })
        return pill
      })
      return el('section', {}, el('div', { class: 'sheet-row' }, el('strong', {}, name === 'road' ? 'Roads' : 'Rail'), names.length > 1 ? all : ''), el('div', { class: 'pills' }, ...pills))
    })
    this.tunnels = this.#switch('Tunnels, seen through the ground', on => this.act.tunnels(on))
    this.markings = this.#switch('Road markings', on => this.act.tool('markings', on))
    this.sheets.roads.replaceChildren(...parts, ...(markings ? [this.markings] : []), ...(tunnels ? [this.tunnels] : []))
  }

  /** Opens the settings of one tool above the bar, or closes them (null). */
  show (id) {
    this.open = id
    this.sheet.hidden = !id
    if (id && this.sheet.firstChild !== this.sheets[id]) {
      this.sheet.replaceChildren(this.sheets[id])
      this.sheet.setAttribute('aria-label', this.tools[id].textContent)
      this.sheet.dataset.of = id
    }
    this.#expand()
  }

  #expand () {
    for (const id of ['water', 'snow', 'roads']) {
      if (id === 'water' && !this.state?.offer.flow) this.tools.water.removeAttribute('aria-expanded')
      else this.tools[id].setAttribute('aria-expanded', String(this.open === id))
    }
  }

  /**
   * The bar as the map is: `look`; `offer` of offers(); `on` { terrain, relief, trees, shadows,
   * water, markings }; `flow`; `snow` { value, line, heights } or null; `hide` the names of
   * what is hidden; `tunnels`. Called after every change, it touches only what differs.
   */
  update ({ look, offer, on, flow, snow, hide, tunnels }) {
    const range = snow && (this.state?.snow?.heights === snow.heights ? this.state.snow.range : snowRange(snow.heights))
    const before = this.state?.snow
    this.state = { offer, on, hide, snow: snow && { ...snow, range }, hidden: (name, group) => hide.includes(name) || hide.includes(group) }
    this.root.hidden = false
    for (const button of this.looks) press(button, button.dataset.look === (look || ''))
    const shown = { ...offer, water: offer.water || offer.flow, flyover: true }
    for (const [id, button] of Object.entries(this.tools)) {
      button.hidden = !shown[id]
      if (id in on) press(button, on[id])
    }
    if (offer.flow) {
      press(this.tools.water, Boolean(flow))
      for (const button of this.flows) press(button, button.dataset.flow === String(flow || ''))
      this.detail.hidden = !offer.water
      this.detail.querySelector('input').checked = on.water
    }
    if (offer.snow) {
      if (before?.heights !== snow.heights || before?.value !== snow.value || this.slider.min !== String(range.min)) {
        Object.assign(this.slider, { min: range.min, max: Math.max(range.max, snow.value ?? 0), step: 'any' })
        this.slider.value = this.#place(snow.value)
        this.ends[0].textContent = `${range.min} m`
        this.ends[1].textContent = `${this.slider.max} m`
      }
      this.#tellSnow()
      press(this.tools.snow, snow.value !== null)
    }
    if (offer.roads) {
      this.tools.roads.title = `${offer.roads.title}: which are drawn`
      this.#roads(offer.roads)
      for (const { pill, all, name, names, group } of this.pills.values()) {
        if (pill) press(pill, !this.state.hidden(name, group))
        else all.textContent = names.some(n => !this.state.hidden(n, group)) ? 'Hide all' : 'Show all'
      }
      this.tunnels.querySelector('input').checked = tunnels
      this.markings.querySelector('input').checked = on.markings
      press(this.tools.roads, hide.length > 0)
    }
    if (this.open && (!shown[this.open] || (this.open === 'water' && !offer.flow))) this.show(null)
    this.#expand()
  }
}
