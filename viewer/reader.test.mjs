// Tests of viewer/reader.js: node --test viewer/
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { readCity, dumpCity, dumpValue, crc32, CityFileError, WALL_KINDS, HEIGHT_SOURCES, LAND_USE_KINDS, placeError } from './reader.js'

const here = dirname(fileURLToPath(import.meta.url))
const golden = join(here, '..', 'testdata', 'golden')
const NAMES = ['handmade', 'full', 'buildings', 'segments', 'water', 'green', 'walls', 'land_use', 'road_points']

async function load (name) {
  const data = await readFile(join(golden, `${name}.city.parquet`))
  return new Uint8Array(data)
}

const buffer = bytes => bytes.slice().buffer

async function outcome (bytes) {
  try {
    await readCity(buffer(bytes))
    return 'ok'
  } catch (error) {
    if (error instanceof CityFileError) return 'error'
    throw error
  }
}

// mulberry32: a small seeded generator, so every run is the same
function random (seed) {
  return () => {
    seed |= 0
    seed = (seed + 0x6D2B79F5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

test('dump values', () => {
  assert.equal(dumpValue(0.1), 'f64:3fb999999999999a')
  assert.equal(dumpValue(2000), '2000')
  assert.equal(dumpValue(-0), '0')
  assert.equal(dumpValue(2 ** 53), 'f64:4340000000000000')
  assert.equal(dumpValue('a"\\\n\u0001é'), '"a\\"\\\\\\n\\u0001é"')
})

test('crc32 of a known string', () => {
  assert.equal(crc32(new TextEncoder().encode('123456789')), 0xCBF43926)
})

for (const name of NAMES) {
  test(`golden file ${name} dumps as written by hand`, async () => {
    const expected = await readFile(join(golden, `${name}.dump`), 'utf8')
    const city = await readCity(buffer(await load(name)))
    assert.equal(dumpCity(city), expected)
  })

  test(`golden file ${name} truncated at every byte is refused`, async () => {
    const bytes = await load(name)
    for (let cut = 0; cut < bytes.length; cut++) {
      assert.equal(await outcome(bytes.subarray(0, cut)), 'error', `cut at ${cut}`)
    }
  })

  test(`golden file ${name}: a changed byte in each row group names it`, async () => {
    const bytes = await load(name)
    const city = await readCity(buffer(bytes))
    for (const [index, group] of city.rowGroups.entries()) {
      for (const offset of [group.start, group.start + (group.length >> 1), group.start + group.length - 1]) {
        const damaged = bytes.slice()
        damaged[offset] ^= 1
        await assert.rejects(readCity(buffer(damaged)), error => error instanceof CityFileError && error.message.includes(`row group ${index} `))
      }
    }
  })
}

test('a span outside its feature is refused', async () => {
  const data = await readFile(join(here, '..', 'testdata', 'damaged', 'spans-outside.city.parquet'))
  await assert.rejects(readCity(buffer(new Uint8Array(data))), error => error instanceof CityFileError && error.message.includes("a span lies outside its feature's vertices"))
})

test('heights of the wrong length are refused', async () => {
  const data = await readFile(join(here, '..', 'testdata', 'damaged', 'heights-wrong.city.parquet'))
  await assert.rejects(readCity(buffer(new Uint8Array(data))), error => error instanceof CityFileError && error.message.includes("a feature's heights are neither empty nor one per vertex"))
})

test('heights and the one-way flag read back', async () => {
  const data = await readFile(join(here, '..', 'testdata', 'golden', 'segments.city.parquet'))
  const city = await readCity(buffer(new Uint8Array(data)))
  const segments = city.layers.find(l => l.name === 'segments')
  assert.deepEqual(segments.columns.zs[0], [0, 33, 65, 65, 65, 0])
  assert.deepEqual(segments.columns.zs[2], [])
  assert.deepEqual(segments.columns.oneway, [true, false, true, false, false])
})

test('walls: kinds, heights and height sources read back', async () => {
  const city = await readCity(buffer(await load('walls')))
  const walls = city.layers.find(l => l.name === 'walls')
  assert.equal(walls.code, 7)
  assert.deepEqual(Array.from(walls.kind, k => WALL_KINDS[k]), ['wall', 'retaining_wall', 'city_wall', 'retaining_wall'])
  // a retaining wall with its class default: 1.0 m, source 3
  assert.equal(walls.columns.height_dm[1], 10)
  assert.equal(HEIGHT_SOURCES[walls.columns.height_source[1]], 'class default')
  assert.deepEqual(Object.keys(HEIGHT_SOURCES), ['0', '1', '2', '3', '4'])
  const dump = dumpCity(city).split('feature 2 ')[1].split('feature 3 ')[0].split('\n')
  assert.ok(dump[0].endsWith('kind 3'))
  assert.ok(dump.includes('attr height_dm 60') && dump.includes('attr height_source 3'))
})

test('land use: a cemetery with a hole, a parking lot without attributes', async () => {
  const city = await readCity(buffer(await load('land_use')))
  const landUse = city.layers.find(l => l.name === 'land_use')
  assert.equal(landUse.code, 8)
  assert.deepEqual(Array.from(landUse.kind, k => LAND_USE_KINDS[k]), ['sport', 'playground', 'education', 'cemetery', 'parking', 'other'])
  const cemetery = 3
  assert.deepEqual(Array.from(landUse.roles.slice(landUse.partOffsets[cemetery], landUse.partOffsets[cemetery + 1])), [0, 1])
  const body = dumpCity(city).split('layer land_use 8 6\n')[1]
  assert.ok(body.split('feature 4 ')[1].split('\n')[0].endsWith('kind 11'))
  assert.ok(!body.split('\n').some(line => line.startsWith('attr')))
})

test('random damage gives a value or the format error, never another error', async () => {
  for (const name of NAMES) {
    const bytes = await load(name)
    for (let seed = 0; seed < 10; seed++) {
      const next = random(seed + 100)
      for (let i = 0; i < 40; i++) {
        let damaged = bytes.slice()
        const changes = 1 + Math.floor(next() * 4)
        for (let c = 0; c < changes; c++) damaged[Math.floor(next() * damaged.length)] = Math.floor(next() * 256)
        if (next() < 0.3) damaged = damaged.subarray(0, Math.floor(next() * damaged.length))
        try {
          await outcome(damaged)
        } catch (error) {
          assert.fail(`seed ${seed}, case ${i}: ${error}`)
        }
      }
    }
  }
})

test('arbitrary bytes are refused', async () => {
  const next = random(7)
  for (let i = 0; i < 200; i++) {
    const length = Math.floor(next() * 400)
    const bytes = new Uint8Array(length)
    for (let j = 0; j < length; j++) bytes[j] = Math.floor(next() * 256)
    assert.equal(await outcome(bytes), 'error')
  }
})

test('dump.mjs prints the dump and refuses a damaged file with exit code 1', async () => {
  const { spawnSync } = await import('node:child_process')
  const tool = join(here, 'tools', 'dump.mjs')
  for (const name of NAMES) {
    const result = spawnSync(process.execPath, [tool, join(golden, `${name}.city.parquet`)], { encoding: 'utf8' })
    assert.equal(result.status, 0)
    assert.equal(result.stdout, await readFile(join(golden, `${name}.dump`), 'utf8'))
  }
  const { mkdtempSync, writeFileSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const bytes = await load('full')
  const damaged = bytes.slice()
  damaged[710] ^= 0xFF
  const path = join(mkdtempSync(join(tmpdir(), 'citymap-')), 'bad.city.parquet')
  writeFileSync(path, damaged)
  const result = spawnSync(process.execPath, [tool, path], { encoding: 'utf8' })
  assert.equal(result.status, 1)
  assert.equal(result.stdout, '')
  assert.match(result.stderr, /^dump: error: row group 1 \(layer buildings, block 1\): checksum mismatch\n$/)
})

test('road points read back, zebra and an unknown marking code, layer absent elsewhere', async () => {
  const city = await readCity(buffer(await load('road_points')))
  const points = city.layers.find(l => l.name === 'road_points')
  assert.equal(points.code, 9)
  assert.deepEqual([...points.kind], [1, 1, 1, 1, 2, 3, 0])
  assert.deepEqual(points.columns.marking, [3, 1, 4, 12, 0, 0, 0])
  const text = dumpCity(city)
  assert.ok(text.includes(['layer road_points 9 7', 'feature 0 block 0 kind 1', 'attr marking 3', ''].join('\n')))
  assert.ok(text.includes('attr marking 12\n'))
  const water = await readCity(buffer(await load('water')))
  assert.equal(water.layers.find(l => l.name === 'road_points'), undefined)
})

test('a layer code no table holds is read as layer<code>', async () => {
  const city = await readCity(buffer(await load('full')))
  assert.ok(city.layers.some(l => l.name === 'layer10' && l.code === 10))
})

test('a file baked before the anchored system is refused, naming system', () => {
  const old = { format: 'citymap', format_version: 0, unit_m: 0.1, block_m: 2000, origin: [139.6978, 35.6399], m_per_degree: [90520.9, 110953.2], box: [139.6978, 35.6399, 139.8082, 35.7301], blocks_x: 5 }
  assert.match(placeError(old), /system/)
  const system = { projection: 'transverse-mercator', ellipsoid: 'WGS84', longitude_of_origin: 139.753, latitude_of_origin: 35.685, scale_factor: 1 }
  const fine = { ...old, system, extent_m: [-5000, -5000, 5000, 5000], block_min: [-3, -3], blocks_x: 6 }
  assert.equal(placeError(fine), null)
  assert.match(placeError({ ...fine, extent_m: undefined }), /extent_m/)
  assert.match(placeError({ ...fine, block_min: [-3] }), /block_min/)
  assert.match(placeError({ ...fine, system: { ...system, projection: 'mercator' } }), /system/)
})
