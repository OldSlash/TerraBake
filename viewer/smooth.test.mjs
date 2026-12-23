import test from 'node:test'
import assert from 'node:assert/strict'
import { FrameRate, Glide, wheelStep } from './smooth.js'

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
