// Tests of viewer/tile-service.js against a made-up service: node --test "viewer/**/*.test.mjs"
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { makeView, toMercator, viewWidthMetres } from './basemap.js'
import { REST_MS, TileService } from './tile-service.js'
import { keyOf } from './map-tiles.js'

const LINK = 'https://tiles.example.org/planet'
const across = (km, at = [139.7528, 35.6852]) => {
  const view = makeView(...toMercator(...at), 1, 1155, 945)
  return { ...view, scale: viewWidthMetres(view) / (km * 1000) }
}
const settle = async () => { for (let k = 0; k < 20; k++) await new Promise(resolve => setImmediate(resolve)) }

// `answer(key)`: bytes, a status, 'offline', or a promise of one of them
function made (link = LINK, answer = () => 9) {
  const world = { edition: 'one', offline: false, answer, now: 1000, links: [], read: [], dropped: [], changes: 0, last: 14 }
  const reply = async (url, { signal, credentials }) => {
    assert.equal(credentials, 'omit')
    world.links.push(url)
    if (world.offline) throw new TypeError('Failed to fetch')
    if (url === LINK) return Response.json({ tiles: [`https://tiles.example.org/${world.edition}/{z}/{x}/{y}.pbf`], maxzoom: world.last, attribution: '&copy; Someone' })
    const [, edition, key] = /org\/(\w+)\/(.*)\.pbf$/.exec(url)
    const given = edition === world.edition ? world.answer(key) : 0
    const got = given instanceof Promise ? await Promise.race([given, new Promise((resolve, reject) => signal.addEventListener('abort', () => reject(signal.reason)))]) : given
    if (got === 'offline') throw new TypeError('Failed to fetch')
    return got >= 400 ? new Response('', { status: got }) : new Response(new Uint8Array(got))
  }
  world.service = new TileService(link, {
    read: async (key, bytes) => {
      if (bytes.byteLength === 1) throw new Error('damaged')
      world.read.push(key)
      return []
    },
    drop: keys => world.dropped.push(...keys),
    changed: () => world.changes++,
    ask: reply,
    now: () => world.now
  })
  world.tiles = () => world.links.filter(l => l !== LINK).length
  return world
}
// as the map does: the first call opens the service, the next one asks for the tiles
const show = async (world, view) => {
  for (let k = 0; k < 4; k++) {
    if (world.service.due(view)) world.service.want(view)
    await settle()
  }
}

test('a view gets its tiles, each asked for once and by its number alone', async () => {
  const world = made()
  const view = across(20)
  await show(world, view)
  const wanted = world.service.squares(view)
  assert.ok(wanted.length >= 4)
  assert.deepEqual(world.links, [LINK, ...wanted.map(s => `https://tiles.example.org/one/${keyOf(...s)}.pbf`)])
  assert.equal(world.service.due(view), false)
  assert.equal(world.service.waits(view), false)
  const { pieces, whole, drawn } = world.service.pieces(view)
  assert.equal(whole, true)
  assert.equal(pieces.length, wanted.length)
  assert.equal(world.service.lacks(view, drawn), false)
  assert.equal(world.service.lacks(view, new Set()), true)
  assert.deepEqual(world.service.source.credit, [{ text: '© Someone' }])
})

test('nothing is asked for in a wide view or without a service', async () => {
  for (const [world, view] of [[made(), across(1001)], [made(''), across(20)]]) {
    world.service.want(view)
    await show(world, view)
    assert.deepEqual([world.links, world.service.pieces(view).pieces, world.service.waits(view)], [[], [], false])
  }
})

test('a late tile is told of when it comes, and the others do not wait for it', async () => {
  let come
  const late = new Promise(resolve => { come = resolve })
  const world = made()
  const view = across(20)
  const slow = keyOf(...world.service.squares(view)[1])
  world.answer = key => (key === slow ? late : 9)
  await show(world, view)
  assert.equal(world.service.waits(view), true)
  assert.equal(world.service.pieces(view).whole, false)
  assert.equal(world.service.pieces(view).pieces.length, world.service.squares(view).length - 1)
  const { changes } = world
  come(9)
  await settle()
  assert.equal(world.changes, changes + 1)
  assert.equal(world.service.pieces(view).whole, true)
})

test('tiles on their way are given up when the view no longer takes them', async () => {
  const world = made(LINK, () => new Promise(() => {}))
  const [here, there] = [across(20), across(20, [100.52, 13.745])]
  await show(world, here)
  const { changes } = world
  world.answer = () => 9
  await show(world, there)
  assert.equal(world.service.waits(here), false)
  assert.equal(world.service.pieces(here).pieces.length, 0)
  assert.equal(world.service.pieces(there).whole, true)
  // only the tiles of the new view had anything to tell
  assert.equal(world.changes - changes, world.service.squares(there).length)
})

test('a missing or damaged tile leaves its square and is not asked for again; a busy service is, later', async () => {
  const world = made()
  const view = across(20)
  const [missing, empty, damaged, busy] = world.service.squares(view).map(s => keyOf(...s))
  world.answer = key => ({ [missing]: 404, [empty]: 0, [damaged]: 1, [busy]: 503 })[key] ?? 9
  await show(world, view)
  assert.equal(world.service.pieces(view).pieces.length, world.service.squares(view).length - 4)
  assert.deepEqual([world.service.due(view), world.service.waits(view), world.service.count(view).failed], [false, false, 4])
  world.now += REST_MS
  world.answer = () => 9
  const before = world.tiles()
  await show(world, view)
  assert.equal(world.tiles(), before + 1)
  assert.ok(world.links.at(-1).endsWith(`/${busy}.pbf`))
})

test('without the network one attempt in ten seconds, and the tiles come when it is back', async () => {
  const world = made()
  world.offline = true
  const view = across(20)
  for (let second = 0; second < 30; second++) {
    await show(world, { ...view, cx: view.cx + second * 1e-7 })
    assert.equal(world.service.waits(view), false)
    world.now += 1000
  }
  assert.equal(world.links.length, 3)
  world.offline = false
  await show(world, view)
  assert.equal(world.service.pieces(view).whole, true)
})

test('a network lost between two views is no error either', async () => {
  const world = made()
  await show(world, across(20))
  world.offline = true
  const view = across(5)
  await show(world, view)
  const asked = world.links.length
  await show(world, view)
  assert.equal(world.links.length, asked)
  // the wider tiles stand in for the missing ones
  assert.equal(world.service.pieces(view).whole, true)
  assert.equal(world.service.pieces(view).pieces[0].tile[0], world.service.squares(across(20))[0][0])
  world.offline = false
  world.now += REST_MS
  await show(world, view)
  assert.equal(world.service.lacks(view, new Set()), true)
})

test('when an edition is gone the service is asked for the next one, and only once in vain', async () => {
  const world = made()
  await show(world, across(20))
  world.edition = 'two'
  const view = across(20, [100.52, 13.745])
  await show(world, view)
  await show(world, view)
  assert.equal(world.links.filter(l => l === LINK).length, 2)
  assert.equal(world.service.pieces(view).whole, true)
  assert.ok(world.dropped.length > 0)
  // a place the service has nothing of
  world.answer = () => 0
  const nowhere = across(20, [-71.07, 42.355])
  for (let k = 0; k < 5; k++) await show(world, nowhere)
  assert.equal(world.links.filter(l => l === LINK).length, 3)
  assert.equal(world.service.due(nowhere), false)
  // and what was there before is still there
  assert.equal(world.service.pieces(view).whole, true)
})

test('an answer that is no TileJSON is as good as none', async () => {
  for (const json of [null, {}, { tiles: [] }, { tiles: ['javascript:x{z}{x}{y}'] }, { tiles: ['https://a.example/{z}/{x}.pbf'] }]) {
    const world = made()
    world.service.ask = async url => { world.links.push(url); return Response.json(json) }
    await show(world, across(20))
    assert.deepEqual([world.links, world.service.waits(across(20))], [[LINK], false])
  }
})

test('the tiles used last are kept, those of the view among them', async () => {
  const world = made()
  const views = Array.from({ length: 16 }, (_, k) => across(20, [139.7528 + k, 35.6852]))
  for (const view of views) await show(world, view)
  await show(world, views.at(-1))
  world.service.want(views.at(-1))
  assert.ok(world.service.tiles.size <= 48 + 16 && world.dropped.length > 0)
  assert.equal(world.service.pieces(views.at(-1)).whole, true)
  assert.equal(world.service.pieces(views[0]).pieces.length, 0)
  assert.equal(new Set(world.dropped).size, world.dropped.length)
})
