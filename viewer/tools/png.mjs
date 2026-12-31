// PNG decoding and the screenshot checks, with no package: zlib from Node, the five row
// filters, 8-bit grey, RGB or RGBA without interlace (what Chromium writes for a screenshot).

import { deflateSync, inflateSync } from 'node:zlib'

export const SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])

export class PngError extends Error {}

/**
 * Decode a PNG into { width, height, rgba } with 4 bytes per pixel.
 * @param {Uint8Array} bytes
 */
export function decodePng (bytes) {
  const data = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (data.length < 8 || !data.subarray(0, 8).equals(SIGNATURE)) throw new PngError('not a PNG file')
  let position = 8
  let width = 0
  let height = 0
  let channels = 0
  const idat = []
  while (position + 8 <= data.length) {
    const length = data.readUInt32BE(position)
    const type = data.toString('latin1', position + 4, position + 8)
    const body = data.subarray(position + 8, position + 8 + length)
    if (body.length !== length) throw new PngError('truncated chunk ' + type)
    if (type === 'IHDR') {
      width = body.readUInt32BE(0)
      height = body.readUInt32BE(4)
      const depth = body[8]
      const colour = body[9]
      if (depth !== 8 || body[12] !== 0) throw new PngError('only 8-bit, non-interlaced PNG files are read')
      if (colour === 6) channels = 4
      else if (colour === 2) channels = 3
      else if (colour === 0) channels = 1
      else throw new PngError('only grey, RGB and RGBA PNG files are read')
    } else if (type === 'IDAT') {
      idat.push(body)
    } else if (type === 'IEND') {
      break
    }
    position += 12 + length
  }
  if (!width || !height || !channels) throw new PngError('no image header')
  if (!idat.length) throw new PngError('no image data')
  let raw
  try {
    raw = inflateSync(Buffer.concat(idat))
  } catch (error) {
    throw new PngError(`image data cannot be inflated: ${error.message}`)
  }
  const stride = width * channels
  if (raw.length !== height * (stride + 1)) throw new PngError('image data has the wrong size')
  const out = new Uint8Array(width * height * 4)
  const previous = new Uint8Array(stride)
  const line = new Uint8Array(stride)
  for (let y = 0; y < height; y++) {
    const start = y * (stride + 1)
    const filter = raw[start]
    for (let i = 0; i < stride; i++) {
      const x = raw[start + 1 + i]
      const a = i >= channels ? line[i - channels] : 0
      const b = previous[i]
      const c = i >= channels ? previous[i - channels] : 0
      let value
      switch (filter) {
        case 0: value = x; break
        case 1: value = x + a; break
        case 2: value = x + b; break
        case 3: value = x + ((a + b) >> 1); break
        case 4: {
          const p = a + b - c
          const pa = Math.abs(p - a)
          const pb = Math.abs(p - b)
          const pc = Math.abs(p - c)
          value = x + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c)
          break
        }
        default: throw new PngError('unknown row filter ' + filter)
      }
      line[i] = value & 255
    }
    for (let px = 0; px < width; px++) {
      const o = (y * width + px) * 4
      out[o] = line[px * channels]
      out[o + 1] = line[px * channels + (channels > 1 ? 1 : 0)]
      out[o + 2] = line[px * channels + (channels > 1 ? 2 : 0)]
      out[o + 3] = channels === 4 ? line[px * channels + 3] : 255
    }
    previous.set(line)
  }
  return { width, height, rgba: out }
}

/** The most common colour of an image and its share, and the number of distinct colours. */
export function colourStats (image) {
  const counts = new Map()
  const { rgba } = image
  for (let i = 0; i < rgba.length; i += 4) {
    const key = (rgba[i] << 16) | (rgba[i + 1] << 8) | rgba[i + 2]
    counts.set(key, (counts.get(key) || 0) + 1)
  }
  let top = 0
  let topCount = 0
  for (const [key, count] of counts) {
    if (count > topCount) { top = key; topCount = count }
  }
  return { distinct: counts.size, background: top, backgroundShare: topCount / (rgba.length / 4) }
}

/** Blank: fewer than 64 distinct colours, or one colour on more than 95 % of the pixels. */
export function isBlank (image) {
  const stats = colourStats(image)
  return stats.distinct < 64 || stats.backgroundShare > 0.95
}

/**
 * Number of pixels whose RGBA differs between two images of the same size, counting only
 * the rows above `rows` (all rows by default) and no pixel inside any of the rectangles
 * `leaveOut` ({ x, y, width, height } in pixels).
 */
export function pixelDifference (a, b, rows = a.height, leaveOut = []) {
  if (a.width !== b.width || a.height !== b.height) return Math.max(a.width * a.height, b.width * b.height)
  let different = 0
  const height = Math.min(rows, a.height)
  const boxes = leaveOut.map(r => [Math.floor(r.x), Math.floor(r.y), Math.ceil(r.x + r.width), Math.ceil(r.y + r.height)])
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < a.width; x++) {
      if (boxes.length && boxes.some(([x0, y0, x1, y1]) => x >= x0 && x < x1 && y >= y0 && y < y1)) continue
      const i = (y * a.width + x) * 4
      if (a.rgba[i] !== b.rgba[i] || a.rgba[i + 1] !== b.rgba[i + 1] || a.rgba[i + 2] !== b.rgba[i + 2] || a.rgba[i + 3] !== b.rgba[i + 3]) different++
    }
  }
  return different
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1
    table[n] = c >>> 0
  }
  return table
})()

function crc (bytes) {
  let c = 0xFFFFFFFF
  for (const b of bytes) c = CRC_TABLE[(c ^ b) & 0xFF] ^ (c >>> 8)
  return (c ^ 0xFFFFFFFF) >>> 0
}

export function chunk (type, body) {
  const head = Buffer.alloc(8)
  head.writeUInt32BE(body.length, 0)
  head.write(type, 4, 'latin1')
  const tail = Buffer.alloc(4)
  tail.writeUInt32BE(crc(Buffer.concat([head.subarray(4), body])), 0)
  return Buffer.concat([head, body, tail])
}

/** Encode { width, height, rgba } as an 8-bit RGBA PNG with no filter. */
export function encodePng (image) {
  const { width, height, rgba } = image
  const raw = Buffer.alloc(height * (width * 4 + 1))
  for (let y = 0; y < height; y++) {
    raw[y * (width * 4 + 1)] = 0
    Buffer.from(rgba.buffer, rgba.byteOffset + y * width * 4, width * 4).copy(raw, y * (width * 4 + 1) + 1)
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0)
  ihdr.writeUInt32BE(height, 4)
  ihdr[8] = 8
  ihdr[9] = 6
  return Buffer.concat([SIGNATURE, chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))])
}

/** Images scaled down by an integer factor (box average) and tiled in rows of `columns`. */
export function contactSheet (images, columns, factor) {
  const w = Math.floor(images[0].width / factor)
  const h = Math.floor(images[0].height / factor)
  const rows = Math.ceil(images.length / columns)
  const out = new Uint8Array(columns * w * rows * h * 4).fill(255)
  images.forEach((image, n) => {
    const ox = (n % columns) * w
    const oy = Math.floor(n / columns) * h
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const sum = [0, 0, 0, 0]
        for (let dy = 0; dy < factor; dy++) {
          for (let dx = 0; dx < factor; dx++) {
            const i = ((y * factor + dy) * image.width + x * factor + dx) * 4
            for (let k = 0; k < 4; k++) sum[k] += image.rgba[i + k]
          }
        }
        const o = ((oy + y) * columns * w + ox + x) * 4
        for (let k = 0; k < 4; k++) out[o + k] = Math.round(sum[k] / (factor * factor))
      }
    }
  })
  return { width: columns * w, height: rows * h, rgba: out }
}
