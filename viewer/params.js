// The viewer's addressable state, parsed from the page address. No browser API is used,
// so the same code is tested under Node.
//
//   ?file=/data/baked/tokyo.city.parquet   the city file
//   ?view=palace-moats                     a named view of the area (viewer/views.json)
//   ?cam=lon,lat,distance,heading,tilt     an explicit camera: target, metres, degrees
//   ?layers=buildings                      layers to draw (default: all)
//   ?colour=height-source                  colour buildings by the source of their height
//   ?hide=footway,path                     road and rail classes (or road, rail) not to draw
//   ?tunnels=1                             tunnels drawn as translucent ribbons on the map
//   ?indoor=1                              indoor and covered stretches drawn
//   ?still=1                               screenshots: no changing counters on screen, the
//                                          credit strip shown without its button

export class ParamError extends Error {}

export const COLOURS = ['default', 'height-source']

/** Whether a layer is drawn under `?layers=` (null: every layer); `water` names both water
 * layers and `green` the green areas. */
export function layerDrawn (wanted, name) {
  if (!wanted) return true
  return wanted.includes(name) || (name.startsWith('water') && wanted.includes('water')) || (name === 'green_areas' && wanted.includes('green'))
}

export function parseCamera (text) {
  const parts = text.split(',').map(s => s.trim())
  if (parts.length !== 5 || parts.some(p => p === '' || !Number.isFinite(Number(p)))) {
    throw new ParamError(`cam needs five numbers: lon,lat,distance,heading,tilt (got "${text}")`)
  }
  const [lon, lat, distance, heading, tilt] = parts.map(Number)
  if (distance <= 0) throw new ParamError('cam distance must be above 0')
  if (tilt < 0 || tilt > 89) throw new ParamError('cam tilt must lie between 0 and 89 degrees')
  return { lon, lat, distance, heading, tilt }
}

export function parseParams (search) {
  const params = new URLSearchParams(search)
  const result = {
    file: params.get('file') || null,
    view: params.get('view') || null,
    cam: null,
    layers: null,
    colour: 'default',
    hide: [],
    tunnels: params.get('tunnels') === '1',
    indoor: params.get('indoor') === '1',
    still: params.get('still') === '1'
  }
  const cam = params.get('cam')
  if (cam) result.cam = parseCamera(cam)
  const layers = params.get('layers')
  if (layers !== null) result.layers = layers.split(',').map(s => s.trim()).filter(Boolean)
  const hide = params.get('hide')
  if (hide !== null) result.hide = hide.split(',').map(s => s.trim()).filter(Boolean)
  const colour = params.get('colour')
  if (colour !== null) {
    if (!COLOURS.includes(colour)) throw new ParamError(`colour must be one of ${COLOURS.join(', ')} (got "${colour}")`)
    result.colour = colour
  }
  if (result.view && result.cam) throw new ParamError('give view or cam, not both')
  return result
}

// The named view of an area, or an error naming the views that exist.
export function findView (views, area, name) {
  const entry = views[area]
  if (!entry) throw new ParamError(`no views for area "${area}"`)
  const view = entry.views[name]
  if (!view) throw new ParamError(`view "${name}" not found; views of ${area}: ${Object.keys(entry.views).join(', ')}`)
  return view
}

// Camera position and target in the viewer's metres (x east, y up, z south) from a target
// in degrees, a distance, a heading (the direction the camera looks, degrees clockwise
// from north) and a tilt (degrees from straight down).
export function cameraPose (cam, origin, mPerDegree) {
  const tx = (cam.lon - origin[0]) * mPerDegree[0]
  const ty = (cam.lat - origin[1]) * mPerDegree[1]
  const heading = cam.heading * Math.PI / 180
  const tilt = cam.tilt * Math.PI / 180
  const ground = cam.distance * Math.sin(tilt)
  const height = cam.distance * Math.cos(tilt)
  const east = tx - Math.sin(heading) * ground
  const north = ty - Math.cos(heading) * ground
  return { target: [tx, 0, -ty], position: [east, height, -north] }
}
