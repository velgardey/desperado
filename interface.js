import { color, emblem } from './effects.js'
import { power } from './library.js'
import { levelText, levelTime, turnCap } from './powers.js'
import { slotPreview } from './preview.js'
import { icon } from './art.js'

const trophies = ['duo', 'scroll', 'key', 'cup', 'duel', 'hourglass']
export function relic(name) {
  const i = trophies.indexOf(name)
  return `<i class="relic" aria-hidden="true" style="background-position:${(i % 3) * 50}% ${Math.floor(i / 3) * 100}%"></i>`
}

export function meter(label) {
  return `<div role="progressbar" class="fuse" aria-label="${label}" aria-valuemin="0"><i></i></div>`
}
export function paintMeter(el, ms, max) {
  const value = Math.min(max, Math.ceil(ms / 1000))
  el.setAttribute('aria-valuemax', max)
  el.setAttribute('aria-valuenow', value)
  el.setAttribute('aria-valuetext', value + ' seconds')
  el.classList.toggle('urgent', value <= 5)
  el.classList.toggle('low', value <= 10)
  el.firstChild.style.transform = 'scaleX(' + Math.max(0, Math.min(1, ms / (1000 * max))) + ')'
}

const tip = document.createElement('div')
tip.id = 'tooltip'
tip.setAttribute('role', 'tooltip')
tip.hidden = true
document.body.append(tip)
let source
export function hideTip() {
  if (!source) return
  document.querySelectorAll('.inspected').forEach((cell) => cell.classList.remove('inspected'))
  source.removeAttribute('aria-describedby')
  tip.hidden = true
  tip.replaceChildren()
  source = null
}
function reveal(button, p, level, inspect) {
  hideTip()
  const info = inspect(p)
  source = button
  button.setAttribute('aria-describedby', tip.id)
  tip.style.setProperty('--tint', color(p.id))
  tip.innerHTML = `<div class="tip-window" aria-hidden="true"><div class="demo-board"></div></div>
    <div class="tip-text"><strong>${p.name} · Lv. ${level}</strong>
    <span>${levelText(p, level)}</span>${info ? `<small>${info}</small>` : ''}
    <small class="sample"></small></div>`
  const move = slotPreview(tip.querySelector('.demo-board'), p, level, button.closest('.player').id)
  tip.querySelector('.sample').textContent = 'Example · ' + move
  tip.hidden = false
  const rect = button.getBoundingClientRect()
  const board = document.querySelector('#board').getBoundingClientRect()
  const aside = innerWidth - board.right >= tip.offsetWidth + 28
  tip.style.left = aside
    ? board.right + 20 + 'px'
    : Math.max(
        8,
        Math.min(innerWidth - tip.offsetWidth - 8, rect.left + rect.width / 2 - tip.offsetWidth / 2),
      ) + 'px'
  const above = rect.top - tip.offsetHeight - 9
  const below = rect.bottom + 9
  const limit = innerHeight - 6 - tip.offsetHeight
  // On phones keep the back ranks visible as you inspect their powers.
  let top = rect.top > innerHeight / 2 ? above : below
  if (!aside && rect.bottom <= board.top) top = above >= 6 ? above : board.bottom + 8
  if (!aside && rect.top >= board.bottom) top = below <= limit ? below : board.top - tip.offsetHeight - 8
  if (!aside && top < 6 && below <= limit) top = below
  if (!aside && top > limit && above >= 6) top = above
  tip.style.top = Math.max(6, Math.min(limit, top)) + 'px'
}
document.addEventListener(
  'pointerdown',
  (e) => {
    if (!source?.contains(e.target)) hideTip()
  },
  true,
)
window.addEventListener('resize', hideTip)
window.addEventListener(
  'scroll',
  (e) => {
    if (source && e.target === source.parentElement && source.matches(':focus-visible')) {
      const rect = source.getBoundingClientRect()
      const box = e.target.getBoundingClientRect()
      if (rect.left >= box.left && rect.right <= box.right) return
    }
    hideTip()
  },
  true,
)
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') hideTip()
})

// Keep the scroll position when a move leaves the inventory unchanged.
export function inventory(root, player, inspect) {
  root.innerHTML = `<button class="page-back" aria-label="Previous ${player} powers" hidden>${icon('right')}</button>
    <div class="slots" role="group" aria-label="${player} power slots"></div>
    <button class="page-next" aria-label="Next ${player} powers" hidden>${icon('right')}</button>`
  const el = root.querySelector('.slots')
  const back = root.firstElementChild
  const next = root.lastElementChild
  let previous,
    count = 0
  function edges() {
    back.disabled = el.scrollLeft <= 1
    next.disabled = el.scrollLeft + el.clientWidth >= el.scrollWidth - 1
  }
  function layout() {
    if (!root.clientWidth || !el.firstElementChild) return
    const style = getComputedStyle(el)
    const gap = parseFloat(style.columnGap)
    const width = el.firstElementChild.getBoundingClientRect().width
    const space = root.clientWidth - 2 * parseFloat(style.paddingLeft)
    const capacity = Math.max(1, Math.floor((space + gap) / (width + gap)))
    back.hidden = next.hidden = count <= capacity
    const total = Math.max(count, capacity)
    while (el.childElementCount > total) el.lastElementChild.remove()
    while (el.childElementCount < total) vacant()
    edges()
  }
  function vacant() {
    el.insertAdjacentHTML(
      'beforeend',
      '<span aria-hidden="true" class="slot vacant">' + icon('bolt') + '</span>',
    )
  }
  function page(direction) {
    el.scrollBy({
      left: direction * Math.max(1, el.clientWidth - el.firstElementChild.offsetWidth),
      behavior: matchMedia('(prefers-reduced-motion:reduce)').matches ? 'instant' : 'smooth',
    })
  }
  back.onclick = () => page(-1)
  next.onclick = () => page(1)
  el.onscroll = edges
  el.onkeydown = (e) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
    e.preventDefault()
    const target = e.key === 'ArrowLeft' ? e.target.previousElementSibling : e.target.nextElementSibling
    if (!target?.matches('button')) return
    target.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    target.focus({ preventScroll: true })
  }
  root.addEventListener(
    'wheel',
    (e) => {
      // Leave horizontal trackpad gestures and browser zoom native.
      if (back.hidden || e.ctrlKey || e.shiftKey || Math.abs(e.deltaX) >= Math.abs(e.deltaY)) return
      if (e.deltaY < 0 ? back.disabled : next.disabled) return
      e.preventDefault()
      const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? el.clientWidth : 1
      el.scrollLeft += e.deltaY * unit
    },
    { passive: false },
  )
  new ResizeObserver(layout).observe(root)
  return (levels) => {
    const key = JSON.stringify(levels)
    if (key === previous) return
    previous = key
    el.replaceChildren()
    fillSlots(el, levels, inspect)
    count = el.childElementCount
    if (!count) vacant()
    el.scrollLeft = 0
    layout()
  }
}

function fillSlots(el, levels, inspect) {
  for (const [id, level] of Object.entries(levels).reverse()) {
    const p = power(id)
    const btn = document.createElement('button')
    btn.className = 'slot'
    btn.style.setProperty('--tint', color(id))
    btn.ariaLabel = p.name + ' level ' + level
    btn.innerHTML = emblem(id) + '<b>' + level + '</b>'
    btn.onpointerenter = (e) => {
      if (e.pointerType === 'mouse') reveal(btn, p, level, inspect)
    }
    btn.onpointerleave = (e) => {
      if (e.pointerType === 'mouse') hideTip()
    }
    btn.onfocus = () => {
      if (btn.matches(':focus-visible')) reveal(btn, p, level, inspect)
    }
    btn.onblur = hideTip
    btn.onclick = (e) => {
      if (e.pointerType === 'touch' && source === btn) hideTip()
      else reveal(btn, p, level, inspect)
    }
    el.append(btn)
  }
}

const endings = {
  mate: 'Mate if picked',
  stalemate: 'Draw by stalemate',
  material: 'Draw by insufficient material',
}

export function offerCards(options, offer) {
  return offer
    .map((id, index) => {
      const p = power(id)
      const { level, added, outcome, secondsAdded, missing, timeOnly, secondsAfter } = options.find(
        (o) => o.id === id,
      )
      const bonus = secondsAdded
        ? '+' + secondsAdded + 's this turn'
        : secondsAfter === turnCap
          ? 'Clock at cap'
          : 'Field open'
      const status = added
        ? '+' + added + ' move' + (added === 1 ? '' : 's')
        : missing
          ? 'No matching piece'
          : timeOnly
            ? 'Time only'
            : 'No new move yet'
      const hint = endings[outcome] || status + ' · ' + bonus
      return `<div class="offer-frame" style="--i:${index}">
      <button class="offer" data-id="${id}" data-field="${p.field}" aria-label="Pick ${p.name} level ${level}" aria-describedby="details-${id}">
        <span class="vignette">${emblem(id)}</span>
        <span class="details" id="details-${id}">
          <span class="kind">${p.field ? 'Field' : 'Power'} <i></i> Lv. ${level}</span>
          <strong>${p.name}</strong>
          <span>${p.at(level)}</span><small>${level === p.max ? 'Max level. ' + levelTime(p, level) : p.upgrade}</small>
          <b class="${outcome ? 'danger' : added ? 'adds' : 'setup'}">${hint}</b>
        </span>
      </button>
      <button class="demo-open" data-preview="${id}" aria-label="Preview ${p.name}">${icon('play')} Preview</button>
      </div>`
    })
    .join('')
}
