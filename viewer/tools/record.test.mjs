import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Blinks, LEAVES, SQUARE, apart, cropsOf, holesIn, jump, moved, sheetOf, smaller, stripOf } from './flight.js'
import { LOOKS, MOVES, STATIONS, addressOf, clean, folderOf, line, parseArgs, plan } from './record.mjs'

const [W, H] = [120, 80]
const plain = (r = 100, g = 100, b = 100) => {
  const frame = new Uint8Array(4 * W * H)
  for (let i = 0; i < frame.length; i += 4) frame.set([r, g, b, 255], i)
  return frame
}
const put = (frame, x, y, colour) => { frame.set(colour, 4 * (y * W + x)); return frame }
const marks = frames => {
  const blinks = new Blinks(W, H)
  for (const frame of frames) blinks.add(frame)
  return blinks.result()
}

test('a pixel that leaves its colour for one frame and comes back is a blink', () => {
  const frames = Array.from({ length: 12 }, (_, n) => (n % 4 === 2 ? put(plain(), 50, 45, [100, 160, 100]) : plain()))
  const { share, most, worst, over, squares } = marks(frames)
  assert.equal(share, 100 / (W * H))
  assert.equal(most, 1)
  assert.equal(worst, 3)
  assert.equal(over, 1)
  assert.deepEqual(squares, [{ x: SQUARE, y: SQUARE, sum: 180, times: 3 }])
  // darker for a frame is one too, and what is no more than LEAVES is none
  assert.equal(marks([plain(), put(plain(), 5, 5, [100, 100, 40]), plain()]).squares.length, 1)
  assert.equal(marks([plain(), put(plain(), 5, 5, [100 + LEAVES, 100, 100]), plain()]).squares.length, 0)
})

test('an edge that moves on is no blink, nor is light that changes slowly', () => {
  const edge = n => {
    const frame = plain()
    for (let y = 0; y < H; y++) for (let x = 0; x < 20 + 3 * n; x++) put(frame, x, y, [220, 220, 220])
    return frame
  }
  assert.equal(marks(Array.from({ length: 12 }, (_, n) => edge(n))).share, 0)
  const light = Array.from({ length: 40 }, (_, n) => plain(...Array(3).fill(Math.round(120 + 90 * Math.sin(n / 6)))))
  assert.equal(marks(light).share, 0)
})

test('a jump is told by its share and by the square where it is largest', () => {
  const after = plain()
  for (let y = 42; y < 52; y++) for (let x = 85; x < 95; x++) put(after, x, y, [160, 100, 100])
  put(after, 3, 3, [160, 100, 100])
  assert.deepEqual(jump(plain(), after, W, H), { share: 101 / (W * H) * 100, x: 2 * SQUARE, y: SQUARE })
})

test('the strips are cut from the frames around the change, apart from one another', () => {
  assert.deepEqual(apart([{ x: 0, y: 0 }, { x: 40, y: 0 }, { x: 400, y: 0 }]).map(s => s.x), [0, 400])
  const frames = Array.from({ length: 10 }, (_, n) => (n < 6 ? plain() : plain(200, 200, 200)))
  const crops = cropsOf(frames, W, H, { x: 40, y: 40 }, { size: 16, count: 6 })
  assert.deepEqual(crops.map(c => c[0]), [100, 100, 100, 200, 200, 200])
  const strip = stripOf([crops, crops], { size: 16, zoom: 3 })
  assert.deepEqual([strip.width, strip.height], [6 * 48, 2 * 48])
  assert.equal(strip.rgba[4 * (48 * strip.width + 3 * 48)], 200)
  const small = smaller(plain(8, 16, 32), W, H, 4)
  assert.deepEqual([small.width, small.height, ...small.rgba.slice(0, 4)], [30, 20, 8, 16, 32, 255])
  const sheet = sheetOf([small, small, small], 2)
  assert.deepEqual([sheet.width, sheet.height], [60, 40])
})

test('the moves go by small steps, smaller near the ground', () => {
  const pose = { eye: [0, 600, 800], target: [0, 0, 0] }
  const near = (a, b) => a.forEach((v, k) => assert.ok(Math.abs(v - b[k]) < 1e-9, `${a} is not ${b}`))
  near(moved('forward', pose).eye, [0, 600, 799.88])
  near(moved('forward', pose, 1, 50).eye, [0, 600, 799.988])
  near(moved('side', pose).target, [0.12, 0, 0])
  near(moved('rise', pose, 2).eye, [0, 600.24, 800])
  near(moved('zoom', pose, 4).eye, [0, 599.4, 799.2])
  const turned = moved('turn', pose)
  near(turned.eye, pose.eye)
  assert.ok(Math.abs(Math.hypot(turned.target[0], turned.target[2] - 800) - 800) < 1e-9 && turned.target[0] !== 0)
})

test('a hole is the colour of the sky where the ground should be', () => {
  const sky = [255, 0, 255, 255]
  const frame = plain()
  for (let y = 0; y < 30; y++) for (let x = 0; x < W; x++) put(frame, x, y, sky)
  assert.equal(holesIn(frame, W, H, 30, () => [1, 2]), null)
  put(frame, 60, 50, sky)
  put(frame, 61, 50, sky)
  assert.deepEqual(holesIn(frame, W, H, 30, () => [1, 2]), { pixels: 2, x: 60, y: 50, place: [1, 2] })
  // seen past the end of the map, or under a bridge, it is none
  assert.equal(holesIn(frame, W, H, 30, () => null), null)
})

test('the plan of all flights has every area, look, height and move, slow and at the page\'s speed', () => {
  const jobs = plan(parseArgs(['--all']))
  assert.equal(jobs.length, Object.keys(STATIONS).length * LOOKS.length * 3)
  for (const job of jobs) {
    assert.deepEqual(job.flights.filter(f => !f.own).map(f => f.move), MOVES)
    assert.equal(job.flights.filter(f => f.own).length, job.name.endsWith('afar') ? 6 : 5)
    assert.equal(job.flights.at(-1).move, 'zoom')
  }
  assert.deepEqual(plan(parseArgs(['--all', '--areas', 'tokyo', '--looks', 'plain', '--stations', 'low', '--moves', 'turn'])).map(j => [j.name, j.flights]), [['tokyo-plain-low', [{ move: 'turn', own: false }, { move: 'turn', own: true }]]])
  assert.equal(plan(parseArgs(['--sweep', '--areas', 'boston'])).length, 3)
  const [one] = plan(parseArgs(['--area', 'bangkok', '--view', 'canals', '--look', 'plain']))
  assert.equal(addressOf(one, { base: 'http://x', page: '/viewer/index.html' }), 'http://x/viewer/index.html?file=/data/baked/bangkok.city.parquet&terrain=1&view=canals')
  for (const wrong of [['--look', 'old'], ['--move', 'fall', '--area', 'tokyo'], ['--nothing'], ['--area'], []]) assert.throws(() => parseArgs(wrong))
})

test('a recording is deleted whole, one broken off as well', () => {
  const root = join(mkdtempSync(join(tmpdir(), 'flights-')), 'flights')
  writeFileSync(join(folderOf('one', root), 'half.png'), 'x')
  writeFileSync(join(folderOf('two', root), 'flights.json'), '{}')
  folderOf('one', root)
  assert.ok(!existsSync(join(root, 'one', 'half.png')))
  assert.ok(clean(root) && !existsSync(root))
  assert.ok(clean(root))
})

test('a line says what was found', () => {
  assert.equal(line({ name: 'a', share: 0.5, mean: 12.4, over: 2, worst: 7, squares: [{ x: 40, y: 80, times: 7 }] }), 'a: 0.50 % of the pixels blink, 12 in a frame, 2 squares over 2 of 40, worst 7, at 40,80 (7)')
  assert.equal(line({ name: 'a', views: 8, found: 0, holes: [] }), 'a: 8 views, holes in 0')
  assert.equal(line({ name: 'a', frames: 40, changes: 1, jump: 1.5, jumps: [{ what: 'levels', frame: 3, share: 1.5, x: 0, y: 40 }] }), 'a: 1 changes in 40 frames, the largest jump 1.50 % of the picture; levels in frame 3: 1.50 % at 0,40')
})
