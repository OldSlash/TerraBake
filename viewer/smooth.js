// The wheel's steps made one motion, and the count of frames that tells the truth of it.

// How fast the camera follows the wheel: after this many milliseconds a third of the way is left.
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
