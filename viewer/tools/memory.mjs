// How much memory one opened map takes at its peak: the page's process, the browser's graphics process
// and what the browser's other processes have grown by since the tab was empty, all at the moment they
// together hold the most, while the map opens, while it is flown over for ten seconds and while its three
// looks are chosen one after another and flown over for five seconds each. Of a set of tiles that is wider than its
// window also while the view moves on to another one: half a window farther, and to one that shares no tile.
//
//   node viewer/tools/memory.mjs --area tokyo
//   node viewer/tools/memory.mjs --area tokyo,boston --light --gpu high --rounds 3 --limit 800
//   node viewer/tools/memory.mjs --area bangkok --set data/baked/enhanced --light
//   options: --area <name>[,<name>]  --look natural|model|plain  --light (as on a telephone: &light=1,
//            390 x 844 at two pixels to a unit, touch)  --gpu low|high  --rounds 1
//            --rest 3 (seconds from the opening until it is moved)  --still (it is not moved)
//            --limit <MB> (exit 1 when an area is over it)  --base http://localhost:8000
//            --set <folder> (the area's set of tiles in that folder instead of its joined file; with its terrain, if it has any)
//            --page /viewer/index.html  --query <more of the address>  --browser <path>  --json
//
// Serve the repository first: terrabake serve --port 8000 (from the repository root).
// The first number of a line is the peak. On the built-in graphics (--gpu low) it is the private
// memory of the processes: all of it is the machine's own. A card with memory of its own (--gpu high)
// has what lies there charged to the graphics process as well, so there the number is what of the
// private memory lies in the machine's own (the private working set), and the whole is given beside it.
//
// The page's process is every one that draws pages and has ever held more than 48 MB: the empty ones a
// browser keeps for itself and its own extensions hold 17 to 27 and are not the map's. The memory is
// read every 2 ms from the counters Windows keeps of a process, by a small program PowerShell compiles
// in memory; a process that starts later is found within 50 ms. Windows only.

import { spawn } from 'node:child_process'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { findBrowser, openPage, startBrowser } from './cdp.mjs'

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
export const LOOKS = ['natural', 'model', 'plain']
export const SCREEN = { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false }
export const PHONE = { width: 390, height: 844, deviceScaleFactor: 2, mobile: true }

export function parseArgs (argv) {
  const args = { area: null, look: 'natural', light: false, still: false, gpu: 'low', rounds: 1, rest: 3, limit: null, base: 'http://localhost:8000', set: null, page: '/viewer/index.html', query: '', browser: null, json: false }
  for (let i = 0; i < argv.length; i++) {
    const name = argv[i].replace(/^--/, '')
    if (name === argv[i] || !Object.hasOwn(args, name)) throw new Error(`unknown option ${argv[i]}`)
    if (typeof args[name] === 'boolean') { args[name] = true; continue }
    if (i + 1 >= argv.length) throw new Error(`${argv[i]} needs a value`)
    args[name] = ['rounds', 'rest', 'limit'].includes(name) ? Number(argv[++i]) : argv[++i]
  }
  if (!args.area) throw new Error('give --area <name>')
  if (!LOOKS.includes(args.look)) throw new Error(`look must be one of ${LOOKS.join(', ')}`)
  if (!['high', 'low'].includes(args.gpu)) throw new Error('gpu must be high or low')
  if (!(args.rounds >= 1)) throw new Error('rounds must be 1 or more')
  if (!(args.rest >= 0)) throw new Error('rest must be a number of seconds')
  return args
}

/** The file of an area: its joined map, or its set of tiles in the folder `set`. */
export const fileOf = (area, set) => (set ? `/${set.replace(/^\/|\/$/g, '')}/${area}/set.json` : `/data/baked/${area}.city.parquet`)

/** `terrain`: whether the map has any. */
export const addressOf = (area, { base, page, look, light, query, set }, terrain = true) =>
  `${base}${page}?file=${fileOf(area, set)}&terrain=${terrain ? 1 : 0}${look === 'plain' ? '' : `&style=${look}`}${light ? '&light=1' : ''}${query ? '&' + query.replace(/^&/, '') : ''}`

/** One line of the sampler: the greatest sum since the line before and the state now, in MB. */
export function sampleOf (line) {
  const values = line.trim().split(' ').map(Number)
  if (values.length !== 14 || !values.every(Number.isFinite)) return null
  const three = at => ({ graphics: values[at], page: values[at + 1], browser: values[at + 2] })
  return { peak: three(0), ramPeak: three(3), now: three(6), ram: three(9), own: { graphics: values[12], page: values[13] } }
}

const sum = m => m.graphics + m.page + m.browser
/** A moment with what the browser's other processes held before the map taken off. */
export const since = (m, empty) => ({ ...m, browser: Math.max(0, m.browser - empty.browser) })
/** The greater of two moments, by all processes together. */
export const greater = (a, b) => (!a || sum(b) > sum(a) ? b : a)

/** The peak of a round, over opening, the flight and the looks: of the private memory, and of what of it
 * lies in the machine's own memory. */
export const privateOf = round => [round.opening, round.flight, round.looks, ...(round.moves ?? []).map(move => move.private)].filter(Boolean).reduce(greater, null)
export const ramOf = round => [round.openingRam, round.flightRam, round.looksRam, ...(round.moves ?? []).map(move => move.ram)].filter(Boolean).reduce(greater, null)
/** The number that is told and held against the limit: which of the two depends on the card. */
export const peakOf = (round, gpu) => Math.round(sum(gpu === 'low' ? privateOf(round) : ramOf(round)))

/** The round in the middle, by its peak. */
export const middle = (rounds, gpu) => [...rounds].sort((a, b) => peakOf(a, gpu) - peakOf(b, gpu))[(rounds.length - 1) >> 1]

const told = m => `${Math.round(sum(m))} (graphics ${Math.round(m.graphics)}, page ${Math.round(m.page)}, browser ${Math.round(m.browser)})`
/** One line of an area: the peak first. */
export function line (area, rounds, { light, gpu }) {
  const round = middle(rounds, gpu)
  const low = gpu === 'low'
  const [opening, flight, looks, rest] = low ? [round.opening, round.flight, round.looks, round.rest] : [round.openingRam, round.flightRam, round.looksRam, round.restRam]
  const moves = (round.moves ?? []).map(move => ` | ${move.name} ${told(low ? move.private : move.ram)} in ${(move.ms / 1000).toFixed(1)} s, ${move.read} of ${move.tiles} tiles read`).join('')
  return `peak ${peakOf(round, gpu)} MB | ${area}${light ? ', light' : ''}, ${low ? 'built-in graphics' : 'graphics card'} | opening ${told(opening)}${flight ? ` | flight ${told(flight)}` : ''} | three looks ${told(looks)}${moves} | at rest ${told(rest)} | ${low ? `of it in use ${told(ramOf(round))}` : `with the card's own ${told(privateOf(round))}`}${rounds.length > 1 ? ` | rounds ${rounds.map(r => peakOf(r, gpu)).join(', ')}` : ''}`
}

// Every process the browser starts, by its kind; the counters are read through a handle kept open,
// which takes a few microseconds. A line every 20 ms.
const SAMPLER = `
using System; using System.Collections.Generic; using System.Diagnostics; using System.Runtime.InteropServices; using System.Threading;
public static class Sampler {
  [StructLayout(LayoutKind.Sequential)] struct Counters { public uint cb, faults; public UIntPtr peakSet, set, peakPaged, paged, peakNon, non, pagefile, peakPagefile, priv, privateSet; public ulong shared; }
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] struct Entry { public uint size, usage, id; public IntPtr heap; public uint module, threads, parent; public int priority; public uint flags; [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 260)] public string file; }
  [DllImport("kernel32")] static extern IntPtr OpenProcess(uint access, bool inherit, uint id);
  [DllImport("kernel32")] static extern IntPtr CreateToolhelp32Snapshot(uint flags, uint id);
  [DllImport("kernel32", CharSet = CharSet.Unicode, EntryPoint = "Process32FirstW")] static extern bool First(IntPtr snapshot, ref Entry entry);
  [DllImport("kernel32", CharSet = CharSet.Unicode, EntryPoint = "Process32NextW")] static extern bool Next(IntPtr snapshot, ref Entry entry);
  [DllImport("kernel32")] static extern bool CloseHandle(IntPtr handle);
  [DllImport("psapi")] static extern bool GetProcessMemoryInfo(IntPtr process, out Counters counters, uint size);
  [DllImport("ntdll")] static extern int NtQueryInformationProcess(IntPtr process, int kind, IntPtr buffer, int size, out int length);
  [DllImport("winmm")] static extern uint timeBeginPeriod(uint ms);
  static string CommandLine(IntPtr process) { int length; IntPtr buffer = Marshal.AllocHGlobal(65536); try { return NtQueryInformationProcess(process, 60, buffer, 65536, out length) == 0 ? Marshal.PtrToStringUni(Marshal.ReadIntPtr(buffer, IntPtr.Size), Marshal.ReadInt16(buffer) / 2) : ""; } finally { Marshal.FreeHGlobal(buffer); } }
  class One { public IntPtr handle; public int kind; public double now, own, ram; }
  const double EMPTY = 48;
  static double MB(UIntPtr bytes) { return bytes.ToUInt64() / 1048576.0; }
  public static void Run(uint browser) {
    timeBeginPeriod(1);
    var all = new Dictionary<uint, One>(); var clock = Stopwatch.StartNew(); long found = -1000, told = 0; double g = 0, p = 0, o = 0, peak = -1, rg = 0, rp = 0, ro = 0, ramPeak = -1;
    var size = (uint)Marshal.SizeOf(typeof(Counters));
    while (true) {
      if (clock.ElapsedMilliseconds - found >= 50) {
        found = clock.ElapsedMilliseconds;
        var snapshot = CreateToolhelp32Snapshot(2, 0); var e = new Entry(); e.size = (uint)Marshal.SizeOf(typeof(Entry));
        for (var more = First(snapshot, ref e); more; more = Next(snapshot, ref e)) {
          if ((e.parent != browser && e.id != browser) || all.ContainsKey(e.id)) continue;
          var handle = OpenProcess(0x1000 | 0x10, false, e.id); if (handle == IntPtr.Zero) handle = OpenProcess(0x1000, false, e.id); if (handle == IntPtr.Zero) continue;
          var said = CommandLine(handle);
          all[e.id] = new One { handle = handle, kind = e.id == browser ? 2 : said.Contains("--type=gpu-process") ? 0 : said.Contains("--type=renderer") ? 1 : 2 };
        }
        CloseHandle(snapshot);
      }
      double graphics = 0, page = 0, ownGraphics = 0, ownPage = 0, ramGraphics = 0, ramPage = 0, others = 0, ramOthers = 0;
      foreach (var one in all.Values) {
        Counters c; c = new Counters(); c.cb = size; if (!GetProcessMemoryInfo(one.handle, out c, size)) continue;
        one.now = MB(c.priv); one.own = MB(c.peakPagefile); one.ram = MB(c.privateSet);
        if (one.kind == 0) { graphics += one.now; ownGraphics += one.own; ramGraphics += one.ram; }
        else if (one.kind == 1 && one.own > EMPTY) { page += one.now; ownPage += one.own; ramPage += one.ram; }
        else { others += one.now; ramOthers += one.ram; }
      }
      if (graphics + page + others > peak) { peak = graphics + page + others; g = graphics; p = page; o = others; }
      if (ramGraphics + ramPage + ramOthers > ramPeak) { ramPeak = ramGraphics + ramPage + ramOthers; rg = ramGraphics; rp = ramPage; ro = ramOthers; }
      if (clock.ElapsedMilliseconds - told >= 20) {
        told = clock.ElapsedMilliseconds;
        Console.WriteLine(String.Join(" ", Array.ConvertAll(new[] { g, p, o, rg, rp, ro, graphics, page, others, ramGraphics, ramPage, ramOthers, ownGraphics, ownPage }, v => v.ToString("0.0", System.Globalization.CultureInfo.InvariantCulture)))); peak = ramPeak = -1;
      }
      Thread.Sleep(2);
    }
  }
}`

/** Watches the processes of a browser until it is stopped: `now`, the peak since \`from()\`, and what Windows itself keeps as the greatest of each process. */
export async function watch (browser) {
  if (process.platform !== 'win32') throw new Error('the memory is read on Windows only')
  const program = spawn('powershell', ['-NoProfile', '-NonInteractive', '-Command', `$code = [Console]::In.ReadToEnd(); Add-Type -TypeDefinition $code; [Sampler]::Run(${Number(browser)})`], { stdio: ['pipe', 'pipe', 'inherit'], windowsHide: true })
  program.stdin.end(SAMPLER)
  const seen = { now: null, peak: null, ram: null, ramPeak: null, own: null, samples: 0 }
  let rest = ''
  const first = new Promise((resolve, reject) => {
    program.on('exit', code => reject(new Error(`the memory could not be read (exit ${code})`)))
    program.stdout.on('data', chunk => {
      const lines = (rest + chunk).split(/\r?\n/)
      rest = lines.pop()
      for (const sample of lines.map(sampleOf)) {
        if (!sample) continue
        const { peak, ramPeak, ...now } = sample
        Object.assign(seen, now, { peak: greater(seen.peak, peak), ramPeak: greater(seen.ramPeak, ramPeak) })
        seen.samples++
        resolve()
      }
    })
  })
  await first
  return { seen, from () { seen.peak = seen.now; seen.ramPeak = seen.ram }, stop () { program.removeAllListeners('exit'); program.kill() } }
}

// Moves the camera in the page for so many seconds, a frame after another as fast as they are drawn: down
// from where the map opens to 900 m, once around, and over the ground at a slant.
const FLIGHT = `window.flyOver = async seconds => {
  const { camera, controls } = viewerRig
  window.openedAt ??= { eye: camera.position.clone(), target: controls.target.clone() }
  const { eye, target } = openedAt
  const far = eye.distanceTo(target)
  const from = Math.atan2(eye.x - target.x, eye.z - target.z)
  const began = performance.now()
  const frames = []
  let last = began
  for (let t = 0; t < 1; t = (performance.now() - began) / 1000 / seconds) {
    const [down, round, low] = [Math.min(t / .3, 1), Math.min(Math.max(t - .3, 0) / .4, 1), Math.max(t - .7, 0) / .3]
    const distance = far * (900 / far) ** down
    const [turn, height] = [from + 2 * Math.PI * round, (45 - 35 * Math.min(4 * low, 1)) * Math.PI / 180]
    controls.target.set(target.x - 1500 * low * Math.sin(from), target.y, target.z - 1500 * low * Math.cos(from))
    camera.position.set(controls.target.x + distance * Math.cos(height) * Math.sin(turn), target.y + distance * Math.sin(height), controls.target.z + distance * Math.cos(height) * Math.cos(turn))
    controls.update()
    await new Promise(resolve => requestAnimationFrame(resolve))
    frames.push(performance.now() - last)
    last = performance.now()
  }
  frames.sort((a, b) => a - b)
  return { frames: frames.length, middle: frames[frames.length >> 1], slow: frames[Math.floor(0.95 * frames.length)] }
}
// Sets the camera so many metres farther east, as it stands, and waits for the tiles there: how long that took, or null where the
// set has none and nothing comes for so many seconds.
window.moveOn = async (metres, seconds = 20) => {
  const { camera, controls } = viewerRig
  const { tiles } = viewerState
  performance.setResourceTimingBufferSize(1e5)
  performance.clearResourceTimings()
  const began = performance.now()
  for (const point of [camera.position, controls.target]) point.x += metres
  controls.update()
  while (viewerState.tiles === tiles && !viewerState.error) {
    if (performance.now() - began > 1000 * seconds) return null
    await new Promise(resolve => setTimeout(resolve, 10))
  }
  const read = performance.getEntriesByType('resource').filter(({ name }) => /\\.city\\.parquet$/.test(name)).length
  return { ms: performance.now() - began, read, tiles: viewerState.tiles.loaded.length }
}`

/** One opening of an area in a browser of its own, a flight, and its three looks one after another. */
export async function measure (area, args) {
  const browser = await startBrowser(findBrowser(args.browser), { gpu: args.gpu })
  let watched = null
  try {
    const page = await openPage(browser.port)
    await page.send('Page.enable')
    await page.send('Runtime.enable')
    await page.send('Emulation.setDeviceMetricsOverride', args.light ? PHONE : SCREEN)
    if (args.light) await page.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 })
    const evaluate = async expression => {
      const { result, exceptionDetails } = await page.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
      if (exceptionDetails) throw new Error(exceptionDetails.exception?.description || exceptionDetails.text)
      return result.value
    }
    const until = async (expression, what) => {
      const last = Date.now() + 120000
      while (!(await evaluate(expression).catch(() => false))) {
        const error = await evaluate('window.viewerState?.error || ""').catch(() => '')
        if (error || Date.now() > last) throw new Error(`${area}: ${what}: ${error || 'not in 120 s'}`)
        await sleep(20)
      }
    }
    watched = await watch(browser.pid)
    const { seen, from } = watched
    await sleep(3000)
    const { now: empty, ram: emptyRam } = seen
    const round = { empty }
    from()
    const started = performance.now()
    const terrain = !args.set || Boolean((await (await fetch(args.base + fileOf(area, args.set))).json()).terrain)
    await page.send('Page.navigate', { url: addressOf(area, args, terrain) })
    await until('Boolean(window.viewerState?.ready)', 'opening')
    round.ms = performance.now() - started
    await sleep(1000 * args.rest)
    Object.assign(round, { opening: since(seen.peak, empty), openingRam: since(seen.ramPeak, emptyRam), own: seen.own, rest: since(seen.now, empty), restRam: since(seen.ram, emptyRam) })
    from()
    if (!args.still) {
      round.frames = await evaluate(`${FLIGHT}; flyOver(10)`)
      Object.assign(round, { flight: since(seen.peak, empty), flightRam: since(seen.ramPeak, emptyRam) })
      from()
    }
    const first = LOOKS.indexOf(args.look)
    round.each = {}
    for (const look of [1, 2, 3].map(n => LOOKS[(first + n) % 3])) {
      // the pointer comes to the button, rests on it and presses it
      await evaluate(`(async () => {
        const button = document.querySelector('.look[data-look="${look === 'plain' ? '' : look}"]')
        for (const type of ['pointerover', 'pointerenter']) button.dispatchEvent(new PointerEvent(type, { bubbles: type === 'pointerover' }))
        await new Promise(resolve => setTimeout(resolve, 250))
        button.click()
      })()`)
      await until(`(viewerState.style || 'plain') === '${look}'`, look)
      await sleep(1500)
      if (!args.still) await evaluate('flyOver(5)')
      round.each[look] = { private: since(seen.peak, empty), ram: since(seen.ramPeak, emptyRam) }
      round.looks = greater(round.looks, round.each[look].private)
      round.looksRam = greater(round.looksRam, round.each[look].ram)
      from()
    }
    if (!args.still && await evaluate('viewerState.tiles?.whole === false')) {
      round.moves = []
      for (const [name, share] of [['half a window on', 0.5], ['another window', 1.5]]) {
        const window = await evaluate('viewerState.tiles.window')
        const move = await evaluate(`moveOn(${share * window})`)
        if (!move) break
        await sleep(1000 * args.rest)
        round.moves.push({ name, ...move, private: since(seen.peak, empty), ram: since(seen.ramPeak, emptyRam), rest: since(seen.now, empty), restRam: since(seen.ram, emptyRam) })
        from()
      }
    }
    Object.assign(round, { ownAll: seen.own, after: since(seen.now, empty), afterRam: since(seen.ram, emptyRam) })
    return round
  } finally {
    watched?.stop()
    await browser.close()
  }
}

async function main () {
  const args = parseArgs(process.argv.slice(2))
  let over = 0
  for (const area of args.area.split(',')) {
    const rounds = []
    for (let n = 0; n < args.rounds; n++) rounds.push(await measure(area, args))
    console.log(args.json ? JSON.stringify({ area, light: args.light, gpu: args.gpu, rounds }) : line(area, rounds, args))
    if (args.limit && peakOf(middle(rounds, args.gpu), args.gpu) > args.limit) over++
  }
  process.exitCode = over ? 1 : 0
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(error => {
    console.error(`memory: error: ${error.message}`)
    process.exitCode = 1
  })
}
