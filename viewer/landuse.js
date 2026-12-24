// Land use as flat surfaces with their holes open, one colour per kind, in two groups:
// the base kinds lie under park, grass and forest; the surface kinds (sport, playground,
// plaza, parking) over them. Within a group a higher kind code is drawn later. Residential,
// commercial and industrial share one colour; rock is grey, scree a lighter grey, glacier
// white. Pure functions over the reader's arrays, so
// they are tested under Node.

import { waterAreaGeometry } from './water.js'
import { polygonClearance } from './green.js'
import { LAND_USE_KINDS } from './reader.js'

const BUILT = [222, 217, 208]
// Colours per kind: starting values, judged from pictures
export const LAND_USE_COLOURS = {
  other: [228, 224, 216],
  residential: BUILT,
  commercial: BUILT,
  industrial: BUILT,
  education: [240, 228, 196],
  medical: [242, 216, 214],
  religious: [226, 216, 232],
  cemetery: [176, 196, 184],
  sport: [150, 200, 160],
  playground: [240, 206, 150],
  plaza: [218, 214, 224],
  parking: [200, 200, 208],
  construction: [218, 206, 182],
  garden: [204, 226, 184],
  transport: [214, 210, 218],
  military: [224, 204, 196],
  entertainment: [238, 214, 228],
  agriculture: [234, 232, 194],
  shrub: [194, 214, 170],
  sand: [238, 228, 194],
  wetland: [184, 212, 206],
  rock: [170, 168, 164],
  scree: [202, 200, 196],
  glacier: [250, 252, 255]
}
export const SURFACE_KINDS = new Set(['sport', 'playground', 'plaza', 'parking'])

const kindName = (layer, f) => LAND_USE_KINDS[layer.kind[f]] || 'other'

/** Whether feature f is of a surface kind (drawn over the green, no trees on it). */
export function isSurface (layer, f) {
  return SURFACE_KINDS.has(kindName(layer, f))
}

/** The features of one group (surface or base) in drawing order: by kind code, then index. */
export function groupFeatures (layer, features, surface) {
  return features
    .filter(f => isSurface(layer, f) === surface)
    .sort((a, b) => layer.kind[a] - layer.kind[b] || a - b)
}

/** Flat triangles of one group: { positions, colours, index, triangles }; `colourOf` gives a
 * feature's colour by the name of its kind. */
export function landUseGeometry (layer, features, unit, surface, colourOf = name => LAND_USE_COLOURS[name]) {
  const chosen = groupFeatures(layer, features, surface)
  return waterAreaGeometry(layer, chosen, unit, f => colourOf(kindName(layer, f), f))
}

/** A test for tree positions (in units): true inside a feature of a surface kind. */
export const surfaceClearance = layer => polygonClearance(layer, surfacesOf(layer))

/** The features of a surface kind, on which no tree stands. */
export function surfacesOf (layer) {
  const surfaces = []
  for (let f = 0; f < layer.featureCount; f++) if (isSurface(layer, f)) surfaces.push(f)
  return surfaces
}
