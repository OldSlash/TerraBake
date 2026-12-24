// The wheel's steps made one motion, the flight by keys, and the count of frames that tells the
// truth of them.

// How fast the camera follows the wheel and the keys: after this many milliseconds a third of the
// way, or of the change of speed, is left.
const FOLLOW_MS = 85
const NEAREST_M = 5
const FARTHEST_M = 300000

/** What a wheel event asks for, as the logarithm of the change of distance: about 5 % a notch. */
export function wheelStep ({ deltaY, deltaMode = 0, ctrlKey = false }) {
  const pixels = deltaY * (deltaMode === 1 ? 16 : deltaMode === 2 ? 100 : 1) * (ctrlKey && deltaMode === 0 && Math.abs(deltaY) < 50 ? 10 : 1)
  return Math.max(-400, Math.min(400, pixels)) / 100 * WHEEL
}
const WHEEL = 0.13

/** The way to a distance that the camera still has to go, given out frame by frame. */
export class Glide {
  constructor () { this.left = 0 }

  get moving () { return this.left !== 0 }

  /** `step` of wheelStep more, from `distance` metres. */
  add (step, distance) {
    const at = Math.log(distance)
    const goal = Math.min(Math.log(FARTHEST_M), Math.max(Math.log(NEAREST_M), at + this.left + step))
    this.left = goal - at
  }

  stop () { this.left = 0 }

  /** The factor of the distance for a frame `ms` after the one before. */
  step (ms) {
    const part = Math.abs(this.left) < 5e-5 ? 1 : 1 - Math.exp(-Math.min(ms, 100) / FOLLOW_MS)
    const way = this.left * part
    this.left = part === 1 ? 0 : this.left - way
    return Math.exp(way)
  }
}

// A second of flight goes this part of the distance to what the camera looks at, and no less than
// so many metres.
export const FLIGHT_SHARE = 0.9
export const FLIGHT_SLOWEST_M = 80
// The distance is followed more slowly than the keys, so that a ridge under the view is no jolt.
const EVEN_MS = 300
// However far it leaps, the speed grows or falls by no more than this a second, as a logarithm:
// 9 % from frame to frame at 30 frames a second, 4 % at 60.
const STEEPEST = 2.5
// A speed this near to the one asked for, as a part of it, is that one: a start or a stop is over
// after FOLLOW_MS * ln(40), 0.31 s, a turn back after 0.37 s.
const NEAR = 1 / 40
// A longer frame goes in steps of this, so that the way is the same at any rate.
const STEP_MS = 1000 / 120

/** The flight by keys: the speed of the camera, which follows what the keys ask for. */
export class Flight {
  constructor () {
    this.speed = [0, 0, 0] // metres a second
    this.distance = null // the smoothed distance that the speed is taken from; none at rest
  }

  get moving () { return this.distance !== null }

  /** The way of the next `ms`. `wanted`: the direction the keys ask for, a vector of length 1, or
   * null. `distanceAt(way)`: how far what the camera looks at is from the place `way` further on. */
  step (ms, wanted, distanceAt) {
    const way = [0, 0, 0]
    for (let left = ms; left > 1e-6 && (wanted || this.moving); left -= STEP_MS) this.go(way, Math.min(left, STEP_MS), wanted, distanceAt)
    return way
  }

  go (way, ms, wanted, distanceAt) {
    // the run-out keeps the distance, and with it the time it takes
    if (wanted) {
      const far = Math.max(FLIGHT_SLOWEST_M / FLIGHT_SHARE, distanceAt(way))
      this.distance ??= far
      const most = STEEPEST * ms / 1000
      const change = Math.log(far / this.distance) * (1 - Math.exp(-ms / EVEN_MS))
      this.distance *= Math.exp(Math.max(-most, Math.min(most, change)))
    }
    const full = FLIGHT_SHARE * this.distance
    const goal = wanted ? wanted.map(v => v * full) : [0, 0, 0]
    const gap = this.speed.map((v, k) => v - goal[k])
    // the time until the rest of the gap is too small to be seen
    const until = FOLLOW_MS * Math.log(Math.hypot(...gap) / (NEAR * full))
    const closes = until <= ms
    const left = Math.exp(-Math.max(0, closes ? until : ms) / FOLLOW_MS)
    for (let k = 0; k < 3; k++) {
      way[k] += (goal[k] * ms + gap[k] * FOLLOW_MS * (1 - left)) / 1000
      this.speed[k] = closes ? goal[k] : goal[k] + gap[k] * left
    }
    if (closes && !wanted) this.distance = null
  }
}

/** Frames a second while something moves. At rest no frame is drawn, which is not slowness: the
 * last number stands until the next motion. */
export class FrameRate {
  constructor () {
    this.times = []
    this.value = null
  }

  /** A frame drawn at `now`; `goesOn`: the frame before had already asked for this one, so that
   * the time between them is all its own. Gives the frames a second, null before the first. */
  frame (now, goesOn) {
    const { times } = this
    if (times.length && !goesOn && now - times.at(-1) > 120) times.length = 0
    times.push(now)
    while (now - times[0] > 500 && times.length > 2) times.shift()
    if (now - times[0] >= 150 || times.length > 12) this.value = Math.round(1000 * (times.length - 1) / (now - times[0]))
    return this.value
  }
}
