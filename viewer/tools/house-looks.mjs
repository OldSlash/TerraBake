// What the shaders of the viewer make of houses, for the GLB export, which has the same rules in Rust (glb/src/looks/houses.rs):
// draws houses of many places, heights and kinds with the shader of the natural look, on a map of mountains and on another,
// and with that of the model look, and writes what comes out.
//
//   node viewer/tools/house-looks.mjs [--base http://localhost:8000]    writes glb/tests/houses.json
//
// Run it with the repository served (terrabake serve) when a rule of the houses has changed; house-looks.test.mjs says so.

import { createHash } from 'node:crypto'
import { writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { findBrowser, openPage, startBrowser } from './cdp.mjs'
import { housesText } from '../blocks.js'
import { mix32 } from '../green.js'
import { modelHouses } from '../model-paint.js'
import { naturalHouses } from '../natural.js'

export const FILE = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'glb', 'tests', 'houses.json')
const UNIT = 0.1
const COUNT = 1024

const LOOKS = { model: modelHouses(), natural: naturalHouses(false, UNIT), high: naturalHouses(true, UNIT) }

/** Changes with the rules: of the text of the shaders and their colours. */
export const rulesOf = () => createHash('sha256').update(JSON.stringify(Object.values(LOOKS).map(look => [housesText(look), look.lists]))).digest('hex')

// Houses by lot: [east, north, height, flags], places on both sides of the origin.
function houses () {
  const lot = (n, k) => mix32(Math.imul(n + 1, 73856093) ^ Math.imul(k + 1, 83492791))
  return Array.from({ length: COUNT }, (_, n) => {
    const at = [0, 1].map(k => lot(n, k) % 400000 - 200000)
    const height = [30, 100, 200, 400, 900, 3000][n % 6]
    return [...at, 20 + lot(n, 2) % height, lot(n, 3) & 0x1ffff]
  })
}

// In the page: draws one pixel a house and reads what the shader wrote there.
function draw ({ text, lists, all }) {
  const gl = document.createElement('canvas').getContext('webgl2')
  const shader = (type, source) => {
    const out = gl.createShader(type)
    gl.shaderSource(out, `#version 300 es\nprecision highp float;\nprecision highp int;\n${source}`)
    gl.compileShader(out)
    if (!gl.getShaderParameter(out, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(out))
    return out
  }
  const program = gl.createProgram()
  gl.attachShader(program, shader(gl.VERTEX_SHADER, 'void main() { gl_Position = vec4(vec2(gl_VertexID & 1, gl_VertexID >> 1) * 4. - 1., 0., 1.); }'))
  gl.attachShader(program, shader(gl.FRAGMENT_SHADER, text))
  gl.linkProgram(program)
  gl.useProgram(program)
  const picture = (data, unit) => {
    const map = gl.createTexture()
    gl.activeTexture(gl.TEXTURE0 + unit)
    gl.bindTexture(gl.TEXTURE_2D, map)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32UI, all.length, 1, 0, gl.RGBA_INTEGER, gl.UNSIGNED_INT, data)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST)
    return map
  }
  const target = picture(null, 1)
  picture(Uint32Array.from(all.flat(), v => v >>> 0), 0)
  gl.uniform1i(gl.getUniformLocation(program, 'blockFacts'), 0)
  for (const [name, value] of Object.entries(lists)) {
    const at = gl.getUniformLocation(program, name)
    if (typeof value === 'number') gl.uniform1i(at, value)
    else if (name === 'uses') gl.uniform2fv(at, value.flat())
    else gl.uniform3fv(at, value.flat())
  }
  gl.bindFramebuffer(gl.FRAMEBUFFER, gl.createFramebuffer())
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, target, 0)
  gl.viewport(0, 0, all.length, 1)
  gl.drawArrays(gl.TRIANGLES, 0, 3)
  const out = new Uint32Array(4 * all.length)
  gl.readPixels(0, 0, all.length, 1, gl.RGBA_INTEGER, gl.UNSIGNED_INT, out)
  if (gl.getError()) throw new Error('the graphics card drew nothing')
  return all.map((_, k) => [out[4 * k], out[4 * k + 1]])
}

async function main () {
  const base = process.argv.includes('--base') ? process.argv[process.argv.indexOf('--base') + 1] : 'http://localhost:8000'
  const all = houses()
  const browser = await startBrowser(findBrowser(null), { prefix: 'terrabake-houses-' })
  const drawn = {}
  try {
    const page = await openPage(browser.port)
    await page.send('Page.enable')
    await page.send('Page.navigate', { url: `${base}/viewer/settings.json` })
    for (const [name, look] of Object.entries(LOOKS)) {
      const given = { text: housesText(look)[1], lists: look.lists, all }
      const { result, exceptionDetails } = await page.send('Runtime.evaluate', { expression: `(${draw})(${JSON.stringify(given)})`, returnByValue: true })
      if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text)
      drawn[name] = result.value
    }
  } finally {
    await browser.close()
  }
  const lines = all.map((house, k) => `  ${JSON.stringify([...house, ...Object.keys(LOOKS).flatMap(name => drawn[name][k])])}`)
  writeFileSync(FILE, `{"rules": "${rulesOf()}", "unit": ${UNIT},\n "columns": "east, north, height, flags, then walls and roof of the model look, the natural one and that on a map of mountains",\n "houses": [\n${lines.join(',\n')}\n]}\n`)
  console.log(`${all.length} houses written to ${FILE}`)
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main()
