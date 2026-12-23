// The workers a map is prepared in, and the order of its steps (prepare.js). The page asks
// for results by their names and is told when they are there; whatever several looks share
// is worked out once. Without workers (Node, or a browser that refuses them) the steps run
// on the page itself, one after another.
import { StepRunner, handOver, planSteps } from './prepare.js'

const bytesOf = value => {
  let n = 0
  const walk = v => {
    if (!v || typeof v !== 'object') return
    if (ArrayBuffer.isView(v) || v instanceof ArrayBuffer) n += v.byteLength
    else if (v instanceof Blob) n += v.size
    else if (Array.isArray(v)) { if (typeof v[0] === 'object') v.forEach(walk) } else if (!(v instanceof Map || v instanceof Set)) Object.values(v).forEach(walk)
  }
  walk(value)
  return n
}

// A runner on the page with the face of a worker.
class HereWorker {
  constructor () {
    this.maps = new Map()
  }

  async postMessage ({ map, task, given, step, drop, end }) {
    if (end) return void this.maps.delete(map)
    if (task) this.maps.set(map, new StepRunner(task))
    const runner = this.maps.get(map)
    if (drop) runner?.drop(drop)
    if (!step) return
    // the page draws and answers between two steps
    await new Promise(resolve => setTimeout(resolve, 0))
    let data
    try {
      runner.give(given)
      const start = performance.now()
      const { sent } = handOver(await runner.run(step))
      data = { map, step, results: sent, ms: performance.now() - start }
    } catch (error) {
      data = { map, step, error: error?.message || String(error) }
    }
    this.onmessage({ data })
  }

  terminate () { this.maps.clear() }
}

/** As many workers as this machine can lend the map: some cores stay for the page, the
 * browser and whatever else runs. */
export const workerCount = (cores = globalThis.navigator?.hardwareConcurrency || 4) => Math.max(2, Math.min(8, cores - 2))

export class Pool {
  constructor ({ count = workerCount(), here = typeof Worker === 'undefined' } = {}) {
    this.count = here ? 1 : count
    this.here = here
    this.workers = []
    this.maps = new Map()
    this.next = 1
    this.start()
  }

  /** The workers are started before there is work, so that they have read their code by then. */
  start () {
    while (this.workers.length < this.count) this.workers.push(this.#worker())
  }

  #worker () {
    const worker = this.here ? new HereWorker() : new Worker(new URL('./prepare-worker.js', import.meta.url), { type: 'module' })
    // knows: map -> the results it holds; steps are given to a worker that has read its code
    const seat = { worker, ready: this.here, busy: null, knows: new Map() }
    worker.onmessage = ({ data }) => {
      if (data.ready) {
        seat.ready = true
        this.pump()
      } else this.#answer(seat, data)
    }
    worker.onerror = event => {
      event.preventDefault?.()
      if (!this.workers.includes(seat)) return // let go of already
      if (seat.ready) {
        const error = new Error(`a worker stopped: ${event.message || 'unknown reason'}`)
        for (const map of this.maps.values()) map.fail(error)
        return
      }
      // it never began: the others do without it
      this.workers.splice(this.workers.indexOf(seat), 1)
      if (!this.workers.length) this.#stayHere()
    }
    return seat
  }

  // the browser does not run the workers' code: the steps are run on the page
  #stayHere () {
    Object.assign(this, { here: true, count: 1 })
    this.start()
    this.pump()
  }

  /** The workers and their memory let go; `start` or the next step brings them back. */
  rest () {
    if ([...this.maps.values()].some(map => map.running.size)) return false
    for (const seat of this.workers) seat.worker.terminate()
    this.workers = []
    return true
  }

  /** The end of all maps and workers. */
  close () {
    for (const map of [...this.maps.values()]) map.close()
    for (const seat of this.workers) seat.worker.terminate()
    Object.assign(this, { workers: [], closed: true })
  }

  open (task, given) {
    const map = new Preparation(this, this.next++, task, given)
    this.maps.set(map.id, map)
    return map
  }

  #answer (seat, { map: id, step, results, error, ms }) {
    seat.busy = null
    const map = this.maps.get(id)
    if (map) {
      if (error) map.fail(new Error(error, { cause: step }))
      else map.take(step, results, ms)
    }
    this.pump()
  }

  /** Every free worker given the step that matters most, one whose reads it holds already
   * before another. */
  pump () {
    if (this.closed) return
    if (!this.workers.length && [...this.maps.values()].some(map => map.best())) this.start()
    for (;;) {
      const free = this.workers.filter(seat => seat.ready && !seat.busy)
      if (!free.length) return
      let best = null
      for (const map of this.maps.values()) {
        const step = map.best()
        if (step && (!best || step.rank > best.step.rank)) best = { map, step }
      }
      if (!best) return
      const { map, step } = best
      const missing = seat => step.after.reduce((n, name) => n + (seat.knows.get(map.id)?.has(name) ? 0 : map.size(name)), 0)
      const seat = free.map(s => [missing(s), s]).sort((a, b) => a[0] - b[0])[0][1]
      this.#send(seat, map, step)
    }
  }

  #send (seat, map, step) {
    const message = { map: map.id, step: step.name, given: {}, spent: [] }
    if (!seat.knows.has(map.id)) {
      seat.knows.set(map.id, new Set())
      message.task = map.task
    }
    const knows = seat.knows.get(map.id)
    const blocks = []
    for (const name of step.after) {
      if (knows.has(name)) continue
      message.given[name] = map.results.get(name)
      if (map.lastRead(name, step)) {
        const { sent, blocks: own } = handOver(message.given[name])
        message.given[name] = sent
        message.spent.push(name)
        blocks.push(...own)
      } else knows.add(name)
    }
    message.drop = [...knows].filter(name => !map.results.has(name))
    if (!this.here) {
      // what no step waited for will read is not held in every thread; it is given again if need be
      const read = new Set(step.after)
      for (const other of map.wanted.values()) if (other.name !== step.name) for (const name of other.after) read.add(name)
      for (const name of knows) if (map.results.has(name) && !read.has(name)) message.drop.push(name)
    }
    for (const name of message.drop) knows.delete(name)
    seat.busy = step.name
    map.running.add(step.name)
    seat.worker.postMessage(message, blocks)
    map.sent(step)
  }

  forget (map) {
    this.maps.delete(map.id)
    for (const seat of this.workers) {
      if (seat.knows.delete(map.id)) seat.worker.postMessage({ map: map.id, end: true })
    }
  }
}

/** One map being prepared. */
export class Preparation {
  constructor (pool, id, task, given) {
    Object.assign(this, { pool, id, task })
    this.plan = planSteps(task)
    this.results = new Map(Object.entries(given))
    this.sizes = new Map()
    this.wanted = new Map() // step name -> { step, rank }, not yet begun
    this.running = new Set()
    this.kept = new Set() // results the page asked for
    this.waits = []
    this.times = {}
    this.done = 0
    this.error = null
  }

  get (name) {
    if (!this.results.has(name)) throw new Error(`${name} is not prepared`)
    return this.results.get(name)
  }

  has (name) { return this.results.has(name) }

  size (name) {
    if (!this.sizes.has(name)) this.sizes.set(name, bytesOf(this.results.get(name)))
    return this.sizes.get(name)
  }

  /** Resolves when all of `names` are there. Of what is asked for, the higher `urgent` comes
   * first; asking again for the same raises it. `tell(share)`: how much of it is done. */
  want (names, urgent = 0, tell = null) {
    if (this.error) return Promise.reject(this.error)
    const cost = new Map()
    const visit = (name, rest) => {
      if (this.results.has(name)) return
      const step = this.plan.steps.get(this.plan.giver.get(name))
      if (!step) throw new Error(`no step gives ${name}`)
      const rank = rest + step.cost
      cost.set(step.name, step.cost)
      if (this.running.has(step.name)) return
      const entry = this.wanted.get(step.name)
      if (entry && entry.rank >= rank) return
      // the longer the way that begins with a step, the sooner it runs
      this.wanted.set(step.name, { name: step.name, after: step.after, rank, step })
      for (const read of step.after) visit(read, rank)
    }
    for (const name of names) {
      this.kept.add(name)
      visit(name, urgent * 1e6)
    }
    return new Promise((resolve, reject) => {
      const all = [...cost.values()].reduce((a, b) => a + b, 0)
      this.waits.push({ names, resolve, reject, tell, cost, all })
      this.#settle()
      this.pool.pump()
    })
  }

  best () {
    let best = null
    for (const entry of this.wanted.values()) {
      if ((!best || entry.rank > best.rank) && entry.after.every(name => this.results.has(name))) best = entry
    }
    return best
  }

  // whether nobody reads a result after this step, so that it can be handed over
  lastRead (name, step) {
    if (this.kept.has(name)) return false
    const giver = this.plan.steps.get(this.plan.giver.get(name))
    return Boolean(giver?.once) && ![...this.wanted.values()].some(other => other.name !== step.name && other.after.includes(name))
  }

  sent (entry) {
    this.wanted.delete(entry.name)
    for (const name of entry.after) {
      if (this.lastRead(name, entry)) {
        this.results.delete(name)
        this.sizes.delete(name)
      }
    }
  }

  take (step, results, ms) {
    this.running.delete(step)
    this.times[step] = Math.round(ms)
    for (const [name, value] of Object.entries(results)) this.results.set(name, value)
    this.#settle()
  }

  #settle () {
    this.waits = this.waits.filter(wait => {
      const { names, resolve, tell, cost, all } = wait
      if (tell) {
        let left = 0
        for (const [name, c] of cost) if (this.wanted.has(name) || this.running.has(name)) left += c
        tell(all ? 1 - left / all : 1)
      }
      if (!names.every(name => this.results.has(name))) return true
      resolve(this)
      return false
    })
  }

  fail (error) {
    this.error = error
    this.wanted.clear()
    this.running.clear()
    for (const { reject } of this.waits.splice(0)) reject(error)
  }

  /** Lets go of all results but those `keep` names; what is wanted again is worked out again. */
  release (keep) {
    for (const name of [...this.results.keys()]) {
      if (keep(name)) continue
      this.results.delete(name)
      this.sizes.delete(name)
      this.kept.delete(name)
    }
  }

  close () {
    this.fail(new Error('the map was closed'))
    this.results.clear()
    this.pool.forget(this)
  }
}
