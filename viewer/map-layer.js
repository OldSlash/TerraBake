import { COLOURS, viewRect } from './basemap.js'
import { Told, say } from './language.js'
import { MapRaster } from './map-raster.js'
import { TileService } from './tile-service.js'

// Transform the cached Mercator rectangle to the current camera. This transform
// is only for imagery. All hit tests, labels and edits use the live view.
export function screenRect (source, target) {
  const ratio = target.scale / source.scale
  const width = source.width * ratio
  const height = source.height * ratio
  return [
    (source.cx - target.cx) * target.scale + (target.width - width) / 2,
    (source.cy - target.cy) * target.scale + (target.height - height) / 2,
    width, height
  ]
}

export function coversView (frame, view) {
  const [x, y, w, h] = screenRect(frame.view, view)
  if (x <= 0 && y <= 0 && x + w >= view.width && y + h >= view.height) return true
  // Beyond the edges of the earth there is only the sea background.
  const [l, t, r, b] = viewRect(frame.view)
  const [west, north, east, south] = viewRect(view)
  return l <= Math.max(0, west) && t <= Math.max(0, north) && r >= Math.min(1, east) && b >= Math.min(1, south)
}

export function matchesView (frame, view, scale, dpr) {
  return Boolean(frame && frame.scale === scale && frame.dpr === dpr &&
    frame.view.scale === view.scale && coversView(frame, view))
}

async function engine () {
  if (typeof Worker === 'undefined' || typeof OffscreenCanvas === 'undefined') return new MapRaster()
  let worker
  try {
    worker = new Worker(new URL('./map-worker.js', import.meta.url), { type: 'module' })
  } catch {
    return new MapRaster()
  }
  const ready = await new Promise(resolve => {
    const timer = setTimeout(() => resolve(false), 3000)
    const finish = value => { clearTimeout(timer); resolve(value) }
    worker.onmessage = event => finish(event.data.ready)
    worker.onerror = event => { event.preventDefault(); finish(false) }
  })
  if (!ready) {
    worker.terminate()
    return new MapRaster()
  }
  let id = 0
  const pending = new Map()
  worker.onmessage = ({ data }) => {
    const job = pending.get(data.id)
    pending.delete(data.id)
    if (data.error) job.reject(new Error(data.error))
    else job.resolve(data.result)
  }
  worker.onerror = event => {
    for (const job of pending.values()) job.reject(new Error(event.message))
    pending.clear()
  }
  return {
    worker,
    run (task) {
      return new Promise((resolve, reject) => {
        pending.set(++id, { resolve, reject })
        worker.postMessage({ id, task }, task.bytes ? [task.bytes] : task.files?.map(f => f.bytes) || [])
      })
    }
  }
}

// While the view goes on changing, a drawing begins this long after the one before it began.
const BEAT_MS = 150

export class MapLayer {
  /** `detail`: the link of the service of detailed tiles, empty for none. */
  constructor (invalidate, fail, detail = '', now = () => performance.now()) {
    this.invalidate = invalidate
    this.fail = fail
    this.now = now
    this.ready = engine()
    this.renders = 0
    this.next = 0 // no drawing begins before
    this.places = new Map() // of the base map, by scale
    this.tiles = new TileService(detail, {
      read: async (tile, bytes) => (await this.engine.run({ tile, bytes })).places,
      drop: keys => { if (keys.length) this.engine.run({ drop: keys }).catch(fail) },
      changed: invalidate,
      now
    })
  }

  async load (entry, initial, dpr) {
    // Fetch via the owning window, including on private WebView2 origins.
    const files = await Promise.all(Object.entries(entry.files).map(async ([kind, path]) => {
      const answer = await fetch('/' + path)
      if (!answer.ok) throw new Told(say('load.status', { file: path, status: answer.status }))
      return { kind, bytes: await answer.arrayBuffer(), gzip: path.endsWith('.gz') }
    }))
    this.engine = await this.ready
    const scale = entry.scale
    const layer = await this.engine.run({ scale, files })
    this.places.set(scale, layer.places)
    if (initial) {
      const side = Math.min(initial.scale, 2048 / dpr)
      const view = { cx: 0.5, cy: 0.5, width: side, height: side, scale: side }
      this.world = await this.engine.run({ view, dpr, scale })
      this.renders++
    }
    return layer
  }

  // Keep the world and just one sharper image. A buffer around the viewport
  // lets a short pan stay at native resolution. Only one render may be in flight.
  request (view, scale, dpr) {
    const { revision } = this.tiles
    const before = this.current
    if (before?.view === view && before.scale === scale && before.dpr === dpr && before.revision === revision) return
    this.current = { view, scale, dpr, revision }
    this.schedule()
  }

  // Whether an image is all there is to show of the current view.
  shows (frame) {
    const { view, scale, dpr } = this.current
    return matchesView(frame, view, scale, dpr) && !this.tiles.lacks(view, frame.drawn ?? new Set())
  }

  upToDate () {
    return (this.shows(this.detail) || this.shows(this.world)) && !this.tiles.due(this.current.view)
  }

  // A view that never rests is drawn at a beat: a wait that began anew at every change would end
  // only with the last one.
  schedule () {
    if (this.busy || this.timer !== undefined || this.upToDate()) return
    this.timer = setTimeout(() => {
      this.timer = undefined
      if (!this.upToDate()) this.render()
    }, Math.max(0, this.next - this.now()))
  }

  // Whether a new image does the current view more good than the one there is: it covers it, or
  // its scale is as near or nearer.
  isBetter (frame) {
    if (!this.detail) return true
    const { view } = this.current
    const [old, young] = [this.detail, frame].map(f => ({ covers: coversView(f, view), off: Math.abs(Math.log2(f.view.scale / view.scale)) }))
    return young.covers === old.covers ? young.off <= old.off + 1e-9 : young.covers
  }

  async render () {
    this.busy = true
    const began = this.now()
    const { view, dpr, scale } = this.current
    const pad = Math.min(192, Math.ceil(Math.min(view.width, view.height) / 4))
    const padded = { ...view, width: view.width + 2 * pad, height: view.height + 2 * pad }
    this.tiles.want(view, padded)
    const { pieces, whole, drawn } = this.tiles.pieces(view, padded)
    const places = this.tiles.places(this.places.get(scale) ?? [], pieces)
    try {
      const frame = Object.assign(await this.engine.run({ view: padded, dpr, scale, pieces, whole: whole && pieces.length > 0 }), { drawn, places })
      this.renders++
      if (this.isBetter(frame)) {
        this.detail?.image.close?.()
        this.detail = frame
      } else frame.image.close?.()
      this.invalidate()
    } catch (error) {
      this.fail(error)
      return
    } finally {
      this.busy = false
      // on the page's own thread the hand must have its turn too
      this.next = began + Math.max(BEAT_MS, this.engine.worker ? 0 : 3 * (this.now() - began))
    }
    this.schedule()
  }

  /** Draws the view from the images there are and has a better one made. `credit`: of the tiles that are seen. */
  draw (ctx, view, scale, dpr) {
    this.request(view, scale, dpr)
    const exactWorld = matchesView(this.world, view, scale, dpr)
    const detail = !exactWorld && this.detail
    const settled = this.upToDate() && !this.tiles.waits(view)
    const rect = detail && screenRect(detail.view, view)
    if (!rect || rect[0] > 0 || rect[1] > 0 || rect[0] + rect[2] < view.width || rect[1] + rect[3] < view.height) {
      ctx.fillStyle = COLOURS.sea
      ctx.fillRect(0, 0, view.width, view.height)
      ctx.drawImage(this.world.image, ...screenRect(this.world.view, view))
    }
    if (detail) ctx.drawImage(detail.image, ...rect)
    const tiled = Boolean(detail?.drawn?.size && this.tiles.squares(view).length)
    return {
      settled,
      counts: { ...(detail || this.world).counts },
      places: tiled ? detail.places : this.places.get(scale) ?? [],
      credit: tiled ? this.tiles.source?.credit ?? [] : null
    }
  }
}
