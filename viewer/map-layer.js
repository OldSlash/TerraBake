import { COLOURS, viewRect } from './basemap.js'
import { MapRaster } from './map-raster.js'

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
        worker.postMessage({ id, task }, task.files?.map(f => f.bytes) || [])
      })
    }
  }
}

export class MapLayer {
  constructor (invalidate, fail) {
    this.invalidate = invalidate
    this.fail = fail
    this.ready = engine()
    this.renders = 0
  }

  async load (entry, initial, dpr) {
    // Fetch via the owning window, including on private WebView2 origins.
    const files = await Promise.all(Object.entries(entry.files).map(async ([kind, path]) => {
      const answer = await fetch('/' + path)
      if (!answer.ok) throw new Error(`cannot load the base map file ${path}: HTTP ${answer.status}`)
      return { kind, bytes: await answer.arrayBuffer(), gzip: path.endsWith('.gz') }
    }))
    this.engine = await this.ready
    const scale = entry.scale
    const layer = await this.engine.run({ scale, files })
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
    if (this.current?.view === view && this.current.scale === scale && this.current.dpr === dpr) return
    const zooming = this.current && this.current.view.scale !== view.scale
    this.current = { view, scale, dpr }
    clearTimeout(this.timer)
    const matches = frame => matchesView(frame, view, scale, dpr)
    if (this.busy || matches(this.detail) || matches(this.world)) return
    this.timer = setTimeout(() => this.render(), zooming || !this.engine.worker ? 85 : 0)
  }

  async render () {
    this.busy = true
    const { view, dpr, scale } = this.current
    const pad = Math.min(192, Math.ceil(Math.min(view.width, view.height) / 4))
    const padded = { ...view, width: view.width + 2 * pad, height: view.height + 2 * pad }
    try {
      const frame = await this.engine.run({ view: padded, dpr, scale })
      this.renders++
      const latest = this.current
      if (matchesView(frame, latest.view, latest.scale, latest.dpr)) {
        this.detail?.image.close?.()
        this.detail = frame
      } else {
        frame.image.close?.()
        this.current = null
      }
      this.invalidate()
    } catch (error) {
      this.fail(error)
    } finally {
      this.busy = false
    }
  }

  draw (ctx, view, scale, dpr) {
    this.request(view, scale, dpr)
    const exactWorld = matchesView(this.world, view, scale, dpr)
    const detail = !exactWorld && this.detail
    const settled = exactWorld || matchesView(detail, view, scale, dpr)
    const rect = detail && screenRect(detail.view, view)
    if (!rect || rect[0] > 0 || rect[1] > 0 || rect[0] + rect[2] < view.width || rect[1] + rect[3] < view.height) {
      ctx.fillStyle = COLOURS.sea
      ctx.fillRect(0, 0, view.width, view.height)
      ctx.drawImage(this.world.image, ...screenRect(this.world.view, view))
    }
    if (detail) ctx.drawImage(detail.image, ...rect)
    return { settled, counts: { ...(detail || this.world).counts } }
  }
}
