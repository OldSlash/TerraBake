// Writes the small PNG files the image-check tests read. Run once; the files are kept.
//   node viewer/tools/testdata/make-pngs.mjs
//
// filters.png uses all five PNG row filters (row y uses filter y % 5) on 8-bit RGB, with
// its own encoder, so the decoder is checked against something it did not write itself.

import { writeFileSync } from 'node:fs'
import { deflateSync } from 'node:zlib'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { encodePng } from '../png.mjs'

const here = dirname(fileURLToPath(import.meta.url))

export function pattern (x, y) {
  return [(x * 37 + y * 11) % 256, (x * 7 + y * 29) % 256, (x * x + y) % 256]
}

export function frame (width, height, { strip = true, altered = 0 } = {}) {
  const rgba = new Uint8Array(width * height * 4)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4
      let c = [(x * 2) % 256, (y * 3) % 256, (x + y) % 256]
      if (y >= height - 40) c = strip && x % 7 < 2 && y % 5 < 3 ? [20, 20, 20] : [255, 255, 255]
      rgba.set([...c, 255], i)
    }
  }
  for (let n = 0; n < altered; n++) rgba[(n * 13 * 4) % rgba.length] ^= 0x55
  return { width, height, rgba }
}

const CRC = new Uint32Array(256).map((_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})
const crc = bytes => { let c = 0xFFFFFFFF; for (const b of bytes) c = CRC[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0 }
function chunk (type, body) {
  const out = Buffer.alloc(12 + body.length)
  out.writeUInt32BE(body.length, 0)
  out.write(type, 4, 'latin1')
  body.copy(out, 8)
  out.writeUInt32BE(crc(out.subarray(4, 8 + body.length)), 8 + body.length)
  return out
}

function filteredRgb (width, height) {
  const stride = width * 3
  const raw = []
  let previous = new Uint8Array(stride)
  for (let y = 0; y < height; y++) {
    const line = new Uint8Array(stride)
    for (let x = 0; x < width; x++) line.set(pattern(x, y), x * 3)
    const filter = y % 5
    raw.push(filter)
    for (let i = 0; i < stride; i++) {
      const a = i >= 3 ? line[i - 3] : 0
      const b = previous[i]
      const c = i >= 3 ? previous[i - 3] : 0
      let predictor = 0
      if (filter === 1) predictor = a
      else if (filter === 2) predictor = b
      else if (filter === 3) predictor = (a + b) >> 1
      else if (filter === 4) {
        const p = a + b - c
        const pa = Math.abs(p - a)
        const pb = Math.abs(p - b)
        const pc = Math.abs(p - c)
        predictor = pa <= pb && pa <= pc ? a : pb <= pc ? b : c
      }
      raw.push((line[i] - predictor) & 255)
    }
    previous = line
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0)
  ihdr.writeUInt32BE(height, 4)
  ihdr[8] = 8
  ihdr[9] = 2
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])
  return Buffer.concat([signature, chunk('IHDR', ihdr), chunk('IDAT', deflateSync(Buffer.from(raw))), chunk('IEND', Buffer.alloc(0))])
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const blank = { width: 64, height: 40, rgba: new Uint8Array(64 * 40 * 4) }
  for (let i = 0; i < blank.rgba.length; i += 4) blank.rgba.set([201, 214, 227, 255], i)
  writeFileSync(join(here, 'blank.png'), encodePng(blank))
  writeFileSync(join(here, 'filters.png'), filteredRgb(37, 23))
  writeFileSync(join(here, 'frame.png'), encodePng(frame(120, 80)))
  writeFileSync(join(here, 'frame-nostrip.png'), encodePng(frame(120, 80, { strip: false })))
  writeFileSync(join(here, 'frame-altered.png'), encodePng(frame(120, 80, { altered: 7 })))
  console.log('written to', here)
}
