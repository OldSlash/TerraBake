import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { readCity, readExtras, EXTRA_FIELDS } from '../../viewer/reader.js'
const buf = i => Uint8Array.from(readFileSync(process.argv[i])).buffer
const { header } = await readCity(buf(2))
const extras = buf(3)
const result = await readExtras(header, extras)
for (const k of EXTRA_FIELDS) {
  const single = await readExtras(header, extras, [k])
  assert.deepEqual(single.values[k], result.values[k])
  assert.deepEqual(single.available, result.available)
}
await assert.rejects(readExtras({ ...header, release: 'another' }, extras))
process.stdout.write(JSON.stringify(result.values))
