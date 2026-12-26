// The tiles of the panel's 2D map asked of their service (`detail_tiles` of settings.json): those
// of the view and no others, each once. The service is told the numbers of the squares and nothing
// else. Without it, or without the network, there are just no tiles.

import { creditOf, isDetailed, keyOf, LAST_ZOOM, mergePlaces, piecesOf, tilesOf } from './map-tiles.js'

// After a request that failed on the way the next one waits this long, and for a change of the view.
export const REST_MS = 10000
const LONGEST_MS = 30000
// Tiles held when a view takes few: three views of the largest number measured.
const HELD = 48

export class TileService {
  /**
   * `link` of the service's TileJSON, empty for none. `read(key, bytes)` has a tile read and gives
   * its places, `drop(keys)` lets tiles go, `changed()` is told when there is something to draw.
   */
  constructor (link, { read, drop, changed, ask = (...args) => fetch(...args), now = () => performance.now() }) {
    Object.assign(this, { link, read, drop, changed, ask, now })
    this.source = null // { address, last, credit }
    this.opening = false
    this.renewed = false // whether asking for another edition was of no use
    this.tiles = new Map() // key: { state: 'asked' | 'there' | 'failed', … }
    this.rest = 0 // no request before
    this.uses = 0
    this.revision = 0
    this.asked = 0
  }

  #last () { return this.source?.last ?? LAST_ZOOM }

  /** The tiles of a view, none for a wide one. `view`: the one that decides, `around` it with its margin. */
  squares (view, around = view) {
    return this.link && isDetailed(view) ? tilesOf(around, this.#last()) : []
  }

  #tell () {
    this.revision++
    this.changed()
  }

  #wants (key) {
    const tile = this.tiles.get(key)
    return !tile || (tile.state === 'failed' && tile.until <= this.now())
  }

  /** Whether a request for this view is due. */
  due (view) {
    if (this.opening || this.now() < this.rest) return false
    const squares = this.squares(view)
    return squares.length > 0 && (!this.source || this.#gone(squares) || squares.some(s => this.#wants(keyOf(...s))))
  }

  // The service answers for an edition that is gone, as for any square it has no tile of, without a
  // tile. When a whole view gets none, its TileJSON is asked for once more: it may name a new edition.
  #gone (squares) {
    return !this.renewed && squares.every(s => this.tiles.get(keyOf(...s))?.none)
  }

  /** Whether something of this view is still on its way. */
  waits (view) {
    const squares = this.squares(view)
    return squares.length > 0 && (this.opening || squares.some(s => this.tiles.get(keyOf(...s))?.state === 'asked'))
  }

  /** Whether a picture made of the tiles `drawn` lacks one of this view that is there. */
  lacks (view, drawn) {
    return this.squares(view).some(s => this.tiles.get(keyOf(...s))?.state === 'there' && !drawn.has(keyOf(...s)))
  }

  /** Asks for the tiles of a view, and gives up those on their way that it does not take. */
  want (view, around = view) {
    const squares = this.squares(view, around)
    const wanted = new Set(squares.map(s => keyOf(...s)))
    for (const [key, tile] of this.tiles) {
      if (tile.state !== 'asked' || wanted.has(key)) continue
      this.tiles.delete(key)
      tile.control.abort()
    }
    if (!squares.length) return
    this.uses++
    for (const key of wanted) if (this.tiles.has(key)) this.tiles.get(key).used = this.uses
    if (this.now() < this.rest) return
    const gone = this.source && this.#gone(this.squares(view))
    if (!this.source || gone) {
      if (!this.opening) this.#open(gone)
      return
    }
    for (const key of wanted) if (this.#wants(key)) this.#fetch(key)
    this.#letGo(wanted)
  }

  #letGo (wanted) {
    const there = [...this.tiles].filter(([, t]) => t.state === 'there')
    const spare = there.length - Math.max(HELD, 3 * wanted.size)
    if (spare <= 0) return
    const old = there.filter(([key]) => !wanted.has(key)).sort((a, b) => a[1].used - b[1].used).slice(0, spare).map(([key]) => key)
    for (const key of old) this.tiles.delete(key)
    this.drop(old)
  }

  #request (link, control, fresh = false) {
    const over = AbortSignal.timeout(LONGEST_MS)
    return this.ask(link, { credentials: 'omit', signal: control ? AbortSignal.any([control.signal, over]) : over, ...(fresh && { cache: 'reload' }) })
  }

  async #open (fresh = false) {
    this.opening = true
    try {
      const answer = await this.#request(this.link, null, fresh)
      if (!answer.ok) throw new Error(`HTTP ${answer.status}`)
      const json = await answer.json()
      const address = json?.tiles?.[0]
      if (typeof address !== 'string' || !/^https?:\/\//i.test(address) || !['{z}', '{x}', '{y}'].every(part => address.includes(part))) throw new Error('no address of tiles')
      const last = Number.isInteger(json.maxzoom) ? Math.max(0, Math.min(LAST_ZOOM, json.maxzoom)) : LAST_ZOOM
      this.source = { address, last, credit: creditOf(json.attribution) }
      this.renewed = this.address === address
      this.address = address
      if (!this.renewed) {
        this.drop([...this.tiles].filter(([, t]) => t.state === 'there').map(([key]) => key))
        this.tiles.clear()
      }
    } catch {
      // no network, or no such service: the map does without
      this.rest = this.now() + REST_MS
    } finally {
      this.opening = false
    }
    this.#tell()
  }

  async #fetch (key) {
    const tile = { state: 'asked', control: new AbortController(), used: this.uses }
    this.tiles.set(key, tile)
    this.asked++
    const mine = () => this.tiles.get(key) === tile // not given up meanwhile
    const [z, x, y] = key.split('/')
    try {
      const answer = await this.#request(this.source.address.replace('{z}', z).replace('{x}', x).replace('{y}', y), tile.control)
      const bytes = answer.ok ? await answer.arrayBuffer() : null
      if (!mine()) return
      if (bytes?.byteLength) {
        tile.places = await this.read(key, bytes).catch(() => null)
        if (!mine()) {
          if (!this.tiles.has(key)) this.drop([key])
          return
        }
        // damaged: it would be so the next time too
        Object.assign(tile, tile.places ? { state: 'there' } : { state: 'failed', until: Infinity })
      } else {
        const later = answer.status === 429 || answer.status >= 500
        Object.assign(tile, { state: 'failed', until: later ? this.now() + REST_MS : Infinity, none: !later })
      }
    } catch {
      if (!mine()) return
      Object.assign(tile, { state: 'failed', until: this.now() + REST_MS })
      this.rest = tile.until
    }
    this.#tell()
  }

  /** What there is to draw for a view: `piecesOf` with the tiles' keys `drawn`. */
  pieces (view, around = view) {
    const found = piecesOf(this.squares(view, around), key => this.tiles.get(key)?.state === 'there')
    return { ...found, drawn: new Set(found.pieces.map(p => keyOf(...p.tile))) }
  }

  places (base, pieces) {
    return mergePlaces(base, pieces, key => this.tiles.get(key).places)
  }

  /** How many tiles of a view are there and how many failed, for the page's state. */
  count (view) {
    const states = this.squares(view).map(s => this.tiles.get(keyOf(...s))?.state)
    return { wanted: states.length, there: states.filter(s => s === 'there').length, failed: states.filter(s => s === 'failed').length, held: this.tiles.size, asked: this.asked }
  }
}
