// The large structures of the infrastructure layer, and nothing else: areas of the types
// bridge, pier and quay and of the class platform as flat polygons on the plane; lines of the
// types power and aerialway as thin ribbons raised above the ground; points of the classes
// power_tower and pylon and of the type tower as thin square columns. Everything else the layer
// holds (benches, lamps, bollards, hydrants, ...) is read and counted and draws nothing: the
// viewer is an example, the file is the product. Pure functions over the reader's arrays, so
// they are tested under Node.

import { lineRibbon, newBuffer, pack } from './segments.js'
import { waterAreaGeometry } from './water.js'
import { INFRASTRUCTURE_CLASSES } from './reader.js'

// Part roles of the layer
const ROLE_OUTER = 0
const ROLE_LINE = 2
const ROLE_POINT = 3

// Colours: starting values, judged from pictures
export const AREA_COLOURS = {
  bridge: [188, 184, 174],
  pier: [176, 168, 154],
  quay: [182, 176, 164],
  platform: [206, 202, 192]
}
export const LINE_COLOURS = { power: [58, 58, 66], aerialway: [92, 90, 96] }
export const TOWER_COLOUR = [118, 118, 126]
// Heights above the ground and widths in metres: starting values, not measured. A line hangs at
// the height of its type; a tower is as high as the data states, else as its class.
export const LINE_HEIGHT_M = { power: 18, aerialway: 10 }
export const LINE_WIDTH_M = { power: 0.6, aerialway: 0.5 }
export const TOWER_HEIGHT_M = { power_tower: 30, pylon: 20, tower: 25 }
export const TOWER_WIDTH_M = 1.6

/** [type, class] of feature f, as the file's class table gives them; [other, other] for a code
 * past the table. */
export function classOf (layer, f) {
  return INFRASTRUCTURE_CLASSES[layer.kind[f]] || ['other', 'other']
}

/** What the viewer draws of feature f: 'area', 'line', 'tower' or null (read, not drawn). */
export function drawnAs (layer, f) {
  const [type, cls] = classOf(layer, f)
  const role = layer.roles[layer.partOffsets[f]]
  if (role === ROLE_OUTER) return type === 'bridge' || type === 'pier' || type === 'quay' || cls === 'platform' ? 'area' : null
  if (role === ROLE_LINE) return type === 'power' || type === 'aerialway' ? 'line' : null
  if (role === ROLE_POINT) return cls === 'power_tower' || cls === 'pylon' || type === 'tower' ? 'tower' : null
  return null
}

const areaColour = (layer, f) => {
  const [type, cls] = classOf(layer, f)
  return AREA_COLOURS[cls === 'platform' ? 'platform' : type]
}

const towerHeight = (layer, f) => {
  const stated = layer.columns.height_dm ? layer.columns.height_dm[f] / 10 : 0
  if (stated > 0) return stated
  const [type, cls] = classOf(layer, f)
  return TOWER_HEIGHT_M[cls] ?? TOWER_HEIGHT_M[type]
}

function push (buffer, x, y, z, colour) {
  buffer.positions.push(x, y, z)
  buffer.colours.push(colour[0], colour[1], colour[2])
  return buffer.next++
}

/** A square column standing on the ground at (x, y) metres, `width` wide and `height` high:
 * four sides and a top. */
function column (buffer, x, y, width, height, colour) {
  const h = width / 2
  const corners = [[x - h, y - h], [x + h, y - h], [x + h, y + h], [x - h, y + h]]
  const base = buffer.next
  for (const [cx, cy] of corners) {
    push(buffer, cx, 0, -cy, colour)
    push(buffer, cx, height, -cy, colour)
  }
  for (let i = 0; i < 4; i++) {
    const a = base + 2 * i
    const b = base + 2 * ((i + 1) % 4)
    buffer.index.push(a, a + 1, b, a + 1, b + 1, b)
  }
  const top = buffer.next
  for (const [cx, cy] of corners) push(buffer, cx, height, -cy, colour)
  buffer.index.push(top, top + 1, top + 2, top, top + 2, top + 3)
}

/**
 * The drawn structures of the layer: { flat, lines, towers, counts }. `flat` is the areas
 * as flat triangles at height 0 (cut to the ground by the caller), `lines` and `towers` stand
 * at their heights above 0 (lifted onto the ground by the caller). `counts` has `read` (every
 * feature of the layer), `areas`, `lines`, `towers` (drawn) and `not_drawn`.
 */
export function infrastructureGeometry (layer, unit) {
  const areas = []
  const lineBuffer = newBuffer()
  const towerBuffer = newBuffer()
  const counts = { read: layer.featureCount, areas: 0, lines: 0, towers: 0, not_drawn: 0 }
  for (let f = 0; f < layer.featureCount; f++) {
    const how = drawnAs(layer, f)
    if (how === 'area') {
      areas.push(f)
      counts.areas++
    } else if (how === 'line') {
      const type = classOf(layer, f)[0]
      for (let p = layer.partOffsets[f]; p < layer.partOffsets[f + 1]; p++) {
        const xs = []
        const ys = []
        for (let v = layer.vertexOffsets[p]; v < layer.vertexOffsets[p + 1]; v++) {
          const x = layer.x[v] * unit
          const y = layer.y[v] * unit
          if (xs.length && x === xs[xs.length - 1] && y === ys[ys.length - 1]) continue
          xs.push(x)
          ys.push(y)
        }
        if (xs.length >= 2) lineRibbon(lineBuffer, xs, ys, LINE_WIDTH_M[type] / 2, LINE_HEIGHT_M[type], LINE_COLOURS[type])
      }
      counts.lines++
    } else if (how === 'tower') {
      const v = layer.vertexOffsets[layer.partOffsets[f]]
      column(towerBuffer, layer.x[v] * unit, layer.y[v] * unit, TOWER_WIDTH_M, towerHeight(layer, f), TOWER_COLOUR)
      counts.towers++
    } else {
      counts.not_drawn++
    }
  }
  return {
    flat: waterAreaGeometry(layer, areas, unit, f => areaColour(layer, f)),
    lines: pack(lineBuffer),
    towers: pack(towerBuffer),
    counts
  }
}
