// The area of the bake panel and what is made of it: the area file sent to the server, the
// polygon read from pasted GeoJSON, and the viewer links of a run's outputs. Pure
// functions, tested under Node.

export class AreaError extends Error {}

export const DEFAULT_SIZE_M = [10000, 10000]

/** Use a fresh key for edits too, so quick baking never overwrites an area definition. */
export function quickArea (area, folders, suffix) {
  if (area.folder && !area.edited && !area.copyOf) return { folder: area.folder, key: area.key }
  const folder = folders.find(f => f.writable)
  if (!folder) throw new AreaError('No writable area folder is available.')
  const label = area.point ? [area.point.lat, area.point.lon].map(n => n.toFixed(5)).join(', ') : 'Map area'
  return { folder: folder.path, key: 'map-' + suffix, inline: areaFile(area, label), index: folder.index }
}

/** A new area around a point (or none yet): the rectangle of 10 000 × 10 000 m. */
export function newArea (point = null) {
  return { folder: null, key: '', name: '', writable: true, original: null, edited: false, point, outline: { kind: 'rect', size_m: [...DEFAULT_SIZE_M] } }
}

/** The panel's area from an entry of `GET /api/areas`: its file's outline, its anchor as
 * the point. */
export function areaFromEntry (entry) {
  const file = entry.file || {}
  let outline
  if (Array.isArray(file.polygon)) outline = { kind: 'polygon', polygon: file.polygon.map(p => [p[0], p[1]]) }
  else if (Array.isArray(file.size_m)) outline = { kind: 'rect', size_m: [file.size_m[0], file.size_m[1]] }
  else if (Array.isArray(file.box)) outline = { kind: 'box', box: [...file.box] }
  else outline = { kind: 'rect', size_m: [...DEFAULT_SIZE_M] }
  const anchor = Array.isArray(file.anchor) ? file.anchor : entry.anchor
  return {
    folder: entry.folder,
    key: entry.key,
    name: entry.name || file.name || entry.key,
    writable: Boolean(entry.writable),
    original: file,
    edited: false,
    point: anchor ? { lon: anchor[0], lat: anchor[1] } : null,
    outline
  }
}

/** The area file of the panel's area, as `PUT /api/areas/…` and the check take it: the
 * file as it was with the name given when nothing else was changed, else made from the
 * outline: a rectangle around the point, a box (its centre the anchor), or a polygon with
 * the point as its anchor. */
export function areaFile (area, name = area.name) {
  if (!name) throw new AreaError('the area needs a name')
  if (area.original && !area.edited) return { ...area.original, name }
  const o = area.outline
  if (o.kind === 'box') {
    if (!o.box || o.box.length !== 4 || !o.box.every(Number.isFinite)) throw new AreaError('a box is four numbers: west, south, east, north')
    return { name, box: [...o.box] }
  }
  if (!area.point) throw new AreaError('set a point first: by its latitude and longitude, by pasting it, or by a click on the map')
  const anchor = [area.point.lon, area.point.lat]
  if (o.kind === 'polygon') {
    if (!o.polygon || o.polygon.length < 3) throw new AreaError('a polygon needs at least three points')
    return { name, polygon: o.polygon.map(p => [p[0], p[1]]), anchor }
  }
  const [w, h] = o.size_m
  if (!(w > 0 && h > 0)) throw new AreaError('the rectangle needs a width and a height above 0 m')
  return { name, anchor, size_m: [w, h] }
}

/** The exterior ring of a GeoJSON polygon pasted: a Polygon, a Feature holding one, or a
 * FeatureCollection of one; longitude, latitude pairs, the closing point left out. */
export function polygonFromGeoJSON (text) {
  let data
  try {
    data = JSON.parse(text)
  } catch (error) {
    throw new AreaError(`the GeoJSON cannot be read: ${error.message}`)
  }
  let geometry = data
  if (data && data.type === 'FeatureCollection') {
    const polys = (data.features || []).filter(f => f && f.geometry && f.geometry.type === 'Polygon')
    if (polys.length !== 1) throw new AreaError(`a feature collection gives the outline when it holds one polygon, not ${polys.length}`)
    geometry = polys[0].geometry
  } else if (data && data.type === 'Feature') {
    geometry = data.geometry
  }
  if (!geometry || geometry.type !== 'Polygon' || !Array.isArray(geometry.coordinates) || !Array.isArray(geometry.coordinates[0])) {
    throw new AreaError('the GeoJSON is not a polygon (a MultiPolygon or a line is not an outline)')
  }
  const ring = geometry.coordinates[0].map(p => {
    if (!Array.isArray(p) || p.length < 2 || !Number.isFinite(p[0]) || !Number.isFinite(p[1])) throw new AreaError('a point of the polygon is not longitude and latitude')
    if (p[0] < -180 || p[0] > 180 || p[1] < -90 || p[1] > 90) throw new AreaError(`the point ${p[0]}, ${p[1]} is not a longitude and latitude in range`)
    return [p[0], p[1]]
  })
  if (ring.length > 1 && ring[0][0] === ring[ring.length - 1][0] && ring[0][1] === ring[ring.length - 1][1]) ring.pop()
  if (ring.length < 3) throw new AreaError('a polygon needs at least three points')
  return ring
}

/** The box (west, south, east, north) of a ring in degrees. */
export function ringBox (ring) {
  return [Math.min(...ring.map(p => p[0])), Math.min(...ring.map(p => p[1])), Math.max(...ring.map(p => p[0])), Math.max(...ring.map(p => p[1]))]
}

/** The viewer link of a file the server serves; for a strip of the grid, the link of the
 * grid's set.json (`path` the strip's folder, `<baked dir>/grid/<k>`) with `&strip=<k>`. */
export function viewerLink (path, terrain = false, strip = null) {
  const file = strip === null ? path : `${path.replace(/\/[^/]+\/?$/, '')}/set.json`
  return `?file=${encodeURI('/' + file.replace(/^\/+/, ''))}${strip === null ? '' : `&strip=${encodeURIComponent(strip)}`}${terrain ? '&terrain=1' : ''}`
}

/** The maps a run wrote, each once: a point set's set.json, a joined city file, a strip of
 * the grid (its folder, `<baked dir>/grid/<k>`); `terrain` true where the run also wrote
 * its terrain (the set's terrain tiles, the joined terrain file beside it).
 * `hasTerrain(path)` may say so for an output made before. */
export function runOutputs (run, hasTerrain = () => false) {
  const written = new Set()
  for (const step of run.steps || []) for (const out of step.outputs || []) written.add(out)
  const terrainSteps = new Set((run.steps || []).filter(s => s.step === 'bake-terrain' && s.state === 'done').flatMap(s => s.outputs || []))
  const out = []
  for (const path of [...written].sort()) {
    let kind = null
    let strip = null
    const stripMatch = /\/grid\/(-?\d+)$/.exec(path)
    if (stripMatch) {
      kind = 'strip'
      strip = stripMatch[1]
    } else if (/\/set\.json$/.test(path)) kind = 'set'
    else if (/\.city\.parquet$/.test(path)) kind = 'joined'
    if (!kind) continue
    let terrain
    if (kind === 'joined') {
      const beside = path.replace(/\.city\.parquet$/, '.terrain.parquet')
      terrain = written.has(beside) || hasTerrain(beside)
    } else {
      terrain = terrainSteps.has(path) || hasTerrain(path)
    }
    out.push({ kind, path, terrain, link: viewerLink(path, false, strip), terrainLink: terrain ? viewerLink(path, true, strip) : null })
  }
  return out
}

/** Use the submission check even if an earlier replacement was confirmed. */
export function bakeConfirmation (area, confirmed) {
  const prompts = []
  if (area.extras_warning) prompts.push(area.extras_warning + '\nContinue without extras?')
  if (area.replaces.length && !confirmed) prompts.push('Replace these outputs?\n' + area.replaces.join('\n'))
  return prompts.join('\n\n')
}

/** Where a stopped or failed run ended: its step and area, or null. */
export function endedIn (run) {
  const step = (run.steps || []).find(s => s.state === 'stopped' || s.state === 'failed' || s.state === 'interrupted')
  return step ? { step: step.step, area: step.area, state: step.state } : null
}

/** The commands of a run, one line each, as its record holds them. */
export function runCommands (run) {
  return (run.steps || []).map(s => s.command).join('\n') + ((run.steps || []).length ? '\n' : '')
}
