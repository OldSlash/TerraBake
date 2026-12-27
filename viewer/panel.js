// The bake panel: the page's part of `?bake=1`, shown only when the page is served by
// `terrabake serve`. An area is chosen or made (a point by latitude and longitude, pasted,
// clicked on the base map, or from an open map; a rectangle, a box or a polygon), every
// setting set in a form built from the server's description, a run checked, started,
// followed, stopped and its outputs opened. Plain DOM; the logic lives in the pure modules
// (point.js, towns.js, form.js, area.js, basemap.js), tested under Node.

import { FormModel, FormError, expectedText, helpText, parseValue, providersText, refusalText, spacingAdvice, finerAreas, zoomNote } from './form.js'
import { parsePoint, parseLatitude, parseLongitude, formatPoint, checkLink, PointError } from './point.js'
import { townField } from './towns.js'
import { Region, regional, selected, strokeRegion, toggleTile } from './regions.js'
import { cellAt, centre, coverage, drawGrid, paint, progress, viewport, worldRequest } from './world.js'
import { quickArea, newArea, areaFromEntry, areaFile, polygonFromGeoJSON, runOutputs, endedIn, runCommands, bakeConfirmation, AreaError } from './area.js'
import { panelSearch } from './params.js'
import * as bm from './basemap.js'
import { MapLayer, screenRect } from './map-layer.js'
import { rememberedLook, settingsText, topBar } from './shell.js'
import { detailTiles } from './folders.js'
import { Told, hasWords, languageButton, number, say, toldBy } from './language.js'

const CHECK_DELAY_MS = 300
const POLL_MS = 1000
// A cached 4 km city tile can finish in just 200 ms.
const GRID_POLL_MS = 100
const FINISHED = new Set(['done', 'failed', 'stopped', 'interrupted'])

/** `GET /api/info` of the page's own server when it answers as `terrabake serve` does, else
 * null (any other server, or none). */
export async function bakeServerInfo () {
  try {
    const answer = await fetch('/api/info', { cache: 'no-store' })
    if (!answer.ok) return null
    const info = await answer.json()
    return info && info.server === 'terrabake serve' ? info : null
  } catch {
    return null
  }
}

/** A refusal of the server ({ code, values, paths }) in the language of the page. */
export class ApiError extends Told {
  constructor (refusal, status = 0) {
    super(refusalText(refusal))
    this.paths = refusal.paths || []
    this.status = status
  }
}

async function api (method, path, body) {
  // every change goes as JSON, which the server requires of any method but GET and HEAD
  const init = { method, cache: 'no-store', headers: {} }
  if (method !== 'GET' && method !== 'HEAD') {
    init.headers['Content-Type'] = 'application/json'
    init.body = JSON.stringify(body === undefined ? {} : body)
  }
  const answer = await fetch(`/api/${path}`, init)
  let data
  try {
    data = await answer.json()
  } catch {
    data = null
  }
  if (!answer.ok) throw data?.code ? new ApiError(data, answer.status) : new Told(say('load.status', { file: `/api/${path}`, status: answer.status }))
  return data
}

// ------------------------------------------------------------------ DOM helpers

function el (tag, attrs = {}, ...children) {
  const node = document.createElement(tag)
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null || v === false) continue
    if (k === 'class') node.className = v
    else if (k === 'text') node.textContent = v
    else if (k.startsWith('on')) node.addEventListener(k.slice(2), v)
    else if (k === 'checked' || k === 'disabled' || k === 'value' || k === 'selected') node[k] = v
    else node.setAttribute(k, v === true ? '' : v)
  }
  for (const child of children.flat()) {
    if (child === null || child === undefined || child === false) continue
    node.append(typeof child === 'string' ? document.createTextNode(child) : child)
  }
  return node
}

function replace (node, ...children) {
  node.replaceChildren(...children.flat().filter(c => c !== null && c !== undefined && c !== false))
}

function numberText (value) {
  if (value === null || value === undefined) return ''
  return String(value)
}

function timeText (iso) {
  if (!iso) return ''
  return iso.replace('T', ' ').replace(/\.\d+Z$/, ' UTC').replace(/Z$/, ' UTC')
}

const kilometres = (metres, digits = null) => say('unit.km', { n: number(metres / 1000, { digits }) })
const stateText = state => (hasWords(`run.state.${state}`) ? say(`run.state.${state}`) : state)
// the unit of a setting, as the server's description names it
const UNITS = { m: 'm', 'm²': 'm2', s: 's', MB: 'mb', MiB: 'mib' }
const unitText = unit => (UNITS[unit] ? say(`unit.${UNITS[unit]}`, { n: '' }).trim() : unit === 'tiles' ? say('unit.tiles') : unit)

// ------------------------------------------------------------------ the panel

/** Show the panel in `container` for the address `params`; `state` is the page's
 * `window.viewerState`. Resolves once the panel and, when there is one, the coarse base
 * map are drawn. */
export async function showPanel (container, info, params, state) {
  const started = performance.now()
  const [settings, areas, presets, runs, basemap, detail] = await Promise.all([
    api('GET', 'settings'),
    api('GET', 'areas'),
    api('GET', 'presets'),
    api('GET', 'runs'),
    api('GET', 'basemap'),
    settingsText().then(detailTiles)
  ])
  const P = {
    info,
    settings,
    form: new FormModel(settings, info.steps),
    folders: areas.folders,
    areas: areas.areas,
    presets: presets.presets,
    runs: runs.runs,
    basemap: basemap.basemap,
    area: newArea(params.anchor ? { lon: params.anchor.lon, lat: params.anchor.lat } : null),
    check: null,
    checkError: null,
    checking: false,
    confirmed: false,
    steps: new Set(info.steps),
    bakedDir: '',
    run: null,
    log: '',
    logFrom: 0,
    poll: null,
    stopAsked: false,
    polygonClick: false,
    message: null,
    timer: null
  }
  state.panel = { area: null, check: null, run: null, basemap: { coarse_ms: null, fine_ms: null } }
  if (params.area) {
    const entry = P.areas.find(a => a.folder === params.area.folder && a.key === params.area.key)
    if (!entry) throw new Told(say('address.no_area', { area: `${params.area.folder}/${params.area.key}`, list: P.areas.map(a => `${a.folder}/${a.key}`).join(', ') }))
    P.area = areaFromEntry(entry)
  }

  // ---------------------------------------------------------------- layout
  const side = el('div', { id: 'panel-side' })
  const mapBox = el('div', { id: 'panel-map' })
  const canvas = el('canvas', { id: 'basemap' })
  const mapStatus = el('div', { id: 'basemap-status' })
  const [mapWidth, mapSource, mapUse] = [el('span'), el('span', { id: 'basemap-source' }), el('span')]
  const mapHint = el('div', { id: 'basemap-hint' }, mapWidth, mapSource, mapUse)
  mapBox.append(canvas, mapStatus, mapHint)
  // the page is loaded anew in another language: its address keeps the area, the point and the run,
  // and what it does not hold is asked about
  const button = languageButton({
    changed: () => window.location.reload(),
    may: () => !(P.form.own.size || P.form.ownOptions.size || grid.undo.length || (P.area.folder && P.area.edited)) || window.confirm(say('language.unsaved')),
    failed: fail
  })
  container.replaceChildren(topBar('bake', true, button), side, mapBox)
  container.hidden = false

  const areaSection = el('section', { id: 'panel-area' })
  const settingsSection = el('section', { id: 'panel-settings' })
  const runSection = el('section', { id: 'panel-run' })
  const runsSection = el('section', { id: 'panel-runs' })
  const grid = {
    enabled: false, edge: info.world_size_m, tool: 'Paint', limit: 128,
    cells: new Map(), selection: new Map(), view: null, message: '', zoom: true,
    mask: new Region(), brush: 32, omit: new Map(), undo: [], again: false
  }
  const fold = (title, child, open = false) => el('details', { class: 'fold', open }, el('summary', { text: title }), child)
  const pointTab = el('button', { text: say('bake.point'), onclick: () => mode(false) })
  const worldTab = el('button', { text: say('bake.world'), onclick: () => mode(true) })
  const tabs = el('div', { class: 'modes' }, pointTab, worldTab)
  tabs.hidden = !grid.edge
  const backup = () => {
    grid.undo.push({ bytes: grid.mask.bytes.slice(), selection: new Map(grid.selection), omit: new Map(grid.omit), edge: grid.edge })
    if (grid.undo.length > 12) grid.undo.shift()
  }
  function resetSelection (bytes) {
    grid.mask = new Region(bytes)
    grid.selection.clear()
    grid.omit.clear()
    grid.message = ''
    P.problem = ''
    refreshAction()
    drawMap()
  }
  function fill (bytes) {
    backup()
    resetSelection(bytes)
  }
  const undo = el('button', { id: 'world-undo', text: say('world.undo'), onclick: () => {
    const saved = grid.undo.pop()
    if (!saved) return
    grid.mask = new Region(saved.bytes)
    grid.selection = saved.selection
    grid.omit = saved.omit
    grid.edge = saved.edge
    edgeSelect.value = String(grid.edge)
    P.problem = ''
    reloadGrid()
    refreshAction()
  } })
  const actions = el('div', { class: 'fills' },
    el('button', { id: 'world-land', text: say('world.land'), onclick: () => fill(grid.land) }),
    el('button', { id: 'world-all', text: say('world.all'), onclick: () => fill(new Uint8Array(grid.mask.bytes.length).fill(255)) }),
    el('button', { id: 'world-clear', text: say('world.clear'), onclick: () => fill() }), undo)
  const tools = el('div', { class: 'tools' }, ...['Paint', 'Erase', 'Tile', 'Pan'].map(tool =>
    el('button', { text: say(`world.${tool.toLowerCase()}`), 'data-tool': tool, onclick: () => { grid.tool = tool; refreshAction() } })))
  const brushText = el('output', { text: grid.brush + ' px' })
  const brush = el('input', { id: 'world-brush', type: 'range', min: 6, max: 160, step: 2, value: grid.brush,
    oninput: () => { grid.brush = Number(brush.value); brushText.textContent = grid.brush + ' px' } })
  const cursor = el('div', { id: 'brush-preview', hidden: true })
  mapBox.append(cursor)
  const edgeSelect = el('select', { id: 'world-size', onchange: () => {
    backup()
    if (grid.selection.size || grid.omit.size) {
      if (!window.confirm(say('world.edge.ask'))) {
        edgeSelect.value = String(grid.edge)
        grid.undo.pop()
        return
      }
      grid.selection.clear()
      grid.omit.clear()
    }
    grid.edge = Number(edgeSelect.value)
    grid.message = ''
    P.problem = ''
    reloadGrid()
    renderRun()
  } }, ...[...new Set([...(info.world_edges || []), grid.edge])].filter(Boolean).sort((a, b) => a - b)
    .map(n => el('option', { value: n, text: kilometres(n), selected: n === grid.edge })))
  const legend = el('div', { class: 'grid-key' }, ...['selected', 'queued', 'baking', 'baked'].map((label, i) =>
    el('span', {}, el('b', { text: ['+', '…', '●', '✓'][i] }), say(`world.${label}`))))
  const again = el('input', { type: 'checkbox', onchange: () => { grid.again = again.checked } })
  const rebake = el('label', { class: 'choice' }, again, ` ${say('world.again')}`)
  const worldBox = el('section', { id: 'world' },
    actions, el('p', { class: 'note', text: say('world.land.about') }),
    tools, el('div', { class: 'world-options' },
      el('label', { for: 'world-brush', text: say('world.brush') }), brush, brushText,
      el('label', { for: 'world-size', text: say('world.edge') }), edgeSelect),
    legend, rebake)
  const title = el('h2')
  const description = el('p')
  const summary = el('div', { id: 'selection', 'aria-live': 'polite' })
  const primary = el('button', { id: 'start', onclick: () => start().catch(fail) })
  const alert = el('div', { class: 'error-line', role: 'alert' })
  const result = el('section', { id: 'activity' })
  const checks = fold(say('bake.steps_output'), runSection)
  const settingsFold = fold(say('bake.advanced'), settingsSection)
  const history = fold(say('bake.history'), runsSection)
  const options = el('div', { id: 'options' }, areaSection, checks, settingsFold, history)
  const town = townField({
    el,
    api,
    chosen: ({ lat, lon }) => {
      const point = { lat, lon }
      if (grid.enabled || (P.area.folder && !P.area.writable && !P.area.edited)) showPlace(point)
      else setPoint(point, 'push')
    },
    fetchList: () => runAlone(P.info.towns_step)
  })
  const intro = el('section', { id: 'intro' }, tabs, town.node, title, description, worldBox, summary, primary, alert)
  side.append(intro, result, options)
  const zoom = factor => {
    if (!view) return
    view = factor ? bm.zoomAt(view, view.width / 2, view.height / 2, factor) : bm.worldView(view.width, view.height)
    drawMap()
  }
  const focus = el('button', { text: say('map.to_selection'), onclick: () => grid.enabled ? fitGrid() : fitArea() })
  const coords = el('span')
  mapBox.append(el('div', { class: 'map-top' }, focus, coords),
    el('div', { class: 'map-zoom' }, ...[['+', 2, say('map.zoom_in')], ['−', 0.5, say('map.zoom_out')], ['◎', 0, say('map.world')]].map(([text, factor, title]) =>
      el('button', { title, 'aria-label': title, text, onclick: () => zoom(factor) }))))

  // ---------------------------------------------------------------- the address
  const address = () => panelSearch({
    area: P.area.folder && !P.area.edited ? { folder: P.area.folder, key: P.area.key } : null,
    anchor: (!P.area.folder || P.area.edited) && P.area.point ? { lon: round7(P.area.point.lon), lat: round7(P.area.point.lat) } : null,
    run: P.run ? P.run.name : null
  })
  const push = () => {
    const next = window.location.pathname + address()
    if (next !== window.location.pathname + window.location.search) window.history.pushState(null, '', next)
  }
  const replaceAddress = () => window.history.replaceState(null, '', window.location.pathname + address())
  window.addEventListener('popstate', () => window.location.reload())

  // ---------------------------------------------------------------- the area
  const changeArea = (how = 'push') => {
    P.confirmed = false
    renderArea()
    scheduleCheck()
    if (how === 'push') push()
    else if (how === 'replace') replaceAddress()
    drawMap()
  }
  // a point typed or pasted brings the map to it once the check has drawn the area; a
  // point clicked leaves the map where it is
  const setPoint = (point, how = 'push', fit = true) => {
    P.area.point = point
    if (P.area.folder) P.area.edited = true
    P.fitNext = fit
    changeArea(how)
  }

  function pointSection () {
    const a = P.area
    const latError = el('div', { class: 'error-line' })
    const lonError = el('div', { class: 'error-line' })
    const lat = el('input', { id: 'point-lat', type: 'text', inputmode: 'decimal', spellcheck: 'false', autocomplete: 'off', value: a.point ? String(a.point.lat) : '', disabled: !a.writable && !a.edited && Boolean(a.folder) })
    const lon = el('input', { id: 'point-lon', type: 'text', inputmode: 'decimal', spellcheck: 'false', autocomplete: 'off', value: a.point ? String(a.point.lon) : '', disabled: !a.writable && !a.edited && Boolean(a.folder) })
    // each field refuses its own wrong value; the point is set when both hold one
    const take = () => {
      let la = null
      let lo = null
      latError.textContent = ''
      lonError.textContent = ''
      if (lat.value.trim() !== '') {
        try { la = parseLatitude(lat.value) } catch (e) { latError.textContent = e.message }
      }
      if (lon.value.trim() !== '') {
        try { lo = parseLongitude(lon.value) } catch (e) { lonError.textContent = e.message }
      }
      if (la !== null && lo !== null && (!a.point || a.point.lat !== la || a.point.lon !== lo)) setPoint({ lat: la, lon: lo }, 'push')
    }
    lat.addEventListener('change', take)
    lon.addEventListener('change', take)
    const paste = el('input', { id: 'point-paste', type: 'text', spellcheck: 'false', autocomplete: 'off', placeholder: '35.685, 139.753', disabled: !a.writable && !a.edited && Boolean(a.folder) })
    const pasteError = el('div', { class: 'error-line', id: 'point-paste-error' })
    const read = () => {
      pasteError.textContent = ''
      if (!paste.value.trim()) return
      try {
        const p = parsePoint(paste.value)
        paste.value = ''
        setPoint(p, 'push')
      } catch (e) {
        if (!(e instanceof PointError)) throw e
        pasteError.textContent = e.message
      }
    }
    paste.addEventListener('change', read)
    paste.addEventListener('keydown', e => { if (e.key === 'Enter') read() })
    const shown = a.point
      ? el('div', { id: 'point-shown' }, el('span', { class: 'point-text', text: formatPoint(a.point) }), ' ', el('a', { href: checkLink(a.point), target: '_blank', rel: 'noopener noreferrer', text: `${say('point.check')} ↗` }))
      : el('div', { id: 'point-shown', class: 'note', text: say('point.none') })
    return el('div', { class: 'block' },
      el('div', { class: 'row' },
        el('label', { for: 'point-lat', text: say('point.latitude') }), lat, el('span', { class: 'unit', text: say('point.latitude.range') })),
      latError,
      el('div', { class: 'row' },
        el('label', { for: 'point-lon', text: say('point.longitude') }), lon, el('span', { class: 'unit', text: say('point.longitude.range') })),
      lonError,
      el('div', { class: 'row' }, el('label', { for: 'point-paste', text: say('point.paste') }), paste, el('button', { type: 'button', onclick: read, text: say('point.read') }), el('span', { class: 'unit', text: say('point.paste.hint') })),
      pasteError,
      shown)
  }

  function outlineSection () {
    const a = P.area
    const locked = !a.writable && !a.edited && Boolean(a.folder)
    const o = a.outline
    const choose = kind => {
      if (o.kind === kind) return
      if (kind === 'rect') a.outline = { kind, size_m: [10000, 10000] }
      if (kind === 'box') a.outline = { kind, box: P.check && P.check.ok ? [...P.check.area.fetch_region.box].map(v => Math.round(v * 1e4) / 1e4) : [0, 0, 0, 0] }
      if (kind === 'polygon') a.outline = { kind, polygon: [] }
      if (a.folder) a.edited = true
      P.polygonClick = kind === 'polygon'
      changeArea('replace')
    }
    const radios = ['rect', 'box', 'polygon'].map(kind => el('label', { class: 'choice' },
      el('input', { type: 'radio', name: 'outline-kind', value: kind, checked: o.kind === kind, disabled: locked, onchange: () => choose(kind) }),
      ` ${say({ rect: 'area.rectangle', box: 'area.box', polygon: 'area.polygon' }[kind])}`))
    let body
    const error = el('div', { class: 'error-line' })
    const edited = () => {
      if (a.folder) a.edited = true
      changeArea('replace')
    }
    if (o.kind === 'rect') {
      const w = el('input', { id: 'outline-width', type: 'text', value: numberText(o.size_m[0]), disabled: locked, size: 8 })
      const h = el('input', { id: 'outline-height', type: 'text', value: numberText(o.size_m[1]), disabled: locked, size: 8 })
      const take = () => {
        const W = Number(w.value)
        const H = Number(h.value)
        if (!(W > 0 && H > 0)) {
          error.textContent = say('area.error.size')
          return
        }
        o.size_m = [W, H]
        edited()
      }
      w.addEventListener('change', take)
      h.addEventListener('change', take)
      body = el('div', { class: 'row' }, el('label', { text: say('area.size.label') }), w, ' × ', h, el('span', { class: 'unit', text: say('area.size.unit') }))
    } else if (o.kind === 'box') {
      const inputs = ['west', 'south', 'east', 'north'].map(side => say(`area.${side}`)).map((n, k) => el('input', { type: 'text', title: n, placeholder: n, value: numberText(o.box[k]), disabled: locked, size: 9 }))
      const take = () => {
        const box = inputs.map(i => Number(i.value))
        if (!box.every(Number.isFinite) || !(box[0] < box[2] && box[1] < box[3])) {
          error.textContent = say('area.error.box')
          return
        }
        o.box = box
        edited()
      }
      inputs.forEach(i => i.addEventListener('change', take))
      body = el('div', { class: 'row' }, el('label', { text: say('area.box.label') }), ...inputs, el('span', { class: 'unit', text: say('area.box.unit') }))
    } else {
      const text = el('textarea', { id: 'outline-geojson', rows: 3, spellcheck: 'false', placeholder: say('area.geojson.hint'), disabled: locked })
      const take = () => {
        error.textContent = ''
        if (!text.value.trim()) return
        try {
          o.polygon = polygonFromGeoJSON(text.value)
          P.polygonClick = false
          edited()
        } catch (e) {
          if (!(e instanceof AreaError)) throw e
          error.textContent = e.message
        }
      }
      text.addEventListener('change', take)
      body = el('div', { class: 'block' },
        text,
        el('div', { class: 'row' },
          el('label', { class: 'choice' }, el('input', { type: 'checkbox', checked: P.polygonClick, disabled: locked, onchange: e => { P.polygonClick = e.target.checked; renderArea(); drawMap() } }), ` ${say('area.click_points')}`),
          el('button', { type: 'button', disabled: locked || !o.polygon.length, onclick: () => { o.polygon = []; edited() }, text: say('area.clear') }),
          el('span', { class: 'note', text: say('area.points', { count: o.polygon.length }) })))
    }
    return el('div', { class: 'block' }, el('div', { class: 'row' }, el('label', { text: say('area.outline') }), ...radios), body, error)
  }

  function saveSection () {
    const a = P.area
    const writable = P.folders.filter(f => f.writable)
    const folderSelect = el('select', { id: 'save-folder' }, ...writable.map(f => el('option', { value: String(f.index), text: f.path, selected: a.folder === f.path })))
    const key = el('input', { id: 'save-key', type: 'text', spellcheck: 'false', value: a.folder && a.writable && !a.copyOf ? a.key : '', placeholder: say('area.key.example'), size: 16 })
    const name = el('input', { id: 'save-name', type: 'text', value: a.name, placeholder: say('area.name.example'), size: 22 })
    const error = el('div', { class: 'error-line', id: 'save-error' })
    const save = async () => {
      error.textContent = ''
      try {
        const file = areaFile(a, name.value.trim())
        const folder = P.folders[Number(folderSelect.value)]
        const written = await api('PUT', `areas/${folderSelect.value}/${encodeURIComponent(key.value.trim())}`, file)
        P.areas = (await api('GET', 'areas')).areas
        P.area = areaFromEntry(written)
        P.message = say('area.was_saved', { file: `${folder.path}/${written.key}.toml` })
        changeArea('push')
      } catch (e) {
        if (!(e instanceof ApiError) && !(e instanceof AreaError)) throw e
        error.textContent = e.message
      }
    }
    if (!writable.length) return el('div', { class: 'note', text: say('area.no_folder') })
    const locked = a.folder && !a.writable && !a.edited
    return el('div', { class: 'block' },
      locked ? el('div', { class: 'note', id: 'read-only' }, `${say('area.folder_locked', { folder: a.folder })} `, el('button', { type: 'button', id: 'copy-area', onclick: () => { a.edited = false; a.writable = true; a.copyOf = `${a.folder}/${a.key}`; renderArea() }, text: say('area.copy') })) : null,
      locked ? null : el('div', { class: 'row' }, el('label', { text: say('area.save_in') }), folderSelect, el('span', { text: '/' }), key, el('span', { text: '.toml' })),
      locked ? null : el('div', { class: 'row' }, el('label', { for: 'save-name', text: say('area.name') }), name, el('button', { type: 'button', id: 'save-area', onclick: save, text: say(a.folder && a.writable && !a.copyOf ? 'area.save' : 'area.save_new') })),
      error,
      P.message ? el('div', { class: 'ok-line', text: P.message }) : null)
  }

  function renderArea () {
    const a = P.area
    const expanded = Array.from(areaSection.children, section => section.open)
    const select = el('select', { id: 'area-choice' },
      el('option', { value: '', text: say('area.new.choice'), selected: !a.folder }),
      ...P.folders.map(f => el('optgroup', { label: `${f.path}/${f.writable ? '' : ` ${say('area.read_only')}`}` },
        ...P.areas.filter(e => e.folder === f.path).map(e => el('option', { value: `${e.folder}/${e.key}`, text: `${e.key} — ${e.name || (e.error ? refusalText(e.error) : '')}`, selected: a.folder === e.folder && a.key === e.key && !a.copyOf })))))
    select.addEventListener('change', () => {
      P.message = null
      if (!select.value) {
        P.area = newArea(P.area.point)
      } else {
        const entry = P.areas.find(e => `${e.folder}/${e.key}` === select.value)
        P.area = areaFromEntry(entry)
      }
      P.polygonClick = false
      P.fitNext = true
      changeArea('push')
    })
    let title = a.folder ? `${a.folder}/${a.key}` : say('area.new')
    if (a.folder && a.edited) title = say('area.changed', { area: title })
    if (a.folder && a.copyOf) title = say('area.copy_of', { area: title, source: a.copyOf })
    replace(areaSection,
      fold(say('area.coordinates'), pointSection(), expanded[0]),
      fold(say('area.size'), outlineSection(), expanded[1]),
      fold(say('area.saved'), el('div', {},
        el('div', { class: 'row' }, el('label', { for: 'area-choice', text: say('area.area') }), select),
        el('div', { class: 'note', id: 'area-title', text: title }),
        saveSection()), expanded[2]))
    state.panel.area = { folder: a.folder, key: a.key, edited: a.edited, point: a.point, outline: a.outline }
  }

  // ---------------------------------------------------------------- the check
  const areaRef = () => {
    const a = P.area
    if (a.folder && !a.edited && !a.copyOf) return { folder: a.folder, key: a.key }
    return { folder: '', key: a.key && /^[a-z0-9][a-z0-9-]*$/.test(a.key) ? a.key : 'new-area', inline: areaFile(a, a.name || say('area.new.name')) }
  }
  const orderedSteps = () => P.info.steps.filter(s => P.steps.has(s))
  const runBody = ref => ({ areas: [ref], steps: orderedSteps(), baked_dir: P.bakedDir.trim(), ...P.form.request() })

  // every change makes the last check stale: the drawing keeps it until the next answer,
  // but a run cannot start on it
  function scheduleCheck () {
    P.stale = true
    P.problem = ''
    P.revision = (P.revision || 0) + 1
    P.checking = false
    clearTimeout(P.timer)
    if (grid.enabled) { reloadGrid(); refreshAction(); return }
    refreshAction()
    P.timer = setTimeout(() => { runCheck().catch(fail) }, CHECK_DELAY_MS)
  }

  async function runCheck () {
    const revision = P.revision
    let ref
    try {
      ref = areaRef()
    } catch (e) {
      if (!(e instanceof AreaError)) throw e
      P.check = null
      P.checkError = { message: e.message, paths: [] }
      renderRun()
      drawMap()
      return
    }
    P.checking = true
    P.stale = false
    renderRun()
    try {
      const answer = await api('POST', 'check', runBody(ref))
      if (revision !== P.revision) return
      P.check = { ok: true, area: answer.areas[0], answer }
      P.checkError = null
    } catch (e) {
      if (!(e instanceof ApiError)) throw e
      if (revision !== P.revision) return
      P.check = null
      P.checkError = { message: e.message, paths: e.paths }
    } finally {
      if (revision === P.revision) P.checking = false
    }
    state.panel.check = P.check ? P.check.area : P.checkError
    renderRun()
    renderSettings()
    if (P.fitNext && P.check) {
      P.fitNext = false
      fitArea()
    }
    drawMap()
  }

  // ---------------------------------------------------------------- the settings form
  const openGroups = new Set(['bake.tiles'])

  function fieldControl (path) {
    const f = P.form.field(path)
    const v = P.form.view(path)
    const change = fn => () => {
      try {
        fn()
        afterForm(path)
      } catch (e) {
        if (!(e instanceof FormError)) throw e
        errors.set(path, e.message)
        renderSettings()
        refreshAction()
      }
    }
    const leftOut = f.may_be_left_out && f.kind !== 'number_table'
      ? el('label', { class: 'choice left-out' }, el('input', { type: 'checkbox', checked: !v.given, onchange: e => change(() => { if (e.target.checked) P.form.leaveOut(path); else P.form.set(path, v.value === null || v.value === undefined ? defaultFor(f) : v.value) })() }), ` ${say(f.kind === 'names' ? (f.when_left_out === null ? 'form.every_class' : 'form.none') : 'form.left_out')}`)
      : null
    let control
    const disabled = !v.given && f.kind !== 'number_table'
    switch (f.kind) {
      case 'bool':
        control = el('input', { type: 'checkbox', checked: Boolean(v.value), disabled, onchange: e => change(() => P.form.set(path, e.target.checked))() })
        break
      case 'choice':
        control = el('select', { disabled, onchange: e => change(() => P.form.set(path, e.target.value))() }, ...f.choices.map(c => el('option', { value: c, text: c, selected: v.value === c })))
        break
      case 'names': {
        const chosen = new Set(Array.isArray(v.value) ? v.value : [])
        control = el('div', { class: 'names' }, ...f.choices.map(c => el('label', { class: 'choice' }, el('input', {
          type: 'checkbox',
          // left out: every class, unless the setting says it means none (infrastructure types)
          checked: v.given || f.when_left_out !== null ? chosen.has(c) : true,
          disabled,
          onchange: e => change(() => {
            const next = new Set(chosen)
            if (e.target.checked) next.add(c)
            else next.delete(c)
            P.form.set(path, f.choices.filter(x => next.has(x)))
          })()
        }), ` ${c}`)))
        break
      }
      case 'number_table': {
        const rows = v.rows.map(r => el('div', { class: `table-row mark-${r.mark || 'none'}` },
          el('span', { class: 'row-name', text: r.name }),
          el('input', { type: 'text', size: 7, value: numberText(r.value), onchange: e => change(() => P.form.setRow(path, r.name, parseValue({ ...f, kind: 'number' }, e.target.value)))() }),
          el('button', { type: 'button', class: 'small', title: say('form.remove_row', { name: r.name }), onclick: change(() => P.form.removeRow(path, r.name)), text: '−' })))
        const name = el('input', { type: 'text', size: 10, placeholder: say('form.name'), class: 'new-row-name' })
        const value = el('input', { type: 'text', size: 7, placeholder: unitText(f.unit) || say('form.value'), class: 'new-row-value' })
        const add = change(() => {
          if (!name.value.trim()) throw new FormError(say('form.error.row_needs_name'))
          P.form.setRow(path, name.value.trim(), parseValue({ ...f, kind: 'number' }, value.value))
        })
        control = el('div', { class: 'table' }, ...rows,
          v.removed.length ? el('div', { class: 'note', text: say('form.removed', { names: v.removed.join(', ') }) }) : null,
          el('div', { class: 'table-row' }, name, value, el('button', { type: 'button', class: 'small add-row', onclick: add, text: say('form.add') })))
        break
      }
      case 'providers': {
        const text = el('textarea', { rows: 10, spellcheck: 'false', class: 'providers', disabled })
        text.value = providersText(v.value)
        text.addEventListener('change', change(() => P.form.set(path, parseValue(f, text.value))))
        control = text
        break
      }
      default: {
        const text = f.kind === 'numbers' ? (v.value || []).join(', ') : numberText(v.value)
        control = el('input', { type: 'text', value: text, disabled, size: f.kind === 'text' ? 28 : 9, onchange: e => change(() => P.form.set(path, parseValue(f, e.target.value)))() })
      }
    }
    return { control, leftOut, view: v, field: f }
  }

  function defaultFor (f) {
    if (f.kind === 'names') return [...f.choices]
    if (f.kind === 'bool') return false
    if (f.kind === 'number' || f.kind === 'whole') return f.minimum ?? 0
    if (f.kind === 'number_table') return {}
    if (f.kind === 'numbers') return []
    return ''
  }

  function bounds (f) {
    const parts = []
    if (f.minimum !== null && f.minimum !== undefined) parts.push(`${f.minimum_open ? '>' : '≥'} ${f.minimum}`)
    if (f.maximum !== null && f.maximum !== undefined) parts.push(`≤ ${f.maximum}`)
    return parts.join(', ')
  }

  const errors = new Map()

  // after a change of the form: the marks drawn again, and the run checked again (which
  // draws the tiles again when a tile setting changed)
  function afterForm (path) {
    errors.delete(path)
    P.confirmed = false
    renderSettings()
    renderRun()
    scheduleCheck()
  }

  function fieldRow (path, refusal) {
    const { control, leftOut, view, field } = fieldControl(path)
    const name = path.split('.').slice(2).join('.') || path.split('.')[1]
    const mark = view.mark ? el('span', { class: `mark mark-${view.mark}`, text: view.mark === 'own' ? say('form.mark.own') : say('form.mark.preset_name', { name: P.form.preset ? P.form.preset.name : '' }) }) : null
    const reset = view.source === 'own' ? el('button', { type: 'button', class: 'small reset', title: say('form.reset'), onclick: () => { P.form.resetPath(path); afterForm(path) }, text: '↺' }) : null
    const rules = P.form.rulesOf(path).map(r => el('div', { class: 'rule', text: `${say('form.rule', { rule: helpText(`rule.${r.paths.join('+')}`, r.text) })} (${r.paths.join(', ')})` }))
    const error = refusal.get(path) || errors.get(path)
    return el('div', { class: `field mark-${view.mark || 'none'}${error ? ' refused' : ''}`, id: `field-${path}`, 'data-path': path },
      el('div', { class: 'field-head' }, el('span', { class: 'field-name', text: name }), mark, reset, leftOut,
        el('span', { class: 'unit', text: [unitText(field.unit), bounds(field)].filter(Boolean).join(' · ') })),
      control,
      el('div', { class: 'help', text: helpText(`help.${path}`, field.help) }),
      ...(path === 'terrain.grid.cell_m' ? spacingRows(view.value) : []),
      ...rules,
      error ? el('div', { class: 'error-line', text: error }) : null)
  }

  /** Beside `terrain.grid.cell_m`: per area of the last check the spacing its terrain data
   * carries, with a control that takes it; the field is marked where it is finer, and the run
   * stays startable. */
  function spacingRows (cell) {
    if (!P.check || !P.check.ok) return []
    const advice = spacingAdvice(P.check.answer.areas, typeof cell === 'number' ? cell : null)
    if (!advice.length) return []
    const finer = finerAreas(advice)
    const rows = advice.map(a => {
      if (a.none) return el('div', { class: 'note spacing-advice', 'data-area': a.key, text: say('spacing.none', { area: a.name, reason: a.reason }) })
      const take = cell === a.spacing ? null : el('button', { type: 'button', class: 'small take-spacing', onclick: () => { P.form.set('terrain.grid.cell_m', a.spacing); afterForm('terrain.grid.cell_m') }, text: say('spacing.take', { spacing: a.spacing }) })
      return el('div', { class: `${a.finer ? 'warning-line' : 'note'} spacing-advice`, 'data-area': a.key },
        `${say('spacing.recommended', { area: a.name, spacing: a.spacing, source: a.source, resolution: a.resolution })}${a.finer ? `; ${say('spacing.finer', { cell })}` : ''} `, take)
    })
    if (finer.length) rows.unshift(el('div', { class: 'warning-line', id: 'spacing-finer', text: say('spacing.finer_areas', { areas: finer.map(a => `${a.name} (${a.source}, ${say('unit.m', { n: a.resolution })})`).join(', ') }) }))
    return rows
  }

  function optionRow (command, option) {
    const v = P.form.optionView(command, option.name)
    const set = value => { P.form.setOption(command, option.name, value); P.confirmed = false; renderSettings(); renderRun(); scheduleCheck() }
    let control
    if (option.kind === 'bool') {
      control = el('input', { type: 'checkbox', checked: Boolean(v.value), onchange: e => set(e.target.checked) })
    } else if (option.kind === 'names') {
      const chosen = new Set(v.value || [])
      control = el('div', { class: 'names' },
        el('label', { class: 'choice' }, el('input', { type: 'checkbox', checked: v.value === null, onchange: e => set(e.target.checked ? null : [...option.choices]) }), ` ${say('form.every_one')}`),
        ...option.choices.map(c => el('label', { class: 'choice' }, el('input', { type: 'checkbox', disabled: v.value === null, checked: v.value === null || chosen.has(c), onchange: e => { const n = new Set(chosen); if (e.target.checked) n.add(c); else n.delete(c); set(option.choices.filter(x => n.has(x))) } }), ` ${c}`)))
    } else {
      const input = el('input', { type: 'text', size: option.kind === 'text' ? 30 : 8, value: v.value === null ? '' : String(v.value), placeholder: option.may_be_none ? say('form.none') : '' })
      input.addEventListener('change', () => {
        const t = input.value.trim()
        if (t === '' && option.may_be_none) return set(null)
        if (option.kind === 'text') return set(t)
        const n = Number(t)
        if (!Number.isFinite(n) || (option.kind === 'whole' && !Number.isInteger(n))) {
          errors.set(`options.${command}.${option.name}`, say(option.kind === 'whole' ? 'form.error.whole' : 'form.error.number', { setting: option.flag, given: t }))
          renderSettings()
          return
        }
        errors.delete(`options.${command}.${option.name}`)
        set(n)
      })
      control = input
    }
    const mark = v.mark ? el('span', { class: `mark mark-${v.mark}`, text: say(`form.mark.${v.mark}`) }) : null
    const reset = v.source === 'own' ? el('button', { type: 'button', class: 'small reset', onclick: () => { P.form.resetOption(command, option.name); renderSettings(); scheduleCheck() }, text: '↺' }) : null
    const error = errors.get(`options.${command}.${option.name}`)
    return el('div', { class: `field mark-${v.mark || 'none'}`, id: `option-${command}-${option.name}` },
      el('div', { class: 'field-head' }, el('span', { class: 'field-name', text: option.flag }), mark, reset, el('span', { class: 'unit', text: option.minimum !== null && option.minimum !== undefined ? `≥ ${option.minimum}` : '' })),
      control,
      el('div', { class: 'help', text: helpText(`help.option.${command}.${option.name}`, option.help) }),
      error ? el('div', { class: 'error-line', text: error }) : null)
  }

  function presetBlock () {
    const select = el('select', { id: 'preset-choice' },
      el('option', { value: '', text: say('form.preset.none'), selected: !P.form.preset }),
      ...P.presets.map(p => el('option', { value: p.name, text: p.error ? say('form.preset.refused', { name: p.name, reason: refusalText(p.error) }) : p.name, selected: P.form.preset && P.form.preset.name === p.name, disabled: Boolean(p.error) })))
    select.addEventListener('change', () => {
      const preset = P.presets.find(p => p.name === select.value) || null
      P.form.applyPreset(preset)
      errors.clear()
      renderSettings()
      P.confirmed = false
      scheduleCheck()
    })
    const name = el('input', { id: 'preset-name', type: 'text', size: 14, placeholder: say('form.name'), spellcheck: 'false' })
    const error = el('div', { class: 'error-line', id: 'preset-error' })
    const save = async () => {
      error.textContent = ''
      try {
        const body = P.form.presetToSave(name.value.trim())
        const saved = await api('PUT', `presets/${encodeURIComponent(name.value.trim())}`, { changes: body.changes, unset: body.unset, options: body.options })
        P.presets = (await api('GET', 'presets')).presets
        P.form.applyPreset(saved)
        renderSettings()
        scheduleCheck()
      } catch (e) {
        if (!(e instanceof ApiError)) throw e
        error.textContent = e.message
      }
    }
    const remove = async () => {
      if (!P.form.preset) return
      error.textContent = ''
      const name = P.form.preset.name
      try {
        await api('DELETE', `presets/${encodeURIComponent(name)}`)
        P.presets = (await api('GET', 'presets')).presets
        P.form.applyPreset(null)
        renderSettings()
        scheduleCheck()
      } catch (e) {
        if (!(e instanceof ApiError)) throw e
        error.textContent = e.message
      }
    }
    const removing = el('span', { class: 'confirm' })
    const askRemove = () => replace(removing, `${say('form.preset.remove.ask', { name: P.form.preset.name })} `, el('button', { type: 'button', id: 'preset-remove-yes', onclick: remove, text: say('form.preset.remove.yes') }), el('button', { type: 'button', onclick: () => replace(removing), text: say('form.no') }))
    return el('div', { class: 'block' },
      el('div', { class: 'row' }, el('label', { for: 'preset-choice', text: say('form.preset') }), select, P.form.preset ? el('button', { type: 'button', id: 'preset-remove', onclick: askRemove, text: say('form.preset.remove') }) : null, removing),
      el('div', { class: 'row' }, el('label', { for: 'preset-name', text: say('form.save_as') }), name, el('button', { type: 'button', id: 'preset-save', onclick: save, text: say('form.save_preset') }), el('span', { class: 'note', text: say('form.save_preset.hint') })),
      error)
  }

  function renderSettings () {
    const refusal = P.checkError ? P.form.refusalOn(P.checkError) : new Map()
    const changed = P.form.changed()
    const changedList = changed.length
      ? el('ul', { id: 'changed-list' }, ...changed.map(p => {
          const v = P.form.view(p)
          const value = v.given ? JSON.stringify(v.value) : say('form.left_out')
          return el('li', {}, el('a', { href: `#field-${p}`, onclick: e => { e.preventDefault(); openGroups.add(p.split('.').slice(0, 2).join('.')); renderSettings(); document.getElementById(`field-${p}`)?.scrollIntoView({ block: 'center' }) }, text: p }), ` = ${value.length > 60 ? value.slice(0, 57) + '…' : value}`, v.mark ? el('span', { class: `mark mark-${v.mark}`, text: say(`form.mark.${v.mark}`) }) : null)
        }))
      : el('div', { class: 'note', text: P.form.preset ? say('form.as_preset', { name: P.form.preset.name }) : say('form.as_shipped') })
    const groups = []
    let file = null
    for (const g of P.form.groups()) {
      if (grid.enabled && (g.file === 'terrain' || g.key === 'bake.output')) continue
      if (g.file !== file) {
        file = g.file
        groups.push(el('h3', { text: `${g.file}.toml` }))
      }
      const marked = g.paths.filter(p => P.form.view(p).mark).length
      const refused = g.paths.some(p => refusal.has(p))
      const open = openGroups.has(g.key) || refused
      const details = el('details', { class: 'group', open, 'data-group': g.key },
        el('summary', {}, `[${g.table}]`, marked ? el('span', { class: 'mark mark-own', text: say('form.marked', { count: marked }) }) : null, refused ? el('span', { class: 'mark refused-mark', text: say('form.refused') }) : null,
          g.paths.some(p => P.form.view(p).source === 'own') ? el('button', { type: 'button', class: 'small reset', onclick: e => { e.preventDefault(); P.form.resetTable(g.key); afterForm(g.key) }, text: say('form.reset_table') }) : null),
        ...(open ? g.paths.filter(p => !grid.enabled || !['bake.tiles.mode', 'bake.tiles.size_m'].includes(p)).map(p => fieldRow(p, refusal)) : []))
      details.addEventListener('toggle', () => {
        if (details.open === openGroups.has(g.key)) return
        if (details.open) openGroups.add(g.key)
        else openGroups.delete(g.key)
        renderSettings()
      })
      groups.push(details)
    }
    const options = P.form.commands.map(command => {
      if (grid.enabled && !['fetch', 'bake'].includes(command)) return null
      const list = (P.settings.options[command] || [])
      if (!list.length) return null
      const key = `options.${command}`
      const open = openGroups.has(key)
      const details = el('details', { class: 'group', open, 'data-group': key }, el('summary', {}, `terrabake ${command}`), ...(open ? list.map(o => optionRow(command, o)) : []))
      details.addEventListener('toggle', () => {
        if (details.open === openGroups.has(key)) return
        if (details.open) openGroups.add(key)
        else openGroups.delete(key)
        renderSettings()
      })
      return details
    })
    replace(settingsSection,
      el('h2', { text: say('form.title') }),
      presetBlock(),
      el('div', { class: 'row' }, el('strong', { text: say('form.changed') }), el('button', { type: 'button', id: 'reset-all', class: 'small', onclick: () => { P.form.resetAll(); errors.clear(); afterForm('') }, text: say('form.reset_all') })),
      changedList,
      ...groups,
      el('h3', { text: say('form.options') }),
      ...options)
    state.panel.request = P.form.request()
  }

  // ---------------------------------------------------------------- the run
  function checkView () {
    if (P.checking) return el('div', { class: 'note', text: say('check.checking') })
    if (P.checkError) return el('div', { class: 'error-line', id: 'check-error', text: `${say('check.refused', { reason: P.checkError.message })}${P.checkError.paths.length ? ` (${P.checkError.paths.join(', ')})` : ''}` })
    if (!P.check) return el('div', { class: 'note', text: say('check.not_yet') })
    const a = P.check.area
    const figures = [say('unit.km2', { n: number(a.km2, { digits: 1, grouped: true }) }), say('check.tiles', { count: a.tiles }), say('check.chunks', { count: a.chunks })]
    const lines = [
      el('div', { id: 'check-figures', text: `${a.name}: ${figures.join(' · ')}` }),
      ...expectedText(a.expected).map(text => el('div', { class: 'warning-line', text }))
    ]
    if (a.extras_lost) lines.unshift(el('div', { class: 'warning-line', id: 'extras-warning', text: say('check.extras_lost') }))
    const note = (key, values) => el('div', { class: 'note', text: say(key, values) })
    const warning = (key, values) => el('div', { class: 'warning-line', text: say(key, values) })
    const force = (step, id = null) => el('label', { class: 'choice' }, el('input', { type: 'checkbox', id, checked: P.form.optionView(step, 'force').value, onchange: e => { P.form.setOption(step, 'force', e.target.checked); renderSettings(); renderRun() } }), ` ${say('check.force')}`)
    const { fetch } = a
    if (P.steps.has('fetch')) {
      if (!fetch) lines.push(note('check.fetch.none'))
      else if (fetch.covers) lines.push(note('check.fetch.covers', { release: fetch.release, folder: fetch.folder }))
      else lines.push(el('div', { class: 'warning-line', id: 'fetch-not-covering' }, `${say('check.fetch.not_covering', { release: fetch.release })} `, force('fetch', 'force-fetch')))
    } else if (fetch && !fetch.covers) {
      lines.push(warning('check.fetch.add_force', { release: fetch.release }))
    } else if (!fetch) {
      lines.push(warning('check.fetch.add'))
    }
    const terrain = a.terrain_fetch
    if (P.steps.has('fetch-terrain') || P.steps.has('bake-terrain')) {
      const again = P.steps.has('fetch-terrain')
      if (!terrain) lines.push(note('check.terrain.none'))
      else if (terrain.error) lines.push(warning('check.terrain.error', { reason: refusalText(terrain.error) }))
      else {
        lines.push(el('div', { class: terrain.covers ? 'note' : 'warning-line', id: 'terrain-fetch' }, `${say(`check.terrain.${terrain.covers ? 'covers' : again ? 'again' : 'add'}`, { date: terrain.date })} `, again ? force('fetch-terrain') : null))
        const zoom = zoomNote(terrain)
        if (zoom) {
          lines.push(el('div', { class: zoom.differs ? 'warning-line' : 'note', id: 'terrain-zoom', text: zoom.text }))
          if (zoom.needsForce) lines.push(el('div', { class: 'warning-line', id: 'terrain-needs-force' }, `${zoom.forceText} `, again ? force('fetch-terrain', 'force-terrain-zoom') : say('check.zoom.add')))
        }
        if (terrain.uncredited_sources && terrain.uncredited_sources.length) lines.push(el('div', { class: 'note', id: 'listed-sources', text: say('check.listed_sources', { sources: terrain.uncredited_sources.join(', ') }) }))
      }
    }
    if (a.replaces.length) {
      lines.push(el('div', { class: 'warning-line', id: 'replaces', text: say('check.replaces', { files: a.replaces.join(', ') }) }))
      lines.push(el('label', { class: 'choice', id: 'confirm-replace' }, el('input', { type: 'checkbox', checked: P.confirmed, onchange: e => { P.confirmed = e.target.checked; renderRun() } }), ` ${say('check.replaces.yes')}`))
    }
    return el('div', { class: 'block', id: 'check-result' }, ...lines)
  }

  function canStart () {
    if (P.submitting || (P.run && !FINISHED.has(P.run.state))) return { ok: false, why: say('bake.in_progress') }
    if (errors.size) return { ok: false, why: [...errors.values()][0] }
    if (grid.enabled) return { ok: (grid.mask.count > 0 || grid.selection.size > 0) && !grid.error, why: grid.error || '' }
    if (!orderedSteps().length) return { ok: false, why: say('bake.choose_step') }
    try { areaRef() } catch (e) { return { ok: false, why: e.message } }
    return { ok: true, why: '' }
  }

  function gridStages () {
    return progress(P.run?.request?.size_m === grid.edge && (P.run?.request?.baked_dir || '') === P.bakedDir.trim() ? P.run : null)
  }

  function refreshAction () {
    const world = grid.enabled
    const go = canStart()
    state.panel.start = go
    state.panel.world = { enabled: world, cells: grid.cells.size, selected: [...grid.selection.keys()], omitted: grid.omit.size,
      overview: grid.zoom, size: grid.edge, region: grid.mask.count, tool: grid.tool, brush: grid.brush }
    undo.disabled = !grid.undo.length
    rebake.hidden = !regional(grid)
    if (!world || ['Pan', 'Tile'].includes(grid.tool)) cursor.hidden = true
    primary.disabled = !go.ok
    const count = grid.selection.size
    const existing = [...grid.selection.values()].filter(c => c.exists).length
    const ready = P.check && !P.stale && !P.checking && P.check.area
    const area = P.area
    const size = area.outline.size_m
    primary.textContent = P.submitting ? say('bake.preparing') : P.run && !FINISHED.has(P.run.state) ? say('bake.in_progress')
      : !world ? say('bake.start.area') : grid.mask.count ? say('bake.start.region') : count ? say(existing ? 'bake.start.again' : 'bake.start.tiles', { count }) : say('bake.start.none')
    title.textContent = say(world ? 'bake.title.world' : 'bake.title.area')
    description.textContent = say(world ? 'bake.about.world' : 'bake.about.area')
    focus.hidden = world ? !(count || P.run?.request.world?.length) : !P.area.point && !ready
    if (world) {
      const { published, damaged } = coverage(grid.cells, gridStages())
      const edits = [count && '+' + count, grid.omit.size && '−' + grid.omit.size].filter(Boolean).join(' / ')
      const selectedArea = `≈ ${say('unit.km2', { n: number(Math.round(grid.mask.area), { grouped: true }) })}${edits ? `  ·  ${say('world.edits', { edits })}` : ''}`
      replace(summary, el('strong', { text: grid.mask.count ? selectedArea : [say('world.count', { count }), existing && say('world.to_replace', { count: existing })].filter(Boolean).join(' · ') }),
        el('span', { text: grid.message || (grid.zoom ? say('world.overview') : [say('world.in_view', { count: published }), damaged && say('world.damaged', { count: damaged })].filter(Boolean).join(' · ')) }))
    } else {
      const dimensions = size ? say('unit.km', { n: size.map(n => number(n / 1000)).join(' × ') }) : say(`area.${area.outline.kind}`)
      replace(summary, el('strong', { text: area.point ? formatPoint(area.point) : ready?.name || say('bake.choose_place') }),
        el('span', { text: [dimensions, ready ? say('check.tiles', { count: ready.tiles }) : '', say('bake.steps', { count: orderedSteps().length })].filter(Boolean).join('  ·  ') }))
    }
    const refusal = !world && !P.stale && !P.checking && (area.point || area.outline.kind === 'box') && P.checkError
    alert.textContent = P.problem || (world && grid.error) || (refusal && refusal.message) || (errors.size || !world && !orderedSteps().length ? go.why : '')
    for (const button of tools.children) button.setAttribute('aria-pressed', String(button.dataset.tool === grid.tool))
    canvas.style.cursor = world && grid.tool === 'Pan' ? 'grab' : 'crosshair'
  }

  async function start () {
    if (!canStart().ok) return
    P.submitting = true
    P.problem = ''
    options.inert = true
    mapBox.inert = true
    tabs.inert = worldBox.inert = true
    refreshAction()
    try {
      let body
      if (grid.enabled) {
        const replace = [...grid.selection.values()].filter(c => c.exists).length
        const region = regional(grid)
        if (region && !window.confirm(`${say('world.start.ask', { selection: summary.firstChild.textContent })} ${say(grid.again ? 'world.start.replace_all' : 'world.start.reuse')}`)) return
        if (!region && replace && !window.confirm(say('world.replace.ask', { count: replace }))) return
        body = worldRequest(grid, P.form, P.bakedDir, region || replace > 0)
      } else {
        const invalid = [...areaSection.querySelectorAll('.error-line')].find(n => n.textContent)
        if (invalid) throw new AreaError(invalid.textContent)
        const ref = quickArea(P.area, P.folders, Date.now().toString(36) + '-' + crypto.randomUUID().slice(0, 8))
        if (ref.inline && P.areas.some(a => a.key === ref.key)) throw new AreaError(say('area.error.key'))
        body = runBody({ folder: ref.folder, key: ref.key })
        const check = await api('POST', 'check', { ...body, areas: [ref.inline ? { key: ref.key, inline: ref.inline } : body.areas[0]] })
        const { replaces } = check.areas[0]
        const confirmed = P.confirmed && !P.stale && replaces.every(p => P.check?.area.replaces.includes(p))
        const prompt = bakeConfirmation(check.areas[0], confirmed)
        if (prompt && !window.confirm(prompt)) return
        if (ref.inline) {
          const written = await api('PUT', `areas/${ref.index}/${ref.key}`, ref.inline)
          P.areas.push(written)
          P.area = areaFromEntry(written)
          renderArea()
          replaceAddress()
        }
      }
      const run = await api('POST', 'runs', body)
      if (grid.enabled) resetSelection()
      P.confirmed = false
      await showRun(run.run, run)
    } catch (e) {
      P.problem = toldBy(e)
      if (e.paths?.length) {
        P.checkError = { message: e.message, paths: e.paths }
        settingsFold.open = true
        renderSettings()
      }
      if (grid.enabled && e.status === 409) reloadGrid()
    } finally {
      P.submitting = false
      options.inert = mapBox.inert = tabs.inert = worldBox.inert = false
      refreshAction()
    }
  }

  function regionStatus (p) {
    if (!p) return el('div', { class: 'progress', text: say('run.preparing') })
    return el('div', { class: 'progress' },
      [say('run.regions', { finished: p.finished, count: p.bands }), hasWords(`run.phase.${p.phase}`) ? say(`run.phase.${p.phase}`) : p.phase, say('check.tiles', { count: p.done })].join(' · '),
      el('progress', { max: p.bands, value: p.finished }))
  }

  function runView () {
    const run = P.run
    if (!run) return null
    const stepRows = run.steps.map(s => el('tr', { class: `state-${s.state}` },
      el('td', { text: s.step }), el('td', { text: s.tile ? s.tile.join(' / ') : run.request.world ? say('run.selection') : s.area || '' }), el('td', { text: stateText(s.state) }),
      el('td', { class: 'num', text: s.seconds === null || s.seconds === undefined ? '' : say('unit.s', { n: s.seconds }) }),
      el('td', { class: 'num', text: s.exit_code === null || s.exit_code === undefined ? '' : String(s.exit_code) })))
    const ended = endedIn(run)
    const stop = !FINISHED.has(run.state)
      ? (P.stopAsked
          ? el('span', { class: 'confirm', id: 'stop-confirm' }, `${say('run.stop.ask')} `, el('button', { type: 'button', id: 'stop-yes', onclick: () => stopRun().catch(fail), text: say('run.stop.yes') }), el('button', { type: 'button', onclick: () => { P.stopAsked = false; renderRun() }, text: say('form.no') }))
          : el('button', { type: 'button', id: 'stop', onclick: () => { P.stopAsked = true; renderRun() }, text: say('run.stop') }))
      : null
    const outputs = FINISHED.has(run.state) ? runOutputs(run, path => P.terrainKnown.has(path)) : []
    // a map opens on its terrain when it has one, in the look last chosen
    const look = rememberedLook()
    const inLook = link => link + (look ? `&style=${look}` : '')
    function outputLink (output) {
      const link = inLook(output.terrainLink || output.link)
      if (output.kind !== 'strip') return el('a', { href: link, title: output.path, text: say(output.kind === 'set' ? 'run.view_set' : 'run.view_joined') })
      const strip = Number(output.path.split('/').at(-1))
      const tile = run.progress?.published?.[strip] || run.steps.find(s => s.tile?.[0] === strip && s.state === 'done')?.tile
      const camera = tile ? `&cam=${centre(tile, run.request.size_m).join(',')},${run.request.size_m * 1.5},0,25` : ''
      return el('a', { href: link + camera, title: output.path, text: say('run.view_strip', { strip }) })
    }
    const log = el('pre', { id: 'run-log', text: P.log })
    setTimeout(() => { log.scrollTop = log.scrollHeight }, 0)
    const baked = run.steps.filter(s => s.tile && s.state === 'done').length
    const times = [say('run.asked', { time: timeText(run.asked) }), run.started && say('run.started', { time: timeText(run.started) }), run.ended && say('run.ended', { time: timeText(run.ended) }), run.request?.preset && say('run.preset', { name: run.request.preset })]
    // what a step says when it fails is the output of its command, as the log has it
    return el('div', { class: 'block', id: 'run-view' },
      el('div', { class: 'row' }, el('strong', { text: say('run.title', { name: run.name }) }), el('span', { class: `run-state state-${run.state}`, id: 'run-state', text: stateText(run.state) }), stop),
      ended ? el('div', { class: run.state === 'failed' ? 'error-line' : 'warning-line', id: 'run-ended', text: `${stateText(ended.state)}: ${[ended.step, ended.area].filter(Boolean).join(' · ')}` }) : null,
      run.error ? el('div', { class: 'error-line', lang: 'en', text: run.error }) : null,
      run.request.mask ? regionStatus(run.progress) : run.request.world ? el('div', { class: 'progress' }, say('run.tiles', { done: baked, count: run.request.world.length }),
        el('progress', { max: run.request.world.length, value: baked })) : null,
      outputs.length ? el('div', { id: 'run-outputs' }, el('strong', { text: say('run.outputs') }), el('ul', {}, ...outputs.map(o => el('li', {},
        outputLink(o), o.terrainLink ? [' · ', el('a', { href: inLook(o.link), class: 'terrain', text: say('maps.flat') })] : null)))) : null,
      el('div', { class: 'note', text: times.filter(Boolean).join(', ') }),
      el('div', { class: 'steps-wrap' }, el('table', { class: 'steps' }, el('tr', {}, ...['step', 'area', 'state', 'time', 'exit'].map(h => el('th', { text: say(`run.${h}`) }))), ...stepRows)),
      el('details', { id: 'run-commands' }, el('summary', {}, `${say('run.commands')} `, el('button', { type: 'button', class: 'small', onclick: e => { e.preventDefault(); navigator.clipboard?.writeText(runCommands(run)) }, text: say('run.copy') })),
        el('pre', { class: 'commands', text: runCommands(run) })),
      el('details', { open: P.logOpen, ontoggle: e => { P.logOpen = e.target.open } }, el('summary', { text: say('run.log') }), log))
  }

  function renderRun () {
    const steps = P.info.steps.map(s => el('label', { class: 'choice' }, el('input', { type: 'checkbox', checked: P.steps.has(s), onchange: e => { if (e.target.checked) P.steps.add(s); else P.steps.delete(s); P.confirmed = false; renderRun(); scheduleCheck() } }), ` ${s}`))
    const output = grid.enabled && grid.folder?.edge === grid.edge ? grid.folder.dir : grid.enabled && grid.edge !== info.world_size_m ? `${P.info.baked_dir}/world-${grid.edge}m` : P.info.baked_dir
    const baked = el('input', { id: 'baked-dir', type: 'text', size: 18, value: P.bakedDir, placeholder: output, spellcheck: 'false' })
    baked.addEventListener('change', () => { P.bakedDir = baked.value; P.confirmed = false; scheduleCheck() })
    refreshAction()
    replace(runSection,
      grid.enabled ? null : el('div', { class: 'row', id: 'run-steps' }, el('label', { text: say('bake.steps.label') }), ...steps),
      el('div', { class: 'row' }, el('label', { for: 'baked-dir', text: say('bake.output') }), baked, el('span', { class: 'unit', text: say('bake.output.hint') })),
      grid.enabled ? null : el('button', { type: 'button', id: 'check', onclick: () => runCheck().catch(fail), text: say('check.button') }),
      grid.enabled ? null : checkView())
    replace(result, runView())
  }

  // ---------------------------------------------------------------- runs
  P.terrainKnown = new Set()
  async function showRun (name, data = null) {
    clearTimeout(P.poll)
    P.run = data || await api('GET', `runs/${name}`)
    grid.queued = null
    if (P.run.request.world && grid.edge) {
      P.bakedDir = P.run.request.baked_dir || ''
      if (!grid.enabled) mode(true)
      if (!data) {
        const request = P.run.request
        backup()
        grid.edge = request.size_m
        edgeSelect.value = String(grid.edge)
        const running = !FINISHED.has(P.run.state)
        resetSelection(!running && request.mask ? Region.decode(request.mask).bytes : undefined)
        const restored = ([k, i, j]) => ({
          id: [k, i, j],
          corners: [[0, 0], [1, 0], [1, 1], [0, 1]].map(([x, y]) => centre([k, i + x - 0.5, j + y - 0.5], grid.edge))
        })
        if (!running) {
          for (const id of request.world) grid.selection.set(id.join(), restored(id))
          for (const id of request.omit || []) grid.omit.set(id.join(), restored(id))
        }
        reloadGrid()
      }
      grid.queued = P.run.request.mask ? Region.decode(P.run.request.mask) : null
      grid.skipped = new Set((P.run.request.omit || []).map(id => id.join()))
    }
    P.log = ''
    P.logFrom = 0
    P.stopAsked = false
    push()
    await follow(true)
  }

  async function follow (initial = false) {
    if (!P.run) return
    const name = P.run.name
    const [run, log] = await Promise.all([api('GET', `runs/${name}`), api('GET', `runs/${name}/log?from=${P.logFrom}`)])
    if (!P.run || P.run.name !== name) return
    const changed = initial || Boolean(run.progress) || P.run.state !== run.state || run.steps.some((s, i) => P.run.steps[i]?.state !== s.state)
    P.run = run
    P.log += log.text
    P.logFrom = log.next
    if (FINISHED.has(run.state)) {
      if (run.state !== 'done') grid.queued = null
      await probeTerrain(run)
      if (grid.enabled) reloadGrid()
    }
    if (run.progress && run.progress.done !== grid.published) {
      grid.published = run.progress.done
      if (grid.enabled && !grid.zoom) reloadGrid()
    }
    if (changed) drawMap()
    state.panel.run = { name: run.name, state: run.state, steps: run.steps.map(s => ({ step: s.step, tile: s.tile, area: s.area, state: s.state, seconds: s.seconds, exit_code: s.exit_code })) }
    if (initial || FINISHED.has(run.state)) renderRun()
    else if (changed || log.text) {
      refreshAction()
      replace(result, runView())
    }
    if (!FINISHED.has(run.state)) {
      const fast = grid.enabled && run.request.world && !run.request.mask && !document.hidden
      P.poll = setTimeout(() => { follow().catch(fail) }, fast ? GRID_POLL_MS : POLL_MS)
    } else {
      P.runs = (await api('GET', 'runs')).runs
      renderRuns()
      if (run.steps.some(s => s.step === P.info.basemap_step) && run.state === 'done') {
        P.basemap = (await api('GET', 'basemap')).basemap
        await loadBasemap()
      }
      if (run.steps.some(s => s.step === P.info.towns_step)) await town.look()
      // a fetch may now cover the area: its check again, when there is an area to check
      if (!grid.enabled && run.steps.some(s => s.step === 'fetch' || s.step === 'fetch-terrain') && (P.area.point || P.area.outline.kind === 'box')) scheduleCheck()
    }
  }

  // whether an output made before the run has terrain: a point set's set.json with a terrain
  // part, a strip of the grid when the grid's set.json has one and the strip's folder holds
  // terrain tiles, a joined file with its terrain file beside it
  async function probeTerrain (run) {
    const seen = new Set()
    for (const step of run.steps) {
      for (const out of step.outputs || []) {
        if (seen.has(out)) continue
        seen.add(out)
        const strip = /^(.*\/grid)\/-?\d+$/.exec(out)
        if ((strip || /\/set\.json$/.test(out)) && !P.terrainKnown.has(out)) {
          try {
            const set = await (await fetch('/' + (strip ? `${strip[1]}/set.json` : out), { cache: 'no-store' })).json()
            if (set && set.terrain) {
              if (!strip) {
                P.terrainKnown.add(out)
              } else {
                const listing = await (await fetch(`/${out}/`, { cache: 'no-store' })).text()
                if (/\.terrain\.parquet/.test(listing)) P.terrainKnown.add(out)
              }
            }
          } catch {}
        }
        if (/\.city\.parquet$/.test(out)) {
          const beside = out.replace(/\.city\.parquet$/, '.terrain.parquet')
          try {
            const answer = await fetch('/' + beside, { method: 'HEAD', cache: 'no-store' })
            if (answer.ok) P.terrainKnown.add(beside)
          } catch {}
        }
      }
    }
  }

  async function stopRun () {
    if (!P.run) return
    try {
      await api('POST', `runs/${P.run.name}/stop`, {})
    } catch (e) {
      if (!(e instanceof ApiError)) throw e
    }
    P.stopAsked = false
    clearTimeout(P.poll)
    await follow(true)
  }

  function renderRuns () {
    const items = P.runs.map(r => el('li', { class: `state-${r.state}` },
      el('a', { href: window.location.pathname + panelSearch({ run: r.name }), onclick: e => { e.preventDefault(); showRun(r.name).catch(fail) }, text: r.name }),
      ` ${r.areas.join(', ') || say('run.no_area')} · ${r.steps.join(', ')}${r.preset ? ` · ${say('run.preset', { name: r.preset })}` : ''} · `,
      el('span', { class: `run-state state-${r.state}`, text: stateText(r.state) }), ` · ${timeText(r.asked)}`))
    replace(runsSection, items.length ? el('ul', { id: 'runs-list' }, ...items) : el('div', { class: 'note', text: say('run.none') }))
  }

  // ---------------------------------------------------------------- the base map
  const ctx = canvas.getContext('2d', { alpha: false })
  const geography = new MapLayer(drawMap, fail, detail)
  const labelWidths = new Map()
  const labelWidth = text => {
    if (!labelWidths.has(text)) labelWidths.set(text, ctx.measureText(text).width)
    return labelWidths.get(text)
  }
  const write = (node, text) => { if (node.textContent !== text) node.textContent = text }
  // the source of what is drawn: the base map's, or the credit of the tiles over it
  let shownCredit
  function showSource (credit) {
    if (credit === shownCredit) return
    shownCredit = credit
    replace(mapSource, credit?.length ? credit.map(({ text, href }) => (href ? el('a', { href, target: '_blank', rel: 'noopener noreferrer', text }) : text)) : 'Natural Earth')
  }
  const layers = { '50m': null, '10m': null }
  let loadingFine = null
  let view = null
  let drawn = false

  function size () {
    const r = mapBox.getBoundingClientRect()
    const dpr = window.devicePixelRatio || 1
    canvas.width = Math.max(1, Math.round(r.width * dpr))
    canvas.height = Math.max(1, Math.round(r.height * dpr))
    canvas.style.width = `${r.width}px`
    canvas.style.height = `${r.height}px`
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    return [r.width, r.height]
  }

  async function loadScale (scale, initial) {
    const entry = P.basemap.scales.find(s => s.scale === scale)
    if (!entry) return null
    return geography.load(entry, initial, window.devicePixelRatio || 1)
  }

  function fitArea () {
    if (!view) return
    const [w, h] = [view.width, view.height]
    if (P.check && P.check.ok) view = bm.fitBox(P.check.area.fetch_region.box, w, h, 0.15)
    else if (P.area.point) view = bm.fitBox([P.area.point.lon - 0.15, P.area.point.lat - 0.12, P.area.point.lon + 0.15, P.area.point.lat + 0.12], w, h, 0)
    drawMap()
  }

  // the map alone goes to a place, some 30 km of it
  function showPlace ({ lat, lon }) {
    if (!view) return
    const [up, aside] = [0.135, 0.135 / Math.max(0.1, Math.cos(lat * Math.PI / 180))]
    view = bm.fitBox([lon - aside, lat - up, lon + aside, lat + up], view.width, view.height, 0)
    drawMap()
  }

  /** Starts a run of a step that takes no area, and shows it. */
  async function runAlone (step) {
    const run = await api('POST', 'runs', { steps: [step], options: {} })
    await showRun(run.run, run)
  }

  async function loadBasemap () {
    if (!P.basemap) {
      replace(mapStatus, el('div', { id: 'no-basemap' },
        el('strong', { text: `${say('map.none')} ` }),
        `${say('map.none.about')} `,
        el('button', { type: 'button', id: 'fetch-basemap', onclick: async () => {
          try {
            await runAlone(P.info.basemap_step)
          } catch (e) {
            if (!(e instanceof ApiError)) throw e
            replace(mapStatus, el('div', { class: 'error-line', text: e.message }))
          }
        }, text: say('map.fetch') })))
      mapStatus.hidden = false
      state.panel.basemap.present = false
      return
    }
    mapStatus.hidden = true
    state.panel.basemap.present = true
    const [w, h] = size()
    layers['50m'] = await loadScale('50m', bm.worldView(w, h))
    state.panel.basemap.engine = geography.engine.worker ? 'worker' : 'canvas'
    view = P.area.point ? bm.fitBox([P.area.point.lon - 0.15, P.area.point.lat - 0.12, P.area.point.lon + 0.15, P.area.point.lat + 0.12], w, h, 0) : bm.worldView(w, h)
    drawMap()
    state.panel.basemap.coarse_ms = Math.round(performance.now() - started)
  }

  function ensureFine () {
    if (layers['10m'] || loadingFine || !P.basemap?.scales.some(s => s.scale === '10m')) return
    const t0 = performance.now()
    loadingFine = loadScale('10m').then(fine => {
      layers['10m'] = fine
      drawMap()
      state.panel.basemap.fine_load_ms = Math.round(performance.now() - t0)
      state.panel.basemap.fine_ms = Math.round(performance.now() - started)
    }).catch(fail)
  }

  let frameAsked = false
  function drawMap () {
    if (frameAsked) return
    frameAsked = true
    requestAnimationFrame(() => {
      frameAsked = false
      if (!view || !layers['50m']) return
      const scale = bm.scaleFor(view)
      if (scale === '10m') ensureFine()
      const shown = scale === '10m' && layers['10m'] ? '10m' : '50m'
      const a = P.check && P.check.ok ? P.check.area : null
      const overlay = grid.enabled ? {} : {
        outline: a ? a.outline : (P.area.outline.kind === 'polygon' && P.area.outline.polygon.length ? P.area.outline.polygon : null),
        closed: Boolean(a) || !P.polygonClick,
        squares: a ? a.grids.flatMap(g => g.squares) : [],
        fetch: a ? a.fetch_region.parts.map(p => p.ring) : [],
        others: P.areas.filter(e => e.box && !(e.folder === P.area.folder && e.key === P.area.key)).map(e => e.box),
        point: P.area.point
      }
      const { counts, settled, places, credit } = geography.draw(ctx, view, shown, window.devicePixelRatio || 1)
      counts.labels = bm.drawOverlay(ctx, view, places, overlay, labelWidth)
      if (grid.enabled) {
        requestGrid()
        const sameGrid = P.run?.request?.size_m === grid.edge && (P.run.request.baked_dir || '') === P.bakedDir.trim()
        if (grid.zoom) {
          if (sameGrid) grid.queued?.draw(ctx, view, P.run.progress || {})
          grid.mask.draw(ctx, view)
          ctx.fillStyle = '#2456db'
          for (const cell of grid.selection.values()) {
            const [x, y] = bm.screenOf(view, ...centre(cell.id, grid.edge))
            ctx.fillRect(x - 1, y - 1, 3, 3)
          }
        } else if (grid.cells.size) {
          grid.preview = drawGrid(ctx, view, sameGrid ? grid : { ...grid, queued: null }, gridStages())
        } else if (grid.preview && grid.preview.view.scale === view.scale) {
          // Keep the existing grid aligned during a drag. Only the newly
          // returned inventory can be picked or submitted.
          ctx.drawImage(grid.preview.image, ...screenRect(grid.preview.view, view))
        }
      }
      if (!grid.enabled && P.polygonClick) {
        for (const [lon, lat] of P.area.outline.polygon || []) {
          const [sx, sy] = bm.screenOf(view, lon, lat)
          ctx.fillStyle = bm.COLOURS.outline
          ctx.fillRect(sx - 3, sy - 3, 6, 6)
        }
      }
      const km = bm.viewWidthMetres(view) / 1000
      write(mapWidth, `${say('map.across', { width: kilometres(km * 1000, km >= 100 ? 0 : 1) })}  ·  `)
      showSource(credit)
      write(mapUse, `  ·  ${say(grid.enabled ? 'map.use.world' : 'map.use.area')}`)
      state.panel.basemap.view = { ...view, scale_files: shown, counts, settled, renders: geography.renders, source: credit ? 'tiles' : 'base map', tiles: geography.tiles.count(view) }
      if (!drawn) {
        drawn = true
        container.dataset.basemap = 'drawn'
      }
    })
  }

  function mode (world) {
    clearTimeout(P.timer)
    P.revision = (P.revision || 0) + 1
    P.checking = false
    grid.enabled = Boolean(world && grid.edge)
    container.classList.toggle('world-mode', grid.enabled)
    pointTab.setAttribute('aria-pressed', String(!grid.enabled))
    worldTab.setAttribute('aria-pressed', String(grid.enabled))
    worldBox.hidden = !grid.enabled
    areaSection.hidden = grid.enabled
    checks.querySelector('summary').textContent = say(grid.enabled ? 'bake.output_folder' : 'bake.steps_output')
    P.problem = ''
    if (!grid.enabled && (P.area.point || P.area.outline.kind === 'box')) scheduleCheck()
    renderSettings()
    renderRun()
    reloadGrid()
  }

  function fitGrid () {
    if (!view) return
    const tiles = grid.selection.size ? [...grid.selection.values()].map(c => c.id) : P.run?.request.world
    if (!tiles?.length) return
    const points = tiles.flatMap(([k, i, j]) => [centre([k, i - 0.5, j - 0.5], grid.edge), centre([k, i + 0.5, j + 0.5], grid.edge)])
    const bounds = [180, 90, -180, -90]
    for (const [x, y] of points) {
      bounds[0] = Math.min(bounds[0], x)
      bounds[1] = Math.min(bounds[1], y)
      bounds[2] = Math.max(bounds[2], x)
      bounds[3] = Math.max(bounds[3], y)
    }
    view = bm.fitBox(bounds, view.width, view.height, 0.35)
    drawMap()
  }

  function reloadGrid () {
    clearTimeout(grid.timer)
    grid.view = null
    grid.preview = null
    grid.cells = new Map()
    grid.error = ''
    drawMap()
  }

  function requestGrid () {
    if (grid.view === view) return
    const current = view
    const revision = grid.revision = (grid.revision || 0) + 1
    grid.view = current
    grid.message = say('world.loading')
    grid.zoom = bm.viewWidthMetres(view) > grid.edge * 80
    grid.cells = new Map()
    refreshAction()
    clearTimeout(grid.timer)
    grid.timer = setTimeout(async () => {
      try {
        const answer = await api('POST', 'world/grid', { size_m: grid.edge, box: viewport(current), baked_dir: P.bakedDir.trim(), unit_m: P.form.view('bake.format.unit_m').value })
        if (revision !== grid.revision || current !== grid.view || current !== view) return
        if (answer.size_m !== grid.edge) throw new Told(say('world.size_changed'))
        grid.error = ''
        grid.zoom = answer.zoom
        grid.preview = null
        grid.message = ''
        grid.limit = answer.limit
        // the folder the server takes where none is named
        if (!P.bakedDir.trim()) {
          grid.folder = { edge: grid.edge, dir: answer.baked_dir }
          const field = document.getElementById('baked-dir')
          if (field) field.placeholder = answer.baked_dir
        }
        for (const cell of answer.cells) {
          const key = cell.id.join()
          grid.cells.set(key, cell)
          if (grid.selection.has(key)) grid.selection.set(key, cell)
          if (grid.omit.has(key)) grid.omit.set(key, cell)
        }
        refreshAction()
        drawMap()
      } catch (e) {
        if (revision !== grid.revision || grid.view !== current) return
        grid.preview = null
        grid.message = ''
        grid.error = toldBy(e)
        refreshAction()
        drawMap()
      }
    }, 120)
  }

  let drag = null
  const local = e => {
    const r = drag?.bounds || canvas.getBoundingClientRect()
    return [e.clientX - r.left, e.clientY - r.top]
  }
  canvas.addEventListener('contextmenu', e => e.preventDefault())
  canvas.addEventListener('pointerdown', e => {
    if (!view || drag || !e.isPrimary) return
    if (e.isTrusted) canvas.setPointerCapture(e.pointerId)
    const xy = local(e)
    drag = { xy, previous: xy, moved: false, view, id: e.pointerId, button: e.button, bounds: canvas.getBoundingClientRect() }
    if (grid.enabled && grid.tool !== 'Pan' && e.button === 0) {
      if (!grid.zoom && (grid.view !== view || !grid.cells.size)) return
      if (grid.tool === 'Tile') {
        const cell = grid.cells.get(cellAt(...bm.pointAt(view, ...xy), grid.edge).join())
        if (!cell) {
          grid.message = say('world.zoom_in')
          refreshAction()
          return
        }
        backup()
        toggleTile(grid, cell, !selected(grid, cell))
        drag.tile = true
        grid.message = ''
        refreshAction()
        drawMap()
        return
      }
      backup()
      drag.paint = true
      drag.erase = grid.tool === 'Erase'
      stroke(xy)
    }
  })
  function stroke (xy, moving = false) {
    P.problem = ''
    grid.message = ''
    strokeRegion(grid, view, drag.previous, xy, drag.erase)
    if (!grid.zoom) paint(grid, drag.previous, xy, drag.erase)
    drag.previous = xy
    if (moving) {
      if (!drag.refresh) {
        const current = drag
        current.refresh = requestAnimationFrame(() => {
          current.refresh = null
          if (drag === current) refreshAction()
        })
      }
    } else refreshAction()
    drawMap()
  }
  canvas.addEventListener('pointermove', e => {
    if (!view) return
    const xy = local(e)
    const [lon, lat] = bm.pointAt(view, ...xy)
    coords.textContent = Math.abs(lon) > 180 || Math.abs(lat) > bm.MAX_LAT ? '' : formatPoint({ lon, lat })
    if (grid.enabled && ['Paint', 'Erase'].includes(grid.tool)) {
      cursor.hidden = false
      cursor.classList.toggle('erase', grid.tool === 'Erase')
      Object.assign(cursor.style, { left: xy[0] + 'px', top: xy[1] + 'px',
        width: grid.brush + 'px', height: grid.brush + 'px' })
    }
    if (!drag || drag.id !== e.pointerId || drag.tile) return
    if (drag.paint) return stroke(xy, true)
    const dx = xy[0] - drag.xy[0]
    const dy = xy[1] - drag.xy[1]
    if (Math.abs(dx) + Math.abs(dy) > 3) drag.moved = true
    if (drag.moved) {
      view = bm.panBy(drag.view, dx, dy)
      drawMap()
    }
  })
  canvas.addEventListener('pointerleave', () => { coords.textContent = ''; cursor.hidden = true })
  canvas.addEventListener('lostpointercapture', () => { drag = null })
  canvas.addEventListener('pointerup', e => {
    if (!drag || drag.id !== e.pointerId) return
    const was = drag
    if (was.paint) stroke(local(e))
    drag = null
    if (was.paint || was.moved || was.button !== 0 || !view) return
    const [lon, lat] = bm.pointAt(view, ...local(e))
    if (Math.abs(lon) > 180 || Math.abs(lat) > bm.MAX_LAT) return
    if (grid.enabled) return
    const a = P.area
    if (a.folder && !a.writable && !a.edited) return
    if (P.polygonClick && a.outline.kind === 'polygon') {
      a.outline.polygon = [...a.outline.polygon, [round7(lon), round7(lat)]]
      if (a.folder) a.edited = true
      changeArea('replace')
    } else {
      setPoint({ lon: round7(lon), lat: round7(lat) }, 'push', false)
    }
  })
  canvas.addEventListener('wheel', e => {
    if (!view || drag) return
    e.preventDefault()
    const r = canvas.getBoundingClientRect()
    view = bm.zoomAt(view, e.clientX - r.left, e.clientY - r.top, Math.exp(-e.deltaY * 0.0015))
    drawMap()
  }, { passive: false })
  window.addEventListener('resize', () => {
    if (!view) return
    if (drag) drag.bounds = null
    const [w, h] = size()
    view = bm.clampView({ ...view, width: w, height: h })
    drawMap()
  })

  // ---------------------------------------------------------------- start
  if (grid.edge) {
    const answer = await fetch('./world-land.bin')
    if (!answer.ok) throw new Told(say('world.no_land'))
    grid.land = new Uint8Array(await answer.arrayBuffer())
    grid.mask = new Region(grid.land)
  }
  renderArea()
  mode(false)
  renderRuns()
  await Promise.all([loadBasemap(), town.look()])
  if (params.run) await showRun(params.run)
  if (!grid.enabled && (P.area.point || P.area.outline.kind === 'box')) {
    clearTimeout(P.timer)
    await runCheck()
    fitArea()
  }
  state.panel.ready = true
  return P

  function fail (error) {
    console.error(error)
    replace(mapStatus, el('div', { class: 'error-line', text: toldBy(error) }))
    mapStatus.hidden = false
  }
}

function round7 (value) {
  return Math.round(value * 1e7) / 1e7
}
