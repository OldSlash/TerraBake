// Tests of the page before and after, without a browser: node --test "viewer/**/*.test.mjs"
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { addressOf, pageOf, parseArgs, photosOf, pictureIn, plan, within } from './compare.mjs'

const whole = ['--list', 'l.json', '--before', '/a/index.html', '--after', '/viewer/index.html', '--out', 'p.html']
const views = [{ name: 'bend', area: 'tokyo', cam: '1,2,3,4,5' }, { name: 'whole', area: 'boston', view: 'overview', looks: ['plain'], query: 'markings=1' }]

test('options are read and checked', () => {
  const args = parseArgs([...whole, '--looks', 'model,plain', '--size', '1000x600', '--base', 'http://localhost:9000/'])
  assert.deepEqual(args.looks, ['model', 'plain'])
  assert.deepEqual(args.size, { width: 1000, height: 600 })
  assert.equal(args.base, 'http://localhost:9000')
  assert.throws(() => parseArgs(whole.slice(2)), /give --list/)
  assert.throws(() => parseArgs([...whole, '--looks', 'old']), /look must be/)
  assert.throws(() => parseArgs([...whole, '--size', 'big']), /--size is/)
  assert.throws(() => parseArgs([...whole, '--wat', '1']), /unknown option --wat/)
})

test('every view is shot in its looks, on either page from the same place', () => {
  const jobs = plan(views)
  assert.deepEqual(jobs.map(job => job.name), ['bend-natural', 'bend-model', 'bend-plain', 'whole-plain'])
  assert.deepEqual(plan(views, { looks: ['model'], areas: ['tokyo'] }).map(job => job.name), ['bend-model'])
  assert.equal(addressOf(jobs[0], 'http://h', '/viewer/index.html'), 'http://h/viewer/index.html?file=/data/baked/tokyo.city.parquet&terrain=1&style=natural&cam=1,2,3,4,5&still=1')
  assert.equal(addressOf(jobs[3], 'http://h', '/old/index.html'), 'http://h/old/index.html?file=/data/baked/boston.city.parquet&terrain=1&view=overview&markings=1&still=1')
  assert.throws(() => plan([{ name: 'x', area: 'tokyo' }]), /needs a name, an area and a cam or a view/)
})

test('the page holds its pictures and nothing from elsewhere', () => {
  const row = { name: 'a "bend" <1>', area: 'tokyo', look: 'plain', kind: 'fork', note: 'R&D', before: 'data:image/png;base64,AAAA', after: 'data:image/png;base64,BBBB' }
  const page = pageOf({ title: 'Joints', rows: [row, { ...row, look: 'model' }], size: { width: 1280, height: 800 } })
  assert.equal(page.match(/<figure /g).length, 2)
  assert.equal(page.match(/type="range"/g).length, 2)
  // the one before lies over the other and is cut at the curtain
  assert.match(page, /BBBB".*class="before" src="data:image\/png;base64,AAAA"/)
  assert.ok(!page.includes('<1>') && page.includes('a &quot;bend&quot; &lt;1&gt;') && page.includes('R&amp;D'))
  for (const [, address] of page.matchAll(/(?:src|href)="([^"]*)"/g)) assert.match(address, /^data:/)
  assert.ok(!/https?:|@import|url\(/.test(page))
  // only the looks and areas there are can be chosen
  assert.deepEqual([...page.matchAll(/name="look" value="([^"]*)"/g)].map(m => m[1]), ['all', 'model', 'plain'])
})

test('a page speaks another language, begins with a report and shows parts enlarged', () => {
  const row = { name: 'bend', label: 'Ein Knick', area: 'tokyo', look: 'plain', crops: [[320, 200, 320, 200]], before: 'data:image/png;base64,AAAA', after: 'data:image/png;base64,BBBB' }
  const page = pageOf({ title: 'Fugen', rows: [row], size: { width: 1280, height: 800 }, lang: 'de', words: { before: 'vorher', after: 'nachher', looks: { plain: 'schlicht' }, areas: { tokyo: 'Tokio' } }, head: '<h2>Bericht</h2>' })
  assert.match(page, /<html lang="de">/)
  assert.match(page, /<section class="report">\n<h2>Bericht<\/h2>/)
  assert.match(page, /<b>Ein Knick<\/b> <span>Tokio · schlicht<\/span>/)
  // each picture is in the page once, however often a part of it is shown
  assert.equal(page.match(/AAAA/g).length, 1)
  assert.match(page, /data-of="before" alt="vorher" style="width: 400%; left: -100%; top: -100%"/)
})

test('views stand under headings, carry a verdict and can be linked to', () => {
  const row = { area: 'tokyo', section: 'Bends', before: 'data:image/png;base64,AAAA', after: 'data:image/png;base64,BBBB' }
  const rows = [{ ...row, name: 'a', look: 'natural', verdict: 'better' }, { ...row, name: 'a', look: 'plain', verdict: 'worse' }, { ...row, name: 'b', look: 'plain', section: 'Forks', always: true }]
  const page = pageOf({ title: 'Joints', rows, size: { width: 1280, height: 800 }, words: { verdicts: { worse: 'not so good' } }, first: 'natural' })
  assert.deepEqual([...page.matchAll(/<h2 class="section">([^<]*)</g)].map(m => m[1]), ['Bends', 'Forks'])
  assert.deepEqual([...page.matchAll(/<figure [^>]*id="([^"]*)"/g)].map(m => m[1]), ['a-natural', 'a-plain', 'b-plain'])
  assert.match(page, /data-verdict="worse" id="a-plain">\n<figcaption><em class="worse">not so good<\/em>/)
  // only the one marked so is shown whatever look is chosen
  assert.deepEqual([...page.matchAll(/data-always id="([^"]*)"/g)].map(m => m[1]), ['b-plain'])
  // the page opens with the look asked for, and only the verdicts there are can be chosen
  assert.match(page, /name="look" value="natural" checked/)
  assert.deepEqual([...page.matchAll(/name="verdict" value="([^"]*)"/g)].map(m => m[1]), ['all', 'better', 'worse'])
  assert.match(pageOf({ title: 'Joints', rows, size: { width: 1280, height: 800 }, first: 'model' }), /name="look" value="all" checked/)
})

test('what does not answer in time is an error', async () => {
  assert.equal(await within(Promise.resolve(7), 1000, 'a picture'), 7)
  await assert.rejects(within(new Promise(() => {}), 10, 'a picture'), /a picture: no answer in 0.01 s/)
  await assert.rejects(within(Promise.reject(new Error('gone')), 1000, 'a picture'), /gone/)
})

test('pictures that are there already are taken from their folder', () => {
  const folder = mkdtempSync(join(tmpdir(), 'compare-'))
  try {
    writeFileSync(join(folder, 'bend-plain.png'), Buffer.from([1, 2, 3]))
    assert.equal(pictureIn(folder, 'bend-plain'), 'data:image/png;base64,AQID')
    assert.throws(() => pictureIn(folder, 'bend-model'), /holds no picture bend-model/)
  } finally {
    rmSync(folder, { recursive: true })
  }
})

test('pictures of the real place stand beneath a pair with their credit, the features and the judgement', () => {
  const photo = { image: 'data:image/jpeg;base64,CCCC', credit: 'A. <Person>, CC BY 4.0', link: 'https://example.org/a?b=1&c=2' }
  const row = { name: 'bridge', area: 'osaka', look: 'plain', before: 'data:image/png;base64,AAAA', after: 'data:image/png;base64,BBBB', photos: [photo], features: [{ text: 'road & walks are one deck', before: 'no', after: 'yes' }], likeness: { before: 'not like', after: 'like' } }
  const page = pageOf({ title: 'Bridges', rows: [row, { ...row, look: 'model' }], size: { width: 1280, height: 800 } })
  // the photograph is in the page once, both views show it
  assert.equal(page.match(/CCCC/g).length, 1)
  assert.equal(page.match(/<img data-photo="0"/g).length, 2)
  assert.match(page, /A\. &lt;Person&gt;, CC BY 4\.0 <a href="https:\/\/example\.org\/a\?b=1&amp;c=2">source<\/a>/)
  assert.match(page, /<td>road &amp; walks are one deck<\/td><td>no<\/td><td>yes<\/td>/)
  assert.match(page, /<tr class="likeness"><td>verdict<\/td><td>not like<\/td><td>like<\/td>/)
  // features without an answer are a list, and a view without all that has nothing beneath
  const bare = pageOf({ title: 'Bridges', rows: [{ ...row, photos: [], features: ['one deck'], likeness: undefined }, { ...row, look: 'model', photos: undefined, features: undefined, likeness: undefined }], size: { width: 1280, height: 800 } })
  assert.equal(bare.match(/<div class="real">/g).length, 1)
  assert.match(bare, /<tr><td>one deck<\/td><\/tr>/)
})

test('a picture of the real place that cannot be read is an error with the place and the file', () => {
  const folder = mkdtempSync(join(tmpdir(), 'compare-'))
  try {
    writeFileSync(join(folder, 'deck.jpg'), Buffer.from([1, 2, 3]))
    writeFileSync(join(folder, 'empty.jpg'), '')
    writeFileSync(join(folder, 'text.txt'), 'a')
    const view = { name: 'bridge', photos: [{ file: 'deck.jpg', credit: 'someone' }] }
    assert.deepEqual(photosOf(view, folder), [{ image: 'data:image/jpeg;base64,AQID', credit: 'someone', link: undefined }])
    assert.deepEqual(photosOf({ name: 'bend' }, folder), [])
    for (const file of ['gone.jpg', 'empty.jpg', 'text.txt', undefined]) assert.throws(() => photosOf({ name: 'bridge', photos: [{ file }] }, folder), new RegExp(`bridge: the picture ${file} cannot be read`))
  } finally {
    rmSync(folder, { recursive: true })
  }
})
