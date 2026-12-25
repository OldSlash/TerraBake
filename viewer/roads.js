// The roads and rails on the ground as one geometry for all the looks. The looks draw the same
// lines and differ in how wide: the plain one by what the file states, the others by the room a
// road has beside its neighbours (road-room.js), with a wider bed under the rails. A vertex
// stands where the natural look has it and carries how far the other two have it from there; the
// vertex shader moves it (paints.js `painted`). A face under an edge that lies elsewhere in
// another look is there once for each, and drawn by the looks it names.

import { free } from './free.js'
import { Recent } from './grow.js'
import { edgeStates, halfWidth, mitersInto, newMiters } from './segments.js'

/** The looks by their bit in a vertex's second byte: 1, 2, 4. */
export const LOOKS = ['natural', 'model', 'plain']
const ALL = 7
/** The bits of the two that draw the fitted roads. */
export const FITTED = 3
/** Metres in a step of the two ways a vertex carries, east and scene z. */
export const ASIDE_M = 1 / 256
const step = m => Math.max(-32767, Math.min(32767, Math.round(m / ASIDE_M)))

/** What the plain look has of a feature that road-room.js changed: its edges as they were, or null. */
export function edgesBefore (unfitted) {
  const known = new Recent()
  return f => {
    const spans = unfitted.spans.get(f)
    if (!spans) return null
    let was = known.get(f)
    if (!was) known.set(f, was = edgeStates(unfitted.layer, f, spans, null))
    return was
  }
}

/** The looks as joints.js takes them, with the same arguments. */
export function looksOf ({ natural, model, unfitted, unit }) {
  const before = edgesBefore(unfitted)
  const wide = new WeakMap() // the styles of the model look by those of the classes
  const styled = style => {
    let own = wide.get(style)
    if (!own) wide.set(style, own = { ...style, width: model(style) })
    return own
  }
  return [
    { half: (style, state, oneway) => natural(style, halfWidth(style, state, oneway)) },
    { half: (style, state, oneway) => halfWidth(styled(style), state, oneway) },
    { half: (style, state, oneway, f, e) => halfWidth(style, before(f)?.[e] ?? state, oneway), at: v => unfitted.at.get(v)?.map(c => c * unit), own: f => unfitted.spans.has(f) }
  ]
}

/**
 * How wide and where every look has a stretch: a function of { f, style, oneway, edges, heights,
 * first, v0, from, to, end } (segments.js `segmentPart`: the vertices `from` to `to`, both
 * included, of a part of `end` vertices whose first is `first` of the feature's) giving three
 * lines { half, shift, before, after } in the order of LOOKS, the same object where they are the
 * same. `natural` and `model` take a style and a half width or a style and give the look's half
 * width or width; `unfitted`: what road-room.js changed, for the plain look; `flat`: a map without
 * a ground.
 */
export function widthsOf ({ natural, model, unfitted, unit, flat = false }) {
  const before = edgesBefore(unfitted)
  const wide = new WeakMap() // the styles of the model look by those of the classes
  const styled = style => {
    let own = wide.get(style)
    if (!own) wide.set(style, own = { ...style, width: model(style) })
    return own
  }
  return ({ f, style, oneway, edges, heights, first, v0, from, to, end }) => {
    const was = before(f)
    const state = edges[from]
    if (!was && !flat) {
      // as most are: one line, as wide as each look has it
      const stated = halfWidth(style, state, oneway)
      const own = { half: natural(style, stated), shift: null, before: null, after: null }
      const half = halfWidth(styled(style), state, oneway)
      const other = Math.abs(half - own.half) < ASIDE_M ? own : { half, shift: null, before: null, after: null }
      const plain = Math.abs(own.half - stated) < ASIDE_M ? own : Math.abs(other.half - stated) < ASIDE_M ? other : { half: stated, shift: null, before: null, after: null }
      return [own, other, plain]
    }
    // a flat map's ribbons turn at the ends of a stretch as if they went on
    const { x, y } = unfitted.layer
    const next = (goes, v) => (flat && goes ? [x[v0 + v] * unit, y[v0 + v] * unit] : null)
    const line = half => ({ half, shift: null, before: next(from > first, from - 1), after: next(to < end - 1, to + 1) })
    const own = line(natural(style, halfWidth(style, state, oneway)))
    const other = halfWidth(styled(style), state, oneway)
    const lines = [own, Math.abs(other - own.half) < ASIDE_M ? own : line(other)]
    const plain = line(halfWidth(style, was ? was[from] : state, oneway))
    if (was) {
      // where the plain look goes on past an end with the same width, it turns there as it did
      const same = e => ['tunnel', 'bridge', 'enclosed', 'width', 'order'].every(key => was[e][key] === was[from][key])
      const at = v => (unfitted.at.get(v0 + v) ?? [x[v0 + v], y[v0 + v]]).map(c => c * unit)
      const lies = e => !heights[e] && !heights[e + 1]
      if (from > first && (flat || (same(from - 1) && lies(from - 1)))) plain.before = at(from - 1)
      if (to < end - 1 && (flat || (same(to) && lies(to)))) plain.after = at(to + 1)
      for (let v = from; v <= to; v++) {
        const place = unfitted.at.get(v0 + v)
        if (!place) continue
        plain.shift ??= Array.from({ length: to - from + 1 }, () => [0, 0])
        plain.shift[v - from] = [(place[0] - x[v0 + v]) * unit, (place[1] - y[v0 + v]) * unit]
      }
    }
    const like = lines.find(l => Math.abs(l.half - plain.half) < ASIDE_M)
    lines.push(like && !plain.shift && (!was || flat || (!plain.before && !plain.after)) ? like : plain)
    return lines
  }
}

/** The left and right edge of a line at every point, `lx`, `ly`, `rx`, `ry`, for its `n` points; whether its last end is
 * cut, `slanted`; and `cores`, null or for each end null or the corners [l, r] of its own width where it begins
 * wider. The lists are used again. */
export class Edges {
  constructor () { Object.assign(this, { n: 0, lx: new Float64Array(64), ly: new Float64Array(64), rx: new Float64Array(64), ry: new Float64Array(64), slanted: false, cores: null }) }

  room (n) {
    this.n = n
    if (this.lx.length < n) for (const key of ['lx', 'ly', 'rx', 'ry']) this[key] = new Float64Array(2 * n)
  }

  // from the corners of an end, that of point `i`, the edges go straight to the next cross-section, that of `to`; where the line
  // turns so sharply there that its corners are cut short, on along its own edges, `half` metres from its middle
  straighten ({ xs, ys }, half, { l, r }, i, to) {
    const { lx, ly, rx, ry } = this
    const long = Math.hypot(xs[to] - xs[i], ys[to] - ys[i]) || 1
    const by = to > i ? 1 : -1
    let [ax, ay, bx, by1] = [lx[to], ly[to], rx[to], ry[to]]
    const [nx, ny] = [-by * (ys[to] - ys[i]) / long, by * (xs[to] - xs[i]) / long]
    const [mx, my] = [(ax + bx) / 2, (ay + by1) / 2]
    if ((ax - mx) * nx + (ay - my) * ny < half - 0.01) [ax, ay, bx, by1] = [mx + half * nx, my + half * ny, mx - half * nx, my - half * ny]
    for (let k = i; k !== to; k += by) {
      const t = Math.hypot(xs[k] - xs[i], ys[k] - ys[i]) / long
      lx[k] = l[0] + t * (ax - l[0])
      ly[k] = l[1] + t * (ay - l[1])
      rx[k] = r[0] + t * (bx - r[0])
      ry[k] = r[1] + t * (by1 - r[1])
    }
  }

  // The corners of an end's own width in the place of the wider ones it begins with, or these again.
  swapCore (end) {
    const core = this.cores?.[end]
    if (!core) return
    const { lx, ly, rx, ry } = this
    const i = end ? this.n - 1 : 0
    const [l, r] = core
    this.cores[end] = [[lx[i], ly[i]], [rx[i], ry[i]]]
    ;[lx[i], ly[i], rx[i], ry[i]] = [...l, ...r]
  }
}

/** Fills `out` for a look of a line. `start` and `end`: { l, r, slant }, the corners of an end that is cut (joints.js),
 * with those of its own width { nl, nr } where it begins wider. */
export function edgesOf ({ half, shift = null, before = null, after = null, start = null, end = null }, line, out = new Edges()) {
  const { xs, ys, vertexAt } = line
  const n = xs.length
  out.room(n)
  let [px, py] = [xs, ys]
  if (shift) {
    px = xs.slice()
    py = ys.slice()
    for (let e = 0; e + 1 < vertexAt.length; e++) {
      const [a, b] = [vertexAt[e], vertexAt[e + 1]]
      const length = Math.hypot(xs[b] - xs[a], ys[b] - ys[a]) || 1
      for (let i = a; i <= b; i++) {
        const t = Math.hypot(xs[i] - xs[a], ys[i] - ys[a]) / length
        px[i] = xs[i] + shift[e][0] + t * (shift[e + 1][0] - shift[e][0])
        py[i] = ys[i] + shift[e][1] + t * (shift[e + 1][1] - shift[e][1])
      }
    }
  }
  const lead = before ? 1 : 0
  // most looks have the line itself, whose miters are worked out once
  const own = !shift && !before && !after
  const m = own
    ? (line.turns ??= mitersInto(LINE, px, py))
    : mitersInto(OTHER, before || after ? [...(before ? [before[0]] : []), ...px, ...(after ? [after[0]] : [])] : px, before || after ? [...(before ? [before[1]] : []), ...py, ...(after ? [after[1]] : [])] : py)
  const { lx, ly, rx, ry } = out
  const { x, y } = m
  for (let i = 0; i < n; i++) {
    const ox = x[i + lead] * half
    const oy = y[i + lead] * half
    lx[i] = px[i] + ox
    ly[i] = py[i] + oy
    rx[i] = px[i] - ox
    ry[i] = py[i] - oy
  }
  if (start) out.straighten(line, half, start, 0, vertexAt[1])
  if (end) out.straighten(line, half, end, n - 1, vertexAt[vertexAt.length - 2])
  out.slanted = Boolean(end?.slant)
  out.cores = start?.nl || end?.nl ? [start, end].map(cut => (cut?.nl ? [cut.nl, cut.nr] : null)) : null
  return out
}
const [LINE, OTHER] = [newMiters(), newMiters()]
const NONE = [false, false]

/** The two triangles of a ribbon after the pair of vertices at `l0`. A shader takes the way and the width
 * of the ribbon from their last vertex (thin.js `vRibbon`), which is one of the pair after, or, where
 * that one is the slanted end of the ribbon, of the pair before. */
export function piece (buffer, l0, slanted = false) {
  if (slanted) {
    buffer.index.push3(l0 + 1, l0 + 2, l0)
    buffer.index.push3(l0 + 3, l0 + 2, l0 + 1)
    return
  }
  buffer.index.push3(l0, l0 + 1, l0 + 2)
  buffer.index.push3(l0 + 1, l0 + 3, l0 + 2)
}

/** The triangles of the ends of a ribbon that begin wider than it is, of the pair of vertices before its
 * first at `base` and of the one after its last of `n`: its corners on one side alone, so that no line is
 * drawn there. `put` is called for the two of an end with the piece they lie beside. */
export function wedges (buffer, base, n, [start, end], put) {
  for (const [there, wide, narrow, next, at] of [[start, base - 2, base, base + 2, 0], [end, base + 2 * n, base + 2 * n - 2, base + 2 * n - 4, n - 2]]) {
    if (!there) continue
    buffer.index.push3(wide, narrow, next)
    buffer.index.push3(wide + 1, next + 1, narrow + 1)
    put(at)
  }
}

/** The decks, ramps and trenches of the natural look with those of the model look beside them, from
 * the same lines: `body` with the ways its vertices go to become those of `other`. */
export function besideBodies (body, other) {
  const asides = new Int16Array(body.positions.length / 3 * 4)
  for (let v = 0; 4 * v < asides.length; v++) {
    asides[4 * v] = step(other.positions[3 * v] - body.positions[3 * v])
    asides[4 * v + 1] = step(other.positions[3 * v + 2] - body.positions[3 * v + 2])
  }
  return { ...body, asides }
}

const EDGES = [new Edges(), new Edges(), new Edges()]
/**
 * A ribbon on the ground for all the looks: as segments.js `strip` or, with `level`, as its
 * `levelRibbon`. `line`: { xs, ys, vertexAt, hs, pulls }, the last two with `level`; `looks`:
 * three lines of `widthsOf`; `kind` and `face`: kinds of paints.js. `level.cut`: the least gap of a face up
 * to the ground, where it is another than `level.face`. Returns the number of faces.
 */
export function sharedRibbon (buffer, line, looks, kind, face, cls, level = null) {
  const { xs, ys, hs, pulls, vertexAt } = line
  const n = xs.length
  const edges = [edgesOf(looks[0], line, EDGES[0]), null, null]
  edges[1] = looks[1] === looks[0] ? edges[0] : edgesOf(looks[1], line, EDGES[1])
  edges[2] = looks[2] === looks[0] ? edges[0] : looks[2] === looks[1] ? edges[1] : edgesOf(looks[2], line, EDGES[2])
  const [own, model, plain] = edges
  const cells = level?.cellAt ? new Uint32Array(n) : null
  if (cells) for (let e = 0; e + 1 < vertexAt.length; e++) cells.fill(level.cellAt((xs[vertexAt[e]] + xs[vertexAt[e + 1]]) / 2, (ys[vertexAt[e]] + ys[vertexAt[e + 1]]) / 2), vertexAt[e], vertexAt[e + 1])
  // an end that begins as wide as the way before keeps its own strip, on which the lines of a road are
  // drawn, and a wedge on either side
  const wedged = edges.some(({ cores }) => cores) ? [0, 1].map(k => edges.some(({ cores }) => cores?.[k])) : NONE
  const swap = k => edges.forEach((edge, n) => { if (edges.indexOf(edge) === n) edge.swapCore(k) })
  // the two vertices of one point, as the edges are then
  const pair = i => {
    const y = level ? hs[i] : 0
    buffer.next += 2
    buffer.positions.push3(own.lx[i], y, -own.ly[i])
    buffer.positions.push3(own.rx[i], y, -own.ry[i])
    for (let k = 0; k < 2; k++) buffer.colours.push3(kind, ALL, 0)
    const at = buffer.asides.more(8)
    const asides = buffer.asides.list
    for (const [other, k] of [[model, at], [plain, at + 2]]) {
      asides[k] = step(other.lx[i] - own.lx[i])
      asides[k + 1] = step(own.ly[i] - other.ly[i])
      asides[k + 4] = step(other.rx[i] - own.rx[i])
      asides[k + 5] = step(own.ry[i] - other.ry[i])
    }
    if (level) buffer.pulls.push2(pulls[i], pulls[i])
  }
  if (wedged[0]) pair(0)
  for (const k of [0, 1]) if (wedged[k]) swap(k)
  // The longest loops of the opening: the numbers are written straight into the lists. The left and the
  // right vertex of every point.
  const base = buffer.next
  buffer.next += 2 * n
  let at = buffer.positions.more(6 * n)
  const positions = buffer.positions.list
  for (let i = 0; i < n; i++, at += 6) {
    positions[at] = own.lx[i]
    positions[at + 2] = -own.ly[i]
    positions[at + 3] = own.rx[i]
    positions[at + 5] = -own.ry[i]
    if (level) positions[at + 1] = positions[at + 4] = hs[i]
  }
  at = buffer.colours.more(6 * n)
  const colours = buffer.colours.list
  for (let i = 0; i < 2 * n; i++, at += 3) {
    colours[at] = kind
    colours[at + 1] = ALL
  }
  // the ways to where the two others have it, 0 where they have it in the same place
  at = buffer.asides.more(8 * n)
  const asides = buffer.asides.list
  for (const [other, first] of [[model, at], [plain, at + 2]]) {
    if (other === own) continue
    for (let i = 0, k = first; i < n; i++, k += 8) {
      asides[k] = step(other.lx[i] - own.lx[i])
      asides[k + 1] = step(own.ly[i] - other.ly[i])
      asides[k + 4] = step(other.rx[i] - own.rx[i])
      asides[k + 5] = step(own.ry[i] - other.ry[i])
    }
  }
  if (level) {
    at = buffer.pulls.more(2 * n)
    const list = buffer.pulls.list
    for (let i = 0; i < n; i++, at += 2) list[at] = list[at + 1] = pulls[i]
  }
  if (wedged[0] || wedged[1]) {
    for (const k of [0, 1]) if (wedged[k]) swap(k)
    if (wedged[1]) pair(n - 1)
    wedges(buffer, base, n, wedged, (at) => {
      buffer.cls.push2(cls, cls)
      if (cells) buffer.cells.push2(cells[at], cells[at])
    })
  }
  at = buffer.index.more(6 * (n - 1))
  const index = buffer.index.list
  for (let i = 0, l0 = base; i < n - 1; i++, at += 6, l0 += 2) {
    index[at] = l0
    index[at + 1] = index[at + 3] = l0 + 1
    index[at + 2] = index[at + 5] = l0 + 2
    index[at + 4] = l0 + 3
  }
  if (own.slanted) {
    // as `piece`
    const l0 = base + 2 * (n - 2)
    index.set([l0 + 1, l0 + 2, l0, l0 + 3, l0 + 2, l0 + 1], at - 6)
  }
  at = buffer.cls.more(2 * (n - 1))
  buffer.cls.list.fill(cls, at, at + 2 * (n - 1))
  if (cells) {
    at = buffer.cells.more(2 * (n - 1))
    const list = buffer.cells.list
    for (let i = 0; i < n - 1; i++, at += 2) list[at] = list[at + 1] = cells[i]
  }
  if (!level) return 0
  let faces = 0
  const { face: over, cut: under = over } = level
  // the looks whose edges are the same draw one face
  for (let k = 0; k < 3; k++) {
    const edge = edges[k]
    if (edges.indexOf(edge) < k) continue
    const bits = (1 << k) | (k < 2 && edges[2] === edge ? 4 : 0) | (k < 1 && edges[1] === edge ? 2 : 0)
    for (let side = 0; side < 2; side++) {
      const ex = side ? edge.rx : edge.lx
      const ey = side ? edge.ry : edge.ly
      // the two vertices of a face at a point, on the road and on the ground; the next face goes on from them
      const post = (i, ground) => {
        const q = buffer.next
        buffer.next += 2
        buffer.positions.push3(ex[i], hs[i], -ey[i])
        buffer.positions.push3(ex[i], ground, -ey[i])
        for (let k = 0; k < 2; k++) buffer.colours.push3(face, bits, 0)
        buffer.asides.more(8) // it lies where these looks have it
        buffer.pulls.push2(pulls[i], pulls[i])
        return q
      }
      let ground = level.groundAt(ex[0], ey[0])
      let last = -1 // the post the face before ends at
      for (let i = 1; i < n; i++) {
        const to = level.groundAt(ex[i], ey[i])
        if (Math.max(hs[i - 1] - ground, hs[i] - to) <= over && Math.max(ground - hs[i - 1], to - hs[i]) <= under) last = -1
        else {
          const from = last < 0 ? post(i - 1, ground) : last
          last = post(i, to)
          buffer.index.push3(from, from + 1, last + 1)
          buffer.index.push3(from, last + 1, last)
          buffer.cls.push2(cls, cls)
          if (cells) buffer.cells.push2(cells[i - 1], cells[i - 1])
          faces++
        }
        ground = to
      }
    }
  }
  return faces
}

// ------------------------------------------------ a vertex in sixteen bytes
//
// On a map drawn light the ribbons and the decks, which are half of all vertices, take four whole numbers a
// vertex in place of 28 bytes: its place on a grid of a centimetre or two that all of them share, so that
// what meets still meets; its pull, rounded up; its kind, looks and rank; and the ways to the other looks.
// `SPOTS` is how a shader reads them.

const SPOT = 4
const ACROSS = 2 ** 20 - 1 // steps of the grid east and south
const UPWARD = 2 ** 16 - 1
const BESIDE_M = 100 // how far around the map
const UNDER_M = 150 // and how far under and over its ground anything lies
const OVER_M = 500
const PULL_M = 64
const WAY_M = 1 / 64

// The finest step, a half, a quarter or so of a metre, of which so many go into `count`.
const stepFor = (metres, count) => {
  let step = 1 / 128
  while (metres / step > count) step *= 2
  return step
}

/** The grid of a map: { low: its corner west, down and north, step: along and up }, in metres. `extent`: west,
 * south, east, north; `heights`: those of its ground, or null. */
export function spotGrid ([west, south, east, north], heights = null) {
  let [least, most] = heights?.length ? [Infinity, -Infinity] : [0, 0]
  for (const h of heights ?? []) {
    if (h < least) least = h
    if (h > most) most = h
  }
  const step = stepFor(Math.max(east - west, north - south) + 2 * BESIDE_M, ACROSS)
  const rise = stepFor(most - least + UNDER_M + OVER_M, UPWARD)
  const down = (v, by) => Math.floor(v / by) * by
  return { low: [down(west - BESIDE_M, step), down(least - UNDER_M, rise), down(-north - BESIDE_M, step)], step: [step, rise] }
}

/** Packed ribbons or decks with such vertices, with one more before the first and after the last (thin.js); the
 * arrays they are made of are let go of. */
export function packSpots (data, { low, step }) {
  if (!data.triangles) return data
  const { positions, colours, pulls, asides, ...rest } = data
  const count = positions.length / 3
  const spots = new Uint32Array(SPOT * (count + 2))
  const on = (v, from, by, most) => Math.max(0, Math.min(most, Math.round((v - from) / by)))
  const way = v => Math.max(-2047, Math.min(2047, Math.round(v * ASIDE_M / WAY_M))) & 0xfff
  for (let i = 0, p = 0, n = SPOT; i < count; i++, p += 3, n += SPOT) {
    const x = on(positions[p], low[0], step[0], ACROSS)
    const y = on(positions[p + 1], low[1], step[1], UPWARD)
    const z = on(positions[p + 2], low[2], step[0], ACROSS)
    const pull = pulls ? Math.min(255, Math.ceil(255 * Math.sqrt(pulls[i] / PULL_M))) : 0
    spots[n] = x | z << 20
    spots[n + 1] = z >>> 12 | y << 8 | pull << 24
    spots[n + 2] = colours[p] | colours[p + 1] << 7 | colours[p + 2] << 10
    if (asides) {
      const a = 4 * i
      spots[n + 2] |= way(asides[a + 3]) << 20
      spots[n + 3] = way(asides[a]) | way(asides[a + 1]) << 12 | way(asides[a + 2]) << 24
      spots[n + 2] |= way(asides[a + 2]) >>> 8 << 16
    }
  }
  free(positions, colours, pulls, asides)
  return { ...rest, spots, spotGrid: { low, step }, beside: true }
}

/** What a shader reads such vertices by: `spotPlace`, its place; `spotCode`, what stands in place of its
 * colour, 0 to 255 each; `spotWay`, the way to where a look has it. */
export const SPOTS = `
attribute uvec4 spot;
attribute uvec4 spotBefore;
attribute uvec4 spotAfter;
uniform vec3 spotLow;
uniform vec2 spotStep;
vec3 spotPlace (uvec4 s) { return spotLow + spotStep.xyx * vec3(float(s.x & 0xfffffu), float(s.y >> 8 & 0xffffu), float(s.x >> 20 | (s.y & 0xffu) << 12)); }
vec3 spotCode (uvec4 s) { return vec3(float(s.z & 127u), float(s.z >> 7 & 7u), float(s.z >> 10 & 63u)); }
float spotPull () { float p = float(spot.y >> 24) / 255.; return p * p * ${PULL_M.toFixed(1)}; }
float spotSigned (uint v) { return float(int(v << 20) >> 20) * ${WAY_M.toFixed(8)}; }
vec3 spotWayModel (uvec4 s) { return vec3(spotSigned(s.w), 0., spotSigned(s.w >> 12)); }
vec3 spotWayPlain (uvec4 s) { return vec3(spotSigned(s.w >> 24 | (s.z >> 16 & 15u) << 8), 0., spotSigned(s.z >> 20)); }
`
