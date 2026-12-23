// The small houses of a map drawn light.

/** The side of the houses that are left out where they would be hardly a pixel, in metres. */
export const SMALL_M = 10

/** Whether the small houses of a map drawn light are drawn from `distance` metres on a picture
 * `height` pixels high: not where they are hardly more than a pixel. */
export const smallSeen = (distance, height, fov = 45) => SMALL_M * height / (2 * Math.tan(fov * Math.PI / 360) * distance) > 1.5
