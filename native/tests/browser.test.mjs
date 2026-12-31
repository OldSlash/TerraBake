// The browser build (docs/browser-bake.md) against the native program: the same commands over
// the same synthetic release and elevation tiles, the module in the host of browser-host.mjs.
// The module with threads takes the same way and is compared at every number of workers.
// Without the built modules the tests pass with a note, as those without real data do.
import assert from 'node:assert/strict'
import { execFile, execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join, relative, resolve } from 'node:path'
import test, { after, before } from 'node:test'
import { promisify } from 'node:util'
import { crc32, deflateSync } from 'node:zlib'
import { compressors } from '../../viewer/reader.js'
import { parquetMetadata, parquetReadObjects } from '../../viewer/vendor/hyparquet/src/index.js'
import { Files, run } from './browser-host.mjs'

const exe = resolve(process.env.TERRABAKE_EXE ?? 'target/release/terrabake.exe')
const dev = resolve(process.env.TERRABAKE_DEV ?? 'target/release/terrabake-dev.exe')
const built = resolve(process.env.TERRABAKE_WASM ?? 'dist/browser/terrabake.wasm')
const builtThreads = resolve(process.env.TERRABAKE_WASM_THREADS ?? 'dist/browser/terrabake-threads.wasm')
const RELEASE = '2099-01-01.0'
const SETTINGS = ['bake.toml', 'terrain.toml', 'fetch.toml']
const exec = promisify(execFile)
const slashes = path => path.replaceAll('\\', '/')

/** The bytes of an elevation tile of GSI: a slope over its pixels, as an RGB picture. */
function elevation (z, x, y) {
  const rows = Buffer.alloc(256 * (1 + 3 * 256))
  for (let j = 0; j < 256; j++) {
    for (let i = 0; i < 256; i++) {
      // in steps of 1 cm, the same along the border of two tiles
      const h = Math.round(1000 + ((x % 64) * 256 + i + 2 * ((y % 64) * 256 + j)) * 2 ** (15 - z) / 8)
      rows.writeUIntBE(h, j * 769 + 1 + 3 * i, 3)
    }
  }
  const chunk = (name, data) => {
    const body = Buffer.concat([Buffer.from(name, 'latin1'), data])
    const [length, crc] = [Buffer.alloc(4), Buffer.alloc(4)]
    length.writeUInt32BE(data.length)
    crc.writeUInt32BE(crc32(body))
    return Buffer.concat([length, body, crc])
  }
  const head = Buffer.alloc(13)
  head.writeUInt32BE(256, 0)
  head.writeUInt32BE(256, 4)
  head.set([8, 2], 8)
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', head), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))])
}

/** The synthetic bucket, its catalogue and the elevation tiles, as one server answers them. */
function answer ({ url, range }) {
  const { pathname, searchParams } = new URL(url)
  const ok = (body, status = 200, headers = {}) => ({ status, headers, body: Buffer.from(body) })
  if (pathname === '/') {
    const prefix = searchParams.get('prefix')
    const files = readdirSync(join(fixture, prefix)).map(f => join(fixture, prefix, f))
    const items = files.map(f => `<Contents><Key>${slashes(relative(fixture, f))}</Key>` +
      `<Size>${readFileSync(f).length}</Size><ETag>"one"</ETag></Contents>`)
    return ok(`<ListBucketResult>${items.join('')}</ListBucketResult>`)
  }
  if (pathname === '/catalog.json') return ok(JSON.stringify({ latest: RELEASE }))
  const tile = pathname.match(/^\/xyz\/(\w+)\/(\d+)\/(\d+)\/(\d+)\.png$/)
  if (tile) {
    const [z, x, y] = tile.slice(2).map(Number)
    // the finer level covers a part of the area only
    return tile[1] === 'dem5a_png' && x % 2 ? ok('', 404) : ok(elevation(z, x, y))
  }
  const file = join(fixture, pathname)
  if (!pathname.endsWith('.parquet') || !existsSync(file)) return ok('', 404)
  const [, from, to] = range.match(/^bytes=(\d+)-(\d+)$/)
  return ok(readFileSync(file).subarray(+from, +to + 1), 206, { etag: '"one"' })
}

let fixture, module, threads, server, base
before(async () => {
  if (!existsSync(built) || !existsSync(builtThreads)) return
  fixture = mkdtempSync(join(tmpdir(), 'terrabake-browser-'))
  execFileSync(dev, ['fixture-demo', fixture], { windowsHide: true })
  module = await WebAssembly.compile(readFileSync(built))
  threads = await WebAssembly.compile(readFileSync(builtThreads))
  server = createServer((request, response) => {
    const { status, headers, body } = answer({ url: base + request.url, range: request.headers.range ?? '' })
    response.writeHead(status, headers).end(body)
  })
  await new Promise(done => server.listen(0, '127.0.0.1', done))
  base = `http://127.0.0.1:${server.address().port}`
})
after(async () => {
  if (!module) return
  await new Promise(done => server.close(done))
  rmSync(fixture, { recursive: true, force: true, maxRetries: 5 })
})

/** A test of the modules, or a note where one is not built. */
const browser = (name, body) => test(name, async t => {
  if (!module) return t.diagnostic(`no module at ${built} or ${builtThreads}: build both with tools/build-browser.ps1`)
  await body(t)
})

/** The settings files of the repository, changed, by name. */
function settings (changes = {}) {
  const texts = Object.fromEntries(SETTINGS.map(name => [name, readFileSync(name, 'utf8')]))
  texts['terrain.toml'] = texts['terrain.toml']
    .replace('https://cyberjapandata.gsi.go.jp/', `${base}/`)
    .replace(/levels = \[[^\]]*\]/, `levels = [
      { layer = "dem5a_png", zoom = 15, source = "gsi-dem5a" },
      { layer = "dem_png", zoom = 14, source = "gsi-dem10b" },
    ]`)
  for (const [name, change] of Object.entries(changes)) texts[name] = change(texts[name])
  return texts
}
/** The files the module starts with: the area and the settings. */
function prepared (texts) {
  const files = new Files()
  for (const [name, text] of Object.entries(texts)) files.put(name, Buffer.from(text))
  files.put('areas/demo.toml', readFileSync(join(fixture, 'areas/demo.toml')))
  return files
}
const place = () => ['--source', `${base}/point`, '--catalog', `${base}/catalog.json`]

/** The rows of a raw file, in the columns the module keeps. */
async function rows (bytes, columns) {
  const file = Uint8Array.from(bytes).buffer
  return parquetReadObjects({ file, columns, compressors })
}
/** The columns of a Parquet file. */
function columns (bytes) {
  const { schema } = parquetMetadata(Uint8Array.from(bytes).buffer)
  const names = []
  for (let i = 1; i < schema.length;) {
    names.push(schema[i].name)
    for (let left = 1; left > 0; i++) left += (schema[i].num_children ?? 0) - 1
  }
  return names
}
/** A manifest without what differs from run to run and between the two writers of raw files. */
function manifest (bytes) {
  const m = JSON.parse(Buffer.from(bytes))
  for (const k of ['fetched_at', 'run', 'duckdb']) delete m[k]
  if (!Array.isArray(m.types)) {
    for (const t of Object.values(m.types ?? {})) for (const k of ['sha256', 'file_bytes', 'run_seconds']) delete t[k]
  }
  return m
}

/**
 * The five commands by both programs with the same settings; every file either leaves is one of
 * the other's: the same bytes, or for a raw file the same rows, for a manifest the same entries.
 */
async function wholeWay (t, texts, module) {
  const dir = mkdtempSync('target/browser-')
  t.after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5 }))
  const files = prepared(texts)
  for (const [name, text] of Object.entries(texts)) writeFileSync(join(dir, name), text)
  const steps = [
    ['fetch', 'demo', ...place(), '--size-only', '--bake-settings', 'bake.toml'],
    ['fetch', 'demo', ...place(), '--bake-settings', 'bake.toml'],
    ['fetch-terrain', 'demo', '--bake-settings', 'bake.toml'],
    ['bake', 'demo', '--ids'],
    ['bake-terrain', 'demo'],
    ['join', 'demo', '--ids']
  ]
  const clock = { ms: Date.now() }
  for (const step of steps) {
    const own = await exec(exe, [...step, '--areas-dir', join(fixture, 'areas')], { windowsHide: true, cwd: dir })
    const found = await run(module, files, step, { answer, clock })
    assert.equal(found.code, 0, `${step[0]}: ${found.err}`)
    // only a bake shares its work
    assert.equal(found.threads, module === threads && step[0].startsWith('bake') ? 4 : 0, step[0])
    assert.ok(found.requests.every(r => r.url.startsWith(`${base}/`)), step[0])
    if (step.includes('--size-only')) {
      assert.deepEqual(JSON.parse(found.out), JSON.parse(own.stdout))
      assert.ok(!files.find('data/raw'))
    }
    if (step[0].startsWith('bake')) {
      const total = step[0] === 'bake' ? 1 : 4
      assert.deepEqual(found.progress, Array.from({ length: total }, (_, i) => [i + 1, total]))
    }
  }
  const native = readdirSync(join(dir, 'data'), { recursive: true, withFileTypes: true })
    .filter(e => e.isFile())
    .map(e => slashes(relative(dir, join(e.parentPath, e.name)))).sort()
  assert.deepEqual(files.list('data'), native)
  const seen = { bytes: 0, rows: 0, manifests: 0, reports: 0 }
  for (const path of native) {
    const [one, other] = [readFileSync(join(dir, path)), Buffer.from(files.read(path))]
    if (path.endsWith('report.json')) {
      seen.reports++
    } else if (path.endsWith('manifest.json')) {
      assert.deepEqual(manifest(other), manifest(one), path)
      seen.manifests++
    } else if (path.startsWith('data/raw/') && path.endsWith('.parquet')) {
      const kept = columns(other)
      assert.ok(kept.includes('id') && kept.includes('geometry_wkb'), `${path}: ${kept}`)
      const [a, b] = [await rows(one, kept), await rows(other, kept)]
      assert.deepEqual(b.map(r => r.id), a.map(r => r.id), path)
      const said = r => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, k.endsWith('_json') && v ? JSON.parse(v) : v]))
      assert.deepEqual(b.map(said), a.map(said), path)
      seen.rows += a.length
    } else {
      assert.ok(one.equals(other), `${path} differs`)
      seen.bytes++
    }
  }
  t.diagnostic(`the same: ${JSON.stringify(seen)}`)
  return { files, seen }
}

browser('the whole way of an area with the shipped settings', async t => {
  for (const one of [module, threads]) {
    const { files, seen } = await wholeWay(t, settings(), one)
    assert.ok(files.find('data/baked/demo.city.parquet') && files.find('data/baked/demo.terrain.parquet'))
    assert.ok(seen.bytes > 20 && seen.rows > 20 && seen.manifests === 2, JSON.stringify(seen))
  }
})

browser('the whole way with every field of [extras] on', async t => {
  const on = text => text.replace(/(\[extras\][\s\S]*)/, part => part.replace(/= false/g, '= true'))
  for (const one of [module, threads]) {
    const { files } = await wholeWay(t, settings({ 'bake.toml': on }), one)
    const companions = files.list('data/baked/demo/tiles').filter(f => f.endsWith('.extras.parquet'))
    assert.equal(companions.length, 4)
    assert.ok(files.find(`data/raw/demo/${RELEASE}/place.parquet`))
  }
})

/** The files the module with threads bakes from, in chunks of one tile. */
async function fetched () {
  const files = prepared(settings({ 'bake.toml': text => text.replace(/^chunk = .*$/m, 'chunk = 1') }))
  for (const step of [['fetch', 'demo', ...place()], ['fetch-terrain', 'demo', '--bake-settings', 'bake.toml']]) {
    const found = await run(threads, files, step, { answer })
    assert.equal(found.code, 0, found.err)
  }
  return files
}

browser('one to four threads bake the same files, and more than four are not started', async () => {
  const files = await fetched()
  let first
  for (const [workers, started] of [[1, 0], [2, 2], [3, 3], [4, 4], [8, 4]]) {
    for (const step of [['bake', 'demo', '--ids'], ['bake-terrain', 'demo']]) {
      const found = await run(threads, files, [...step, '--workers', String(workers)], { helpers: 5 })
      assert.equal(found.code, 0, found.err)
      assert.equal(found.threads, started)
      // told by the one thread that has the page's functions, in order
      assert.deepEqual(found.progress, [[1, 4], [2, 4], [3, 4], [4, 4]])
    }
    const baked = files.list('data/baked').filter(f => !f.endsWith('report.json'))
      .map(f => [f, Buffer.from(files.read(f)).toString('base64')])
    assert.ok(baked.length > 12, `${baked.length} files`)
    first ??= baked
    assert.deepEqual(baked, first, `${workers} workers`)
  }
})

browser('a bake ends when the page has too few threads for it, and leaves the map as it was', async () => {
  const files = await fetched()
  const found = await run(threads, files, ['bake', 'demo', '--workers', '3'], { helpers: 2 })
  assert.equal(found.code, 1)
  assert.match(found.err, /the page did not start 3 threads/)
  assert.ok(!files.find('data/baked/demo'))
  // one worker asks for none
  const alone = await run(threads, files, ['bake', 'demo', '--workers', '1'], { helpers: 0 })
  assert.equal(alone.code, 0, alone.err)
})

browser('an error on a helper ends the bake with its message', async () => {
  // a grid counts from the equator, too far away for coordinates in millimetres
  const far = text => text.replace(/^mode = "point"/m, 'mode = "grid"').replace(/^unit_m = 0\.1/m, 'unit_m = 0.001')
  const files = prepared(settings({ 'bake.toml': far }))
  files.put('areas/demo.toml', Buffer.from('name = "demo"\ntiles = [[139, 22, 3950]]\n'))
  const steps = [['fetch', 'demo', ...place(), '--bake-settings', 'bake.toml'], ['bake', 'demo', '--workers', '4']]
  const [fetched, baked] = [await run(threads, files, steps[0], { answer }), await run(threads, files, steps[1])]
  assert.equal(fetched.code, 0, fetched.err)
  assert.equal(baked.code, 1)
  assert.equal(baked.threads, 4)
  assert.match(baked.err, /demo: chunk of the tiles .*: coordinates must lie within/)
})

browser('a lost answer is asked for again and named in the manifest', async () => {
  const files = prepared(settings())
  let lost
  const once = asked => {
    if (asked.range && !lost && asked.url.includes('type=segment')) {
      lost = asked
      return null
    }
    return answer(asked)
  }
  const found = await run(module, files, ['fetch', 'demo', ...place()], { answer: once })
  assert.equal(found.code, 0, found.err)
  assert.equal(found.requests.filter(r => r.url === lost.url && r.range === lost.range).length, 2)
  const { retries } = JSON.parse(Buffer.from(files.read(`data/raw/demo/${RELEASE}/manifest.json`))).run
  assert.equal(retries.length, 1)
  assert.equal(retries[0].type, 'Parquet footer')
  assert.match(retries[0].error, /no answer/)
})

browser('a page without network: the command ends and names what it could not fetch', async () => {
  const files = prepared(settings())
  const clock = { ms: 0 }
  const found = await run(module, files, ['fetch', 'demo', ...place()], { answer: () => null, clock })
  assert.equal(found.code, 1)
  assert.match(found.err, /catalog: no answer for url \(http.*catalog\.json\)/)
  // asked four times, with the pauses of fetch.toml between
  assert.equal(found.requests.length, 4)
  assert.ok(clock.ms >= 130_000)
  assert.ok(!files.find('data/raw'))
  const later = await run(module, files, ['fetch', 'demo', '--release', RELEASE, ...place()])
  assert.equal(later.code, 1)
  assert.match(later.err, /fetch building: S3 list: no answer/)
  assert.ok(!files.find(`data/raw/demo/${RELEASE}`))
})

browser('a command ended in its middle is continued by the next one', async () => {
  const files = prepared(settings())
  const ended = new Error('the page ended the worker')
  const until = asked => {
    if (asked.url.includes('type%3Dland%2F')) throw ended
    return answer(asked)
  }
  await assert.rejects(run(module, files, ['fetch', 'demo', ...place()], { answer: until }), ended)
  assert.ok(files.find(`data/raw/demo/.${RELEASE}.partial/.fetch/water.json`))
  const found = await run(module, files, ['fetch', 'demo', ...place()], { answer })
  assert.equal(found.code, 0, found.err)
  const { taken_over: kept } = JSON.parse(Buffer.from(files.read(`data/raw/demo/${RELEASE}/manifest.json`))).run
  assert.deepEqual(kept, ['building', 'segment', 'water'])
  assert.deepEqual(files.list('data/raw').filter(f => f.includes('/.')), [])
})

browser('the commands left out say so', async () => {
  for (const args of [['serve'], ['inspect', 'demo'], ['stats', 'bake.toml'], ['world', 'plan', 'x'],
    ['publish', 'a', 'b', '--area', 'demo'], ['fetch-basemap']]) {
    const found = await run(module, prepared(settings()), args)
    assert.equal(found.code, 1, args[0])
    assert.equal(found.err, `terrabake: ${args[0]} is not in the browser build\n`)
  }
  const refused = await run(module, prepared(settings()), ['bake', '--size-only'])
  assert.equal(refused.code, 2)
  assert.match(refused.err, /bake does not take --size-only/)
})

browser('the progress of an area of four chunks', async () => {
  const files = prepared(settings({ 'bake.toml': text => text.replace(/^chunk = .*$/m, 'chunk = 1') }))
  const fetched = await run(module, files, ['fetch', 'demo', ...place()], { answer })
  assert.equal(fetched.code, 0, fetched.err)
  assert.deepEqual(fetched.progress, [])
  const baked = await run(module, files, ['bake', 'demo'])
  assert.equal(baked.code, 0, baked.err)
  assert.deepEqual(baked.progress, [[1, 4], [2, 4], [3, 4], [4, 4]])
})

browser('the functions the modules take are those the document lists', () => {
  const text = readFileSync('docs/browser-bake.md', 'utf8')
  const listed = heading => {
    const section = text.match(new RegExp(`^## ${heading}$([\\s\\S]*?)^## `, 'm'))[1]
    return [...section.matchAll(/^\| `([\w-]+)[(`]/gm)].map(m => m[1])
  }
  const [both, more] = [listed('What the page gives'), listed('Several threads')]
  for (const [one, names, from] of [
    [module, both, ['terrabake', 'wasi_snapshot_preview1']],
    [threads, [...both, ...more], ['env', 'terrabake', 'wasi', 'wasi_snapshot_preview1']]
  ]) {
    const taken = WebAssembly.Module.imports(one)
    assert.deepEqual([...new Set(taken.map(i => i.module))].sort(), from)
    assert.deepEqual(taken.map(i => i.name).filter(name => !names.includes(name)), [], 'not in the document')
    assert.deepEqual(names.filter(name => !taken.some(i => i.name === name)), [], 'in the document alone')
  }
})
