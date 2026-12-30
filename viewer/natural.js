// The "natural" look (?style=natural), its pure part: colours, the buildings with what their
// shader needs, and the site raster (where water, buildings and forest lie) the ground, the
// water and the trees are drawn from. Colours are sRGB bytes; the shaders of
// natural-materials.js decode them. Nothing here depends on a browser or on chance: a
// building's tone comes from a hash of its place, counted from the system's origin.
import { free as giveBack } from './free.js'
import { mix32 } from './green.js'
import { landKind, paintsOf } from './paints.js'
import { FACTS } from './blocks.js'
import { alongLongestEdge } from './mesh.js'
import { Squares, eachEdge, edgeReach } from './raster.js'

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
// a larger road, the rails of a track, the treads of stairs, or the pavements and yards of a built-up plot. A
// vertex's side of a ribbon is its number's parity. On land use the first two stand for the
// bays of a parking ground and the slabs of a paved place.
export const MARKS = { none: 0, road: 1, rail: 2, stairs: 3, plot: 3, bays: 1, slabs: 2 }
const MARKED = new Set(['motorway', 'trunk', 'primary', 'secondary', 'tertiary'])
export const marked = ([r, g, b], mark) => [r, g, (b & 252) | mark]
// A road's colour, whose lowest bit of green says that it runs in one direction: between its lanes are dashes alone.
const oneWay = ([r, g, b], is) => [r, (g & 254) | (is ? 1 : 0), b]
/** Whether the lane lines of a road are painted. */
export const hasLanes = ({ name, group }) => group === 'road' && MARKED.has(name)

/** The options of segments.js for the look; `high`: a map of mountains. */
export function ribbonLook (high) {
  return {
    colour: (style, oneway) => style.group === 'rail'
      ? marked(NATURAL_RAIL, MARKS.rail)
      : hasLanes(style)
        ? oneWay(marked(NATURAL_ROADS[style.name], MARKS.road), oneway)
        : marked((high && TRAILS[style.name]) || NATURAL_ROADS[style.name] || NATURAL_ROADS.unknown, style.name === 'steps' ? MARKS.stairs : MARKS.none),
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
 * What stands in place of the colour of a land use feature, for landUseGeometry: its kind, and
 * the way its longest edge runs in the scene, a quarter turn in 16 steps, so that slabs and
 * parking bays lie along it. The shader puts the turn in the two low bits of the red and the green.
 */
export function landTurn (layer, unit) {
  return (name, f) => {
    const [kind] = landKind(name)
    const part = layer.partOffsets[f]
    const ring = []
    for (let v = layer.vertexOffsets[part]; v < layer.vertexOffsets[part + 1]; v++) ring.push({ x: layer.x[v] * unit, y: layer.y[v] * unit })
    const { ux, uy } = alongLongestEdge(ring)
    const turn = ((Math.round(Math.atan2(-uy, ux) / TURN) % 16) + 16) % 16
    return [kind, 0, turn]
  }
}

/** The look's table of colours (paints.js); `high`: a map of mountains. Water, green and the
 * ground are drawn without it. */
export function naturalPaints (high) {
  const { colour, body } = ribbonLook(high)
  return paintsOf(({ name, colour: plain, land, style, part, oneway }) => {
    if (part?.group) return body(plain, part)
    if (style) return colour(style, oneway)
    if (land) return NATURAL_LAND[land].map((c, k) => (k < 2 ? c & 252 : c))
    return name === 'face' ? NATURAL_FACE : plain
  })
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

/** Clearings of a wood: so far from one to the next, and how a place must lie to be in one. A tree asks here, and the ground
 * by the same rule in its shader (`GLADES`). */
const GLADE_M = 105
const [GLADE_OPEN, GLADE_RAGGED] = [0.86, 0.20]
export const gladeAt = (x, y) => patch(x, y, GLADE_M) + GLADE_RAGGED * (patch(x + 40, y - 70, 23) - 0.5) - GLADE_OPEN
export const GLADES = `
uniform ivec4 uGlade; // the cells of the scene's origin, of both sizes
uniform vec4 uGladeRest; // and how far into them it lies
uint mixed(uint h) { h ^= h >> 16; h *= 0x85ebca6bu; h ^= h >> 13; h *= 0xc2b2ae35u; return h ^ h >> 16; }
float cellAt(ivec2 c) { return float(mixed(uint(c.x) * 73856093u ^ uint(c.y) * 19349663u) >> 8) / 16777216.; }
float patchAt(vec2 q, ivec2 from) {
  ivec2 c = ivec2(floor(q)) + from + ivec2(7919, -104729);
  vec2 f = fract(q);
  f = f * f * (3. - 2. * f);
  return mix(mix(cellAt(c), cellAt(c + ivec2(1, 0)), f.x), mix(cellAt(c + ivec2(0, 1)), cellAt(c + 1), f.x), f.y);
}
float gladeAt(vec2 at) {
  return patchAt((at + uGladeRest.xy) / ${GLADE_M.toFixed(1)}, uGlade.xy) + ${GLADE_RAGGED.toFixed(3)} * (patchAt((at + uGladeRest.zw) / 23., uGlade.zw) - .5) - ${GLADE_OPEN.toFixed(3)};
}
`
/** The uniforms of `GLADES` for an origin (metres). */
export function gladeUniforms ([x, y]) {
  const parts = [[x, GLADE_M], [y, GLADE_M], [x + 40, 23], [y - 70, 23]].map(([v, size]) => [Math.floor(v / size), v - Math.floor(v / size) * size])
  return { cells: parts.map(part => part[0]), rest: parts.map(part => part[1]) }
}

const rise = (a, b, v) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t) }
/**
 * Where loose rock lies: { pixels, w, h }, a number a node of the ground, 0 none to 255. It falls from what is too steep to hold it,
 * goes down by the steepest ways, gathers in gullies, and comes to rest where the slope is no steeper than it lies: so a
 * face has its fans at its foot. `climb`: how much higher than the rule's the trees reach here; below them most of it is overgrown.
 */
export function loosePixels ({ nx, ny, step, h }, climb = 0) {
  const count = nx * ny
  let [low, high] = [Infinity, -Infinity]
  for (let k = 0; k < count; k++) { if (h[k] < low) low = h[k]; if (h[k] > high) high = h[k] }
  // from the highest to the lowest: sorted by half metres
  const bins = Math.floor((high - low) * 2) + 2
  const starts = new Uint32Array(bins + 1)
  const bin = k => bins - 1 - Math.floor((h[k] - low) * 2)
  for (let k = 0; k < count; k++) starts[bin(k) + 1]++
  for (let b = 0; b < bins; b++) starts[b + 1] += starts[b]
  const order = new Uint32Array(count)
  for (let k = 0; k < count; k++) order[starts[bin(k)]++] = k
  const load = new Float32Array(count)
  const pixels = new Uint8Array(count)
  const near = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]]
  const share = new Float64Array(8)
  for (const k of order) {
    const [i, j] = [k % nx, Math.floor(k / nx)]
    const at = (a, b) => h[Math.max(0, Math.min(ny - 1, b)) * nx + Math.max(0, Math.min(nx - 1, a))]
    const steep = Math.hypot(at(i + 1, j) - at(i - 1, j), at(i, j + 1) - at(i, j - 1)) / (2 * step)
    const all = load[k] + rise(0.95, 1.5, steep)
    if (all < 1e-3) continue
    const lies = rise(0.34, 0.56, steep) * (1 - rise(0.98, 1.3, steep))
    const bare = 0.05 + 0.50 * rise(1750, 2350, h[k] - climb)
    pixels[k] = Math.round(255 * (1 - Math.exp(-all * lies * bare)))
    const goes = all * 0.965 * rise(0.18, 0.60, steep)
    if (goes < 1e-3) continue
    let sum = 0
    near.forEach(([di, dj], n) => {
      const inside = i + di >= 0 && j + dj >= 0 && i + di < nx && j + dj < ny
      const drop = inside ? (h[k] - h[k + dj * nx + di]) / Math.hypot(di, dj) : 0
      sum += share[n] = drop > 0 ? drop ** 1.8 : 0
    })
    if (sum) near.forEach(([di, dj], n) => { if (share[n]) load[k + dj * nx + di] += goes * share[n] / sum })
  }
  return { pixels, w: nx, h: ny }
}

/**
 * How the houses of the natural look are painted (blocks.js `paintHouses`), by the hash of a house,
 * its height and footprint and by a value that changes slowly over the city, so that neighbours
 * tend to share a material. The byte of a colour is type + 8 for a roof + 16 · a hash of 0 to 15.
 * Where a height was not counted in floors, a shaft far taller than wide is a pier, a chimney or a
 * mast of plain stone. `high`: in the mountains houses are of dark wood and muted render under
 * dark roofs.
 */
export function naturalHouses (high, unit) {
  const lists = [RENDER, CONCRETE, BRICK, GLASS, METAL, STONE, FLAT_ROOFS, HOUSE_ROOFS, METAL_ROOFS, LODGE, LODGE_ROOFS]
  const [render, concrete, brick, glass, metal, stone, flat, tiles, sheet, lodge, lodgeRoofs] = lists.map((list, k) => `ivec2(${lists.slice(0, k).reduce((n, l) => n + l.length, 0)}, ${list.length})`)
  const colours = lists.flat()
  const step = Math.round(900 / unit)
  // `district`: its metres in whole units, no part of the text: the map a look is tried out on has other units
  return { key: `natural${high ? ' high' : ''}`, bays: null, lists: { colours: colours.flat(), district: step }, house: `
uniform vec3 colours[${colours.length}];
uniform int district;
vec3 pick(ivec2 list, uint h) { return colours[list.x + min(list.y - 1, int(unitOf(mix32(h)) * float(list.y)))]; }
int down(int a, int b) { return a >= 0 ? a / b : -((b - 1 - a) / b); }
// a smooth value over the plane, one step per 900 m
float region(ivec2 at) {
  ivec2 cell = ivec2(down(at.x, district), down(at.y, district));
  vec2 f = vec2(at - cell * district) / float(district);
  f = f * f * (3. - 2. * f);
  cell += ivec2(7919, -104729);
  return mix(mix(unitOf(placeHash(cell)), unitOf(placeHash(cell + ivec2(1, 0))), f.x), mix(unitOf(placeHash(cell + ivec2(0, 1))), unitOf(placeHash(cell + 1)), f.x), f.y);
}
uvec2 houseLook(ivec2 at, uint height, uint flags) {
  uint hash = placeHash(at);
  float quarter = region(at);
  float a = unitOf(mix32(hash ^ 0x9e3779b9u));
  float b = unitOf(mix32(hash ^ 0x7f4a7c15u));
  uint area = flags >> ${FACTS.natural} & 3u;
  bool floors = (flags >> ${FACTS.source} & 7u) == 2u;
  int type;
  if (!floors && area == 0u && isSo(flags, ${FACTS.slim})) type = ${TYPES.stone};
  else if (height >= 600u) type = a < .55 ? ${TYPES.glass} : a < .8 ? ${TYPES.ribbon} : ${TYPES.concrete};
  else if (height >= 300u) type = a < .24 ? ${TYPES.glass} : a < .5 ? ${TYPES.ribbon} : a < .62 + .25 * quarter ? ${TYPES.brick} : ${TYPES.concrete};
  else if (area == 3u && height < 160u) type = a < .75 ? ${TYPES.hall} : ${TYPES.concrete};
  else if (area < 2u && height < 110u) type = ${TYPES.house};
  else type = a < .04 + .36 * quarter * quarter ? ${TYPES.brick} : a < .86 ? ${TYPES.concrete} : ${TYPES.ribbon};
${high ? `  if (type != ${TYPES.stone}) type = area < 2u ? ${TYPES.house} : ${TYPES.concrete};
  ivec2 walls = type == ${TYPES.stone} ? ${stone} : ${lodge};
  ivec2 roofs = type == ${TYPES.stone} ? ${stone} : ${lodgeRoofs};` : `  ivec2 walls = type == ${TYPES.house} ? (a < .03 + .3 * quarter * quarter ? ${brick} : ${render})
    : type == ${TYPES.concrete} ? (b < .4 ? ${render} : ${concrete})
    : type == ${TYPES.brick} ? ${brick}
    : type == ${TYPES.glass} ? ${glass}
    : type == ${TYPES.hall} ? (b < .5 ? ${metal} : ${concrete})
    : type == ${TYPES.ribbon} ? ${concrete} : ${stone};
  ivec2 roofs = type == ${TYPES.house} ? ${tiles} : type == ${TYPES.hall} ? ${sheet} : type == ${TYPES.stone} ? ${stone} : ${flat};`}
  // a street's houses are of an age: the district sets how light and how warm they are
  float tone = .90 + .12 * unitOf(mix32(hash ^ 0x2545f491u)) + .12 * (quarter - .5);
  float warm = .07 * (.5 - abs(2. * quarter - 1.));
  vec3 toned = tone * (1. + warm * vec3(1., 0., -1.));
  uint code = uint(type) + 16u * (hash >> 28);
  return uvec2(blockBytes(pick(walls, hash ^ 0x94d049bbu) * toned, code), blockBytes(pick(roofs, hash ^ 0x1b873593u) * toned, code + 8u));
}` }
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

  /** Fill the cells whose centre lies inside the rings ([[x, y, x, y, ...], ...], metres) by the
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

  /** The value of the cell holding a point; 0 outside. */
  at (plane, x, y) {
    const i = Math.floor((x - this.x0) / this.cell)
    const j = Math.floor((y - this.y0) / this.cell)
    return i >= 0 && j >= 0 && i < this.w && j < this.h ? plane[j * this.w + i] : 0
  }

  /** A plane blurred by `passes` box means of `metres` to each side; the edge repeats. With `where`
   * (Squares) it is only right in them. */
  blur (plane, metres, passes = 2, where = null) {
    const r = Math.max(1, Math.round(metres / this.cell))
    if (where) return blurIn(plane, this, r, passes, where)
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

}

// The blur in the squares of `where` alone, in runs of them along each row of squares, with as many
// cells around as the passes reach.
function blurIn (plane, { w, h, cell }, r, passes, where) {
  const out = new Uint8Array(plane.length)
  const side = where.size / cell
  const more = r * passes
  for (let q = 0; q < where.h; q++) {
    for (let p = 0; p < where.w; p++) {
      if (!where.there[q * where.w + p]) continue
      let end = p
      while (end + 1 < where.w && where.there[q * where.w + end + 1]) end++
      const [i0, i1] = [Math.max(0, Math.floor(p * side)), Math.min(w, Math.ceil((end + 1) * side))]
      const [j0, j1] = [Math.max(0, Math.floor(q * side)), Math.min(h, Math.ceil((q + 1) * side))]
      const [x0, x1, y0, y1] = [Math.max(0, i0 - more), Math.min(w, i1 + more), Math.max(0, j0 - more), Math.min(h, j1 + more)]
      const [wide, high] = [x1 - x0, y1 - y0]
      let a = new Uint8Array(wide * high)
      let any = false
      for (let j = 0; j < high; j++) {
        const row = plane.subarray((y0 + j) * w + x0, (y0 + j) * w + x1)
        a.set(row, j * wide)
        any ||= row.some(v => v > 0)
      }
      if (any) {
        let b = new Uint8Array(a.length)
        for (let k = 0; k < passes; k++) {
          smoothRows(a, b, wide, high, r)
          smoothColumns(b, a, wide, high, r)
        }
        for (let j = j0; j < j1; j++) out.set(a.subarray((j - y0) * wide + i0 - x0, (j - y0) * wide + i1 - x0), j * w + i0)
      }
      p = end
    }
  }
  return out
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

const cover = (raster, layer, unit, plane, keep = null, value = 255) => {
  if (!layer) return plane
  for (let f = 0; f < layer.featureCount; f++) if (!keep || keep(f)) raster.fill(plane, ringsOf(layer, f, unit), value)
  return plane
}

/**
 * Where the trees of the forests stand, from the drawn layers: { wood, forest }, a byte per cell of
 * the raster. `wood` is 255 inside forest, `forest` where a tree may stand: inside forest, off roads,
 * water and its banks, buildings and surfaces; and YOUNG beside a narrow way or a stream, where only
 * small ones do, so that crowns leave it in sight. Only what lies beside a forest is looked at.
 * `ribbons` (given what tells which features matter) and `waterLines` are pieces [x1, y1, x2, y2,
 * half] in units; `surfaces`: { layer, keep }.
 */
export function siteWoods (extent, unit, { green, surfaces, water, buildings, ribbons = () => [], waterLines = [] }, cell = 4) {
  const raster = new Raster(extent, cell)
  const isForest = f => green.kind[f] === 3
  const wood = cover(raster, green, unit, raster.plane(), isForest)
  const forests = new Squares(extent)
  const boxOf = (layer, f) => Squares.box(layer, layer.vertexOffsets[layer.partOffsets[f]], layer.vertexOffsets[layer.partOffsets[f + 1]], unit)
  for (let f = 0; green && f < green.featureCount; f++) if (isForest(f)) forests.add(boxOf(green, f))
  const beside = metres => (layer, f) => forests.besideFeature(layer, f, unit, metres)
  const free = cover(raster, surfaces?.layer, unit, wood.slice(), surfaces?.keep, 0)
  // nor does a trunk stand in a cell that a paved area begins in
  const rim = edgeReach(raster.cell)
  for (let f = 0; surfaces && f < surfaces.layer.featureCount; f++) {
    if (surfaces.keep(f) && beside(rim)(surfaces.layer, f)) eachEdge(surfaces.layer, f, unit, (x1, y1, x2, y2) => raster.stroke(free, x1, y1, x2, y2, rim))
  }
  const narrow = half => half * unit <= 1.6
  // five numbers a line
  const near60 = ribbons(beside(60))
  const all = Float64Array.from(near60 instanceof Float64Array ? near60 : near60.flat())
  const lines = function * () {
    for (const list of [all, Float64Array.from(waterLines.flat())]) {
      for (let k = 0; k < list.length; k += 5) if (forests.besideLine(list[k] * unit, list[k + 1] * unit, list[k + 2] * unit, list[k + 3] * unit, list[k + 4] * unit + 20)) yield [list[k], list[k + 1], list[k + 2], list[k + 3], list[k + 4]]
    }
  }
  for (const [x1, y1, x2, y2, half] of lines()) {
    if (narrow(half)) raster.stroke(free, x1 * unit, y1 * unit, x2 * unit, y2 * unit, half * unit + 9, YOUNG, 255)
  }
  for (const [x1, y1, x2, y2, half] of lines()) raster.stroke(free, x1 * unit, y1 * unit, x2 * unit, y2 * unit, half * unit + (narrow(half) ? 3.6 : 3))
  // a bank stays open beside a lake or a river, beside a stream (never this wet) it may not
  const near = beside(8 * raster.cell + 60)
  const wet = cover(raster, water, unit, raster.plane(), f => near(water, f))
  for (const [x1, y1, x2, y2, half] of waterLines) raster.stroke(wet, x1 * unit, y1 * unit, x2 * unit, y2 * unit, Math.max(half * unit, 0.7 * raster.cell), 255)
  const shore = raster.blur(wet, 12, 2, forests)
  const houses = raster.blur(cover(raster, buildings, unit, raster.plane(), f => near(buildings, f)), 6, 2, forests)
  for (let k = 0; k < free.length; k++) if (free[k] && (wet[k] || shore[k] > 88 || houses[k] > 40)) free[k] = 0
  giveBack(wet, shore, houses)
  return { wood, forest: free }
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
