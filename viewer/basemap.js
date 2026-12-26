// The base map of the bake panel: Natural Earth's coarse vector map of the world drawn on a
// 2D canvas in Web Mercator, to find a place and click a point for a new area. Pure
// functions (projection, the scale for a view, culling by boxes, the click's point, the
// labels kept) tested under Node; `drawBasemap` takes any object with the canvas 2D calls.
// Every feature is projected once, when loaded, into Mercator units: x from 0 (180° W) to
// 1 (180° E), y from 0 (85.05° N) to 1 (85.05° S).

export const MAX_LAT = 85.0511287798066
// The view switches to the fine files (1:10 million) when it is narrower than this, in
// metres across at its centre; the coarse files (1:50 million) draw anything wider.
export const FINE_BELOW_M = 2000000
const EARTH_M = 40075016.68557849 // the equator's length on WGS84's sphere of Web Mercator
const LABEL_HEIGHT = 13
const LABEL_GAP = 3

/** Degrees to Mercator units. */
export function toMercator (lon, lat) {
  const phi = Math.max(-MAX_LAT, Math.min(MAX_LAT, lat)) * Math.PI / 180
  return [(lon + 180) / 360, (1 - Math.log(Math.tan(Math.PI / 4 + phi / 2)) / Math.PI) / 2]
}

/** Mercator units to degrees. */
export function fromMercator (x, y) {
  const lon = x * 360 - 180
  const lat = Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180 / Math.PI
  return [lon, lat]
}

/** A view: its centre in Mercator units, its scale in pixels per Mercator unit and its
 * size in pixels. */
export function makeView (cx, cy, scale, width, height) {
  return { cx, cy, scale, width, height }
}

/** The view that shows a box (west, south, east, north in degrees) whole, with a margin. */
export function fitBox (box, width, height, margin = 0.1) {
  const [x0, y1] = toMercator(box[0], box[1])
  const [x1, y0] = toMercator(box[2], box[3])
  const w = Math.max(x1 - x0, 1e-9)
  const h = Math.max(y1 - y0, 1e-9)
  const scale = Math.min(width / (w * (1 + 2 * margin)), height / (h * (1 + 2 * margin)))
  return clampView(makeView((x0 + x1) / 2, (y0 + y1) / 2, scale, width, height))
}

/** The whole world. */
export function worldView (width, height) {
  return clampView(makeView(0.5, 0.5, Math.min(width, height * 1.6), width, height))
}

/** A view kept on the world: not smaller than the world's width, its centre inside it. */
export function clampView (view) {
  const scale = Math.min(Math.max(view.scale, Math.min(view.width, view.height) * 0.9), 2 ** 24)
  const halfW = view.width / scale / 2
  const halfH = view.height / scale / 2
  const cx = halfW >= 0.5 ? 0.5 : Math.min(1 - halfW, Math.max(halfW, view.cx))
  const cy = halfH >= 0.5 ? 0.5 : Math.min(1 - halfH, Math.max(halfH, view.cy))
  return { ...view, cx, cy, scale }
}

/** The screen pixel of a point in degrees. */
export function screenOf (view, lon, lat) {
  const [x, y] = toMercator(lon, lat)
  return [(x - view.cx) * view.scale + view.width / 2, (y - view.cy) * view.scale + view.height / 2]
}

/** The point in degrees under a screen pixel: the point a click sets. */
export function pointAt (view, px, py) {
  const x = view.cx + (px - view.width / 2) / view.scale
  const y = view.cy + (py - view.height / 2) / view.scale
  return fromMercator(x, y)
}

/** The size of one screen pixel in metres at a screen row, east-west. */
export function pixelMetres (view, py = view.height / 2) {
  const [, lat] = pointAt(view, view.width / 2, py)
  return EARTH_M * Math.cos(lat * Math.PI / 180) / view.scale
}

/** The metres across the view at its centre. */
export function viewWidthMetres (view) {
  return pixelMetres(view) * view.width
}

/** The scale of files a view draws: `50m` while it is FINE_BELOW_M or wider, else `10m`. */
export function scaleFor (view, threshold = FINE_BELOW_M) {
  return viewWidthMetres(view) < threshold ? '10m' : '50m'
}

/** The view zoomed by `factor` about a screen pixel, which keeps its point. */
export function zoomAt (view, px, py, factor) {
  const x = view.cx + (px - view.width / 2) / view.scale
  const y = view.cy + (py - view.height / 2) / view.scale
  const scale = view.scale * factor
  const next = clampView({ ...view, scale })
  return clampView({ ...next, cx: x - (px - view.width / 2) / next.scale, cy: y - (py - view.height / 2) / next.scale })
}

/** The view moved by a drag of (dx, dy) pixels. */
export function panBy (view, dx, dy) {
  return clampView({ ...view, cx: view.cx - dx / view.scale, cy: view.cy - dy / view.scale })
}

/** The rectangle a view shows, in Mercator units: [x0, y0, x1, y1]. */
export function viewRect (view) {
  const hw = view.width / view.scale / 2
  const hh = view.height / view.scale / 2
  return [view.cx - hw, view.cy - hh, view.cx + hw, view.cy + hh]
}

// ------------------------------------------------------------------ features

function project (ring) {
  const out = new Float64Array(ring.length * 2)
  let x0 = Infinity
  let y0 = Infinity
  let x1 = -Infinity
  let y1 = -Infinity
  for (let k = 0; k < ring.length; k++) {
    const [x, y] = toMercator(ring[k][0], ring[k][1])
    out[2 * k] = x
    out[2 * k + 1] = y
    if (x < x0) x0 = x
    if (y < y0) y0 = y
    if (x > x1) x1 = x
    if (y > y1) y1 = y
  }
  return { coords: out, box: [x0, y0, x1, y1] }
}

function unite (boxes) {
  return [Math.min(...boxes.map(b => b[0])), Math.min(...boxes.map(b => b[1])), Math.max(...boxes.map(b => b[2])), Math.max(...boxes.map(b => b[3]))]
}

/** A GeoJSON feature collection of a kind (`land`, `lakes`, `rivers`, `borders`, `places`)
 * as items projected once: a polygon or a line per part with its box, a place with its
 * name, rank and population. */
export function prepareKind (geojson, kind) {
  const items = []
  for (const feature of geojson.features || []) {
    const g = feature.geometry
    if (!g) continue
    const p = feature.properties || {}
    if (kind === 'places') {
      if (g.type !== 'Point') continue
      const [x, y] = toMercator(g.coordinates[0], g.coordinates[1])
      items.push({ x, y, lon: g.coordinates[0], lat: g.coordinates[1], name: String(p.name || ''), rank: Number.isFinite(p.scalerank) ? p.scalerank : 10, pop: Number.isFinite(p.pop_max) ? p.pop_max : 0 })
      continue
    }
    const parts = g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : g.type === 'LineString' ? [[g.coordinates]] : g.type === 'MultiLineString' ? g.coordinates.map(l => [l]) : []
    for (const part of parts) {
      const rings = part.map(project)
      items.push({ rings: rings.map(r => r.coords), box: unite(rings.map(r => r.box)) })
    }
  }
  return items
}

/** The items whose boxes meet a rectangle in Mercator units. */
export function cull (items, rect) {
  const [x0, y0, x1, y1] = rect
  return items.filter(it => it.box[2] >= x0 && it.box[0] <= x1 && it.box[3] >= y0 && it.box[1] <= y1)
}

/** The highest scalerank labelled at a view: more places the narrower the view. */
export function rankLimit (view) {
  const km = viewWidthMetres(view) / 1000
  if (km > 15000) return 1
  if (km > 6000) return 2
  if (km > 3000) return 3
  if (km > 1500) return 4
  if (km > 700) return 6
  if (km > 300) return 8
  return 10
}

function overlaps (a, b) {
  return a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3]
}

/** The labels kept at a view: places by rank and then population, each a box right of its
 * point; a label left out where it would cover one kept already. Places of a tile (`detail`) are
 * chosen for its zoom already, so the view's width leaves none of them out. `measure(text)` gives a
 * text's width in pixels. */
export function keptLabels (places, view, measure = text => text.length * 7) {
  const limit = rankLimit(view)
  const rect = viewRect(view)
  const order = places
    .filter(p => (p.detail || p.rank <= limit) && p.name && p.x >= rect[0] && p.x <= rect[2] && p.y >= rect[1] && p.y <= rect[3])
    .sort((a, b) => a.rank - b.rank || b.pop - a.pop || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
  const kept = []
  for (const p of order) {
    const sx = (p.x - view.cx) * view.scale + view.width / 2
    const sy = (p.y - view.cy) * view.scale + view.height / 2
    const w = measure(p.name)
    const box = [sx - LABEL_GAP, sy - LABEL_HEIGHT / 2 - 1, sx + 5 + w + LABEL_GAP, sy + LABEL_HEIGHT / 2 + 1]
    if (box[2] > view.width || box[1] < 0 || box[3] > view.height) continue
    if (kept.some(k => overlaps(k.box, box))) continue
    kept.push({ place: p, x: sx, y: sy, box })
  }
  return kept
}

// ------------------------------------------------------------------ drawing

export const COLOURS = {
  sea: '#cfe0ea',
  land: '#f3f0e6',
  lake: '#cfe0ea',
  river: '#8fb5cc',
  border: '#a98fa0',
  // of the tiles only, by what they draw (map-tiles.js)
  water: '#cfe0ea',
  park: '#ebf0de',
  grass: '#e1ebd2',
  wood: '#d9e7c9',
  ice: '#fafcfc',
  stream: '#8fb5cc',
  building: '#e2ded1',
  casing: '#d9d4c5',
  path: '#bfae8c',
  service: '#ffffff',
  minor: '#ffffff',
  tertiary: '#ffffff',
  secondary: '#f3e2ac',
  major: '#ecd08a',
  motorway: '#e3aa86',
  rail: '#aaa4b5',
  halo: 'rgba(255, 255, 255, 0.85)',
  place: '#333333',
  label: '#222222',
  outline: '#d0342c',
  tiles: 'rgba(208, 52, 44, 0.45)',
  fetch: '#2b6cb0',
  other: 'rgba(80, 80, 80, 0.8)',
  pick: '#d0342c'
}

function pathRings (ctx, view, rings, close) {
  for (const ring of rings) {
    for (let k = 0; k < ring.length; k += 2) {
      const sx = (ring[k] - view.cx) * view.scale + view.width / 2
      const sy = (ring[k + 1] - view.cy) * view.scale + view.height / 2
      if (k === 0) ctx.moveTo(sx, sy)
      else ctx.lineTo(sx, sy)
    }
    if (close) ctx.closePath()
  }
}

function pathDegrees (ctx, view, ring, close) {
  ring.forEach(([lon, lat], k) => {
    const [sx, sy] = screenOf(view, lon, lat)
    if (k === 0) ctx.moveTo(sx, sy)
    else ctx.lineTo(sx, sy)
  })
  if (close) ctx.closePath()
}

/** Draw the base map of a view: `layers` holds the prepared items of each kind at the
 * view's scale; `overlay` the area's `outline`, its tiles' `squares`, its `fetch` rings and
 * the `others`' boxes, all in degrees, and the `point` set. Returns what was drawn. */
export function drawBasemap (ctx, view, layers, overlay = {}, measure) {
  const counts = drawGeography(ctx, view, layers)
  counts.labels = drawOverlay(ctx, view, layers.places, overlay, measure)
  return counts
}

// Only this part depends on the Natural Earth paths. Cache it independently of
// interactive overlays, labels (screen sized) and the user's point.
export function drawGeography (ctx, view, layers) {
  const rect = viewRect(view)
  const counts = {}
  ctx.fillStyle = COLOURS.sea
  ctx.fillRect(0, 0, view.width, view.height)
  const fill = (items, colour, name) => {
    const shown = cull(items || [], rect)
    counts[name] = shown.length
    ctx.beginPath()
    for (const it of shown) pathRings(ctx, view, it.rings, true)
    ctx.fillStyle = colour
    ctx.fill('evenodd')
  }
  const stroke = (items, colour, width, name) => {
    const shown = cull(items || [], rect)
    counts[name] = shown.length
    ctx.beginPath()
    for (const it of shown) pathRings(ctx, view, it.rings, false)
    ctx.strokeStyle = colour
    ctx.lineWidth = width
    ctx.stroke()
  }
  fill(layers.land, COLOURS.land, 'land')
  fill(layers.lakes, COLOURS.lake, 'lakes')
  stroke(layers.rivers, COLOURS.river, 1, 'rivers')
  ctx.setLineDash?.([4, 3])
  stroke(layers.borders, COLOURS.border, 1, 'borders')
  ctx.setLineDash?.([])
  return counts
}

export function drawOverlay (ctx, view, places, overlay, measure) {
  for (const box of overlay.others || []) {
    ctx.beginPath()
    pathDegrees(ctx, view, [[box[0], box[1]], [box[2], box[1]], [box[2], box[3]], [box[0], box[3]]], true)
    ctx.strokeStyle = COLOURS.other
    ctx.lineWidth = 1
    ctx.stroke()
  }
  if (overlay.squares && overlay.squares.length) {
    ctx.beginPath()
    for (const square of overlay.squares) pathDegrees(ctx, view, square, true)
    ctx.strokeStyle = COLOURS.tiles
    ctx.lineWidth = 1
    ctx.stroke()
  }
  for (const ring of overlay.fetch || []) {
    ctx.beginPath()
    pathDegrees(ctx, view, ring, true)
    ctx.setLineDash?.([6, 4])
    ctx.strokeStyle = COLOURS.fetch
    ctx.lineWidth = 1.5
    ctx.stroke()
    ctx.setLineDash?.([])
  }
  if (overlay.outline && overlay.outline.length) {
    ctx.beginPath()
    pathDegrees(ctx, view, overlay.outline, overlay.closed !== false)
    ctx.strokeStyle = COLOURS.outline
    ctx.lineWidth = 2
    ctx.stroke()
  }
  ctx.font = '12px system-ui, sans-serif'
  const labels = keptLabels(places || [], view, measure)
  ctx.textBaseline = 'middle'
  for (const label of labels) {
    if (label.place.detail) {
      // streets run under it
      ctx.strokeStyle = COLOURS.halo
      ctx.lineWidth = 3
      ctx.lineJoin = 'round'
      ctx.strokeText(label.place.name, label.x + 5, label.y)
    }
    ctx.fillStyle = COLOURS.place
    ctx.fillRect(label.x - 2, label.y - 2, 4, 4)
    ctx.fillStyle = COLOURS.label
    ctx.fillText(label.place.name, label.x + 5, label.y)
  }
  if (overlay.point) {
    const [sx, sy] = screenOf(view, overlay.point.lon, overlay.point.lat)
    ctx.beginPath()
    ctx.moveTo(sx - 8, sy)
    ctx.lineTo(sx + 8, sy)
    ctx.moveTo(sx, sy - 8)
    ctx.lineTo(sx, sy + 8)
    ctx.strokeStyle = COLOURS.pick
    ctx.lineWidth = 2
    ctx.stroke()
  }
  return labels.length
}
