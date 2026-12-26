// The detail of the panel's 2D map: which vector tiles a view takes, what of them is drawn and
// how. The tiles are those of the OpenMapTiles schema. Pure functions, tested under Node; the
// drawing takes any object with the canvas 2D calls.

import { COLOURS, viewRect, viewWidthMetres } from './basemap.js'
import { readTile } from './vector-tile.js'

// Tiles are drawn over the base map when the view is narrower than this, in metres across at its
// centre. In wider ones they hold little more than motorways.
export const DETAIL_BELOW_M = 1000000
// A tile is drawn at least this wide, in pixels, and at most twice as wide but at the last zoom.
const TILE_PX = 512
export const LAST_ZOOM = 14

export const keyOf = (z, x, y) => `${z}/${x}/${y}`

/** Whether a view takes tiles. */
export const isDetailed = view => viewWidthMetres(view) < DETAIL_BELOW_M

/** The tiles [z, x, y] that meet a view, of zoom `last` at most. */
export function tilesOf (view, last = LAST_ZOOM) {
  const z = Math.max(0, Math.min(last, Math.floor(Math.log2(view.scale / TILE_PX))))
  const n = 2 ** z
  const at = v => Math.max(0, Math.min(n - 1, Math.floor(v * n)))
  const [x0, y0, x1, y1] = viewRect(view)
  const tiles = []
  for (let y = at(y0); y <= at(y1); y++) for (let x = at(x0); x <= at(x1); x++) tiles.push([z, x, y])
  return tiles
}

/**
 * What to draw in the squares of `wanted` of the tiles that are there (`has(key)`): the tile itself,
 * else the part of a wider one, else the narrower ones in it: { pieces: [{ tile, clip }], whole },
 * `tile` and `clip` being [z, x, y] and `whole` whether no square is left open.
 */
export function piecesOf (wanted, has) {
  const pieces = []
  const wider = ([z, x, y]) => {
    for (let up = 0; up <= z; up++) {
      const tile = [z - up, x >> up, y >> up]
      if (has(keyOf(...tile))) return tile
    }
    return null
  }
  const narrower = ([z, x, y], deeper) => {
    if (has(keyOf(z, x, y))) return Boolean(pieces.push({ tile: [z, x, y], clip: [z, x, y] }))
    if (!deeper) return false
    return [[0, 0], [1, 0], [0, 1], [1, 1]].map(([i, j]) => narrower([z + 1, 2 * x + i, 2 * y + j], deeper - 1)).every(Boolean)
  }
  let whole = true
  for (const square of wanted) {
    const tile = wider(square)
    if (tile) pieces.push({ tile, clip: square })
    else if (!narrower(square, 2)) whole = false
  }
  return { pieces, whole }
}

// ------------------------------------------------------------------ what a tile holds

const WANTED = {
  water: ['brunnel'],
  waterway: ['class', 'brunnel'],
  landcover: ['class'],
  park: [],
  transportation: ['class', 'brunnel'],
  building: [],
  boundary: ['admin_level', 'maritime'],
  place: ['class', 'rank', 'name', 'name:latin']
}

const ROADS = { motorway: 'motorway', trunk: 'major', primary: 'major', secondary: 'secondary', tertiary: 'tertiary', minor: 'minor', busway: 'minor', service: 'service', track: 'path', path: 'path' }
const COVERS = { wood: 'wood', grass: 'grass', ice: 'ice' }

// What a feature is drawn as, if at all. Nothing of what is only being built is drawn, and no
// railway under the ground: it would lie across the streets.
function groupOf (layer, { type, props }) {
  const under = props.brunnel === 'tunnel'
  if (type === 3) return { water: under ? null : 'water', landcover: COVERS[props.class], park: 'park', building: 'building' }[layer]
  if (type !== 2) return null
  if (layer === 'transportation') return props.class === 'rail' || props.class === 'transit' ? (under ? null : 'rail') : ROADS[props.class]
  if (layer === 'waterway') return under ? null : props.class === 'river' || props.class === 'canal' ? 'river' : 'stream'
  if (layer === 'boundary') return props.admin_level === 2 && !props.maritime ? 'border' : null
  return null
}

// Among the places of a view the smaller number comes first, as with the scale rank of the base map.
const PLACES = { city: 0, town: 3, borough: 5, suburb: 5, village: 6, quarter: 7, island: 8, neighbourhood: 8, hamlet: 8 }

// So many lines or rings are drawn at once, a few more where a ring has holes. The time a canvas takes
// to fill grows much faster than their number: 69 000 houses at once take 2.5 s.
const AT_ONCE = 200

// Twice the area of a ring, below 0 for one that turns the other way.
function turnOf (ring) {
  let sum = 0
  for (let k = 0, before = ring.length - 2; k < ring.length; before = k, k += 2) sum += ring[before] * ring[k + 1] - ring[k] * ring[before + 1]
  return sum
}

/**
 * A tile read for drawing: { groups: { name: { coords, starts, cuts } }, places }. Coordinates are
 * parts of the tile's edge, from its north-western corner; `starts` gives where each line or ring
 * begins in `coords`, and the end; `cuts` those of them with which a drawing of its own begins, and
 * the end: never a hole, which is drawn with its ring.
 */
export function prepareTile (bytes) {
  const lists = {}
  const places = []
  for (const [layer, { extent, features }] of Object.entries(readTile(bytes, WANTED))) {
    for (const feature of features) {
      if (layer === 'place') {
        const { class: kind, rank } = feature.props
        const name = feature.props['name:latin'] || feature.props.name
        const [x, y] = feature.parts[0] ?? []
        // those beyond the edge are in the next tile too
        if (!name || !Object.hasOwn(PLACES, kind) || !(x >= 0 && x < extent && y >= 0 && y < extent)) continue
        places.push({ name: String(name), x: x / extent, y: y / extent, rank: PLACES[kind] + Math.min(rank ?? 40, 40) / 20 })
        continue
      }
      const group = groupOf(layer, feature)
      if (!group) continue
      const list = lists[group] ??= { parts: [], size: 0, cuts: [0] }
      const outer = feature.type === 3 && feature.parts.length ? Math.sign(turnOf(feature.parts[0])) : 0
      for (const part of feature.parts) {
        if (list.parts.length - list.cuts.at(-1) >= AT_ONCE && (!outer || Math.sign(turnOf(part)) === outer)) list.cuts.push(list.parts.length)
        list.parts.push([part, extent])
        list.size += part.length
      }
    }
  }
  const groups = {}
  for (const [name, { parts, size, cuts }] of Object.entries(lists)) {
    const coords = new Float32Array(size)
    const starts = new Uint32Array(parts.length + 1)
    let at = 0
    parts.forEach(([part, extent], k) => {
      for (const v of part) coords[at++] = v / extent
      starts[k + 1] = at
    })
    groups[name] = { coords, starts, cuts: Uint32Array.from([...cuts, parts.length]) }
  }
  return { groups, places }
}

/** The places of a tile in a part of it, `clip`, with their Mercator units. */
export function placesIn ([z, x, y], clip, places) {
  const n = 2 ** z
  const m = 2 ** clip[0]
  return places
    .map(p => ({ ...p, x: (x + p.x) / n, y: (y + p.y) / n, pop: 0, detail: true }))
    .filter(p => Math.floor(p.x * m) === clip[1] && Math.floor(p.y * m) === clip[2])
}

/** The names of a picture: those of its tiles, and those of the base map where no tile is drawn. */
export function mergePlaces (base, pieces, placesOf) {
  const own = pieces.flatMap(({ tile, clip }) => placesIn(tile, clip, placesOf(keyOf(...tile))))
  if (!pieces.length) return base
  const names = new Set(own.map(p => p.name))
  const covered = p => pieces.some(({ clip: [z, x, y] }) => Math.floor(p.x * 2 ** z) === x && Math.floor(p.y * 2 ** z) === y)
  return [...own, ...base.filter(p => !names.has(p.name) && !covered(p))]
}

// ------------------------------------------------------------------ drawing

// Widths in pixels by zoom, in between by the line between them; before the first none is drawn.
const LINES = {
  river: [[5, 0.6], [10, 1], [14, 2.5]],
  stream: [[12, 0.6], [14, 1.2]],
  path: [[13.5, 0.6], [15, 1.2]],
  service: [[13, 0.6], [14, 1.6], [15, 3]],
  minor: [[12, 0.5], [13, 1.6], [14, 3], [15, 6]],
  tertiary: [[10, 0.5], [12, 1.5], [14, 4.5], [15, 8]],
  secondary: [[8, 0.5], [11, 1.5], [14, 5.5], [15, 9]],
  major: [[6, 0.6], [8, 1], [11, 2], [14, 6.5], [15, 11]],
  motorway: [[5, 0.9], [8, 1.4], [11, 2.6], [14, 7], [15, 12]],
  rail: [[8, 0.5], [12, 1], [15, 1.6]],
  border: [[0, 1], [10, 1.6]]
}
const CASED = ['service', 'minor', 'tertiary']

function widthOf (stops, zoom) {
  if (zoom < stops[0][0]) return 0
  for (let k = 1; k < stops.length; k++) {
    const [[z0, w0], [z1, w1]] = [stops[k - 1], stops[k]]
    if (zoom <= z1) return w0 + (w1 - w0) * (zoom - z0) / (z1 - z0)
  }
  return stops.at(-1)[1]
}

function paths (ctx, { coords, starts, cuts }, x, y, side, close, act) {
  for (let cut = 0; cut + 1 < cuts.length; cut++) {
    ctx.beginPath()
    for (let part = cuts[cut]; part < cuts[cut + 1]; part++) {
      for (let k = starts[part]; k < starts[part + 1]; k += 2) {
        const sx = x + coords[k] * side
        const sy = y + coords[k + 1] * side
        if (k === starts[part]) ctx.moveTo(sx, sy)
        else ctx.lineTo(sx, sy)
      }
      if (close) ctx.closePath()
    }
    act()
  }
}

/** Draws the pieces of a view over what is there, each square whole: `prepared(key)` gives a tile. */
export function drawPieces (ctx, view, pieces, prepared, dpr = 1) {
  const zoom = Math.log2(view.scale / TILE_PX)
  // on whole pixels of the screen, so that no line shows between two squares
  const edge = (v, centre, size) => Math.round(((v - centre) * view.scale + size / 2) * dpr) / dpr
  ctx.lineJoin = ctx.lineCap = 'round'
  for (const { tile: [z, x, y], clip } of pieces) {
    const { groups } = prepared(keyOf(z, x, y))
    const n = 2 ** z
    const side = view.scale / n
    const left = (x / n - view.cx) * view.scale + view.width / 2
    const top = (y / n - view.cy) * view.scale + view.height / 2
    const m = 2 ** clip[0]
    const [x0, x1] = [clip[1], clip[1] + 1].map(v => edge(v / m, view.cx, view.width))
    const [y0, y1] = [clip[2], clip[2] + 1].map(v => edge(v / m, view.cy, view.height))
    ctx.save()
    ctx.beginPath()
    ctx.rect(x0, y0, x1 - x0, y1 - y0)
    ctx.clip()
    ctx.fillStyle = COLOURS.land
    ctx.fillRect(x0, y0, x1 - x0, y1 - y0)
    const fill = name => {
      if (!groups[name]) return
      ctx.fillStyle = COLOURS[name]
      // rings turn one way, holes the other, and polygons may lie on one another
      paths(ctx, groups[name], left, top, side, true, () => ctx.fill('nonzero'))
    }
    const stroke = (name, colour = COLOURS[name], more = 0) => {
      const width = groups[name] ? widthOf(LINES[name], zoom) : 0
      if (!width) return
      ctx.strokeStyle = colour
      ctx.lineWidth = width + more
      paths(ctx, groups[name], left, top, side, false, () => ctx.stroke())
    }
    for (const name of ['park', 'grass', 'wood', 'ice']) fill(name)
    // the middle line of a river that is drawn in its width too lies under it
    stroke('stream')
    stroke('river')
    fill('water')
    fill('building')
    stroke('path')
    for (const name of CASED) stroke(name, COLOURS.casing, 1)
    for (const name of [...CASED, 'secondary', 'major', 'rail', 'motorway']) stroke(name)
    ctx.setLineDash?.([4, 3])
    stroke('border')
    ctx.setLineDash?.([])
    ctx.restore()
  }
}

// ------------------------------------------------------------------ the credit

const ENTITIES = { copy: '©', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' }
const plain = s => s.replace(/&(?:#(\d+)|#x([\da-f]+)|(\w+));/gi, (all, tens, hex, name) => {
  if (name) return ENTITIES[name.toLowerCase()] ?? all
  const code = tens ? Number(tens) : parseInt(hex, 16)
  return code > 31 && code < 0x110000 ? String.fromCodePoint(code) : ''
}).replace(/\s+/g, ' ')

/** The credit a tile service gives, markup of another site, taken apart into [{ text, href }]: text,
 * and links of http and https; nothing else of it is kept. */
export function creditOf (markup) {
  const parts = []
  let href = null
  const source = String(markup ?? '').replace(/<!--[^]*?-->/g, '').replace(/<(script|style)\b[^]*?(<\/\1\s*>|$)/gi, '')
  for (const [, tag, words] of source.matchAll(/(<[^>]*(?:>|$))|([^<]+)/g)) {
    if (words) {
      const text = plain(words)
      if (text) parts.push(href ? { text, href } : { text })
    } else if (/^<a\s/i.test(tag)) {
      const link = plain(/\shref\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(tag)?.slice(1).find(v => v !== undefined) ?? '').trim()
      href = /^https?:\/\/[^\s]+$/i.test(link) ? link : null
    } else if (/^<\/a/i.test(tag)) href = null
  }
  return parts
}
