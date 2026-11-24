// Road and rail ribbons from the segment layer: a strip along each line, as wide as its
// width span or its class's width, with mitred joins, every vertex at the height the file
// gives it (`zs`, decimetres; none means on the ground). Bridge stretches are tinted; a
// tunnel stretch is left out; a stretch below the ground outside a tunnel lies flat on it.
// Pure functions over the reader's arrays, so they are tested under Node.

import { ROAD_CLASSES, RAIL_CLASSES, SPAN_FIELDS } from './reader.js'

export const MITER_LIMIT = 2.5
const BRIDGE = 1
const TUNNEL = 2
const ORDER = 3
const WIDTH = 4

// Width in metres, colour and drawing rank (minor first) per class: starting values
const ROAD_STYLE = {
  motorway: [20, [226, 122, 82], 16],
  trunk: [16, [236, 152, 90], 15],
  primary: [14, [246, 200, 110], 14],
  secondary: [12, [250, 226, 150], 13],
  tertiary: [10, [255, 255, 255], 12],
  residential: [7, [255, 255, 255], 11],
  unclassified: [7, [255, 255, 255], 11],
  living_street: [6, [250, 250, 245], 10],
  service: [5, [246, 246, 240], 9],
  pedestrian: [4, [228, 226, 236], 8],
  track: [3, [196, 170, 120], 5],
  cycleway: [2, [150, 170, 220], 6],
  footway: [2, [210, 160, 150], 7],
  steps: [2, [200, 130, 120], 7],
  path: [1.5, [180, 140, 100], 4],
  bridleway: [1.5, [160, 140, 90], 4],
  unknown: [5, [235, 235, 230], 3]
}
const RAIL_STYLE = {
  standard_gauge: [4, [90, 90, 100], 17],
  narrow_gauge: [3, [90, 90, 100], 17],
  subway: [4, [110, 90, 140], 17],
  light_rail: [3.5, [100, 100, 130], 17],
  monorail: [3, [100, 110, 140], 17],
  tram: [3, [120, 110, 130], 17],
  funicular: [3, [110, 100, 100], 17],
  unknown: [3, [110, 110, 110], 17]
}

/** The style of a segment: { name, group, width, colour, rank }. */
export function segmentStyle (kind, classCode) {
  const rail = kind === 2
  const table = rail ? RAIL_CLASSES : ROAD_CLASSES
  const name = table[classCode] || 'unknown'
  const [width, colour, rank] = (rail ? RAIL_STYLE : ROAD_STYLE)[name] || (rail ? RAIL_STYLE.unknown : ROAD_STYLE.unknown)
  return { name, group: rail ? 'rail' : 'road', width, colour, rank }
}

export function bridgeTint (colour) {
  return [Math.round(colour[0] * 0.75 + 200 * 0.25), Math.round(colour[1] * 0.75 + 120 * 0.25), Math.round(colour[2] * 0.75 + 60 * 0.25)]
}

function spansOf (layer, f) {
  const list = layer.columns.spans ? layer.columns.spans[f] : []
  const out = []
  for (let i = 0; i + SPAN_FIELDS <= list.length; i += SPAN_FIELDS) out.push({ kind: list[i], value: list[i + 1], first: list[i + 2], last: list[i + 3] })
  return out
}

/**
 * Per edge of a feature (edge e runs from vertex e to e + 1, counted over the feature's
 * vertices): tunnel, bridge, order and width in metres (0 when the class width applies).
 */
export function edgeStates (layer, f) {
  const n = layer.vertexOffsets[layer.partOffsets[f + 1]] - layer.vertexOffsets[layer.partOffsets[f]]
  const edges = Array.from({ length: Math.max(n - 1, 0) }, () => ({ tunnel: false, bridge: false, order: 0, width: 0 }))
  for (const span of spansOf(layer, f)) {
    for (let e = span.first; e < span.last && e < edges.length; e++) {
      if (span.kind === TUNNEL) edges[e].tunnel = true
      else if (span.kind === BRIDGE) edges[e].bridge = true
      else if (span.kind === ORDER) edges[e].order = Math.max(edges[e].order, span.value)
      else if (span.kind === WIDTH) edges[e].width = span.value / 10
    }
  }
  return edges
}

/** The height in metres of every vertex of a feature, over all its parts. */
export function vertexHeights (layer, f) {
  const n = layer.vertexOffsets[layer.partOffsets[f + 1]] - layer.vertexOffsets[layer.partOffsets[f]]
  const zs = layer.columns.zs ? layer.columns.zs[f] : null
  if (!zs || zs.length !== n) return new Array(n).fill(0)
  return zs.map(v => Number(v) / 10)
}

// Unit miter direction and scale at each vertex of one part (x, y in metres, y north).
function miters (xs, ys) {
  const n = xs.length
  const dir = []
  for (let i = 0; i < n - 1; i++) {
    const dx = xs[i + 1] - xs[i]
    const dy = ys[i + 1] - ys[i]
    const len = Math.hypot(dx, dy)
    dir.push(len > 0 ? [dx / len, dy / len] : null)
  }
  // an edge of no length takes the direction of its neighbour
  for (let i = 0; i < dir.length; i++) if (!dir[i]) dir[i] = dir[i - 1] || dir.find(d => d) || [1, 0]
  const out = []
  for (let i = 0; i < n; i++) {
    const a = dir[Math.max(i - 1, 0)]
    const b = dir[Math.min(i, n - 2)]
    let mx = -(a[1] + b[1])
    let my = a[0] + b[0]
    let len = Math.hypot(mx, my)
    if (len < 1e-9) { mx = -a[1]; my = a[0]; len = 1 }
    mx /= len
    my /= len
    // the miter's length over the half width: 1 / cos of half the turn, limited
    const cos = mx * -a[1] + my * a[0]
    out.push({ x: mx, y: my, scale: Math.min(1 / Math.max(cos, 1e-6), MITER_LIMIT) })
  }
  return out
}

export function newBuffer () {
  return { positions: [], colours: [], index: [], next: 0 }
}

/** A flat ribbon along one line (x, y in metres, y north) at a height, into a buffer. */
export function lineRibbon (buffer, xs, ys, half, height, colour) {
  const m = miters(xs, ys)
  const points = xs.map((x, i) => ({ x, z: -ys[i], y: height, ox: m[i].x * half * m[i].scale, oz: -m[i].y * half * m[i].scale }))
  strip(buffer, points, colour)
}

function strip (buffer, points, colour) {
  // points: [{ x, z, y, ox, oz }] centre and offset to the left edge; two vertices each
  const base = buffer.next
  for (const p of points) {
    buffer.positions.push(p.x + p.ox, p.y, p.z + p.oz, p.x - p.ox, p.y, p.z - p.oz)
    buffer.colours.push(...colour, ...colour)
    buffer.next += 2
  }
  for (let i = 0; i < points.length - 1; i++) {
    const l0 = base + 2 * i
    const r0 = l0 + 1
    const l1 = l0 + 2
    const r1 = l0 + 3
    buffer.index.push(l0, r0, l1, r0, r1, l1)
  }
}

/**
 * Ribbons of the given features. `hidden` is a set of class names (or road, rail) not to
 * draw. Returns { byClass: Map name -> { rank, group, ground, raised }, counts }, where
 * ground holds the stretches lying flat on the ground and raised those with any vertex
 * above it (bridge decks and the ramps onto them), each as { positions: Float32Array,
 * colours: Uint8Array, index: Uint32Array, triangles }.
 */
export function segmentGeometry (layer, features, unit, hidden = new Set()) {
  const groups = new Map()
  const counts = { stretches: 0, raised: 0, tunnels: 0, hidden: 0 }
  for (const f of features) {
    const kind = layer.kind[f]
    const style = segmentStyle(kind, layer.columns.class ? layer.columns.class[f] : 0)
    if (hidden.has(style.name) || hidden.has(style.group)) { counts.hidden++; continue }
    if (!groups.has(style.name)) groups.set(style.name, { rank: style.rank, group: style.group, ground: newBuffer(), raised: newBuffer() })
    const target = groups.get(style.name)
    const edges = edgeStates(layer, f)
    const heights = vertexHeights(layer, f)
    const v0 = layer.vertexOffsets[layer.partOffsets[f]]
    for (let p = layer.partOffsets[f]; p < layer.partOffsets[f + 1]; p++) {
      const a = layer.vertexOffsets[p] - v0
      const b = layer.vertexOffsets[p + 1] - v0 // one past the part's last vertex
      const xs = []
      const ys = []
      const h = []
      for (let v = a; v < b; v++) {
        xs.push(layer.x[v0 + v] * unit)
        ys.push(layer.y[v0 + v] * unit)
        h.push(Math.max(heights[v], 0)) // below the ground outside a tunnel: flat on it
      }
      const m = miters(xs, ys)
      const raised = e => h[e - a] > 0 || h[e - a + 1] > 0
      const same = (e, s, up) => edges[e].tunnel === s.tunnel && edges[e].width === s.width && edges[e].bridge === s.bridge && raised(e) === up
      let e = a
      while (e < b - 1) {
        const s = edges[e]
        const up = raised(e)
        let last = e
        while (last + 1 < b - 1 && same(last + 1, s, up)) last++
        // edges e..last, vertices e..last+1
        if (s.tunnel) {
          counts.tunnels++
        } else {
          counts.stretches++
          const half = (s.width > 0 ? s.width : style.width) / 2
          const points = []
          for (let v = e; v <= last + 1; v++) {
            const i = v - a
            points.push({ x: xs[i], z: -ys[i], y: h[i], ox: m[i].x * half * m[i].scale, oz: -m[i].y * half * m[i].scale })
          }
          if (up) {
            counts.raised++
            strip(target.raised, points, s.bridge ? bridgeTint(style.colour) : style.colour)
          } else {
            strip(target.ground, points, style.colour)
          }
        }
        e = last + 1
      }
    }
  }
  const byClass = new Map()
  for (const [name, g] of groups) {
    byClass.set(name, { rank: g.rank, group: g.group, ground: pack(g.ground), raised: pack(g.raised) })
  }
  return { byClass, counts }
}

export function pack (buffer) {
  return {
    positions: new Float32Array(buffer.positions),
    colours: new Uint8Array(buffer.colours),
    index: new Uint32Array(buffer.index),
    triangles: buffer.index.length / 3
  }
}

/**
 * The centre lines of the drawn ribbons, edge by edge, as [x1, y1, x2, y2, halfWidth] in
 * file units: tunnel edges and hidden classes left out. Used to keep trees off roads.
 */
export function ribbonPieces (layer, features, unit, hidden = new Set()) {
  const out = []
  for (const f of features) {
    const style = segmentStyle(layer.kind[f], layer.columns.class ? layer.columns.class[f] : 0)
    if (hidden.has(style.name) || hidden.has(style.group)) continue
    const edges = edgeStates(layer, f)
    const v0 = layer.vertexOffsets[layer.partOffsets[f]]
    for (let p = layer.partOffsets[f]; p < layer.partOffsets[f + 1]; p++) {
      for (let v = layer.vertexOffsets[p]; v < layer.vertexOffsets[p + 1] - 1; v++) {
        const s = edges[v - v0]
        if (s.tunnel) continue
        const half = (s.width > 0 ? s.width : style.width) / 2 / unit
        out.push([layer.x[v], layer.y[v], layer.x[v + 1], layer.y[v + 1], half])
      }
    }
  }
  return out
}
