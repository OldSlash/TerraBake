// The workers a map is prepared in, and the order of its steps (prepare.js). The page asks
// for results by their names and is told when they are there; whatever several looks share
// is worked out once. Without workers (Node, or a browser that refuses them) the steps run
// on the page itself, one after another.
import { StepRunner, copied, handOver, planSteps, readOnce } from './prepare.js'
import { freeBut } from './free.js'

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

/** As many workers as this machine can lend the map. Each has a heap of its own, 30 to 60 megabytes
 * while it works, which the browser does not give back when it ends; five open a map about
 * as soon as eight of the kind that kept their rows as objects did. */
export const workerCount = (cores = globalThis.navigator?.hardwareConcurrency || 4) => Math.max(2, Math.min(4, cores - 2))

// What somebody waits for has at least this rank (`want`); for the rest one worker is enough, whose heap is
// all it costs.
const URGENT = 1e6
const AT_LEISURE = 1
// Less than this has what is made ahead of any wish. Of that one step runs at a time and by itself, even where two workers
// are there at leisure for what comes before it (`layAside`): each that works at it holds the city's layers.
const UNASKED = 1e4
// How far ahead the workers are given steps.
const AHEAD_MS = 150

export class Pool {
  /** `leisure`: how many work at what nobody waits for, at most. */
  constructor ({ count = workerCount(), leisure = AT_LEISURE, here = typeof Worker === 'undefined' } = {}) {
    this.count = here ? 1 : count
    this.leisure = leisure
    this.here = here
    this.workers = []
    this.maps = new Map()
    this.next = 1
    this.ahead = null // ms, for as long as `feed` runs
    this.limit = Infinity // fewer workers than that for a while: each has a heap of its own
    this.start()
  }

  /** The workers are started before there is work, so that they have read their code by then; `count`: no
   * more than so many. */
  start (count = this.count) {
    while (this.workers.length < Math.min(count, this.count, this.limit)) this.workers.push(this.#worker())
  }

  #worker () {
    const worker = this.here ? new HereWorker() : new Worker(new URL('./prepare-worker.js', import.meta.url), { type: 'module' })
    // knows: map -> the results it holds; steps are given to a worker that has read its code
    // `steps`: name -> cost of those it was given and has not answered; `due`: about when it is through with them;
    // `did`: the names of those it has done; `keeps`: step -> what it keeps here of its results for the one that
    // follows it, by map; `relief`: the seat that takes its place when it is through
    const seat = { worker, ready: this.here, steps: new Map(), due: 0, knows: new Map(), did: new Set(), keeps: new Map(), relief: null }
    worker.onmessage = ({ data }) => {
      if (data.ready) {
        seat.ready = true
        this.pump()
      } else this.#answer(seat, data)
    }
    worker.onerror = event => {
      event.preventDefault?.()
      if (!this.workers.includes(seat)) {
        // let go of already, or to take another's place, which stays then
        for (const other of this.workers) if (other.relief === seat) other.relief = null
        return
      }
      if (seat.ready) {
        const error = new Error(`a worker stopped: ${event.message || 'unknown reason'}`)
        for (const map of this.maps.values()) map.fail(error)
        return
      }
      // it never began: the others do without it
      this.workers.splice(this.workers.indexOf(seat), 1)
      this.count = Math.max(1, this.count - 1)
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
    for (const { worker, relief } of this.workers) {
      this.here ? worker.terminate() : worker.postMessage({ leave: true })
      relief?.worker.terminate()
    }
    this.workers = []
    return true
  }

  /** The end of all maps and workers. */
  close () {
    for (const map of [...this.maps.values()]) map.close()
    for (const seat of this.workers) {
      seat.worker.terminate()
      seat.relief?.worker.terminate()
    }
    Object.assign(this, { workers: [], closed: true })
  }

  open (task, given) {
    const map = new Preparation(this, this.next++, task, given)
    this.maps.set(map.id, map)
    return map
  }

  #answer (seat, { map: id, step, results, error, kind, ms }) {
    seat.steps.delete(step)
    seat.did.add(step)
    if (seat.relief && !seat.steps.size) {
      const at = this.workers.indexOf(seat)
      if (at >= 0) {
        this.workers[at] = seat.relief
        seat.worker.postMessage({ leave: true })
      }
    }
    seat.due = performance.now() + [...seat.steps.values()].reduce((a, b) => a + b, 0)
    const map = this.maps.get(id)
    const keep = seat.keeps.get(`${id} ${step}`)
    seat.keeps.delete(`${id} ${step}`)
    if (map) {
      // a step sent before what it reads was there fails with the one that was to make that
      if (error) map.error || map.fail(Object.assign(new Error(error, { cause: step }), kind))
      else {
        // unless the step that follows had it for itself
        for (const name of keep ?? []) if (!map.early.has(name) && map.readers(name).length) seat.knows.get(id)?.add(name)
        map.take(step, results, ms)
      }
    }
    this.pump()
    this.#retire()
  }

  // A worker with nothing left to do ends while the others finish the last steps, and what it holds goes with it.
  #retire () {
    if (this.here) return
    const left = [...this.maps.values()].flatMap(map => [...map.wanted.values()])
    if (left.length && (this.leisure === 1 || left.some(step => step.rank >= UNASKED))) return
    const idle = this.workers.filter(seat => seat.ready && !seat.steps.size)
    if (idle.length === this.workers.length) {
      if (!left.length) return // `rest` ends them all
      idle.pop()
    }
    for (const { worker } of idle) worker.postMessage({ leave: true })
    this.workers = this.workers.filter(seat => !idle.includes(seat))
  }

  /** Every free worker given the step that matters most, one whose reads it holds already
   * before another. */
  /** Steps for so many ms to each worker, whatever is left after: the page is about to stand still, and hands out
   * none meanwhile. */
  feed (ms) {
    this.ahead = ms
    this.pump()
    this.ahead = null
  }

  // A step that follows another goes to the thread that has that one in hand, as soon as all else it reads is there: it
  // begins with what the thread made itself, though the page may stand still by then.
  #follow () {
    if (this.here) return
    for (const map of this.maps.values()) {
      const next = () => {
        for (const entry of map.wanted.values()) {
          const { follows } = entry.step
          if (!follows || !map.running.has(follows)) continue
          const seat = this.workers.find(({ keeps }) => keeps.has(`${map.id} ${follows}`))
          // what this one follows may follow another itself
          const own = seat && map.before(entry.name).flatMap(name => seat.keeps.get(`${map.id} ${name}`) ?? [])
          if (own && !seat.relief && entry.after.every(name => map.results.has(name) || own.includes(name))) return [seat, entry]
        }
        return null
      }
      // one that goes ahead may have one that follows it
      for (let found = next(); found; found = next()) this.#send(found[0], map, found[1])
    }
  }

  pump () {
    if (this.closed) return
    this.#follow()
    const next = [...this.maps.values()].map(map => map.best()).filter(Boolean)
    // no more workers than there are steps left: each reads all the code
    if (next.length) this.start(next.some(step => step.rank >= URGENT) ? [...this.maps.values()].reduce((n, map) => n + map.wanted.size, 0) : next.some(step => step.rank >= UNASKED) ? this.leisure : AT_LEISURE)
    for (;;) {
      let best = null
      for (const map of this.maps.values()) {
        const step = map.best()
        if (step && (!best || step.rank > best.step.rank)) best = { map, step }
      }
      if (!best) return
      if (this.leisure > 1 && best.step.rank < UNASKED && this.workers.some(seat => seat.steps.size)) return
      let free = this.workers.filter(seat => seat.ready && !seat.steps.size && !seat.relief)
      if (!free.length) {
        // The page may be busy for a while, making meshes or giving shaders to the driver: so that no worker
        // stands idle then, the one that is through first is given steps for a moment ahead, as long as somebody
        // waits and there is more to do than there are workers.
        if (this.here || !(this.ahead || this.#more())) return
        const ready = this.workers.filter(seat => seat.ready && !seat.relief && !this.#awaited(seat, best.step.rank))
        if (!ready.length) return
        const first = Math.min(...ready.map(seat => seat.due))
        if (!(first < performance.now() + (this.ahead ?? AHEAD_MS))) return
        free = ready.filter(seat => seat.due === first)
      }
      const { map, step } = best
      const missing = seat => step.after.reduce((n, name) => n + (seat.knows.get(map.id)?.has(name) ? 0 : map.size(name)), 0)
      const seat = free.find(s => step.step.follows && s.did.has(step.step.follows)) ?? free.map(s => [missing(s), s]).sort((a, b) => a[0] - b[0])[0][1]
      this.#send(seat, map, step)
    }
  }

  // Whether a step that matters more than `rank` waits for nothing but what this worker has in hand, or follows that and waits for what others
  // have in hand besides: it is to begin as soon as that is there, not behind what the worker was given ahead.
  #awaited (seat, rank) {
    for (const map of this.maps.values()) {
      for (const entry of map.wanted.values()) {
        if (entry.rank <= rank) continue
        const missing = entry.after.filter(name => !map.results.has(name))
        if (!missing.length) continue
        const held = seat.steps.has(entry.step.follows) ? map.running : seat.steps
        if (missing.every(name => held.has(map.plan.giver.get(name)))) return true
      }
    }
    return false
  }

  // whether more steps that somebody waits for could begin now than there are workers
  #more () {
    let n = 0
    for (const map of this.maps.values()) for (const { after, rank } of map.wanted.values()) if (rank >= URGENT && after.every(name => map.results.has(name))) n++
    return n > this.workers.length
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
      if (!map.results.has(name)) {
        // the step before it in this thread makes it
        if (map.lastRead(name, step)) message.spent.push(name)
        else knows.add(name)
        continue
      }
      if (knows.has(name)) continue
      message.given[name] = map.results.get(name)
      if (map.lastRead(name, step)) {
        const { sent, blocks: own } = handOver(message.given[name])
        message.given[name] = sent
        message.spent.push(name)
        blocks.push(...own)
      } else {
        knows.add(name)
        if (this.here) continue
        const { sent, blocks: own } = copied(message.given[name])
        message.given[name] = sent
        blocks.push(...own)
      }
    }
    // (nor what a step in some thread's hands is making: the page has that later than the thread that keeps it)
    message.drop = [...knows].filter(name => !map.results.has(name) && !map.running.has(map.plan.giver.get(name)))
    if (!this.here) {
      // what no step waited for will read is not held in every thread; it is given again if need be
      const read = new Set(step.after)
      for (const other of map.wanted.values()) if (other.name !== step.name) for (const name of other.after) read.add(name)
      for (const name of knows) if (map.results.has(name) && !read.has(name)) message.drop.push(name)
    }
    for (const name of message.drop) knows.delete(name)
    const keep = this.here ? [] : [...map.wanted.values()].flatMap(other => (map.before(other.name).includes(step.name) ? other.after : [])).filter(name => (step.step.gives ?? [step.name]).includes(name))
    if (keep.length) {
      message.keep = [...new Set(keep)]
      seat.keeps.set(`${map.id} ${step.name}`, message.keep)
    }
    seat.steps.set(step.name, step.step.cost)
    // begun now, to have read its code by then; where there is much left to do
    if (step.step.last && !this.here && map.wanted.size > this.workers.length) seat.relief = this.#worker()
    seat.due = Math.max(seat.due, performance.now()) + step.step.cost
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

const TAKEN = {}

// What puts parts together goes before the rest: it is short, and until then the parts lie on the page.
const JOINS = 1e5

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
    this.aside = new Set() // results to lay aside
    this.early = new Set() // results that a thread keeps for itself: their last reader was sent before they were there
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

  /** Whether some of `names` are worked out from what the page gave and has let go of (`give`). */
  lacks (names) {
    const seen = new Set()
    const visit = name => {
      if (seen.has(name) || this.results.has(name)) return false
      seen.add(name)
      const step = this.plan.steps.get(this.plan.giver.get(name))
      return step ? !this.running.has(step.name) && step.after.some(visit) : true
    }
    return names.some(visit)
  }

  /** Whether nothing is worked out or waited for. */
  get idle () { return !this.wanted.size && !this.running.size }

  /** Those results another map of the same files can be given (by their names): { name: result }. Only
   * such as more than one step may read, which no thread is ever given for good. */
  shared (which) {
    const own = ([name, value]) => which(name) && value && value !== TAKEN && !readOnce(this.plan.steps.get(this.plan.giver.get(name)), name)
    return Object.fromEntries([...this.results].filter(own))
  }

  /** What the page gives, as with `open`, once more. */
  give (given) { for (const [name, value] of Object.entries(given)) this.results.set(name, value) }

  /** Resolves when all of `names` are there. Of what is asked for, the higher `urgent` comes
   * first; asking again for the same raises it. `tell(share)`: how much of it is done. */
  want (names, urgent = 0, tell = null) {
    if (this.error) return Promise.reject(this.error)
    for (const name of names) this.kept.add(name)
    const cost = this.#ask(names, urgent)
    return new Promise((resolve, reject) => {
      const all = [...cost.values()].reduce((a, b) => a + b, 0)
      this.waits.push({ names, resolve, reject, tell, cost, all })
      this.#settle()
      this.pool.pump()
    })
  }

  /** Has those steps still to be sent that `which` names, and all before them, run as soon as `urgent` says. */
  hasten (which, urgent) {
    for (const { name, step } of [...this.wanted.values()]) if (which(name)) this.#ask([step.gives?.[0] ?? name], urgent)
  }

  // Asks for the steps that make `names`, and all before them, unless they run already: step -> cost of them.
  #ask (names, urgent) {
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
      const joins = step.after.some(read => this.plan.steps.get(this.plan.giver.get(read))?.once === true)
      this.wanted.set(step.name, { name: step.name, after: step.after, rank, step, joins })
      for (const read of step.after) visit(read, rank)
    }
    for (const name of names) visit(name, urgent * 1e6)
    return cost
  }

  best () {
    let best = null
    let most = 0
    for (const entry of this.wanted.values()) {
      const rank = entry.rank + (entry.joins ? JOINS : 0)
      if ((!best || rank > most) && entry.after.every(name => this.results.has(name))) [best, most] = [entry, rank]
    }
    return best
  }

  // whether nobody reads a result after this step, so that it can be handed over
  lastRead (name, step) {
    if (this.kept.has(name)) return false
    const giver = this.plan.steps.get(this.plan.giver.get(name))
    return readOnce(giver, name) && !this.readers(name, step.name).length
  }

  /** The steps a step follows in their thread: the one before it, the one that follows, and so on. */
  before (name) {
    const out = []
    for (let on = this.plan.steps.get(name)?.follows; on; on = this.plan.steps.get(on)?.follows) out.push(on)
    return out
  }

  /** The steps still to be sent that read a result, but for the one named. */
  readers (name, but) { return [...this.wanted.values()].filter(other => other.name !== but && other.after.includes(name)) }

  sent (entry) {
    this.wanted.delete(entry.name)
    for (const name of entry.after) {
      if (!this.lastRead(name, entry)) continue
      if (!this.results.has(name)) {
        this.early.add(name)
        continue
      }
      const value = this.results.get(name)
      this.results.delete(name)
      this.sizes.delete(name)
      // Handed over it holds nothing any more; a thread that had a copy of it was not sent it again, and then it
      // would lie here until the page's collector comes. What the same step gave may share a block with it.
      if (!this.pool.here) freeBut((this.plan.steps.get(this.plan.giver.get(name)).gives ?? []).map(other => this.results.get(other)), value)
    }
  }

  take (step, results, ms) {
    this.running.delete(step)
    this.times[step] = Math.round(ms)
    const read = []
    for (const [name, value] of Object.entries(results)) {
      if (this.early.delete(name) && !this.kept.has(name) && !this.readers(name).length) read.push(value)
      else this.results.set(name, value)
    }
    if (read.length) freeBut(Object.keys(results).map(name => this.results.get(name)), ...read)
    this.#lay()
    this.offer()
    this.#settle()
  }

  /** What the page asked for and no other step will read is given to it as soon as it is there, by
   * `taker(name)`, which returns whether it took all of it: then it is let go of here. */
  offer () {
    if (!this.taker) return
    for (const name of this.kept) {
      if (!this.results.has(name) || this.results.get(name) === TAKEN) continue
      if ([...this.wanted.values()].some(other => other.after.includes(name))) continue
      if (this.taker(name)) this.results.set(name, TAKEN)
    }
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
    this.early.clear()
    for (const { reject } of this.waits.splice(0)) reject(error)
  }

  /** Lets go of all results but those `keep` names; what is wanted again is worked out again. What somebody
   * waits for stays, and what a step still to run reads: nothing would work it out a second time. */
  release (keep) {
    const awaited = new Set([...this.waits.flatMap(wait => wait.names), ...[...this.wanted.values()].flatMap(step => step.after)])
    for (const name of [...this.results.keys()]) {
      if (awaited.has(name) || keep(name)) continue
      this.results.delete(name)
      this.sizes.delete(name)
      this.kept.delete(name)
    }
  }

  /** Lays results aside that the page itself does not read: pressed by a thread (`laid/...`) and kept by the browser,
   * not by the page; a thread that needs one reads it for itself (prepare.js `receive`). Comes before all that
   * nobody waits for. Resolves when all are. */
  layAside (names) {
    if (this.pool.here) return Promise.resolve()
    const there = names.filter(name => this.results.get(name) && !this.results.get(name).blob)
    this.aside = new Set(there)
    return this.want(there.map(name => `laid/${name}`), 0.02)
  }

  #lay () {
    for (const name of this.aside) {
      const small = this.results.get(`laid/${name}`)
      if (!small) continue
      this.aside.delete(name)
      const value = this.results.get(name)
      this.results.set(name, { shape: small.shape, blob: new Blob([small.bytes]), pressed: !small.plain })
      this.results.set(`laid/${name}`, TAKEN)
      this.sizes.delete(name)
      // another map of the same files may hold it too (`shared`): the terrain switched
      freeBut([...this.pool.maps.values()].map(map => [...map.results.values()]), value, small)
    }
  }

  close () {
    this.fail(new Error('the map was closed'))
    this.results.clear()
    this.pool.forget(this)
  }
}
