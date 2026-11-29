// A point for a new area: read from the two fields of the bake panel or from pasted text,
// and shown back. The reader refuses rather than guesses: a bare pair is latitude first, as
// map sites copy it, and a first number that cannot be a latitude is refused, never
// swapped; hemisphere letters on both numbers decide which is which in any order; links are
// read by their known parts only. Pure functions, tested under Node; no request is sent.

export class PointError extends Error {}

const FORMS = 'paste a latitude and longitude (35.685, 139.753 or 35°41′06″N 139°45′11″E), a link of openstreetmap.org (#map= or mlat and mlon) or of Google Maps (@, q= or ll=), or a geo: link'

// the minus sign and the dashes a page may copy instead of a hyphen
function plain (text) {
  return String(text).replace(/[−‒–—]/g, '-').trim()
}

function decimal (text) {
  const t = plain(text)
  if (!/^[-+]?(\d+(\.\d*)?|\.\d+)$/.test(t)) return NaN
  return Number(t)
}

/** A latitude typed into its field, in decimal degrees from −90 to 90; throws a message for
 * any other text. */
export function parseLatitude (text) {
  const value = decimal(text)
  if (!Number.isFinite(value)) throw new PointError(`latitude "${text}" is not a number of decimal degrees`)
  if (value < -90 || value > 90) throw new PointError(`latitude ${value} lies outside −90 to 90`)
  return value
}

/** A longitude typed into its field, in decimal degrees from −180 to 180. */
export function parseLongitude (text) {
  const value = decimal(text)
  if (!Number.isFinite(value)) throw new PointError(`longitude "${text}" is not a number of decimal degrees`)
  if (value < -180 || value > 180) throw new PointError(`longitude ${value} lies outside −180 to 180`)
  return value
}

function checked (lat, lon) {
  if (!(lat >= -90 && lat <= 90)) throw new PointError(`latitude ${lat} lies outside −90 to 90`)
  if (!(lon >= -180 && lon <= 180)) throw new PointError(`longitude ${lon} lies outside −180 to 180`)
  return { lat, lon }
}

// "<lat>,<lon>" of a link: two decimal numbers, latitude first
function linkPair (text, where) {
  const m = /^\s*([-+]?\d+(?:\.\d+)?)\s*,\s*([-+]?\d+(?:\.\d+)?)/.exec(plain(text))
  if (!m) throw new PointError(`the ${where} holds no latitude and longitude`)
  return checked(Number(m[1]), Number(m[2]))
}

function fromLink (text) {
  let url
  try {
    url = new URL(text)
  } catch {
    throw new PointError(`the link cannot be read; ${FORMS}`)
  }
  const host = url.hostname.toLowerCase()
  if (host === 'openstreetmap.org' || host.endsWith('.openstreetmap.org')) {
    const mlat = url.searchParams.get('mlat')
    const mlon = url.searchParams.get('mlon')
    if (mlat !== null && mlon !== null) {
      const lat = decimal(mlat)
      const lon = decimal(mlon)
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) throw new PointError('the link\'s mlat and mlon are not numbers')
      return checked(lat, lon)
    }
    const map = /(?:^#|&)map=([0-9.]+)\/([-+]?[0-9.]+)\/([-+]?[0-9.]+)/.exec(url.hash)
    if (map) return checked(Number(map[2]), Number(map[3]))
    throw new PointError('the link of openstreetmap.org holds neither #map=<zoom>/<lat>/<lon> nor mlat and mlon')
  }
  if (/(^|\.)google\.[a-z.]+$/.test(host)) {
    const at = /\/@([-+]?\d+(?:\.\d+)?),([-+]?\d+(?:\.\d+)?)/.exec(url.pathname)
    if (at) return checked(Number(at[1]), Number(at[2]))
    for (const name of ['q', 'll']) {
      const value = url.searchParams.get(name)
      if (value !== null) return linkPair(value, `link's ${name}=`)
    }
    throw new PointError('the link of Google Maps holds neither @<lat>,<lon> nor q= or ll= with a latitude and longitude')
  }
  throw new PointError(`links are read from openstreetmap.org and Google Maps only; ${FORMS}`)
}

// The pieces of a pasted text: numbers with the unit after them, hemisphere letters and
// separators.
function tokens (text) {
  const t = plain(text)
    .replace(/[′’‘´`]/g, "'")
    .replace(/[″”“]/g, '"')
    .replace(/''/g, '"')
    .replace(/[º˚]/g, '°')
  const out = []
  const re = /\s*(?:([-+]?\d+(?:\.\d+)?)\s*([°'"])?|([NSEWnsew])(?![A-Za-z])|([,;]))/y
  let i = 0
  while (i < t.length) {
    re.lastIndex = i
    const m = re.exec(t)
    if (!m || m[0].length === 0) {
      if (/^\s+$/.test(t.slice(i))) break
      return null
    }
    i = re.lastIndex
    if (m[1] !== undefined) out.push({ kind: 'number', value: Number(m[1]), text: m[1], unit: m[2] || '' })
    else if (m[3] !== undefined) out.push({ kind: 'letter', value: m[3].toUpperCase() })
    else out.push({ kind: 'separator' })
  }
  return out
}

// Two coordinates from the pieces, each degrees with optional minutes and seconds and an
// optional hemisphere letter before or after; null when the pieces make no such pair.
function coordinates (pieces) {
  const parts = []
  let current = null
  let pending = null // a letter that comes before its number
  let open = false // the current part may still take a letter after it
  for (const p of pieces) {
    if (p.kind === 'number') {
      if (p.unit === "'" || p.unit === '"') {
        if (!current || !open) return null
        if (p.unit === "'" && (current.min !== null || current.sec !== null)) return null
        if (p.unit === '"' && current.sec !== null) return null
        if (p.value < 0) return null
        if (p.unit === "'") current.min = p.value
        else current.sec = p.value
        continue
      }
      current = { deg: p.value, negative: p.text.startsWith('-'), min: null, sec: null, letter: pending, dms: p.unit === '°' }
      pending = null
      parts.push(current)
      open = true
    } else if (p.kind === 'letter') {
      if (current && open && current.letter === null) {
        current.letter = p.value
        open = false
      } else {
        if (pending !== null) return null
        pending = p.value
        open = false
      }
    } else {
      open = false
      if (pending !== null) return null
    }
  }
  if (pending !== null || parts.length !== 2) return null
  return parts.map(part => {
    if ((part.min !== null || part.sec !== null) && !Number.isInteger(part.deg)) throw new PointError('degrees with minutes must be whole degrees')
    if (part.min !== null && part.min >= 60) throw new PointError(`${part.min} minutes: minutes lie below 60`)
    if (part.sec !== null && part.sec >= 60) throw new PointError(`${part.sec} seconds: seconds lie below 60`)
    if (part.sec !== null && part.min === null) throw new PointError('seconds need minutes before them')
    if (part.sec !== null && !Number.isInteger(part.min)) throw new PointError('minutes with seconds must be whole minutes')
    const size = Math.abs(part.deg) + (part.min || 0) / 60 + (part.sec || 0) / 3600
    if (part.letter !== null && part.negative) throw new PointError(`a coordinate takes a minus sign or the letter ${part.letter}, not both`)
    const negative = part.negative || part.letter === 'S' || part.letter === 'W'
    return { value: negative ? -size : size, letter: part.letter, text: part.dms ? `${part.deg}°` : String(part.deg) }
  })
}

/** A point from pasted text: a pair copied from a map site (latitude first), degrees with
 * minutes and seconds, a link of openstreetmap.org or Google Maps, or a geo: link. Throws a
 * PointError whose message says what is wrong and which forms are read. */
export function parsePoint (text) {
  const t = plain(text)
  if (t === '') throw new PointError(`nothing pasted; ${FORMS}`)
  const geo = /^geo:\s*(.*)$/i.exec(t)
  if (geo) return linkPair(geo[1], 'geo: link')
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(t)) return fromLink(t)
  const pieces = tokens(t)
  const pair = pieces && coordinates(pieces)
  if (!pair) throw new PointError(`no point can be read from "${t}"; ${FORMS}`)
  const [a, b] = pair
  const axis = letter => (letter === 'N' || letter === 'S') ? 'lat' : (letter === 'E' || letter === 'W') ? 'lon' : null
  const axisA = axis(a.letter)
  const axisB = axis(b.letter)
  if (axisA !== null && axisA === axisB) throw new PointError(`both numbers carry a letter of ${axisA === 'lat' ? 'N or S' : 'E or W'}; one is the latitude (N or S), the other the longitude (E or W)`)
  let lat, lon
  if (axisA === 'lon' || axisB === 'lat') {
    lat = b.value
    lon = a.value
  } else if (axisA === 'lat' || axisB === 'lon') {
    lat = a.value
    lon = b.value
  } else {
    if (Math.abs(a.value) > 90) throw new PointError(`${a.value} is not a latitude: in a pair the latitude comes first, as map sites copy it (latitude, longitude); type the longitude second`)
    lat = a.value
    lon = b.value
  }
  return checked(lat, lon)
}

// a number for a link: at most six decimals, no trailing zeros
function short (value) {
  return String(Number(value.toFixed(6)))
}

/** The point shown back with hemisphere letters: `35.68500° N, 139.75300° E`. */
export function formatPoint ({ lat, lon }) {
  const ns = lat < 0 ? 'S' : 'N'
  const ew = lon < 0 ? 'W' : 'E'
  return `${Math.abs(lat).toFixed(5)}° ${ns}, ${Math.abs(lon).toFixed(5)}° ${ew}`
}

/** The link that shows the point on openstreetmap.org, opened by the user in a new tab. */
export function checkLink ({ lat, lon }, zoom = 16) {
  return `https://www.openstreetmap.org/?mlat=${short(lat)}&mlon=${short(lon)}#map=${zoom}/${short(lat)}/${short(lon)}`
}

/** The anchor of an area file, longitude first: `anchor = [longitude, latitude]`. */
export function anchorOf ({ lat, lon }) {
  return [lon, lat]
}

export const POINT_FORMS = FORMS
