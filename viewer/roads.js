// The roads and rails on the ground as one geometry for all the looks. The looks draw the same
// lines and differ in how wide: the plain one by what the file states, the others by the room a
// road has beside its neighbours (road-room.js), with a wider bed under the rails. A vertex
// stands where the natural look has it and carries how far the other two have it from there; the
// vertex shader moves it (paints.js `painted`). A face under an edge that lies elsewhere in
// another look is there once for each, and drawn by the looks it names.

import { edgeStates, halfWidth, miters } from './segments.js'

/** The looks by their bit in a vertex's second byte: 1, 2, 4. */
export const LOOKS = ['natural', 'model', 'plain']
const ALL = 7
/** The bits of the two that draw the fitted roads. */
export const FITTED = 3
/** Metres in a step of the two ways a vertex carries, east and scene z. */
export const ASIDE_M = 1 / 256
const step = m => Math.max(-32767, Math.min(32767, Math.round(m / ASIDE_M)))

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
  let last = -1
  let was = null
  return ({ f, style, oneway, edges, heights, first, v0, from, to, end }) => {
    if (f !== last) {
      last = f
      const spans = unfitted.spans.get(f)
      was = spans && edgeStates({ ...unfitted.layer, joined: null, columns: { spans: { [f]: spans } } }, f)
    }
    const state = edges[from]
    // a flat map's ribbons turn at the ends of a stretch as if they went on
    const { x, y } = unfitted.layer
    const next = (goes, v) => (flat && goes ? [x[v0 + v] * unit, y[v0 + v] * unit] : null)
    const line = half => ({ half, shift: null, before: next(from > first, from - 1), after: next(to < end - 1, to + 1) })
    const own = line(natural(style, halfWidth(style, state, oneway)))
    const widths = { ...style, width: model(style) }
    const other = halfWidth(widths, state, oneway)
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

// The left and right edge of a line at every point: { lx, ly, rx, ry }.
function edgesOf ({ half, shift, before, after }, { xs, ys, vertexAt }) {
  const n = xs.length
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
  const m = before || after
    ? miters([...(before ? [before[0]] : []), ...px, ...(after ? [after[0]] : [])], [...(before ? [before[1]] : []), ...py, ...(after ? [after[1]] : [])])
    : miters(px, py)
  const out = { lx: new Float64Array(n), ly: new Float64Array(n), rx: new Float64Array(n), ry: new Float64Array(n) }
  for (let i = 0; i < n; i++) {
    const { x, y, scale } = m[i + lead]
    out.lx[i] = px[i] + x * scale * half
    out.ly[i] = py[i] + y * scale * half
    out.rx[i] = px[i] - x * scale * half
    out.ry[i] = py[i] - y * scale * half
  }
  return out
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

/**
 * A ribbon on the ground for all the looks: as segments.js `strip` or, with `level`, as its
 * `levelRibbon`. `line`: { xs, ys, vertexAt, hs, pulls }, the last two with `level`; `looks`:
 * three lines of `widthsOf`; `kind` and `face`: kinds of paints.js. Returns the number of faces.
 */
export function sharedRibbon (buffer, line, looks, kind, face, cls, level = null) {
  const { xs, ys, hs, pulls, vertexAt } = line
  const n = xs.length
  const edges = []
  looks.forEach((look, k) => edges.push(looks.indexOf(look) < k ? edges[looks.indexOf(look)] : edgesOf(look, line)))
  const [own, model, plain] = edges
  const cells = level?.cellAt ? new Uint32Array(n) : null
  if (cells) for (let e = 0; e + 1 < vertexAt.length; e++) cells.fill(level.cellAt((xs[vertexAt[e]] + xs[vertexAt[e + 1]]) / 2, (ys[vertexAt[e]] + ys[vertexAt[e + 1]]) / 2), vertexAt[e], vertexAt[e + 1])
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
  at = buffer.index.more(6 * (n - 1))
  const index = buffer.index.list
  for (let i = 0, l0 = base; i < n - 1; i++, at += 6, l0 += 2) {
    index[at] = l0
    index[at + 1] = index[at + 3] = l0 + 1
    index[at + 2] = index[at + 5] = l0 + 2
    index[at + 4] = l0 + 3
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
  // the looks whose edges are the same draw one face
  const groups = [...new Set(edges)].map(edge => [edge, edges.reduce((bits, e, k) => bits | (e === edge ? 1 << k : 0), 0)])
  for (const [edge, bits] of groups) {
    for (const [ex, ey] of [[edge.lx, edge.ly], [edge.rx, edge.ry]]) {
      let ground = level.groundAt(ex[0], ey[0])
      for (let i = 1; i < n; i++) {
        const to = level.groundAt(ex[i], ey[i])
        if (!(Math.max(Math.abs(hs[i - 1] - ground), Math.abs(hs[i] - to)) <= level.face)) {
          const q = buffer.next
          buffer.next += 4
          let p = buffer.positions.more(12)
          const places = buffer.positions.list
          places[p] = places[p + 3] = ex[i - 1]
          places[p + 6] = places[p + 9] = ex[i]
          places[p + 1] = hs[i - 1]
          places[p + 4] = ground
          places[p + 7] = to
          places[p + 10] = hs[i]
          places[p + 2] = places[p + 5] = -ey[i - 1]
          places[p + 8] = places[p + 11] = -ey[i]
          p = buffer.colours.more(12)
          const kinds = buffer.colours.list
          for (let k = 0; k < 4; k++, p += 3) {
            kinds[p] = face
            kinds[p + 1] = bits
          }
          buffer.asides.more(16) // it lies where these looks have it
          p = buffer.pulls.more(4)
          buffer.pulls.list[p] = buffer.pulls.list[p + 1] = pulls[i - 1]
          buffer.pulls.list[p + 2] = buffer.pulls.list[p + 3] = pulls[i]
          buffer.index.push3(q, q + 1, q + 2)
          buffer.index.push3(q, q + 2, q + 3)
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
