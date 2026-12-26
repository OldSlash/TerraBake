// Writes made-up vector tiles for the tests, so that no map data is needed for them.

export function varint (n) {
  const out = []
  for (; n >= 128; n = Math.floor(n / 128)) out.push(n % 128 + 128)
  return [...out, n]
}

/** A field of bytes under a number. */
export const bytesField = (number, bytes) => [...varint(number * 8 + 2), ...varint(bytes.length), ...bytes]
const numberField = (number, value) => [...varint(number * 8), ...varint(value)]
const zigzag = n => (n < 0 ? -2 * n - 1 : 2 * n)
const utf8 = s => [...new TextEncoder().encode(s)]

function value (v) {
  if (typeof v === 'string') return bytesField(1, utf8(v))
  if (typeof v === 'boolean') return numberField(7, Number(v))
  if (!Number.isInteger(v)) return [25, ...new Uint8Array(Float64Array.of(v).buffer)]
  return v < 0 ? numberField(6, zigzag(v)) : numberField(5, v)
}

function geometry (type, parts) {
  const out = []
  let [x, y] = [0, 0]
  const step = ([px, py]) => {
    out.push(...varint(zigzag(px - x)), ...varint(zigzag(py - y)));
    [x, y] = [px, py]
  }
  for (const part of parts) {
    out.push(...varint(1 + 8))
    step(part[0])
    if (type === 1) continue
    out.push(...varint(2 + 8 * (part.length - 1)))
    part.slice(1).forEach(step)
    if (type === 3) out.push(...varint(7 + 8))
  }
  return out
}

/** The bytes of a tile of `layers`: [{ name, extent, features: [{ type, props, parts }] }], the parts lists
 * of [x, y]. */
export function encodeTile (layers) {
  return Uint8Array.from(layers.flatMap(({ name, extent = 4096, features }) => {
    const keys = []
    const values = []
    const place = (list, item) => (list.includes(item) ? list.indexOf(item) : list.push(item) - 1)
    const written = features.map(({ type, props, parts }) => {
      const tags = Object.entries(props).flatMap(([k, v]) => [...varint(place(keys, k)), ...varint(place(values, v))])
      return bytesField(2, [...bytesField(2, tags), ...numberField(3, type), ...bytesField(4, geometry(type, parts))])
    })
    return bytesField(3, [...numberField(15, 2), ...bytesField(1, utf8(name)), ...written.flat(), ...keys.flatMap(k => bytesField(3, utf8(k))), ...values.flatMap(v => bytesField(4, value(v))), ...numberField(5, extent)])
  }))
}
