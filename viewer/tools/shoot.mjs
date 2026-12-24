// The screenshot tool. Starts an installed Chromium-based browser without a window, opens
// each named view of each baked area in the viewer, waits for the page's ready mark, and
// saves a PNG with two automatic checks (blank, same picture after a reload). The page
// draws no credit or hash; shots.json records the SHA-256 of the city file (and of the
// terrain file) each shot shows, for a tile set the link of its set.json with its SHA-256
// and the tiles loaded (with --terrain, the terrain tiles loaded). No package is installed:
// Node's WebSocket and fetch talk DevTools.
//
//   node viewer/tools/shoot.mjs --all [--colour height-source] [--layers buildings]
//   node viewer/tools/shoot.mjs --area tokyo --view palace-moats
//   options: --base http://localhost:8000  --browser <path>  --run <name>
//            --timeout 60  --compare <folder of accepted images>  --no-repeat
//            --hide footway,path  --terrain (the map draped on the area's terrain file)
//            --markings (road markings drawn)  --set (the area's tile set, `set` in
//            views.json, instead of its joined file; the same picture names; with
//            --terrain on its terrain tiles)  --tiles (the borders of the loaded tiles
//            drawn, &tiles=1)  --file <path> (that city file instead, a tile of the set
//            for one; the view's camera given as &cam=, since a tile names no area)
//
// --compare counts the pixels that differ from the accepted image of the same name, over
// the whole picture; any difference fails the view. With --set the counters box is left
// out of the comparison (its rectangle read from the page): a set's polygon pieces take
// other numbers of triangles and bytes than its joined file's polygons by construction;
// shots.json records the counters of every shot, so the draw calls are compared as numbers.
//
// Serve the repository first: terrabake serve --port 8000 (from the repository root).
// Writes data/screens/<run>/<area>-<view>[-<colour>].png and shots.json; exits 1 when a
// view fails to load or fails a check.

import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { findBrowser, startBrowser, openPage, closeLeftBrowsers } from './cdp.mjs'
import { decodePng, isBlank, pixelDifference } from './png.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const repo = resolve(here, '..', '..')
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))

export const VIEWPORT = { width: 1600, height: 1000, deviceScaleFactor: 1, mobile: false }

export function parseArgs (argv) {
  const args = { all: false, area: null, view: null, colour: 'default', layers: null, hide: null, base: 'http://localhost:8000', browser: null, run: null, timeout: 60, compare: null, repeat: true, terrain: false, markings: false, set: false, tiles: false, file: null }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    const value = () => {
      if (i + 1 >= argv.length) throw new Error(`${a} needs a value`)
      return argv[++i]
    }
    if (a === '--all') args.all = true
    else if (a === '--area') args.area = value()
    else if (a === '--view') args.view = value()
    else if (a === '--colour') args.colour = value()
    else if (a === '--layers') args.layers = value()
    else if (a === '--hide') args.hide = value()
    else if (a === '--base') args.base = value().replace(/\/$/, '')
    else if (a === '--browser') args.browser = value()
    else if (a === '--run') args.run = value()
    else if (a === '--timeout') args.timeout = Number(value())
    else if (a === '--compare') args.compare = value()
    else if (a === '--no-repeat') args.repeat = false
    else if (a === '--terrain') args.terrain = true
    else if (a === '--markings') args.markings = true
    else if (a === '--set') args.set = true
    else if (a === '--tiles') args.tiles = true
    else if (a === '--file') args.file = value()
    else throw new Error(`unknown option ${a}`)
  }
  if (!args.all && !args.area) throw new Error('give --all or --area <name>')
  if (args.file && (!args.area || args.set)) throw new Error('--file needs --area and no --set')
  return args
}

// Every (area, view) to shoot: areas with a baked file (with --set, a baked set), all their
// views or the one asked.
export function plan (views, args, fileExists) {
  const shots = []
  for (const [area, entry] of Object.entries(views)) {
    if (args.area && area !== args.area) continue
    const file = args.file || (args.set ? entry.set : entry.file)
    if (!file || !fileExists(file)) continue
    for (const view of Object.keys(entry.views)) {
      if (args.view && view !== args.view) continue
      shots.push(args.file ? { area, view, file, cam: entry.views[view].cam } : { area, view, file })
    }
  }
  return shots
}

export function shotName (shot, args) {
  return `${shot.area}-${shot.view}${args.colour !== 'default' ? '-' + args.colour : ''}.png`
}

export function shotUrl (shot, args) {
  const c = shot.cam
  const params = c
    ? new URLSearchParams({ file: shot.file, cam: [c.lon, c.lat, c.distance, c.heading, c.tilt].join(','), still: '1' })
    : new URLSearchParams({ file: shot.file, view: shot.view, still: '1' })
  if (args.colour !== 'default') params.set('colour', args.colour)
  if (args.layers) params.set('layers', args.layers)
  if (args.hide) params.set('hide', args.hide)
  if (args.terrain) params.set('terrain', '1')
  if (args.markings) params.set('markings', '1')
  if (args.tiles) params.set('tiles', '1')
  return `${args.base}/viewer/index.html?${params}`
}

/** The terrain file next to a shot's city file. */
export function terrainFileOf (shot) {
  return shot.file.replace(/\.city\.parquet$/, '.terrain.parquet')
}

/**
 * What `shots.json` records of a tile set from the page's state: the link of its `set.json`
 * and its SHA-256, the tiles loaded and, with --terrain, the terrain tiles loaded and the
 * source keys they list.
 */
export function setRecord (viewer, args) {
  const record = {
    setFile: viewer?.file || null,
    setSha256: viewer?.sha256 || null,
    tilesLoaded: viewer?.tiles ? viewer.tiles.loaded.length : null
  }
  if (args.terrain) {
    record.terrainTilesLoaded = viewer?.terrain ? viewer.terrain.tiles : null
    record.terrainSources = viewer?.terrain ? viewer.terrain.sources : null
  }
  return record
}

async function evaluate (page, expression) {
  const result = await page.send('Runtime.evaluate', { expression, returnByValue: true })
  return result.result?.value
}

/** A page ready to be shot from, of the size `viewport`: the errors it will write are in the list. */
export async function preparePage (page, viewport = VIEWPORT) {
  const errors = []
  await page.send('Page.enable')
  await page.send('Runtime.enable')
  await page.send('Log.enable')
  await page.send('Emulation.setDeviceMetricsOverride', viewport)
  page.on('Runtime.consoleAPICalled', p => {
    if (p.type === 'error' || p.type === 'assert') errors.push(p.args.map(a => a.value ?? a.description ?? '').join(' '))
  })
  page.on('Runtime.exceptionThrown', p => errors.push(p.exceptionDetails.exception?.description || p.exceptionDetails.text))
  page.on('Log.entryAdded', p => { if (p.entry.level === 'error') errors.push(p.entry.url ? `${p.entry.text} (${p.entry.url})` : p.entry.text) })
  return errors
}

/** Opens an address and shoots it once the map is drawn; `picture`: how the browser packs it; `bare`:
 * without the counters. */
export async function shootOnce (page, url, timeoutMs, picture = { format: 'png' }, bare = false) {
  const started = Date.now()
  await page.send('Page.navigate', { url })
  let state = 'loading'
  while (Date.now() - started < timeoutMs) {
    await sleep(100)
    state = await evaluate(page, 'document.readyState === "loading" ? "loading" : (document.documentElement.dataset.state || "loading")') || 'loading'
    if (state === 'ready' || state === 'failed') break
  }
  const ms = Date.now() - started
  if (state !== 'ready' && state !== 'failed') state = 'timeout'
  const viewer = JSON.parse(await evaluate(page, 'JSON.stringify(window.viewerState || null)') || 'null')
  const box = 'JSON.stringify((() => { const e = document.getElementById("counters"); if (!e || e.hidden) return null; const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height } })())'
  const counters = JSON.parse(await evaluate(page, box) || 'null')
  if (bare) await evaluate(page, 'document.getElementById("counters").hidden = true')
  const shot = await page.send('Page.captureScreenshot', picture)
  return { state, ms, viewer, counters, png: Buffer.from(shot.data, 'base64') }
}

async function main () {
  const args = parseArgs(process.argv.slice(2))
  const views = JSON.parse(readFileSync(join(repo, 'viewer', 'views.json'), 'utf8'))
  const shots = plan(views, args, file => existsSync(join(repo, file)))
  if (!shots.length) throw new Error('nothing to shoot: no baked file for the areas asked')
  const run = args.run || `run-${new Date().toISOString().replace(/[-:]/g, '').slice(0, 15)}`
  const out = join(repo, 'data', 'screens', run)
  mkdirSync(out, { recursive: true })
  const browserPath = findBrowser(args.browser)
  closeLeftBrowsers()
  let software = false
  let browser = await startBrowser(browserPath, { software })
  const records = []
  let failed = 0
  try {
    for (const shot of shots) {
      const url = shotUrl(shot, args)
      let page = await openPage(browser.port)
      let errors = await preparePage(page)
      let first = await shootOnce(page, url, args.timeout * 1000)
      if (first.state === 'failed' && !software && /webgl/i.test(first.viewer?.error || '')) {
        // no WebGL without a window: start again with the software renderer
        page.close()
        await browser.close()
        software = true
        browser = await startBrowser(browserPath, { software })
        page = await openPage(browser.port)
        errors = await preparePage(page)
        first = await shootOnce(page, url, args.timeout * 1000)
      }
      const image = decodePng(first.png)
      const checks = { blank: isBlank(image) }
      if (args.repeat) {
        const second = await shootOnce(page, url, args.timeout * 1000)
        checks.repeatDifference = pixelDifference(image, decodePng(second.png))
      }
      const name = shotName(shot, args)
      writeFileSync(join(out, name), first.png)
      const record = {
        file: name,
        sha256: createHash('sha256').update(first.png).digest('hex'),
        cityFile: first.viewer?.file || null,
        citySha256: first.viewer?.sha256 || null,
        area: shot.area,
        view: shot.view,
        url,
        state: first.state,
        msToReady: first.ms,
        renderer: first.viewer?.renderer || null,
        software,
        counters: first.viewer?.counters || null,
        error: first.viewer?.error || null,
        consoleErrors: errors,
        checks,
        terrain: args.terrain,
        markings: args.markings,
        set: args.set,
        tiles: args.tiles
      }
      if (args.set) Object.assign(record, setRecord(first.viewer, args))
      if (args.terrain && !args.set) {
        const terrainFile = terrainFileOf(shot)
        const path = join(repo, terrainFile)
        record.terrainFile = terrainFile
        record.terrainSha256 = existsSync(path) ? createHash('sha256').update(readFileSync(path)).digest('hex') : null
      }
      if (args.compare) {
        const accepted = join(args.compare, name)
        if (existsSync(accepted)) {
          const before = decodePng(readFileSync(accepted))
          // with --set the counters box is left out
          const leaveOut = args.set && first.counters ? [first.counters] : []
          record.regression = {
            accepted,
            differentPixels: pixelDifference(image, before, image.height, leaveOut),
            leftOut: leaveOut
          }
        } else {
          record.regression = { accepted, missing: true }
        }
      }
      const bad = first.state !== 'ready' || checks.blank ||
        (args.repeat && checks.repeatDifference > 0) || errors.length > 0 ||
        (record.regression && (record.regression.missing || record.regression.differentPixels > 0))
      record.passed = !bad
      if (bad) failed++
      records.push(record)
      console.log(`${bad ? 'FAIL' : 'ok  '} ${name} ${first.state} ${first.ms} ms${bad ? ' ' + JSON.stringify({ checks, error: record.error, consoleErrors: errors, regression: record.regression }) : ''}`)
      page.close()
    }
  } finally {
    await browser.close()
  }
  writeFileSync(join(out, 'shots.json'), JSON.stringify({ run, viewport: VIEWPORT, browser: browserPath, args, shots: records }, null, 1) + '\n')
  console.log(`${records.length} views, ${failed} failed; written to ${out}`)
  process.exitCode = failed ? 1 : 0
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(error => {
    console.error(`shoot: error: ${error.message}`)
    process.exitCode = 1
  })
}
