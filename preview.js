import { example } from './examples.js'
import { levelText } from './powers.js'
import { icon, sprites } from './art.js'
import { cast, color, emblem } from './effects.js'

const pieces = { p: 'Pawn', n: 'Knight', r: 'Rook', b: 'Bishop', q: 'Queen' }
const reduced = matchMedia('(prefers-reduced-motion: reduce)')

// Work in squares so the path, sprite and arrow scale together on rotation.
function draw(root, demo, side) {
  const { from, to, piece, mode, extras, field } = demo
  const files = side === 'w' ? 'abcdefgh' : 'hgfedcba'
  const ranks = side === 'w' ? '87654321' : '12345678'
  const pos = (s) => [files.indexOf(s[0]), ranks.indexOf(s[1])]
  const [x, y] = pos(from)
  const [u, v] = pos(to)
  const dx = u - x,
    dy = v - y
  const tiles = [...ranks].flatMap((rank, j) =>
    [...files].map((file, i) => {
      const s = file + rank
      const classes = [(i + j) % 2 ? 'dark' : 'light']
      if (field.includes(s)) classes.push('affected')
      if (s === from) classes.push('origin')
      if (s === to) classes.push('destination')
      const other = extras.find((e) => e.square === s)
      return `<span class="${classes.join(' ')}">
      ${other ? `<img alt="" src="${sprites[(other.color || side) + other.piece]}">` : ''}
      ${!i ? `<small class="rank">${rank}</small>` : ''}
      ${j === 7 ? `<small class="file">${file}</small>` : ''}
    </span>`
    }),
  )
  const jump = mode === 'jump'
  const warp = mode === 'warp'
  const lift = jump ? 2 : 0
  // Bend the path around the intervening piece, including on vertical jumps.
  const length = Math.hypot(dx, dy)
  // Bend inward for jumps along the top or right edge.
  const bendX = dx ? (Math.sign(dx) * dy * lift) / length : x === 7 ? -lift : lift
  const bendY = ((y === 0 && !dy ? 1 : -1) * Math.abs(dx) * lift) / length
  const path = `M${x + 0.5} ${y + 0.5} Q${(x + u + 1) / 2 + bendX} ${(y + v + 1) / 2 + bendY} ${u + 0.5} ${v + 0.5}`
  const image = sprites[side + piece]
  root.innerHTML =
    tiles.join('') +
    `
    <svg viewBox="0 0 8 8" fill="none" aria-hidden="true" stroke-linecap="round" ${warp ? 'stroke-dasharray=".15 .22"' : ''}>
      <path d="${path}" stroke="#281735" stroke-width=".17"/>
      <path d="${path}" stroke="#fff9a2" stroke-width=".08"/>
    </svg>
    <img class="demo-ghost" alt="" src="${image}" style="left:${x * 12.5}%;top:${y * 12.5}%">
    <img class="demo-piece" alt="" src="${image}" style="left:${u * 12.5}%;top:${v * 12.5}%">`

  const actor = root.querySelector('.demo-piece')
  function frame(t) {
    const curve = 2 * t * (1 - t)
    const scale = warp ? Math.abs(1 - 2 * t) : 1 + lift * curve * 0.28
    const progress = warp ? (t < 0.5 ? 0 : 1) : t
    const left = dx * (progress - 1) + bendX * curve
    const top = dy * (progress - 1) + bendY * curve
    return { transform: `translate(${100 * left}%,${100 * top}%) scale(${scale})` }
  }
  const frames = Array.from({ length: 21 }, (_, i) => ({ ...frame(i / 20), offset: 0.23 + (0.48 * i) / 20 }))
  // Cross the board while the piece is fully inside the pipe.
  if (warp)
    frames.splice(10, 0, { ...frame(0.5), transform: `translate(${-dx * 100}%,0) scale(0)`, offset: 0.47 })
  return (delay = 0) => {
    actor.getAnimations().forEach((a) => a.cancel())
    if (reduced.matches) return
    actor.animate([frame(0), ...frames, frame(1)], {
      delay,
      fill: 'backwards',
      duration: 2200,
      iterations: 2,
    })
  }
}

// Tooltips share the same movement, field overlay and reduced-motion diagram.
export function slotPreview(root, perk, level, side) {
  const demo = example(perk.id, level, side)
  // Crop unused ranks and files in the tiny slot preview. Keep every
  // participating piece visible, including the holder of Hot Zone.
  const positions = [demo.from, demo.to, ...demo.extras.map((p) => p.square)]
  const columns = positions.map((s) => 'abcdefgh'.indexOf(s[0]))
  const rows = positions.map((s) => 8 - Number(s[1]))
  const span = (axis) => Math.max(...axis) - Math.min(...axis)
  const size = Math.min(8, Math.max(5, 3 + span(columns), 3 + span(rows)))
  function offset(axis) {
    const start = Math.floor((Math.min(...axis) + Math.max(...axis) + 1 - size) / 2)
    const clipped = Math.max(0, Math.min(8 - size, start))
    return (-100 * (side === 'w' ? clipped : 8 - size - clipped)) / 8 + '%'
  }
  root.style.width = 800 / size + '%'
  root.style.transform = `translate(${offset(columns)},${offset(rows)})`
  draw(root, demo, side)()
  return demo.from + ' → ' + demo.to
}

// The preview renders a snapshot and cannot submit a pick.
export function showPreview(root, perk, { side = 'w', level = 1, live, back } = {}) {
  root.style.setProperty('--tint', color(perk.id))
  root.innerHTML = `
    <div class="demo-top">
      <button class="demo-icon" aria-label="Play ${perk.name} emblem effect">${emblem(perk.id)}</button>
      ${
        back
          ? `<strong>${perk.name} · Lv. ${level}</strong>`
          : `<div class="demo-levels" role="group" aria-label="Preview level">${[1, 2, 3].map((n) => `<button data-level="${n}">Lv. ${n}</button>`).join('')}</div>`
      }
    </div>
    <div class="demo-scene">
      <div class="demo-board" aria-hidden="true"></div>
      <div class="demo-info">
        <div class="demo-copy" aria-live="polite"></div>
        <div class="demo-actions">
          ${back ? '<button class="demo-back">Back to choices</button>' : ''}
          <button class="demo-replay">${icon('play')} Replay</button>
        </div>
      </div>
    </div>${back ? '' : '<p class="demo-rule"></p>'}`
  const badge = root.querySelector('.demo-icon')
  badge.onclick = () => cast(badge, perk.id)
  const levels = root.querySelectorAll('[data-level]')
  const replay = root.querySelector('.demo-replay')
  function play(n) {
    const demo = live || example(perk.id, n, side)
    if (!back) root.querySelector('.demo-rule').textContent = levelText(perk, n)
    root.classList.toggle('live-example', !!live)
    for (const btn of levels) btn.setAttribute('aria-pressed', Number(btn.dataset.level) === n)
    root.querySelector('.demo-copy').innerHTML =
      `<strong>${pieces[demo.piece]} · ${demo.from} → ${demo.to}</strong><span>${demo.caption}</span>`
    const animate = draw(root.querySelector('.demo-board'), demo, side)
    replay.onclick = () => animate()
    replay.hidden = reduced.matches
    animate(document.documentElement.dataset.cardTurn ? 380 : 0)
  }
  for (const btn of levels) btn.onclick = () => play(Number(btn.dataset.level))
  if (back) root.querySelector('.demo-back').onclick = back
  play(level)
}

// Older browsers can still turn each face without capturing the page.
async function turnFaces(from, to, swap, reverse) {
  const direction = reverse ? -1 : 1
  const edge = (sign) => `perspective(1100px) rotateY(${sign * 90}deg) scale(${sign === 1 ? 1.12 : 0.8})`
  await from.animate([{ transform: 'none' }, { transform: edge(direction) }], {
    duration: 200,
    easing: 'ease-in',
  }).finished
  if (!swap()) return
  await to.animate([{ transform: edge(-direction) }, { transform: 'none' }], {
    duration: 240,
    easing: 'ease-out',
  }).finished
}

// A named snapshot tracks the card's position and size, including scroll offsets.
let turning
export async function flipPreview(card, panel, change, reverse = false) {
  const [from, to] = reverse ? [panel, card] : [card, panel]
  const root = document.documentElement
  if (turning) {
    // Honor Escape even while the card is expanding.
    if (!reverse || root.dataset.cardTurn !== 'open') return
    await turning
    if (!panel.open || turning) return
  }
  function swap() {
    // The server may have picked a card at the deadline.
    if (panel.id === 'match' && (!panel.open || !card.isConnected)) return false
    change()
    return true
  }
  if (reduced.matches || !card.isConnected) return swap()

  root.dataset.cardTurn = reverse ? 'back' : 'open'
  try {
    if (document.startViewTransition) {
      from.style.viewTransitionName = 'power-card'
      const transition = document.startViewTransition(() => {
        from.style.viewTransitionName = ''
        if (swap()) to.style.viewTransitionName = 'power-card'
      })
      turning = transition.finished
    } else {
      turning = turnFaces(from, to, swap, reverse)
    }
    await turning
  } catch (err) {
    if (err.name !== 'AbortError') throw err
  } finally {
    turning = null
    from.style.viewTransitionName = to.style.viewTransitionName = ''
    delete root.dataset.cardTurn
  }
}
