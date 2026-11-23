// A minimal DevTools-protocol client and browser starter, with Node's built-in WebSocket
// and fetch. No package.

import { spawn } from 'node:child_process'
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

/** The browser to start: the argument, then CITYMAP_BROWSER, then known install paths. */
export function findBrowser (given) {
  const candidates = [given, process.env.CITYMAP_BROWSER, ...KNOWN_BROWSERS].filter(Boolean)
  for (const path of candidates) if (existsSync(path)) return path
  throw new Error('no Chromium-based browser found; pass --browser or set CITYMAP_BROWSER')
}

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))

/**
 * Start the browser without a window. `software` asks for the SwiftShader renderer.
 * Returns { port, close }.
 */
export async function startBrowser (path, { software = false } = {}) {
  const profile = mkdtempSync(join(tmpdir(), 'citymap-shoot-'))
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
  port = await Promise.race([found, sleep(20000).then(() => { throw new Error('browser did not start within 20 s') })])
  async function close () {
    child.kill()
    await sleep(500)
    try { rmSync(profile, { recursive: true, force: true }) } catch { /* the profile folder is temporary */ }
  }
  return { port, close }
}

/** Open a new page target and connect to it. */
export async function openPage (port) {
  const response = await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })
  const target = await response.json()
  return connect(target.webSocketDebuggerUrl)
}

/** A DevTools session over one WebSocket: send(method, params) and on(event, handler). */
export async function connect (url) {
  const socket = new WebSocket(url)
  await new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve, { once: true })
    socket.addEventListener('error', () => reject(new Error('cannot connect to ' + url)), { once: true })
  })
  let next = 1
  const pending = new Map()
  const handlers = new Map()
  socket.addEventListener('message', event => {
    const message = JSON.parse(String(event.data))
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
