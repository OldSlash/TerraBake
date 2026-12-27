// How houses stand on a slope: each with a level foot at the lowest ground along its outline and a level roof of which a
// storey shows above the highest, so that a row of them climbs a street in steps. A large one on steep ground, whose one
// roof would make a tower of it, climbs in steps by itself. Pure functions over the reader's arrays, tested under Node.

/** Starting values. */
export const HOUSE = {
  storey: 25, // dm, how much of a house shows above the highest ground along its outline at least
  level: 20, // dm, ground that rises by less under a house is level
  step: 10, // m, at most between the places of an outline where the ground is looked at
  steep: 120, // dm, some four storeys: where the ground rises by more, a house less than half as high climbs in steps
  each: 60, // dm, about what one of them climbs
  steps: 5, // at most
  deep: 6 // m, the least depth of a step
}
const NEAR = 1e-3 // of a unit, dm: the last bits of a height hang on the order the streets were laid in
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
 * How the features of a building layer stand on the ground: { bases, lifts, rises }, by the feature's number. Its base is
 * the lowest ground along its outline (m), so that no part of it floats, and `rises` (dm) how much higher the highest
 * is. A house lower than the slope beneath it would sink into the hill: `lifts` (dm) is what its roof stands higher than
 * the file says, so that a storey of it shows above the highest ground along the outline and inside it too, or all of it
 * where it is lower than that. A height that the file only assumes counts from the middle between the lowest and the highest ground,
 * one that is known from the lowest. On level ground none is lifted. `beneath` (x, y in units): whether a bridge lies there;
 * an elevation model may have kept it as a ridge, which is no hill of the house.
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
 * `stands`: of `buildingStands`.
 */
export function inSteps (layer, unit, ground, features, { rises }) {
  const heights = layer.columns.height_dm
  const isSteep = f => rises[f] > HOUSE.steep && 2 * (heights ? heights[f] : 100) <= rises[f]
  if (!features.some(isSteep)) return { features, steps: null }
  const left = []
  const out = { features: [], roles: [], partOffsets: [0], vertexOffsets: [0], x: [], y: [] }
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
  let [xx, xy, yy, xh, yh] = [0, 0, 0, 0, 0]
  for (const [x, y, h] of places) {
    xx += (x - mx) ** 2
    xy += (x - mx) * (y - my)
    yy += (y - my) ** 2
    xh += (x - mx) * (h - mh)
    yh += (y - my) * (h - mh)
  }
  const [gx, gy] = [xh * yy - yh * xy, yh * xx - xh * xy]
  const length = Math.hypot(gx, gy)
  if (!(length > 0)) return false
  const [ux, uy] = [gx / length, gy / length]
  let [low, high] = [Infinity, -Infinity]
  for (const [x, y] of places) {
    low = Math.min(low, x * ux + y * uy)
    high = Math.max(high, x * ux + y * uy)
  }
  const count = Math.min(HOUSE.steps, Math.round(rise / HOUSE.each), Math.floor((high - low) * unit / HOUSE.deep))
  if (count < 2) return false
  const { x, y, partOffsets, vertexOffsets } = layer
  for (let k = 0; k < count; k++) {
    const [from, to] = [low + (high - low) * k / count, low + (high - low) * (k + 1) / count]
    const before = out.roles.length
    for (let p = partOffsets[f]; p < partOffsets[f + 1]; p++) {
      let ring = []
      for (let v = vertexOffsets[p]; v < vertexOffsets[p + 1]; v++) ring.push([x[v], y[v]])
      if (k > 0) ring = beyond(ring, ux, uy, from)
      if (k < count - 1) ring = beyond(ring, -ux, -uy, -to)
      // half way between two units it is the higher one, whatever the last bits say
      ring = ring.map(([x, y]) => [Math.round(x + NEAR), Math.round(y + NEAR)]).filter(([x, y], n, all) => x !== all[(n + 1) % all.length][0] || y !== all[(n + 1) % all.length][1])
      // what a cut leaves of a corner is nothing, and a courtyard goes with its house
      if (ring.length < 3 || (layer.roles[p] === 1 && out.roles.length === before)) continue
      for (const [x, y] of ring) {
        out.x.push(x)
        out.y.push(y)
      }
      out.vertexOffsets.push(out.x.length)
      out.roles.push(layer.roles[p])
    }
    if (out.roles.length === before) continue
    out.partOffsets.push(out.roles.length)
    out.features.push(f)
  }
  return true
}

// What of a ring lies where x * ux + y * uy is `least` or more.
function beyond (ring, ux, uy, least) {
  const out = []
  ring.forEach((p, n) => {
    const q = ring[(n + 1) % ring.length]
    const [dp, dq] = [p[0] * ux + p[1] * uy - least, q[0] * ux + q[1] * uy - least]
    if (dp >= 0) out.push(p)
    if ((dp >= 0) !== (dq >= 0)) out.push([p[0] + dp / (dp - dq) * (q[0] - p[0]), p[1] + dp / (dp - dq) * (q[1] - p[1])])
  })
  return out
}
