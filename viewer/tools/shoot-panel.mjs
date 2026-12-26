// Pictures and checks of the bake panel's 2D map. Opens the panel in an installed browser without
// a window, zooms from the whole world to the given widths with wheel events alone, waits until the
// map has settled, and saves a PNG and what the page says of itself at each.
//
//   node viewer/tools/shoot-panel.mjs --areas tokyo,boston --widths 200,20,5
//   node viewer/tools/shoot-panel.mjs --ratio 1.5 --with point   (or grid: the world grid switched on)
//   node viewer/tools/shoot-panel.mjs --check                    (what the bake-panel spec says of the detail)
//   options: --base http://localhost:8000  --browser <path>  --run <name>
//
// Serve the repository with `terrabake serve` first. The detail comes from the service that
// viewer/settings.json names, so the network is needed. Writes data/screens/<run>/ with shots.json;
// exits 1 when something fails.

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { findBrowser, openPage, startBrowser } from './cdp.mjs'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const AREAS = ['bangkok', 'tokyo', 'osaka', 'kamikochi', 'boston']
const WIDTHS = [1500, 500, 200, 60, 20, 5, 2.5]
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))

export function parseArgs (argv) {
  const args = { areas: AREAS, widths: WIDTHS, ratio: 1, with: null, check: false, base: 'http://localhost:8000', browser: null, run: null }
  for (let i = 0; i < argv.length; i++) {
    const name = argv[i].replace(/^--/, '')
    if (name === argv[i] || !Object.hasOwn(args, name)) throw new Error(`unknown option ${argv[i]}`)
    if (name === 'check') { args.check = true; continue }
    if (i + 1 >= argv.length) throw new Error(`${argv[i]} needs a value`)
    const value = argv[++i]
    args[name] = name === 'areas' ? value.split(',') : name === 'widths' ? value.split(',').map(Number) : name === 'ratio' ? Number(value) : value
  }
  if (!args.widths.every(w => w > 0) || !(args.ratio > 0)) throw new Error('widths and ratio are numbers above 0')
  if (args.with && !['point', 'grid'].includes(args.with)) throw new Error('--with is point or grid')
  args.widths = [...args.widths].sort((a, b) => b - a)
  return args
}

/** The panel in a browser of its own, driven as a hand would. A browser draws no frame of a page that
 * stands behind another. */
class Panel {
  static async open (args, { settings = null } = {}) {
    const panel = new Panel()
    panel.browser = await startBrowser(findBrowser(args.browser), { gpu: 'high' })
    try {
      await panel.#open(args, settings)
    } catch (error) {
      await panel.close()
      throw error
    }
    return panel
  }

  async #open (args, settings) {
    const panel = this
    const page = panel.page = await openPage(panel.browser.port)
    panel.requests = []
    panel.errors = []
    page.on('Network.requestWillBeSent', p => panel.requests.push({ url: p.request.url, headers: p.request.headers, body: p.request.postData }))
    page.on('Runtime.exceptionThrown', p => panel.errors.push(p.exceptionDetails.exception?.description || p.exceptionDetails.text))
    for (const domain of ['Page', 'Runtime', 'Network']) await page.send(`${domain}.enable`)
    if (settings !== null) {
      page.on('Fetch.requestPaused', p => page.send('Fetch.fulfillRequest', { requestId: p.requestId, responseCode: 200, body: Buffer.from(settings).toString('base64') }))
      await page.send('Fetch.enable', { patterns: [{ urlPattern: '*/viewer/settings.json*' }] })
    }
    await page.send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 1000, deviceScaleFactor: args.ratio, mobile: false })
    panel.base = args.base
    await page.send('Page.navigate', { url: `${args.base}/viewer/index.html?bake=1&lang=en` })
    await panel.until('viewerState?.panel?.ready && viewerState.panel.basemap.view?.settled || viewerState?.error', 'the panel')
  }

  async evaluate (expression) {
    const { result, exceptionDetails } = await this.page.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description || exceptionDetails.text)
    return result.value
  }

  async until (condition, what, ms = 30000) {
    const end = Date.now() + ms
    while (!(await this.evaluate(`Boolean(${condition})`).catch(() => false))) {
      if (Date.now() > end) throw new Error(`${what} did not come within ${ms / 1000} s`)
      await sleep(30)
    }
  }

  settled () { return this.until('viewerState.panel.basemap.view.settled', 'a settled map') }

  /** The view with its width in kilometres, and where a place stands on the page. */
  async view (place) {
    return JSON.parse(await this.evaluate(`import('/viewer/basemap.js').then(bm => {
      const { view } = viewerState.panel.basemap
      const { left, top } = document.getElementById('basemap').getBoundingClientRect()
      const [x, y] = bm.screenOf(view, ${place[0]}, ${place[1]})
      return JSON.stringify({ ...view, km: bm.viewWidthMetres(view) / 1000, at: [left + x, top + y], says: document.getElementById('basemap-hint').textContent, message: document.getElementById('basemap-status').hidden ? '' : document.getElementById('basemap-status').textContent })
    })`))
  }

  mouse (type, [x, y], more = {}) { return this.page.send('Input.dispatchMouseEvent', { type, x, y, ...more }) }

  /** Turns the wheel over a place until the view is so many kilometres wide, or as narrow as it gets. */
  async zoomTo (place, km) {
    let before = 0
    for (let k = 0; k < 400; k++) {
      const view = await this.view(place)
      if (view.scale === before && view.km > km) return this.settled()
      before = view.scale
      const left = Math.log(view.km / km) / 0.0015 // what a unit of the wheel does (panel.js)
      if (Math.abs(left) < 1) return this.settled()
      await this.mouse('mouseWheel', view.at, { deltaX: 0, deltaY: -Math.max(-120, Math.min(120, left)) })
      await sleep(16)
    }
    throw new Error(`the wheel does not lead to ${km} km`)
  }

  async click (at) {
    await this.mouse('mouseMoved', at)
    await this.mouse('mousePressed', at, { button: 'left', buttons: 1, clickCount: 1 })
    await this.mouse('mouseReleased', at, { button: 'left', buttons: 0, clickCount: 1 })
  }

  async drag ([x, y], dx, dy) {
    await this.mouse('mouseMoved', [x, y])
    await this.mouse('mousePressed', [x, y], { button: 'left', buttons: 1, clickCount: 1 })
    for (let k = 1; k <= 8; k++) await this.mouse('mouseMoved', [x + dx * k / 8, y + dy * k / 8], { button: 'left', buttons: 1 })
    await this.mouse('mouseReleased', [x + dx, y + dy], { button: 'left', buttons: 0, clickCount: 1 })
  }

  /** What went out to other machines since the last call. */
  outside () {
    return this.requests.splice(0).filter(r => /^https?:/.test(r.url) && !r.url.startsWith(this.base + '/'))
  }

  async shoot (file) { writeFileSync(file, Buffer.from((await this.page.send('Page.captureScreenshot', { format: 'png' })).data, 'base64')) }

  close () { return this.browser.close() }
}

const placeOf = area => {
  const views = JSON.parse(readFileSync(join(root, 'viewer', 'views.json'), 'utf8'))
  const cam = views[area]?.views?.overview?.cam
  if (!cam) throw new Error(`no overview of ${area} in viewer/views.json`)
  return [cam.lon, cam.lat]
}

async function shootArea (panel, args, area, folder) {
  const place = placeOf(area)
  const rows = []
  if (args.with === 'grid') {
    // of 8 km, whose folder is its own: the strips baked with the default settings may be of another size
    await panel.evaluate('document.querySelector(".modes button:last-child").click(); const size = document.getElementById("world-size"); size.value = "8000"; size.dispatchEvent(new Event("change"))')
  }
  panel.outside()
  for (const km of args.widths) {
    await panel.zoomTo(place, km)
    if (args.with === 'point' && !rows.length) {
      await panel.click((await panel.view(place)).at)
      await panel.until('viewerState.panel.check', 'the check of the area')
    }
    if (args.with === 'grid') await panel.until('viewerState.panel.world?.cells > 0', 'the grid', 5000).catch(() => {}) // none from afar
    await panel.mouse('mouseMoved', [5, 5])
    await sleep(120)
    await panel.settled()
    const { tiles, counts, source, renders, says, message } = await panel.view(place)
    const name = `${area}-${km}${args.with ? `-${args.with}` : ''}.png`
    await panel.shoot(join(folder, name))
    rows.push({ name, area, km, ratio: args.ratio, source, tiles, counts, renders, says, message, asked: panel.outside().length })
  }
  if (panel.errors.length) throw new Error(panel.errors.join('; '))
  return rows
}

// ------------------------------------------------------------------ the checks

const CHECKS = {
  'nothing is asked for at 1 000 km across or wider': {
    async check (panel) {
      const place = placeOf('tokyo')
      await panel.zoomTo(place, 1100)
      await panel.drag((await panel.view(place)).at, 200, 60)
      await panel.settled()
      const sent = panel.outside().length
      return [sent === 0, `${sent} requests to other machines`]
    }
  },
  'a click at 5 km asks for no tile and leaves the map as it was; nor does the world grid': {
    async check (panel) {
      const place = placeOf('tokyo')
      await panel.zoomTo(place, 5)
      const before = await panel.view(place)
      panel.outside()
      await panel.click(before.at)
      await panel.until('viewerState.panel.check', 'the check of the area')
      await sleep(500)
      const after = await panel.view(place)
      await panel.evaluate('document.querySelector(".modes button:last-child").click()')
      await sleep(800)
      const grid = await panel.view(place)
      const sent = panel.outside().length
      const same = [after, grid].every(v => v.renders === before.renders && v.scale === before.scale && v.cx === before.cx && v.tiles.there === before.tiles.there)
      return [sent === 0 && same && before.tiles.there === before.tiles.wanted, `${sent} requests, ${after.renders - before.renders} and ${grid.renders - after.renders} new drawings, ${before.tiles.there} of ${before.tiles.wanted} tiles before and ${grid.tiles.there} after`]
    }
  },
  'the service is told numbers of squares alone': {
    async check (panel) {
      const place = placeOf('tokyo')
      await panel.zoomTo(place, 5)
      await panel.click((await panel.view(place)).at)
      await panel.until('viewerState.panel.check', 'the check of the area')
      await panel.zoomTo(place, 2.5)
      const sent = panel.outside()
      const own = new URL(panel.base).origin
      const wrong = sent.filter(({ url, headers, body }) => !/^https:\/\/[^/?#]+\/planet(\/\w+\/\d+\/\d+\/\d+\.pbf)?$/.test(url) || body || Object.entries(headers).some(([k, v]) => /cookie/i.test(k) || (/referer|origin/i.test(k) && new URL(v).href !== own + '/')))
      return [sent.length > 1 && !wrong.length, `${sent.length} requests, ${wrong.length} with more than that${wrong.length ? ': ' + JSON.stringify(wrong[0]) : ''}`]
    }
  },
  'a steady wheel has the map drawn at least five times in 3 s': {
    alone: true,
    async check (panel) {
      const place = placeOf('tokyo')
      await panel.zoomTo(place, 1000)
      const { at } = await panel.view(place)
      // from 1 000 to 5 km, as even as the frames come
      const [drawn, frames, worst, rest] = JSON.parse(await panel.evaluate(`(async () => {
        const canvas = document.getElementById('basemap'); const map = viewerState.panel.basemap
        const from = map.view.renders; const begun = performance.now(); let [frames, worst, last] = [0, 0, begun]
        while (last - begun < 3000) {
          await new Promise(requestAnimationFrame)
          const now = performance.now()
          canvas.dispatchEvent(new WheelEvent('wheel', { deltaY: (last - now) * Math.log(200) / 3000 / 0.0015, clientX: ${at[0]}, clientY: ${at[1]}, bubbles: true, cancelable: true }))
          worst = Math.max(worst, now - last); last = now; frames++
        }
        const drawn = map.view.renders - from
        while (!map.view.settled || performance.now() - last < 20) await new Promise(requestAnimationFrame)
        return JSON.stringify([drawn, frames, Math.round(worst), Math.round(performance.now() - last)])
      })()`))
      return [drawn >= 5, `${drawn} drawings in ${frames} frames, the longest frame ${worst} ms, settled ${rest} ms after the last step at ${(await panel.view(place)).km.toFixed(1)} km`]
    }
  },
  'without the network the base map stays, silent; with its return the detail comes': {
    async check (panel) {
      const place = placeOf('tokyo')
      await panel.page.send('Network.setBlockedURLs', { urls: ['*openfreemap*'] })
      await panel.zoomTo(place, 20)
      const without = await panel.view(place)
      await panel.click(without.at)
      await panel.until('viewerState.panel.check && viewerState.panel.area.point', 'the point')
      const tries = panel.outside().length
      await panel.page.send('Network.setBlockedURLs', { urls: [] })
      await sleep(10200)
      await panel.drag(without.at, -60, 40)
      await panel.until('viewerState.panel.basemap.view.source === "tiles"', 'the detail', 5000)
      await panel.settled()
      const back = await panel.view(place)
      const silent = without.source === 'base map' && !without.message && /across\s+·\s+Natural Earth\s+·\s+Drag/.test(without.says)
      return [silent && !panel.errors.length && back.tiles.there === back.tiles.wanted, `${tries} attempts; "${without.says}"; back: ${back.tiles.there} of ${back.tiles.wanted} tiles`]
    }
  },
  'turned off in the settings nothing is asked for': {
    options: { settings: '{"detail_tiles": ""}' },
    async check (panel) {
      const place = placeOf('tokyo')
      await panel.zoomTo(place, 5)
      const view = await panel.view(place)
      const sent = panel.outside().length
      return [sent === 0 && view.source === 'base map' && !view.message, `${sent} requests; "${view.says}"`]
    }
  },
  'a wrong setting is told with the file and the key': {
    options: { settings: '{"detail_tiles": 5}' },
    async check (panel) {
      const error = await panel.evaluate('String(viewerState.error)')
      return [error.includes('viewer/settings.json') && error.includes('detail_tiles'), error]
    }
  }
}

// So many at a time, in their order: what each gives, or its error.
async function inTurns (jobs, atOnce) {
  const results = []
  const next = jobs.entries()
  const work = async () => { for (const [k, job] of next) results[k] = await job().catch(error => ({ error })) }
  await Promise.all(Array.from({ length: atOnce }, work))
  return results
}

async function main () {
  const args = parseArgs(process.argv.slice(2))
  const folder = join(root, 'data', 'screens', args.run ?? `panel-${new Date().toISOString().replace(/[-:]/g, '').slice(0, 15)}`)
  mkdirSync(folder, { recursive: true })
  const used = async (options, act) => {
    const panel = await Panel.open(args, options)
    try { return await act(panel) } finally { await panel.close() }
  }
  let failed = 0
  if (args.check) {
    const run = ([name, { options, check }]) => async () => {
      const [ok, told] = await used(options, check).catch(error => [false, error.message])
      if (!ok) failed++
      console.log(`${ok ? 'ok    ' : 'FAILED'} ${name}: ${told}`)
      return { name, ok, told }
    }
    // what is timed has the machine for itself
    const [timed, others] = [true, false].map(alone => Object.entries(CHECKS).filter(([, c]) => Boolean(c.alone) === alone).map(run))
    const results = [...await inTurns(others, 3), ...await inTurns(timed, 1)]
    writeFileSync(join(folder, 'checks.json'), JSON.stringify(results, null, 1) + '\n')
  } else {
    const found = await inTurns(args.areas.map(area => () => used({}, panel => shootArea(panel, args, area, folder))), 3)
    found.forEach(({ error }, k) => { if (error) { failed++; console.log(`FAILED ${args.areas[k]}: ${error.message}`) } })
    const rows = found.filter(Array.isArray).flat()
    for (const { name, tiles, counts, source, asked } of rows) console.log(`${name}: ${source}, ${tiles.there} of ${tiles.wanted} tiles, ${tiles.failed} failed, ${counts.labels} names, ${asked} requests`)
    writeFileSync(join(folder, 'shots.json'), JSON.stringify(rows, null, 1) + '\n')
  }
  console.log(folder)
  process.exitCode = failed ? 1 : 0
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main()
