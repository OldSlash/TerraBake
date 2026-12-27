// How the city's buffers and tables go to the graphics card without a copy of them staying in memory.
//
// On Windows a browser draws by Direct3D. A buffer sent there is first written to one in ordinary
// memory, from which the card's is made. The first stays for good, because it counts as the newest of
// the two, and takes one to two times the buffer. So the card itself writes the first number of every
// buffer once more: then its own is the newest, and the other is let go of when the buffer has been
// asked for a few times (`settle`). A buffer of indices may not be written so.
//
// So an index is sent once and lies still: a frame draws the ranges of it that are seen
// (visibility.js), and the page keeps none.
//
// Three bytes a vertex are a format Direct3D lacks: it keeps such a buffer twice more. So colours
// lie four bytes apart (`fourBytes`), and are read as four.

import { THREE } from './three-of-page.js'
import { free } from './free.js'
import { Grow } from './grow.js'

const LEAST = 2 ** 14 // bytes; what is smaller is not worth the calls
const LARGE = 2 ** 22 // bytes; what is larger may be sent in pieces, into a buffer that is first filled with zeros
const TIMES = 12 // uses after which the copy in ordinary memory is let go of: more than eight
const known = new WeakSet()

const VERTEX = `#version 300 es
in uint own;
flat out uint first;
void main() { first = own; gl_Position = vec4(0.); }`
const FRAGMENT = `#version 300 es
precision highp float;
out vec4 none;
void main() { none = vec4(0.); }`

function writer (gl) {
  const program = gl.createProgram()
  const shaders = [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]].map(([type, text]) => {
    const shader = gl.createShader(type)
    gl.shaderSource(shader, text)
    gl.compileShader(shader)
    gl.attachShader(program, shader)
    return shader
  })
  gl.transformFeedbackVaryings(program, ['first'], gl.INTERLEAVED_ATTRIBS)
  gl.linkProgram(program)
  for (const shader of shaders) gl.deleteShader(shader)
  const [nowhere, pixel] = [gl.createFramebuffer(), gl.createRenderbuffer()]
  gl.bindRenderbuffer(gl.RENDERBUFFER, pixel)
  gl.renderbufferStorage(gl.RENDERBUFFER, gl.RGBA8, 1, 1)
  gl.bindFramebuffer(gl.FRAMEBUFFER, nowhere)
  gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, pixel)
  gl.bindRenderbuffer(gl.RENDERBUFFER, null)
  return { program, nowhere, at: gl.getAttribLocation(program, 'own'), corners: gl.createVertexArray() }
}

// The buffers of indices that are drawn in parts -> their attributes, whose `parts` say which
// (visibility.js: { n, starts in bytes, counts }).
const inParts = new WeakMap()
let latest = null // the buffer of an index sent last

const MOST = 65534 // the largest number of two bytes that names a point; the one after it ends a strip

/** An index that lies still on the graphics card, and nowhere else once it is there. `short`: its
 * numbers take two bytes: it is divided into stretches whose points lie close together (`stretches`:
 * { from, to } in the index, `base` the point its numbers count from), and the attributes of a mesh are
 * read from there on when a stretch is drawn. The bases are even, as points that lie in pairs ask.
 * `named`: the mesh has no attributes, its shader takes the number of a point for its name: it adds the
 * base itself, the attribute `blockBase`: one number an instance, so that it is read for all of a draw. A
 * uniform would do, but every sending of one makes the driver copy all the program's uniforms, for each of
 * some hundred stretches a frame. */
export function still (attribute, short = false, named = false) {
  attribute.parts = null
  attribute.named = named
  if (short && attribute.array instanceof Uint32Array) shorten(attribute)
  attribute.onUpload(() => {
    if (latest) {
      inParts.set(latest.buffer, attribute)
      if (attribute.named) latest.basesOf(attribute)
    }
    free(attribute.array)
    attribute.array = null
  })
  return attribute
}

const RUN = 65532 // of points, three to a triangle and even

/** An index of `count` points one after another, three to a triangle: one short run of numbers, which every
 * stretch reads anew from its own base on, which its shader adds (`still`, `named`). */
export function inOrder (count) {
  const attribute = still(new THREE.BufferAttribute(Uint16Array.from({ length: Math.min(count, RUN) }, (_, k) => k), 1), false, true)
  attribute.count = count
  attribute.stretches = []
  for (let from = 0; from < count; from += RUN) attribute.stretches.push({ from, to: Math.min(from + RUN, count), base: from, at: 0 })
  return attribute
}

function shorten (attribute) {
  const { array } = attribute
  const out = new Uint16Array(array.length)
  const stretches = []
  for (let from = 0; from < array.length;) {
    let [low, high, to] = [Infinity, -1, from]
    for (; to < array.length; to += 3) {
      const [a, b, c] = [array[to], array[to + 1], array[to + 2]]
      const least = Math.min(low, a, b, c)
      const most = Math.max(high, a, b, c)
      if (most - (least & ~1) > MOST) break
      low = least
      high = most
    }
    if (to === from) return // a triangle wider than that: the index stays as it is
    const base = low & ~1
    for (let i = from; i < to; i++) out[i] = array[i] - base
    stretches.push({ from, to, base })
    from = to
  }
  free(array)
  attribute.array = out
  attribute.stretches = stretches
}

const BEHIND = MOST / 2 // points

/** A mesh { positions, colours, index } with its points in the order its index names them, which it changes: every
 * stretch of an index is a draw of its own, and points that lie far apart in the buffers though side by side on the
 * map would cut it into thousands. A point named again from more than BEHIND points on is there once more. */
export function inUse (mesh) {
  const { positions, colours, index } = mesh
  const places = new Int32Array(positions.length / 3).fill(-1)
  const points = new Grow(Uint32Array, places.length)
  for (let i = 0; i < index.length; i++) {
    const p = index[i]
    if (places[p] < 0 || points.length - places[p] > BEHIND) {
      places[p] = points.length
      points.push(p)
    }
    index[i] = places[p]
  }
  const order = points.take()
  const moved = from => {
    const to = new from.constructor(3 * order.length)
    for (let k = 0, n = 0; k < order.length; k++) for (let i = 3 * order[k], end = i + 3; i < end;) to[n++] = from[i++]
    free(from)
    return to
  }
  return { ...mesh, positions: moved(positions), colours: moved(colours) }
}

// The ranges of a list (visibility.js `Parts`), cut where a stretch ends: of every stretch that is drawn
// { base, nth, starts, counts, n }.
function cutParts (parts, stretches) {
  const out = []
  let k = 0
  for (let nth = 0; nth < stretches.length; nth++) {
    const { from, to, base, at = from } = stretches[nth]
    const [starts, counts] = [[], []]
    for (; k < parts.n && parts.starts[k] / 2 < to; k++) {
      const first = parts.starts[k] / 2
      const last = first + parts.counts[k]
      starts.push(2 * (Math.max(first, from) - from + at))
      counts.push(Math.min(last, to) - Math.max(first, from))
      if (last > to) break // it goes on in the next stretch
    }
    if (starts.length) out.push({ base, nth, starts: Int32Array.from(starts), counts: Int32Array.from(counts), n: starts.length })
  }
  return out
}

/** Colours of three bytes a vertex as four. */
export function fourBytes (colours) {
  const count = colours.length / 3
  const out = new Uint8Array(4 * count)
  for (let i = 0, k = 0, n = 0; i < count; i++, k += 3, n += 4) {
    out[n] = colours[k]
    out[n + 1] = colours[k + 1]
    out[n + 2] = colours[k + 2]
  }
  return out
}

/** Makes a graphics context send its buffers and tables so. */
export function lean (gl) {
  if (known.has(gl) || typeof gl.transformFeedbackVaryings !== 'function') return
  known.add(gl)
  const { attachShader, bufferData, deleteBuffer, deleteProgram, deleteShader, drawElements, vertexAttribIPointer, vertexAttribPointer, texImage2D, texParameteri, texSubImage2D } = gl
  const many = gl.getExtension('WEBGL_multi_draw')
  const info = gl.getExtension('WEBGL_debug_renderer_info')
  const direct = /Direct3D/.test(info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : '')
  let pen = null
  const gone = new WeakSet() // programs that were deleted, though one of them may be in use yet
  // three.js keeps in mind what is bound, so all of it is put back; the browser knows it without
  // asking the card
  const settle = first => {
    const buffer = gl.getParameter(gl.ARRAY_BUFFER_BINDING)
    const [drawn, read] = [gl.getParameter(gl.DRAW_FRAMEBUFFER_BINDING), gl.getParameter(gl.READ_FRAMEBUFFER_BINDING)]
    const program = gl.getParameter(gl.CURRENT_PROGRAM)
    const corners = gl.getParameter(gl.VERTEX_ARRAY_BINDING)
    pen ??= writer(gl)
    gl.bindBuffer(gl.ARRAY_BUFFER, null)
    gl.bindVertexArray(pen.corners)
    gl.useProgram(pen.program)
    // not into the canvas: a browser would show it anew, empty
    gl.bindFramebuffer(gl.FRAMEBUFFER, pen.nowhere)
    gl.vertexAttribI4ui(pen.at, first, 0, 0, 0)
    gl.enable(gl.RASTERIZER_DISCARD)
    for (let k = 0; k < TIMES; k++) {
      gl.bindBufferRange(gl.TRANSFORM_FEEDBACK_BUFFER, 0, buffer, 0, 4)
      gl.beginTransformFeedback(gl.POINTS)
      gl.drawArrays(gl.POINTS, 0, 1)
      gl.endTransformFeedback()
      gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, null)
    }
    gl.disable(gl.RASTERIZER_DISCARD)
    gl.vertexAttrib4f(pen.at, 0, 0, 0, 1)
    if (!gone.has(program)) gl.useProgram(program)
    gl.bindVertexArray(corners)
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, drawn)
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, read)
  }
  // The zeros a large buffer was first filled with stay in memory as long as no more than a thousand
  // smaller ones were asked for: so they are, of one number each.
  const letZerosGo = () => {
    const buffer = gl.createBuffer()
    gl.bindBuffer(gl.COPY_WRITE_BUFFER, buffer)
    for (let k = 0; k < 1100; k++) bufferData.call(gl, gl.COPY_WRITE_BUFFER, 4, gl.STATIC_DRAW)
    gl.bindBuffer(gl.COPY_WRITE_BUFFER, null)
    gl.deleteBuffer(buffer)
  }
  // The browser keeps the text of a shader, its own and what it made of it, as long as a program has it, though it
  // asks for it no more once the program is linked: three.js lets go of the shaders then, but not from the program.
  const owner = new WeakMap() // shader -> the program it was put into last
  gl.attachShader = (program, shader) => {
    owner.set(shader, program)
    attachShader.call(gl, program, shader)
  }
  gl.deleteShader = shader => {
    const program = shader && owner.get(shader)
    if (program && !gone.has(program)) gl.detachShader(program, shader)
    deleteShader.call(gl, shader)
  }
  gl.deleteProgram = program => {
    if (program) gone.add(program)
    deleteProgram.call(gl, program)
  }
  gl.deleteBuffer = buffer => {
    const bases = buffer && inParts.get(buffer)?.bases
    if (bases) deleteBuffer.call(gl, bases)
    deleteBuffer.call(gl, buffer)
  }
  gl.bufferData = (target, data, usage, ...rest) => {
    bufferData.call(gl, target, data, usage, ...rest)
    latest = target === gl.ELEMENT_ARRAY_BUFFER ? { buffer: gl.getParameter(gl.ELEMENT_ARRAY_BUFFER_BINDING), basesOf } : null
    if (!(data?.byteLength >= LEAST)) return
    if (direct && target === gl.ARRAY_BUFFER && usage === gl.STATIC_DRAW) {
      settle(new Uint32Array(data.buffer.slice(data.byteOffset, data.byteOffset + 4))[0])
    }
    if (direct && data.byteLength > LARGE) letZerosGo()
    // what is let go of is given back, and what is sent leaves the page, only then
    gl.flush()
  }
  const list = (mode, type, { n, starts, counts }) => {
    if (many) { if (n) many.multiDrawElementsWEBGL(mode, counts, 0, type, starts, 0, n) }
    else for (let k = 0; k < n; k++) drawElements.call(gl, mode, counts[k], type, starts[k])
  }
  // where the attributes of a vertex array begin, by their places, and from what base they are read now
  const begins = new WeakMap()
  const readFrom = (array, base) => {
    for (const own of begins.get(array)?.values() ?? []) {
      if (own.base === base) continue
      own.base = base
      const { whole, at, size, type, normalized, stride, offset } = own
      gl.bindBuffer(gl.ARRAY_BUFFER, own.buffer)
      if (whole) vertexAttribIPointer.call(gl, at, size, type, stride, offset + base * stride)
      else vertexAttribPointer.call(gl, at, size, type, normalized, stride, offset + base * stride)
    }
  }
  const places = new WeakMap() // program -> its place for `blockBase`
  const named = new WeakMap() // vertex array -> { at, nth }: the place, and which base is read there now
  // The bases of an index's stretches lie in a small buffer of their own.
  const basesOf = attribute => {
    if (!attribute.bases) {
      gl.bindBuffer(gl.ARRAY_BUFFER, attribute.bases = gl.createBuffer())
      bufferData.call(gl, gl.ARRAY_BUFFER, Uint32Array.from(attribute.stretches ?? [{ base: 0 }], ({ base }) => base), gl.STATIC_DRAW)
    }
    return attribute.bases
  }
  const nameFrom = (array, attribute, nth) => {
    let own = named.get(array)
    if (!own) {
      const program = gl.getParameter(gl.CURRENT_PROGRAM)
      if (!places.has(program)) places.set(program, gl.getAttribLocation(program, 'blockBase'))
      named.set(array, own = { at: places.get(program), nth: -1 })
      if (own.at >= 0) {
        gl.enableVertexAttribArray(own.at)
        gl.vertexAttribDivisor(own.at, 1)
      }
    }
    if (own.at < 0 || own.nth === nth) return
    own.nth = nth
    gl.bindBuffer(gl.ARRAY_BUFFER, basesOf(attribute))
    vertexAttribIPointer.call(gl, own.at, 1, gl.UNSIGNED_INT, 4, 4 * nth)
  }
  gl.drawElements = (mode, count, type, offset) => {
    if (!count) return
    const attribute = inParts.get(gl.getParameter(gl.ELEMENT_ARRAY_BUFFER_BINDING))
    if (!attribute) return drawElements.call(gl, mode, count, type, offset)
    const { parts, stretches } = attribute
    const array = stretches || attribute.named ? gl.getParameter(gl.VERTEX_ARRAY_BINDING) : null
    if (stretches) {
      const drawn = parts ? parts.cut ??= cutParts(parts, stretches) : cutParts({ n: 1, starts: [offset], counts: [count] }, stretches)
      for (const part of drawn) {
        if (attribute.named) nameFrom(array, attribute, part.nth)
        else readFrom(array, part.base)
        list(mode, type, part)
      }
      return
    }
    if (attribute.named) nameFrom(array, attribute, 0)
    if (parts) list(mode, type, parts)
    else drawElements.call(gl, mode, count, type, offset)
  }
  const begin = own => {
    const array = gl.getParameter(gl.VERTEX_ARRAY_BINDING)
    if (!array) return
    if (!begins.has(array)) begins.set(array, new Map())
    begins.get(array).set(own.at, { ...own, buffer: gl.getParameter(gl.ARRAY_BUFFER_BINDING), base: 0 })
  }
  gl.vertexAttribPointer = (at, size, type, normalized, stride, offset) => {
    if (size === 3 && type === gl.UNSIGNED_BYTE && stride === 4) size = 4
    begin({ at, size, type, normalized, stride, offset })
    vertexAttribPointer.call(gl, at, size, type, normalized, stride, offset)
  }
  gl.vertexAttribIPointer = (at, size, type, stride, offset) => {
    begin({ whole: true, at, size, type, stride, offset })
    vertexAttribIPointer.call(gl, at, size, type, stride, offset)
  }
  // A picture to be drawn into that is asked for without saying how many smaller copies it has gets the room for
  // all of them, half as much again; one that is read without them says so. It is cleared at once as a whole,
  // or as many zeros would be sent there before it is first drawn into.
  let copies = true // whether the picture bound last is read by its smaller copies
  const blank = gl.createFramebuffer()
  const clearAll = () => {
    const [drawn, read] = [gl.getParameter(gl.DRAW_FRAMEBUFFER_BINDING), gl.getParameter(gl.READ_FRAMEBUFFER_BINDING)]
    const [cut, mask] = [gl.isEnabled(gl.SCISSOR_TEST), gl.getParameter(gl.COLOR_WRITEMASK)]
    gl.bindFramebuffer(gl.FRAMEBUFFER, blank)
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, gl.getParameter(gl.TEXTURE_BINDING_2D), 0)
    if (cut) gl.disable(gl.SCISSOR_TEST)
    gl.colorMask(true, true, true, true)
    gl.clearBufferfv(gl.COLOR, 0, [0, 0, 0, 0])
    gl.colorMask(...mask)
    if (cut) gl.enable(gl.SCISSOR_TEST)
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, null, 0)
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, drawn)
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, read)
  }
  gl.texParameteri = (target, name, value) => {
    if (target === gl.TEXTURE_2D && name === gl.TEXTURE_MIN_FILTER) copies = value !== gl.NEAREST && value !== gl.LINEAR
    texParameteri.call(gl, target, name, value)
  }
  gl.texImage2D = (...given) => {
    const [target, level, format, w, h, , as] = given
    const counted = [gl.RED_INTEGER, gl.RG_INTEGER, gl.RGBA_INTEGER].includes(as)
    if (!direct || copies || counted || target !== gl.TEXTURE_2D || level || given.length < 9 || given[8] !== null) return texImage2D.apply(gl, given)
    gl.texStorage2D(target, 1, format, w, h)
    clearAll()
  }
  gl.texSubImage2D = (...given) => {
    texSubImage2D.apply(gl, given)
    if (given[8]?.byteLength >= LEAST) gl.flush()
  }
}
