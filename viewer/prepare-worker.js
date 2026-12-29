// Runs the steps of prepare.js away from the page. A message starts a map (`task`), hands
// over what a step reads (`given`, and of it what no other step will, `spent`) and names the
// step to run, lets results go (`drop`), forgets a map (`end`) or ends the thread (`leave`). The next step
// may come while one runs: its inputs are read meanwhile, but for those that one makes: of its results it keeps
// here what is named (`keep`), for the step that follows it.

// All the code a step may need, asked for at once: one file after another by who names whom are ten rounds.
const FILES = [
  'prepare.js', 'language.js', 'free.js', 'levels.js', 'lists.js', 'reader.js', 'columns.js', 'terrain.js', 'tiles.js', 'paints.js',
  'drape.js', 'deck-ground.js', 'deck-floor.js', 'deck-plate.js', 'shape.js', 'weld.js', 'grow.js', 'segments.js', 'meets.js', 'joints.js', 'judge.js', 'junctions.js', 'trunks.js', 'lanes.js', 'piers.js', 'arches.js', 'roads.js', 'green.js', 'water.js', 'mesh.js', 'houses.js', 'openings.js',
  'blocks.js', 'skyline.js', 'thin.js', 'visibility.js', 'detail.js', 'lean.js', 'infrastructure.js',
  'landuse.js', 'walls.js', 'markings.js', 'params.js', 'folders.js', 'snow-line.js', 'fog.js', 'landscape.js',
  'natural.js', 'raster.js', 'natural-textures.js', 'natural-pixels.js', 'model-fields.js',
  'model-paint.js', 'model-buildings.js', 'model-trees.js', 'road-room.js', 'street-widths.js',
  'three-of-page.js', 'triangles.js', 'vendor/three/earcut.js', 'vendor/fzstd/index.mjs',
  ...['index', 'indexes', 'constants', 'convert', 'wkb', 'metadata', 'schema', 'thrift', 'geoparquet', 'read',
  'filter', 'bloom', 'xxhash', 'utils', 'plan', 'rowgroup', 'assemble', 'variant', 'column', 'datapage',
  'alp', 'delta', 'encoding', 'plain', 'snappy', 'scan', 'query'].map(name => `vendor/hyparquet/src/${name}.js`)
]
const [{ StepRunner, pass, receive }, { Told }] = await Promise.all(FILES.map(file => import(`./${file}`)))

const maps = new Map()

// one message after another
let before = Promise.resolve()
self.onmessage = ({ data }) => {
  const read = data.step ? receive(data.given) : null
  read?.catch(() => {}) // told where it is waited for
  before = before.then(() => obey(data, read))
}

async function obey ({ map, task, step, drop, spent, keep, end, leave }, read) {
  if (leave) {
    for (const runner of maps.values()) runner.drop([...runner.held.keys()])
    maps.clear()
    self.close()
    return
  }
  if (end) {
    maps.delete(map)
    return
  }
  try {
    if (task) maps.set(map, new StepRunner(task))
    const runner = maps.get(map)
    if (drop) runner.drop(drop)
    if (!step) return
    runner.give(await read)
    const start = performance.now()
    const results = await runner.run(step)
    if (keep) runner.give(Object.fromEntries(keep.map(name => [name, results[name]])))
    const { sent, blocks } = pass(results, runner.reads(step, spent), runner.light, keep)
    self.postMessage({ map, step, results: sent, ms: performance.now() - start }, blocks)
    // what was handed over for this step alone
    runner.drop(spent)
  } catch (error) {
    // what the page needs of it to tell it in its language (language.js `toldBy`)
    self.postMessage({ map, step, error: error?.message || String(error), kind: { told: error instanceof Told, damaged: Boolean(error?.damaged) } })
  }
}
// its code is read: steps may come
self.postMessage({ ready: true })
