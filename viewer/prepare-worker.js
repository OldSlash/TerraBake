// Runs the steps of prepare.js away from the page. A message starts a map (`task`), hands
// over what a step reads (`given`, and of it what no other step will, `spent`) and names the
// step to run, lets results go (`drop`) or forgets a map (`end`).
import { StepRunner, pass, receive } from './prepare.js'

const maps = new Map()

self.onmessage = async ({ data: { map, task, given, step, drop, spent, end } }) => {
  if (end) {
    maps.delete(map)
    return
  }
  try {
    if (task) maps.set(map, new StepRunner(task))
    const runner = maps.get(map)
    if (drop) runner.drop(drop)
    if (!step) return
    runner.give(await receive(given))
    const start = performance.now()
    const { sent, blocks } = pass(await runner.run(step), runner.reads(step))
    self.postMessage({ map, step, results: sent, ms: performance.now() - start }, blocks)
    // what was handed over for this step alone
    runner.drop(spent)
  } catch (error) {
    self.postMessage({ map, step, error: error?.message || String(error) })
  }
}
// its code is read: steps may come
self.postMessage({ ready: true })
