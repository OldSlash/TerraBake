// The page before and after: views of the map in two states of the viewer, one picture over the other
// in the same place, with a curtain that is drawn across. It is one HTML file with the pictures
// inside it, so that it opens from the disk without a server and without the network.
//
//   node viewer/tools/compare.mjs --list data/<change>/places.json
//        --before /data/<change>/viewer-before/index.html --after /viewer/index.html
//        --out data/<change>/before-after.html
//   node viewer/tools/compare.mjs --list <file> --before <folder> --after <folder> --out <file>
//   options: --base http://localhost:8000  --looks natural,model,plain  --areas bangkok,tokyo
//            --title <text>  --size 1280x800  --quality 82  --timeout 60  --browser <path>
//            --tries 3 (how often a view that fails is shot, each time in a new browser)
//
// --list: a JSON file { "title", "views": [{ "name", "area", "cam" or "view", "kind", "note", "looks",
// "query", "label", "crops", "section", "verdict" }] }: `cam` as in the address of the page (longitude,
// latitude, metres, heading, tilt), `kind` and `note` words beside the picture, `label` a name to show in
// place of `name`, `query` more of the address, `crops` parts of the picture shown enlarged beneath it,
// before beside after, [x, y, width, height] in its pixels, `section` a heading over the views that share
// it, `verdict` better, same or worse, `always` true for one that is shown whatever look is chosen. `notes`, `verdicts` and `cropsOf` hold a note, a verdict and parts for
// one look, by its name. `photos` [{ "file", "credit", "link" }], pictures of the real place shown beneath the
// pair, the file beside the list; `features`, what is looked for in them, each a text or { "text", "before",
// "after" } with how far either drawing has it, and `likeness` { "before", "after" }, the judgement of the two. Of the list as a whole: `lang` and `words`, the page's own words in another
// language (WORDS), `head`, a file of HTML put above the views, a report for one, and `first`, the look the
// page opens with (all of them without it). A link `#<name>-<look>` in the report leads to its picture.
// --before and --after: a page of the viewer under the server, which is opened for every view, or a
// folder that holds the pictures already, <name>-<look>.jpg, .png or .webp.
//
// No picture can hold up the run: a page that does not answer in time is given up with its browser.
//
// Serve the repository first: terrabake serve --port 8000 (from the repository root). Exits 1 when a
// view fails to load.

import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { dirname, extname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { findBrowser, killTree, openPage, startBrowser } from './cdp.mjs'
import { preparePage, shootOnce } from './shoot.mjs'

export const LOOKS = ['natural', 'model', 'plain']
export const VERDICTS = ['better', 'same', 'worse']
const TYPES = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' }

export function parseArgs (argv) {
  const args = { list: null, before: null, after: null, out: null, base: 'http://localhost:8000', looks: null, areas: null, title: null, size: '1280x800', quality: 82, timeout: 60, tries: 3, browser: null }
  for (let i = 0; i < argv.length; i++) {
    const name = argv[i].replace(/^--/, '')
    if (name === argv[i] || !Object.hasOwn(args, name)) throw new Error(`unknown option ${argv[i]}`)
    if (i + 1 >= argv.length) throw new Error(`${argv[i]} needs a value`)
    const value = argv[++i]
    args[name] = ['looks', 'areas'].includes(name) ? value.split(',') : ['quality', 'timeout', 'tries'].includes(name) ? Number(value) : value
  }
  for (const name of ['list', 'before', 'after', 'out']) if (!args[name]) throw new Error(`give --${name}`)
  for (const look of args.looks ?? []) if (!LOOKS.includes(look)) throw new Error(`look must be one of ${LOOKS.join(', ')}`)
  const size = /^(\d+)x(\d+)$/.exec(args.size)
  if (!size) throw new Error('--size is <width>x<height>')
  return { ...args, base: args.base.replace(/\/$/, ''), size: { width: Number(size[1]), height: Number(size[2]) } }
}

/** What to shoot: one entry a view and look, [{ view, look, name }]. */
export function plan (views, { looks = null, areas = null } = {}) {
  return views.filter(view => !areas || areas.includes(view.area)).flatMap(view => {
    if (!view.name || !view.area || !(view.cam || view.view)) throw new Error(`a view needs a name, an area and a cam or a view: ${JSON.stringify(view)}`)
    return (view.looks ?? LOOKS).filter(look => !looks || looks.includes(look)).map(look => ({ view, look, name: `${view.name}-${look}` }))
  })
}

/** The address of a view in a look on one of the two pages. */
export function addressOf ({ view, look }, base, page) {
  const where = view.cam ? `cam=${view.cam}` : `view=${view.view}`
  return `${base}${page}?file=/data/baked/${view.area}.city.parquet&terrain=1${look === 'plain' ? '' : `&style=${look}`}&${where}${view.query ? '&' + view.query : ''}&still=1`
}

/** The words of the page; those of `looks` and `areas` by their names. */
export const WORDS = {
  before: 'before',
  after: 'after',
  all: 'all',
  look: 'look',
  area: 'area',
  verdict: 'verdict',
  shown: 'pictures shown',
  hint: 'Left of the curtain the picture before, right of it the picture after. Draw it with the mouse or a finger, or with the arrow keys once a picture is chosen.',
  slider: 'how much of the picture before is shown',
  photos: 'The real place',
  features: 'What the pictures show',
  source: 'source',
  looks: {},
  areas: {},
  verdicts: {}
}

const text = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])

// A part of the picture `of` ('before' or 'after') of a figure; the script gives it the picture itself, which is
// in the page once.
const crop = (of, [x, y, w, h], size, word) => `<div class="crop" style="aspect-ratio: ${w} / ${h}"><img data-of="${of}" alt="${text(word)}" style="width: ${100 * size.width / w}%; left: ${-100 * x / w}%; top: ${-100 * y / h}%"><i class="left">${text(word)}</i></div>`

// What stands beneath a pair of a place that is held against pictures of reality. A photograph is in the page once,
// however many views show it: `at` gives its number, by which the script finds it.
function real (row, say, at) {
  const { photos = [], features = [], likeness } = row
  if (!photos.length && !features.length && !likeness) return ''
  const told = features.map(feature => (typeof feature === 'string' ? { text: feature } : feature))
  const answers = told.some(feature => feature.before || feature.after) || likeness
  const cells = ({ before, after }) => (answers ? `<td>${text(before)}</td><td>${text(after)}</td>` : '')
  const table = `<table>${answers ? `<tr><th>${text(say.features)}</th><th>${text(say.before)}</th><th>${text(say.after)}</th></tr>` : `<tr><th>${text(say.features)}</th></tr>`}${told.map(feature => `<tr><td>${text(feature.text)}</td>${cells(feature)}</tr>`).join('')}${likeness ? `<tr class="likeness"><td>${text(say.verdict)}</td>${cells(likeness)}</tr>` : ''}</table>`
  const picture = photo => `<div class="photo"><img data-photo="${at(photo.image)}" alt="${text(say.photos)}" loading="lazy"><small>${text(photo.credit)}${photo.link ? ` <a href="${text(photo.link)}">${text(say.source)}</a>` : ''}</small></div>`
  return `<div class="real"><h3>${text(say.photos)}</h3>${photos.length ? `<div class="photos">${photos.map(picture).join('')}</div>` : ''}${told.length || likeness ? table : ''}</div>
`
}

/**
 * The page: `rows`, one a view and look, { name, label, look, area, kind, note, crops, section, verdict,
 * always, photos, features, likeness, before, after }, the last two addresses of pictures and `photos` [{ image,
 * credit, link }] with one each, and `size` in pixels; `words`, `lang`, `head` and
 * `first` as in the list. The curtain is a range input over the picture, so that mouse, finger and keyboard
 * move it alike.
 */
export function pageOf ({ title, rows, size, lang = 'en', words = {}, head = '', first = null }) {
  const say = { ...WORDS, ...words }
  const looks = LOOKS.filter(look => rows.some(row => row.look === look))
  const areas = [...new Set(rows.map(row => row.area))]
  const lookOf = look => say.looks[look] ?? look
  const areaOf = area => say.areas[area] ?? area
  const verdicts = VERDICTS.filter(verdict => rows.some(row => row.verdict === verdict))
  const verdictOf = verdict => say.verdicts[verdict] ?? verdict
  const choice = (name, values, wordOf, chosen = 'all') => `<fieldset><legend>${text(say[name])}</legend>${['all', ...values].map((v, k) => `<label><input type="radio" name="${name}" value="${text(v)}"${v === chosen ? ' checked' : ''}>${text(k ? wordOf(v) : say.all)}</label>`).join('')}</fieldset>`
  const photos = []
  const at = image => (photos.includes(image) ? photos.indexOf(image) : photos.push(image) - 1)
  const figures = rows.map((row, k) => `${row.section && row.section !== rows[k - 1]?.section ? `<h2 class="section">${text(row.section)}</h2>\n` : ''}<figure data-look="${text(row.look)}" data-area="${text(row.area)}"${row.verdict ? ` data-verdict="${text(row.verdict)}"` : ''}${row.always ? ' data-always' : ''} id="${text(`${row.name}-${row.look}`)}">
<figcaption>${row.verdict ? `<em class="${text(row.verdict)}">${text(verdictOf(row.verdict))}</em> ` : ''}<b>${text(row.label ?? row.name)}</b> <span>${text(areaOf(row.area))} · ${text(lookOf(row.look))}${row.kind ? ' · ' + text(row.kind) : ''}</span>${row.note ? `<small>${text(row.note)}</small>` : ''}</figcaption>
<div class="pair"><img alt="${text(say.after)}" src="${text(row.after)}" loading="lazy" decoding="async"><img alt="${text(say.before)}" class="before" src="${text(row.before)}" loading="lazy" decoding="async"><i class="left">${text(say.before)}</i><i class="right">${text(say.after)}</i><b class="edge"></b><input type="range" min="0" max="100" step="1" value="50" aria-label="${text(`${row.label ?? row.name}, ${lookOf(row.look)}: ${say.slider}`)}"></div>
${row.crops?.length ? `<div class="crops">${row.crops.map(part => crop('before', part, size, say.before) + crop('after', part, size, say.after)).join('')}</div>
` : ''}${real(row, say, at)}</figure>`).join('\n')
  return `<!doctype html>
<html lang="${text(lang)}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${text(title)}</title>
<style>
  :root { color-scheme: light dark; --back: #f4f5f3; --ink: #1c2b2d; --soft: #5c6b6c; --line: #d3d8d5; --mark: #0a7264; }
  @media (prefers-color-scheme: dark) { :root { --back: #14191a; --ink: #e8eceb; --soft: #9aa8a8; --line: #2e3738; --mark: #4cc3b0; } }
  * { box-sizing: border-box; }
  body { margin: 0; background: var(--back); color: var(--ink); font: 15px/1.45 "Segoe UI", system-ui, sans-serif; }
  header, main { max-width: ${size.width + 32}px; margin: 0 auto; padding: 0 16px; }
  header { padding-top: 24px; }
  h1 { margin: 0 0 4px; font-size: 22px; }
  p { margin: 0 0 12px; color: var(--soft); }
  nav { position: sticky; top: 0; z-index: 2; display: flex; flex-wrap: wrap; gap: 6px 20px; padding: 8px 16px; background: var(--back); border-bottom: 1px solid var(--line); max-width: ${size.width + 32}px; margin: 0 auto; }
  fieldset { display: flex; flex-wrap: wrap; gap: 4px 10px; align-items: center; margin: 0; padding: 0; border: 0; }
  legend { float: left; padding: 0 6px 0 0; color: var(--soft); font-size: 13px; }
  label { cursor: pointer; }
  .shown { color: var(--soft); font-size: 13px; }
  nav input { margin: 0 4px 0 0; accent-color: var(--mark); vertical-align: -1px; }
  figure { margin: 22px 0 30px; }
  figure[hidden] { display: none; }
  figcaption { display: flex; flex-wrap: wrap; gap: 0 10px; align-items: baseline; margin-bottom: 6px; }
  figcaption span, figcaption small { color: var(--soft); font-size: 13px; }
  figcaption small { flex-basis: 100%; }
  .pair { --at: 50%; position: relative; aspect-ratio: ${size.width} / ${size.height}; overflow: hidden; border-radius: 6px; background: var(--line); }
  .pair img { position: absolute; inset: 0; width: 100%; height: 100%; display: block; }
  .pair .before { clip-path: inset(0 calc(100% - var(--at)) 0 0); }
  .edge { position: absolute; top: 0; bottom: 0; left: var(--at); width: 3px; margin-left: -1.5px; background: #fff; box-shadow: 0 0 4px #000a; pointer-events: none; }
  .edge::after { content: ""; position: absolute; top: 50%; left: 50%; width: 30px; height: 30px; margin: -15px; border-radius: 50%; background: #fff linear-gradient(90deg, transparent 11px, #1c2b2d 11px 13px, transparent 13px 17px, #1c2b2d 17px 19px, transparent 19px) center / 100% 12px no-repeat; box-shadow: 0 1px 6px #0009; }
  .pair i { position: absolute; bottom: 8px; padding: 2px 8px; border-radius: 4px; background: #000a; color: #fff; font: 600 12px/1.4 "Segoe UI", system-ui, sans-serif; pointer-events: none; }
  .left { left: 8px; } .right { right: 8px; }
  /* wider than the picture by half a thumb on either side, so that the curtain reaches both of its edges */
  .pair input { position: absolute; top: 0; left: -22px; width: calc(100% + 44px); height: 100%; margin: 0; opacity: 0; cursor: ew-resize; touch-action: pan-y; -webkit-appearance: none; appearance: none; }
  .pair input::-webkit-slider-thumb { -webkit-appearance: none; width: 44px; height: ${size.height}px; }
  .pair input::-moz-range-thumb { width: 44px; height: ${size.height}px; border: 0; }
  .crops { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; margin-top: 6px; }
  .crop { position: relative; overflow: hidden; border-radius: 6px; background: var(--line); }
  .crop img { position: absolute; max-width: none; }
  .crop i { position: absolute; bottom: 6px; padding: 1px 7px; border-radius: 4px; background: #000a; color: #fff; font: 600 11px/1.4 "Segoe UI", system-ui, sans-serif; }
  .real { margin-top: 10px; }
  .real h3 { margin: 0 0 6px; font-size: 14px; }
  .photos { display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); gap: 8px; }
  .photo img { display: block; width: 100%; max-height: 360px; object-fit: contain; background: var(--line); border-radius: 6px; }
  .photo small { color: var(--soft); font-size: 12px; } .photo a { color: var(--mark); }
  .real table { border-collapse: collapse; margin-top: 8px; font-size: 14px; }
  .real th, .real td { border-bottom: 1px solid var(--line); padding: 3px 14px 3px 0; text-align: left; vertical-align: top; }
  .real .likeness td { font-weight: 600; }
  .report { margin: 14px 0; }
  .report h2 { font-size: 18px; margin: 20px 0 6px; }
  .report table { border-collapse: collapse; width: 100%; margin: 6px 0 12px; font-size: 14px; }
  .report th, .report td { border-bottom: 1px solid var(--line); padding: 4px 8px; text-align: left; vertical-align: top; }
  .report td.n, .report th.n { text-align: right; font-variant-numeric: tabular-nums; }
  .report .wide { overflow-x: auto; }
  .section { margin: 34px 0 0; font-size: 19px; }
  .section[hidden] { display: none; }
  figcaption em, .report em { padding: 1px 8px; border-radius: 4px; background: var(--soft); color: #fff; font: 600 12px/1.5 "Segoe UI", system-ui, sans-serif; }
  em.better { background: #1c7a45; } em.worse { background: #b3341f; }
  .report a { color: var(--mark); }
  figure { scroll-margin-top: 112px; }
  @media (max-width: 700px) { nav { flex-wrap: nowrap; overflow-x: auto; } fieldset { flex-wrap: nowrap; flex: none; } label { white-space: nowrap; } figure { scroll-margin-top: 54px; } }
  .pair:has(input:focus-visible) { outline: 3px solid var(--mark); outline-offset: 2px; }
</style>
</head>
<body>
<header><h1>${text(title)}</h1>
<p>${text(say.hint)}</p>${head ? `
<section class="report">
${head}
</section>` : ''}</header>
<nav>${choice('look', looks, lookOf, looks.includes(first) ? first : 'all')}${choice('area', areas, areaOf)}${verdicts.length ? choice('verdict', verdicts, verdictOf) : ''}<span class="shown">${text(say.shown)}: <output></output></span></nav>
<main>
${figures}
</main>
<script>${photos.length ? `
  const photos = ${JSON.stringify(photos)}
  for (const img of document.querySelectorAll('.photo img')) img.src = photos[img.dataset.photo]` : ''}
  for (const part of document.querySelectorAll('.crop img')) part.src = part.closest('figure').querySelector(part.dataset.of === 'before' ? '.pair .before' : '.pair img').src
  for (const input of document.querySelectorAll('.pair input')) input.addEventListener('input', () => input.parentElement.style.setProperty('--at', input.value + '%'))
  const inputsOf = name => [...document.querySelectorAll('nav input[name=' + name + ']')]
  const choose = () => {
    const chosen = ['look', 'area', 'verdict'].map(name => [name, inputsOf(name).find(input => input.checked)?.value ?? 'all'])
    const figures = [...document.querySelectorAll('figure')]
    for (const figure of figures) figure.hidden = chosen.some(([name, value]) => value !== 'all' && figure.dataset[name] !== value && !(name === 'look' && 'always' in figure.dataset))
    for (const heading of document.querySelectorAll('.section')) {
      let next = heading.nextElementSibling
      while (next?.matches('figure') && next.hidden) next = next.nextElementSibling
      heading.hidden = !next?.matches('figure')
    }
    document.querySelector('.shown output').textContent = figures.filter(figure => !figure.hidden).length
  }
  document.querySelector('nav').addEventListener('change', choose)
  // a link of the report leads to its picture, also when the choice hides it
  const follow = () => {
    const figure = document.getElementById(decodeURIComponent(location.hash.slice(1)))
    if (!figure?.matches('figure')) return
    if (figure.hidden) for (const name of ['look', 'area', 'verdict']) for (const input of inputsOf(name)) input.checked = input.value === (name === 'look' ? figure.dataset.look : 'all')
    choose()
    figure.scrollIntoView()
  }
  addEventListener('hashchange', follow)
  document.addEventListener('click', event => { if (event.target.closest('a')?.hash === location.hash && location.hash) follow() })
  choose()
  follow()
</script>
</body>
</html>
`
}

const dataUrl = (bytes, type) => `data:${type};base64,${Buffer.from(bytes).toString('base64')}`

/** What `promise` gives, or an error when it takes longer than `ms`. */
export function within (promise, ms, what) {
  let timer
  return Promise.race([promise, new Promise((resolve, reject) => { timer = setTimeout(() => reject(new Error(`${what}: no answer in ${ms / 1000} s`)), ms) })]).finally(() => clearTimeout(timer))
}

/** The pictures of the real place of a view as data URLs, their files beside the list in `folder`: each once, by its
 * path in `known`. A file that is no picture or cannot be read is an error that names the place. */
export function photosOf (view, folder, known = new Map()) {
  return (view.photos ?? []).map(({ file, credit, link }) => {
    const path = resolve(folder, file ?? '')
    if (!known.has(path)) {
      const type = TYPES[extname(path).slice(1).toLowerCase()]
      let bytes = null
      try { bytes = type && readFileSync(path) } catch { /* told below */ }
      if (!bytes?.length) throw new Error(`${view.name}: the picture ${file} cannot be read (${path})`)
      known.set(path, dataUrl(bytes, type))
    }
    return { image: known.get(path), credit, link }
  })
}

/** A picture from a folder as a data URL. */
export function pictureIn (folder, name) {
  for (const [tail, type] of Object.entries(TYPES)) {
    const path = join(folder, `${name}.${tail}`)
    if (existsSync(path)) return dataUrl(readFileSync(path), type)
  }
  throw new Error(`${folder} holds no picture ${name}`)
}

async function main () {
  const args = parseArgs(process.argv.slice(2))
  const list = JSON.parse(readFileSync(args.list, 'utf8'))
  const jobs = plan(list.views, args)
  if (!jobs.length) throw new Error('no view to show')
  // before any view is shot, so that a missing picture ends the run at once
  const known = new Map()
  const photos = new Map(jobs.map(({ view }) => [view, photosOf(view, dirname(args.list), known)]))
  const isFolder = where => existsSync(where) && statSync(where).isDirectory()
  const rows = jobs.map(({ view, look }) => ({ name: view.name, label: view.label, area: view.area, look, kind: view.kind, note: view.notes?.[look] ?? view.note, crops: view.cropsOf?.[look] ?? view.crops, section: view.section, verdict: view.verdicts?.[look] ?? view.verdict, always: view.always, photos: photos.get(view), features: view.featuresOf?.[look] ?? view.features, likeness: view.likenesses?.[look] ?? view.likeness }))
  let failed = 0
  let browser = null
  // a browser that has stopped answering is ended from outside
  const drop = async () => {
    const left = browser
    browser = null
    if (left) await within(left.close(), 8000, 'the end of the browser').catch(() => killTree(left.pid))
  }
  const limit = args.timeout * 1000
  const shoot = async (job, page) => {
    browser ??= await startBrowser(findBrowser(args.browser), { gpu: 'high' })
    const tab = await openPage(browser.port)
    const errors = await preparePage(tab, { ...args.size, deviceScaleFactor: 1, mobile: false })
    const shot = await shootOnce(tab, addressOf(job, args.base, page), limit, { format: 'jpeg', quality: args.quality }, true)
    // no waiting for an answer: the page may be gone before it can give one
    tab.send('Page.close').catch(() => {})
    if (shot.state !== 'ready' || errors.length) throw Object.assign(new Error([shot.state, shot.viewer?.error, ...errors].filter(Boolean).join(' | ')), { shot })
    return shot
  }
  // one listener a browser started waits for the end of this program
  process.setMaxListeners(0)
  try {
    for (const side of ['before', 'after']) {
      if (isFolder(args[side])) {
        jobs.forEach((job, k) => { rows[k][side] = pictureIn(args[side], job.name) })
        continue
      }
      for (const [k, job] of jobs.entries()) {
        let shot = null
        let error = null
        for (let turn = 0; turn < args.tries && !(shot && !error); turn++) {
          try {
            shot = await within(shoot(job, args[side]), limit + 30000, `${side} ${job.name}`)
            error = null
          } catch (e) {
            error = e
            shot = e.shot ?? shot
            await drop()
          }
        }
        if (error) failed++
        rows[k][side] = shot ? dataUrl(shot.png, TYPES.jpg) : ''
        console.log(`${error ? 'FAIL' : 'ok  '} ${side} ${job.name}${error ? ' ' + error.message : ''}`)
      }
    }
  } finally {
    await drop()
  }
  mkdirSync(dirname(resolve(args.out)), { recursive: true })
  const head = list.head ? readFileSync(resolve(dirname(args.list), list.head), 'utf8') : ''
  const page = pageOf({ title: args.title ?? list.title ?? 'Before and after', rows, size: args.size, lang: list.lang, words: list.words, head, first: list.first })
  writeFileSync(args.out, page)
  console.log(`${rows.length} pairs, ${failed} pictures failed, ${(page.length / 1e6).toFixed(1)} MB; written to ${resolve(args.out)}`)
  process.exitCode = failed ? 1 : 0
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(error => {
    console.error(`compare: error: ${error.message}`)
    process.exitCode = 1
  })
}
