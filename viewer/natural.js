// The "natural" look (?style=natural), its pure part: colours, the buildings with what their
// shader needs, and the site raster (where water, buildings and forest lie) the ground, the
// water and the trees are drawn from. Colours are sRGB bytes; the shaders of
// natural-materials.js decode them. Nothing here depends on a browser or on chance: a
// building's tone comes from a hash of its place, counted from the system's origin.
import { ShapeUtils, Vector2 } from './vendor/three/three.module.js'
import { mix32 } from './green.js'
import { polygonsOf } from './mesh.js'

// ------------------------------------------------------------------ colours

// asphalt, lighter as the road is smaller; the ways on foot between paving and earth
export const NATURAL_ROADS = {
  motorway: [84, 87, 93],
  trunk: [87, 90, 95],
  primary: [91, 93, 97],
  secondary: [96, 98, 101],
  tertiary: [102, 103, 105],
  residential: [112, 112, 112],
  unclassified: [112, 112, 112],
  living_street: [124, 122, 119],
  service: [126, 124, 121],
  pedestrian: [156, 152, 144],
  track: [134, 124, 104],
  cycleway: [134, 124, 116],
  footway: [140, 138, 126],
  steps: [142, 139, 131],
  path: [136, 128, 106],
  bridleway: [130, 121, 98],
  unknown: [122, 121, 118]
}
// The roads for cars, which have a pavement beside them.
export const PAVED = new Set(['primary', 'secondary', 'tertiary', 'residential', 'unclassified', 'living_street'])
// Ways through a mountain forest are trodden earth and weathered boards, not paving.
const TRAILS = {
  track: [112, 102, 86],
  cycleway: [114, 105, 90],
  footway: [114, 105, 89],
  steps: [112, 104, 90],
  path: [109, 99, 82],
  bridleway: [108, 97, 80],
  pedestrian: [130, 122, 108]
}
const BOARDS = [106, 96, 82]
export const NATURAL_RAIL = [106, 99, 92]
export const NATURAL_FACE = [132, 129, 122]

// What the shader draws on a surface, in the two low bits of its blue: nothing, the lines of
// a larger road, the rails of a track, or the pavements and yards of a built-up plot. A
// vertex's side of a ribbon is its number's parity. On land use the first two stand for the
// bays of a parking ground and the slabs of a paved place.
export const MARKS = { none: 0, road: 1, rail: 2, plot: 3, bays: 1, slabs: 2 }
const MARKED = new Set(['motorway', 'trunk', 'primary', 'secondary', 'tertiary'])
export const marked = ([r, g, b], mark) => [r, g, (b & 252) | mark]

/** The options of segments.js for the look; `high`: a map of mountains. */
export function ribbonLook (high) {
  return {
    colour: style => style.group === 'rail'
      ? marked(NATURAL_RAIL, MARKS.rail)
      : marked((high && TRAILS[style.name]) || NATURAL_ROADS[style.name] || NATURAL_ROADS.unknown, MARKED.has(style.name) ? MARKS.road : MARKS.none),
    // the ballast of tracks side by side meets; the rails of a track 4 m away stay clear
    half: (style, half) => (style.group === 'rail' ? half + 0.9 : half),
    // the sides of raised tracks are of the ballast's tone, so that a yard reads as one
    body: (colour, style) => (style.group === 'rail' ? marked(NATURAL_RAIL, MARKS.rail) : marked(high && style.light ? BOARDS : colour, MARKS.none))
  }
}

// Land use: the kinds that are built on show pavements and yards, each in its own tone.
const plot = colour => marked(colour, MARKS.plot)
const plain = colour => marked(colour, MARKS.none)
export const NATURAL_LAND = {
  other: plot([146, 144, 138]),
  residential: plot([148, 144, 135]),
  commercial: plot([154, 154, 153]),
  industrial: plot([137, 140, 143]),
  education: plot([156, 149, 128]),
  medical: plot([158, 156, 151]),
  religious: plot([150, 146, 130]),
  cemetery: plain([122, 132, 106]),
  sport: plain([98, 126, 82]),
  playground: plain([172, 157, 126]),
  plaza: marked([164, 157, 146], MARKS.slabs),
  parking: marked([104, 106, 110], MARKS.bays),
  construction: plot([139, 133, 122]),
  garden: plain([96, 116, 72]),
  transport: plot([118, 114, 108]),
  military: plain([136, 142, 112]),
  entertainment: plot([164, 159, 150]),
  agriculture: plain([156, 158, 100]),
  shrub: plain([110, 128, 78]),
  sand: plain([208, 194, 158]),
  wetland: plain([112, 130, 92]),
  rock: plain([132, 129, 124]),
  scree: plain([164, 160, 152]),
  glacier: plain([236, 241, 246])
}

// Walls are light and warm, roofs a clear step darker than walls, streets darker again, so
// that the three stay apart when a block is a few pixels wide.
const TURN = Math.PI / 32

/**
 * The colour of a land use feature, for landUseGeometry: that of its kind, with the way its
 * longest edge runs in the scene, a quarter turn in 16 steps, in the two low bits of the red
 * and the green, so that slabs and parking bays lie along it.
 */
export function landLook (layer, unit) {
  return (name, f) => {
    const [r, g, b] = NATURAL_LAND[name]
    const part = layer.partOffsets[f]
    const ring = []
    for (let v = layer.vertexOffsets[part]; v < layer.vertexOffsets[part + 1]; v++) ring.push({ x: layer.x[v] * unit, y: layer.y[v] * unit })
    const { ux, uy } = alongLongestEdge(ring)
    const turn = ((Math.round(Math.atan2(-uy, ux) / TURN) % 16) + 16) % 16
    return [(r & 252) | (turn & 3), (g & 252) | (turn >> 2), b]
  }
}

const RENDER = [[220, 212, 197], [226, 221, 210], [204, 188, 163], [213, 201, 181], [190, 180, 167], [210, 192, 164], [194, 200, 204], [200, 176, 156]]
const CONCRETE = [[182, 176, 166], [204, 198, 186], [156, 156, 154], [212, 202, 184], [174, 158, 136], [194, 176, 148], [148, 150, 152]]
const BRICK = [[150, 104, 86], [166, 122, 100], [130, 90, 76], [176, 140, 114], [146, 116, 100]]
// blue, silver, green, bronze and dark glass
const GLASS = [[92, 118, 140], [134, 152, 164], [98, 124, 122], [124, 112, 96], [74, 86, 100], [108, 136, 152], [106, 120, 130]]
const METAL = [[186, 190, 190], [168, 178, 184], [196, 190, 176], [156, 170, 176]]
const FLAT_ROOFS = [[128, 130, 130], [106, 112, 118], [140, 139, 135], [156, 155, 150], [98, 104, 112], [132, 126, 117], [118, 118, 116], [116, 121, 114]]
const HOUSE_ROOFS = [[82, 86, 94], [108, 88, 78], [118, 102, 92], [80, 90, 104], [100, 100, 100], [122, 92, 78], [112, 107, 101], [90, 99, 109], [70, 76, 86]]
const METAL_ROOFS = [[146, 152, 154], [126, 136, 142], [150, 145, 134], [112, 128, 136]]
const LODGE = [[110, 98, 85], [132, 121, 105], [96, 86, 77], [140, 132, 119], [120, 110, 97]]
const LODGE_ROOFS = [[78, 66, 61], [66, 70, 70], [60, 71, 65], [74, 69, 65], [83, 70, 63]]
const STONE = [[172, 160, 138], [160, 148, 130], [182, 172, 150]]

// Building types, as the shader knows them
export const TYPES = { house: 0, concrete: 1, brick: 2, glass: 3, hall: 4, ribbon: 5, stone: 6 }

const unitOf = h => (h >>> 0) / 4294967296

/** The hash of a building: from its first point's place from the system's origin, in units. */
export function placeHash (x, y) {
  return mix32((Math.imul(x | 0, 73856093) ^ Math.imul(y | 0, 19349663)) >>> 0)
}

/** A smooth value in [0, 1] over the plane, one step per `size` metres. */
export function patch (x, y, size) {
  const gx = Math.floor(x / size)
  const gy = Math.floor(y / size)
  const s = t => t * t * (3 - 2 * t)
  const fx = s(x / size - gx)
  const fy = s(y / size - gy)
  const at = (i, j) => unitOf(placeHash(gx + i + 7919, gy + j - 104729))
  return (at(0, 0) * (1 - fx) + at(1, 0) * fx) * (1 - fy) + (at(0, 1) * (1 - fx) + at(1, 1) * fx) * fy
}

/**
 * The look of a building from its hash, height and footprint (metres) and `region`, a value
 * in [0, 1] that changes slowly over the city so that neighbours tend to share a material:
 * { type, wall, roof }. With `floors` the height was counted in floors, so there are some: a
 * shaft far taller than wide without them is a pier, a chimney or a mast of plain stone.
 * `high`: in the mountains houses are of dark wood and muted render under dark roofs.
 */
export function buildingLook (hash, height, area, region, floors = false, high = false) {
  const r1 = unitOf(mix32(hash ^ 0x9e3779b9))
  const r2 = unitOf(mix32(hash ^ 0x7f4a7c15))
  const r3 = unitOf(mix32(hash ^ 0x94d049bb))
  let type
  if (!floors && area < 90 && height > 4 * Math.sqrt(area)) type = TYPES.stone
  else if (height >= 60) type = r1 < 0.55 ? TYPES.glass : r1 < 0.8 ? TYPES.ribbon : TYPES.concrete
  else if (height >= 30) type = r1 < 0.24 ? TYPES.glass : r1 < 0.5 ? TYPES.ribbon : r1 < 0.62 + 0.25 * region ? TYPES.brick : TYPES.concrete
  else if (area > 2200 && height < 16) type = r1 < 0.75 ? TYPES.hall : TYPES.concrete
  else if (area < 260 && height < 11) type = TYPES.house
  else type = r1 < 0.04 + 0.36 * region * region ? TYPES.brick : r1 < 0.86 ? TYPES.concrete : TYPES.ribbon
  if (high && type !== TYPES.stone) type = area < 260 ? TYPES.house : TYPES.concrete
  const wallOf = {
    [TYPES.house]: r1 < 0.03 + 0.3 * region * region ? BRICK : RENDER,
    [TYPES.concrete]: r2 < 0.4 ? RENDER : CONCRETE,
    [TYPES.brick]: BRICK,
    [TYPES.glass]: GLASS,
    [TYPES.hall]: r2 < 0.5 ? METAL : CONCRETE,
    [TYPES.ribbon]: CONCRETE,
    [TYPES.stone]: STONE
  }[type]
  const roofOf = { [TYPES.house]: HOUSE_ROOFS, [TYPES.hall]: METAL_ROOFS, [TYPES.stone]: STONE }[type] || FLAT_ROOFS
  const pick = (list, r) => list[Math.min(list.length - 1, Math.floor(r * list.length))]
  // a street's houses are of an age: the district sets how light and how warm they are
  const tone = 0.90 + 0.12 * unitOf(mix32(hash ^ 0x2545f491)) + 0.12 * (region - 0.5)
  const warm = 0.07 * (0.5 - Math.abs(2 * region - 1))
  const toned = c => c.map((v, k) => Math.min(255, Math.round(v * tone * (1 + warm * (1 - k)))))
  return { type, wall: toned(pick(high && type !== TYPES.stone ? LODGE : wallOf, r3)), roof: toned(pick(high && type !== TYPES.stone ? LODGE_ROOFS : roofOf, unitOf(mix32(hash ^ 0x1b873593)))) }
}

// ------------------------------------------------------------------ buildings

/**
 * The buildings of the natural look: { positions, colours (four bytes: the colour, and
 * type + 8 for a roof + 16 · a hash of 0 to 15), facades, index, triangles }. Every wall has
 * four vertices of its own, so that its windows are laid out along it: `facades` holds the
 * wall's length and height in decimetres, each doubled, plus one at the wall's far end and at
 * its top. A roof's vertices hold the place in the rectangle around the building along its
 * longest edge, 0 to 4095, first along the rectangle's longer side, and in the four high bits
 * of each the building's height in metres, up to 255: the low half first.
 */
export function naturalBuildings (layer, features, unit, bases = null, origin = [0, 0], high = false) {
  let corners = 0
  let rings = 0
  for (const f of features) {
    corners += layer.vertexOffsets[layer.partOffsets[f + 1]] - layer.vertexOffsets[layer.partOffsets[f]]
    rings += layer.partOffsets[f + 1] - layer.partOffsets[f]
  }
  const positions = new Float32Array(corners * 5 * 3)
  const colours = new Uint8Array(corners * 5 * 4)
  const facades = new Uint16Array(corners * 5 * 2)
  const index = new Uint32Array((corners * 3 + 2 * rings) * 3)
  let next = 0
  let cursor = 0
  const dm2 = v => 2 * Math.max(0, Math.min(32767, Math.round(v * 10)))
  const vertex = (x, y, z, c, code, a, b) => {
    const i = 3 * next
    const k = 4 * next
    positions[i] = x; positions[i + 1] = y; positions[i + 2] = z
    colours[k] = c[0]; colours[k + 1] = c[1]; colours[k + 2] = c[2]; colours[k + 3] = code
    facades[2 * next] = a; facades[2 * next + 1] = b
    return next++
  }
  for (const f of features) {
    const lift = bases ? bases[f] : 0
    const heightDm = layer.columns.height_dm ? layer.columns.height_dm[f] : 100
    const top = heightDm / 10 + lift
    const bottom = (layer.columns.min_height_dm ? Math.min(layer.columns.min_height_dm[f] / 10, top - lift) : 0) + lift
    const start = layer.vertexOffsets[layer.partOffsets[f]]
    const hash = placeHash(layer.x[start] + origin[0], layer.y[start] + origin[1])
    const polygons = polygonsOf(layer, f)
    let area = 0
    for (const { outer } of polygons) area += Math.abs(ringArea(layer, outer)) * unit * unit
    const region = patch((layer.x[start] + origin[0]) * unit, (layer.y[start] + origin[1]) * unit, 900)
    // a part standing on another (its foot above the ground) is as tall as its top
    const look = buildingLook(hash, heightDm / 10, area, region, layer.columns.height_source?.[f] === 2, high)
    const wallCode = look.type + 16 * (hash >>> 28)
    for (const polygon of polygons) {
      const shape = []
      for (const part of [polygon.outer, ...polygon.holes]) {
        const first = layer.vertexOffsets[part]
        const n = layer.vertexOffsets[part + 1] - first
        const ring = []
        for (let i = 0; i < n; i++) {
          const v = first + i
          const w = first + (i + 1) % n
          const x0 = layer.x[v] * unit; const y0 = layer.y[v] * unit
          const x1 = layer.x[w] * unit; const y1 = layer.y[w] * unit
          const length = Math.hypot(x1 - x0, y1 - y0)
          const l = dm2(length)
          const h = dm2(top - bottom)
          const a = vertex(x0, bottom, -y0, look.wall, wallCode, l, h)
          vertex(x0, top, -y0, look.wall, wallCode, l, h + 1)
          vertex(x1, bottom, -y1, look.wall, wallCode, l + 1, h)
          vertex(x1, top, -y1, look.wall, wallCode, l + 1, h + 1)
          index[cursor++] = a; index[cursor++] = a + 2; index[cursor++] = a + 3
          index[cursor++] = a; index[cursor++] = a + 3; index[cursor++] = a + 1
          ring.push(new Vector2(x0, y0))
        }
        shape.push(ring)
      }
      const box = alongLongestEdge(shape[0])
      const [contour, ...holes] = shape
      const roofBase = next
      const part = (v, of) => Math.max(0, Math.min(4095, Math.round(4095 * v / (of || 1))))
      const metres = Math.max(0, Math.min(255, Math.round(heightDm / 10)))
      const faces = ShapeUtils.triangulateShape(contour, holes)
      for (const ring of shape) {
        for (const p of ring) {
          const s = part(p.x * box.ux + p.y * box.uy - box.s0, box.w)
          const t = part(-p.x * box.uy + p.y * box.ux - box.t0, box.d)
          vertex(p.x, top, -p.y, look.roof, wallCode + 8, (box.w >= box.d ? s : t) + 4096 * (metres & 15), (box.w >= box.d ? t : s) + 4096 * (metres >> 4))
        }
      }
      for (const [a, b, c] of faces) {
        index[cursor++] = roofBase + a; index[cursor++] = roofBase + b; index[cursor++] = roofBase + c
      }
    }
  }
  return {
    positions: positions.subarray(0, 3 * next),
    colours: colours.subarray(0, 4 * next),
    facades: facades.subarray(0, 2 * next),
    index: index.slice(0, cursor),
    triangles: cursor / 3
  }
}

function ringArea (layer, part) {
  const a = layer.vertexOffsets[part]
  const b = layer.vertexOffsets[part + 1]
  let s = 0
  for (let v = a; v < b; v++) {
    const w = v + 1 < b ? v + 1 : a
    s += (layer.x[v] - layer.x[a]) * (layer.y[w] - layer.y[a]) - (layer.x[w] - layer.x[a]) * (layer.y[v] - layer.y[a])
  }
  return s / 2
}

// The rectangle around a ring along its longest edge: the edge's direction, the least
// values along and across it, the sides.
export function alongLongestEdge (ring) {
  let best = -1
  let ux = 1
  let uy = 0
  for (let i = 0; i < ring.length; i++) {
    const p = ring[i]
    const q = ring[(i + 1) % ring.length]
    const d = Math.hypot(q.x - p.x, q.y - p.y)
    if (d > best) { best = d; ux = (q.x - p.x) / (d || 1); uy = (q.y - p.y) / (d || 1) }
  }
  let s0 = Infinity; let s1 = -Infinity; let t0 = Infinity; let t1 = -Infinity
  for (const p of ring) {
    const s = p.x * ux + p.y * uy
    const t = -p.x * uy + p.y * ux
    s0 = Math.min(s0, s); s1 = Math.max(s1, s)
    t0 = Math.min(t0, t); t1 = Math.max(t1, t)
  }
  return { ux, uy, s0, t0, w: s1 - s0, d: t1 - t0 }
}

// ------------------------------------------------------------------ the site raster

/** A raster over an extent [west, south, east, north] in scene metres, row 0 the south. */
export class Raster {
  constructor (extent, cell = 4, cap = 2560) {
    const [west, south, east, north] = extent
    this.cell = Math.max(cell, Math.max(east - west, north - south) / cap)
    this.x0 = west
    this.y0 = south
    this.w = Math.max(1, Math.ceil((east - west) / this.cell - 1e-6))
    this.h = Math.max(1, Math.ceil((north - south) / this.cell - 1e-6))
  }

  plane () { return new Uint8Array(this.w * this.h) }

  /** Fill the cells whose centre lies inside the rings ([[x, y, x, y, …], …], metres) by the
   * even-odd rule. */
  fill (plane, rings, value = 255) {
    let low = Infinity
    let high = -Infinity
    for (const ring of rings) {
      for (let i = 1; i < ring.length; i += 2) {
        if (ring[i] < low) low = ring[i]
        if (ring[i] > high) high = ring[i]
      }
    }
    const { cell, x0, y0, w, h } = this
    const j0 = Math.max(0, Math.ceil((low - y0) / cell - 0.5))
    const j1 = Math.min(h - 1, Math.floor((high - y0) / cell - 0.5))
    const cuts = []
    for (let j = j0; j <= j1; j++) {
      const y = y0 + (j + 0.5) * cell
      cuts.length = 0
      for (const ring of rings) {
        const n = ring.length
        for (let i = 0; i < n; i += 2) {
          const k = i + 2 < n ? i + 2 : 0
          const ya = ring[i + 1]
          const yb = ring[k + 1]
          if ((ya > y) === (yb > y)) continue
          cuts.push(ring[i] + (y - ya) / (yb - ya) * (ring[k] - ring[i]))
        }
      }
      cuts.sort((a, b) => a - b)
      for (let c = 0; c + 1 < cuts.length; c += 2) {
        const i0 = Math.max(0, Math.ceil((cuts[c] - x0) / cell - 0.5))
        const i1 = Math.min(w - 1, Math.ceil((cuts[c + 1] - x0) / cell - 0.5) - 1)
        if (i1 >= i0) plane.fill(value, j * w + i0, j * w + i1 + 1)
      }
    }
  }

  /** Set the cells whose centre lies within `half` metres of a line piece; with `only`, of
   * them those that hold that value. */
  stroke (plane, ax, ay, bx, by, half, value = 0, only = -1) {
    const { cell, x0, y0, w, h } = this
    const i0 = Math.max(0, Math.floor((Math.min(ax, bx) - half - x0) / cell))
    const i1 = Math.min(w - 1, Math.floor((Math.max(ax, bx) + half - x0) / cell))
    const j0 = Math.max(0, Math.floor((Math.min(ay, by) - half - y0) / cell))
    const j1 = Math.min(h - 1, Math.floor((Math.max(ay, by) + half - y0) / cell))
    const dx = bx - ax
    const dy = by - ay
    const l2 = dx * dx + dy * dy
    for (let j = j0; j <= j1; j++) {
      const y = y0 + (j + 0.5) * cell
      for (let i = i0; i <= i1; i++) {
        const x = x0 + (i + 0.5) * cell
        const t = l2 > 0 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l2)) : 0
        const ex = ax + t * dx - x
        const ey = ay + t * dy - y
        if (ex * ex + ey * ey <= half * half && (only < 0 || plane[j * w + i] === only)) plane[j * w + i] = value
      }
    }
  }

  /** Lower the cells within `reach` metres of a road's edge to their distance from it, as
   * WAY codes it; `half` is the road's half width. */
  approach (plane, ax, ay, bx, by, half, reach) {
    const { cell, x0, y0, w, h } = this
    const far = half + reach
    const i0 = Math.max(0, Math.floor((Math.min(ax, bx) - far - x0) / cell))
    const i1 = Math.min(w - 1, Math.floor((Math.max(ax, bx) + far - x0) / cell))
    const j0 = Math.max(0, Math.floor((Math.min(ay, by) - far - y0) / cell))
    const j1 = Math.min(h - 1, Math.floor((Math.max(ay, by) + far - y0) / cell))
    const dx = bx - ax
    const dy = by - ay
    const l2 = dx * dx + dy * dy
    for (let j = j0; j <= j1; j++) {
      const y = y0 + (j + 0.5) * cell
      for (let i = i0; i <= i1; i++) {
        const x = x0 + (i + 0.5) * cell
        const t = l2 > 0 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l2)) : 0
        const v = (Math.hypot(ax + t * dx - x, ay + t * dy - y) - half + WAY.inside) * WAY.scale
        const k = j * w + i
        if (v < plane[k]) plane[k] = Math.max(0, v)
      }
    }
  }

  /** A plane whose empty cells (0) take the value of the nearest cell that has one, up to
   * `reach` metres away: two sweeps that hand on the offset to that cell. */
  spread (plane, reach) {
    const { w, h } = this
    const out = plane.slice()
    const ox = new Int8Array(out.length)
    const oy = new Int8Array(out.length)
    const most = (Math.min(120, reach / this.cell)) ** 2
    const sweep = (from, to, step, around) => {
      for (let j = from[1]; j !== to[1]; j += step) {
        for (let i = from[0]; i !== to[0]; i += step) {
          const k = j * w + i
          if (plane[k]) continue
          let best = out[k] ? ox[k] * ox[k] + oy[k] * oy[k] : most + 1e-6
          for (const [a, b] of around) {
            const u = i + a
            const v = j + b
            if (u < 0 || v < 0 || u >= w || v >= h) continue
            const n = v * w + u
            if (!out[n]) continue
            const x = ox[n] + a
            const y = oy[n] + b
            const d = x * x + y * y
            if (d < best) { best = d; out[k] = out[n]; ox[k] = x; oy[k] = y }
          }
        }
      }
    }
    sweep([0, 0], [w, h], 1, [[-1, 0], [-1, -1], [0, -1], [1, -1]])
    sweep([w - 1, h - 1], [-1, -1], -1, [[1, 0], [1, 1], [0, 1], [-1, 1]])
    return out
  }

  /** The value of the cell holding a point; 0 outside. */
  at (plane, x, y) {
    const i = Math.floor((x - this.x0) / this.cell)
    const j = Math.floor((y - this.y0) / this.cell)
    return i >= 0 && j >= 0 && i < this.w && j < this.h ? plane[j * this.w + i] : 0
  }

  /** A plane blurred by `passes` box means of `metres` to each side; the edge repeats. */
  blur (plane, metres, passes = 2) {
    const r = Math.max(1, Math.round(metres / this.cell))
    let a = plane
    for (let k = 0; k < passes; k++) {
      const b = new Uint8Array(a.length)
      smoothRows(a, b, this.w, this.h, r)
      const c = new Uint8Array(a.length)
      smoothColumns(b, c, this.w, this.h, r)
      a = c
    }
    return a
  }

  /** The means of a plane over squares of `by` cells, as a coarser raster with its plane. */
  shrunk (plane, by) {
    const small = Object.assign(Object.create(Raster.prototype), { cell: this.cell * by, x0: this.x0, y0: this.y0, w: Math.ceil(this.w / by), h: Math.ceil(this.h / by) })
    const sums = new Uint32Array(small.w * small.h)
    const counts = new Uint8Array(sums.length)
    for (let j = 0; j < this.h; j++) {
      const row = Math.floor(j / by) * small.w
      for (let i = 0; i < this.w; i++) {
        const k = row + Math.floor(i / by)
        sums[k] += plane[j * this.w + i]
        counts[k]++
      }
    }
    return [small, Uint8Array.from(sums, (v, k) => Math.round(v / counts[k]))]
  }
}

// The mean of 2 r + 1 cells along every row; the edge repeats.
function smoothRows (from, to, w, h, r) {
  const span = 2 * r + 1
  const inner = w - r - 1 // from r + 1 up to here no cell of the span lies beyond an edge
  for (let base = 0; base < w * h; base += w) {
    const last = base + w - 1
    let sum = 0
    for (let i = -r; i <= r; i++) sum += from[Math.min(last, base + Math.max(0, i))]
    for (let i = 0; i < w; i++) {
      to[base + i] = (sum + r) / span
      sum += i >= r && i < inner
        ? from[base + i + r + 1] - from[base + i - r]
        : from[Math.min(last, base + i + r + 1)] - from[base + Math.max(0, i - r)]
    }
  }
}

// The same along every column, all columns side by side: memory is read in its order.
function smoothColumns (from, to, w, h, r) {
  const span = 2 * r + 1
  const sums = new Int32Array(w)
  const row = j => Math.min(h - 1, Math.max(0, j)) * w
  for (let j = -r; j <= r; j++) {
    const at = row(j)
    for (let i = 0; i < w; i++) sums[i] += from[at + i]
  }
  for (let j = 0; j < h; j++) {
    const base = j * w
    const next = row(j + r + 1)
    const gone = row(j - r)
    for (let i = 0; i < w; i++) {
      to[base + i] = (sums[i] + r) / span
      sums[i] += from[next + i] - from[gone + i]
    }
  }
}

export const YOUNG = 128
/** The side of the squares the trees are planted and chosen by, in metres (natural-trees.js). */
export const CELL_M = 128
/** How a byte holds the distance from a road's edge: (metres + inside) · scale. */
export const WAY = { inside: 4, scale: 16 }

const ringsOf = (layer, f, unit) => {
  const rings = []
  for (let p = layer.partOffsets[f]; p < layer.partOffsets[f + 1]; p++) {
    const ring = []
    for (let v = layer.vertexOffsets[p]; v < layer.vertexOffsets[p + 1]; v++) ring.push(layer.x[v] * unit, layer.y[v] * unit)
    rings.push(ring)
  }
  return rings
}

/**
 * Where things lie, from the drawn layers: { raster, data, lots, crowd, wood, forest }. `crowd` is a
 * coarser raster { w, h, data } of the mean height of the buildings around, streets counted in,
 * a byte per half metre. `data` is one texel
 * per cell of four bytes, each blurred: water (its shore where it falls off), buildings and
 * single trees close by (the ground beside them is darker), how built-up the place is, and
 * water again over a wider way (how open it is). `lots` is two bytes per cell: the distance
 * from the edge of a road with a pavement (WAY), which stays sharp between cells as a
 * distance does, and the tone of the lot, a hash of the nearest building within 40 m, that of
 * bare earth where there is none. `wood` is 255 inside forest, `forest` where a forest tree may stand: inside
 * forest, off roads, water and its banks, buildings and surfaces; and YOUNG beside a narrow
 * way or a stream, where only small ones do, so that crowns leave it in sight. `ribbons`,
 * `roads` (those of them with a pavement) and `waterLines` are pieces [x1, y1, x2, y2, half]
 * in units, `trees` points in metres.
 */
export function siteRaster (extent, unit, { water, buildings, green, surfaces, ribbons = [], roads = [], waterLines = [], trees = [], origin = [0, 0] }, cell = 4) {
  const wet = siteWater(extent, unit, { water, waterLines }, cell)
  const { built, tones, foot, storeys } = siteBuilt(extent, unit, { buildings, origin }, cell)
  const houses = siteHouses(extent, built, cell)
  return joinSite(extent, {
    ...wet,
    ...houses,
    lot: siteLots(extent, tones, cell),
    walls: siteWalls(extent, foot, cell),
    crowd: siteCrowd(storeys),
    way: siteWays(extent, unit, roads, cell),
    ...siteWoods(extent, unit, { green, surfaces, ribbons, waterLines, ...wet, ...houses }, cell)
  }, trees, cell)
}

// The raster in its parts, each worked out by itself, for a worker of its own.
const cover = (raster, layer, unit, plane, keep = null, value = 255) => {
  if (!layer) return plane
  for (let f = 0; f < layer.featureCount; f++) if (!keep || keep(f)) raster.fill(plane, ringsOf(layer, f, unit), typeof value === 'function' ? value(f) : value)
  return plane
}

/** Where water lies, and how far around it its shore reaches, close by and wide. */
export function siteWater (extent, unit, { water, waterLines = [] }, cell = 4) {
  const raster = new Raster(extent, cell)
  const wet = cover(raster, water, unit, raster.plane())
  for (const [x1, y1, x2, y2, half] of waterLines) raster.stroke(wet, x1 * unit, y1 * unit, x2 * unit, y2 * unit, Math.max(half * unit, 0.7 * raster.cell), 255)
  return { wet, shore: raster.blur(wet, 12), open: raster.blur(wet, 48) }
}

/**
 * The buildings on the raster, looked up once for all that is worked out of them: { built (255
 * where one stands), tones (of its lot, 1 to 255), foot (how dark its foot is), storeys (its
 * height, coarser: { cell, x0, y0, w, h, data }) }.
 */
export function siteBuilt (extent, unit, { buildings, origin = [0, 0] }, cell = 4) {
  const raster = new Raster(extent, cell)
  const count = buildings?.featureCount ?? 0
  const which = new Uint32Array(raster.w * raster.h) // the building of every cell, from 1
  for (let f = 0; f < count; f++) raster.fill(which, ringsOf(buildings, f, unit), f + 1)
  const dm = buildings?.columns?.height_dm
  const of = value => {
    const values = new Uint8Array(count + 1)
    for (let f = 0; f < count; f++) values[f + 1] = value(f)
    const plane = raster.plane()
    for (let k = 0; k < plane.length; k++) plane[k] = values[which[k]]
    return plane
  }
  const none = () => 0
  const [coarse, data] = raster.shrunk(of(dm ? f => Math.min(255, dm[f] / 5) : none), 4)
  return {
    built: of(() => 255),
    tones: of(f => {
      const v = buildings.vertexOffsets[buildings.partOffsets[f]]
      return 1 + mix32(placeHash(buildings.x[v] + origin[0], buildings.y[v] + origin[1]) ^ 0x3c6ef372) % 255
    }),
    foot: of(dm ? f => Math.min(255, 0.32 * dm[f]) : none),
    storeys: { ...coarse, data }
  }
}

/** How near a building is and how built up a place, of siteBuilt's `built`. */
export function siteHouses (extent, built, cell = 4) {
  const raster = new Raster(extent, cell)
  return { near: raster.blur(built, 6), town: raster.blur(built, 90) }
}

/** The tone of the lot a place belongs to, of siteBuilt's `tones`. */
export const siteLots = (extent, tones, cell = 4) => new Raster(extent, cell).spread(tones, 40)

/** The shade at the foot of the buildings, of siteBuilt's `foot`: the ground at the foot of a
 * tall one sees less of the sky than beside a low one, and farther out. */
export const siteWalls = (extent, foot, cell = 4) => new Raster(extent, cell).blur(foot, 16)

/** How high the city stands around a place, its streets counted in, of siteBuilt's `storeys`:
 * { w, h, data }. */
export function siteCrowd ({ data, ...grid }) {
  const coarse = Object.assign(Object.create(Raster.prototype), grid)
  return { w: coarse.w, h: coarse.h, data: coarse.blur(data, 16, 3) }
}

/** How far a place lies from the paved roads. */
export function siteWays (extent, unit, roads, cell = 4) {
  const raster = new Raster(extent, cell)
  const way = raster.plane().fill(255)
  for (const [x1, y1, x2, y2, half] of roads) raster.approach(way, x1 * unit, y1 * unit, x2 * unit, y2 * unit, half * unit, 255 / WAY.scale - WAY.inside)
  return way
}

/** The forests, and where trees stand in them: clear of water, houses, roads and pitches. */
export function siteWoods (extent, unit, { green, surfaces, ribbons = [], waterLines = [], wet, shore, near }, cell = 4) {
  const raster = new Raster(extent, cell)
  const wood = cover(raster, green, unit, raster.plane(), f => green.kind[f] === 3)
  const free = cover(raster, surfaces?.layer, unit, wood.slice(), surfaces?.keep, 0)
  const narrow = half => half * unit <= 1.6
  const lines = [...ribbons, ...waterLines]
  for (const [x1, y1, x2, y2, half] of lines) {
    if (narrow(half)) raster.stroke(free, x1 * unit, y1 * unit, x2 * unit, y2 * unit, half * unit + 9, YOUNG, 255)
  }
  for (const [x1, y1, x2, y2, half] of lines) raster.stroke(free, x1 * unit, y1 * unit, x2 * unit, y2 * unit, half * unit + (narrow(half) ? 3.6 : 3))
  // a bank stays open beside a lake or a river, beside a stream (never this wet) it may not
  for (let k = 0; k < free.length; k++) if (wet[k] || shore[k] > 88 || near[k] > 40) free[k] = 0
  return { wood, free }
}

/** The parts put together as `siteRaster` returns them; `trees`: the single ones. */
export function joinSite (extent, { shore, open, near, town, lot, walls, crowd, way, wood, free }, trees = [], cell = 4) {
  const raster = new Raster(extent, cell)
  // the foot of a single tree
  const foot = near.slice()
  for (const [x, y] of trees) {
    const i = Math.floor((x - raster.x0) / raster.cell)
    const j = Math.floor((y - raster.y0) / raster.cell)
    if (i >= 0 && j >= 0 && i < raster.w && j < raster.h) foot[j * raster.w + i] = Math.min(255, foot[j * raster.w + i] + 110)
  }
  const data = new Uint8Array(4 * shore.length)
  const lots = new Uint8Array(2 * way.length)
  for (let k = 0; k < shore.length; k++) {
    data[4 * k] = shore[k]
    data[4 * k + 1] = Math.min(255, 0.72 * foot[k] + walls[k])
    data[4 * k + 2] = town[k]
    data[4 * k + 3] = open[k]
    lots[2 * k] = way[k]
    lots[2 * k + 1] = lot[k] || 150
  }
  return { raster, data, lots, crowd, wood, forest: free }
}

/**
 * The sides of the block of ground the map is cut from: along the borders of the terrain
 * grid, from the surface down to one level below its lowest point; { positions, colours,
 * index, triangles }. Between tiles that are not loaded nothing is closed.
 */
export function naturalEdge ({ nx, ny, x0, y0, step, h }) {
  let low = Infinity
  let high = -Infinity
  for (const v of h) if (Number.isFinite(v)) { low = Math.min(low, v); high = Math.max(high, v) }
  const foot = low - Math.max(10, 0.016 * (high - low))
  const border = []
  for (let i = 0; i < nx; i++) border.push([i, 0])
  for (let j = 1; j < ny; j++) border.push([nx - 1, j])
  for (let i = nx - 2; i >= 0; i--) border.push([i, ny - 1])
  for (let j = ny - 2; j >= 0; j--) border.push([0, j])
  const positions = new Float32Array(border.length * 6)
  const index = []
  border.forEach(([i, j], k) => {
    const x = x0 + i * step
    const z = -(y0 + j * step)
    const v = h[j * nx + i]
    positions.set([x, Number.isFinite(v) ? v : foot, z, x, foot, z], 6 * k)
    if (k) index.push(2 * k - 2, 2 * k - 1, 2 * k, 2 * k - 1, 2 * k + 1, 2 * k)
  })
  return { positions, colours: new Uint8Array(positions.length).fill(128), index: new Uint32Array(index), triangles: index.length / 3 }
}
