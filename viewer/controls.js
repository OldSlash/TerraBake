// The controls over a map: the look, what is drawn of the map, and the settings that open
// above the bar (snow, water, roads, fog). Only what the map at hand has is offered (`offers`),
// and nothing moves under the hand: every value has a place of a fixed width.
import { FULL, roundly } from './fog.js'
import { hasWords, number, say } from './language.js'
import { MARKED_CLASSES } from './markings.js'
import { SNOW_FROM_M, STEP_M, snowRange } from './snow-line.js'

const FLOWING = new Set([1, 2, 3]) // reader.js WATER_LINE_KINDS: river, stream, canal

/** The name of a road or rail class; one there are no words for by its own name. */
export const roadName = name => (hasWords(`road.${name}`) ? say(`road.${name}`) : (name[0].toUpperCase() + name.slice(1)).replaceAll('_', ' '))
const metres = value => say('unit.m', { n: number(value) })
// how far one sees: 0 is without an end
const sight = value => (!value ? say('fog.off') : value < 1000 ? metres(value) : say('unit.km', { n: number(value / 1000) }))

/**
 * What the bar offers for a map in a look: { terrain, relief, trees, shadows, water, flow, snow,
 * roads: null | { hint, groups, tunnels, markings }, assemble }.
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
          hint: `tool.roads.hint.${groups.length > 1 ? 'both' : groups[0].name}`,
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
  fog: icon('<path d="M7 13.5a4 4 0 0 1 .6-8 5 5 0 0 1 9.4 1.2 3.4 3.4 0 0 1 .5 6.8z"/><path d="M3.5 17h10M16.5 17h4M6 20.5h4M13 20.5h6"/>'),
  flyover: icon('<path d="M21 3 3 10.5l7 3 3 7z"/><path d="m10 13.5 4.5-4.5"/>'),
  assemble: icon('<path d="M4 4h6.5v6.5H4zM13.5 4H20v6.5h-6.5zM4 13.5h6.5V20H4z"/><path d="M16.75 13.5v6.5M13.5 16.75H20"/>')
}
// a small picture of each look in its own colours
const picture = (sky, hill, land, water, walls, roofs) => `<svg viewBox="0 0 56 32" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
<path fill="${sky}" d="M0 0h56v32H0z"/><path fill="${hill}" d="M0 17 11 7l7 6 9-9 13 13 6-4 10 6v13H0z"/><path fill="${land}" d="M0 20q26-6 56 0v12H0z"/><path fill="${water}" d="M56 23q-19 0-26 9h26z"/>
<path fill="${walls[0]}" d="M10 13h6v12h-6zM18 17h7v9h-7zM28 11h5v12h-5z"/><path fill="${walls[1]}" d="M16 13l3 2v2h-1v8h-2zM25 17l3 2v7h-3zM33 11l3 2v10h-3z"/><path fill="${roofs}" d="m10 13 3-1.6 6 1.6v2l-3-2zM28 11l3-1.6 5 1.6v2l-3-2z"/></svg>`
const LOOKS = [
  ['natural', picture('#bcd6ea', '#6f8166', '#46682f', '#2d6f92', ['#cbbfae', '#8f8a84'], '#8a5a48')],
  ['model', picture('#ece7da', '#c9c19f', '#9ec07a', '#57b3ba', ['#fbf4e6', '#d9c7a6'], '#fffaf0')],
  ['', picture('#e6eff2', '#cfe3da', '#9dd8b6', '#52adc0', ['#e9eaea', '#b4babd'], '#f6f7f7')]
]
/** The name of a look (`natural`, `model`, or null for the plain one). */
export const lookName = style => say(`look.${style || 'plain'}`)
// what is done with the map, not a switch of what is drawn: buttons of their own beside the bar
const ACTIONS = ['assemble', 'flyover']
const FLOWS = [['', 'still'], ['1', 'current'], ['2', 'streaks']]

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
 * on), flow (variant or null), snow (metres or null for auto, whether the hand let go), fog (percent,
 * whether the hand let go), hide (names), tunnels (on), fly (), assemble () }. */
export class Controls {
  constructor (root, act) {
    this.root = root
    this.act = act
    this.open = null
    this.#build()
    // Escape closes what is open before it leads back to the maps
    window.addEventListener('keydown', event => {
      if (event.key !== 'Escape' || !this.open) return
      event.preventDefault()
      const { open } = this
      this.show(null)
      this.tools[open].focus()
    }, true)
  }

  // Everything on the bar, in the language of the page.
  #build () {
    const { act } = this
    this.looks = LOOKS.map(([value, html]) => el('button', { type: 'button', class: 'look', 'data-look': value, onpointerenter: () => act.near?.(value || null), onclick: () => act.look(value || null) }, el('span', { class: 'look-picture', html }), el('span', { class: 'look-name' }, lookName(value))))
    const tool = (id, onclick, attrs = {}) => el('button', { type: 'button', id, class: 'tool', title: hasWords(`tool.${id}.hint`) ? say(`tool.${id}.hint`) : '', onclick, ...attrs }, el('span', { class: 'icon', html: ICONS[id] }), el('span', { class: 'name' }, say(`tool.${id}`)))
    const toggle = id => tool(id, () => act.tool(id, this.state.on[id] !== true))
    const sheet = id => tool(id, () => this.show(this.open === id ? null : id), { 'aria-expanded': 'false', 'aria-controls': 'sheet' })
    this.tools = {
      terrain: toggle('terrain'),
      relief: toggle('relief'),
      trees: toggle('trees'),
      shadows: toggle('shadows'),
      water: tool('water', () => (this.state.offer.flow ? this.show(this.open === 'water' ? null : 'water') : act.tool('water', !this.state.on.water)), { 'aria-controls': 'sheet' }),
      snow: sheet('snow'),
      roads: sheet('roads'),
      fog: sheet('fog'),
      flyover: tool('flyover', () => act.fly(), { 'aria-pressed': 'false' }),
      assemble: tool('assemble', () => act.assemble(), { 'aria-pressed': 'false' })
    }
    this.sheet = el('div', { id: 'sheet', role: 'region', hidden: true })
    this.sheets = { water: this.#water(), snow: this.#snow(), roads: el('div', { class: 'roads' }), fog: this.#fog() }
    this.roadsKey = null
    this.bar = el('div', { class: 'bar' }, el('div', { class: 'looks', role: 'group', 'aria-label': say('look') }, ...this.looks), el('div', { class: 'tools', role: 'group', 'aria-label': say('tools.drawn') }, ...Object.values(this.tools).filter(b => !ACTIONS.includes(b.id))))
    this.actions = el('div', { class: 'actions', role: 'group', 'aria-label': say('tools.motion') }, ...ACTIONS.map(id => this.tools[id]))
    this.root.setAttribute('aria-label', say('page.map'))
    this.root.replaceChildren(this.sheet, el('div', { class: 'foot' }, this.bar, this.actions))
  }

  /** The bar anew, after another language was chosen: with the same sheet open, all closed values
   * unknown until the next `update`, which has to follow at once. */
  rename () {
    const { open } = this
    this.state = null
    this.open = null
    this.#build()
    return () => { if (open && !this.tools[open].hidden) this.show(open) }
  }

  #water () {
    this.flows = FLOWS.map(([value, name]) => el('button', { type: 'button', title: say(`water.${name}.hint`), 'data-flow': value, onclick: () => this.act.flow(value || null) }, say(`water.${name}`)))
    this.detail = this.#switch(say('water.detail'), on => this.act.tool('water', on))
    return el('div', {}, el('div', { class: 'segments', role: 'group', 'aria-label': say('water.moving') }, ...this.flows), this.detail)
  }

  #snow () {
    this.slider = el('input', { type: 'range', id: 'snow-line', class: 'line', 'aria-label': say('snow.slider') })
    this.metres = el('output', { id: 'snow-value', for: 'snow-line' })
    this.auto = el('button', { type: 'button', id: 'snow-auto', class: 'pill', title: say('snow.auto.hint'), onclick: () => this.#moveSnow(null, true) }, say('snow.auto'))
    const moved = done => () => this.#moveSnow(Math.round(Number(this.slider.value) / STEP_M) * STEP_M, done)
    // the thumb is where the hand is; only the number is rounded
    this.slider.addEventListener('input', moved(false))
    this.slider.addEventListener('change', () => { if (this.state.snow.value !== null) moved(true)() })
    this.ends = [el('span'), el('span')]
    return el('div', {}, el('div', { class: 'sheet-row' }, el('strong', {}, say('snow.above')), this.metres, this.auto), this.slider, el('div', { class: 'ends' }, ...this.ends))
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
    this.metres.textContent = metres(value ?? line)
    press(this.auto, value === null)
    const { min, max } = this.slider
    this.slider.style.setProperty('--at', (this.slider.value - min) / (max - min))
  }

  #fog () {
    this.sight = el('input', { type: 'range', id: 'fog-line', class: 'line', min: 0, max: FULL, step: 1, 'aria-label': say('tool.fog.hint') })
    this.seen = el('output', { id: 'fog-value', for: 'fog-line' })
    // from all the fog there may be, at the left, to none
    const moved = done => () => {
      this.state.fog = FULL - this.sight.valueAsNumber
      this.#tellFog()
      this.act.fog(this.state.fog, done)
    }
    this.sight.addEventListener('input', moved(false))
    this.sight.addEventListener('change', moved(true))
    this.upTo = el('strong', {}, say('fog.to'))
    return el('div', {}, el('div', { class: 'sheet-row' }, this.upTo, this.seen), this.sight, el('div', { class: 'ends' }, el('span', {}, `${FULL} %`), el('span', {}, sight(0))))
  }

  /** The fog as the last frame has it (`fogOf`): how far one sees from the camera changes as it moves. */
  see (fog) {
    if (this.sees === fog.far) return
    this.sees = fog.far
    this.#tellFog()
  }

  #tellFog () {
    const { fog } = this.state
    this.upTo.hidden = !fog
    // the frame with what the hand has just set tells how far that is
    const told = fog ? (this.sees < 1e8 ? sight(roundly(this.sees)) : '') : sight(0)
    if (this.seen.textContent !== told) {
      this.seen.textContent = told
      this.sight.setAttribute('aria-valuetext', told)
    }
    this.sight.style.setProperty('--at', this.sight.value / FULL)
    press(this.tools.fog, fog !== FULL)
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
      return el('section', {}, el('div', { class: 'sheet-row' }, el('strong', {}, say(`roads.${name}`)), names.length > 1 ? all : ''), el('div', { class: 'pills' }, ...pills))
    })
    this.tunnels = this.#switch(say('roads.tunnels'), on => this.act.tunnels(on))
    this.markings = this.#switch(say('roads.markings'), on => this.act.tool('markings', on))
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
    for (const id of ['water', 'snow', 'roads', 'fog']) {
      if (id === 'water' && !this.state?.offer.flow) this.tools.water.removeAttribute('aria-expanded')
      else this.tools[id].setAttribute('aria-expanded', String(this.open === id))
    }
  }

  /**
   * The bar as the map is: `look`; `offer` of offers(); `on` { terrain, relief, trees, shadows,
   * water, markings }; `flow`; `snow` { value, line, heights } or null; `fog` in percent; `hide`
   * the names of what is hidden; `tunnels`. Called after every change, it touches only what differs.
   */
  update ({ look, offer, on, flow, snow, fog, hide, tunnels }) {
    const range = snow && (this.state?.snow?.heights === snow.heights ? this.state.snow.range : snowRange(snow.heights))
    const before = this.state?.snow
    if (this.state?.fog !== fog) this.sight.value = FULL - fog
    this.state = { offer, on, hide, fog, snow: snow && { ...snow, range }, hidden: (name, group) => hide.includes(name) || hide.includes(group) }
    this.root.hidden = false
    for (const button of this.looks) press(button, button.dataset.look === (look || ''))
    const shown = { ...offer, water: offer.water || offer.flow, fog: true, flyover: true }
    for (const [id, button] of Object.entries(this.tools)) {
      button.hidden = !shown[id]
      if (id in on) press(button, on[id])
    }
    this.#tellFog()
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
        this.ends[0].textContent = metres(range.min)
        this.ends[1].textContent = metres(Number(this.slider.max))
      }
      this.#tellSnow()
      press(this.tools.snow, snow.value !== null)
    }
    if (offer.roads) {
      this.tools.roads.title = say(offer.roads.hint)
      this.#roads(offer.roads)
      for (const { pill, all, name, names, group } of this.pills.values()) {
        if (pill) press(pill, !this.state.hidden(name, group))
        else all.textContent = say(names.some(n => !this.state.hidden(n, group)) ? 'roads.hide_all' : 'roads.show_all')
      }
      this.tunnels.querySelector('input').checked = tunnels
      this.markings.querySelector('input').checked = on.markings
      press(this.tools.roads, hide.length > 0)
    }
    if (this.open && (!shown[this.open] || (this.open === 'water' && !offer.flow))) this.show(null)
    this.#expand()
  }
}
