// three.js for the modules that the threads load as well. In memory its text takes 3.6 MB of every thread, and
// what a thread makes of it about as much again, while the steps need of it only how a polygon is divided
// (triangles.js). So there it is null, and nothing a step runs may read it.
export const THREE = typeof WorkerGlobalScope === 'undefined' ? await import('./vendor/three/three.module.js') : null
