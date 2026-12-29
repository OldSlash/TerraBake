// What the data say of a bridge beside its lines: how it is built and where its supports stand (the spans of kind
// `structure` and the road points `bridge_support` of the city file). A bridge of arches gets its body here: low ones side
// walls with a row of openings and thick piers, high ones ribs with posts up to the deck. Where supports are mapped the
// piers stand there. Pure functions over the decks of piers.js, tested under Node.

import { vertex } from './segments.js'

const [ARCH, HUMPBACK, BEAM, , SUSPENSION, CABLE, MASONRY, STEEL] = [1, 2, 3, 4, 5, 6, 7, 8] // the codes of the format
/** Starting values, in metres where nothing else is said. */
export const ARCHES = {
  span: 2.5, // of the height of the deck: how long an arch is where no supports are mapped
  steel: 5, // the same of steel or concrete
  least: 6, // and at least
  low: 1.5, // with less room beneath a deck there is no arch
  masonry: 30, // the longest of old stone
  open: 60, // a bridge with an arch longer than this has ribs with posts, any other side walls
  high: 20, // a bridge higher than this over water wider than an arch is of steel, whatever the data say
  beam: 2.75, // of its height: the step between the piers of a beam bridge on land
  storey: 8 // between the columns of a deck that stands on another of the same bridge
}
const STEP = 2.5 // between the places along a bridge that are looked at
const CELL = 40
const WIDE = 80 // m, of the wider squares that tell where there are none
const BESIDE = 3 // from the edge of a deck a mapped support is still its own
const isArch = structure => structure === ARCH || structure === HUMPBACK || structure === MASONRY || structure === STEEL
const clamp = (v, low, high) => Math.max(low, Math.min(high, v))

/** The step between the piers of a deck on land: a high beam bridge has them farther apart. */
export const stepOf = (structure, step, clear) => (structure === BEAM ? Math.max(step, ARCHES.beam * clear) : step)

/**
 * The bridges the data say something of. `decks`: { from, to, structure, cls, tone, thick }, the runs of edges in `all`
 * (`size` numbers each: x, y of both ends and the height of the deck at both); `supports`: [x, y, kind] in metres;
 * `across` (edge, x, y, dx, dy, top) -> how far the whole deck reaches to the right and the left; `groundAt`, `isWet`;
 * `free` (x, y, under, bottom): whether a pier may stand there; `put` (edge, share of it, wet) puts a pier under a
 * plain deck; `storey` (x, y, dx, dy, low, high) the height of the highest deck that runs along there between two heights, or undefined. The bodies of the arches go into `buffer`. Returns `held` (x, y, top): whether the bridge there has its supports.
 */
export function bridgesOf (decks, all, size, { supports, across, groundAt, isWet, free, put, storey, buffer }) {
  const bodies = new Map() // by squares: the places along the bridges that are done
  const keyOf = (x, y) => Math.floor(x / CELL) * 1000003 + Math.floor(y / CELL)
  const held = (x, y, top, more = 0.3) => {
    for (const ox of [-CELL / 2, CELL / 2]) {
      for (const oy of [-CELL / 2, CELL / 2]) {
        for (const p of bodies.get(keyOf(x + ox, y + oy)) ?? []) {
          const ex = x - p.x
          const ey = y - p.y
          const c = ey * p.dx - ex * p.dy
          if (Math.abs(p.top - top) < 1 && Math.abs(ex * p.dx + ey * p.dy) < STEP && c > p.right - more && c < p.left + more) return true
        }
      }
    }
    return false
  }
  // Whether any of these places lies within so many metres of one, or not much farther.
  const wide = new Set()
  held.near = (x, y, reach) => {
    if (wide.size) for (let gx = Math.floor((x - reach) / WIDE); gx <= (x + reach) / WIDE; gx++) for (let gy = Math.floor((y - reach) / WIDE); gy <= (y + reach) / WIDE; gy++) if (wide.has(gx * 1000003 + gy)) return true
    return false
  }
  const hold = p => {
    wide.add(Math.floor(p.x / WIDE) * 1000003 + Math.floor(p.y / WIDE))
    const key = keyOf(p.x, p.y)
    if (!bodies.has(key)) bodies.set(key, [])
    bodies.get(key).push(p)
  }
  const near = new Set(supports.flatMap(([x, y]) => [-1, 0, 1].flatMap(i => [-1, 0, 1].map(j => keyOf(x + i * CELL, y + j * CELL)))))
  const told = decks.filter(d => {
    if (d.from === d.to) return false
    if (isArch(d.structure) || d.structure === SUSPENSION || d.structure === CABLE) return true
    if (near.size) for (let k = d.from; k < d.to; k += size) if (near.has(keyOf(all[k], all[k + 1])) || near.has(keyOf(all[k + 2], all[k + 3]))) return true
    return false
  })
  for (const chain of chainsOf(told, all, size)) {
    const { structure, cls, tone } = chain[0].deck
    const places = placesOf(chain, all, size)
    for (const p of places) {
      // and how thick the lines at the two edges are, on whose undersides the sides of a body end
      [p.right, p.left, p.liftRight, p.liftLeft] = across(p.edge, p.x, p.y, p.dx, p.dy, p.top)
      p.liftRight = p.top - p.liftRight - p.under
      p.liftLeft = p.top - p.liftLeft - p.under
      p.ground = Math.min(...[p.right, 0, p.left].map(c => groundAt(p.x - p.dy * c, p.y + p.dx * c)))
      // what runs close beside a body is a part of that bridge
      p.done = held(p.x, p.y, p.top, BESIDE)
      p.on = storey(p.x, p.y, p.dx, p.dy, -Infinity, p.under - 1)
    }
    narrowest(places)
    // the supports of this bridge, by the way along it
    const xs = places.map(p => p.x)
    const ys = places.map(p => p.y)
    const far = Math.max(...places.map(p => Math.max(p.left, -p.right))) + BESIDE + STEP + 1
    const x0 = Math.min(...xs) - far
    const y0 = Math.min(...ys) - far
    const x1 = Math.max(...xs) + far
    const y1 = Math.max(...ys) + far
    const own = supports.filter(([x, y]) => x > x0 && x < x1 && y > y0 && y < y1).map(([x, y]) => placeOf(places, x, y)).filter(Boolean).sort((a, b) => a.s - b.s)
    const at = own.filter((p, i) => !i || p.s - own[i - 1].s > 4).map(p => p.s)
    if (isArch(structure)) {
      places.filter(p => p.done).forEach(hold)
      const tools = pen(buffer, cls, tone)
      // nobody set a second storey on arches of stone; it is looked for over the whole deck and close beside it
      const over = p => [0, p.left, (p.left + p.right) / 2, p.right].some(c => storey(p.x - p.dy * c, p.y + p.dx * c, p.dx, p.dy, p.top + 2, p.top + 20) !== undefined)
      const carries = run => structure !== MASONRY && 2 * run.filter(over).length > run.length
      for (const run of runsOf(places, p => !p.done && p.on !== undefined)) {
        let next = run[0].s
        for (const p of run) {
          hold(p)
          if (p.s < next || p.under - p.on < 1) continue
          next += ARCHES.storey
          tools.columns(p, p.on, p.under)
        }
      }
      for (const run of runsOf(places, p => !p.done && p.on === undefined && p.under - p.ground > ARCHES.low)) {
        if (run.at(-1).s - run[0].s < ARCHES.least) continue
        arches(tools, run, at.filter(s => s > run[0].s + 4 && s < run.at(-1).s - 4), { free, isWet, most: structure === MASONRY ? ARCHES.masonry : Infinity, steel: structure === STEEL || carries(run) })
        run.forEach(hold)
      }
      continue
    }
    const done = places.filter(p => !p.done)
    if (at.length) {
      const gaps = at.slice(1).map((s, i) => s - at[i]).sort((a, b) => a - b)
      const usual = gaps.length ? gaps[gaps.length >> 1] : 60
      for (const p of own) if (at.includes(p.s) && !p.done) put(p.edge, p.t, isWet(p.x, p.y))
      done.filter(p => at.some((s, i) => p.s > s - usual && p.s < s + usual || p.s > s && p.s < at[i + 1] && at[i + 1] - s < 2.5 * usual)).forEach(hold)
    }
    if (structure === SUSPENSION || structure === CABLE) done.filter(p => isWet(p.x, p.y)).forEach(hold)
  }
  return held
}

// The decks that go on from one another, the longest first: lists of { deck, back }.
function chainsOf (decks, all, size) {
  // by its length and width
  const long = d => { let sum = 0; for (let k = d.from; k < d.to; k += size) sum += Math.hypot(all[k + 2] - all[k], all[k + 3] - all[k + 1]); return sum * all[d.from + 6] }
  const ends = new Map()
  // an end: where it is, how high, and the way out of the deck there
  const endOf = (d, last) => {
    const k = last ? d.to - size : d.from
    const dx = all[k + 2] - all[k]
    const dy = all[k + 3] - all[k + 1]
    const by = (last ? 1 : -1) / Math.hypot(dx, dy)
    return { deck: d, last, x: all[k + (last ? 2 : 0)], y: all[k + (last ? 3 : 1)], top: all[k + (last ? 5 : 4)], dx: dx * by, dy: dy * by }
  }
  const keyOf = (x, y) => Math.round(x / 2) * 1000003 + Math.round(y / 2)
  for (const d of decks) {
    for (const end of [endOf(d, false), endOf(d, true)]) {
      const key = keyOf(end.x, end.y)
      if (!ends.has(key)) ends.set(key, [])
      ends.get(key).push(end)
    }
  }
  const used = new Set()
  const next = (d, last) => {
    const from = endOf(d, last)
    let best = null
    for (const end of ends.get(keyOf(from.x, from.y)) ?? []) {
      if (used.has(end.deck) || isArch(end.deck.structure) !== isArch(d.structure) || Math.hypot(end.x - from.x, end.y - from.y) > 0.6 || Math.abs(end.top - from.top) > 0.8) continue
      const cos = -(end.dx * from.dx + end.dy * from.dy)
      if (cos > 0.8 && (!best || cos > best.cos + 1e-6)) best = { cos, end }
    }
    return best?.end
  }
  const out = []
  const order = decks.map(d => [long(d), all[d.from], all[d.from + 1], d]).sort((a, b) => b[0] - a[0] || a[1] - b[1] || a[2] - b[2])
  for (const [, , , d] of order) {
    if (used.has(d)) continue
    used.add(d)
    const chain = [{ deck: d, back: false }]
    for (const ahead of [true, false]) {
      let deck = d
      let last = ahead
      for (let end; (end = next(deck, last));) {
        used.add(end.deck)
        ahead ? chain.push({ deck: end.deck, back: end.last }) : chain.unshift({ deck: end.deck, back: !end.last });
        [deck, last] = [end.deck, !end.last]
      }
    }
    out.push(chain)
  }
  return out
}

// Places along a chain, STEP apart at most: where, which way, how far along, the heights of the deck and its underside.
function placesOf (chain, all, size) {
  const out = []
  let s = 0
  for (const { deck, back } of chain) {
    const edges = []
    for (let k = deck.from; k < deck.to; k += size) edges.push(k)
    if (back) edges.reverse()
    for (const k of edges) {
      const [a, b] = back ? [2, 0] : [0, 2]
      const dx = all[k + b] - all[k + a]
      const dy = all[k + b + 1] - all[k + a + 1]
      const long = Math.hypot(dx, dy)
      const n = Math.max(1, Math.ceil(long / STEP))
      for (let i = out.length ? 1 : 0; i <= n; i++) {
        const t = i / n
        const top = back ? all[k + 5] + t * (all[k + 4] - all[k + 5]) : all[k + 4] + t * (all[k + 5] - all[k + 4])
        out.push({ edge: k, t: back ? 1 - t : t, x: all[k + a] + t * dx, y: all[k + a + 1] + t * dy, dx: dx / long, dy: dy / long, s: s + t * long, top, under: top - deck.thick })
      }
      s += long
    }
  }
  return out
}

// The place along a bridge a support stands at, or undefined where it is not under this deck.
function placeOf (places, x, y) {
  let best
  let least = Infinity
  for (const p of places) {
    const far = Math.hypot(x - p.x, y - p.y)
    if (far < least) [best, least] = [p, far]
  }
  if (!best) return
  const c = (y - best.y) * best.dx - (x - best.x) * best.dy
  return c > best.right - BESIDE && c < best.left + BESIDE && Math.abs((x - best.x) * best.dx + (y - best.y) * best.dy) < STEP + 1 ? best : undefined
}

// A body is nowhere wider than the narrowest of its deck a little before and after.
function narrowest (places) {
  const wide = places.map(p => [p.right, p.left])
  places.forEach((p, i) => {
    for (const way of [-1, 1]) {
      for (let j = i + way; j >= 0 && j < places.length && Math.abs(places[j].s - p.s) < 6; j += way) {
        p.right = Math.max(p.right, wide[j][0])
        p.left = Math.min(p.left, wide[j][1])
      }
    }
  })
}

function runsOf (places, such) {
  const out = []
  let run = []
  for (const p of places) {
    if (such(p)) run.push(p)
    else if (run.length) { out.push(run); run = [] }
  }
  if (run.length) out.push(run)
  return out
}

// What puts faces of one class and colour into a buffer.
function pen (buffer, cls, tone) {
  // the corner of a deck `c` beside a place of it, at a height
  const corner = (p, c, h) => vertex(buffer, p.x - p.dy * c, h, -(p.y + p.dx * c), tone)
  const corners3 = (a, b, c) => {
    buffer.index.push3(a, b, c)
    buffer.cls.push(cls)
  }
  const quad = (a, b, c, d) => {
    corners3(a, b, c)
    corners3(b, d, c)
  }
  // Between two lines of heights along the way, `low` and `high` of { p, low, high }: two sides, the face below, and `above`.
  const band = (list, part, above = false) => {
    const rows = list.map(({ p, low, high }) => [[p.left, p.liftLeft], [p.right, p.liftRight]].flatMap(([c, lift]) => [corner(p, c * part, low), corner(p, c * part, part === 1 ? high + lift : high)]))
    for (let i = 1; i < rows.length; i++) {
      const a = rows[i - 1]
      const b = rows[i]
      quad(a[0], a[1], b[0], b[1])
      quad(a[2], a[3], b[2], b[3])
      quad(a[0], a[2], b[0], b[2])
      if (above) quad(a[1], a[3], b[1], b[3])
    }
    for (const r of [rows[0], rows.at(-1)]) quad(r[0], r[1], r[2], r[3])
  }
  // Two square columns at a place, one beneath either side of the deck.
  const columns = (p, low, high) => {
    const at = (along, by) => ({ ...p, x: p.x + p.dx * along - p.dy * by, y: p.y + p.dy * along + p.dx * by, left: 0.4, right: -0.4, liftLeft: 0, liftRight: 0 })
    for (const by of [0.7 * p.left, 0.7 * p.right]) band([-0.4, 0.4].map(along => ({ p: at(along, by), low, high })), 1)
  }
  return { corner, corners3, quad, band, columns }
}

// The arches of a run of places, with piers at the mapped supports `at` and between them where the way is long.
function arches ({ corner, quad, corners3, band, columns }, run, at, { free, isWet, most, steel }) {
  const first = run[0].s
  const last = run.at(-1).s
  const on = s => {
    // the first place as far along, which go on from one another
    let i = 0
    let end = run.length
    while (i < end) { const half = (i + end) >> 1; if (run[half].s >= s) end = half; else i = half + 1 }
    i = i === run.length ? i - 1 : Math.max(1, i)
    const p = run[i - 1]
    const q = run[i]
    const t = clamp((s - p.s) / (q.s - p.s || 1), 0, 1)
    return { x: p.x + t * (q.x - p.x), y: p.y + t * (q.y - p.y), dx: p.dx + t * (q.dx - p.dx), dy: p.dy + t * (q.dy - p.dy), under: p.under + t * (q.under - p.under), ground: p.ground + t * (q.ground - p.ground), left: p.left + t * (q.left - p.left), right: p.right + t * (q.right - p.right), liftLeft: p.liftLeft + t * (q.liftLeft - p.liftLeft), liftRight: p.liftRight + t * (q.liftRight - p.liftRight) }
  }
  // how high the deck stands over most of a stretch
  const high = (a, b) => {
    const all = run.filter(p => p.s >= a && p.s <= b).map(p => p.under - p.ground).sort((p, q) => p - q)
    return all[Math.floor(0.85 * all.length)] ?? 0
  }
  const wet = runsOf(run, p => isWet(p.x, p.y))
  const river = Math.max(0, ...wet.map(w => w.at(-1).s - w[0].s))
  if (most === Infinity && high(first, last) > ARCHES.high && river > 1.5 * ARCHES.span * high(first, last)) steel = true
  const spanOf = (a, b) => clamp((steel ? ARCHES.steel : ARCHES.span) * high(a, b), ARCHES.least, most)
  const mapped = at
  // a high bridge crosses a river of about the length of its arch from bank to bank
  if (!at.length && spanOf(first, last) > ARCHES.open) {
    if (wet.length === 1 && wet[0].at(-1).s - wet[0][0].s < 1.5 * spanOf(first, last)) at = [wet[0][0].s - 2, wet[0].at(-1).s + 2].filter(s => s > first + 8 && s < last - 8)
  }
  const gaps = mapped.slice(1).map((s, i) => s - mapped[i]).sort((p, q) => p - q)
  const usual = gaps.length > 1 ? gaps[gaps.length >> 1] : 0
  const cuts = [first, ...at, last]
  const piers = [first]
  for (let i = 1; i < cuts.length; i++) {
    const a = cuts[i - 1]
    const b = cuts[i]
    const span = spanOf(a, b)
    // the mapped ones say how long the arches are, and may be only some of them
    const n = usual ? (b - a < 2.2 * Math.max(span, usual) ? 1 : Math.round((b - a) / usual)) : Math.max(1, Math.round((b - a) / span))
    for (let k = 1; k < n; k++) {
      const s = a + (b - a) * k / n
      // beside a street, a track or a house, else none there
      for (let off = 0; off < 0.25 * (b - a) / n; off += 1.5) {
        const found = [s - off, s + off].find(s => { const p = on(s); return free(p.x, p.y, p.under, p.ground) })
        if (found !== undefined) { piers.push(found); break }
      }
    }
    piers.push(b)
  }
  const slab = (s, along, part, low, high) => band([s - along / 2, s + along / 2].map(s => ({ p: on(s), low, high })), part)
  const spans = piers.slice(1).map((s, i) => s - piers[i])
  const open = spans.map(() => steel || spans.some(w => w > ARCHES.open))
  // half the thickness of a pier, by the shorter arch beside it
  const thick = piers.map((s, i) => {
    const w = Math.min(spans[i - 1] ?? Infinity, spans[i] ?? Infinity)
    const half = open[i - 1] || open[i] ? clamp(0.03 * w, 1, 2.5) : clamp(0.09 * w, 0.6, 3)
    return i > 0 && i < piers.length - 1 ? half : on(s).under - on(s).ground > 3 ? half : 0.2
  })
  let wall = [] // of the arches with side walls that follow one another
  const close = () => { if (wall.length) band(wall, 1); wall = [] }
  piers.forEach((s, i) => {
    const p = on(s)
    const half = thick[i]
    const foot = p.ground - 1
    const from = i ? s - half : s
    const to = i < spans.length ? s + half : s
    if (open[i - 1] || open[i]) slab(clamp(s, first + half, last - half), 2 * half, 0.9, foot, p.under)
    if (open[i] === false || open[i - 1] === false) {
      for (const s of [from, to]) wall.push({ p: on(s), low: on(s).ground - 1, high: on(s).under })
      if (i && i < spans.length && isWet(p.x, p.y)) cutwaters(p, half, foot, p.ground + 0.45 * (p.under - p.ground))
    }
    if (i === spans.length) return close()
    const a = s + half
    const b = piers[i + 1] - thick[i + 1]
    const w = b - a
    if (w < 1) return
    const middle = on((a + b) / 2)
    const clear = middle.under - Math.min(on(a).ground, on(b).ground, middle.ground)
    const n = open[i] ? 24 : 14
    // no opening goes below the water, not even at the lower end of a deck that climbs
    const above = (rise, thick, wayOf, shareOf) => {
      for (let k = 0; k <= n; k++) {
        const u = wayOf(k)
        const q = on(a + w * (u + 1) / 2)
        if (shareOf(u) > 0 && isWet(q.x, q.y)) rise = Math.min(rise, Math.max(0, q.under - thick - q.ground) / shareOf(u))
      }
      return rise
    }
    if (!open[i]) {
      const crown = clamp(0.03 * w, 0.3, 1.2)
      const wayOf = k => -Math.cos(Math.PI * k / n)
      const shareOf = u => 1 - Math.sqrt(1 - u * u)
      const rise = above(Math.min(w / 2, 0.9 * (clear - crown)), crown, wayOf, shareOf)
      for (let k = 0; k <= n; k++) {
        const u = wayOf(k)
        const q = on(a + w * (u + 1) / 2)
        wall.push({ p: q, low: q.under - crown - rise * shareOf(u), high: q.under })
      }
      return
    }
    close()
    const rib = clamp(0.025 * w, 0.8, 3)
    const rise = above(Math.min(w / 2, clear - rib - 1), rib, k => 2 * k / n - 1, u => u * u)
    const lowAt = (q, u) => q.under - rib - rise * u * u
    band(Array.from({ length: n + 1 }, (_, k) => {
      const u = 2 * k / n - 1
      const q = on(a + w * k / n)
      return { p: q, low: lowAt(q, u), high: lowAt(q, u) + rib }
    }), 0.8, true)
    const posts = Math.round(w / clamp(w / 14, 4, 12))
    for (let k = 1; k < posts; k++) {
      const s = a + w * k / posts
      const q = on(s)
      const low = lowAt(on(s), 2 * k / posts - 1) + rib - 0.2
      if (q.under - Math.max(low, q.ground) > 1) columns(q, low, q.under)
    }
  })
  // the pointed ends of a pier in the water, against the stream and with it
  function cutwaters (p, half, low, high) {
    for (const c of [p.left, p.right]) {
      const nose = c + Math.sign(c) * Math.min(half + 0.8, 4)
      const at = (along, c) => ({ ...p, x: p.x + p.dx * along, y: p.y + p.dy * along, c })
      const rows = [at(-half, c), at(0, nose), at(half, c)].map(q => [corner(q, q.c, low), corner(q, q.c, high)])
      quad(rows[0][0], rows[0][1], rows[1][0], rows[1][1])
      quad(rows[1][0], rows[1][1], rows[2][0], rows[2][1])
      corners3(rows[0][1], rows[1][1], rows[2][1])
    }
  }
}
