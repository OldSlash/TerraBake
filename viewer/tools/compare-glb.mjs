// Whether a GLB shows the map it was made from: takes a view from the city file and from the GLB,
// both in the plain look, and gives the share of the pixels that differ by more than 16 of 255
// in a colour channel, with a picture of where.
//
//   node viewer/tools/compare-glb.mjs --glb data/glb/{area}.glb --area boston --view overview
//   node viewer/tools/compare-glb.mjs --glb data/glb/{area}.terrain.glb --terrain --all
//   options: --glb <path>  the GLB, from the repository's root; {area} stands for the area
//            --terrain (the city file on its terrain; the GLB must be made with it)
//            --view <name>  --all  --area <name>[,<name>]
//            --layers buildings,walls (only these in both; the bare ground always)
//            --asis (nothing drawn otherwise for being far away, in both: no road widened, no small
//            house left out)  --trees (the template trees in both; the GLB must hold them)
//            --limit 0.5 (percent)  --city <run> (the pictures of the city file taken before in
//            that run, not again)  --jobs 2 (browsers side by side)
//            --base http://localhost:8000  --page /viewer/index.html  --root <folder> (what the server
//            serves, when the page is not that of the repository around this tool)
//            --browser <path>  --run <name>  --timeout 120
//
// Serve the repository first: terrabake serve --port 8000 (from the repository root).
// Writes to data/screens/<run>/ for each view <area>-<view>-city.png, -glb.png and -where.png (the
// city's picture in grey, what differs in red), table.md and compare.json; exits 1 when a view
// fails to load or lies over the limit. The box of the counters is left out. The GLB is looked at from
// where the city file's page has its camera, which <area>-<view>-city.json keeps: a file with roads
// does not hold the height of the ground under them.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { findBrowser, openPage, startBrowser } from './cdp.mjs'
import { decodePng, encodePng } from './png.mjs'
import { plan, preparePage, shootOnce } from './shoot.mjs'

const viewer = resolve(dirname(fileURLToPath(import.meta.url)), '..')
/** A pixel differs when a colour channel of it does by more than this, of 255. */
export const OVER = 16
const SQUARE = 100 // pixels, for telling where most of it lies

export function parseArgs (argv) {
  const args = { all: false, area: null, view: null, glb: null, terrain: false, layers: null, asis: false, trees: false, limit: 0.5, city: null, jobs: 2, base: 'http://localhost:8000', page: '/viewer/index.html', root: null, browser: null, run: null, timeout: 120 }
  for (let i = 0; i < argv.length; i++) {
    const name = argv[i].replace(/^--/, '')
    if (!argv[i].startsWith('--') || !Object.hasOwn(args, name)) throw new Error(`unknown option ${argv[i]}`)
    if (typeof args[name] === 'boolean') args[name] = true
    else if (++i >= argv.length) throw new Error(`--${name} needs a value`)
    else args[name] = typeof args[name] === 'number' ? Number(argv[i]) : argv[i]
  }
  if (!args.glb) throw new Error('give --glb <path>, with {area} in the place of the area')
  if (!args.all && !args.area) throw new Error('give --all or --area <name>')
  for (const name of ['limit', 'jobs', 'timeout']) if (!(args[name] > 0)) throw new Error(`--${name} needs a number above 0`)
  args.base = args.base.replace(/\/$/, '')
  args.page = args.page.replace(/^\/?/, '/')
  args.root = resolve(args.root ?? join(viewer, '..'))
  return args
}

/** The views to compare: [{ area, view, file, glb }], of areas whose city file and GLB are there. */
export function pairs (views, args, fileExists) {
  const areas = args.area?.split(',')
  return plan(views, { ...args, area: null }, fileExists)
    .filter(shot => !areas || areas.includes(shot.area))
    .map(shot => ({ ...shot, glb: '/' + args.glb.replaceAll('\\', '/').replace(/^\//, '').replaceAll('{area}', shot.area) }))
    .filter(shot => fileExists(shot.glb))
}

/** The addresses of a view: of the city file and of the GLB. */
export function urls ({ file, glb, view }, args) {
  const link = params => `${args.base}${args.page}?${new URLSearchParams({ ...params, view, still: '1', ...(args.layers && { layers: args.layers }), ...(args.asis && { asis: '1' }) })}`
  return {
    city: link({ file, trees: args.trees ? '1' : '0', ...(args.terrain && { terrain: '1' }) }),
    // the plain look draws the template trees and never the mapped ones
    glb: link({ file: glb, shapes: '1', trees: args.trees ? '1' : '0', hide: 'trees' })
  }
}

/**
 * Where two pictures of one size differ by more than `over` in a channel: { pixels, share, worst,
 * where }, `where` a picture, `worst` the square of the picture with the most of it. Pixels inside
 * the rectangles `leaveOut` ({ x, y, width, height }) are taken for the same.
 */
export function compare (a, b, { over = OVER, leaveOut = [] } = {}) {
  const { width, height } = a
  if (b.width !== width || b.height !== height) throw new Error(`the pictures are of ${width} x ${height} and ${b.width} x ${b.height} pixels`)
  const rgba = new Uint8Array(4 * width * height)
  const across = Math.ceil(width / SQUARE)
  const squares = new Uint32Array(across * Math.ceil(height / SQUARE))
  const out = (x, y) => leaveOut.some(r => x >= Math.floor(r.x) && x < Math.ceil(r.x + r.width) && y >= Math.floor(r.y) && y < Math.ceil(r.y + r.height))
  let pixels = 0
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = 4 * (y * width + x)
      const most = Math.max(Math.abs(a.rgba[i] - b.rgba[i]), Math.abs(a.rgba[i + 1] - b.rgba[i + 1]), Math.abs(a.rgba[i + 2] - b.rgba[i + 2]))
      if (most > over && !out(x, y)) {
        pixels++
        squares[Math.floor(y / SQUARE) * across + Math.floor(x / SQUARE)]++
        rgba.set([255, 0, 0, 255], i)
      } else {
        const grey = 128 + (0.3 * a.rgba[i] + 0.59 * a.rgba[i + 1] + 0.11 * a.rgba[i + 2]) / 2
        rgba.set([grey, grey, grey, 255], i)
      }
    }
  }
  const at = squares.indexOf(Math.max(...squares))
  return {
    pixels,
    share: pixels / (width * height),
    worst: { x: at % across * SQUARE, y: Math.floor(at / across) * SQUARE, pixels: squares[at] },
    where: { width, height, rgba }
  }
}

/** Puts the camera of the page with the GLB where that of the city file's page stood, and takes the
 * picture anew. */
async function takeFrom (page, { position, target }) {
  const { result } = await page.send('Runtime.evaluate', {
    awaitPromise: true,
    returnByValue: true,
    expression: `(async () => {
      const { camera, controls, draw } = window.viewerRig
      camera.position.set(${position})
      controls.target.set(${target})
      controls.update()
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
      draw()
      return Math.hypot(...['x', 'y', 'z'].map((axis, k) => camera.position[axis] - [${position}][k]))
    })()`
  })
  if (!(result?.value < 1e-6)) throw new Error('the camera of the GLB cannot be put where that of the city file stands')
  return Buffer.from((await page.send('Page.captureScreenshot', { format: 'png' })).data, 'base64')
}

const percent = share => (100 * share).toFixed(3)

/** One row a view. */
export function table (records) {
  return ['| Area | View | Differs, % | Most of it at | Result |', '|---|---|---:|---|---|',
    ...records.map(r => `| ${r.area} | ${r.view} | ${r.share === null ? '' : percent(r.share)} | ${r.worst?.pixels ? `${r.worst.x}, ${r.worst.y}: ${r.worst.pixels} pixels` : ''} | ${r.error ?? (r.passed ? 'within' : 'over')} |`)
  ].join('\n') + '\n'
}

async function main () {
  const args = parseArgs(process.argv.slice(2))
  const { root } = args
  const views = JSON.parse(readFileSync(join(viewer, 'views.json'), 'utf8'))
  const shots = pairs(views, args, file => existsSync(join(root, file)))
  if (!shots.length) throw new Error('nothing to compare: no city file with a GLB for the areas asked')
  const run = args.run || `glb-${new Date().toISOString().replace(/[-:]/g, '').slice(0, 15)}`
  const out = join(root, 'data', 'screens', run)
  mkdirSync(out, { recursive: true })
  const records = []
  const take = async (page, url, errors) => {
    const shot = await shootOnce(page, url, args.timeout * 1000)
    if (shot.state !== 'ready') throw new Error(shot.viewer?.error || `the page is ${shot.state}: ${url}`)
    if (errors.length) throw new Error(errors.join('; '))
    return shot
  }
  const one = async (browser, shot, n) => {
    const name = `${shot.area}-${shot.view}`
    const url = urls(shot, args)
    const record = records[n] = { ...shot, url, share: null, passed: false }
    // a page of its own for every view: no memory is carried from one to the next
    const page = await openPage(browser.port)
    try {
      const errors = await preparePage(page)
      const before = args.city && join(root, 'data', 'screens', args.city, `${name}-city`)
      let png
      let city // where its camera stood, and the box of its counters
      if (before && existsSync(before + '.png') && existsSync(before + '.json')) {
        png = readFileSync(before + '.png')
        city = JSON.parse(readFileSync(before + '.json', 'utf8'))
      } else {
        const shot = await take(page, url.city, errors)
        png = shot.png
        city = { camera: shot.viewer.camera, counters: shot.counters }
        record.cityMs = shot.ms
      }
      writeFileSync(join(out, `${name}-city.png`), png)
      writeFileSync(join(out, `${name}-city.json`), JSON.stringify(city) + '\n')
      const glb = await take(page, url.glb, errors)
      const own = await takeFrom(page, city.camera)
      writeFileSync(join(out, `${name}-glb.png`), own)
      const { where, ...found } = compare(decodePng(png), decodePng(own), { leaveOut: [city.counters, glb.counters].filter(Boolean) })
      writeFileSync(join(out, `${name}-where.png`), encodePng(where))
      Object.assign(record, found, { glbMs: glb.ms, counters: glb.viewer.counters, passed: 100 * found.share <= args.limit })
    } catch (error) {
      record.error = error.message
    }
    page.close()
    console.log(`${record.passed ? 'ok  ' : 'FAIL'} ${name} ${record.error ?? `${percent(record.share)} %, most of it at ${record.worst.x},${record.worst.y} (${record.worst.pixels} pixels)`}`)
  }
  let next = 0
  await Promise.all(Array.from({ length: Math.min(args.jobs, shots.length) }, async () => {
    // a profile of its own name: the browsers of other runs are left alone, and leave these
    const browser = await startBrowser(findBrowser(args.browser), { prefix: 'terrabake-glb-' })
    try {
      while (next < shots.length) {
        const n = next++
        await one(browser, shots[n], n)
      }
    } finally {
      await browser.close()
    }
  }))
  writeFileSync(join(out, 'compare.json'), JSON.stringify({ run, over: OVER, args, views: records }, null, 1) + '\n')
  writeFileSync(join(out, 'table.md'), table(records))
  const bad = records.filter(r => !r.passed).length
  console.log(`${records.length} views, ${bad} over ${args.limit} % or failed; written to ${out}`)
  process.exitCode = bad ? 1 : 0
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(error => {
    console.error(`compare-glb: error: ${error.message}`)
    process.exitCode = 1
  })
}
