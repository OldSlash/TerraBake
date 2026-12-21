// The worker and the synchronous fallback use the same vector renderer.
import { drawGeography, prepareKind } from './basemap.js'

export class MapRaster {
  constructor () {
    this.layers = new Map()
  }

  async run ({ scale, files, view, dpr }) {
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
    const counts = drawGeography(ctx, view, this.layers.get(scale))
    const image = canvas.transferToImageBitmap ? canvas.transferToImageBitmap() : canvas
    return { image, counts, view, dpr, scale }
  }
}
