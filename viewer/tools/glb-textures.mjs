// The textures of the looks of a GLB (glb/textures/), made from the patterns of the viewer's own looks: the
// cuts of the model look's walls, and the windows, roofs, lane lines and materials of the natural one. A program
// that opens the GLB multiplies a texture with the colour of the vertices, so most are light and nearly grey.
//
//   node viewer/tools/glb-textures.mjs           writes the PNG files and layout.json
//   node viewer/tools/glb-textures.mjs --check   ends with 1 when the files are not what it would write
//
// `layout.json` tells the export (glb/src/pictures.rs) what lies where: of every picture its `lift`, by which a colour
// is multiplied so that the picture gives it back on the whole, and of the fronts where each number of storeys is.
//
// A front repeats along the wall alone. Up the picture lie the walls of one storey, of two and so on, so that a
// house needs one rectangle a wall, and beside them a white spot for all of it that has no pattern.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { deflateSync } from 'node:zlib'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { SIGNATURE, chunk, decodePng } from './png.mjs'
import { CUTS } from '../model-buildings.js'
import { RAIL, TRACK, TRACK_WIDTH_M, linear } from '../model-paint.js'
import { SUN } from '../model-fields.js'
import { LANE_M } from '../lanes.js'
import { canopyPixels, noisePixels } from '../natural-pixels.js'
import { SIZE, asphaltPixels, boughPixels, gravelPixels, hash01, membranePixels, metalPixels, pavingPixels, rockPixels, screePixels, sprayPixels, tilePixels } from '../natural-textures.js'

const folder = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', 'glb', 'textures')

const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v))
const mix = (a, b, t) => a + (b - a) * t
const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t) }
const shown = v => (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055)
const byte = v => Math.round(255 * clamp(shown(clamp(v))))
const light = v => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)

// ------------------------------------------------------------------ pictures from functions

// A picture whose pixels are the mean of 4 x 4 places: at(x, y) gives its light, 0 to 1, a number or three; x and y from
// 0 to 1, y downwards as the rows run.
function drawn (width, height, channels, at, fine = 4) {
  const pixels = new Uint8Array(width * height * channels)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const sum = new Array(channels).fill(0)
      for (let q = 0; q < fine * fine; q++) {
        const v = at((x + (q % fine + 0.5) / fine) / width, (y + (Math.floor(q / fine) + 0.5) / fine) / height)
        for (let c = 0; c < channels; c++) sum[c] += clamp(channels > 1 ? v[c] : v)
      }
      sum.forEach((v, c) => { pixels[(y * width + x) * channels + c] = byte(v / fine ** 2) })
    }
  }
  return { width, height, channels, pixels }
}

// What a colour is multiplied with so that the picture gives it back: one over the mean light of these rows.
function liftOf ({ width, channels, pixels }, from = 0, to = pixels.length / width / channels) {
  let sum = 0
  let count = 0
  for (let k = Math.round(from) * width * channels; k < Math.round(to) * width * channels; k++) { sum += light(pixels[k] / 255); count++ }
  return +(count / sum).toFixed(4)
}

// A tile of a field of light, its brightest places at 1: `at(k)` for a texel of SIZE x SIZE, drawn `less` times smaller.
function tile (at, less) {
  const n = SIZE / less
  const field = new Float64Array(n * n)
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) field[Math.floor(y / less) * n + Math.floor(x / less)] += at(y * SIZE + x) / less ** 2
  const top = Float64Array.from(field).sort()[Math.floor(0.995 * field.length)]
  const picture = { width: n, height: n, channels: 1, pixels: Uint8Array.from(field, v => byte(v / top)) }
  return { ...picture, lift: liftOf(picture) }
}

// ------------------------------------------------------------------ fronts

const WIDE = 64 // pixels of a bay
const PAD = 6 // rows between two walls of the picture
const WHITE = 8 // rows of the white spot, at the foot of the picture

// Lays walls one over another: `walls`: [{ name, metres, ... }], each `metres` high. at(wall, x, up) gives its light at a
// place `up` metres over its foot, x in tiles; beyond its top the wall goes on. `strips`: more of it by its rows.
function front (tiles, height, walls, at, channels, strips = []) {
  const rows = height - WHITE - walls.length * PAD - strips.reduce((n, s) => n + s.rows + PAD, 0)
  const each = Math.floor(rows / walls.reduce((n, w) => n + w.metres, 0) * 64) / 64 // rows of a metre
  let y = 0
  const parts = []
  for (const strip of strips) {
    parts.push({ from: y, to: y + strip.rows, strip })
    y += strip.rows + PAD
  }
  for (const wall of walls) {
    parts.push({ from: y, to: y + wall.metres * each, wall })
    y += wall.metres * each + PAD
  }
  const white = channels > 1 ? [1, 1, 1] : 1
  const picture = drawn(tiles * WIDE, height, channels, (u, v) => {
    const row = v * height
    if (row >= height - WHITE) return white
    // between two walls each goes on for half of the way: the upper one's foot and the lower one's top
    const part = parts.find(({ to }) => row < to + PAD / 2) ?? parts.at(-1)
    if (part.strip) return part.strip.at(u, clamp((row - part.from) / part.strip.rows))
    return at(part.wall, u * tiles, Math.max(0, (part.to - row) / each))
  })
  const at_ = row => +(row / height).toFixed(6)
  return {
    ...picture,
    white: at_(height - WHITE / 2),
    metre: +(each / height).toFixed(8),
    walls: parts.filter(p => p.wall).map(p => ({ ...p.wall, foot: at_(p.to) })),
    strips: parts.filter(p => p.strip).map(p => ({ from: at_(p.from + 0.5), to: at_(p.to - 0.5), lift: liftOf(picture, p.from, p.to) }))
  }
}

/** Storeys over the ground floor a wall of the model look has at most in one piece. */
const MOST = 6
/** The share of a storey that is a plain band under the roof (model.js `cutWall`). */
const BAND = 0.35

// A wall of the model look under a mild sun from the side (model.js `cutFacade`): openings darker, and in them the shade
// beneath the head and along one side.
function modelFront (cut) {
  const walls = Array.from({ length: MOST + 1 }, (_, n) => ({ storeys: n, metres: +(cut.ground + (n + BAND) * cut.storey).toFixed(6) }))
  const lit = 0.5
  const [dark, shade] = [mix(0.24, 0.18, lit), mix(0.16, 0.36, lit)]
  const picture = front(1, 1024, walls, ({ storeys }, x, up) => {
    const shop = up < cut.ground
    const size = shop ? cut.ground : cut.storey
    const storey = shop ? 0 : Math.floor((up - cut.ground) / size)
    if (storey >= storeys && !shop) return 1
    const y = shop ? up / size : (up - cut.ground) / size - storey
    const wide = shop ? cut.shop : cut.wide
    const [from, to] = shop ? [0.10, 0.80] : [cut.from, cut.to]
    const own = Math.abs(x - 0.5) < wide / 2 && y > from && y < to
    if (!own) return 1
    const deep = 0.30 * SUN.y / 0.6 / size
    const side = 0.18 / cut.bay
    const clear = x - 0.5 < wide / 2 - side && y < to - deep
    return 1 - dark - (clear ? 0 : shade)
  }, 1)
  return { ...picture, bays: 1, ground: cut.ground, storey: cut.storey }
}

// ---- natural

/** The kinds of fronts of the natural look (natural-materials.js `buildingVertex`): the height of a storey, the glazed share of
 * a bay and of a storey, and whether the ground floor of a larger house is shops; `wall`: the light of a wall of the kind, against
 * which a pane is dark. */
const NATURAL_FRONTS = {
  house: { storey: 2.8, duty: [0.36, 0.40], shop: false, wall: [0.55, 0.47, 0.37], most: 4 },
  offices: { storey: 3.3, duty: [0.60, 0.50], shop: true, wall: [0.47, 0.43, 0.36], most: 6 },
  balconies: { storey: 3, duty: [0.95, 0.56], shop: true, wall: [0.47, 0.43, 0.36], balcony: true, most: 6 },
  small: { storey: 3.3, duty: [0.34, 0.44], shop: true, wall: [0.47, 0.43, 0.36], most: 6 },
  brick: { storey: 3.4, duty: [0.40, 0.54], shop: true, wall: [0.32, 0.18, 0.12], most: 6 },
  glass: { storey: 3.9, duty: [0.90, 0.80], shop: true, glass: true, most: 6 },
  hall: { storey: 5, duty: [0.55, 0.22], shop: false, wall: [0.45, 0.45, 0.43], most: 3 },
  ribbon: { storey: 3.6, duty: [0.95, 0.46], shop: true, wall: [0.47, 0.43, 0.36], most: 6 }
}
const FOOT = 0.25 // metres of plain wall under the first storey
const BAYS = 4 // of a tile, so that not every window is alike
const LIGHT = 0.9 // what falls on a wall on the whole

function naturalWall (kind, seed, { storeys }, x, up) {
  const { storey, duty, shop, wall, glass, balcony } = NATURAL_FRONTS[kind]
  const row = (up - FOOT) / storey
  const plain = glass ? [0.62, 0.62, 0.62] : [1, 1, 1]
  if (row < 0 || row >= storeys) return plain
  const within = (v, d) => Math.abs(v - Math.floor(v) - 0.5) < d / 2
  const street = shop && storeys > 2 && row < 1
  const seen = street ? within(0.5 * x, 0.90) && within(row + 0.08, 0.74) : within(x, duty[0]) && within(row, duty[1])
  if (!seen) return plain
  // a blind, a dark room, one that catches the sky
  const own = street ? 0.5 : mix(0.5, hash01(Math.floor(x), Math.floor(row), seed), kind === 'ribbon' || kind === 'hall' ? 0.45 : 1)
  const sky = clamp((glass ? 0.46 : 0.34) + 0.05 * row + 0.24 * (own - 0.5))
  const head = 0.5 + 0.5 * duty[1]
  const inside = row - Math.floor(row)
  const shade = !street && inside > head - 0.13 ? 1 - 0.45 * 0.7 : 1
  // (a program without a sky shows none in it: some of its light is in the glass)
  if (glass) return [0, 1, 2].map(c => 1.25 * ((0.34 + 1.05 * sky) * (0.46 + 0.44 * LIGHT) / LIGHT + [0.02, 0.035, 0.05][c] * (0.4 + 1.6 * sky) / 0.22) * shade)
  const blind = 0.16 + 0.50 * smooth(0.74, 0.80, own)
  return [0, 1, 2].map(c => {
    let pane = mix([0.028, 0.036, 0.046][c], [0.26, 0.37, 0.50][c], sky) * (0.60 + 0.40 * LIGHT) / LIGHT / wall[c]
    pane = mix(pane, 0.62, blind)
    if (balcony && !street) pane = 0.55 * pane + 0.22
    pane *= shade
    return street ? mix(pane, 0.066 / LIGHT / wall[c] + 0.30 * pane, 0.75) : pane
  })
}
const naturalWalls = kinds => kinds.flatMap(kind => Array.from({ length: NATURAL_FRONTS[kind].most }, (_, n) => ({ kind, storeys: n + 1, metres: +(FOOT + (n + 1.9) * NATURAL_FRONTS[kind].storey).toFixed(6) })))

// The roof of a small house from eave to eave, laid along the wall's own tile of 8 metres: the half toward the sun, the
// ridge, and the half away from it (natural-materials.js: the two sides told apart as a pitched one's would be).
function roofStrip (pixels, courses) {
  return { rows: 208, at (u, v) {
    const far = v < 0.5 ? 0 : 1
    const row = Math.min(SIZE - 1, Math.floor((far ? 1 - v : v) * courses * SIZE))
    const own = 0.48 + pixels[4 * (row * SIZE + Math.floor(u * SIZE) % SIZE) + 2] / 255
    const tone = 0.62 * own * (far ? 0.80 : 1.18) * (Math.abs(v - 0.5) < 0.008 ? 1.1 : 1)
    return [tone, tone, tone]
  } }
}

function naturalFront (kinds, height, strips = []) {
  const picture = front(BAYS, height, naturalWalls(kinds), (wall, x, up) => naturalWall(wall.kind, 61 + Object.keys(NATURAL_FRONTS).indexOf(wall.kind), wall, x, up), 3, strips)
  return { ...picture, bays: BAYS }
}

// ------------------------------------------------------------------ roads and rails

const ASPHALT = 0.155 // the light of asphalt where a line is 1
/** The roads with lane lines: `lanes` across it, `oneway` or parted in the middle by a whole line; one with two lanes and no
 * whole line has `dashed`. `wide`: the metres it is drawn for. */
export const LANES = [
  { name: 'dashed', wide: 9 },
  ...[2, 4, 6, 8].map(lanes => ({ name: `both-${lanes}`, lanes, wide: 3.4 * lanes + 1 })),
  ...[2, 3, 4, 5, 6].map(lanes => ({ name: `oneway-${lanes}`, lanes, oneway: true, wide: 3.5 * lanes + 1 }))
]
const LONG = 2 // times from one dash to the next, in a picture

// A road across its width and two dashes along (natural-materials.js `laid`), over the wear of asphalt.
function lanesPicture ({ lanes = 2, oneway = false, name, wide }, worn) {
  const half = wide / 2
  const whole = !oneway && name !== 'dashed'
  return drawn(wide > 16 ? 256 : 128, 256, 1, (u, v) => {
    const x = Math.abs(u - 0.5) * wide
    const along = v * LONG
    const dash = Math.abs(along - Math.floor(along) - 0.5) < LANE_M.dash / LANE_M.period / 2
    let line = !oneway && x < 0.17 && (whole || dash)
    if (oneway || whole) {
      const lane = wide / lanes
      const between = Math.min(x, half - 0.5 * lane) + (lanes % 2 ? 0 : 0.5 * lane)
      if (dash && Math.abs((between % lane) - 0.5 * lane) < 0.15) line = true
    }
    const k = Math.floor(v * SIZE) * SIZE + Math.floor((u * wide / 16 % 1) * SIZE)
    const tone = ASPHALT * (0.62 + 0.74 * worn[4 * k + 2] / 255) / 0.99 * (x > half - 0.4 ? 1.16 : 1)
    return line ? mix(tone, 1, 0.85) : tone
  })
}

// ------------------------------------------------------------------ all of them

/** Every picture by its name: { width, height, channels, pixels, lift, ... }. */
export function makeTextures () {
  const out = {}
  for (const cut of CUTS) if (cut.bay) out[`model-${cut.name}`] = modelFront(cut)
  // what is scored or painted on large roofs (model.js `cutRoof`)
  const pen = 0.16
  out['model-seams'] = drawn(128, 4, 1, u => (u * 4.8 < pen ? 0.83 : 1))
  out['model-panels'] = drawn(128, 128, 1, (u, v) => (u * 6 < pen || v * 6 < pen ? 0.83 : 1))
  out['model-plant'] = drawn(256, 256, 1, (u, v) => {
    const box = (x, y, w, h) => Math.max(Math.abs(u - x) - w, Math.abs(v - y) - h)
    const d = Math.min(box(0.40, 0.5, 0.17, 0.22), box(0.74, 0.42, 0.08, 0.14))
    return Math.abs(d) < 0.004 ? 0.76 : d < 0 ? 0.92 : 1
  })
  const [bed, track] = [RAIL, TRACK].map(hex => linear(hex)[1] / 255)
  out['model-rail'] = drawn(64, 4, 1, u => (Math.abs(u - 0.5) * 4.6 < TRACK_WIDTH_M / 2 ? mix(bed, track, 0.75) : bed) / 0.7)

  const [tiles, sheet, worn] = [tilePixels(), metalPixels(), asphaltPixels()]
  out['natural-house'] = naturalFront(['house'], 1024, [roofStrip(tiles, 0.5), roofStrip(sheet, 0.35)])
  out['natural-flats'] = naturalFront(['balconies', 'small'], 1536)
  for (const kind of ['offices', 'brick', 'glass', 'hall', 'ribbon']) out[`natural-${kind}`] = naturalFront([kind], kind === 'hall' ? 512 : 1024)
  const roof = pixels => tile(k => 0.48 + pixels[4 * k + 2] / 255, 2)
  out['natural-membrane'] = roof(membranePixels())
  out['natural-gravel'] = roof(gravelPixels())
  out['natural-sheet'] = roof(sheet)
  for (const road of LANES) out[`natural-${road.name}`] = lanesPicture(road, worn)
  // ballast, sleepers every 0.8 m and two rails, on a bed 4 m wide; four sleepers long
  out['natural-rail'] = drawn(128, 128, 1, (u, v) => {
    const x = Math.abs(u - 0.5) * 4
    const k = Math.floor(v * SIZE / 5) * SIZE + Math.floor(u * SIZE / 4)
    let tone = 0.25 * (0.84 + 0.32 * worn[4 * k + 3] / 255) * (x < 1.5 ? 0.78 : 1)
    if (Math.abs(v * 4 - Math.floor(v * 4) - 0.5) < 0.18 && x < 1.25) tone = mix(tone, 0.33, 0.55)
    return Math.abs(x - 0.75) < 0.08 ? mix(tone, 1, 0.75) : tone
  })
  out['natural-stairs'] = drawn(4, 64, 1, (u, v) => (Math.abs(v * 2 - Math.floor(v * 2) - 0.5) < 0.2 ? 0.62 : 1))
  out['natural-asphalt'] = tile(k => 0.62 + 0.74 * worn[4 * k + 2] / 255, 2)
  out['natural-yard'] = tile(k => 0.50 + 0.82 * worn[4 * k + 2] / 255, 2)
  const slabs = pavingPixels()
  out['natural-paving'] = tile(k => 0.50 + 0.82 * slabs[4 * k + 2] / 255, 2)
  const noise = noisePixels()
  const fine = (k, c) => noise[4 * (Math.floor(k / SIZE / 2) * 256 + Math.floor(k % SIZE / 2)) + c] / 255
  out['natural-grass'] = tile(k => 0.62 + 0.52 * fine(k, 1) + 0.24 * fine(k, 0), 2)
  const crowns = canopyPixels()
  out['natural-woods'] = tile(k => 0.50 + 0.50 * crowns[4 * k] / 255 + 0.34 * fine(k, 1), 2)
  // rock and stones with the light of a high sun from the north-west on their own slopes, for a file has no other relief
  const relief = (pixels, deep) => k => (0.10 + 1.50 * pixels[4 * k + 2] / 255) * clamp(1 + deep * ((pixels[4 * k] - 128) + (pixels[4 * k + 1] - 128)) / 128, 0.35, 1.7)
  out['natural-rock'] = tile(relief(rockPixels(), 0.9), 1)
  out['natural-stones'] = tile(relief(screePixels(), 0.5), 2)
  // two bays of 2.5 m, a lane between two rows of them, 16.5 m in all
  out['natural-bays'] = drawn(64, 192, 1, (u, v) => {
    const r = v * 16.5
    const lane = Math.abs(r - 8.25) < 3.25
    const line = !lane && Math.abs(u * 2 - Math.round(u * 2)) * 2.5 < 0.07
    return line ? 0.85 : ASPHALT * (lane ? 1.10 : 0.92)
  })
  // foliage: how light it is and where it is at all
  for (const [name, pixels] of [['bough', boughPixels()], ['spray', sprayPixels()]]) {
    const n = Math.sqrt(pixels.length / 4)
    const rgba = new Uint8Array(4 * n * n)
    for (let k = 0; k < n * n; k++) {
      const tone = byte((0.30 + 1.10 * pixels[4 * k] / 255) / 1.4)
      rgba.set([tone, tone, tone, pixels[4 * k + 3]], 4 * k)
    }
    out[`natural-${name}`] = { width: n, height: n, channels: 4, pixels: rgba, lift: 1.4 }
  }
  for (const [name, picture] of Object.entries(out)) {
    if (/both|oneway|dashed|rail|bays/.test(name)) picture.lift = +(1 / (name === 'model-rail' ? bed / 0.7 : name === 'natural-rail' ? 0.25 : ASPHALT)).toFixed(4)
    picture.lift ??= 1
  }
  return out
}

/** The text of layout.json. */
export function layoutOf (textures) {
  const entries = Object.entries(textures).map(([name, { width, height, channels, pixels, ...rest }]) => [name, { size: [width, height], ...rest }])
  const lines = entries.map(([name, entry]) => `  ${JSON.stringify(name)}: ${JSON.stringify(entry)}`)
  return `{\n${lines.join(',\n')}\n}\n`
}

/** A picture as a PNG file: every row by the filter that leaves the least. */
export function pngOf ({ width, height, channels, pixels }) {
  const stride = width * channels
  const raw = Buffer.alloc(height * (stride + 1))
  for (let y = 0; y < height; y++) {
    const rows = [0, 1, 2, 4].map(filter => {
      const out = Buffer.alloc(stride)
      let sum = 0
      for (let i = 0; i < stride; i++) {
        const a = i >= channels ? pixels[y * stride + i - channels] : 0
        const b = y ? pixels[(y - 1) * stride + i] : 0
        const c = y && i >= channels ? pixels[(y - 1) * stride + i - channels] : 0
        const [pa, pb, pc] = [Math.abs(b - c), Math.abs(a - c), Math.abs(a + b - 2 * c)]
        const paeth = pa <= pb && pa <= pc ? a : pb <= pc ? b : c
        out[i] = pixels[y * stride + i] - [0, a, b, 0, paeth][filter]
        sum += out[i] > 127 ? 256 - out[i] : out[i]
      }
      return { filter, out, sum }
    })
    const best = rows.reduce((a, b) => (b.sum < a.sum ? b : a))
    raw[y * (stride + 1)] = best.filter
    best.out.copy(raw, y * (stride + 1) + 1)
  }
  const head = Buffer.alloc(13)
  head.writeUInt32BE(width, 0)
  head.writeUInt32BE(height, 4)
  head[8] = 8
  head[9] = { 1: 0, 3: 2, 4: 6 }[channels]
  return Buffer.concat([SIGNATURE, chunk('IHDR', head), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))])
}

/** What of the files is not as the viewer's rules make it now: the names. */
export function differing (textures = makeTextures()) {
  const layout = join(folder, 'layout.json')
  const out = existsSync(layout) && readFileSync(layout, 'utf8').replaceAll('\r\n', '\n') === layoutOf(textures) ? [] : ['layout.json']
  for (const [name, { width, height, channels, pixels }] of Object.entries(textures)) {
    const path = join(folder, `${name}.png`)
    const held = existsSync(path) ? decodePng(readFileSync(path)) : null
    const same = held?.width === width && held.height === height && held.rgba.every((v, k) => {
      const c = k % 4
      return v === (c === 3 && channels < 4 ? 255 : pixels[Math.floor(k / 4) * channels + (channels > 1 ? c : 0)])
    })
    if (!same) out.push(`${name}.png`)
  }
  return out
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const textures = makeTextures()
  if (process.argv.includes('--check')) {
    const other = differing(textures)
    console.log(other.length ? `not as the viewer's rules make them: ${other.join(', ')}` : 'all as the viewer\'s rules make them')
    process.exitCode = other.length ? 1 : 0
  } else {
    mkdirSync(folder, { recursive: true })
    let all = 0
    for (const [name, picture] of Object.entries(textures)) {
      const file = pngOf(picture)
      all += file.length
      writeFileSync(join(folder, `${name}.png`), file)
      console.log(`${name}.png ${picture.width} x ${picture.height}, ${file.length} bytes, lift ${picture.lift}`)
    }
    writeFileSync(join(folder, 'layout.json'), layoutOf(textures))
    console.log(`${Object.keys(textures).length} pictures, ${all} bytes`)
  }
}
