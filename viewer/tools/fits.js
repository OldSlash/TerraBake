// What does not fit on a page, found in the page itself (check-words.mjs hands this function to it):
// texts cut off or reaching out of their button or box, texts over one another, and controls outside
// the window. Pixels are those of the page. It is one function without imports, since it runs there.

/** { kind, at, text, by } of every fault below `root`: `kind` is cut, split (a word over two lines), out, over, near
 * (two buttons whose names read as one word), window or hint, `at` names the element, `by` how many pixels, of a word in how many parts. */
export function faults (root = document.body) {
  const GIVE = 1.5 // a letter may reach a hair out of its line
  const NEAR = 3 // the least between the names of two buttons
  const BOX = 'button, a, label, td, th, summary, li, p, h1, h2, h3, .bar, .language, .note, .help, .backdrop-text, #selection, #error'
  // these cut on purpose what is data and not words: the place of a map, and the counters on a telephone
  const DATA = '.place, #counters, pre, textarea, option, svg, canvas, script, style'
  const found = []
  const name = node => {
    const own = node.id ? `#${node.id}` : `${node.localName}${[...node.classList].map(c => `.${c}`).join('')}`
    const up = node.id ? null : node.parentElement?.closest('[id]')
    return up ? `#${up.id} ${own}` : own
  }
  const tell = (kind, node, text, by) => found.push({ kind, at: name(node), text: text.trim().replace(/\s+/g, ' ').slice(0, 60), by: Math.round(by) })

  // the part of the window the text of a node can be seen in: the node cuts it, and every box around
  const windowOf = node => {
    let [left, top, right, bottom] = [-Infinity, -Infinity, Infinity, Infinity]
    for (let up = node; up && up !== document.documentElement; up = up.parentElement) {
      const { overflowX, overflowY } = getComputedStyle(up)
      const box = up.getBoundingClientRect()
      if (overflowX !== 'visible') { left = Math.max(left, box.left); right = Math.min(right, box.right) }
      if (overflowY !== 'visible') { top = Math.max(top, box.top); bottom = Math.min(bottom, box.bottom) }
      if (getComputedStyle(up).position === 'fixed') break
    }
    return { left, top, right, bottom }
  }
  const scrolls = (node, axis) => {
    for (let up = node; up && up !== document.documentElement; up = up.parentElement) {
      if (/auto|scroll/.test(getComputedStyle(up)[`overflow${axis}`])) return true
      if (getComputedStyle(up).position === 'fixed') return false
    }
    return false
  }

  const texts = []
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  const range = document.createRange()
  while (walker.nextNode()) {
    const { currentNode: text } = walker
    const node = text.parentElement
    if (!text.data.trim() || !node || node.closest(DATA) || !node.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue
    range.selectNodeContents(text)
    const seen = windowOf(node)
    const lines = [...range.getClientRects()].filter(r => r.width > 0.5 && r.height > 0.5)
    for (const r of lines) {
      // sideways nothing may be cut; downwards a box that scrolls shows the rest
      if (r.right > seen.right + GIVE && !scrolls(node, 'X')) tell('cut', node, text.data, r.right - seen.right)
      if (r.left < seen.left - GIVE && !scrolls(node, 'X')) tell('cut', node, text.data, seen.left - r.left)
      if ((r.right > innerWidth + GIVE || r.left < -GIVE) && !scrolls(node, 'X')) tell('window', node, text.data, Math.max(r.right - innerWidth, -r.left))
      if ((r.bottom > innerHeight + GIVE || r.top < -GIVE) && !scrolls(node, 'Y')) tell('window', node, text.data, Math.max(r.bottom - innerHeight, -r.top))
    }
    // a word broken in the middle, where the language breaks between words
    for (const word of text.data.matchAll(/(?<![\p{L}\p{N}_./-])[\p{Lu}\p{Ll}]{3,}(?![\p{L}\p{N}_./-])/gu)) {
      range.setStart(text, word.index)
      range.setEnd(text, word.index + word[0].length)
      const parts = [...range.getClientRects()].filter(r => r.width > 0.5)
      if (parts.length > 1 && parts.at(-1).top - parts[0].top > 3) tell('split', node, word[0], parts.length)
    }
    const box = node.closest(BOX)
    const own = box?.getBoundingClientRect()
    for (const r of own ? lines : []) {
      const by = Math.max(r.right - own.right, own.left - r.left, r.bottom - own.bottom - 2, own.top - r.top - 2)
      if (by > GIVE) tell('out', box, text.data, by)
    }
    for (const r of lines) {
      const part = { left: Math.max(r.left, seen.left), top: Math.max(r.top, seen.top), right: Math.min(r.right, seen.right), bottom: Math.min(r.bottom, seen.bottom) }
      if (part.right - part.left > 1 && part.bottom - part.top > 1) texts.push({ node, text: text.data, layer: node.closest('#controls, #corner, #back, #counters, #error, .top-bar, #maps main, #panel-side, #panel-map'), ...part })
    }
  }
  // Two texts over one another, unless one belongs to what lies in front of all else on purpose.
  for (let i = 0; i < texts.length; i++) {
    const a = texts[i]
    for (let k = i + 1; k < texts.length; k++) {
      const b = texts[k]
      if (a.node === b.node) continue
      const [w, h] = [Math.min(a.right, b.right) - Math.max(a.left, b.left), Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top)]
      if (w > 2 && h > 3) tell('over', a.node, `${a.text} | ${b.text}`, Math.min(w, h))
      // the names of two buttons side by side must not read as one word
      else if (w > -NEAR && h > 6 && a.node.closest('button') && b.node.closest('button') && a.node.closest('button') !== b.node.closest('button')) tell('near', a.node, `${a.text} | ${b.text}`, -w)
    }
  }
  // Boxes over one another that are laid out beside each other: buttons and what stands in the corners.
  const boxes = [...root.querySelectorAll('button, .language, #counters, #back, .bar, #sheet, .actions')].filter(node => node.checkVisibility({ visibilityProperty: true }) && !scrolls(node, 'Y'))
  boxes.forEach((a, i) => {
    const r = a.getBoundingClientRect()
    if (r.right > innerWidth + GIVE || r.left < -GIVE || r.bottom > innerHeight + GIVE || r.top < -GIVE) tell('window', a, a.textContent, Math.max(r.right - innerWidth, -r.left, r.bottom - innerHeight, -r.top))
    for (const b of boxes.slice(i + 1)) {
      if (a.contains(b) || b.contains(a)) continue
      const s = b.getBoundingClientRect()
      const [w, h] = [Math.min(r.right, s.right) - Math.max(r.left, s.left), Math.min(r.bottom, s.bottom) - Math.max(r.top, s.top)]
      if (w > 1 && h > 1) tell('over', a, `${a.textContent} | ${b.textContent}`, Math.min(w, h))
    }
  })
  // the hint in an empty field, which no layout measures
  const pen = document.createElement('canvas').getContext('2d')
  for (const field of root.querySelectorAll('input[placeholder]')) {
    if (!field.checkVisibility() || !field.placeholder || field.value) continue
    const style = getComputedStyle(field)
    pen.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`
    const room = field.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)
    const wide = pen.measureText(field.placeholder).width
    if (wide > room + GIVE) tell('hint', field, field.placeholder, wide - room)
  }
  return found
}
