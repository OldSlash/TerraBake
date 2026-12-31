// A host of the browser build for the tests: the files in memory, the network a function of the
// test, the clock the test's own. docs/browser-bake.md describes what a page has to give; this is
// that without storage and without speed. This file is also the helper of a module with threads,
// when it runs as a worker.
import { writeSync } from 'node:fs'
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads'

const ERRNO = { BADF: 8, EXIST: 20, INVAL: 28, ISDIR: 31, NOENT: 44, NOTDIR: 54, NOTEMPTY: 55 }
const encoder = new TextEncoder()
const decoder = new TextDecoder()

/** A tree of files in memory; paths are relative to its root, with `/`. */
export class Files {
  root = this.#folder()
  static #ids = 1

  #folder () { return { id: Files.#ids++, entries: new Map() } }
  #file (bytes) { return { id: Files.#ids++, bytes, length: bytes.length } }

  static #names (path) {
    const names = []
    for (const name of path.split('/')) {
      if (name === '..') names.pop()
      else if (name && name !== '.') names.push(name)
    }
    return names
  }

  /** The node at a path from a folder, or undefined. */
  find (path, node = this.root) {
    for (const name of Files.#names(path)) node = node?.entries?.get(name)
    return node
  }

  /** The entries of the folder a path lies in, and the path's last name. */
  place (path, from) {
    const names = Files.#names(path)
    const name = names.pop()
    return [name && this.find(names.join('/'), from)?.entries, name]
  }

  put (path, bytes) {
    const names = Files.#names(path)
    const name = names.pop()
    let node = this.root
    for (const part of names) {
      if (!node.entries.has(part)) node.entries.set(part, this.#folder())
      node = node.entries.get(part)
    }
    node.entries.set(name, this.#file(bytes))
  }

  read (path) {
    const node = this.find(path)
    return node?.bytes?.subarray(0, node.length)
  }

  /** A new file or folder at a path from a folder, or undefined where its folder is missing. */
  make (path, from, folder = false) {
    const [entries, name] = this.place(path, from)
    entries?.set(name, folder ? this.#folder() : this.#file(new Uint8Array(0)))
    return entries?.get(name)
  }

  /** The paths of the files under a folder, sorted. */
  list (path = '', node = this.find(path)) {
    const found = []
    for (const [name, child] of node?.entries ?? []) {
      const at = path ? `${path}/${name}` : name
      if (child.entries) found.push(...this.list(at, child))
      else found.push(at)
    }
    return found.sort()
  }
}

class Exit extends Error {
  constructor (code) { super(`exit ${code}`); this.code = code }
}

/** The functions the module takes: WASI over `files`, and the page's own under `terrabake`. */
function functions (files, args, page, result) {
  let memory
  const view = () => new DataView(memory.buffer)
  const bytes = (at, length) => new Uint8Array(memory.buffer, at, length)
  const text = (at, length) => decoder.decode(bytes(at, length).slice())
  // the three standard streams, then the one folder a program finds open
  const open = [{ out: 'in' }, { out: 'out' }, { out: 'err' }, { node: files.root }]
  const strings = [args.map(a => encoder.encode(a + '\0')), []]
  let answer = null

  const sizes = list => (count, size) => {
    view().setUint32(count, list.length, true)
    view().setUint32(size, list.reduce((n, s) => n + s.length, 0), true)
    return 0
  }
  const values = list => (pointers, at) => {
    list.forEach((s, i) => {
      view().setUint32(pointers + 4 * i, at, true)
      bytes(at, s.length).set(s)
      at += s.length
    })
    return 0
  }
  const kind = node => node.entries ? 3 : 4
  const status = (node, at) => {
    bytes(at, 64).fill(0)
    view().setBigUint64(at + 8, BigInt(node.id), true)
    view().setUint8(at + 16, kind(node))
    view().setBigUint64(at + 24, 1n, true)
    view().setBigUint64(at + 32, BigInt(node.length ?? 0), true)
    return 0
  }
  /** The buffers of a read or a write. */
  const parts = (at, count) => Array.from({ length: count }, (_, i) =>
    bytes(view().getUint32(at + 8 * i, true), view().getUint32(at + 8 * i + 4, true)))
  const append = (file, data) => {
    const { node } = file
    const end = file.at + data.length
    if (end > node.bytes.length) {
      const larger = new Uint8Array(Math.max(end, node.bytes.length * 2, 1024))
      larger.set(node.bytes.subarray(0, node.length))
      node.bytes = larger
    }
    node.bytes.set(data, file.at)
    file.at = end
    node.length = Math.max(node.length, end)
  }

  const wasi = {
    args_sizes_get: sizes(strings[0]),
    args_get: values(strings[0]),
    environ_sizes_get: sizes(strings[1]),
    environ_get: values(strings[1]),
    // the time goes on between two looks at it, or a wait for it would not end
    clock_time_get (_id, _precision, at) {
      page.clock.ms += 0.001
      view().setBigUint64(at, BigInt(Math.round(page.clock.ms * 1e6)), true)
      return 0
    },
    // the only subscription of the baker is a pause: the test's clock jumps over it
    poll_oneoff (subscriptions, events, count, written) {
      page.clock.ms += Number(view().getBigUint64(subscriptions + 24, true)) / 1e6
      bytes(events, 32 * count).fill(0)
      bytes(events, 8).set(bytes(subscriptions, 8).slice())
      view().setUint32(written, 1, true)
      return 0
    },
    // a view of shared memory takes no random bytes itself
    random_get (at, length) { bytes(at, length).set(crypto.getRandomValues(new Uint8Array(length))); return 0 },
    sched_yield: () => 0,
    proc_exit (code) { throw new Exit(code) },
    fd_prestat_get (fd, at) {
      if (fd !== 3) return ERRNO.BADF
      view().setUint32(at, 0, true)
      view().setUint32(at + 4, 1, true)
      return 0
    },
    fd_prestat_dir_name (_fd, at) { bytes(at, 1)[0] = 46; return 0 },
    fd_fdstat_get (fd, at) {
      if (!open[fd]) return ERRNO.BADF
      bytes(at, 24).fill(0)
      view().setUint8(at, open[fd].node ? kind(open[fd].node) : 2)
      view().setBigUint64(at + 8, 0x1fffffffn, true)
      view().setBigUint64(at + 16, 0x1fffffffn, true)
      return 0
    },
    fd_filestat_get: (fd, at) => open[fd]?.node ? status(open[fd].node, at) : ERRNO.BADF,
    fd_close (fd) {
      if (!open[fd]) return ERRNO.BADF
      open[fd] = undefined
      return 0
    },
    fd_seek (fd, offset, from, at) {
      const file = open[fd]
      if (!file?.node) return ERRNO.BADF
      file.at = Number(offset) + [0, file.at, file.node.length][from]
      view().setBigUint64(at, BigInt(file.at), true)
      return 0
    },
    fd_read (fd, buffers, count, at) {
      const file = open[fd]
      if (!file) return ERRNO.BADF
      if (file.node?.entries) return ERRNO.ISDIR
      let n = 0
      for (const to of file.node ? parts(buffers, count) : []) {
        const part = file.node.bytes.subarray(file.at, Math.min(file.at + to.length, file.node.length))
        to.set(part)
        file.at += part.length
        n += part.length
      }
      view().setUint32(at, n, true)
      return 0
    },
    fd_write (fd, buffers, count, at) {
      const file = open[fd]
      if (!file) return ERRNO.BADF
      let n = 0
      for (const from of parts(buffers, count)) {
        if (file.node) append(file, from)
        else result[file.out] += decoder.decode(from.slice())
        n += from.length
      }
      view().setUint32(at, n, true)
      return 0
    },
    fd_readdir (fd, at, length, cookie, written) {
      const file = open[fd]
      if (!file?.node?.entries) return ERRNO.NOTDIR
      // the entries as they were when the reading began: the baker removes some meanwhile
      file.listing ??= [...file.node.entries]
      let used = 0
      for (let i = Number(cookie); i < file.listing.length && used < length; i++) {
        const [name, node] = file.listing[i]
        const encoded = encoder.encode(name)
        const entry = new Uint8Array(24 + encoded.length)
        const head = new DataView(entry.buffer)
        head.setBigUint64(0, BigInt(i + 1), true)
        head.setBigUint64(8, BigInt(node.id), true)
        head.setUint32(16, encoded.length, true)
        head.setUint8(20, kind(node))
        entry.set(encoded, 24)
        const part = entry.subarray(0, length - used)
        bytes(at + used, part.length).set(part)
        used += part.length
      }
      view().setUint32(written, used, true)
      return 0
    },
    // a path is relative to an open folder: the removal of a tree walks it so
    path_open (base, _follow, at, length, how, _rights, _inherited, flags, to) {
      const path = text(at, length)
      let node = files.find(path, open[base].node)
      const [create, folder, exclusive, truncate] = [1, 2, 4, 8].map(bit => how & bit)
      if (node && exclusive) return ERRNO.EXIST
      if (node && folder && !node.entries) return ERRNO.NOTDIR
      if (!node && create) node = files.make(path, open[base].node)
      if (!node) return ERRNO.NOENT
      if (truncate) [node.bytes, node.length] = [new Uint8Array(0), 0]
      const fd = open.indexOf(undefined, 4)
      const slot = fd < 0 ? open.length : fd
      open[slot] = { node, at: flags & 1 ? node.length : 0 }
      view().setUint32(to, slot, true)
      return 0
    },
    path_filestat_get (base, _follow, at, length, to) {
      const node = files.find(text(at, length), open[base].node)
      return node ? status(node, to) : ERRNO.NOENT
    },
    path_create_directory (base, at, length) {
      const path = text(at, length)
      const { node } = open[base]
      if (files.find(path, node)) return ERRNO.EXIST
      return files.make(path, node, true) ? 0 : ERRNO.NOENT
    },
    path_unlink_file (base, at, length) {
      const [entries, name] = files.place(text(at, length), open[base].node)
      if (!entries?.has(name)) return ERRNO.NOENT
      if (entries.get(name).entries) return ERRNO.ISDIR
      entries.delete(name)
      return 0
    },
    path_remove_directory (base, at, length) {
      const [entries, name] = files.place(text(at, length), open[base].node)
      const node = entries?.get(name)
      if (!node) return ERRNO.NOENT
      if (!node.entries) return ERRNO.NOTDIR
      if (node.entries.size) return ERRNO.NOTEMPTY
      entries.delete(name)
      return 0
    },
    path_rename (base, at, length, toBase, toAt, toLength) {
      const [from, name] = files.place(text(at, length), open[base].node)
      const [to, newName] = files.place(text(toAt, toLength), open[toBase].node)
      if (!from?.has(name) || !to) return ERRNO.NOENT
      const node = from.get(name)
      if (to.get(newName)?.entries?.size) return ERRNO.NOTEMPTY
      from.delete(name)
      to.set(newName, node)
      return 0
    }
  }
  const terrabake = {
    http_get (url, urlLength, range, rangeLength) {
      const asked = { url: text(url, urlLength), range: text(range, rangeLength) }
      result.requests.push(asked)
      answer = page.answer(asked)
      return answer?.status ?? 0
    },
    http_body_len: () => answer.body.length,
    http_body_take (to) { bytes(to, answer.body.length).set(answer.body) },
    http_header (name, nameLength, to, room) {
      const value = answer.headers?.[text(name, nameLength).toLowerCase()]
      if (value === undefined) return -1
      const encoded = encoder.encode(value)
      bytes(to, Math.min(room, encoded.length)).set(encoded.subarray(0, room))
      return encoded.length
    },
    progress (done, total) { result.progress.push([done, total]) }
  }
  return { imports: { wasi_snapshot_preview1: wasi, terrabake }, bind (m) { memory = m } }
}

/** The memory of a module with threads in pages of 64 KB: what it starts with and at most, 4 GB. */
const PAGES = { initial: 320, maximum: 65536 }
// the states of a helper, the first of its three numbers; the others are its thread's id and the
// address the module gives it
const [STARTING, READY, CALLED] = [0, 1, 2]

/**
 * The helpers of one command, each with an instance of the module over the shared memory, all
 * ready before the command starts: the thread that starts one waits and could not make it.
 */
async function helpers (module, memory, count, clock) {
  const all = []
  await Promise.all(Array.from({ length: count }, () => new Promise((resolve, reject) => {
    const call = new Int32Array(new SharedArrayBuffer(12))
    const worker = new Worker(new URL(import.meta.url), { workerData: { module, memory, call, clock } })
    worker.once('message', resolve)
    worker.on('error', reject)
    all.push({ worker, call })
  })))
  return {
    /** Give a waiting helper the thread to run: its id, or a negative number when none waits. */
    spawn (start) {
      const id = all.findIndex(h => Atomics.load(h.call, 0) === READY) + 1
      if (!id) return -1
      const { call } = all[id - 1]
      call[1] = id
      call[2] = start
      Atomics.store(call, 0, CALLED)
      Atomics.notify(call, 0)
      return id
    },
    started: () => all.filter(h => Atomics.load(h.call, 0) === CALLED).length,
    end: () => Promise.all(all.map(h => h.worker.terminate()))
  }
}

/** A helper: it only computes, so whatever else it asks of the page is a fault. */
async function help ({ module, memory, call, clock }) {
  const view = () => new DataView(memory.buffer)
  const bytes = (at, length) => new Uint8Array(memory.buffer, at, length)
  const given = {
    clock_time_get (_id, _precision, at) {
      view().setBigUint64(at, BigInt(Math.round((clock + performance.now()) * 1e6)), true)
      return 0
    },
    random_get (at, length) {
      bytes(at, length).set(crypto.getRandomValues(new Uint8Array(length)))
      return 0
    },
    sched_yield: () => 0,
    // an error made here asks for the environment, which holds nothing
    environ_sizes_get (count, size) {
      view().setUint32(count, 0, true)
      view().setUint32(size, 0, true)
      return 0
    },
    environ_get: () => 0,
    // what a thread that fails says before it stops
    fd_write (fd, buffers, count, at) {
      let n = 0
      for (let i = 0; i < count; i++) {
        const length = view().getUint32(buffers + 8 * i + 4, true)
        writeSync(2, bytes(view().getUint32(buffers + 8 * i, true), length).slice())
        n += length
      }
      view().setUint32(at, n, true)
      return 0
    }
  }
  const imports = { env: { memory } }
  for (const { module: from, name, kind } of WebAssembly.Module.imports(module)) {
    if (kind !== 'function') continue
    imports[from] ??= {}
    imports[from][name] = given[name] ?? (() => { throw new Error(`a helper called ${name}`) })
  }
  const { exports } = await WebAssembly.instantiate(module, imports)
  Atomics.store(call, 0, READY)
  parentPort.postMessage('ready')
  Atomics.wait(call, 0, READY)
  try {
    exports.wasi_thread_start(call[1], call[2])
  } catch (e) {
    // the command waits for this thread for ever: a page ends it, here the whole run ends
    writeSync(2, `a helper failed: ${e.stack}\n`)
    process.kill(process.pid)
  }
}
if (!isMainThread && workerData?.call) await help(workerData)

/**
 * Run one command of the module over `files`. `page` gives `answer({ url, range })`: an object
 * with `status`, `headers` (names in lower case) and `body`, or null for no answer; and `clock`,
 * whose `ms` is the time; for a module with threads `helpers`, how many wait for a thread (4). The
 * result has the exit code, both outputs, the requests, the progress, the bytes of the module's
 * memory and the threads it started.
 */
export async function run (module, files, args, page = {}) {
  const result = { code: 0, in: '', out: '', err: '', requests: [], progress: [], memory: 0 }
  const given = { answer: () => null, clock: { ms: Date.now() }, ...page }
  const { imports, bind } = functions(files, ['terrabake', ...args], given, result)
  const shared = WebAssembly.Module.imports(module).find(i => i.kind === 'memory')
  let threads
  if (shared) {
    const memory = new WebAssembly.Memory({ ...PAGES, shared: true })
    imports.env = { memory }
    imports.wasi = { 'thread-spawn': start => threads.spawn(start) }
  }
  // the first instance over a shared memory gets the place in it that its first thread needs,
  // so the helpers' come after it
  const instance = await WebAssembly.instantiate(module, imports)
  bind(instance.exports.memory)
  if (shared) threads = await helpers(module, imports.env.memory, page.helpers ?? 4, given.clock.ms)
  try {
    try {
      instance.exports._start()
    } catch (e) {
      // a module that fails says why before it stops
      if (e instanceof WebAssembly.RuntimeError) throw new Error(result.err, { cause: e })
      if (!(e instanceof Exit)) throw e
      result.code = e.code
    }
    result.memory = instance.exports.memory.buffer.byteLength
    result.threads = threads?.started() ?? 0
  } finally {
    await threads?.end()
  }
  return result
}
