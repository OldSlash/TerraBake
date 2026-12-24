// What a change of the look makes on the graphics card: every texture, buffer and target, big or small,
// with the code that makes it, for all six changes between the three looks. A map holds one set of
// everything, made while it opens and drawn over, so the answer is nothing; and what lies on the card in a
// look is the same whenever it is chosen.
//
//   node viewer/tools/made.mjs --area tokyo
//   options: --file /data/baked/<area>.city.parquet (from the repository's root)  --light (as on a
//            telephone: &light=1, 390 x 844 at two pixels to a unit)  --gpu low|high  --browser <path>
//            --flat (without the terrain file)  --page /viewer/index.html
//            --root <the folder that is served, by itself the repository>  --json
//
// It serves the repository itself. Exit 1 when a change makes anything.

import { createReadStream, statSync } from 'node:fs'
import { createServer } from 'node:http'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { findBrowser, openPage, startBrowser } from './cdp.mjs'

const VIEWER = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const ROOT = resolve(VIEWER, '..')
/** The looks one after another so that each of the six changes is made once. */
export const ROUND = ['natural', 'model', 'plain', 'natural', 'plain', 'model', 'natural']
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))

export function parseArgs (argv) {
  const args = { area: null, file: null, light: false, flat: false, gpu: 'low', browser: null, page: null, root: undefined, json: false }
  for (let i = 0; i < argv.length; i++) {
    const name = argv[i].replace(/^--/, '')
    if (name === argv[i] || !Object.hasOwn(args, name)) throw new Error(`unknown option ${argv[i]}`)
    if (typeof args[name] === 'boolean') args[name] = true
    else if (i + 1 >= argv.length) throw new Error(`${argv[i]} needs a value`)
    else args[name] = argv[++i]
  }
  if (args.area) args.file ??= `/data/baked/${args.area}.city.parquet`
  if (!args.file) throw new Error('--area or --file is needed')
  return args
}

/** Runs in the page before its scripts: notes in `window.cardMade` what is given room on the card. */
export function watch (proto = WebGL2RenderingContext.prototype) {
  Error.stackTraceLimit = 60
  const PIXEL = { 0x8229: 1, 0x8232: 1, 0x822B: 2, 0x8238: 2, 0x8234: 2, 0x822D: 2, 0x81A5: 2, 0x8D62: 2, 0x8C43: 4, 0x823A: 4, 0x822F: 4, 0x8230: 8, 0x823C: 8, 0x881A: 8, 0x8CAD: 8, 0x8D76: 8, 0x8814: 16, 0x8D70: 16 } // the rest 4
  const seen = window.cardMade = { now: [], held: new Map() }
  const bound = {}
  const face = target => (target >= 0x8515 && target <= 0x851A ? 0x8513 : target) // of a cube
  const by = () => new Error().stack.split('\n').map(line => /at (?:async )?(?:new )?(?:([\w.#$<>]+) )?.*\/([\w-]+\.m?js):(\d+):\d+/.exec(line))
    .filter(found => found && !/^three/.test(found[2])).slice(0, 4).map(([, name, file, line]) => `${name ?? ''} ${file}:${line}`.trim())
  const note = (kind, target, size, bytes) => {
    const of = bound[face(target)]
    if (!of || !bytes) return
    seen.now.push({ kind, size, bytes, by: by() })
    seen.held.set(of, bytes)
  }
  const after = (name, act) => {
    const own = proto[name]
    proto[name] = function (...args) {
      const result = own.apply(this, args)
      act(...args)
      return result
    }
  }
  const pixels = (w, h, format, levels = 1) => Math.round(w * h * (PIXEL[format] ?? 4) * (levels > 1 ? 4 / 3 : 1))
  for (const name of ['bindBuffer', 'bindTexture', 'bindRenderbuffer']) after(name, (target, of) => { bound[target] = of })
  for (const name of ['deleteBuffer', 'deleteTexture', 'deleteRenderbuffer']) after(name, of => seen.held.delete(of))
  after('bufferData', (target, data) => note('buffer', target, '', typeof data === 'number' ? data : data?.byteLength ?? 0))
  after('texStorage2D', (target, levels, format, w, h) => note('texture', target, `${w} x ${h}`, pixels(w, h, format, levels)))
  after('texStorage3D', (target, levels, format, w, h, d) => note('texture', target, `${w} x ${h} x ${d}`, d * pixels(w, h, format, levels)))
  after('texImage2D', (target, level, format, w, h, ...more) => { if (more.length > 3 && !level) note('texture', target, `${w} x ${h}`, pixels(w, h, format)) })
  after('renderbufferStorage', (target, format, w, h) => note('target', target, `${w} x ${h}`, pixels(w, h, format)))
  after('renderbufferStorageMultisample', (target, samples, format, w, h) => note('target', target, `${w} x ${h} x ${samples}`, Math.max(1, samples) * pixels(w, h, format)))
}

/** The things made put together by what they are and by their code, the largest first. */
export function summed (made) {
  const all = new Map()
  for (const { kind, size, bytes, by } of made) {
    const key = [kind, size, ...by].join('|')
    const row = all.get(key) ?? { kind, size, by, times: 0, bytes: 0 }
    row.times++
    row.bytes += bytes
    all.set(key, row)
  }
  return [...all.values()].sort((a, b) => b.bytes - a.bytes)
}

const TYPES = { js: 'text/javascript', mjs: 'text/javascript', html: 'text/html', css: 'text/css', svg: 'image/svg+xml', json: 'application/json', png: 'image/png' }
/** The files under `root` on a free port of this machine: { port, close }. */
async function serve (root) {
  const server = createServer((request, response) => {
    const path = join(root, decodeURIComponent(request.url.split('?')[0]))
    const found = path.startsWith(root + sep) && statSync(path, { throwIfNoEntry: false })
    if (!found || !found.isFile()) return response.writeHead(404).end()
    response.writeHead(200, { 'Content-Type': TYPES[path.split('.').pop()] ?? 'application/octet-stream', 'Content-Length': found.size, 'Cache-Control': 'no-store' })
    if (request.method === 'HEAD') response.end()
    else createReadStream(path).pipe(response)
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  return { port: server.address().port, close: () => { server.closeAllConnections(); server.close() } }
}

/** Opens `file` in the natural look and goes through ROUND: [{ from, to, made, held }], the first of
 * them, without `from`, the opening; `held`: the bytes on the card in the look `to` at rest. */
export async function changesOf ({ file, light = false, flat = false, gpu = 'low', browser = null, page = null, root = ROOT }) {
  root = resolve(root)
  const server = await serve(root)
  const started = await startBrowser(findBrowser(browser), { gpu })
  try {
    const tab = await openPage(started.port)
    for (const domain of ['Page', 'Runtime']) await tab.send(`${domain}.enable`)
    const errors = []
    tab.on('Runtime.exceptionThrown', ({ exceptionDetails: e }) => errors.push(e.exception?.description ?? e.text))
    const ask = async expression => (await tab.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })).result?.value
    await tab.send('Emulation.setDeviceMetricsOverride', light ? { width: 390, height: 844, deviceScaleFactor: 2, mobile: true } : { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false })
    await tab.send('Page.addScriptToEvaluateOnNewDocument', { source: `(${watch})()` })
    const address = page ?? '/' + relative(root, join(VIEWER, 'index.html')).split(sep).join('/')
    await tab.send('Page.navigate', { url: `http://127.0.0.1:${server.port}${address}?file=${encodeURIComponent(file)}${flat ? '' : '&terrain=1'}&style=natural${light ? '&light=1' : ''}` })
    const until = async (what, expression, ms) => {
      for (const end = performance.now() + ms; !(await ask(expression).catch(() => false)); await sleep(50)) {
        const failed = await ask("document.documentElement.dataset.state === 'failed' && String(viewerState.error)").catch(() => null)
        if (failed || errors.length || performance.now() > end) throw new Error(`${what}: ${failed || errors[0] || 'not in time'}`)
      }
    }
    // nothing more for a while: what is made after the first picture counts as well
    const rest = async () => {
      for (let count = -1, still = 0; still < 6; await sleep(250)) {
        const now = await ask('cardMade.now.length')
        still = now === count ? still + 1 : 0
        count = now
      }
    }
    await until('the map', 'Boolean(window.viewerState?.ready)', 60000)
    const out = []
    for (const [k, look] of ROUND.entries()) {
      const name = look === 'plain' ? '' : look
      if (k) await ask(`cardMade.now.length = 0, document.querySelector('.look[data-look="${name}"]').click()`)
      await until(`the ${look} look`, `(viewerRig.look.style || '') === '${name}'`, 30000)
      await rest()
      const { made, held } = JSON.parse(await ask('JSON.stringify({ made: cardMade.now, held: [...cardMade.held.values()].reduce((a, b) => a + b, 0) })'))
      out.push({ from: ROUND[k - 1] ?? null, to: look, made: summed(made), held })
    }
    if (errors.length) throw new Error(errors[0])
    return out
  } finally {
    await started.close()
    server.close()
  }
}

const mb = bytes => (bytes / 1e6).toFixed(bytes < 1e5 ? 3 : 1)
/** What `changesOf` gives as lines of text. */
export function told (changes) {
  return changes.flatMap(({ from, to, made, held }) => {
    const [times, bytes] = made.reduce(([n, b], row) => [n + row.times, b + row.bytes], [0, 0])
    if (!from) return [`${to}, opened: ${mb(held)} MB on the card`]
    return [`${from} to ${to}: ${made.length ? `${times} made, ${mb(bytes)} MB` : 'nothing made'}; ${mb(held)} MB on the card`,
      ...made.map(row => `  ${mb(row.bytes)} MB, ${row.times} x ${row.kind} ${row.size} | ${row.by.join(' < ')}`)]
  })
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = parseArgs(process.argv.slice(2))
  const changes = await changesOf(args)
  console.log(args.json ? JSON.stringify(changes) : told(changes).join('\n'))
  process.exit(changes.some(({ from, made }) => from && made.length) ? 1 : 0)
}
