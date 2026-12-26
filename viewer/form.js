// The settings form of the bake panel as a model of three layers. Per path: the shipped
// value (given in the file, or left out), the preset's change, the form's own change; the
// value shown is the last one present. From the model come the marks, the resets, the
// run's request (the preset's name, and the own changes and keys left out against the
// preset) and the preset to save (the preset's changes with the own ones on top). Every
// field comes from the server's description (`GET /api/settings`), so no setting is named
// here. Pure functions, tested under Node.
//
// A table of numbers by name (`number_table`) is changed row by row: a row is the path of
// the table with the row's name after it (`bake.buildings.class_height_m.tower`), as the
// presets and the runs take it, so the rows nobody changed stay as the layer below has them.

import { Told, hasWords, number, say } from './language.js'

export class FormError extends Told {}
const refuse = (what, values) => { throw new FormError(say(`form.error.${what}`, values)) }

const LEFT = Symbol('left out')

function canonical (value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`
  if (value && typeof value === 'object') return `{${Object.keys(value).sort().map(k => `${JSON.stringify(k)}:${canonical(value[k])}`).join(',')}}`
  return JSON.stringify(value)
}

/** Whether two values are the same setting: by content, numbers by value. */
export function same (a, b) {
  if (a === LEFT || b === LEFT) return a === b
  return canonical(a) === canonical(b)
}

function copy (value) {
  return value === undefined ? undefined : JSON.parse(JSON.stringify(value))
}

/** The file and table of a path: `bake.tiles.margin_m` is file `bake`, table `tiles`; a key
 * at the top of its file is its own table. */
export function tableOf (path) {
  const parts = path.split('.')
  return { file: parts[0], table: parts[1] }
}

export class FormModel {
  /** `settings` is the answer of `GET /api/settings`: `files` (per file the described keys
   * with their shipped value and whether the file gives them), `rules` and `options`. */
  constructor (settings, steps = null) {
    this.fields = new Map()
    this.order = []
    for (const [file, entries] of Object.entries(settings.files)) {
      for (const entry of entries) {
        this.fields.set(entry.path, { ...entry, file })
        this.order.push(entry.path)
      }
    }
    this.rules = settings.rules || []
    this.commands = steps || Object.keys(settings.options || {})
    this.options = new Map()
    for (const command of this.commands) {
      for (const option of (settings.options || {})[command] || []) this.options.set(`${command}.${option.name}`, { ...option, command })
    }
    this.preset = null
    this.own = new Map() // path -> value, or LEFT
    this.ownOptions = new Map() // command.name -> value
  }

  field (path) {
    const field = this.fields.get(path)
    if (!field) throw new FormError(say('refusal.setting_unknown', { setting: path }))
    return field
  }

  /** The table field and the row name of a row path, or null. */
  rowOf (path) {
    const cut = path.lastIndexOf('.')
    if (cut < 0) return null
    const head = path.slice(0, cut)
    const field = this.fields.get(head)
    if (field && field.kind === 'number_table') return { field, name: path.slice(cut + 1) }
    return null
  }

  // ------------------------------------------------------------------ layers

  shipped (path) {
    const field = this.field(path)
    return field.given ? copy(field.value) : LEFT
  }

  presetLayer (path) {
    if (!this.preset) return undefined
    if ((this.preset.unset || []).includes(path)) return LEFT
    const changes = this.preset.changes || {}
    if (Object.prototype.hasOwnProperty.call(changes, path)) return copy(changes[path])
    return undefined
  }

  /** The value a path has below the form's own change: the preset's, else the shipped. */
  below (path) {
    const preset = this.presetLayer(path)
    return preset !== undefined ? preset : this.shipped(path)
  }

  // rows of a table below the form's own changes, each with the layer it comes from
  belowRows (path) {
    const table = this.below(path)
    const rows = new Map()
    const base = table === LEFT ? {} : (table || {})
    const tableSource = this.presetLayer(path) !== undefined ? 'preset' : 'shipped'
    for (const [name, value] of Object.entries(base)) rows.set(name, { value, source: tableSource })
    if (this.preset) {
      for (const [p, value] of Object.entries(this.preset.changes || {})) {
        if (p.startsWith(`${path}.`)) rows.set(p.slice(path.length + 1), { value, source: 'preset' })
      }
      for (const p of this.preset.unset || []) {
        if (p.startsWith(`${path}.`)) rows.delete(p.slice(path.length + 1))
      }
    }
    return rows
  }

  // ------------------------------------------------------------------ the view

  /** What a field shows: `value` (the value the checks use when it is left out), `given`
   * (false: left out), `source` (`shipped`, `preset` or `own`), `mark` (`preset` or `own`
   * when the value differs from the shipped file or the preset, else null), and for a table
   * its `rows`. */
  view (path) {
    const field = this.field(path)
    if (field.kind === 'number_table') return this.tableView(path)
    let value = this.below(path)
    let source = this.presetLayer(path) !== undefined ? 'preset' : 'shipped'
    if (this.own.has(path)) {
      value = this.own.get(path)
      source = 'own'
    }
    const given = value !== LEFT
    const shown = given ? value : copy(field.when_left_out)
    let mark = null
    if (source === 'own') mark = 'own'
    else if (source === 'preset' && !same(value, this.shipped(path))) mark = 'preset'
    return { path, value: shown, given, source, mark, changed: !same(value, this.shipped(path)) }
  }

  tableView (path) {
    const rows = this.belowRows(path)
    const shipped = this.shipped(path)
    const shippedRows = shipped === LEFT ? {} : shipped
    for (const [p, value] of this.own) {
      if (!p.startsWith(`${path}.`)) continue
      const name = p.slice(path.length + 1)
      if (value === LEFT) rows.delete(name)
      else rows.set(name, { value, source: 'own' })
    }
    const out = [...rows.entries()].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([name, row]) => {
      let mark = null
      if (row.source === 'own') mark = 'own'
      else if (row.source === 'preset' && !same(row.value, shippedRows[name])) mark = 'preset'
      return { name, value: row.value, source: row.source, mark }
    })
    const value = Object.fromEntries(out.map(r => [r.name, r.value]))
    const removed = Object.keys(shippedRows).filter(n => !(n in value)).sort()
    const ownRows = [...this.own.keys()].some(p => p.startsWith(`${path}.`))
    const presetRows = this.presetLayer(path) !== undefined || (this.preset && [...Object.keys(this.preset.changes || {}), ...(this.preset.unset || [])].some(p => p.startsWith(`${path}.`)))
    const changed = !same(value, shippedRows)
    const mark = ownRows ? 'own' : (presetRows && changed) ? 'preset' : null
    return { path, value, given: true, rows: out, removed, source: ownRows ? 'own' : presetRows ? 'preset' : 'shipped', mark, changed }
  }

  /** Every field whose value differs from the shipped file, in the description's order. */
  changed () {
    return this.order.filter(p => this.view(p).changed)
  }

  // ------------------------------------------------------------------ changes

  /** The form's own value of a path; a value equal to the layer below is no change. */
  set (path, value) {
    const row = this.rowOf(path)
    if (row) return this.setRow(row.field.path, row.name, value)
    const field = this.field(path)
    if (field.kind === 'number_table') {
      // a whole table: one change per row that differs, a removal per row taken out
      this.resetPath(path)
      const below = this.belowRows(path)
      for (const [name, number] of Object.entries(value)) this.setRow(path, name, number)
      for (const name of below.keys()) if (!(name in value)) this.removeRow(path, name)
      return
    }
    if (same(value, this.below(path))) this.own.delete(path)
    else this.own.set(path, copy(value))
  }

  /** Leave a key out: a choice of its own, for a key the file may leave out. */
  leaveOut (path) {
    const field = this.field(path)
    if (!field.may_be_left_out) refuse('left_out', { setting: path })
    if (this.below(path) === LEFT) this.own.delete(path)
    else this.own.set(path, LEFT)
    if (field.kind === 'number_table') for (const p of [...this.own.keys()]) if (p.startsWith(`${path}.`)) this.own.delete(p)
  }

  setRow (path, name, value) {
    if (!/^[A-Za-z0-9_-]+$/.test(name)) refuse('row_name', { given: name })
    const below = this.belowRows(path).get(name)
    const key = `${path}.${name}`
    if (below && same(below.value, value)) this.own.delete(key)
    else this.own.set(key, value)
  }

  removeRow (path, name) {
    const key = `${path}.${name}`
    if (this.belowRows(path).has(name)) this.own.set(key, LEFT)
    else this.own.delete(key)
  }

  /** Back to the layer below (the shipped value with the preset's change) for one path,
   * a row's table included. */
  resetPath (path) {
    this.own.delete(path)
    for (const p of [...this.own.keys()]) if (p.startsWith(`${path}.`)) this.own.delete(p)
  }

  /** Back for every path of a table (`bake.tiles`) or a file (`bake`). */
  resetTable (prefix) {
    for (const p of [...this.own.keys()]) if (p === prefix || p.startsWith(`${prefix}.`)) this.own.delete(p)
  }

  /** Back for every option of a command. */
  resetOptions (command) {
    for (const k of [...this.ownOptions.keys()]) if (k.startsWith(`${command}.`)) this.ownOptions.delete(k)
  }

  resetAll () {
    this.own.clear()
    this.ownOptions.clear()
  }

  /** Apply a preset (`{name, changes, unset, options}`, as the server lists it) or none;
   * the form's own changes go. */
  applyPreset (preset) {
    this.preset = preset ? { name: preset.name, changes: copy(preset.changes || {}), unset: [...(preset.unset || [])], options: copy(preset.options || {}) } : null
    this.resetAll()
  }

  // ------------------------------------------------------------------ options

  option (command, name) {
    const option = this.options.get(`${command}.${name}`)
    if (!option) throw new FormError(say('refusal.setting_unknown', { setting: `${command}.${name}` }))
    return option
  }

  optionBelow (command, name) {
    const option = this.option(command, name)
    const preset = this.preset && this.preset.options && this.preset.options[command]
    if (preset && Object.prototype.hasOwnProperty.call(preset, name)) return { value: copy(preset[name]), source: 'preset' }
    return { value: copy(option.default), source: 'shipped' }
  }

  optionView (command, name) {
    const key = `${command}.${name}`
    const below = this.optionBelow(command, name)
    if (this.ownOptions.has(key)) return { value: copy(this.ownOptions.get(key)), source: 'own', mark: 'own' }
    const option = this.option(command, name)
    return { value: below.value, source: below.source, mark: below.source === 'preset' && !same(below.value, option.default) ? 'preset' : null }
  }

  setOption (command, name, value) {
    const key = `${command}.${name}`
    if (same(value, this.optionBelow(command, name).value)) this.ownOptions.delete(key)
    else this.ownOptions.set(key, copy(value))
  }

  resetOption (command, name) {
    this.ownOptions.delete(`${command}.${name}`)
  }

  // ------------------------------------------------------------------ out

  ownChanges () {
    const changes = {}
    const unset = []
    for (const [p, value] of this.own) {
      if (value === LEFT) unset.push(p)
      else changes[p] = copy(value)
    }
    return { changes, unset: unset.sort() }
  }

  ownOptionValues () {
    const out = {}
    for (const [key, value] of this.ownOptions) {
      const cut = key.indexOf('.')
      const command = key.slice(0, cut)
      ;(out[command] ||= {})[key.slice(cut + 1)] = copy(value)
    }
    return out
  }

  /** What a run asks for: the preset's name and the form's own changes against it. */
  request () {
    const { changes, unset } = this.ownChanges()
    return { preset: this.preset ? this.preset.name : null, changes, unset, options: this.ownOptionValues() }
  }

  /** The preset to save: the preset's changes with the form's own on top. */
  presetToSave (name) {
    const changes = copy(this.preset ? this.preset.changes : {}) || {}
    let unset = [...(this.preset ? this.preset.unset : [])]
    for (const [p, value] of this.own) {
      // a change of a whole table replaces the preset's rows of it, and the other way round
      for (const q of Object.keys(changes)) if (q.startsWith(`${p}.`)) delete changes[q]
      unset = unset.filter(q => !q.startsWith(`${p}.`))
      if (value === LEFT) {
        delete changes[p]
        if (!unset.includes(p)) unset.push(p)
      } else {
        changes[p] = copy(value)
        unset = unset.filter(q => q !== p)
      }
    }
    const options = copy(this.preset ? this.preset.options : {}) || {}
    for (const [command, values] of Object.entries(this.ownOptionValues())) options[command] = { ...(options[command] || {}), ...values }
    for (const command of Object.keys(options)) if (Object.keys(options[command]).length === 0) delete options[command]
    return { name, changes, unset: unset.sort(), options }
  }

  // ------------------------------------------------------------------ groups, rules

  /** The fields grouped by file and table, in the description's order. */
  groups () {
    const out = []
    for (const path of this.order) {
      const { file, table } = tableOf(path)
      let group = out.find(g => g.file === file && g.table === table)
      if (!group) {
        group = { file, table, key: `${file}.${table}`, paths: [] }
        out.push(group)
      }
      group.paths.push(path)
    }
    return out
  }

  /** The rules that tie a path to others, for the text beside its field. */
  rulesOf (path) {
    return this.rules.filter(r => r.paths.includes(path))
  }

  /** A refusal of the server ({ message, paths }) on the fields it names: path -> message. A row's
   * path goes on its table. */
  refusalOn (refusal) {
    const out = new Map()
    for (const p of (refusal && refusal.paths) || []) {
      const row = this.rowOf(p)
      const at = row ? row.field.path : p
      if (this.fields.has(at)) out.set(at, refusal.message)
    }
    return out
  }
}

/** A value typed into a field of a kind, or a FormError. Bounds are the server's to judge;
 * the form refuses only what is not of the kind. */
export function parseValue (field, text) {
  const t = String(text).trim().replace(/−/g, '-')
  const number = s => {
    if (!/^[-+]?(\d+(\.\d*)?|\.\d+)([eE][-+]?\d+)?$/.test(s)) refuse('number', { setting: field.path, given: s })
    return Number(s)
  }
  switch (field.kind) {
    case 'number':
      return number(t)
    case 'whole': {
      const v = number(t)
      if (!Number.isInteger(v)) refuse('whole', { setting: field.path, given: t })
      return v
    }
    case 'numbers':
      return t === '' ? [] : t.split(/[\s,]+/).filter(Boolean).map(number)
    case 'text':
      return String(text)
    case 'providers':
      return parseProviders(text)
    default:
      throw new Error(`${field.path}: a ${field.kind} is not typed as text`)
  }
}

// ------------------------------------------------------- the terrain fetch's advice

/** What the terrain fetches of a check answer's areas say about the spacing `cell`: per area its
 * recommended spacing with the source and its resolution and whether `cell` is finer than it,
 * or why it has none (no terrain fetch yet, an error, a fetch that recorded none). A finer
 * spacing is marked, never refused. */
export function spacingAdvice (areas, cell) {
  return (areas || []).map(a => {
    const terrain = a.terrain_fetch
    const found = terrain && terrain.recommendation
    const out = { key: a.key, name: a.name || a.key }
    if (found) {
      return { ...out, none: false, spacing: found.spacing_m, source: found.source, resolution: found.resolution_m, finer: typeof cell === 'number' && cell < found.spacing_m }
    }
    const reason = !terrain
      ? say('spacing.none.fetch')
      : terrain.error ? refusalText(terrain.error) : say('spacing.none.recorded')
    return { ...out, none: true, reason, finer: false }
  })
}

/** The areas of `spacingAdvice` that `cell` is finer than. */
export function finerAreas (advice) {
  return advice.filter(a => !a.none && a.finer)
}

/** What a check says about the zoom of an area's Mapterhorn terrain fetch: the zoom the run's
 * settings would fetch at, whether it is set by hand, the rule's zoom where it differs from a
 * hand zoom, and the zooms of a fetch that asked for a coarser one than the settings give (the
 * fetch step then needs `force`). Null for a fetch of another provider or none. */
export function zoomNote (terrain) {
  if (!terrain || !terrain.zoom) return null
  const zoom = terrain.zoom
  const differs = zoom.set_by_hand && zoom.rule !== null && zoom.rule !== undefined && zoom.rule !== zoom.asked
  const forced = terrain.needs_force || null
  const how = differs ? 'by_hand_rule' : zoom.set_by_hand ? 'by_hand' : 'by_rule'
  const text = say(`check.zoom.${how}`, { zoom: zoom.asked, rule: zoom.rule })
  return { asked: zoom.asked, byHand: Boolean(zoom.set_by_hand), rule: zoom.rule ?? null, differs, needsForce: forced, text, forceText: forced ? say('check.zoom.force', forced) : null }
}

// ------------------------------------------------------- what the server tells by codes

/** A refusal of the server ({ code, values }) in the language of the page. One the page has no words
 * for, of a server newer than it, is told by its code. */
export function refusalText ({ code, values = {} }) {
  const key = `refusal.${code}`
  return hasWords(key) ? say(key, values) : `${code} ${JSON.stringify(values)}`
}

/** The help of a setting, an option or a rule: the page's words for it, else the server's own. */
export const helpText = (key, own) => (hasWords(key) ? say(key) : own)

/** The sentences of the size warning of a checked area, from the figures of the server: what its
 * bake takes, and how far lengths in it are off. */
export function expectedText ({ workers, peak_bytes: bytes, seconds, distortion_cm_per_km: distortion, farthest_m: farthest, half_unit_cm: half }) {
  const time = seconds < 120
    ? say('unit.s', { n: number(Math.max(1, Math.round(seconds))) })
    : say('unit.min', { n: number(Math.round(seconds / 60), { grouped: true }) })
  const off = say('check.distortion', { distortion: number(distortion, { digits: distortion < 1 ? 2 : 1 }), distance: number(farthest / 1000, { digits: 1 }) })
  return [
    `${say('check.expected', { memory: say('unit.gb', { n: number(bytes / 1e9, { digits: 2 }) }), time })} (${say('check.workers', { count: workers })})`,
    distortion > half ? `${off} ${say('check.distortion.much', { half })}` : off
  ]
}

// ------------------------------------------------------------------ providers as TOML

function tomlString (s) {
  return `"${String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n').replace(/\t/g, '\\t')}"`
}

function tomlValue (v) {
  if (typeof v === 'string') return tomlString(v)
  if (typeof v === 'boolean') return v ? 'true' : 'false'
  if (typeof v === 'number') return Number.isInteger(v) && !Object.is(v, -0) ? String(v) : String(v)
  if (Array.isArray(v)) return `[${v.map(tomlValue).join(', ')}]`
  if (v && typeof v === 'object') return `{ ${Object.entries(v).map(([k, x]) => `${k} = ${tomlValue(x)}`).join(', ')} }`
  throw new Error(`a value ${v} has no TOML form`)
}

/** The providers as the TOML text of `terrain.toml`: one `[[providers]]` table each. */
export function providersText (providers) {
  return (providers || []).map(p => {
    const lines = ['[[providers]]']
    for (const [k, v] of Object.entries(p)) {
      if (Array.isArray(v) && v.length && v.every(x => x && typeof x === 'object' && !Array.isArray(x))) {
        lines.push(`${k} = [`, ...v.map(x => `    ${tomlValue(x)},`), ']')
      } else {
        lines.push(`${k} = ${tomlValue(v)}`)
      }
    }
    return lines.join('\n')
  }).join('\n\n') + '\n'
}

/** The providers from TOML text: `[[providers]]` tables of keys with strings, numbers,
 * true or false, arrays (over several lines too) and inline tables; comments allowed. */
export function parseProviders (text) {
  const src = String(text)
  let i = 0
  const out = []
  let current = null
  const fail = (what, given) => {
    const line = src.slice(0, i).split('\n').length
    throw new FormError(say('form.providers.line', { line, problem: say(`form.providers.${what}`, { given }) }))
  }
  const space = (newlines) => {
    for (;;) {
      while (i < src.length && (src[i] === ' ' || src[i] === '\t' || src[i] === '\r' || (newlines && src[i] === '\n'))) i++
      if (src[i] === '#') {
        while (i < src.length && src[i] !== '\n') i++
        continue
      }
      return
    }
  }
  const key = () => {
    const m = /^[A-Za-z0-9_-]+/.exec(src.slice(i))
    if (!m) fail('key')
    i += m[0].length
    return m[0]
  }
  const value = () => {
    space(false)
    const c = src[i]
    if (c === '"') {
      i++
      let s = ''
      while (i < src.length && src[i] !== '"') {
        if (src[i] === '\n') fail('text_line')
        if (src[i] === '\\') {
          const e = src[i + 1]
          const map = { n: '\n', t: '\t', '"': '"', '\\': '\\', r: '\r' }
          if (e === 'u') {
            s += String.fromCharCode(parseInt(src.slice(i + 2, i + 6), 16))
            i += 6
            continue
          }
          if (!(e in map)) fail('escape', `\\${e}`)
          s += map[e]
          i += 2
          continue
        }
        s += src[i++]
      }
      if (src[i] !== '"') fail('text_open')
      i++
      return s
    }
    if (c === '[') {
      i++
      const items = []
      for (;;) {
        space(true)
        if (src[i] === ']') {
          i++
          return items
        }
        items.push(value())
        space(true)
        if (src[i] === ',') {
          i++
          continue
        }
        if (src[i] === ']') {
          i++
          return items
        }
        fail('array')
      }
    }
    if (c === '{') {
      i++
      const table = {}
      space(false)
      if (src[i] === '}') {
        i++
        return table
      }
      for (;;) {
        space(false)
        const k = key()
        space(false)
        if (src[i] !== '=') fail('equals')
        i++
        table[k] = value()
        space(false)
        if (src[i] === ',') {
          i++
          continue
        }
        if (src[i] === '}') {
          i++
          return table
        }
        fail('table')
      }
    }
    const m = /^(true|false|[-+]?(\d[\d_]*)(\.\d+)?([eE][-+]?\d+)?)/.exec(src.slice(i))
    if (!m) fail('value')
    i += m[0].length
    if (m[0] === 'true') return true
    if (m[0] === 'false') return false
    return Number(m[0].replace(/_/g, ''))
  }
  for (;;) {
    space(true)
    if (i >= src.length) break
    if (src.startsWith('[[providers]]', i)) {
      i += '[[providers]]'.length
      current = {}
      out.push(current)
    } else if (src[i] === '[') {
      fail('only')
    } else {
      if (!current) fail('before')
      const k = key()
      space(false)
      if (src[i] !== '=') fail('equals')
      i++
      if (Object.prototype.hasOwnProperty.call(current, k)) fail('twice', k)
      current[k] = value()
    }
    space(false)
    if (i < src.length && src[i] !== '\n') fail('rest')
  }
  if (!out.length) throw new FormError(say('form.providers.none'))
  return out
}
