// Tests of viewer/folders.js: node --test "viewer/**/*.test.mjs"
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { BUILT_IN_DIR, BUILT_IN_TILES, FolderError, defaultFolder, detailTiles, entryLink, folderLink, folderOf, listAddress, mapAddress, parentLink, readListing, sizeText } from './folders.js'
import './tools/words.mjs'

// The page a static file server writes for a folder without an index.html, in the form of
// Python 3.14's http.server, a common one: one <li><a> per entry, the link URL-quoted, a
// folder's name with a trailing '/', the shown name HTML-escaped.
function listingPage (path, names) {
  const escape = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  const quote = s => encodeURIComponent(s).replace(/%2F/g, '/')
  const items = names.map(name => `<li><a href="${quote(name)}">${escape(name)}</a></li>`)
  return [
    '<!DOCTYPE HTML>', '<html lang="en">', '<head>', '<meta charset="utf-8">',
    '<style type="text/css">\n:root {\ncolor-scheme: light dark;\n}\n</style>',
    `<title>Directory listing for ${path}</title>\n</head>`,
    `<body>\n<h1>Directory listing for ${path}</h1>`, '<hr>\n<ul>', ...items, '</ul>\n<hr>\n</body>\n</html>\n'
  ].join('\n')
}

const PAGE = 'http://127.0.0.1:8000/viewer/index.html'

test('other files left out', () => {
  const listing = readListing(listingPage('/data/baked/', ['.cache/', 'tokyo.NOTICE.txt', 'tokyo.city.parquet', 'tokyo.report.json', 'tokyo.terrain.parquet']))
  assert.deepEqual(listing, { folders: [], maps: [{ name: 'tokyo', file: 'tokyo.city.parquet', terrain: true }], glbs: [], hasSet: false, hasTerrainTiles: true })
})

test('one map with terrain', () => {
  const listing = readListing(listingPage('/x/', ['boston.city.parquet', 'boston.terrain.parquet', 'london.city.parquet']))
  assert.deepEqual(listing.maps.map(m => [m.name, m.terrain]), [['boston', true], ['london', false]])
})

test('folders and maps sorted by name without regard to case', () => {
  const listing = readListing(listingPage('/x/', ['tokyo.city.parquet', 'Osaka.city.parquet', 'bangkok.city.parquet', 'raw/', 'Baked/']))
  assert.deepEqual(listing.folders, ['Baked', 'raw'])
  assert.deepEqual(listing.maps.map(m => m.name), ['bangkok', 'Osaka', 'tokyo'])
})

test('a name with a space', () => {
  const listing = readListing(listingPage('/x/', ['new town.city.parquet', 'old maps/']))
  assert.deepEqual(listing.maps[0], { name: 'new town', file: 'new town.city.parquet', terrain: false })
  assert.deepEqual(listing.folders, ['old maps'])
  assert.equal(entryLink('../data/baked/', 'new town.city.parquet'), '../data/baked/new%20town.city.parquet')
  assert.equal(entryLink('../data/', 'old maps/'), '../data/old%20maps/')
})

test('links that are not entries of the folder are dropped', () => {
  const html = [
    '<a href="https://example.org/x.city.parquet">x</a>',
    '<a href="//example.org/y.city.parquet">y</a>',
    '<a href="?C=N;O=D">Name</a>',
    '<a href="#top">top</a>',
    '<a href="../">Parent Directory</a>',
    '<a href="./">here</a>',
    '<a href="/data/z.city.parquet">z</a>',
    '<a href="sub/inner.city.parquet">inner</a>',
    '<a href="mailto:someone">mail</a>',
    '<link href="style.city.parquet">',
    '<abbr href="abbr.city.parquet">'
  ].join('\n')
  assert.deepEqual(readListing(html), { folders: [], maps: [], glbs: [], hasSet: false, hasTerrainTiles: false })
})

test('single-quoted, escaped and repeated links', () => {
  const html = [
    "<a class='icon' href='kobe.city.parquet'><img alt=''></a> <a href='kobe.city.parquet'>kobe</a>",
    '<a href="a&amp;b.city.parquet">a&amp;b</a>',
    '<A HREF="Upper.city.parquet">Upper</A>'
  ].join('\n')
  assert.deepEqual(readListing(html).maps.map(m => m.name), ['a&b', 'kobe', 'Upper'])
})

test('size of a map', () => {
  assert.equal(sizeText(5651036), '5.4 MiB')
  assert.equal(sizeText(0), '0.0 MiB')
})

test('links keep the folder link\'s form', () => {
  assert.equal(entryLink('../data/baked/', 'tokyo.city.parquet'), '../data/baked/tokyo.city.parquet')
  assert.equal(entryLink('../data/baked', 'tokyo.city.parquet'), '../data/baked/tokyo.city.parquet')
  assert.equal(entryLink('/data/', 'baked/'), '/data/baked/')
  assert.equal(entryLink('https://maps.example.org/baked/', 'boston.city.parquet'), 'https://maps.example.org/baked/boston.city.parquet')
})

test('up from a folder', () => {
  assert.equal(parentLink('../data/baked/'), '../data/')
  assert.equal(parentLink('../data/'), '../')
  assert.equal(parentLink('../'), '../../')
  assert.equal(parentLink('./'), '../')
  assert.equal(parentLink('data/'), './')
  assert.equal(parentLink('/data/baked/'), '/data/')
  assert.equal(parentLink('/data/'), '/')
  assert.equal(parentLink('/'), null)
  assert.equal(parentLink('https://maps.example.org/baked/'), 'https://maps.example.org/')
  assert.equal(parentLink('https://maps.example.org/'), null)
  assert.equal(parentLink('https://maps.example.org'), null)
})

test('no up link where the parent resolves to the same folder', () => {
  assert.equal(parentLink('../data/', PAGE), '../')
  assert.equal(parentLink('../', PAGE), null)
  assert.equal(parentLink('../../', PAGE), null)
  assert.equal(parentLink('./', PAGE), '../')
})

test('the folder of a file link', () => {
  assert.equal(folderOf('tokyo.city.parquet'), './')
  assert.equal(folderOf('../data/baked/tokyo.city.parquet'), '../data/baked/')
  assert.equal(folderOf('/data/baked/tokyo.city.parquet'), '/data/baked/')
  assert.equal(folderOf('https://maps.example.org/baked/boston.city.parquet'), 'https://maps.example.org/baked/')
  assert.equal(folderOf('https://maps.example.org/baked/boston.city.parquet?v=2'), 'https://maps.example.org/baked/')
})

test('addresses of a folder and of a map', () => {
  assert.equal(listAddress('../data/baked/'), '?dir=../data/baked/')
  assert.equal(mapAddress('../data/baked/tokyo.city.parquet'), '?file=../data/baked/tokyo.city.parquet')
  assert.equal(mapAddress('../data/baked/boston.city.parquet', true), '?file=../data/baked/boston.city.parquet&terrain=1')
  assert.equal(listAddress('https://maps.example.org/baked/'), '?dir=https://maps.example.org/baked/')
  // read back as the page reads its address
  const odd = '../data/a&b c+d%25.city.parquet'
  assert.equal(new URLSearchParams(mapAddress(odd, true)).get('file'), odd)
  assert.equal(new URLSearchParams(listAddress('../x?y#z/')).get('dir'), '../x?y#z/')
})

test('folder links get their trailing slash', () => {
  assert.equal(folderLink(' ../data '), '../data/')
  assert.equal(folderLink('https://maps.example.org/baked/'), 'https://maps.example.org/baked/')
  assert.throws(() => folderLink('  '), FolderError)
})

test('default folder from the settings file', () => {
  assert.equal(BUILT_IN_DIR, '../data/baked/')
  assert.equal(defaultFolder(null), '../data/baked/')
  assert.equal(defaultFolder('{}'), '../data/baked/')
  assert.equal(defaultFolder('{"default_dir": "../data/baked/"}'), '../data/baked/')
  assert.equal(defaultFolder('{"default_dir": "https://maps.example.org/baked"}'), 'https://maps.example.org/baked/')
})

test('a broken settings file is an error naming it', () => {
  for (const text of ['not json', '[1]', 'null', '"../data/"']) {
    assert.throws(() => defaultFolder(text), e => e instanceof FolderError && e.message.includes('viewer/settings.json'), text)
  }
  for (const text of ['{"default_dir": 5}', '{"default_dir": "  "}', '{"default_dir": null}']) {
    assert.throws(() => defaultFolder(text), e => e instanceof FolderError && e.message.includes('viewer/settings.json') && e.message.includes('default_dir'), text)
  }
})

test('Set beside its joined file', async () => {
  const { listEntries } = await import('./folders.js')
  const listing = readListing(listingPage('/x/', ['tokyo.city.parquet', 'tokyo/', 'grid/', 'tokyo.report.json']))
  const entries = listEntries(listing, new Map([['tokyo', { terrain: false }]]))
  assert.deepEqual(entries.folders, ['grid'])
  assert.deepEqual(entries.maps.map(m => [m.name, m.kind]), [['tokyo', 'file'], ['tokyo', 'set']])
  assert.equal(entries.maps[1].file, 'tokyo/set.json')
})

test("Tokyo's set listed", async () => {
  const { setFileLink } = await import('./folders.js')
  assert.ok(readListing(listingPage('/x/tokyo/', ['set.json', 'NOTICE.txt', 'tiles/'])).hasSet)
  assert.ok(!readListing(listingPage('/x/tokyo/', ['NOTICE.txt', 'tiles/'])).hasSet)
  const file = setFileLink('../data/baked/', { name: 'tokyo', strip: null })
  assert.equal(file, '../data/baked/tokyo/set.json')
  assert.equal(mapAddress(file), '?file=../data/baked/tokyo/set.json')
})

test('Strips listed', async () => {
  const { listEntries, stripFolders, setFileLink } = await import('./folders.js')
  const listing = readListing(listingPage('/x/grid/', ['139/', '140/', 'other/', '-3/', 'set.json', 'NOTICE.txt']))
  assert.ok(listing.hasSet)
  assert.deepEqual(stripFolders(listing), ['-3', '139', '140'])
  const entries = listEntries(listing, new Map(stripFolders(listing).map(name => [name, { strip: true, terrain: name === '140' }])))
  assert.deepEqual(entries.folders, ['other'])
  assert.deepEqual(entries.maps.map(m => [m.name, m.kind, m.strip, m.terrain]), [['-3', 'set', '-3', false], ['139', 'set', '139', false], ['140', 'set', '140', true]])
  // every strip is opened through the grid's one set.json
  const row = entries.maps[1]
  assert.equal(setFileLink('/data/baked/grid/', row), '/data/baked/grid/set.json')
  assert.equal(mapAddress(setFileLink('/data/baked/grid/', row), false, row.strip), '?file=/data/baked/grid/set.json&strip=139')
  assert.equal(mapAddress('/data/baked/grid/set.json', true, '140'), '?file=/data/baked/grid/set.json&strip=140&terrain=1')
})

test('Back from a tile set', async () => {
  const { backFolder } = await import('./folders.js')
  assert.equal(backFolder('../data/baked/tokyo/set.json'), '../data/baked/')
  assert.equal(listAddress(backFolder('../data/baked/tokyo/set.json')), '?dir=../data/baked/')
  assert.equal(backFolder('../data/baked/tokyo.city.parquet'), '../data/baked/')
  // from a strip: the grid's folder, which lists it
  assert.equal(backFolder('/data/baked/grid/set.json', '139'), '/data/baked/grid/')
})

test('Set with terrain listed', async () => {
  const { listEntries, mapAddress } = await import('./folders.js')
  const listing = readListing(listingPage('/x/', ['kamikochi/', 'osaka/']))
  const entries = listEntries(listing, new Map([
    ['kamikochi', { terrain: true }],
    ['osaka', { terrain: false }]
  ]))
  assert.deepEqual(entries.maps.map(m => [m.name, m.terrain]), [['kamikochi', true], ['osaka', false]])
  assert.equal(mapAddress('kamikochi/set.json', true), '?file=kamikochi/set.json&terrain=1')
})

test('a folder holding some terrain tile is told so', () => {
  assert.ok(readListing(listingPage('/x/grid/139/', ['0_0.city.parquet', '0_0.terrain.parquet'])).hasTerrainTiles)
  assert.ok(!readListing(listingPage('/x/grid/139/', ['0_0.city.parquet'])).hasTerrainTiles)
})

test('one card per area, its tile set with it', async () => {
  const { areaCards, listEntries, titleOf } = await import('./folders.js')
  const listing = readListing(listingPage('/x/', ['tokyo.city.parquet', 'tokyo.terrain.parquet', 'tokyo/', 'old-town/', '139/', 'boston.city.parquet']))
  const { maps } = listEntries(listing, new Map([['tokyo', { terrain: true }], ['old-town', { terrain: false }], ['139', { strip: true, terrain: true }]]))
  const cards = areaCards(maps)
  assert.deepEqual(cards.map(c => [titleOf(c), c.kind, c.terrain, c.tiles?.file ?? null]), [
    ['Strip 139', 'set', true, null], ['Boston', 'file', false, null], ['Old town', 'set', false, null], ['Tokyo', 'file', true, 'tokyo/set.json']
  ])
})

test('the address of a map in a look', () => {
  assert.equal(mapAddress('/b/tokyo.city.parquet', true, null, 'natural'), '?file=/b/tokyo.city.parquet&terrain=1&style=natural')
  assert.equal(mapAddress('/b/set.json', false, '139', null), '?file=/b/set.json&strip=139')
})

test('a GLB goes with the card of its city file, or has one of its own', async () => {
  const { areaCards, listEntries } = await import('./folders.js')
  const listing = readListing(listingPage('/x/', ['tokyo.city.parquet', 'tokyo.glb', 'tokyo.glb.NOTICE.txt', 'tokyo-flat.glb', 'tokyo/', '.glb']))
  assert.deepEqual(listing.glbs, [{ name: 'tokyo', file: 'tokyo.glb' }, { name: 'tokyo-flat', file: 'tokyo-flat.glb' }])
  const { maps } = listEntries(listing, new Map([['tokyo', { terrain: false }]]))
  assert.deepEqual(maps.map(m => [m.name, m.kind]), [['tokyo', 'file'], ['tokyo', 'set'], ['tokyo', 'glb'], ['tokyo-flat', 'glb']])
  const [tokyo, flat, ...more] = areaCards(maps)
  assert.deepEqual([tokyo.kind, tokyo.tiles.file, tokyo.glb.file, flat.kind, flat.file, more.length], ['file', 'tokyo/set.json', 'tokyo.glb', 'glb', 'tokyo-flat.glb', 0])
})

test('the service of the detailed tiles from the settings: named, left out, turned off, wrong', () => {
  const shipped = readFileSync(new URL('./settings.json', import.meta.url), 'utf8')
  assert.equal(detailTiles(shipped), BUILT_IN_TILES)
  assert.equal(defaultFolder(shipped), BUILT_IN_DIR)
  for (const text of [null, '{}', '{"default_dir": "x"}']) assert.equal(detailTiles(text), BUILT_IN_TILES)
  assert.equal(detailTiles('{"detail_tiles": ""}'), '')
  assert.equal(detailTiles('{"detail_tiles": "http://localhost:9000/tiles.json"}'), 'http://localhost:9000/tiles.json')
  for (const value of ['5', 'null', 'false', '" "', '"tiles"', '"/tiles.json"', '"ftp://a.example/t"', '"https://"', '["https://a.example"]']) {
    assert.throws(() => detailTiles(`{"detail_tiles": ${value}}`), e => e instanceof FolderError && e.message.includes('viewer/settings.json') && e.message.includes('detail_tiles'), value)
  }
})
