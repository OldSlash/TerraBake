// The worker and the synchronous fallback use the same vector renderer.
import { COLOURS, drawGeography, prepareKind } from './basemap.js'
import { drawPieces, prepareTile } from './map-tiles.js'

export class MapRaster {
  constructor () {
    this.layers = new Map()
    this.tiles = new Map()
  }

  /** One of: read the `files` of a scale, read the `bytes` of a `tile`, `drop` tiles, or draw a `view`, the
   * `pieces` of tiles over the base map; `whole`: they leave nothing of it open. */
  async run ({ scale, files, tile, bytes, drop, view, dpr, pieces = [], whole = false }) {
    if (tile) {
      const read = prepareTile(new Uint8Array(bytes))
      this.tiles.set(tile, read)
      return { places: read.places }
    }
    if (drop) {
      for (const key of drop) this.tiles.delete(key)
      return {}
    }
    if (files) {
      const layer = {}
      await Promise.all(files.map(async ({ kind, bytes, gzip }) => {
        const response = new Response(bytes)
        const data = gzip ? new Response(response.body.pipeThrough(new DecompressionStream('gzip'))) : response
        layer[kind] = prepareKind(await data.json(), kind)
      }))
      this.layers.set(scale, layer)
      return { places: layer.places || [] }
    }
    const canvas = typeof document === 'undefined' ? new OffscreenCanvas(1, 1) : document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(view.width * dpr))
    canvas.height = Math.max(1, Math.round(view.height * dpr))
    const ctx = canvas.getContext('2d', { alpha: false })
    ctx.scale(canvas.width / view.width, canvas.height / view.height)
    let counts = {}
    if (whole) {
      ctx.fillStyle = COLOURS.sea
      ctx.fillRect(0, 0, view.width, view.height)
    } else counts = drawGeography(ctx, view, this.layers.get(scale))
    drawPieces(ctx, view, pieces, key => this.tiles.get(key), dpr)
    counts.squares = pieces.length
    const image = canvas.transferToImageBitmap ? canvas.transferToImageBitmap() : canvas
    return { image, counts, view, dpr, scale }
  }
}
