import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { Worker } from 'node:worker_threads'

const read = file => readFileSync(new URL(file, import.meta.url), 'utf8')

// the modules a module imports statically, and theirs
function graph (start) {
  const seen = new Set()
  const walk = file => {
    if (seen.has(file)) return
    seen.add(file)
    for (const m of read(file).matchAll(/^\s*(?:import|export)\s[^'"]*?from\s+'([^']+)'|^\s*import\s+'([^']+)'/gm)) {
      const name = m[1] || m[2]
      walk(name === 'three' ? 'vendor/three/three.module.js' : new URL(name, `http://x/${file}`).pathname.slice(1))
    }
  }
  start.forEach(walk)
  return [...seen]
}

test('a thread loads no three.js, whose text alone is 3.6 MB of memory in each', () => {
  assert.deepEqual(graph(['prepare-worker.js', 'prepare.js', 'natural.js', 'model-fields.js', 'model-buildings.js', 'model-trees.js']).filter(file => /three\.(core|module)/.test(file)), [])
})

test('a thread asks for every module of its steps at once, and for no other', () => {
  const text = read('prepare-worker.js').match(/const FILES = (\[[\s\S]*?\n\])/)[1]
  const files = new Function(`return ${text}`)()
  const looks = [...read('prepare.js').matchAll(/import\('\.\/([\w-]+\.js)'\)/g)].map(m => m[1]).filter(file => file !== 'water-flow.js')
  assert.deepEqual([...files].sort(), graph(['prepare.js', ...looks]).sort())
})

test('index.html asks for every module of the page and of a look at once, and for no other', () => {
  const page = read('index.html')
  const list = name => JSON.parse(page.match(new RegExp(`${name}(?: =|:) (\\[[^\\]]*\\])`))[1].replaceAll("'", '"'))
  const modules = list('modules')
  assert.deepEqual([...modules].sort(), graph(['main.js']).sort())
  const files = [...read('main.js').matchAll(/^ {2}(natural|model): \[([^\]]*)\]/gm)]
  assert.equal(files.length, 2)
  for (const [, look, names] of files) {
    const all = graph(names.match(/[\w-]+\.js/g)).filter(file => !modules.includes(file))
    assert.deepEqual(list(look).sort(), all.sort(), look)
  }
})

test('what a thread loads runs without three.js', async () => {
  const files = new Function(`return ${read('prepare-worker.js').match(/const FILES = (\[[\s\S]*?\n\])/)[1]}`)()
  const code = `globalThis.WorkerGlobalScope = class {}
    const { parentPort } = require('node:worker_threads')
    Promise.all(${JSON.stringify(files.map(file => new URL(file, import.meta.url).href))}.map(file => import(file))).then(() => parentPort.postMessage('read'), error => parentPort.postMessage(error.stack))`
  const worker = new Worker(code, { eval: true })
  assert.equal(await new Promise((resolve, reject) => worker.once('message', resolve).once('error', reject)), 'read')
  await worker.terminate()
})
