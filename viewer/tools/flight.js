// What the flight recorder (record.mjs) does inside the page: it moves the camera, reads every
// frame as it is drawn, marks what blinks and looks for holes in the ground. The marking and the
// moves are pure functions, tested under Node; the rest takes the page's own `viewerRig`.
//
// A pixel blinks when it leaves its colour by more than LEAVES of 255 for one frame and comes
// back. That is a good mark only while the picture moves less than a pixel from frame to frame; a
// flight at the page's own speed is there to be looked at, for what changes in one frame.

export const LEAVES = 26
export const SQUARE = 40
/** How far a pixel must change for a jump of the picture to be told from its motion. */
export const JUMPS = 16
/** The most frames of 40 in which one pixel of a square may blink. */
export const MOST = 2

/** Marks the pixels that blink in a row of frames, RGBA from the top left. */
export class Blinks {
  constructor (width, height) {
    Object.assign(this, { width, height, sum: new Float32Array(width * height), times: new Uint8Array(width * height), perFrame: [], before: null, middle: null })
  }

  add (after) {
    const { before: a, middle: b, sum, times } = this
    this.before = b
    this.middle = after
    if (!a) return
    let count = 0
    for (let k = 0, i = 0; k < sum.length; k++, i += 4) {
      let most = 0
      for (let q = i; q < i + 3; q++) {
        const up = b[q] - a[q]
        const down = b[q] - after[q]
        // out and back again, less what stays of it
        if (up > 0 ? down <= 0 : down >= 0) continue
        const out = Math.min(Math.abs(up), Math.abs(down)) - Math.abs(a[q] - after[q])
        if (out > most) most = out
      }
      if (most <= LEAVES) continue
      sum[k] += most
      if (times[k] < 255) times[k]++
      count++
    }
    this.perFrame.push(count)
  }

  /** { share (percent of the pixels that ever blink), mean and most (pixels in a frame), worst
   * (the most frames in which one pixel blinks), squares: the worst first, each { x, y, sum, times } }. */
  result (squares = 12) {
    const { width, height, sum, times, perFrame } = this
    const across = Math.ceil(width / SQUARE)
    const all = Array.from({ length: across * Math.ceil(height / SQUARE) }, (_, k) => ({ x: SQUARE * (k % across), y: SQUARE * Math.floor(k / across), sum: 0, times: 0 }))
    let pixels = 0
    for (let k = 0; k < sum.length; k++) {
      if (!times[k]) continue
      pixels++
      const square = all[Math.floor(Math.floor(k / width) / SQUARE) * across + Math.floor(k % width / SQUARE)]
      square.sum += sum[k]
      square.times = Math.max(square.times, times[k])
    }
    const total = perFrame.reduce((a, b) => a + b, 0)
    return {
      share: 100 * pixels / sum.length,
      mean: total / Math.max(1, perFrame.length),
      most: Math.max(0, ...perFrame),
      worst: all.reduce((n, s) => Math.max(n, s.times), 0),
      over: all.filter(s => s.times > MOST).length,
      squares: all.filter(s => s.sum).sort((p, q) => q.sum - p.sum).slice(0, squares).map(s => ({ ...s, sum: Math.round(s.sum) }))
    }
  }
}

/** The share of two pictures that differs, in percent, and the square where it differs most. */
export function jump (a, b, width, height) {
  const across = Math.ceil(width / SQUARE)
  const counts = new Uint32Array(across * Math.ceil(height / SQUARE))
  let all = 0
  for (let k = 0, i = 0; k < width * height; k++, i += 4) {
    if (Math.max(Math.abs(a[i] - b[i]), Math.abs(a[i + 1] - b[i + 1]), Math.abs(a[i + 2] - b[i + 2])) <= JUMPS) continue
    all++
    counts[Math.floor(Math.floor(k / width) / SQUARE) * across + Math.floor(k % width / SQUARE)]++
  }
  const most = counts.reduce((m, n, k) => (n > counts[m] ? k : m), 0)
  return { share: 100 * all / (width * height), x: SQUARE * (most % across), y: SQUARE * Math.floor(most / across) }
}

/** Some of the squares, the worst first, none near another. */
export function apart (squares, most = 4, metres = 160) {
  const out = []
  for (const s of squares) if (out.length < most && out.every(o => Math.hypot(o.x - s.x, o.y - s.y) > metres)) out.push(s)
  return out
}

/** A place in some frames, cut out `size` pixels wide: `count` of them one after another from the
 * frame `from`, by default around the frame that changes most there. */
export function cropsOf (frames, width, height, { x, y, from }, { size = 96, count = 6 } = {}) {
  const x0 = Math.max(0, Math.min(width - size, x + SQUARE / 2 - size / 2))
  const y0 = Math.max(0, Math.min(height - size, y + SQUARE / 2 - size / 2))
  if (from === undefined) {
    let most = -1
    for (let n = 1; n < frames.length; n++) {
      let change = 0
      for (let j = y0; j < y0 + size; j += 2) for (let i = x0; i < x0 + size; i += 2) change += Math.abs(frames[n][4 * (j * width + i) + 1] - frames[n - 1][4 * (j * width + i) + 1])
      if (change > most) { most = change; from = n - 3 }
    }
  }
  from = Math.max(0, Math.min(frames.length - count, from ?? 0))
  return frames.slice(from, from + count).map(frame => {
    const crop = new Uint8Array(4 * size * size)
    for (let j = 0; j < size; j++) crop.set(frame.subarray(4 * ((y0 + j) * width + x0), 4 * ((y0 + j) * width + x0 + size)), 4 * j * size)
    return crop
  })
}

/** The strip of the worst places: a row of crops for each, every pixel `zoom` times as wide. */
export function stripOf (rows, { size = 96, zoom = 3 } = {}) {
  const cell = size * zoom
  const width = Math.max(...rows.map(row => row.length)) * cell
  const picture = { width, height: rows.length * cell, rgba: new Uint8ClampedArray(4 * width * rows.length * cell).fill(255) }
  rows.forEach((row, r) => row.forEach((crop, c) => {
    for (let j = 0; j < cell - 3; j++) {
      for (let i = 0; i < cell - 3; i++) {
        const from = 4 * (Math.floor(j / zoom) * size + Math.floor(i / zoom))
        const to = 4 * ((r * cell + j) * width + c * cell + i)
        for (let q = 0; q < 3; q++) picture.rgba[to + q] = crop[from + q]
      }
    }
  }))
  return picture
}

/** A frame `factor` times smaller: { width, height, rgba }. */
export function smaller (frame, width, height, factor) {
  const w = Math.floor(width / factor)
  const h = Math.floor(height / factor)
  const rgba = new Uint8ClampedArray(4 * w * h).fill(255)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      for (let q = 0; q < 3; q++) {
        let sum = 0
        for (let j = 0; j < factor; j++) for (let i = 0; i < factor; i++) sum += frame[4 * ((y * factor + j) * width + x * factor + i) + q]
        rgba[4 * (y * w + x) + q] = sum / factor ** 2
      }
    }
  }
  return { width: w, height: h, rgba }
}

/** Pictures of one size side by side in rows of `columns`. */
export function sheetOf (pictures, columns = 4) {
  const [{ width: w, height: h }] = pictures
  const width = Math.min(columns, pictures.length) * w
  const out = { width, height: Math.ceil(pictures.length / columns) * h, rgba: null }
  out.rgba = new Uint8ClampedArray(4 * width * out.height).fill(255)
  pictures.forEach(({ rgba }, n) => {
    for (let y = 0; y < h - 2; y++) out.rgba.set(rgba.subarray(4 * y * w, 4 * ((y + 1) * w - 2)), 4 * ((Math.floor(n / columns) * h + y) * width + (n % columns) * w))
  })
  return out
}

/** The moves of a slow flight: the eye and the target, [x, y up, z] each, one step on. `size`: how
 * large the steps are; at 1 what lies at the target moves about a tenth of a pixel. `over`: the
 * height of the eye over the ground, by which the steps are smaller close to it. */
export const MOVES = {
  forward: (pose, step) => shifted(pose, [step * pose.ahead[0], 0, step * pose.ahead[1]]),
  side: (pose, step) => shifted(pose, [-step * pose.ahead[1], 0, step * pose.ahead[0]]),
  rise: (pose, step) => shifted(pose, [0, step, 0]),
  turn ({ eye, target }, step, size) {
    const [x, z] = [target[0] - eye[0], target[2] - eye[2]]
    const a = 0.00009 * size
    return { eye, target: [eye[0] + x * Math.cos(a) - z * Math.sin(a), target[1], eye[2] + x * Math.sin(a) + z * Math.cos(a)] }
  },
  zoom: ({ eye, target }, step, size) => ({ eye: eye.map((v, k) => v + (target[k] - v) * 0.00025 * size), target })
}
const shifted = ({ eye, target }, by) => ({ eye: eye.map((v, k) => v + by[k]), target: target.map((v, k) => v + by[k]) })

export function moved (move, { eye, target }, size = 1, over = Infinity) {
  const way = target.map((v, k) => v - eye[k])
  const flat = Math.hypot(way[0], way[2])
  const step = 0.00012 * size * Math.min(Math.hypot(...way), 2 * over)
  return MOVES[move]({ eye, target, ahead: flat ? [way[0] / flat, way[2] / flat] : [0, -1] }, step, size)
}

/** The pixels in the sky's own colour (255, 0, 255) that may be holes: below the row `horizon`, or
 * with something drawn above them. `inGround(x, y)`: the place the line of sight through a pixel
 * meets the ground inside the map, or null; asked of at most `most` of them. */
export function holesIn (frame, width, height, horizon, inGround, most = 2000) {
  const found = []
  for (let x = 0; x < width; x++) {
    let under = false
    for (let y = 0; y < height; y++) {
      const i = 4 * (y * width + x)
      if (frame[i] !== 255 || frame[i + 1] || frame[i + 2] !== 255) under = true
      else if (under || y > horizon) found.push([x, y])
    }
  }
  const each = Math.max(1, Math.ceil(found.length / most))
  let pixels = 0
  let first = null
  for (let k = 0; k < found.length; k += each) {
    const place = inGround(...found[k])
    if (!place) continue
    pixels += each
    first ??= { x: found[k][0], y: found[k][1], place }
  }
  return pixels ? { pixels, ...first } : null
}

// ------------------------------------------------------------------ in the page

const sizeOf = ({ renderer }) => {
  const gl = renderer.getContext()
  return [gl.drawingBufferWidth, gl.drawingBufferHeight]
}

/** The picture as it was drawn, RGBA from the top left. */
function read (rig) {
  const gl = rig.renderer.getContext()
  const [width, height] = sizeOf(rig)
  const upward = new Uint8Array(4 * width * height)
  gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, upward)
  const out = new Uint8Array(upward.length)
  const row = 4 * width
  for (let y = 0; y < height; y++) out.set(upward.subarray(y * row, (y + 1) * row), (height - 1 - y) * row)
  return out
}

/** Takes the clock of the page: time stands still but for `step`, which also draws. */
export function takeClock (page = window) {
  let now = page.performance.now()
  let waiting = []
  page.performance.now = () => now
  page.requestAnimationFrame = draw => waiting.push(draw)
  return {
    step (ms) {
      now += ms
      const due = waiting
      waiting = []
      for (const draw of due) draw(now)
    }
  }
}

const groundAt = (rig, x, z) => rig.part.at.surface?.heightAt(x, -z) ?? 0
const poseOf = ({ camera, controls }) => ({ eye: camera.position.toArray(), target: controls.target.toArray() })
function setPose (rig, { eye, target }) {
  rig.camera.position.fromArray(eye)
  rig.controls.target.fromArray(target)
  rig.controls.update()
}

async function png (picture) {
  const canvas = new OffscreenCanvas(picture.width, picture.height)
  canvas.getContext('2d').putImageData(new ImageData(picture.rgba, picture.width, picture.height), 0, 0)
  const bytes = new Uint8Array(await (await canvas.convertToBlob({ type: 'image/png' })).arrayBuffer())
  let text = ''
  for (let k = 0; k < bytes.length; k += 32768) text += String.fromCharCode(...bytes.subarray(k, k + 32768))
  return btoa(text)
}

/** A slow flight of `frames` frames, and the camera back where it was: { share, … squares, strip,
 * sheet }, the pictures as PNG in base64. */
export async function fly (rig, { move, frames = 40, size = 1 }) {
  const [width, height] = sizeOf(rig)
  const start = poseOf(rig)
  const blinks = new Blinks(width, height)
  const all = []
  // the first frames bring the shadows and the levels up to date
  for (let k = 0; k < 3; k++) rig.frame(performance.now())
  for (let n = 0, pose = start; n < frames; n++) {
    const over = pose.eye[1] - groundAt(rig, pose.eye[0], pose.eye[2])
    pose = moved(move, pose, size, Math.max(1, over))
    setPose(rig, pose)
    rig.frame(performance.now())
    all.push(read(rig))
    blinks.add(all.at(-1))
  }
  setPose(rig, start)
  const result = blinks.result()
  const rows = apart(result.squares).map(place => cropsOf(all, width, height, place))
  const seen = all.filter((_, n) => n % 5 === 0).map(frame => smaller(frame, width, height, 4))
  return { ...result, strip: rows.length ? await png(stripOf(rows)) : null, sheet: await png(sheetOf(seen)) }
}

/** A flight at the page's own speed, a frame at a time, of which every fifth is kept. What the page
 * changes from frame to frame, its levels of detail with the small houses, its trees and its shadow
 * maps, is held while the frame is drawn, then let go one after another, and how much of the
 * picture jumps by each is told. */
export class OwnSpeed {
  constructor (rig, clock) {
    const { map, lighting } = rig.look
    Object.assign(this, { rig, clock, start: poseOf(rig), count: 0, last: [], seen: [], jumps: [], size: sizeOf(rig) })
    this.held = [[map, 'setLevel'], [map.forest ?? map.field, 'select'], [lighting, 'update']].filter(([owner]) => owner)
    for (let k = 0; k < 3; k++) rig.frame(performance.now())
  }

  states () {
    const { map, lighting } = this.rig.look
    return {
      levels: map.grounds[0].geometry.userData.levels?.version,
      'small houses': map.small?.[0].visible,
      trees: map.forest ? map.forest.signature : map.field?.count,
      shadows: lighting.updates
    }
  }

  step (ms = 1000 / 30) {
    const { rig, held } = this
    const own = held.map(([owner, name]) => (Object.hasOwn(owner, name) ? owner[name] : null))
    const was = this.states()
    held.forEach(([owner, name]) => { owner[name] = () => {} })
    this.clock.step(ms)
    let after = read(rig)
    held.forEach(([owner, name], k) => {
      if (own[k]) owner[name] = own[k]
      else delete owner[name]
      rig.draw()
      const now = this.states()
      const what = Object.keys(now).filter(name => now[name] !== was[name])
      if (!what.length) return
      Object.assign(was, now)
      const before = after
      after = read(rig)
      this.jumps.push({ frame: this.count, what: what.join(', '), ...jump(before, after, ...this.size), crops: null })
    })
    this.last.push(after)
    if (this.last.length > 6) this.last.shift()
    if (this.count % 5 === 0) this.seen.push(smaller(after, ...this.size, 4))
    this.cut(3)
    this.count++
  }

  // The places of the jumps, once `after` frames more are there.
  cut (after) {
    for (const j of this.jumps) if (!j.crops && j.share > 0 && this.count - j.frame >= after) j.crops = cropsOf(this.last, ...this.size, { ...j, from: 0 })
  }

  async result () {
    this.cut(0)
    const jumps = [...this.jumps].sort((a, b) => b.share - a.share)
    const rows = jumps.filter(j => j.crops).slice(0, 4).map(j => j.crops)
    setPose(this.rig, this.start)
    return {
      frames: this.count,
      changes: jumps.length,
      jump: jumps[0]?.share ?? 0,
      jumps: jumps.slice(0, 12).map(({ crops, ...j }) => j),
      strip: rows.length ? await png(stripOf(rows)) : null,
      sheet: await png(sheetOf(this.seen, this.seen.length > 12 ? 8 : 4))
    }
  }
}

// The heights of a ground of every second point of `surface`, its squares parted from the south-west.
function coarser ({ x0, y0, nx, ny, step, h }) {
  const at = (i, j) => h[Math.min(ny - 1, 2 * j) * nx + Math.min(nx - 1, 2 * i)]
  return (x, y) => {
    const [u, v] = [(x - x0) / (2 * step), (y - y0) / (2 * step)]
    const [i, j] = [Math.floor(u), Math.floor(v)]
    const [a, b] = [u - i, v - j]
    return at(i, j) + (a > b ? a * (at(i + 1, j) - at(i, j)) + b * (at(i + 1, j + 1) - at(i + 1, j)) : b * (at(i, j + 1) - at(i, j)) + a * (at(i + 1, j + 1) - at(i, j + 1)))
  }
}

/** Looks for holes over the whole map, from the middle of every `square` metres, in four
 * directions, from `height` metres over the ground and `down` degrees under the horizon, at
 * `level` 0 (the full ground) or 1 (the simpler one). `without`: a block left out on purpose.
 * Gives { views, holes: [{ pixels, x, y, place, cam }] }, the worst first, and the picture of the worst. */
export async function sweep (rig, { square = 1000, height = 50, down = 5, level = 0, without = null }) {
  const { Color } = await import('three')
  const { look: { map, scene, lighting }, camera, part } = rig
  const { extent: [west, south, east, north], surface } = part.at
  scene.background = new Color(0xff00ff)
  for (const sky of [lighting.sky, lighting.backdrop]) if (sky) sky.layers.mask = 0
  // what closes the map at its rim would hide a hole from below
  for (const child of map.group.children) if (child.material?.userData.effect === 'natural-edge' || (child.isGroup && child !== map.forest?.group)) child.visible = false
  const { levels } = map.grounds[0].geometry.userData
  if (levels) {
    levels.look = () => false
    levels.far.fill(level)
    if (without !== null) levels.far[without] = 2
    levels.version++
  }
  const [w, h] = sizeOf(rig)
  const slope = down * Math.PI / 180
  const half = Math.tan(camera.fov * Math.PI / 360)
  const horizon = h / 2 * (1 - Math.tan(slope) / half)
  // the simpler ground has every second point of the full one
  const heightAt = level && surface ? coarser(surface) : (x, y) => groundAt(rig, x, -y)
  const inside = (x, y) => x > west + 30 && x < east - 30 && y > south + 30 && y < north - 30
  const inGround = (px, py) => {
    const ray = camera.position.clone().set((2 * (px + 0.5) / w - 1) * half * camera.aspect, (1 - 2 * (py + 0.5) / h) * half, -1).applyQuaternion(camera.quaternion).normalize()
    const { x, y, z } = camera.position
    for (let d = 5, step = 5; d < 20000; d += step, step = Math.max(5, d / 200)) {
      const at = [x + d * ray.x, -(z + d * ray.z)]
      if (!inside(...at)) return null
      if (y + d * ray.y < heightAt(...at)) return at.map(Math.round)
    }
    return null
  }
  const holes = []
  let views = 0
  let worst = null
  const [nx, ny] = [Math.ceil((east - west) / square), Math.ceil((north - south) / square)]
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const [x, y] = [west + (i + 0.5) * (east - west) / nx, south + (j + 0.5) * (north - south) / ny]
      const eye = [x, (surface?.heightAt(x, y) ?? 0) + height, -y]
      for (const [dx, dz] of [[0, -1], [1, 0], [0, 1], [-1, 0]]) {
        const far = Math.min(900, height / Math.tan(slope))
        setPose(rig, { eye, target: [eye[0] + dx * far, eye[1] - far * Math.tan(slope), eye[2] + dz * far] })
        rig.frame(performance.now())
        const frame = read(rig)
        views++
        const hole = holesIn(frame, w, h, horizon, inGround)
        if (!hole) continue
        holes.push({ ...hole, eye: eye.map(Math.round), heading: [0, 90, 180, 270][dx ? (dx > 0 ? 1 : 3) : dz < 0 ? 0 : 2] })
        if (!worst || hole.pixels > worst.pixels) worst = { pixels: hole.pixels, frame }
      }
    }
  }
  holes.sort((a, b) => b.pixels - a.pixels)
  return { views, found: holes.length, holes: holes.slice(0, 20), sheet: worst && await png(smaller(worst.frame, w, h, 1)) }
}
