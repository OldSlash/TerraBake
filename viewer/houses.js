// How houses stand on a slope: each with a level foot at the lowest ground along its outline and a level roof of which a
// storey shows above the highest, so that a row of them climbs a street in steps. A large one on steep ground, whose one
// roof would make a tower of it, climbs in steps by itself. Pure functions over the reader's arrays, tested under Node.

/** Starting values. */
export const HOUSE = {
  storey: 25, // dm, how much of a house shows above the highest ground along its outline, and what is open there under a roof
  level: 20, // dm, ground that rises by less under a house is level
  step: 10, // m, at most between the places of an outline where the ground is looked at
  steep: 120, // dm, some four storeys: where the ground rises by more, a house less than half as high climbs in steps
  each: 60, // dm, about what one of them climbs
  steps: 5, // at most
  deep: 6, // m, the least depth of a step
  narrow: 1.5 // m: a piece of a step less wide than that goes with its neighbour
}
const NEAR = 1e-3 // of a unit, dm: the last bits of a height hang on the order the streets were laid in
const CLEAR = [1, 0.01] // units: a cut runs no nearer past a corner, so that whole units do not turn the outline over there
const TRIES = 10 // times twice that it is moved on
const ASSUMED = 3 // from this number on a height's source (`height_source`) says that nobody knows it

// The places along the outline of a feature, HOUSE.step apart at most, in units of the layer: visit (x, y).
function along ({ x, y, partOffsets, vertexOffsets }, f, unit, visit) {
  const step = HOUSE.step / unit
  for (let p = partOffsets[f]; p < partOffsets[f + 1]; p++) {
    const end = vertexOffsets[p + 1]
    for (let v = vertexOffsets[p], w = end - 1; v < end; w = v++) {
      visit(x[v], y[v])
      const dx = x[v] - x[w]
      const dy = y[v] - y[w]
      if (dx <= step && dx >= -step && dy <= step && dy >= -step) continue
      const pieces = Math.ceil(Math.max(Math.abs(dx), Math.abs(dy)) / step)
      for (let k = 1; k < pieces; k++) visit(x[w] + dx * k / pieces, y[w] + dy * k / pieces)
    }
  }
}

// Whether a place lies inside the outline of a feature.
function holds ({ x, y, partOffsets, vertexOffsets }, f, px, py) {
  let odd = false
  for (let p = partOffsets[f]; p < partOffsets[f + 1]; p++) {
    const end = vertexOffsets[p + 1]
    for (let v = vertexOffsets[p], w = end - 1; v < end; w = v++) {
      if ((y[w] > py) !== (y[v] > py) && px < x[w] + (py - y[w]) / (y[v] - y[w]) * (x[v] - x[w])) odd = !odd
    }
  }
  return odd
}

/**
 * How the features of a building layer stand on the ground: { bases, lifts, rises }, by the feature's number.
 * Its base is the lowest ground along its outline (m), so that no part of it floats, and `rises` (dm) how much higher the
 * highest is. A house lower than the slope beneath it would sink into the hill: `lifts` (dm) is what its roof stands higher
 * than the file says, so that a storey of it shows above the highest ground along the outline and inside it too, or all of
 * it where it is lower than that. A height that the file only assumes counts from the middle between the lowest and the
 * highest ground, one that is known from the lowest. On level ground none is lifted. One that stands over a street
 * (`layer.over` of openings.js) has no wall down to the ground: a roof moves up with what is highest beneath it as a whole, so
 * that a man can walk there still, and a station stays beneath its tracks. `beneath` (x, y in units): whether a
 * bridge lies there; an elevation model may have kept it as a ridge, which is no hill of the house.
 */
export function buildingStands (layer, unit, ground, beneath = null, features = Array.from({ length: layer.featureCount }, (_, f) => f)) {
  const bases = new Float64Array(layer.featureCount)
  const lifts = new Float64Array(layer.featureCount)
  const rises = new Float64Array(layer.featureCount)
  const { height_dm: heights, height_source: sources } = layer.columns
  let low = Infinity
  let high = -Infinity
  const box = [0, 0, 0, 0]
  const see = (x, y) => {
    if (x < box[0]) box[0] = x
    if (x > box[2]) box[2] = x
    if (y < box[1]) box[1] = y
    if (y > box[3]) box[3] = y
    const h = ground.heightAt(x * unit, y * unit)
    if (h < low) low = h
    if (h > high && !beneath?.(x, y)) high = h
  }
  for (const f of features) {
    low = box[0] = box[1] = Infinity
    high = box[2] = box[3] = -Infinity
    along(layer, f, unit, see)
    if (low === Infinity) continue
    high = Math.max(high, low)
    bases[f] = low
    const rise = rises[f] = Math.ceil(10 * (high - low) - NEAR)
    const top = heights ? heights[f] : 100
    if (layer.over?.has(f)) {
      if (!layer.over.get(f)) bases[f] = Math.max(low, high - (layer.columns.min_height_dm[f] - HOUSE.storey) / 10)
      continue
    }
    // a hill of its own that would come near its roof: the ground is highest at a point of its mesh or along the outline
    const roof = Math.max(high, low + (top - Math.min(HOUSE.storey, top)) / 10)
    ground.points(box[0] * unit, box[1] * unit, box[2] * unit, box[3] * unit, (x, y, h) => {
      if (h > roof && h > high && !beneath?.(x / unit, y / unit) && holds(layer, f, x / unit, y / unit)) high = h
    })
    const most = Math.ceil(10 * (high - low) - NEAR)
    const middle = rise > HOUSE.level && sources?.[f] >= ASSUMED ? rise / 2 : 0
    lifts[f] = Math.max(0, Math.round(middle), most + Math.min(HOUSE.storey, top) - top)
  }
  return { bases, lifts, rises }
}

/**
 * The buildings that climb a steep slope in steps: { features, steps }, those of the given features that do not, and a
 * layer of its own of the others, each cut across the slope into some houses one above another, or null where there are
 * none. They look as the house they are of (`of`, a layer, and `whole`, the feature of it by the step's number).
 * `beside`, by the number of a point: which step lies behind the edge that begins there, or -1 where that is of the
 * outline: only the higher of the two has a wall there. `stands`: of `buildingStands`.
 */
export function inSteps (layer, unit, ground, features, { rises }) {
  const heights = layer.columns.height_dm
  const isSteep = f => !layer.over?.has(f) && rises[f] > HOUSE.steep && 2 * (heights ? heights[f] : 100) <= rises[f]
  if (!features.some(isSteep)) return { features, steps: null }
  const left = []
  const out = { features: [], roles: [], partOffsets: [0], vertexOffsets: [0], x: [], y: [], beside: [] }
  for (const f of features) if (!isSteep(f) || !climb(layer, f, unit, ground, rises[f], out)) left.push(f)
  if (!out.features.length) return { features, steps: null }
  const own = list => out.features.map(f => list[f])
  return {
    features: left,
    steps: {
      of: layer,
      whole: out.features,
      featureCount: out.features.length,
      partOffsets: Int32Array.from(out.partOffsets),
      vertexOffsets: Int32Array.from(out.vertexOffsets),
      roles: Uint8Array.from(out.roles),
      x: Int32Array.from(out.x),
      y: Int32Array.from(out.y),
      beside: Int32Array.from(out.beside),
      kind: layer.kind && own(layer.kind),
      columns: Object.fromEntries(Object.entries(layer.columns).map(([name, column]) => [name, own(column)]))
    }
  }
}

// Cuts one building into steps, which it puts into `out`; false where it is too shallow for two.
function climb (layer, f, unit, ground, rise, out) {
  // the way the ground rises, from a plane laid through that along the outline
  const places = []
  along(layer, f, unit, (x, y) => places.push([x, y, ground.heightAt(x * unit, y * unit)]))
  const [mx, my, mh] = [0, 1, 2].map(k => places.reduce((sum, p) => sum + p[k], 0) / places.length)
  let xx = 0
  let xy = 0
  let yy = 0
  let xh = 0
  let yh = 0
  for (const [x, y, h] of places) {
    xx += (x - mx) ** 2
    xy += (x - mx) * (y - my)
    yy += (y - my) ** 2
    xh += (x - mx) * (h - mh)
    yh += (y - my) * (h - mh)
  }
  const gx = xh * yy - yh * xy
  const gy = yh * xx - xh * xy
  const length = Math.hypot(gx, gy)
  if (!(length > 0)) return false
  const ux = gx / length
  const uy = gy / length
  let low = Infinity
  let high = -Infinity
  for (const [x, y] of places) {
    low = Math.min(low, x * ux + y * uy)
    high = Math.max(high, x * ux + y * uy)
  }
  const count = Math.min(HOUSE.steps, Math.round(rise / HOUSE.each), Math.floor((high - low) * unit / HOUSE.deep))
  if (count < 2) return false
  const sections = sectionsOf(layer, f, [ux, uy], Array.from({ length: count - 1 }, (_, k) => low + (high - low) * (k + 1) / count), HOUSE.narrow / unit)
  if (!sections) return false
  const first = out.features.length
  for (const rings of sections) {
    for (const { points, beside, role } of rings) {
      points.forEach(([x, y], k) => {
        out.x.push(x)
        out.y.push(y)
        out.beside.push(beside[k] < 0 ? -1 : first + beside[k])
      })
      out.vertexOffsets.push(out.x.length)
      out.roles.push(role)
    }
    out.partOffsets.push(out.roles.length)
    out.features.push(f)
  }
  return true
}

// Twice the area a ring encloses, negative where it runs clockwise, and the way around it.
function sizeOf (points) {
  let area = 0
  let around = 0
  points.forEach(([x, y], k) => {
    const [a, b] = points[(k + 1) % points.length]
    area += x * b - a * y
    around += Math.hypot(a - x, b - y)
  })
  return { area, around }
}

function encloses (points, [px, py]) {
  let odd = false
  points.forEach(([x, y], k) => {
    const [a, b] = points[(k + 1) % points.length]
    if ((y > py) !== (b > py) && px < x + (py - y) / (b - y) * (a - x)) odd = !odd
  })
  return odd
}

/**
 * A building cut along `lines`, by how far they lie the way `way` (a unit vector), lowest first: a list of its
 * sections from the first to the last, each a list of rings { points, beside, role }: the outer ones (0), and behind each the
 * holes in it (1). `beside` says of the edge from a point to the next which section lies behind it, or -1 where it is of the
 * outline. A piece less than `narrow` wide on the mean, in units, is none of its own: it goes with the
 * neighbour it hangs on most. null where less than two are left, or where the outline crosses itself.
 */
export function sectionsOf ({ x, y, partOffsets, vertexOffsets }, f, [ux, uy], lines, narrow) {
  const far = v => x[v] * ux + y[v] * uy
  const corners = []
  for (let v = vertexOffsets[partOffsets[f]]; v < vertexOffsets[partOffsets[f + 1]]; v++) corners.push(far(v))
  lines = lines.map(at => {
    for (const clear of CLEAR) {
      for (let k = 0; k < TRIES; k++) if (corners.every(d => Math.abs(d - at - 2 * clear * k) >= clear)) return at + 2 * clear * k
    }
    return at
  })
  // the outline with a point more wherever a line cuts it. Of each: the one after it, its line or -1, how far along that it
  // lies, and between which lines the way to the next one runs
  const points = []
  const next = []
  const line = []
  const along = []
  const slab = []
  for (let p = partOffsets[f]; p < partOffsets[f + 1]; p++) {
    const first = points.length
    const add = (px, py, cut, behind) => {
      next.push(points.length + 1)
      points.push([px, py])
      line.push(cut)
      along.push(py * ux - px * uy)
      slab.push(behind)
    }
    for (let v = vertexOffsets[p], end = vertexOffsets[p + 1]; v < end; v++) {
      const w = v + 1 < end ? v + 1 : vertexOffsets[p]
      const from = far(v)
      const to = far(w)
      const up = to > from
      let k = lines.filter(at => at < from).length
      add(x[v], y[v], -1, k)
      for (let cut = up ? k : k - 1; up ? cut < lines.length && lines[cut] < to : cut >= 0 && lines[cut] > to; cut += up ? 1 : -1) {
        const share = (lines[cut] - from) / (to - from)
        k = up ? cut + 1 : cut
        add(x[v] + share * (x[w] - x[v]), y[v] + share * (y[w] - y[v]), cut, k)
      }
    }
    next[points.length - 1] = first
  }
  // a line is inside from the first point on it to the second, from the third to the fourth and so on
  const mate = []
  const cuts = []
  for (let k = 0; k < lines.length; k++) {
    const on = points.map((_, n) => n).filter(n => line[n] === k).sort((a, b) => along[a] - along[b])
    for (let n = 0; n < on.length; n += 2) {
      const a = on[n]
      const b = on[n + 1]
      if (slab[a] === slab[b]) return null // the outline goes up at both
      mate[a] = b
      mate[b] = a
      cuts.push([a, b])
    }
  }
  // the rings around all pieces, back along a line where it `parts` two: points, and of each its number and whether the
  // edge from it is such a line
  const around = parts => {
    const rings = []
    const seen = []
    for (let start = 0; start < points.length; start++) {
      if (seen[start]) continue
      const ring = { numbers: [], cut: [], first: start }
      let at = start
      do {
        if (seen[at]) return null
        seen[at] = true
        // where a line parts nothing the outline goes straight on
        if (line[at] < 0 || parts(at)) {
          ring.numbers.push(at)
          ring.cut.push(false)
        }
        at = next[at]
        if (line[at] >= 0 && parts(at)) {
          ring.numbers.push(at)
          ring.cut.push(true)
          at = mate[at]
        }
      } while (at !== start)
      rings.push(ring)
    }
    return rings
  }
  const rings = around(() => true)
  if (!rings) return null
  // the pieces, and of which each point begins an edge
  const pieces = []
  const holes = []
  for (const ring of rings) {
    ring.points = ring.numbers.map(n => points[n])
    const size = sizeOf(ring.points)
    if (size.area > 0) pieces.push({ ...ring, area: size.area, half: size.around / 2, slab: slab[ring.first], into: pieces.length })
    else holes.push({ ...ring, area: size.area, half: size.around / 2 })
  }
  const whose = []
  const mark = ({ numbers, cut }, piece) => numbers.forEach((n, k) => { if (!cut[k]) whose[n] = piece })
  pieces.forEach(mark)
  for (const hole of holes) {
    const around = pieces.map((p, k) => k).filter(k => pieces[k].slab === slab[hole.first] && encloses(pieces[k].points, hole.points[0])).sort((a, b) => pieces[a].area - pieces[b].area)[0]
    if (around === undefined) return null
    pieces[around].area += hole.area
    pieces[around].half += hole.half
    mark(hole, around)
  }
  const of = n => { let k = whose[n]; while (pieces[k].into !== k) k = pieces[k].into; return k }
  // a wall, thin all over, keeps its pieces
  const mean = pieces.reduce((n, p) => n + p.area, 0) / 2 / pieces.reduce((n, p) => n + p.half, 0)
  narrow = Math.min(narrow, mean / 2)
  for (;;) {
    const thin = pieces.filter((p, k) => p.into === k && p.area / 2 / p.half < narrow).sort((a, b) => a.area - b.area)[0]
    if (!thin) break
    const own = thin.into
    const hangs = new Map() // on which others, over how much
    for (const [a, b] of cuts) {
      const p = of(a)
      const q = of(b)
      if (p !== q && (p === own || q === own)) hangs.set(p === own ? q : p, (hangs.get(p === own ? q : p) ?? 0) + Math.hypot(points[a][0] - points[b][0], points[a][1] - points[b][1]))
    }
    const [other, over] = [...hangs].sort((a, b) => b[1] - a[1])[0] ?? []
    if (other === undefined) return null
    const [small, large] = thin.area > pieces[other].area ? [other, own] : [own, other]
    pieces[large].area += pieces[small].area
    pieces[large].half += pieces[small].half - over
    pieces[small].into = large
  }
  const slabs = [...new Set(pieces.filter((p, k) => p.into === k).map(p => p.slab))].sort((a, b) => a - b)
  if (slabs.length < 2) return null
  const section = n => slabs.indexOf(pieces[of(n)].slab)
  const out = slabs.map(() => new Map())
  for (const { numbers, cut, first } of around(n => of(n) !== of(mate[n]))) {
    // the edge along a line begins at the point behind which the other piece goes on
    // half way between two units a point is the higher one, whatever the last bits say
    const ring = { points: numbers.map(n => points[n].map(v => Math.round(v + NEAR))), beside: numbers.map((n, k) => (cut[k] ? section(n) : -1)) }
    const same = k => { const [[a, b], [c, d]] = [ring.points[k], ring.points[(k + 1) % numbers.length]]; return a === c && b === d }
    const kept = numbers.map((_, k) => k).filter(k => !same(k))
    if (kept.length < 3) continue
    const clean = { points: kept.map(k => ring.points[k]), beside: kept.map(k => ring.beside[k]) }
    const own = out[section(first)]
    if (!own.has(of(first))) own.set(of(first), [])
    const role = sizeOf(clean.points).area > 0 ? 0 : 1
    own.get(of(first))[role ? 'push' : 'unshift']({ ...clean, role })
  }
  return out.map(own => [...own.values()].flat())
}
