// Executed only by --self-test. Use the actual DOM and renderer in a hidden window.
window.addEventListener('worldmaps-ready', async () => {
  try {
    const require = (ok, message) => { if (!ok) throw Error(message) }
    const waitFor = async (ready, message) => {
      for (let i = 0; i < 150; i++) {
        if (ready()) return
        await new Promise(resolve => setTimeout(resolve, 60))
      }
      throw Error(message)
    }
    const q = selector => document.querySelector(selector)
    const panel = window.viewerState.panel
    const info = await (await fetch('/api/info')).json()
    const base = await (await fetch('/api/basemap')).json()
    require(info.world_size_m && base.basemap?.scales.length === 2 && panel.basemap.present, 'Missing world or overview')
    const grid = await (await fetch('/api/world/grid', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ box: [12, 40, 12.1, 40.1] })
    })).json()
    require(grid.cells?.length, 'Grid request failed ' + JSON.stringify(grid))
    await waitFor(() => panel.basemap.view, 'Overview was not drawn')
    const canvas = q('#basemap')
    const bounds = canvas.getBoundingClientRect()
    require(bounds.width > 100 && bounds.height > 100, 'Empty map')
    const camera = () => {
      const { scale, cx, cy } = panel.basemap.view
      return [scale, cx, cy].join()
    }
    const start = camera()
    const pixels = () => {
      const cx = Math.floor(canvas.width / 2)
      const cy = Math.floor(canvas.height / 2)
      return canvas.getContext('2d').getImageData(cx - 3, cy - 3, 6, 6).data.join()
    }
    const frame = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    const pos = x => ({ clientX: bounds.left + bounds.width / 2 + x, clientY: bounds.top + bounds.height / 2 })
    const stroke = (x, end) => {
      for (const type of ['pointerdown', 'pointermove', 'pointerup']) {
        canvas.dispatchEvent(new PointerEvent(type, { isPrimary: true, button: 0, pointerId: 7, ...pos(type === 'pointerdown' ? x : end) }))
      }
    }
    stroke(27, 27)
    await waitFor(() => panel.check, 'Point preview did not finish')
    require(panel.area.point && panel.check.tiles > 0 && !q('#start').disabled, 'Default bake not ready')
    q('.modes button:last-child').click()
    const land = panel.world.region
    require(land > 150000 && land < 500000 && !q('#start').disabled, 'Default land missing')
    const size = q('#world-size')
    size.value = '8000'
    size.dispatchEvent(new Event('change'))
    require(panel.world.size === 8000 && panel.world.region === land, 'Tile edge selection')
    q('#world-all').click()
    require(panel.world.region === 1440 * 720, 'Incomplete fill')
    await frame()
    const filled = pixels()
    q('.tools button:nth-child(2)').click()
    stroke(-55, 55)
    require(panel.world.region < 1440 * 720 && panel.world.region > land, 'Overview eraser')
    await frame()
    const erased = pixels()
    require(filled !== erased, 'Erasing did not change the canvas')
    q('#world-undo').click()
    require(panel.world.region === 1440 * 720, 'Undo')
    q('#world-clear').click()
    require(panel.world.region === 0 && q('#start').disabled, 'Clear')
    q('.tools button').click()
    q('#world-brush').value = '60'
    q('#world-brush').dispatchEvent(new Event('input'))
    stroke(-50, 50)
    require(panel.world.brush === 60 && panel.world.region > 100, 'Overview brush')
    await frame()
    require(erased !== pixels(), 'Paint did not change the canvas')
    const painted = panel.world.region
    q('#world-land').click()
    await new Promise(resolve => setTimeout(resolve, 450))
    require(camera() === start && panel.world.region === land, 'Unexpected zoom or preset')
    q('#world-clear').click()
    canvas.dispatchEvent(new WheelEvent('wheel', { deltaY: -3900, ...pos(0) }))
    await waitFor(() => panel.world.cells > 0, 'Detailed grid not loaded ' + q('#intro .error-line').textContent)
    const detail = camera()
    q('.tools button:nth-child(3)').click()
    stroke(14, 14)
    require(panel.world.selected.length === 1 && camera() === detail, 'Single tile pick')
    stroke(14, 14)
    require(panel.world.selected.length === 0, 'Single tile removal')
    let triangles = null
    // Integration tests supply this local baked file only on a separate test copy.
    const fixture = '/data/baked/__worldmaps_check.city.parquet'
    if ((await fetch(fixture, { method: 'HEAD' })).ok) {
      const viewer = document.createElement('iframe')
      viewer.src = '/viewer/index.html?still=1&file=' + fixture
      document.body.append(viewer)
      await waitFor(() => {
        const state = viewer.contentWindow.viewerState
        if (state?.error) throw Error(state.error)
        return state?.state === 'ready'
      }, '3D scene did not load')
      triangles = viewer.contentWindow.viewerState.counters.triangles
      require(triangles > 0, 'Empty 3D scene')
    }
    window.ipc.postMessage('tested: ' + JSON.stringify({ origin: location.origin, tiles: grid.cells.length,
      ready: panel.ready, point: panel.check.tiles, land, painted, detail: panel.world.cells, edge: panel.world.size,
      stableCamera: true, triangles }))
  } catch (e) {
    window.ipc.postMessage('error: ' + e.message)
  }
})
