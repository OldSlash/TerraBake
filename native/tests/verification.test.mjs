import assert from 'node:assert/strict'
import { execFile, execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { cpSync, existsSync, mkdtempSync, readFileSync, writeFileSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import test, { after, before } from 'node:test'
import { promisify } from 'node:util'

const exe = resolve(process.env.TERRABAKE_EXE ?? 'target/release/terrabake.exe')
const dev = resolve(process.env.TERRABAKE_DEV ?? 'target/release/terrabake-dev.exe')
// The fixture, built by `terrabake-dev fixture-demo` into a temporary folder of its own:
// the area `areas/demo.toml` and the synthetic release `point/2099-01-01.0`.
let fixture
before(() => {
  fixture = mkdtempSync(join(tmpdir(), 'terrabake-verify-'))
  execFileSync(dev, ['fixture-demo', fixture], { windowsHide: true })
})
after(() => rmSync(fixture, { recursive: true, force: true, maxRetries: 5 }))
const exec = promisify(execFile)
const run = async (...args) => JSON.parse((await exec(exe, args, { windowsHide: true })).stdout)
const hash = path => createHash('sha256').update(readFileSync(path)).digest('hex')
const modes = ['full', 'fast', 'crc']
// What a publication can leave in its root: `.<id>.partial` staging, its lock `.<id>.lock`, and
// the older `.stage-` entries.
const staging = root => readdirSync(root).filter(f => f.startsWith('.stage-') || /^\..+\.(partial|lock)$/.test(f))

test('verification depth changes work, preserves bytes and always catches stored damage', async t => {
  const dir = mkdtempSync('target/verify-')
  t.after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5 }))
  const area = data => ['demo', '--areas-dir', join(fixture, 'areas'), '--data-dir', data]
  const args = area(dir)
  const settings = join(dir, 'extras.toml')
  writeFileSync(settings, readFileSync('bake.toml', 'utf8').replace('places = false', 'places = true'))
  await run('fetch', ...args, '--source', join(fixture, 'point'), '--release', '2099-01-01.0', '--bake-settings', settings)
  // a flag another command reads: a usage error before anything is read or written
  const before = readdirSync(dir, { recursive: true })
  for (const [command, ...flag] of [['inspect', '--verify', 'crc'], ['join', '--port', '9']]) {
    await assert.rejects(run(command, ...args, ...flag), e => {
      assert.equal(e.code, 2)
      assert.equal(e.stdout, '')
      assert.match(e.stderr, new RegExp(`${command} does not take ${flag[0]}\\s+Usage: terrabake`))
      return true
    })
  }
  assert.deepEqual(readdirSync(dir, { recursive: true }), before)
  args.push('--settings', settings)
  const root = join(dir, 'published')
  const publish = (id, ...flags) => run('publish', root, id, '--area', ...args, ...flags)
  const files = path => readdirSync(path, { recursive: true }).filter(f => f.endsWith('.parquet')).sort().map(f => join(path, f))
  let expected
  for (const mode of ['default', ...modes]) {
    const flags = mode === 'default' ? [] : ['--verify', mode]
    const [report] = await run('bake', ...args, ...flags)
    // The bake report names no depth; the output check is timed.
    assert.ok(report.steps_seconds.validate_output >= 0)
    const baked = files(join(dir, 'baked')).map(hash)
    expected ??= baked
    assert.deepEqual(baked, expected)
    assert.equal((await publish(mode, ...flags)).tiles, 4)
    assert.deepEqual(files(join(root, mode)).map(hash), expected)
  }
  for (const workers of [0, 65]) {
    await assert.rejects(publish('bad-limit', '--workers', String(workers)), /workers must be in 1\.\.64/)
  }
  const inventory = path => readdirSync(path, { recursive: true, withFileTypes: true })
    .filter(entry => entry.isFile())
    .map(entry => {
      const file = join(entry.parentPath, entry.name)
      return [file.slice(path.length), hash(file)]
    }).sort()
  for (const trust of [[], ['--skip-credit-check']]) {
    let baseline
    for (const count of [1, 2, 4, null]) {
      const dest = join(dir, 'output-' + trust.length + '-' + count)
      const flags = count === null ? [] : ['--workers', String(count), '--verify', 'full']
      await run('publish', dest, 'same-id', '--area', ...args, ...trust, ...flags)
      const result = inventory(join(dest, 'same-id'))
      assert.equal(result.length, expected.length + 2)
      baseline ??= result
      assert.deepEqual(result, baseline)
    }
  }
  for (const kind of ['city', 'extras', 'sources']) {
    const file = files(join(dir, 'baked')).find(f => f.endsWith('.' + kind + '.parquet'))
    const original = readFileSync(file)
    const damaged = Buffer.from(original)
    damaged[kind === 'sources' ? damaged.length - 1 : 8] ^= 1
    writeFileSync(file, damaged)
    assert.deepEqual(files(join(root, 'default')).map(hash), expected)
    for (const mode of modes) {
      const name = 'broken-' + kind + '-' + mode
      const error = kind === 'sources' ? /invalid sources/ : /checksum mismatch/
      await assert.rejects(publish(name, '--verify', mode, '--skip-credit-check'), error)
      assert.ok(!existsSync(join(root, name)))
      assert.deepEqual(staging(root), [])
    }
    writeFileSync(file, original)
    assert.equal((await publish('broken-' + kind + '-full')).tiles, 4)
  }
  // Each tile is internally valid, but the last one belongs to another release.
  const other = join(dir, 'other')
  const otherArgs = area(other)
  const source = resolve(dir, 'source')
  cpSync(join(fixture, 'point', '2099-01-01.0'), join(source, '2099-01-02.0'), { recursive: true })
  await run('fetch', ...otherArgs, '--source', source, '--release', '2099-01-02.0', '--bake-settings', settings)
  await run('bake', ...otherArgs, '--settings', settings)
  const last = files(join(dir, 'baked')).filter(f => f.endsWith('.city.parquet')).at(-1)
  for (const kind of ['city', 'extras', 'sources']) {
    const path = last.replace(/city\.parquet$/, kind + '.parquet')
    writeFileSync(path, readFileSync(join(other, path.slice(dir.length))))
  }
  for (const workers of [1, 2, 4]) {
    await assert.rejects(publish('mixed', '--workers', String(workers), '--skip-credit-check'), /incompatible release/)
    assert.ok(!existsSync(join(root, 'mixed')))
    assert.deepEqual(staging(root), [])
  }
})
