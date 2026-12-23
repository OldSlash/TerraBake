// The host waits for the panel and its data, not just the document load event.
(() => {
  if (window.top !== window || !location.search.includes('bake=1')) return
  const timer = setInterval(() => {
    const state = window.viewerState
    if (state?.error) {
      clearInterval(timer)
      window.ipc.postMessage('error: ' + state.error)
    } else if (state?.panel?.ready && document.querySelector('#start')) {
      clearInterval(timer)
      window.ipc.postMessage('ready')
      window.dispatchEvent(new Event('terrabake-ready'))
    }
  }, 80)
})()
