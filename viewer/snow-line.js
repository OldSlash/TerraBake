// The height of the snow line (?snow=): by hand in metres, or by itself from the terrain, as
// in summer. Pure; the slider is controls.js's. Any look can use it: snow
// begins at the line and is whole FULL_M above it, less on steep ground.

/** The lowest the line lies by itself: tops below it are bare in summer. */
export const LOWEST_M = 2580
export const FULL_M = 400
/** The part of an area that may lie above its own line. */
export const SHARE = 0.15
/** What ?snow= takes: 0 to this many metres. */
export const MOST_M = 9000
export const STEP_M = 20
/** Snow is offered to be set where the ground reaches this height. */
export const SNOW_FROM_M = 500

/**
 * The summer snow line of a terrain, from its heights in metres (those that are not finite are
 * left out): LOWEST_M, or, where more than SHARE of the area is higher than that, the height
 * that only SHARE of it reaches, to 10 m.
 */
export function autoSnowLine (heights) {
  const above = []
  let count = 0
  let higher = 0
  for (const h of heights) {
    if (!Number.isFinite(h)) continue
    count++
    if (h < LOWEST_M) continue
    const k = Math.floor((h - LOWEST_M) / 10)
    above[k] = (above[k] || 0) + 1
    higher++
  }
  let k = 0
  for (; higher > SHARE * count; k++) higher -= above[k] || 0
  return LOWEST_M + 10 * k
}

/** The heights the line can be set to for an area: from snow everywhere to snow nowhere. */
export function snowRange (heights) {
  let low = Infinity
  let high = -Infinity
  for (const h of heights) if (Number.isFinite(h)) { low = Math.min(low, h); high = Math.max(high, h) }
  if (low > high) low = high = 0
  const min = Math.max(0, Math.floor((low - 2 * FULL_M) / STEP_M) * STEP_M)
  const max = Math.min(MOST_M, Math.max(min + STEP_M, Math.ceil((high + FULL_M) / STEP_M) * STEP_M))
  return { min, max, step: STEP_M }
}
