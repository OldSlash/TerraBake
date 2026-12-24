// Memory given back at once. A block nobody needs any more waits for the browser's collector,
// which may let gigabytes gather first; a block moved to nothing is gone.

/** Gives back the memory of buffers or typed arrays; they must not be used again. */
export function free (...blocks) {
  for (const block of blocks) {
    const buffer = block?.buffer ?? block
    if (buffer instanceof ArrayBuffer && buffer.byteLength && buffer.transfer) buffer.transfer(0)
  }
}

/** Lets go of the pixels of a texture once they are on the graphics card. */
export function freeWhenSent (texture) {
  texture.onUpdate = () => {
    texture.onUpdate = null
    free(texture.image.data)
    texture.image.data = null
  }
  return texture
}

/** The memory blocks a value holds. */
export function blocksOf (value, found = new Set()) {
  if (!value || typeof value !== 'object') return found
  if (ArrayBuffer.isView(value)) found.add(value.buffer)
  else if (value instanceof ArrayBuffer) found.add(value)
  else if (Array.isArray(value)) { if (value.some(v => v && typeof v === 'object')) for (const v of value) blocksOf(v, found) } else if (value instanceof Map) for (const v of value.values()) blocksOf(v, found)
  else if (!(value instanceof Set)) for (const v of Object.values(value)) blocksOf(v, found)
  return found
}

/** Gives back the memory of `values`, whatever they hold, but for what `kept` holds too. Memory that a step
 * lets lie waits for the collector of its thread, which begins at some 64 megabytes, in every thread. */
export function freeBut (kept, ...values) {
  const keep = blocksOf(kept)
  for (const block of blocksOf(values)) if (!keep.has(block)) free(block)
}
