import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdtempSync, readFileSync, writeFileSync, readdirSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import test from 'node:test'
import { promisify } from 'node:util'

const exe = resolve(process.env.CITYBAKE_EXE ?? 'target/release/citybake-rs.exe')
const exec = promisify(execFile)
const run = async (...args) => JSON.parse((await exec(exe, args, { windowsHide: true })).stdout)
const hash = path => createHash('sha256').update(readFileSync(path)).digest('hex')
const modes = ['full', 'fast', 'crc']

test('verification depth changes work, preserves bytes and always catches stored damage', async t => {
  const dir = mkdtempSync('target/verify-')
  t.after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5 }))
  const args = ['demo', '--areas-dir', 'testdata/workflows/areas', '--data-dir', dir]
  await run('fetch', ...args, '--source', resolve('testdata/workflows/point'), '--release', '2099-01-01.0')
  await assert.rejects(run('inspect', ...args, '--verify', 'crc'), /--verify requires/)
  const settings = join(dir, 'extras.toml')
  writeFileSync(settings, readFileSync('bake.toml', 'utf8').replace('places = false', 'places = true'))
  args.push('--settings', settings)
  const root = join(dir, 'published')
  const publish = (id, ...flags) => run('publish', root, id, '--area', ...args, ...flags)
  const files = path => readdirSync(path, { recursive: true }).filter(f => f.endsWith('.parquet')).sort().map(f => join(path, f))
  let expected
  for (const mode of ['default', ...modes]) {
    const flags = mode === 'default' ? [] : ['--verify', mode]
    const [report] = await run('bake', ...args, ...flags)
    assert.equal(report.verification, mode === 'default' ? 'full' : mode)
    assert.ok(report.seconds.validate_output >= 0)
    const baked = files(join(dir, 'baked')).map(hash)
    expected ??= baked
    assert.deepEqual(baked, expected)
    assert.equal((await publish(mode, ...flags)).tiles, 4)
    assert.deepEqual(files(join(root, mode)).map(hash), expected)
  }
  for (const kind of ['city', 'extras']) {
    const file = files(join(dir, 'baked')).find(f => f.endsWith('.' + kind + '.parquet'))
    const original = readFileSync(file)
    const damaged = Buffer.from(original)
    damaged[8] ^= 1
    writeFileSync(file, damaged)
    for (const mode of modes) {
      const name = 'broken-' + kind + '-' + mode
      await assert.rejects(publish(name, '--verify', mode, '--skip-credit-check'), /checksum mismatch/)
      assert.ok(!existsSync(join(root, name)))
    }
    writeFileSync(file, original)
  }
})
