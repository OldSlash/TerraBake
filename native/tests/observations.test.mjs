import assert from 'node:assert/strict'
import { execFile, execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import test, { after, before } from 'node:test'
import { promisify } from 'node:util'
import { readCity, readExtras } from '../../viewer/reader.js'

const exe = resolve(process.env.TERRABAKE_EXE ?? 'target/release/terrabake.exe')
const dev = resolve(process.env.TERRABAKE_DEV ?? 'target/release/terrabake-dev.exe')
// The fixture, built by `terrabake-dev fixture-demo` into a temporary folder of its own:
// the area `areas/demo.toml` and the synthetic release `point/2099-01-01.0`.
let fixture
before(() => {
  fixture = mkdtempSync(join(tmpdir(), 'terrabake-observations-'))
  execFileSync(dev, ['fixture-demo', fixture], { windowsHide: true })
})
after(() => rmSync(fixture, { recursive: true, force: true, maxRetries: 5 }))
const exec = promisify(execFile)
const run = async (...args) => JSON.parse((await exec(exe, args, { windowsHide: true })).stdout)
const buffer = file => Uint8Array.from(readFileSync(file)).buffer

test('each observation can be baked, published and read independently from a partial source', async t => {
  const dir = mkdtempSync('target/observations-')
  t.after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5 }))
  const args = ['demo', '--areas-dir', join(fixture, 'areas'), '--data-dir', dir]
  const settings = join(dir, 'settings.toml')
  const config = readFileSync('bake.toml', 'utf8')
  // `place` is fetched only for bake settings that read it
  writeFileSync(settings, config.replace('operating_status = false', 'operating_status = true'))
  await run('fetch', ...args, '--source', join(fixture, 'point'), '--release', '2099-01-01.0', '--bake-settings', settings)
  const fields = ['building_names', 'speed_limits', 'prohibited_transitions', 'operating_status']
  args.push('--settings', settings)
  for (const keys of [...fields.map(k => [k]), fields]) {
    const id = keys.length === 1 ? keys[0].replaceAll('_', '-') : 'combined'
    writeFileSync(settings, keys.reduce((s, k) => s.replace(k + ' = false', k + ' = true'), config))
    const [report] = await run('bake', ...args)
    assert.deepEqual(Object.keys(report.extras).sort(), [...keys].sort())
    const release = await run('publish', dir, id, '--area', ...args)
    assert.deepEqual(release.optional, keys)
    const stem = join(dir, id, 'tiles', '0_0')
    const city = stem + '.city.parquet'
    const extras = stem + '.extras.parquet'
    const { header } = await readCity(buffer(city))
    const { values, available, groups, notices } = await readExtras(header, buffer(extras))
    assert.deepEqual(available, keys)
    for (const g of groups) {
      assert.equal(values[g.field].length, g.total)
      if (g.missing) assert.ok(g.known === 0 && values[g.field].every(v => v === null))
    }
    if (keys.includes('operating_status')) {
      assert.equal(values.operating_status.length, 2)
      assert.match(notices[0], /Places/)
      assert.match(readFileSync(join(dir, id, 'NOTICE.txt'), 'utf8'), /Places/)
      assert.equal(values.places, undefined)
    }
    const rust = await exec('reader/target/release/examples/extras_dump.exe', [city, extras], { windowsHide: true })
    assert.deepEqual(JSON.parse(rust.stdout), values)
  }
})
