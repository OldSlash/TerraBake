// The buildings of a map in little memory, and what all looks draw alike only once. A wall is not
// kept as four corners and six indices but as one number: the point of an outline it begins at, its
// end being the next point. The points (4 bytes) and where a building stands (16 bytes) lie in two
// textures, from which the vertex shader reads a corner; a wall is drawn as an instance of one
// rectangle. Roofs are triangles between the same points. These shapes stay on the graphics card
// from look to look (`cityOf`).
//
// How a house looks is no look's data but its shader: beside the shapes lies what is known of every
// house (16 bytes, `FACTS`) and of every point (4 bytes, `DETAILS`), and when a look is asked for the
// graphics card works out from them its colours (`paintHouses`). Only a roof of the model look that
// has not four corners is cut up by the processor (model-buildings.js).
//
// A point: east and north of its house in 13 bits each, then the house in 6 bits, counted from that
// of the first of its 64 points; the houses of those follow the points. A house stands at: east,
// north (whole units of the file), the heights of its roof and of its foot in metres (floats).
// It looks, as the card paints it: the colours of the walls and of the roof with a byte of the look's
// own each.
import { free } from './free.js'
import { THREE } from './three-of-page.js'
import { Skyline } from './skyline.js'
import { PIXEL, before } from './thin.js'
import { STRIDE, groupRuns, usePrepared } from './visibility.js'
import { inOrder, still } from './lean.js'

/** What is known of a house: east and north of its first corner in whole units from the system's
 * origin, its height and its foot's over the ground in decimetres (16 bits each), and these bits. */
export const FACTS = {
  kind: 0, // 4 bits, of the layer
  source: 4, // 3 bits, of its height
  slim: 7, // higher than four times its width
  natural: 8, // 2 bits: how many of 90, 260 and (over) 2200 square metres all its outlines cover
  model: 10, // 3 bits: how many of 14, 160, 260 and (over) 320, 900 and 1500 the first one covers
  long: 13, // it covers little of the square around it
  wide: 14, // it reaches over 34 m
  wider: 15, // over 60 m
  wet: 16, // a tower that stands in water
  rank: 17, // 4 bits: which of the houses it touches it is drawn before (mesh.js `ranksOf`)
  lift: 21 // 11 bits: how much a slope adds to its height, in decimetres (houses.js)
}
/** What is known of a point: its place in the rectangle around the building along its longest edge, 0
 * to 4095, first along the longer side (12 bits each), and these. */
export const DETAILS = {
  bend: 24, // a wall ends here and another begins
  square: 25, // of a ring of four corners that is a roof
  from: 26, // 2 bits: of those the corner of the file its points begin at
  nth: 28 // 3 bits: which point of them it is
}
// From this part of the distance at which they are left out small houses shrink.
const SMALL_FROM = 0.75
export const REACH = 2 ** 13 // how far a point may lie from the place of its house, in units
const FARTHEST = 2 ** 21 // and how far a house from the middle of the map (packStands): 209 km at 0.1 m
const WIDEST = 4096 // of the textures
const GROUP = 64 // the points that name their houses by the first one's
// Steps of the numbers of a corner in the model look: of a bay, and of a metre on a roof.
export const BAY_STEPS = 32
export const EDGE_STEPS = 16
// What a roof of it is given besides its parapet; from 16, so that a roof is told from a wall.
export const ROOF = { plain: 16, low: 17, panels: 18, plant: 19, seams: 20 }
// Where a pixel is wider than so many metres no line on a roof is drawn (model.js `cutRoof`: 2.2, and what
// the rounded distances may be off); of a roof that reaches no farther than so many from its house's corner.
const ROOF_LOST_M = 2.6
export const ROOF_REACH_M = 200
// All of a house lies so near to its middle, with its height, in metres (GLSL).
const HOUSE_REACH_M = `(${(0.75 * REACH).toFixed(1)} * blockUnit.x + 100.)`
const KINDS_OF_WALLS = 16
// A bend of less than this goes on in the same wall (the cosine).
export const STRAIGHT = Math.cos(25 * Math.PI / 180)

/** The point a ring of points is begun at, in every look: its first corner. */
export function ringStart (ring) {
  const n = ring.length
  let a = ring[n - 1]
  for (let i = 0; i < n; i++) {
    const b = ring[i]
    const c = ring[i + 1 < n ? i + 1 : 0]
    const [x0, y0, x1, y1] = [b.x - a.x, b.y - a.y, c.x - b.x, c.y - b.y]
    if (!(x0 * x1 + y0 * y1 > STRAIGHT * Math.hypot(x0, y0) * Math.hypot(x1, y1))) return i
    a = b
  }
  return 0
}

const grown = (array, least = 0) => {
  const out = new array.constructor(Math.max(64, 2 * array.length, least))
  out.set(array)
  return out
}

// The way around the outlines of buildings, ring by ring, which gives points and houses their
// numbers: `Shapes` writes down where they are, `Looks` how they look.
class Walk {
  constructor () {
    this.count = 0 // points
    this.houseCount = 0
  }

  /** The next building, a feature of the layer: its rings follow. Most are one house. */
  begin (layer, f) {
    let [x0, x1, y0, y1] = [Infinity, -Infinity, Infinity, -Infinity]
    for (let v = layer.vertexOffsets[layer.partOffsets[f]]; v < layer.vertexOffsets[layer.partOffsets[f + 1]]; v++) {
      const [x, y] = [layer.x[v], layer.y[v]]
      if (x < x0) x0 = x
      if (x > x1) x1 = x
      if (y < y0) y0 = y
      if (y > y1) y1 = y
    }
    this.place = null
    this.single = x1 - x0 < REACH / 2 && y1 - y0 < REACH / 2
    if (this.single) this.settle(x0, y0, x0, y0)
  }

  fits (x, y) {
    return this.place !== null && x >= this.place[0] && x < this.place[0] + REACH && y >= this.place[1] && y < this.place[1] + REACH
  }

  // A house whose place has room on every side of these points as far as it goes. A building
  // wider than a house may be is made of some of them.
  settle (x0, y0, x1, y1) {
    const from = (a, b) => Math.min(a, b) - Math.floor((REACH - 1 - Math.abs(a - b)) / 2)
    this.place = [from(x0, x1), from(y0, y1)]
    this.houseCount++
    this.house()
  }

  /**
   * The walls of a ring of `n` points: `x`, `y` (units) from `first` in the layer's arrays, begun at
   * the ring's point `from` (`ringStart`); `along`: the number of the k-th point from there, k up to
   * n; `inner`: whether the edge from a point of the layer on has no wall. Gives the number of every point of the ring.
   */
  ring (x, y, first, n, from, along = null, inner = null) {
    const out = new Array(n)
    const wall = k => { if (!inner?.(first + (from + k - 1) % n)) this.wall() }
    if (this.single) {
      for (let k = 0; k <= n; k++) {
        const i = from + k < n ? from + k : from + k - n
        if (k) wall(k)
        else out[i] = this.count
        this.point(x[first + i], y[first + i], along, k)
        if (k && k < n) out[i] = this.count - 1
      }
      return out
    }
    let [px, py] = [0, 0]
    for (let k = 0; k <= n; k++) {
      const i = (from + k) % n
      const [qx, qy] = [x[first + i], y[first + i]]
      if (!k) {
        if (!this.fits(qx, qy)) this.settle(qx, qy, qx, qy)
      } else {
        // a wall longer than a house may reach is of some pieces
        const pieces = Math.ceil(Math.max(Math.abs(qx - px), Math.abs(qy - py), 1) / (REACH - 1))
        let [ax, ay] = [px, py]
        for (let s = 1; s <= pieces; s++) {
          const [bx, by] = s === pieces ? [qx, qy] : [Math.round(px + (qx - px) * s / pieces), Math.round(py + (qy - py) * s / pieces)]
          if (!this.fits(bx, by) || s > 1) {
            this.settle(ax, ay, bx, by)
            this.point(ax, ay, along, k - 1)
          }
          wall(k)
          if (s < pieces) this.point(bx, by, along, k - 1)
          ;[ax, ay] = [bx, by]
        }
      }
      this.point(qx, qy, along, k)
      if (k < n) out[i] = this.count - 1
      ;[px, py] = [qx, qy]
    }
    return out
  }
}

// The room for the outlines of these features: their points, with one more where a ring ends, and
// their walls.
export function roomOf (layer, features) {
  let points = 0
  let rings = 0
  for (const f of features) {
    const [a, b] = [layer.partOffsets[f], layer.partOffsets[f + 1]]
    rings += b - a
    points += layer.vertexOffsets[b] - layer.vertexOffsets[a]
  }
  return [points + rings, points]
}

/** The shapes of the buildings of some features of a layer; `data` gives them with their roofs. */
export class Shapes extends Walk {
  constructor (layer, features) {
    super()
    const [points, walls] = roomOf(layer, features)
    this.points = new Uint32Array(points)
    this.groups = new Uint32Array(Math.ceil(points / GROUP))
    this.walls = new Uint32Array(walls)
    this.stands = new Uint32Array(4 * features.length)
    this.facts = new Uint32Array(4 * features.length)
    this.details = new Uint32Array(points)
    this.wallCount = 0
    this.floats = new Float32Array(2)
    this.bits = new Uint32Array(this.floats.buffer)
  }

  /** The building that the rings after it belong to: from `foot` to `height`, decimetres above
   * `base` (metres). `known`: the numbers of FACTS. A ring's `along` gives the DETAILS of its points. */
  building (layer, f, base, foot, height, known = [0, 0, (height | foot << 16) >>> 0, 0]) {
    this.known = known
    this.floats[0] = height / 10 + base
    this.floats[1] = foot / 10 + base
    this.begin(layer, f)
  }

  house () {
    const at = 4 * (this.houseCount - 1)
    if (at >= this.stands.length) {
      this.stands = grown(this.stands)
      this.facts = grown(this.facts)
    }
    this.facts.set(this.known, at)
    this.stands[at] = this.place[0]
    this.stands[at + 1] = this.place[1]
    this.stands[at + 2] = this.bits[0]
    this.stands[at + 3] = this.bits[1]
  }

  wall () {
    if (this.wallCount === this.walls.length) this.walls = grown(this.walls)
    this.walls[this.wallCount++] = this.count - 1
  }

  point (x, y, along, k) {
    const n = this.count++
    if (n >= this.points.length) {
      this.points = grown(this.points)
      this.details = grown(this.details)
      this.groups = grown(this.groups)
    }
    const [house, group] = [this.houseCount - 1, Math.floor(n / GROUP)]
    if (n % GROUP === 0) this.groups[group] = house
    this.points[n] = (x - this.place[0] | y - this.place[1] << 13 | house - this.groups[group] << 26) >>> 0
    if (along) this.details[n] = along(k)
  }

  /** The shapes as plain arrays, with the triangles of the roofs that lie between the points;
   * `squares`: those of the roofs of four corners. */
  data (index, squares = new Uint32Array(0)) {
    return {
      points: this.points.subarray(0, this.count),
      groups: this.groups.subarray(0, Math.ceil(this.count / GROUP)),
      stands: this.stands.subarray(0, 4 * this.houseCount),
      facts: this.facts.subarray(0, 4 * this.houseCount),
      details: this.details.subarray(0, this.count),
      walls: this.walls.subarray(0, this.wallCount),
      index,
      squares,
      triangles: 2 * this.wallCount + (index.length + squares.length) / 3
    }
  }
}

/** Only the numbers of the points, for what is made beside the shapes. */
export class Numbers extends Walk {
  house () {}
  wall () {}
  point () { this.count++ }
}

/** Reads the points of shapes, parts or joined, one at a time: `at(point)` sets x, y (units), house,
 * and top and bottom in metres. */
export class PointReader {
  constructor ({ points, stands, groups, grouped }) {
    const numbers = List => new List(stands.buffer, stands.byteOffset, stands.length)
    Object.assign(this, { points, groups: groups ?? points.subarray(grouped), floats: numbers(Float32Array), signed: numbers(Int32Array) })
  }

  at (point) {
    const a = this.points[point]
    this.house = (a >>> 26) + this.groups[Math.floor(point / GROUP)]
    const h = 4 * this.house
    this.x = this.signed[h] + (a & 8191)
    this.y = this.signed[h + 1] + (a >>> 13 & 8191)
    this.top = this.floats[h + 2]
    this.bottom = this.floats[h + 3]
  }
}

const whole = (n, of) => Math.ceil(n / of) * of

// How wide a table of `n` cells is: as wide as high, or up to twice, a power of two. A graphics card lays a picture down
// in tiles, on Intel's 32 rows high: of a table 4096 wide and one high it took 2 MB for 64 KB, and thirty of them
// filled the driver's store for small pictures, for which it then took 128 MB more at once.
function rowOf (n) {
  let row = 16
  while (row < WIDEST && row * row < n) row *= 2
  return row
}
// The same for a shader: what is left of a number within a row, and how many bits that is.
const rowUniform = row => ({ value: new THREE.Vector2(row - 1, Math.log2(row)) })

// One array of some, longer by what fills the last row of a texture.
function joined (parts, name, row = 1) {
  const out = new parts[0][name].constructor(whole(parts.reduce((n, p) => n + p[name].length, 0), row))
  let at = 0
  for (const part of parts) { out.set(part[name], at); at += part[name].length }
  return out
}

/** Shapes with their walls and the triangles of their roofs in the order they are selected by, and
 * what `usePrepared` takes (`sides`, `tops`). */
export const selectBlocks = (data, unit) => (data.triangles ? { ...data, ...selected(data, unit) } : data)

// The runs of parts laid one after another; `list` holds what they count.
function joinRuns (parts, name, list) {
  const all = parts.map(p => p[name])
  const runs = new Float64Array(all.reduce((n, x) => n + x.batch.runs.length, 0))
  const box = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity]
  let at = 0
  let before = 0
  all.forEach((x, k) => {
    runs.set(x.batch.runs, at)
    for (let i = at; i < at + x.batch.runs.length; i += STRIDE) { runs[i + 6] += before; runs[i + 7] += before }
    at += x.batch.runs.length
    before += parts[k][list].length
    x.box.forEach((v, n) => { box[n] = n < 3 ? Math.min(box[n], v) : Math.max(box[n], v) })
  })
  const middle = [0, 1, 2].map(k => (box[k] <= box[k + 3] ? (box[k] + box[k + 3]) / 2 : 0))
  return { sphere: [...middle, Math.hypot(...middle.map((v, k) => (box[k] <= box[k + 3] ? box[k + 3] - v : 0)))], box, batch: { runs, split: true } }
}

/** Parts of the shapes of a map (selectBlocks) as one, ready to be drawn. */
export function joinBlocks (parts, unit) {
  parts = parts.filter(p => p.triangles).map(p => (p.sides ? p : selectBlocks(p, unit)))
  if (!parts.length) return { triangles: 0 }
  const count = parts.reduce((n, p) => n + p.points.length, 0)
  const row = rowOf(count)
  const grouped = whole(count, row)
  const points = new Uint32Array(grouped + whole(Math.ceil(count / GROUP), row))
  const [walls, index, squares] = [joined(parts, 'walls'), joined(parts, 'index'), joined(parts, 'squares')]
  let [at, house, w, i, s] = [0, 0, 0, 0, 0]
  for (const part of parts) {
    const first = at
    for (let k = 0; k < part.points.length; k++, at++) {
      const own = (part.points[k] >>> 26) + part.groups[Math.floor(k / GROUP)] + house
      const group = grouped + Math.floor(at / GROUP)
      if (at % GROUP === 0) points[group] = own
      points[at] = (part.points[k] & 0x3ffffff | own - points[group] << 26) >>> 0
    }
    for (let h = 0; h < part.stands.length; h += 4) {
      if (Math.max(Math.abs(part.stands[h] | 0), Math.abs(part.stands[h + 1] | 0)) >= FARTHEST) throw new Error(`a house lies more than ${Math.floor(FARTHEST * unit / 1000)} km from the middle of the map`)
    }
    for (const end = w + part.walls.length; w < end; w++) walls[w] += first
    for (const end = i + part.index.length; i < end; i++) index[i] += first
    for (const end = s + part.squares.length; s < end; s++) squares[s] += first
    house += part.stands.length / 4
  }
  return { unit, row, skyline: Skyline.join(parts.map(p => p.skyline).filter(Boolean)), points, grouped, stands: joined(parts, 'stands', 4 * row), facts: joined(parts, 'facts', 4 * row), details: joined(parts, 'details', row), walls, index, squares, sides: joinRuns(parts, 'sides', 'walls'), tops: joinRuns(parts, 'tops', 'index'), squareTops: joinRuns(parts, 'squareTops', 'squares'), triangles: 2 * walls.length + (index.length + squares.length) / 3 }
}

/** Parts of the roofs a look cuts up itself as one; their corners name points of the shapes. A part:
 * { count (of all points it went over), corners, rises, edges, index, tops }. */
export function joinRoofs (parts) {
  parts = parts.filter(p => p.count)
  const roofs = parts.filter(p => p.index.length)
  if (!roofs.length) return null
  const out = { corners: joined(roofs, 'corners'), rises: joined(roofs, 'rises'), edges: joined(roofs, 'edges'), index: joined(roofs, 'index'), tops: joinRuns(roofs, 'tops', 'index') }
  let [points, c, i] = [0, 0, 0]
  for (const part of parts) {
    const first = c
    for (const end = c + part.corners.length; c < end; c++) out.corners[c] += points
    for (const end = i + part.index.length; i < end; i++) out.index[i] += first
    points += part.count
  }
  return out
}

function selected (data, unit) {
  const { walls, index, squares } = data
  const place = (n, out) => {
    reader.at(n)
    out[0] = unit * reader.x; out[1] = reader.top; out[2] = -unit * reader.y
  }
  const reader = new PointReader(data)
  const sides = groupRuns(walls.length, 1, (i, out) => {
    reader.at(walls[i])
    const [x, y] = [reader.x, reader.y]
    reader.at(walls[i] + 1)
    out[0] = unit * Math.min(x, reader.x); out[3] = unit * Math.max(x, reader.x)
    out[1] = reader.bottom; out[4] = reader.top
    out[2] = -unit * Math.max(y, reader.y); out[5] = -unit * Math.min(y, reader.y)
    out[6] = unit * x; out[7] = -unit * y
    // outlines run counter-clockwise: the outer side of a wall is on its right
    return Math.atan2(reader.x - x, reader.y - y)
  })
  const out = { walls: sides.order.map(i => walls[i]), sides: sides.prepared, ...selectRoofs(index, place), ...(({ index, tops }) => ({ squares: index, squareTops: tops }))(selectRoofs(squares, place)) }
  free(sides.order)
  return out
}

/** The triangles of roofs in the order they are selected by; `at(n, out)`: puts the
 * place of a corner in metres into `out`. */
export function selectRoofs (index, at) {
  const p = [0, 0, 0]
  const tops = groupRuns(index.length / 3, 3, (i, out) => {
    for (let k = 0; k < 3; k++) {
      at(index[3 * i + k], p)
      const [x, y, z] = p
      if (!k) { out[0] = out[3] = out[6] = x; out[2] = out[5] = out[7] = z; out[1] = out[4] = y }
      out[0] = Math.min(out[0], x); out[3] = Math.max(out[3], x)
      out[2] = Math.min(out[2], z); out[5] = Math.max(out[5], z)
    }
    return null
  })
  const out = { index: tripled(tops.order, index), tops: tops.prepared }
  free(tops.order)
  return out
}

function tripled (order, index) {
  const out = new Uint32Array(index.length)
  order.forEach((i, k) => { for (let n = 0; n < 3; n++) out[3 * k + n] = index[3 * i + n] })
  return out
}

// ------------------------------------------------------------------ drawing

// What the shapes and the facts are read by, in every shader.
const MIX = `
uint mix32(uint h) { h ^= h >> 16; h *= 0x85ebca6bu; h ^= h >> 13; h *= 0xc2b2ae35u; return h ^ h >> 16; }
// what is drawn by lot for a house of the model look
uint blockSeed(ivec2 at) { return mix32(uint(at.x) * 40503u ^ uint(at.y) * 73856093u); }
`
const READ = `
precision highp usampler2D;
uniform usampler2D blockPoints;
uniform usampler2D blockStands;
uniform int blockGrouped; // the number in blockPoints at which the houses of the groups begin
uniform uvec2 blockRow; // of the tables: the width less one, and its bits (rowOf)
ivec2 blockIn(uint n, uvec2 row) { return ivec2(n & row.x, n >> row.y); }
ivec2 blockAt(uint n) { return blockIn(n, blockRow); }
uint blockPoint(uint n) { return texelFetch(blockPoints, blockAt(n), 0).x; }
ivec2 blockHouse(uint n, uint point) { return blockAt((point >> 26) + blockPoint(uint(blockGrouped) + n / ${GROUP}u)); }
ivec2 blockPlace(uint point) { return ivec2(point & 8191u, point >> 13 & 8191u); }
// where a house stands, and the 19 bits beside it (packStands)
ivec2 blockStand(uvec4 stands) { return ivec2(stands.xy << 10) >> 10; }
uint blockBeside(uvec4 stands) { return stands.x >> 22 | stands.y >> 22 << 10; }
`
// What a corner is read by. A material names `position`, `color`, `facade` and `rise` as if they
// were attributes.
const HEAD = `${READ}
uniform usampler2D blockLooks;
uniform usampler2D blockDetails;
uniform usampler2D blockBays;
uniform vec2 blockUnit; // in metres: a unit, and as many as blockSteps, about a metre
uniform int blockSteps;
vec3 blockPosition;
float blockTall; // the height of the house over the ground in metres
float blockRank = 0.;
#if defined(BLOCK_WALLS) && defined(BLOCK_SPOTS)
vec3 blockAlong; // from the start of the wall to its end, and its height, in metres
float blockHigh;
float blockLift; // how much of that a slope has added
uint blockRoof; // the colour of the roof over it
#endif
vec4 blockColor;
vec2 facade;
vec4 rise;
#define position blockPosition
#define color blockColor
#ifdef BLOCK_WALLS
attribute uint wallAt;
#else
attribute uint blockBase; // from which the numbers of the points count (lean.js)
#ifdef BLOCK_CORNERS
uniform usampler2D blockCuts; // roofs cut up for this look (cutRoofs)
uniform uvec2 blockCutRow; // as blockRow
#endif
#endif
#if defined(BLOCK_BAYS) || defined(BLOCK_CORNERS) || defined(BLOCK_SQUARES)
uniform float blockPixel; // how many metres a pixel covers a metre before the eye
uniform float blockLost[${KINDS_OF_WALLS}]; // from how many metres a pixel on a kind of wall shows no opening
#endif
// whole metres apart, so that nothing is lost far from the middle of a map: in whole numbers, which
// no compiler puts together again
vec2 blockMetres(ivec2 at) {
  // at / blockSteps, but a card is slow to divide whole numbers; the half keeps it exact as far as 22 bits go
  ivec2 whole = ivec2((vec2(at) + .5 * sign(vec2(at))) / float(blockSteps));
  return vec2(whole) * blockUnit.y + vec2(at - whole * blockSteps) * blockUnit.x;
}
#ifdef BLOCK_SMALL
uniform vec4 blockSmall; // the eye, and from how far off small houses are not drawn
#endif
#ifdef BLOCK_CORNERS
// how far a way goes to the left of the edge that begins at a point, in steps
float blockAway(int edge, ivec2 way) {
  ivec2 along = blockPlace(blockPoint(uint(edge + 1))) - blockPlace(blockPoint(uint(edge)));
  if (along == ivec2(0)) return 0.;
  return clamp(floor(float(along.x * way.y - along.y * way.x) / length(vec2(along)) * blockUnit.x * ${EDGE_STEPS.toFixed(1)} + .5), 0., 65534.);
}
#endif
#if defined(BLOCK_BAYS) || defined(BLOCK_CORNERS) || defined(BLOCK_SQUARES)
// how many metres a pixel covers at the least on what of a house lies within so many metres of its middle:
// the same for all its corners
float blockAfar(uvec4 stands, float reach) {
  vec2 middle = vec2(blockStand(stands) + ${Math.floor((REACH - 1) / 2)}) * blockUnit.x;
  vec3 seen = (modelViewMatrix * vec4(middle.x, uintBitsToFloat(stands.z), -middle.y, 1.)).xyz;
  float ahead = max(0., -seen.z - reach);
  return ahead * ahead * blockPixel / (length(seen) + reach);
}
#endif
vec4 blockBytes(uint c) { return vec4(uvec4(c, c >> 8, c >> 16, c >> 24) & 255u) / 255.; }
void readBlock() {
  bool top = true;
  #ifdef BLOCK_WALLS
  // the corners of a wall: its start and its end, below and above
  uint end = uint(gl_VertexID >> 1);
  top = (gl_VertexID & 1) == 1;
  uint n = wallAt + end;
  #elif defined(BLOCK_CORNERS)
  uint number = uint(gl_VertexID) + blockBase;
  uint nth = number % 3u;
  uvec4 cut = texelFetch(blockCuts, blockIn(number / 3u, blockCutRow), 0);
  ivec3 points = int(cut.x) + ivec3(0, int(cut.y) << 16 >> 16, int(cut.y) >> 16);
  uint n = uint(points[nth]);
  #else
  uint n = uint(gl_VertexID) + blockBase;
  #endif
  uint here = blockPoint(n);
  ivec2 house = blockHouse(n, here);
  uvec4 stands = texelFetch(blockStands, house, 0);
  vec2 place = blockMetres(blockStand(stands) + blockPlace(here));
  blockPosition = vec3(place.x, uintBitsToFloat(top ? stands.z : stands.w), -place.y);
  #ifdef BLOCK_SMALL
  // before that it shrinks to the corner its place is counted from (Walk.begin)
  vec2 corner = blockMetres(blockStand(stands) + ${Math.floor((REACH - 1) / 2)});
  vec3 into = vec3(corner.x, uintBitsToFloat(stands.w), -corner.y);
  blockPosition = mix(into, blockPosition, 1. - smoothstep(${SMALL_FROM.toFixed(2)}, 1., distance(into, blockSmall.xyz) / blockSmall.w));
  #endif
  #ifndef BLOCK_DEPTH
  uvec2 looks = texelFetch(blockLooks, house, 0).xy;
  uint beside = blockBeside(stands);
  float foot = float(beside & 0x3fffu);
  float lift = 0.;
  if ((beside >> 18 & 1u) == 1u) { lift = foot; foot = 0.; }
  float height = min(foot + floor((uintBitsToFloat(stands.z) - uintBitsToFloat(stands.w)) * 10. + .5), 16383.);
  blockRank = float(beside >> 14 & 15u);
  blockTall = height / 10.;
  #ifdef BLOCK_WALLS
  blockColor = blockBytes(looks.x);
  rise = vec4(top ? vec2(height, 0.) : vec2(foot, height - foot), 0., lift);
  #ifdef BLOCK_SPOTS
  // twice the length and the height of the wall in decimetres, odd at its end and at its top
  vec2 along = vec2(blockPlace(blockPoint(wallAt + 1u)) - blockPlace(blockPoint(wallAt)));
  facade = 2. * vec2(min(32767., floor(10. * blockUnit.x * length(along) + .5)), height - foot) + vec2(end, top);
  blockAlong = blockUnit.x * vec3(along.x, 0., -along.y);
  blockHigh = (height - foot) / 10.;
  blockLift = lift / 10.;
  blockRoof = looks.y;
  #elif defined(BLOCK_BAYS)
  // from so far that no opening is drawn (cutFacade in model.js) any numbers do that differ much
  if (blockAfar(stands, ${HOUSE_REACH_M}) > blockLost[min(looks.x >> 24, ${KINDS_OF_WALLS - 1}u)]) rise.z = 1e6 * float(end);
  else {
    bool first = end == 0u && (wallAt == 0u || (texelFetch(blockDetails, blockAt(wallAt), 0).x >> ${DETAILS.bend} & 1u) == 1u);
    rise.z = first ? 0. : float(texelFetch(blockBays, blockAt(wallAt + end - 1u), 0).x);
  }
  #endif
  #else
  blockColor = blockBytes(looks.y);
  #if defined(BLOCK_CORNERS)
  // what stands on a large roof of four corners stands on no other
  uint code = looks.y >> 24;
  if ((code & 31u) == ${ROOF.plant}u || (code & 31u) == ${ROOF.panels}u) blockColor.a = float((code & 224u) | ${ROOF.seams}u) / 255.;
  // from so far that a pixel is wider than any line on a roof they show nothing (cutRoof in model.js): then
  // any numbers do that differ much from corner to corner, and the points need not be read
  if ((cut.z >> 7 & 1u) == 1u && blockAfar(stands, ${ROOF_REACH_M.toFixed(1)}) > ${ROOF_LOST_M.toFixed(1)}) rise = vec4(1e6 * float(nth), 65535., 65535., 65535.);
  else if ((cut.z & 1u) == 1u) {
    // its distances are written down
    uvec4 far = texelFetch(blockCuts, blockIn(cut.w + nth / 2u, blockCutRow), 0);
    uvec2 own = nth == 1u ? far.zw : far.xy;
    rise = vec4(own.x & 65535u, own.x >> 16, own.y & 65535u, own.y >> 16);
  } else {
    ivec2 spot = blockPlace(here);
    for (int k = 0; k < 4; k++) {
      uint way = cut.z >> (4 + 4 * k) & 7u;
      rise[k] = 65535.;
      if (way == 0u) continue;
      // an edge of the outline from a point to the next: that of a corner, or the one before it
      int from = points[(way - 1u) % 3u];
      if (way > 3u) from += (cut.z >> 2 & 3u) == way - 3u ? int(cut.z >> 20) - 1 : -1;
      rise[k] = blockAway(from, spot - blockPlace(blockPoint(uint(from))));
    }
    if ((cut.z >> 1 & 1u) == 1u) rise.w = blockAway(points.x + (int(cut.w) << 16 >> 16), spot - blockPlace(blockPoint(uint(points.x + (int(cut.w) >> 16)))));
  }
  #elif defined(BLOCK_SPOTS)
  uint detail = texelFetch(blockDetails, blockAt(n), 0).x;
  float metres = min(255., floor(blockTall + .5));
  facade = vec2(detail & 4095u, detail >> 12 & 4095u) + 4096. * vec2(mod(metres, 16.), floor(metres / 16.));
  #elif defined(BLOCK_SQUARES)
  // how far this corner of four lies from the edges, as the file has them
  if (blockAfar(stands, ${HOUSE_REACH_M}) > ${ROOF_LOST_M.toFixed(1)}) {
    rise = vec4(1e6 * float(n & 3u), 65535., 65535., 65535.);
    return;
  }
  uint detail = texelFetch(blockDetails, blockAt(n), 0).x;
  uint first = n - (detail >> ${DETAILS.nth} & 7u);
  uint from = detail >> ${DETAILS.from} & 3u;
  vec2 at[5];
  for (uint k = 0u; k < 5u; k++) at[k] = vec2(blockPlace(blockPoint(first + (k + 4u - from) % 4u)));
  vec2 own = vec2(blockPlace(here));
  for (int k = 0; k < 4; k++) {
    vec2 edge = at[k + 1] - at[k];
    float far = length(edge);
    rise[k] = far > 0. ? max(0., (edge.x * (own.y - at[k].y) - edge.y * (own.x - at[k].x)) / far * blockUnit.x * ${EDGE_STEPS.toFixed(1)}) : 0.;
  }
  #endif
  #endif
  #endif
}
`

// Two houses may share a wall or a roof: the one of the higher rank is seen, by this part of the
// distance for each rank.
const HAIR = 6e-5
const BEFORE = `
void main() {
  readBlock();
  blockMain();
  #ifndef BLOCK_DEPTH
  ${before('blockRank', HAIR)}
  #endif
}
`

// A material whose corners are read from the textures; `form`: names to define.
function reading (material, form, uniforms) {
  const edit = material.onBeforeCompile
  // a key of its own is asked for each time; without one it is the text of the edit itself
  const own = Object.hasOwn(material, 'customProgramCacheKey') && material.customProgramCacheKey
  const plain = own ? '' : edit.toString()
  const names = form.map(name => `#define ${name}\n`).join('')
  material.onBeforeCompile = (shader, renderer) => {
    edit.call(material, shader, renderer)
    Object.assign(shader.uniforms, uniforms)
    shader.fragmentShader = names + shader.fragmentShader
    shader.vertexShader = names + HEAD + shader.vertexShader
      .replace('#include <color_vertex>', '#ifdef USE_COLOR\n\tvColor = blockColor;\n#endif')
      .replace('void main() {', 'void blockMain() {') + BEFORE
  }
  material.customProgramCacheKey = () => ['blocks', ...form, own ? own.call(material) : plain].join(' ')
  return material
}

const FORMATS = {
  R32UI: ['RedIntegerFormat', 1],
  RGBA32UI: ['RGBAIntegerFormat', 4]
}
function texture (data, name, row) {
  const [format, numbers] = FORMATS[name]
  const out = new THREE.DataTexture(data, row, data.length / row / numbers, THREE[format], THREE.UnsignedIntType)
  out.internalFormat = name
  out.needsUpdate = true
  return out
}

// The places of the houses for the shaders: beside east and north, which need 22 bits each, their feet over
// the ground (14 bits) and their ranks (4), so that a corner of a house is worked out from one reading. A house
// that stands on the ground has there, in place of its foot's height, what a slope adds to it, and one bit more that says so.
// In place: nobody on the page reads them again.
function packStands (stands, facts) {
  for (let h = 0; h < stands.length; h += 4) {
    const foot = Math.min(facts[h + 2] >>> 16, 0x3fff)
    const lift = foot ? 0 : facts[h + 3] >>> FACTS.lift
    const beside = foot | lift | (facts[h + 3] >>> FACTS.rank & 15) << 14 | Number(lift > 0) << 18
    stands[h] = stands[h] & 0x3fffff | beside << 22
    stands[h + 1] = stands[h + 1] & 0x3fffff | beside >>> 10 << 22
  }
  return stands
}

/**
 * The shapes of joined buildings on the graphics card, with what is known of them, for the meshes of
 * any number of looks (`blockMeshes`): `leave` ends one use of them, the last lets go of them.
 * `users`: the uses there are besides the meshes. `onceTexture`: told of every texture that is not
 * read again once it is there.
 */
export function cityOf (data, onceTexture = () => {}, users = 0) {
  const bytes = bytesOfBlocks(data)
  const { row } = data
  const maps = [texture(data.points, 'R32UI', row), texture(packStands(data.stands, data.facts), 'RGBA32UI', row), texture(data.facts, 'RGBA32UI', row), texture(data.details, 'R32UI', row)]
  maps.forEach(onceTexture)
  const steps = Math.max(1, Math.round(1 / data.unit))
  const walls = new THREE.InstancedBufferGeometry()
  walls.setIndex(new THREE.BufferAttribute(Uint16Array.of(0, 2, 3, 0, 3, 1), 1))
  walls.setAttribute('wallAt', new THREE.InstancedBufferAttribute(data.walls, 1))
  walls.instanceCount = data.walls.length
  usePrepared(walls, data.sides)
  // the roofs of four corners apart from the others
  const roofs = [[data.squares, data.squareTops, true], [data.index, data.tops, false]].filter(([index]) => index.length).map(([index, tops, square]) => {
    const geometry = new THREE.BufferGeometry()
    geometry.setIndex(still(new THREE.BufferAttribute(index, 1), true, true))
    usePrepared(geometry, tops)
    return { geometry, square }
  })
  const [points, stands, facts, details] = maps
  return {
    walls,
    roofs,
    users,
    leave () {
      if (--this.users) return
      walls.dispose()
      for (const { geometry } of roofs) geometry.dispose()
      for (const map of maps) map.dispose()
      for (const table of Object.values(this.painted ?? {})) table.dispose()
    },
    triangles: data.triangles,
    skyline: data.skyline,
    bytes,
    sizes: { houses: { w: row, h: stands.image.height }, points: { w: row, h: data.grouped / row } },
    known: { blockFacts: { value: facts } },
    uniforms: { blockPoints: { value: points }, blockStands: { value: stands }, blockDetails: { value: details }, blockGrouped: { value: data.grouped }, blockRow: rowUniform(row), blockUnit: { value: new THREE.Vector2(data.unit, data.unit * steps) }, blockSteps: { value: steps } }
  }
}

const PAINT = `${READ}${MIX}
uniform usampler2D blockFacts;
float unitOf(uint h) { return float(h >> 8) / 16777216.; }
uint placeHash(ivec2 at) { return mix32(uint(at.x) * 73856093u ^ uint(at.y) * 19349663u); }
uint blockBytes(vec3 colour, uint more) { uvec3 c = uvec3(min(colour, 255.) + .5); return c.x | c.y << 8 | c.z << 16 | more << 24; }
bool isSo(uint flags, int bit) { return (flags >> bit & 1u) == 1u; }
`

/** The key and the text of the shader that paints the houses of a `look`. */
export const housesText = look => [`houses ${look.key}`, `${PAINT}${look.house}
out uvec4 value;
void main() {
  uvec4 facts = texelFetch(blockFacts, ivec2(gl_FragCoord.xy), 0);
  value = uvec4(houseLook(ivec2(facts.xy), facts.z & 0xffffu, facts.w), 0u, 0u);
}`]

/**
 * How the houses of a city look, painted by the graphics card (`pictures`, card-pictures.js) from what
 * is known of them. `look`: { key, house, lists, bays }: `house`, the text of a shader function
 * `uvec2 houseLook(ivec2 at, uint height, uint flags)` that gives the colours of the walls and of the
 * roof with a byte of the look's own each (`blockBytes`); `lists`: { name: value }, the uniforms it picks
 * from; `bays`:
 * null, or by the byte of the walls how wide the openings of a wall are. A city has one pair of tables,
 * made with the first look; every other look is painted over it, so that a change makes nothing on
 * the card. They last as long as the city.
 */
export function paintHouses (pictures, city, look) {
  const { houses, points } = city.sizes
  const uniforms = { ...Object.fromEntries(Object.entries({ ...city.uniforms, ...city.known }).map(([name, { value }]) => [name, value])) }
  const { looks, bays } = city.painted ??= { looks: pictures.numbers(houses, 'RG32UI'), bays: pictures.numbers(points, 'R16UI') }
  pictures.paint(looks, ...housesText(look), { ...uniforms, ...look.lists })
  if (look.bays) {
    pictures.paint(bays, `bays ${look.key}`, `${PAINT}
uniform usampler2D blockDetails;
uniform usampler2D looks;
uniform vec2 blockUnit;
uniform float wide[${look.bays.length}];
out uvec4 value;
bool bends(uint n) { return (texelFetch(blockDetails, blockAt(n), 0).x >> ${DETAILS.bend} & 1u) == 1u; }
ivec2 placeOf(uint n) { uint point = blockPoint(n); return blockStand(texelFetch(blockStands, blockHouse(n, point), 0)) + blockPlace(point); }
float wall(uint n) { return length(vec2(placeOf(n + 1u) - placeOf(n))) * blockUnit.x; }
// the openings of a wall sit evenly between two bends: which of them its end is at; its start is at
// the first one after a bend, else where the wall before it ends
void main() {
  uint n = (uint(gl_FragCoord.y) << blockRow.y) + uint(gl_FragCoord.x);
  value = uvec4(0u);
  if (n + 1u >= uint(blockGrouped)) return;
  float bay = wide[texelFetch(looks, blockHouse(n, blockPoint(n)), 0).x >> 24];
  if (bay == 0.) return;
  float before = 0.;
  for (uint a = n, k = 0u; k < 4096u && a > 0u && !bends(a); k++) before += wall(--a);
  float own = wall(n);
  float all = before + own;
  for (uint b = n + 1u, k = 0u; k < 4096u && b + 1u < uint(blockGrouped) && !bends(b); k++) all += wall(b++);
  if (all > 0.) value.x = uint(floor((before + own) / all * floor(all / bay + .5) * ${BAY_STEPS.toFixed(1)} + .5));
}`, { ...uniforms, looks: looks.texture, wide: look.bays.map(v => +v.toFixed(3)) })
  }
  return { lost: look.lost ?? null, looks: looks.texture, bays: bays.texture }
}

/** The roofs as meshes for a picture of the map from above (card-pictures.js). `value`: what one
 * writes, the text of a `vec4` from its height in decimetres `tall` and the hash of its house `hash`;
 * `highest`: the greater of two that lie over one another stays. Drawn once: `dispose`. */
export function roofsFromAbove (pictures, city, value, highest) {
  const material = new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: { ...city.uniforms, ...city.known, grid: { value: null }, size: { value: null } },
    vertexShader: `precision highp float;
precision highp int;
${PAINT}
uniform vec2 blockUnit;
uniform int blockSteps;
uniform vec4 grid;
uniform vec2 size;
in uint blockBase;
flat out vec4 roof;
void main() {
  uint n = uint(gl_VertexID) + blockBase;
  uint point = blockPoint(n);
  ivec2 house = blockHouse(n, point);
  uvec4 facts = texelFetch(blockFacts, house, 0);
  float tall = float(facts.z & 0xffffu);
  uint hash = placeHash(ivec2(facts.xy));
  roof = ${value};
  ivec2 at = blockStand(texelFetch(blockStands, house, 0)) + blockPlace(point);
  ivec2 whole = at / blockSteps;
  vec2 place = vec2(whole) * blockUnit.y + vec2(at - whole * blockSteps) * blockUnit.x;
  gl_Position = vec4((place - grid.xy) / grid.z / size * 2. - 1., 0., 1.);
}`,
    fragmentShader: 'precision highp float;\nflat in vec4 roof;\nout vec4 value;\nvoid main() { value = roof; }',
    side: THREE.DoubleSide,
    depthTest: false,
    depthWrite: false,
    blending: highest ? THREE.CustomBlending : THREE.NoBlending,
    ...(highest && { blendEquation: THREE.MaxEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor })
  })
  // the first of its kind stays, and with it the shader, which the real map finds built by the one tried out
  const { materials } = pictures
  const name = `roofs ${value}`
  if (!materials.has(name)) materials.set(name, material)
  const stays = materials.get(name) === material
  return city.roofs.map(({ geometry }) => {
    const mesh = new THREE.Mesh(geometry, material)
    mesh.frustumCulled = false
    // all of them, whatever is selected for a view
    let [parts, count] = [null, 0]
    mesh.onBeforeRender = () => {
      [parts, count] = [geometry.index.parts, geometry.drawRange.count]
      geometry.index.parts = null
      geometry.setDrawRange(0, Infinity)
    }
    mesh.onAfterRender = () => {
      geometry.index.parts = parts
      geometry.setDrawRange(0, count)
    }
    mesh.dispose = () => { if (!stays) material.dispose() }
    return mesh
  })
}

/**
 * The meshes of a city in a look: its walls and its roofs. `own`: { painted, form, roofs }: how its
 * houses are painted (`paintHouses`); `form`: 'natural', 'model' or null, what its materials read of
 * a corner beside its colour; `roofs`: for the model look those that have not four corners
 * (`joinRoofs`), or null; `small`: of houses left out from afar the uniform of the eye and the distance
 * at which they are (x, y, z, metres). `material`: makes one of the look's materials; `once`: told of every buffer
 * that is not read again once it is on the graphics card. The `userData.blocks` of each lets go of
 * them all.
 */
export function blockMeshes (city, { painted, form = null, roofs = null, small = null }, material, once = a => a) {
  const uniforms = { ...city.uniforms, ...city.known, blockLooks: { value: painted.looks }, blockBays: { value: painted.bays }, blockCuts: { value: roofs?.map ?? null }, blockCutRow: roofs?.row ?? { value: new THREE.Vector2() }, blockPixel: PIXEL, blockLost: { value: painted.lost }, ...(small && { blockSmall: small }) }
  const model = form === 'model'
  const shared = city.roofs.filter(roof => !model || roof.square)
  city.users++
  const cut = model && roofs ? roofs.geometry : null
  let there = true
  const out = []
  const blocks = {
    dispose () {
      if (!there) return
      there = false
      for (const mesh of out) mesh.customDepthMaterial.dispose()
      if (!cut?.userData.kept) roofs?.dispose()
      city.leave()
    }
  }
  const add = (geometry, own, look) => {
    const shape = small ? [...own, 'BLOCK_SMALL'] : own
    const mesh = new THREE.Mesh(geometry, reading(material(), [...shape, ...look], uniforms))
    mesh.customDepthMaterial = reading(new THREE.MeshDepthMaterial(), [...shape, 'BLOCK_DEPTH'], uniforms)
    mesh.userData.blocks = blocks
    out.push(mesh)
  }
  const spots = form === 'natural' ? ['BLOCK_SPOTS'] : []
  add(city.walls, ['BLOCK_WALLS'], model ? ['BLOCK_BAYS'] : spots)
  for (const { geometry } of shared) add(geometry, [], model ? ['BLOCK_SQUARES'] : spots)
  if (cut) add(cut, ['BLOCK_CORNERS'], [])
  return out
}

/** The roofs a look cuts up itself, of the parts model-buildings.js `modelRoofs` gives: { table, row, count, written,
 * tops }, or null where there are none: one table, `row` places wide, four numbers a triangle in the order they are drawn in, from which the vertex shader works out the rest:
 * the point of its first corner; how far on those of the two others are (16 bits each); by what edges
 * its distances go (model-buildings.js `modelRoofs`), and of a large roof how far on the edge begins that
 * its panels run along, and the point least far from it. A triangle that cannot be told so has its
 * twelve distances written down after the last triangle, in eight numbers, the last two empty.
 * `spent`: nobody else reads the parts: the memory of each goes as soon as it is in the table. */
export function roofTable (parts, spent = false) {
  const roofs = parts.filter(p => p.count && p.index.length)
  if (!roofs.length) return null
  const count = roofs.reduce((n, p) => n + p.index.length / 3, 0)
  let written = 0
  for (const { edges } of roofs) for (let k = 0; k < edges.length; k += 2) written += edges[k] & 1
  const row = rowOf(count + 2 * written)
  const table = new Uint32Array(whole(4 * count + 8 * written, 4 * row))
  const tops = joinRuns(roofs, 'tops', 'index')
  let [at, more, points] = [0, 4 * count, 0]
  for (const part of parts) {
    if (!part.count) continue
    const { index, corners, rises, edges } = part
    for (let k = 0; k < index.length; k += 3, at += 4) {
      const v = index[k] // the corners of a triangle follow one another
      const own = 2 * v / 3
      let along = edges[own + 1]
      if (edges[own] & 1) {
        along = more / 4
        for (let n = 0; n < 6; n++) table[more + n] = rises[4 * v + 2 * n] | rises[4 * v + 2 * n + 1] << 16
        more += 8
      }
      table[at] = corners[v] + points
      table[at + 1] = corners[v + 1] - corners[v] & 0xffff | corners[v + 2] - corners[v] << 16
      table[at + 2] = edges[own]
      table[at + 3] = along
    }
    points += part.count
    if (spent) free(index, corners, rises, edges)
  }
  return { table, row, count, written, tops }
}

/** That table on the graphics card, for `blockMeshes`; `roofs`: as `roofTable` or `joinRoofs` gives them.
 * `onceTexture`: as `cityOf` takes it. */
export function cutRoofs (roofs, onceTexture = () => {}) {
  const { table, row, count, written } = roofs.table ? roofs : roofTable([{ ...roofs, count: 1 }])
  const { tops } = roofs
  const geometry = new THREE.BufferGeometry()
  geometry.setIndex(inOrder(3 * count))
  usePrepared(geometry, tops)
  const map = texture(table, 'RGBA32UI', row)
  onceTexture(map)
  return { triangles: count, written, bytes: table.byteLength, geometry, map, row: rowUniform(row), dispose () { geometry.dispose(); map.dispose() } }
}

/** The bytes of joined shapes, or of roofs a look cuts up itself, on the graphics card. */
export const bytesOfBlocks = data => ['points', 'stands', 'facts', 'details', 'walls', 'index', 'squares', 'corners', 'rises'].reduce((n, name) => n + (data?.[name]?.byteLength ?? 0), 0)
