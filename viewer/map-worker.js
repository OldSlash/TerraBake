import { MapRaster } from './map-raster.js'

const raster = new MapRaster()
self.onmessage = async ({ data }) => {
  const { id, task } = data
  try {
    const result = await raster.run(task)
    self.postMessage({ id, result }, result.image ? [result.image] : [])
  } catch (error) {
    self.postMessage({ id, error: error.message })
  }
}
self.postMessage({ ready: typeof OffscreenCanvas === 'function' })
