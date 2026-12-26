// Looks whether the words of every language fit: opens the list of maps, two maps with each of their sheets
// and the bake panel in an installed browser without a window, in every language and at several widths, and
// finds texts that are cut off, reach out of their box or lie over another, and controls outside the
// window (fits.js).
//
//   node viewer/tools/check-words.mjs
//   node viewer/tools/check-words.mjs --languages de,fi --widths 375 --pages map
//   node viewer/tools/check-words.mjs --pictures de,ja          (a PNG of every page in these languages)
//   options: --base http://localhost:8000  --browser <path>  --run <name>
//
// Serve the repository with `terrabake serve` first. The language is handed to the page in the place of the
// server's answer, so nothing is kept in the data folder. Writes data/screens/<run>/ with faults.json; exits 1
// when something does not fit.

import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { findBrowser, openPage, startBrowser } from './cdp.mjs'
import { faults } from './fits.js'
import { LANGUAGES } from './words.mjs'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
/** The windows: a telephone, a tablet, the smallest window of the desktop client, two of a computer. */
export const SIZES = [[375, 812], [768, 1024], [800, 540], [1280, 800], [1920, 1080]]
const PAGES = ['list', 'map', 'panel']
// one with terrain, snow, water and tunnels, whose bar is the fullest, and a tile set lying flat, with rail and "Assemble"
const MAPS = { map: '?file=/data/baked/kamikochi.city.parquet&terrain=1&style=model', set: '?file=/data/baked/boston/set.json&style=natural' }

export function parseArgs (argv) {
  const args = { languages: Object.keys(LANGUAGES), widths: SIZES.map(([w]) => w), pages: PAGES, pictures: [], base: 'http://localhost:8000', browser: null, run: null }
  for (let i = 0; i < argv.length; i += 2) {
    const name = argv[i].replace(/^--/, '')
    if (name === argv[i] || !Object.hasOwn(args, name)) throw new Error(`unknown option ${argv[i]}`)
    if (i + 1 >= argv.length) throw new Error(`${argv[i]} needs a value`)
    const value = argv[i + 1]
    args[name] = name === 'widths' ? value.split(',').map(Number) : Array.isArray(args[name]) ? value.split(',') : value
  }
  for (const code of [...args.languages, ...args.pictures]) if (!Object.hasOwn(LANGUAGES, code)) throw new Error(`no language ${code}`)
  for (const width of args.widths) if (!SIZES.some(([w]) => w === width)) throw new Error(`widths are ${SIZES.map(([w]) => w).join(', ')}`)
  for (const page of args.pages) if (!PAGES.includes(page)) throw new Error(`pages are ${PAGES.join(', ')}`)
  return args
}

/** One window of one size, in a browser of its own: a page that stands behind another draws nothing. */
class Window {
  static async open (args, [width, height], folder) {
    const own = new Window()
    Object.assign(own, { args, width, height, folder, language: 'en', found: [], looked: 0 })
    own.browser = await startBrowser(findBrowser(args.browser), { gpu: 'high' })
    const page = own.page = await openPage(own.browser.port)
    for (const domain of ['Page', 'Runtime']) await page.send(`${domain}.enable`)
    page.on('Fetch.requestPaused', ({ requestId }) => page.send('Fetch.fulfillRequest', { requestId, responseCode: 200, responseHeaders: [{ name: 'Content-Type', value: 'application/json' }], body: Buffer.from(JSON.stringify({ language: own.language })).toString('base64') }))
    page.on('Page.javascriptDialogOpening', () => page.send('Page.handleJavaScriptDialog', { accept: true }))
    await page.send('Fetch.enable', { patterns: [{ urlPattern: '*/api/viewer*' }] })
    await page.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false })
    return own
  }

  async evaluate (expression) {
    const { result, exceptionDetails } = await this.page.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description || exceptionDetails.text)
    return result.value
  }

  async until (condition, what, ms = 60000) {
    const end = Date.now() + ms
    while (!(await this.evaluate(`Boolean(${condition})`).catch(() => false))) {
      if (Date.now() > end) throw new Error(`${what} did not come within ${ms / 1000} s at ${this.width} px: ${await this.evaluate('window.viewerState?.error').catch(() => '')}`)
      await sleep(25)
    }
  }

  async go (search, state) {
    await this.page.send('Page.navigate', { url: 'about:blank' })
    await this.page.send('Page.navigate', { url: `${this.args.base}/viewer/index.html${search}` })
    await this.until(`document.documentElement.dataset.state === '${state}' && document.documentElement.lang === '${this.language}'`, search)
  }

  /** What does not fit now, with a picture where one is wanted. */
  async look (what) {
    this.looked++
    await this.evaluate('new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)))')
    for (const fault of await this.evaluate(`(${faults})()`)) this.found.push({ language: this.language, width: this.width, page: what, ...fault })
    if (!this.args.pictures.includes(this.language)) return
    const { data } = await this.page.send('Page.captureScreenshot', { format: 'png' })
    writeFileSync(join(this.folder, `${this.language}-${this.width}-${what}.png`), Buffer.from(data, 'base64'))
  }

  // Over a map the language changes without a new page.
  async map (name) {
    this.language = 'en'
    await this.go(MAPS[name], 'ready')
    await this.until('!document.getElementById("backdrop") && !document.getElementById("new-area").hidden', 'the map alone')
    for (const code of this.args.languages) {
      this.language = code
      await this.evaluate(`{ const list = document.querySelector('#language select'); list.value = '${code}'; list.dispatchEvent(new Event('change')) }`)
      await this.until(`document.documentElement.lang === '${code}' && document.querySelector('#language select').value === '${code}'`, code)
      await this.look(name)
      for (const sheet of await this.evaluate('[...document.querySelectorAll(".tool[aria-expanded]")].filter(b => !b.hidden).map(b => b.id)')) {
        await this.evaluate(`document.getElementById('${sheet}').click()`)
        await this.look(`${name}-${sheet}`)
        await this.evaluate(`document.getElementById('${sheet}').click()`)
      }
    }
  }

  async list () {
    for (const code of this.args.languages) {
      this.language = code
      await this.go('', 'list')
      await this.evaluate('document.getElementById("folders").open = true')
      await this.look('list')
    }
  }

  // The panel with every fold and every group of settings open, a run shown, then each kind of outline and the grid.
  async panel () {
    const runs = await fetch(`${this.args.base}/api/runs`).then(answer => answer.json())
    const run = runs.runs.find(r => r.state === 'failed') ?? runs.runs[0]
    for (const code of this.args.languages) {
      this.language = code
      await this.go(`?bake=1&anchor=139.753,35.685${run ? `&run=${run.name}` : ''}`, 'panel')
      await this.evaluate('for (const fold of document.querySelectorAll(".fold")) fold.open = true')
      await this.look('panel')
      await this.evaluate(`(async () => {
        const frame = () => new Promise(done => requestAnimationFrame(done))
        for (let k = 0; k < 60; k++) {
          const closed = document.querySelector('#panel-settings details.group:not([open])')
          if (!closed) break
          closed.open = true
          await frame()
        }
      })()`)
      await this.look('panel-settings')
      // what the server says of the area, then its refusal of a margin too small
      await this.evaluate('document.getElementById("check").click()')
      await this.until('document.getElementById("check-result")', 'the check')
      await this.look('panel-check')
      await this.evaluate(`{
        const field = document.getElementById('field-bake.tiles.margin_m').querySelector('input[type=text]')
        field.value = '2000'
        field.dispatchEvent(new Event('change'))
        document.getElementById('check').click()
      }`)
      await this.until('document.getElementById("check-error")', 'the refusal')
      await this.evaluate('document.getElementById("check-error").scrollIntoView({ block: "center" })')
      await this.look('panel-refusal')
      for (const kind of ['box', 'polygon']) {
        await this.evaluate(`document.querySelector('[name=outline-kind][value=${kind}]').click()`)
        await this.look(`panel-${kind}`)
      }
      if (await this.evaluate('!document.querySelector(".modes").hidden')) {
        await this.evaluate('document.querySelector(".modes button:last-child").click()')
        await this.look('panel-world')
      }
    }
  }

  close () { return this.browser.close() }
}

async function main () {
  const args = parseArgs(process.argv.slice(2))
  const run = args.run ?? `words-${new Date().toISOString().replace(/[-:]/g, '').slice(0, 15)}`
  const folder = join(root, 'data', 'screens', run)
  mkdirSync(folder, { recursive: true })
  const began = Date.now()
  const each = async size => {
    const own = await Window.open(args, size, folder)
    try {
      if (args.pages.includes('list')) await own.list()
      if (args.pages.includes('panel')) await own.panel()
      if (args.pages.includes('map')) for (const name of Object.keys(MAPS)) await own.map(name)
    } finally {
      await own.close()
    }
    return own
  }
  const windows = await Promise.all(SIZES.filter(([w]) => args.widths.includes(w)).map(each))
  const found = windows.flatMap(w => w.found)
  writeFileSync(join(folder, 'faults.json'), JSON.stringify(found, null, 1))
  // the same fault in many languages is one line
  const lines = new Map()
  for (const f of found) {
    const key = `${f.kind} ${f.width} ${f.page} ${f.at}`
    const line = lines.get(key) ?? lines.set(key, { ...f, languages: new Set() }).get(key)
    line.languages.add(f.language)
    if (f.by > line.by) Object.assign(line, { by: f.by, text: f.text })
  }
  for (const f of lines.values()) console.log(`${f.kind.padEnd(6)} ${String(f.width).padStart(4)} ${f.page.padEnd(14)} ${String(f.by).padStart(4)} px  ${f.at}  "${f.text}"  [${[...f.languages].join(' ')}]`)
  console.log(`${args.languages.length} languages, ${windows.reduce((n, w) => n + w.looked, 0)} pages looked at in ${Math.round((Date.now() - began) / 1000)} s: ${found.length ? `${found.length} faults` : 'everything fits'} (${folder})`)
  if (found.length) process.exitCode = 1
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(error => {
    console.error(`check-words: error: ${error.message}`)
    process.exit(2)
  })
}
