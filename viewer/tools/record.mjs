// The flight recorder. A picture that stands still shows no blinking: this tool moves the camera
// along a path, reads every frame from the page as it is drawn, and leaves what is to be looked at.
//
// A slow flight goes by small steps, so that little moves between two frames: a pixel that leaves
// its colour for one frame and comes back is a blink, and the worst squares of 40 x 40 pixels are
// cut out as enlarged strips. A flight at the page's own speed (--own) is driven by keys, wheel,
// mouse or "Fly over" at 30 frames a second: it tells how much of the picture jumps in the frames in
// which levels of detail, small houses, trees or shadow maps change. The sweep looks for holes in the
// ground under a sky of a colour the map has not. The tool marks; a person looks at the strips.
//
//   node viewer/tools/record.mjs --area bangkok --view canals --look natural --move forward
//   node viewer/tools/record.mjs --area bangkok --cam 100.54,13.75,900,90,55 --move zoom --own
//   node viewer/tools/record.mjs --all [--areas bangkok,tokyo] [--looks natural] [--moves zoom]
//   node viewer/tools/record.mjs --sweep [--areas bangkok] [--looks natural]
//   node viewer/tools/record.mjs --clean
//   options: --run <name>  --base http://localhost:8000  --page /viewer/index.html
//            --frames 40  --step 1 (how large the steps are)  --gpu high|low  --browser <path>
//            --square 1000 (of the sweep)  --without <block> (left out of the ground on purpose)
//
// --all flies every area of STATIONS from afar, near by and 50 m over the ground, in every look and
// with every move, slowly and at the page's own speed.
//
// Serve the repository first: terrabake serve --port 8000 (from the repository root).
// Writes data/flights/<run>/<flight>-strip.png, -sheet.png (every fifth frame) and flights.json.
// --clean deletes data/flights/ with everything in it, and ends browsers a broken run has left.

import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { closeLeftBrowsers, findBrowser, openPage, startBrowser } from './cdp.mjs'

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
export const FLIGHTS = join(repo, 'data', 'flights')

export const LOOKS = ['natural', 'model', 'plain']
export const MOVES = ['forward', 'side', 'turn', 'rise', 'zoom']
export const SCREEN = { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false }
// Where each area is flown: whole, near by, and 50 m over the ground toward the horizon
// (longitude, latitude, metres, heading, tilt).
export const STATIONS = {
  bangkok: { afar: '100.52,13.745,17678,315,45', near: '100.540846,13.749423,900,90,55', low: '100.4975,13.7393,901.4,20,86.82' },
  kamikochi: { afar: '137.64,36.26,17678,315,45', near: '137.65981,36.252269,900,60,55', low: '137.6305,36.2411,901.4,38,86.82' },
  tokyo: { afar: '139.753,35.685,17678,315,45', near: '139.763808,35.681054,1200,330,55', low: '139.7600,35.6815,901.4,60,86.82' },
  osaka: { afar: '135.505,34.686,17678,315,45', near: '135.497185,34.693006,900,0,55', low: '135.4917,34.6901,901.4,60,86.82' },
  boston: { afar: '-71.07,42.355,17678,315,45', near: '-71.08119,42.350887,900,300,55', low: '-71.0746,42.3575,901.4,60,86.82' }
}

export function parseArgs (argv) {
  const args = { all: false, sweep: false, clean: false, own: false, area: null, view: null, cam: null, look: 'natural', move: 'forward', areas: null, looks: null, stations: null, moves: null, run: null, base: 'http://localhost:8000', page: '/viewer/index.html', frames: 40, step: 1, gpu: 'high', browser: null, square: 1000, without: null }
  const lists = ['areas', 'looks', 'stations', 'moves']
  const numbers = ['frames', 'step', 'square', 'without']
  for (let i = 0; i < argv.length; i++) {
    const name = argv[i].replace(/^--/, '')
    if (name === argv[i] || !Object.hasOwn(args, name)) throw new Error(`unknown option ${argv[i]}`)
    if (typeof args[name] === 'boolean') { args[name] = true; continue }
    if (i + 1 >= argv.length) throw new Error(`${argv[i]} needs a value`)
    const value = argv[++i]
    args[name] = lists.includes(name) ? value.split(',') : numbers.includes(name) ? Number(value) : value
  }
  for (const look of args.looks ?? [args.look]) if (!LOOKS.includes(look)) throw new Error(`look must be one of ${LOOKS.join(', ')}`)
  for (const move of args.moves ?? [args.move]) if (![...MOVES, 'flyover'].includes(move)) throw new Error(`move must be one of ${MOVES.join(', ')}, flyover`)
  if (!args.clean && !args.all && !args.sweep && !args.area) throw new Error('give --area <name>, --all, --sweep or --clean')
  return args
}

/** What to open and to fly there: [{ name, area, look, query, flights: [{ move, own }] }]. "Fly over"
 * is flown from afar only, and moves by itself. */
export function plan (args) {
  const at = cam => `cam=${cam}`
  if (args.area) {
    const where = args.cam ? at(args.cam) : args.view ? `view=${args.view}` : ''
    return [{ name: `${args.area}-${args.look}-${args.view ?? (args.cam ? 'cam' : 'open')}`, area: args.area, look: args.look, query: where, flights: [{ move: args.move, own: args.own || args.move === 'flyover' }] }]
  }
  const wanted = (list, names) => names.filter(name => !list || list.includes(name))
  return wanted(args.areas, Object.keys(STATIONS)).flatMap(area => wanted(args.looks, LOOKS).flatMap(look => {
    if (args.sweep) return [{ name: `${area}-${look}-sweep`, area, look, query: at(STATIONS[area].near), flights: [] }]
    return wanted(args.stations, Object.keys(STATIONS[area])).map(station => {
      const moves = wanted(args.moves, MOVES)
      const slow = moves.map(move => ({ move, own: false }))
      // the wheel comes last: it leaves the camera gliding
      const own = [...moves.map(move => ({ move, own: true })), ...(station === 'afar' ? wanted(args.moves, ['flyover']).map(move => ({ move, own: true })) : [])].sort((a, b) => (a.move === 'zoom') - (b.move === 'zoom'))
      return { name: `${area}-${look}-${station}`, area, look, query: at(STATIONS[area][station]), flights: args.own ? own : [...slow, ...own] }
    })
  }))
}

export const addressOf = ({ area, look, query }, { base, page }) =>
  `${base}${page}?file=/data/baked/${area}.city.parquet&terrain=1${look === 'plain' ? '' : `&style=${look}`}${query ? '&' + query : ''}`

/** The empty folder of a run: what was recorded under its name before is gone. */
export function folderOf (run, root = FLIGHTS) {
  const folder = join(root, run)
  rmSync(folder, { recursive: true, force: true })
  mkdirSync(folder, { recursive: true })
  return folder
}

/** Deletes every recording. */
export function clean (root = FLIGHTS) {
  rmSync(root, { recursive: true, force: true })
  return !existsSync(root)
}

async function evaluate (page, expression) {
  const { result, exceptionDetails } = await page.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
  if (exceptionDetails) throw new Error(exceptionDetails.exception?.description || exceptionDetails.text)
  return result.value
}

async function open (page, url, errors) {
  await page.send('Page.navigate', { url })
  const until = Date.now() + 120000
  let state = 'loading'
  while (state === 'loading' && Date.now() < until && !errors.length) {
    await sleep(50)
    state = await evaluate(page, 'document.documentElement?.dataset.state || "loading"').catch(() => 'loading')
  }
  if (state !== 'ready') throw new Error(`${url}: ${state} ${await evaluate(page, 'window.viewerState?.error || ""')}`)
  // until all that the page makes behind the map is there
  while (!(await evaluate(page, 'Boolean(viewerState.ready)')) && Date.now() < until) await sleep(100)
  await evaluate(page, 'import("/viewer/tools/flight.js").then(all => { window.flight = all; return true })')
}

const KEYS = { forward: 'w', side: 'd', rise: 'e' }

/** Drives the page by its own controls, a frame at a time. */
async function flyOwn (page, move, frames) {
  await evaluate(page, '(window.clock ??= flight.takeClock(), window.own = new flight.OwnSpeed(viewerRig, clock), true)')
  const key = KEYS[move]
  const keyEvent = type => page.send('Input.dispatchKeyEvent', { type, key, code: `Key${key.toUpperCase()}`, windowsVirtualKeyCode: key.toUpperCase().charCodeAt(0) })
  const middle = { x: SCREEN.width / 2, y: SCREEN.height / 2 }
  const mouse = (type, more) => page.send('Input.dispatchMouseEvent', { type, ...middle, ...more })
  if (key) await keyEvent('keyDown')
  if (move === 'turn') await mouse('mousePressed', { button: 'right', buttons: 2, clickCount: 1 })
  // it takes 8 seconds, and ends by itself
  if (move === 'flyover') { frames = 242; await evaluate(page, 'document.getElementById("flyover").click()') }
  for (let n = 0; n < frames; n++) {
    if (move === 'turn') await mouse('mouseMoved', { x: middle.x + 8 * (n + 1), button: 'right', buttons: 2 })
    if (move === 'zoom' && n % 4 === 0) await mouse('mouseWheel', { deltaX: 0, deltaY: -100 })
    await evaluate(page, 'own.step()')
  }
  if (key) {
    await keyEvent('keyUp')
    // the camera runs out before the next flight begins
    await evaluate(page, 'clock.step(1000)')
  }
  if (move === 'turn') await mouse('mouseReleased', { x: middle.x + 8 * frames, button: 'right', buttons: 0, clickCount: 1 })
  return evaluate(page, 'own.result()')
}

const place = ({ x, y, times }) => `${x},${y}${times ? ` (${times})` : ''}`
/** One line of what was found. */
export function line (row) {
  if (row.found !== undefined) return `${row.name}: ${row.views} views, holes in ${row.found}${row.holes.length ? `, worst ${row.holes[0].pixels} pixels at ${row.holes[0].place.join(' ')} seen from ${row.holes[0].eye.join(' ')} heading ${row.holes[0].heading}` : ''}`
  if (row.jumps) return `${row.name}: ${row.changes} changes in ${row.frames} frames, the largest jump ${row.jump.toFixed(2)} % of the picture${row.jumps.slice(0, 3).map(j => `; ${j.what} in frame ${j.frame}: ${j.share.toFixed(2)} % at ${place(j)}`).join('')}`
  return `${row.name}: ${row.share.toFixed(2)} % of the pixels blink, ${row.mean.toFixed(0)} in a frame, ${row.over} squares over 2 of 40, worst ${row.worst}${row.squares.length ? ', at ' + row.squares.slice(0, 4).map(place).join('; ') : ''}`
}

async function main () {
  const args = parseArgs(process.argv.slice(2))
  if (args.clean) {
    closeLeftBrowsers()
    console.log(clean() ? `deleted ${FLIGHTS}` : `could not delete ${FLIGHTS}`)
    return
  }
  const jobs = plan(args)
  if (!jobs.length) throw new Error('nothing to fly')
  const folder = folderOf(args.run ?? `run-${new Date().toISOString().replace(/[-:]/g, '').slice(0, 15)}`)
  const browser = await startBrowser(findBrowser(args.browser), { gpu: args.gpu })
  const rows = []
  let failed = 0
  const keep = (name, result, job) => {
    const { strip, sheet, ...numbers } = result
    if (strip) writeFileSync(join(folder, `${name}-strip.png`), Buffer.from(strip, 'base64'))
    if (sheet) writeFileSync(join(folder, `${name}-sheet.png`), Buffer.from(sheet, 'base64'))
    rows.push({ name, area: job.area, look: job.look, address: addressOf(job, args), ...numbers })
    writeFileSync(join(folder, 'flights.json'), JSON.stringify({ args, flights: rows }, null, 1) + '\n')
    console.log(line(rows.at(-1)))
  }
  try {
    for (const job of jobs) {
      const page = await openPage(browser.port)
      const errors = []
      page.on('Runtime.exceptionThrown', p => errors.push(p.exceptionDetails.exception?.description || p.exceptionDetails.text))
      page.on('Runtime.consoleAPICalled', p => { if (p.type === 'error') errors.push(p.args.map(a => a.value ?? a.description ?? '').join(' ')) })
      try {
        await page.send('Page.enable')
        await page.send('Runtime.enable')
        await page.send('Emulation.setDeviceMetricsOverride', SCREEN)
        await open(page, addressOf(job, args), errors)
        for (const { move, own } of job.flights) {
          keep(`${job.name}-${move}${own ? '-own' : ''}`, own ? await flyOwn(page, move, args.frames) : await evaluate(page, `flight.fly(viewerRig, ${JSON.stringify({ move, frames: args.frames, size: args.step })})`), job)
        }
        if (args.sweep) {
          const map = JSON.stringify({ square: args.square, without: args.without })
          for (const [name, view] of [['low', { height: 50, down: 5 }], ['slant', { height: 600, down: 40 }]]) {
            for (const level of [0, 1]) keep(`${job.name}-${name}-level${level}`, await evaluate(page, `flight.sweep(viewerRig, { ...${map}, ...${JSON.stringify({ ...view, level })} })`), job)
          }
        }
        if (errors.length) throw new Error('errors on the page')
      } catch (error) {
        failed++
        console.error(`FAIL ${[job.name, error.message, ...errors.slice(0, 3).map(e => e.slice(0, 600))].join(' | ')}`)
      }
      await page.send('Page.close').catch(() => {})
    }
  } finally {
    await browser.close()
  }
  console.log(`${rows.length} recordings, ${failed} pages failed; written to ${folder}`)
  process.exitCode = failed ? 1 : 0
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(error => {
    console.error(`record: error: ${error.message}`)
    process.exitCode = 1
  })
}
