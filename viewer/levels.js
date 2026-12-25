import { THREE } from './three-of-page.js'
import { free } from './free.js'

// The smaller levels of layered pictures, worked out beside them. The graphics card can make them itself, but
// on the way it keeps several copies of the picture: on the built-in card one of 8 MB takes 27 so and 55
// otherwise.

const sizesOf = n => Array.from({ length: Math.log2(n) + 1 }, (_, l) => n >> l)

/** The bytes of a picture of `n` x `n` texels, four each, or of `layers` of them, with every smaller level behind
 * it, down to one texel; as the built-in cards make them: the mean of four, a half downward, but that of 127. */
export function withLevels (pixels, n, layers = 1) {
  const sizes = sizesOf(n)
  const out = new Uint8Array(4 * layers * sizes.reduce((sum, s) => sum + s * s, 0))
  out.set(pixels)
  let from = 0
  let to = pixels.length
  for (const s of sizes.slice(1)) {
    const row = 8 * s
    for (let layer = 0; layer < layers; layer++) {
      for (let y = 0; y < s; y++, from += row) {
        for (let x = 0; x < s; x++, from += 4) {
          for (let k = 0; k < 4; k++, from++, to++) {
            const sum = out[from] + out[from + 4] + out[from + row] + out[from + row + 4]
            out[to] = sum === 510 ? 128 : sum + 1 >> 2
          }
        }
      }
    }
  }
  return out
}

/** Such a picture without levels in half its size, as its second level is. */
export const halved = (pixels, n) => withLevels(pixels, n).slice(pixels.length, pixels.length + n * n)

/** The levels of what `withLevels` gave, as a texture takes them. */
export function levelsOf (bytes, n, layers = 1) {
  let at = 0
  return sizesOf(n).map(s => ({ data: bytes.subarray(at, at += 4 * s * s * layers), width: s, height: s }))
}

/** Tiled pictures of `n` x `n` texels in `layers` layers, as a texture that is sent once and leaves the page
 * then. `bytes`: with their levels (`withLevels`) or without. */
export function layeredTexture (bytes, n, layers) {
  const levels = levelsOf(hasLevels(bytes, n, layers) ? bytes : withLevels(bytes, n, layers), n, layers)
  // three.js takes the levels of layered pictures only under this name; the bytes are plain ones
  const map = new THREE.CompressedArrayTexture(levels, n, n, layers, THREE.RGBAFormat, THREE.UnsignedByteType)
  map.wrapS = map.wrapT = THREE.RepeatWrapping
  map.magFilter = THREE.LinearFilter
  map.minFilter = THREE.LinearMipmapLinearFilter
  map.needsUpdate = true
  map.onUpdate = () => {
    map.onUpdate = null
    free(levels[0].data)
    for (const level of levels) level.data = null
  }
  return map
}

/** Whether these are the bytes of such a picture with all its levels. */
export const hasLevels = (bytes, n, layers = 1) => bytes?.length === 4 * layers * sizesOf(n).reduce((sum, s) => sum + s * s, 0)
