// The picture of a map drawn light is drawn beside the canvas, with two samples a pixel, and laid into it
// when it is ready. A canvas that a browser smooths itself has four samples of colour and of depth, which
// with a telephone's pixels take more memory than any other picture of the map: 42 MB against 21.

const SAMPLES = 2

/** Has all that is drawn on the canvas of a context drawn beside it. Gives { fit (): the canvas has another
 * size, show (): what was drawn goes to the canvas }, or null where the card cannot lay it into this canvas. */
export function screenOf (gl) {
  const { bindFramebuffer, canvas, drawBuffers } = gl
  const frame = gl.createFramebuffer()
  const parts = [[gl.RGB8, gl.COLOR_ATTACHMENT0], [gl.DEPTH24_STENCIL8, gl.DEPTH_STENCIL_ATTACHMENT]].map(([format, place]) => ({ format, place, store: gl.createRenderbuffer() }))
  const fit = () => {
    const bound = gl.getParameter(gl.DRAW_FRAMEBUFFER_BINDING)
    bindFramebuffer.call(gl, gl.DRAW_FRAMEBUFFER, frame)
    for (const { format, place, store } of parts) {
      gl.bindRenderbuffer(gl.RENDERBUFFER, store)
      gl.renderbufferStorageMultisample(gl.RENDERBUFFER, SAMPLES, format, canvas.width, canvas.height)
      gl.framebufferRenderbuffer(gl.DRAW_FRAMEBUFFER, place, gl.RENDERBUFFER, store)
    }
    gl.bindRenderbuffer(gl.RENDERBUFFER, null)
    bindFramebuffer.call(gl, gl.DRAW_FRAMEBUFFER, bound)
  }
  const show = () => {
    bindFramebuffer.call(gl, gl.READ_FRAMEBUFFER, frame)
    bindFramebuffer.call(gl, gl.DRAW_FRAMEBUFFER, null)
    gl.blitFramebuffer(0, 0, canvas.width, canvas.height, 0, 0, canvas.width, canvas.height, gl.COLOR_BUFFER_BIT, gl.NEAREST)
    gl.invalidateFramebuffer(gl.READ_FRAMEBUFFER, parts.map(({ place }) => place))
    bindFramebuffer.call(gl, gl.FRAMEBUFFER, frame)
  }
  while (gl.getError()) { /* of what was asked before */ }
  fit()
  show()
  if (gl.getError() || gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
    bindFramebuffer.call(gl, gl.FRAMEBUFFER, null)
    gl.deleteFramebuffer(frame)
    for (const { store } of parts) gl.deleteRenderbuffer(store)
    return null
  }
  // three.js asks for the canvas by none
  gl.bindFramebuffer = (target, given) => bindFramebuffer.call(gl, target, given ?? frame)
  gl.drawBuffers = list => drawBuffers.call(gl, list[0] === gl.BACK ? [gl.COLOR_ATTACHMENT0] : list)
  return { fit, show }
}
