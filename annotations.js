// Private analysis marks use board coordinates. No match event is sent.
export function annotations(board) {
  const overlay = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  overlay.setAttribute('viewBox', '0 0 800 800')
  overlay.setAttribute('aria-hidden', 'true')
  overlay.classList.add('marks')
  let toggle, stroke
  const marks = new Map()

  function clear() {
    marks.clear()
    overlay.replaceChildren()
    overlay.remove()
    toggle?.setAttribute('aria-pressed', 'false')
    board.classList.remove('drawing')
    stroke = null
  }
  function attach(button) {
    toggle = button
    button.onclick = () => {
      if (board.classList.contains('drawing')) return clear()
      button.setAttribute('aria-pressed', 'true')
      board.classList.add('drawing')
    }
  }
  function center(cell) {
    const index = Array.prototype.indexOf.call(board.children, cell)
    return [50 + (index % 8) * 100, 50 + Math.floor(index / 8) * 100]
  }
  function shape(a, b) {
    const [x, y] = center(a)
    if (a === b)
      return `<rect x="${x - 45}" y="${y - 45}" width="90" height="90" fill="#fd736b" fill-opacity=".42" stroke="#bb2743" stroke-width="7"/>`
    const [u, v] = center(b)
    const angle = (Math.atan2(v - y, u - x) * 180) / Math.PI
    const length = Math.hypot(v - y, u - x)
    return `<path transform="translate(${x},${y}) rotate(${angle})" d="M 0 -10 H ${length - 40} v -18 L ${length} 0 l -40 28 v -18 H 0 Z"
      fill="#ffba31" stroke="#6d2822" stroke-width="4" stroke-linejoin="round"/>`
  }
  function paint(preview = '') {
    if (!overlay.isConnected) board.append(overlay)
    overlay.innerHTML = [...marks.values()].join('') + preview
  }
  board.addEventListener('contextmenu', (e) => e.preventDefault())
  board.addEventListener(
    'pointerdown',
    (e) => {
      const from = e.target.closest('.cell')
      if (!from || !e.isPrimary) return
      if (e.button !== 2 && !board.classList.contains('drawing')) return clear()
      e.preventDefault()
      e.stopImmediatePropagation()
      stroke = { id: e.pointerId, from }
      board.setPointerCapture(e.pointerId)
      paint(shape(from, from))
    },
    true,
  )
  function target(e) {
    return document.elementFromPoint(e.clientX, e.clientY)?.closest('.cell')
  }
  board.addEventListener('pointermove', (e) => {
    if (stroke?.id !== e.pointerId) return
    const to = target(e)
    if (to === stroke.to) return
    stroke.to = to
    paint(to ? shape(stroke.from, to) : '')
  })
  board.addEventListener('pointerup', (e) => {
    if (stroke?.id !== e.pointerId) return
    const to = target(e)
    const { from } = stroke
    if (to) {
      const key = from.dataset.square + to.dataset.square
      if (!marks.delete(key)) marks.set(key, shape(from, to))
    }
    stroke = null
    paint()
  })
  board.addEventListener('lostpointercapture', (e) => {
    if (stroke?.id === e.pointerId) {
      stroke = null
      paint()
    }
  })
  return { attach, clear }
}
