// The points of a mesh each once. What is cut along the squares of the ground comes in pieces, and
// every piece brings its own corners, though most lie where those of its neighbours do.

/**
 * A mesh whose points that are the same to the bit, place and colour, are one: `positions` three
 * numbers a point, `colours` three bytes, `index`. The triangles stay as they are and in their order.
 */
export function weld (mesh) {
  const { positions, colours, index } = mesh
  const count = positions.length / 3
  if (count < 2) return mesh
  const bits = new Uint32Array(positions.buffer, positions.byteOffset, positions.length)
  let size = 16
  while (size < 1.5 * count) size *= 2
  const table = new Int32Array(size).fill(-1) // by the hash of a point, its new number
  const now = new Uint32Array(count) // point -> its new number
  let n = 0
  for (let v = 0; v < count; v++) {
    const [a, b, c] = [3 * v, 3 * v + 1, 3 * v + 2]
    let h = Math.imul(bits[a], 0x9e3779b1) ^ Math.imul(bits[c], 0x85ebca6b)
    h = Math.imul(h ^ h >>> 15, 0xc2b2ae35)
    for (h = (h ^ h >>> 13) & size - 1; ; h = h + 1 & size - 1) {
      const w = table[h]
      if (w < 0) {
        // the first of its place: it moves up to the points kept before it
        table[h] = now[v] = n
        if (n !== v) for (let k = 0; k < 3; k++) { bits[3 * n + k] = bits[a + k]; colours[3 * n + k] = colours[a + k] }
        n++
        break
      }
      if (bits[3 * w] === bits[a] && bits[3 * w + 1] === bits[b] && bits[3 * w + 2] === bits[c] &&
        colours[3 * w] === colours[a] && colours[3 * w + 1] === colours[b] && colours[3 * w + 2] === colours[c]) {
        now[v] = w
        break
      }
    }
  }
  if (n === count) return mesh
  for (let i = 0; i < index.length; i++) index[i] = now[index[i]]
  return { ...mesh, positions: positions.slice(0, 3 * n), colours: colours.slice(0, 3 * n), index }
}
