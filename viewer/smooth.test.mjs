import test from 'node:test'
import assert from 'node:assert/strict'
import { FLIGHT_SHARE, FLIGHT_SLOWEST_M, Flight, FrameRate, Glide, wheelStep } from './smooth.js'

test('a notch of the wheel becomes many frames of one motion, to the same place at any rate', () => {
  for (const ms of [1000 / 120, 1000 / 60, 1000 / 30]) {
    const glide = new Glide()
    glide.add(wheelStep({ deltaY: 100 }), 1000)
    let distance = 1000
    let frames = 0
    let last = Infinity
    while (glide.moving) {
      const next = distance * glide.step(ms)
      assert.ok(next > distance && next - distance <= last + 1e-4 * distance) // it slows down, never back
      last = next - distance
      distance = next
      frames++
    }
    assert.ok(Math.abs(distance - 1000 * Math.exp(0.13)) < 1e-6, String(distance))
    assert.ok(frames * ms > 200 && frames * ms < 900, String(frames * ms))
  }
})

test('notches add up, and end at the bounds', () => {
  const glide = new Glide()
  for (let k = 0; k < 3; k++) glide.add(wheelStep({ deltaY: -100 }), 1000)
  assert.ok(Math.abs(glide.left + 0.39) < 1e-9)
  for (let k = 0; k < 500; k++) glide.add(wheelStep({ deltaY: -100 }), 1000)
  assert.ok(Math.abs(1000 * Math.exp(glide.left) - 5) < 1e-6)
})

test('a wheel in lines and a pinch count as much as one in pixels', () => {
  assert.ok(Math.abs(wheelStep({ deltaY: 3, deltaMode: 1 }) / wheelStep({ deltaY: 48 }) - 1) < 1e-9)
  assert.ok(wheelStep({ deltaY: 4, ctrlKey: true }) > wheelStep({ deltaY: 4 }))
})

test('the frame rate is that of the motion, and a rest does not count', () => {
  const rate = new FrameRate()
  let now = 0
  for (let k = 0; k < 60; k++) rate.frame(now += 1000 / 120, true)
  assert.equal(rate.value, 120)
  now += 5000
  assert.equal(rate.frame(now, false), 120) // the first frame after a rest says nothing new
  for (let k = 0; k < 60; k++) rate.frame(now += 1000 / 120, true)
  assert.equal(rate.value, 120)
})

test('real slowness is told, however slow', () => {
  const rate = new FrameRate()
  let now = 0
  for (let k = 0; k < 20; k++) rate.frame(now += 200, true)
  assert.equal(rate.value, 5)
  for (let k = 0; k < 40; k++) rate.frame(now += 50, false)
  assert.equal(rate.value, 20)
})

const AHEAD = [0, 0, -1]
const RATES = [30, 60, 120, 144]
const long = v => Math.hypot(...v)

// A flight at `rate` frames a second: `keys` is [[from, to, direction], ...] in milliseconds, and
// `far(place)` the distance to what is looked at from there. Gives the way of every frame.
function flown (rate, ms, keys, far, flight = new Flight()) {
  const place = [0, 0, 0]
  const frames = []
  for (let n = 0; n < Math.round(ms * rate / 1000); n++) {
    const now = n * 1000 / rate
    const wanted = keys.find(([from, to]) => now >= from - 1e-6 && now < to - 1e-6)?.[2] ?? null
    const way = flight.step(1000 / rate, wanted, more => far(place.map((v, k) => v + more[k])))
    way.forEach((v, k) => { place[k] += v })
    frames.push({ way, moving: flight.moving, asks: Boolean(wanted) })
  }
  return { place, frames, flight }
}

test('flight: a second of a key goes 0.9 of the distance, whatever the distance, and no less than 80 m', () => {
  for (const rate of RATES) {
    for (const [far, way] of [[1000, 900], [30000, 27000], [100, 90], [57, 80], [1, 80]]) {
      const { place, flight } = flown(rate, 2000, [[0, 1000, AHEAD]], () => far)
      assert.ok(Math.abs(long(place) / way - 1) < 1e-9, `${far} m at ${rate}: ${long(place)}`)
      assert.equal(flight.moving, false)
    }
  }
  assert.deepEqual([FLIGHT_SHARE, FLIGHT_SLOWEST_M], [0.9, 80])
})

test('flight: the same way at any rate of frames, also where the distance changes on the way', () => {
  const cases = {
    ahead: [AHEAD, () => 500],
    'up, and further from the ground with it': [[0, 1, 0], ([, y]) => 1.41 * (300 + y)],
    'over a ridge': [AHEAD, ([, , z]) => (z < -400 && z > -700 ? 150 : 1500)]
  }
  for (const [name, [direction, far]] of Object.entries(cases)) {
    const ways = [30, 60, 120, 144, 23].map(rate => long(flown(rate, 3000, [[0, 2000, direction]], far).place))
    for (const way of ways) assert.ok(Math.abs(way / ways[2] - 1) < 0.02, `${name}: ${ways.map(Math.round)}`)
  }
})

test('flight: it gathers speed and runs out over several frames, each within 0.4 s', () => {
  for (const rate of RATES) {
    const { frames } = flown(rate, 3000, [[0, 1500, AHEAD]], () => 1000)
    const ways = frames.map(f => long(f.way) * rate)
    const letGo = Math.round(1.5 * rate)
    const late = Math.ceil(0.4 * rate)
    assert.ok(ways[0] < 0.4 * 900)
    for (let k = 1; k < late; k++) assert.ok(ways[k] >= ways[k - 1] - 1e-9 && ways[letGo + k] <= ways[letGo + k - 1])
    for (const way of ways.slice(late, letGo)) assert.ok(Math.abs(way - 900) < 1e-6)
    const out = ways.slice(letGo).filter(way => way > 0).length
    assert.ok(out > 5 && out <= late, `${out} frames at ${rate}`)
    // it asks for no more frames
    assert.equal(frames[letGo + late - 1].moving, false)
    assert.ok(frames.slice(letGo + late).every(f => !f.moving && long(f.way) === 0))
  }
})

test('flight: the run-out ends in time from any height of the ground', () => {
  // the view leaves a far valley for a near slope just before the key is let go of
  for (const near of [10, 100, 5000]) {
    const far = ([, , z]) => (z < -30000 ? near : 10000)
    const flight = new Flight()
    const place = [0, 0, 0]
    const step = wanted => flight.step(1000 / 60, wanted, more => far(place.map((v, k) => v + more[k]))).forEach((v, k) => { place[k] += v })
    while (place[2] > -30000) step(AHEAD)
    for (let k = 0; k < 12; k++) step(AHEAD)
    let frames = 0
    while (flight.moving) { step(null); frames++ }
    assert.ok(frames <= 24, String(frames))
  }
})

test('flight: a turn bends, and turning back takes no more than 0.4 s', () => {
  for (const rate of [30, 60, 120]) {
    const { frames } = flown(rate, 3000, [[0, 1500, AHEAD], [1500, 3000, [1, 0, 0]]], () => 1000)
    const at = Math.round(1.5 * rate)
    let angle = 0
    let most = 0
    for (let k = at; k < at + rate; k++) {
      const next = Math.atan2(frames[k].way[0], -frames[k].way[2])
      assert.ok(next >= angle - 1e-9) // never back
      most = Math.max(most, next - angle)
      angle = next
      assert.ok(long(frames[k].way) * rate > 0.7 * 900) // and it does not stop for it
    }
    assert.ok(Math.abs(angle - Math.PI / 2) < 1e-9 && most < 1500 / rate * Math.PI / 180, String(most))
    const back = flown(rate, 3000, [[0, 1500, AHEAD], [1500, 3000, [0, 0, 1]]], () => 1000).frames
    assert.ok(Math.abs(back[at + Math.ceil(0.4 * rate)].way[2] * rate - 900) < 1e-6)
  }
})

test('flight: over ridges and roofs the way changes by less than a tenth from frame to frame', () => {
  for (const rate of [30, 60, 120]) {
    for (const [low, high] of [[1000, 1100], [300, 3000], [20, 20000]]) {
      const { frames } = flown(rate, 12000, [[0, 12000, AHEAD]], ([, , z]) => (Math.floor(-z / (2 * high)) % 2 ? low : high))
      const ways = frames.slice(Math.ceil(0.4 * rate)).map(f => long(f.way))
      for (let k = 1; k < ways.length; k++) assert.ok(Math.abs(ways[k] / ways[k - 1] - 1) < 0.1, `${low} to ${high} at ${rate}: ${ways[k] / ways[k - 1]}`)
      assert.ok(Math.max(...ways) / Math.min(...ways) > 1.05) // it does follow
    }
  }
})

test('flight: a long frame is cut into steps, not shortened', () => {
  const far = ([, , z]) => 1000 - z / 2
  const even = flown(120, 700, [[0, 700, AHEAD]], far).place
  const flight = new Flight()
  assert.ok(Math.abs(flight.step(700, AHEAD, ([, , z]) => 1000 - z / 2)[2] / even[2] - 1) < 1e-3)
  // and one after the key was let go of ends the flight, however long
  const rest = flight.step(60000, null, () => 1000)
  assert.ok(-rest[2] > 50 && -rest[2] < 120, String(rest[2]))
  assert.equal(flight.moving, false)
  assert.deepEqual(flight.step(16, null, () => 1000), [0, 0, 0])
})
