// Memory given back at once. A block nobody needs any more waits for the browser's collector,
// which may let gigabytes gather first; a block moved to nothing is gone.

/** Gives back the memory of buffers or typed arrays; they must not be used again. */
export function free (...blocks) {
  for (const block of blocks) {
    const buffer = block?.buffer ?? block
    if (buffer instanceof ArrayBuffer && buffer.byteLength && buffer.transfer) buffer.transfer(0)
  }
}
