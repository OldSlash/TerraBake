// A minimal DevTools-protocol client and browser starter, with Node's built-in WebSocket
// and fetch. No package.

import { spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const KNOWN_BROWSERS = [
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  '/usr/bin/microsoft-edge',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge'
]

/** The browser to start: the argument, then TERRABAKE_BROWSER, then known install paths. */
export function findBrowser (given) {
  const candidates = [given, process.env.TERRABAKE_BROWSER, ...KNOWN_BROWSERS].filter(Boolean)
  for (const path of candidates) if (existsSync(path)) return path
  throw new Error('no Chromium-based browser found; pass --browser or set TERRABAKE_BROWSER')
}

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))

// The prefix of the temporary profile folder of every browser this tool starts, by which a
// browser left behind by an interrupted run is recognised and closed at the next start.
export const PROFILE_PREFIX = 'citymap-shoot-'

/** Kill a process and every process it started (Windows: the whole tree). */
export function killTree (pid) {
  if (!pid) return
  if (process.platform === 'win32') {
    spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true })
  } else {
    try { process.kill(pid, 'SIGKILL') } catch { /* already gone */ }
  }
}

/** Close browsers that earlier runs of this tool left running (a run stopped from outside
 * cannot close its own); they are recognised by the profile folder in their command line.
 * One run at a time is assumed, as one agent works in a checkout at a time. */
export function closeLeftBrowsers () {
  if (process.platform === 'win32') {
    const script = `Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -like '*--user-data-dir=*${PROFILE_PREFIX}*' -and $_.CommandLine -notlike '*--type=*' } | ForEach-Object { $_.ProcessId }`
    const found = spawnSync('powershell', ['-NoProfile', '-NonInteractive', '-Command', script], { encoding: 'utf8', windowsHide: true })
    for (const line of (found.stdout || '').split(/\s+/)) {
      const pid = Number(line.trim())
      if (pid > 0) killTree(pid)
    }
  } else {
    spawnSync('pkill', ['-f', `--user-data-dir=.*${PROFILE_PREFIX}`], { stdio: 'ignore' })
  }
}

/**
 * Start the browser without a window. `software` asks for the SwiftShader renderer; `gpu`, 'high'
 * or 'low', for the faster or the slower of two graphics cards; `prefix`: of its profile folder,
 * of another name where `closeLeftBrowsers` shall not take it for one left behind. Returns
 * { port, close }.
 */
export async function startBrowser (path, { software = false, gpu = null, prefix = PROFILE_PREFIX } = {}) {
  const profile = mkdtempSync(join(tmpdir(), prefix))
  const args = [
    '--headless=new',
    '--remote-debugging-port=0',
    `--user-data-dir=${profile}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-extensions',
    '--disable-background-networking',
    '--disable-component-update',
    '--disable-sync',
    '--hide-scrollbars',
    '--mute-audio',
    '--force-device-scale-factor=1',
    '--enable-webgl',
    '--ignore-gpu-blocklist'
  ]
  if (software) args.push('--use-angle=swiftshader', '--enable-unsafe-swiftshader')
  if (gpu) args.push(gpu === 'low' ? '--force_low_power_gpu' : '--force_high_performance_gpu')
  args.push('about:blank')
  const child = spawn(path, args, { stdio: ['ignore', 'ignore', 'pipe'] })
  let port = 0
  const found = new Promise((resolve, reject) => {
    let text = ''
    child.stderr.on('data', chunk => {
      text += chunk.toString()
      const match = text.match(/DevTools listening on ws:\/\/[^:]+:(\d+)\//)
      if (match) resolve(Number(match[1]))
    })
    child.on('exit', code => reject(new Error(`browser exited with code ${code} before DevTools was ready`)))
  })
  // the timer does not keep a finished run waiting
  port = await Promise.race([found, new Promise((resolve, reject) => { setTimeout(() => reject(new Error('browser did not start within 20 s')), 20000).unref() })])
  let closed = false
  async function close () {
    if (closed) return
    closed = true
    killTree(child.pid)
    await sleep(500)
    try { rmSync(profile, { recursive: true, force: true }) } catch { /* the profile folder is temporary */ }
  }
  // the browser and its renderer and GPU processes go with this process, whatever ends it
  // short of a forced kill (that case is caught by `closeLeftBrowsers` at the next start)
  const onExit = () => { if (!closed) killTree(child.pid) }
  process.once('exit', onExit)
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGBREAK', 'SIGHUP']) {
    process.once(signal, () => { onExit(); process.exit(130) })
  }
  return { port, close, pid: child.pid }
}

/** Open a new page target and connect to it. */
export async function openPage (port) {
  const response = await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })
  const target = await response.json()
  return connect(target.webSocketDebuggerUrl)
}

/** A DevTools session over one WebSocket: send(method, params) and on(event, handler). What waits for an
 * answer fails when the page has crashed or is gone, since no answer comes then. */
export async function connect (url) {
  const socket = new WebSocket(url)
  await new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve, { once: true })
    socket.addEventListener('error', () => reject(new Error('cannot connect to ' + url)), { once: true })
  })
  let next = 1
  const pending = new Map()
  const handlers = new Map()
  let gone = null
  const giveUp = why => {
    gone = new Error(why)
    for (const { reject } of pending.values()) reject(gone)
    pending.clear()
  }
  socket.addEventListener('close', () => giveUp('the page is gone'))
  socket.addEventListener('message', event => {
    const message = JSON.parse(String(event.data))
    if (message.method === 'Inspector.targetCrashed') giveUp('the page has crashed')
    if (message.id && pending.has(message.id)) {
      const { resolve, reject } = pending.get(message.id)
      pending.delete(message.id)
      if (message.error) reject(new Error(message.error.message))
      else resolve(message.result)
    } else if (message.method && handlers.has(message.method)) {
      for (const handler of handlers.get(message.method)) handler(message.params)
    }
  })
  return {
    send (method, params = {}) {
      if (gone) return Promise.reject(gone)
      const id = next++
      socket.send(JSON.stringify({ id, method, params }))
      return new Promise((resolve, reject) => pending.set(id, { resolve, reject }))
    },
    on (method, handler) {
      if (!handlers.has(method)) handlers.set(method, [])
      handlers.get(method).push(handler)
    },
    close () { socket.close() }
  }
}
