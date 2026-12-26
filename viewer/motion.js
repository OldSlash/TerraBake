import * as THREE from './vendor/three/three.module.js'
import { batchTiles } from './assembly.js'
import { say } from './language.js'

const smooth = t => t * t * (3 - 2 * t)
const phase = (start, end, t) => smooth(THREE.MathUtils.clamp((t - start) / (end - start), 0, 1))
const radians = THREE.MathUtils.degToRad

// Spherical interpolation keeps the camera above the map. Zoom at a
// proportional rate so a flight from a whole-city view eases in naturally.
export function flightOffset (initial, endRadius, t) {
  const u = smooth(t)
  const radius = initial.radius * (endRadius / initial.radius) ** u
  const tilt = THREE.MathUtils.lerp(initial.phi, radians(55), u)
  return new THREE.Spherical(radius, tilt, initial.theta - radians(38) * u)
}

export class ViewMotion {
  constructor (scene, camera, controls, invalidate, dispose, multiDraw = false) {
    Object.assign(this, { scene, camera, controls, invalidate, dispose, multiDraw })
    this.mode = null
    this.parts = []
  }

  get name () { return this.button.querySelector('.name') || this.button }

  get assembling () { return this.mode === 'assemble' }

  start (mode, extent) {
    if (this.mode) {
      this.stop()
      return false
    }
    const [w, s, e, n] = extent
    this.mode = mode
    this.span = Math.max(e - w, n - s, 1)
    this.initial = new THREE.Spherical().setFromVector3(this.camera.position.clone().sub(this.controls.target))
    this.startTime = null
    this.button = document.getElementById(mode)
    this.title = this.name.textContent
    this.name.textContent = say('tool.stop')
    this.button.setAttribute('aria-pressed', 'true')
    this.other = document.getElementById(this.assembling ? 'flyover' : 'assemble')
    this.other.disabled = true
    this.invalidate()
    return true
  }

  stop () {
    if (!this.mode) return
    if (this.assembling) {
      this.merged.visible = true
      this.scene.background = this.background
      if (this.batch) {
        this.batch.group.removeFromParent()
        this.dispose(this.batch.group)
        this.batch = null
      }
      for (const group of this.parts) {
        group.removeFromParent()
        this.dispose(group)
      }
      this.parts.length = 0
      this.makePart = this.merged = this.tiles = null
    }
    this.mode = null
    this.name.textContent = this.title
    this.button.setAttribute('aria-pressed', 'false')
    this.other.disabled = false
    this.invalidate()
  }

  fly (extent) {
    if (!this.start('flyover', extent)) return
    this.previous = 0
    const r = this.initial.radius
    this.endRadius = Math.min(this.span * 0.24, r * (r < 250 ? 1.8 : 0.62))
    this.slide = new THREE.Vector3(1, 0, 0).applyQuaternion(this.camera.quaternion)
      .multiplyScalar(Math.min(this.span * 0.065, r * 0.18))
  }

  // `wait`: a promise of what `makePart` needs; the parts are made once it is kept
  assemble (merged, tiles, extent, size, makePart, wait = null) {
    if (!this.start('assemble', extent)) return
    this.waiting = Boolean(wait)
    wait?.then(() => {
      if (this.makePart !== makePart) return
      this.waiting = false
      this.invalidate()
    }, () => { if (this.makePart === makePart) this.stop() })
    this.background = this.scene.background
    this.merged = merged
    this.tiles = tiles
    this.size = size
    this.makePart = makePart
    const [w, s, e, n] = extent
    this.center = new THREE.Vector3((w + e) / 2, 0, -(n + s) / 2)
    this.destination = this.controls.target.clone()
    this.radius = Math.max(n - s, (e - w) / this.camera.aspect) * 1.64
    this.minI = tiles.reduce((x, tile) => Math.min(x, tile.i), Infinity)
    this.maxJ = tiles.reduce((z, tile) => Math.max(z, tile.j), -Infinity)
    this.width = (e - w) / size
    this.height = (n - s) / size
    this.name.textContent = say('tool.cancel')
  }

  // Materialise the current selection only on request. Keep the original map
  // interactive between batches and retain its merged seams for the final view.
  prepare () {
    const until = performance.now() + 12
    do {
      try {
        this.parts.push(this.makePart(this.parts.length))
      } catch (error) {
        this.stop()
        throw error
      }
    } while (this.parts.length < this.tiles.length && performance.now() < until)
    if (this.parts.length < this.tiles.length) return false
    this.name.textContent = say('tool.stop')
    this.merged.visible = false
    this.scene.background = new THREE.Color(0x102b35)
    if (this.multiDraw) {
      this.batch = batchTiles(this.parts)
      this.scene.add(this.batch.group)
    } else {
      for (const group of this.parts) this.scene.add(group)
    }
    return true
  }

  join (t) {
    const gap = (1 - phase(0.12, 0.52, t)) * this.size
    for (const [i, group] of this.parts.entries()) {
      const tile = this.tiles[i]
      const x = tile.i - this.minI
      const z = this.maxJ - tile.j
      const delay = 0.21 * (z * this.width + x) / (this.width * this.height)
      const rise = phase(delay, delay + 0.23, t)
      group.position.set((x - (this.width - 1) / 2) * 0.095 * gap,
        (rise - 1) * 0.42 * gap, (z - (this.height - 1) / 2) * 0.095 * gap)
      group.visible = gap > 0
    }
    this.merged.visible = gap === 0
    if (this.batch) {
      this.batch.group.visible = gap > 0
      if (gap > 0) this.batch.update()
    }
    if (this.merged.visible) this.scene.background = this.background
    const u = phase(0.18, 1, t)
    this.controls.target.lerpVectors(this.center, this.destination, u)
    const radius = this.radius * (Math.min(this.initial.radius, this.span * 0.22) / this.radius) ** u
    return new THREE.Spherical(radius, radians(17 + 36 * u), radians(5 - 34 * u))
  }

  step (time, surface = null) {
    if (!this.mode) return
    if (this.assembling && this.waiting) return
    if (this.assembling && this.startTime === null && !this.prepare()) {
      this.invalidate()
      return
    }
    this.startTime ??= time
    const t = Math.min(1, (time - this.startTime) / (this.assembling ? 9000 : 8000))
    let offset
    if (this.assembling) {
      offset = this.join(t)
    } else {
      // Move relative to the live target so a tile-window rebase stays continuous.
      const u = smooth(t)
      this.controls.target.addScaledVector(this.slide, u - this.previous)
      this.previous = u
      offset = flightOffset(this.initial, this.endRadius, t)
    }
    this.camera.position.setFromSpherical(offset).add(this.controls.target)
    if (surface) {
      const target = this.controls.target
      const eye = this.camera.position
      const inside = p => p.x >= surface.x0 && p.x <= surface.x0 + (surface.nx - 1) * surface.step &&
        -p.z >= surface.y0 && -p.z <= surface.y0 + (surface.ny - 1) * surface.step
      const height = inside(target) ? surface.heightAt(target.x, -target.z) : target.y
      eye.y += height - target.y
      if (inside(eye)) eye.y = Math.max(eye.y, surface.heightAt(eye.x, -eye.z) + 2)
      target.y = height
    }
    this.controls.update()
    if (t === 1) this.stop()
    else this.invalidate()
  }
}
