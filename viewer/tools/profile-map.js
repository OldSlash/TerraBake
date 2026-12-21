// Only injected into a disposable distribution to profile the map; the viewer never loads it.
;(() => {
  if (window !== top) {
    window.submissions = 0
    for (const key of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced']) {
      const gl = WebGL2RenderingContext.prototype
      const original = gl[key]
      gl[key] = function (...args) {
        window.submissions++
        return original.apply(this, args)
      }
    }
    return
  }
  const frame = () => new Promise(resolve => requestAnimationFrame(resolve))
  const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
  const check = (ok, message) => { if (!ok) throw new Error(message) }
  async function wait (ready, message) {
    for (let i = 0; i < 400; i++) {
      if (ready()) return
      await sleep(25)
    }
    throw new Error(message)
  }
  const q = s => document.querySelector(s)
  const results = {}
  const round = n => Math.round(n * 10) / 10
  let work = 0
  const raf = window.requestAnimationFrame.bind(window)
  window.requestAnimationFrame = callback => raf(time => {
    const start = performance.now()
    callback(time)
    work += performance.now() - start
  })
  async function sample (name, step, n = 30) {
    const durations = []
    let cpu = 0
    await frame()
    for (let i = 0; i < n; i++) {
      work = 0
      const start = performance.now()
      step(i)
      cpu += performance.now() - start
      await frame()
      cpu += work
      durations.push(performance.now() - start)
    }
    durations.sort((a, b) => a - b)
    results[name] = {
      work: round(cpu / n), mean: round(durations.reduce((a, b) => a + b) / n),
      p95: round(durations[Math.ceil(n * 0.95) - 1]), max: round(durations.at(-1))
    }
  }
  // Use the host readiness signal instead of running its smoke gestures concurrently.
  const dispatch = window.dispatchEvent.bind(window)
  window.dispatchEvent = event => dispatch(event.type === 'worldmaps-ready' ? new Event('profile-ready') : event)
  window.addEventListener('profile-ready', async () => {
    try {
      const panel = window.viewerState.panel
      const map = panel.basemap
      const canvas = q('#basemap')
      const box = canvas.getBoundingClientRect()
      const point = (x, y) => ({ clientX: box.left + box.width / 2 + x, clientY: box.top + box.height / 2 + y })
      const mouse = (action, x, y, button = 0) => canvas.dispatchEvent(new PointerEvent('pointer' + action,
        { pointerId: 3, isPrimary: true, button, ...point(x, y) }))
      const wheel = (deltaY, x = 0, y = 0) => canvas.dispatchEvent(new WheelEvent('wheel', { deltaY, ...point(x, y) }))
      const settle = async () => {
        await sleep(220)
        await wait(() => map.view && map.view.settled !== false, 'map failed to settle')
      }
      const pan = async name => {
        mouse('down', 0, 0, 2)
        await sample(name, i => mouse('move', i * 4 + 4, Math.sin(i / 5) * 34, 2))
        mouse('up', 120, 0, 2)
        await settle()
      }
      const brush = async name => {
        const before = map.view
        mouse('down', -160, 0)
        await sample(name, i => mouse('move', -150 + 10 * i, Math.sin(i / 3) * 45))
        mouse('up', 150, 0)
        await settle()
        check(['cx', 'cy', 'scale'].every(k => before[k] === map.view[k]), 'brush moved camera')
        check(before.renders === map.view.renders, 'brush redrew map geometry')
      }
      await settle()
      results.width = box.width
      results.height = box.height
      results.dpr = window.devicePixelRatio
      results.coarse = map.coarse_ms
      q('.modes button:last-child').click()
      q('#world-clear').click()
      await settle()
      await brush('worldPaint')
      q('#world-clear').click()
      q('.modes button:first-child').click()
      await settle()
      await sample('zoom', () => wheel(-32, 15, -104))
      await settle()
      check(map.view.scale > 2 * box.width, 'zoom missing')
      await pan('pan')
      q('.modes button:last-child').click()
      q('#world-clear').click()
      await settle()
      await brush('paint')
      results.region = panel.world.region
      check(results.region > 0, 'no region')
      q('#world-clear').click()
      wheel(-2680)
      let maxGap = 0
      let last = performance.now()
      do {
        await frame()
        const now = performance.now()
        maxGap = Math.max(maxGap, now - last)
        last = now
      } while (map.view.scale_files !== '10m' || !panel.world.cells)
      results.detailGap = round(maxGap)
      await settle()
      results.fine = map.fine_load_ms
      results.cells = panel.world.cells
      await pan('finePan')
      await wait(() => panel.world.cells > 0, 'grid missing after pan')
      await brush('finePaint')
      results.selected = panel.world.selected.length
      check(results.selected > 0, 'no tiles')
      results.camera = [map.view.cx, map.view.cy, map.view.scale]
      results.engine = map.engine || 'direct'
      // Read a copy so the browser does not switch the map itself to a
      // readback-optimised raster path between the two snapshots.
      const copy = document.createElement('canvas')
      copy.width = canvas.width
      copy.height = canvas.height
      const reader = copy.getContext('2d', { willReadFrequently: true })
      const snapshot = () => {
        reader.drawImage(canvas, 0, 0)
        return reader.getImageData(0, 0, canvas.width, canvas.height).data
      }
      const painted = snapshot()
      q('#world-clear').click()
      await frame()
      const cleared = snapshot()
      check(painted.some((v, i) => v !== cleared[i]), 'selection is invisible')
      q('#world-undo').click()
      await wait(() => panel.world.cells > 0, 'grid missing after undo')
      await settle()
      const restored = snapshot()
      results.pixelChanges = painted.reduce((n, v, i) => n + (Math.abs(v - restored[i]) > 4), 0)
      check(panel.world.selected.length === results.selected, 'undo changed selected tiles')
      check(results.pixelChanges < painted.length / 1000, 'incremental grid disagrees with full redraw')
      const iframe = document.createElement('iframe')
      iframe.src = '/viewer/index.html?file=/data/baked/__worldmaps_check.city.parquet'
      document.body.append(iframe)
      const scene = iframe.contentWindow
      await wait(() => scene.viewerState?.state === 'ready', '3D map not ready')
      const initial = scene.submissions
      check(initial > 0, '3D draw missing')
      for (let i = 0; i < 20; i++) await frame()
      results.idleDraws = scene.submissions - initial
      const prior = scene.submissions
      scene.dispatchEvent(new Event('resize'))
      await wait(() => scene.submissions > prior, 'resize not drawn')
      const old = scene.viewerState.camera.position.join()
      scene.dispatchEvent(new KeyboardEvent('keydown', { key: 'w' }))
      await wait(() => scene.viewerState.camera.position.join() !== old, 'camera failed to move')
      scene.dispatchEvent(new KeyboardEvent('keyup', { key: 'w' }))
      await sleep(100)
      const afterFlight = scene.submissions
      const layer = scene.document.querySelector('#classes input[type=checkbox]')
      if (layer && layer.parentNode.textContent.includes('reloads') === false) {
        layer.click()
        await wait(() => scene.submissions > afterFlight, 'layer change not drawn')
        layer.click()
        await frame()
      }
      results.triangles = scene.viewerState.counters.triangles
      window.ipc.postMessage('tested: ' + JSON.stringify(results))
    } catch (error) {
      window.ipc.postMessage('error: ' + error.message + ' ' + JSON.stringify(results))
    }
  }, true)
})()
