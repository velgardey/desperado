import { color, emblem } from './effects.js'
import { power } from './library.js'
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
  tip.hidden = true
  source = null
}
function reveal(button, p, level) {
  source = button
  tip.style.setProperty('--tint', color(p.id))
  tip.innerHTML = `${emblem(p.id)}<div><strong>${p.name} · Lv. ${level}</strong><span>${p.description} ${p.upgrade}</span></div>`
  tip.hidden = false
  const rect = button.getBoundingClientRect()
  tip.style.left =
    Math.max(
      8,
      Math.min(innerWidth - tip.offsetWidth - 8, rect.left + rect.width / 2 - tip.offsetWidth / 2),
    ) + 'px'
  tip.style.top = (rect.top > innerHeight / 2 ? rect.top - tip.offsetHeight - 9 : rect.bottom + 9) + 'px'
}
document.addEventListener(
  'pointerdown',
  (e) => {
    if (!source?.contains(e.target)) hideTip()
  },
  true,
)
window.addEventListener('resize', hideTip)
window.addEventListener('scroll', hideTip, true)
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') hideTip()
})

export function slots(el, levels) {
  el.replaceChildren()
  for (const [id, level] of Object.entries(levels).reverse()) {
    const p = power(id)
    const btn = document.createElement('button')
    btn.className = 'slot'
    btn.style.setProperty('--tint', color(id))
    btn.ariaLabel = p.name + ' level ' + level
    btn.setAttribute('aria-describedby', tip.id)
    btn.innerHTML = emblem(id) + '<b>' + level + '</b>'
    btn.onpointerenter = (e) => {
      if (e.pointerType === 'mouse') reveal(btn, p, level)
    }
    btn.onpointerleave = (e) => {
      if (e.pointerType === 'mouse') hideTip()
    }
    btn.onfocus = () => {
      if (btn.matches(':focus-visible')) reveal(btn, p, level)
    }
    btn.onblur = hideTip
    btn.onclick = (e) => {
      if (e.pointerType === 'touch' && source === btn) hideTip()
      else reveal(btn, p, level)
    }
    el.append(btn)
  }
  for (let i = el.childElementCount; i < 5; i++) {
    el.insertAdjacentHTML('beforeend', '<span class="slot vacant">' + icon('bolt') + '</span>')
  }
  el.scrollLeft = 0
}

export function offerCards(game, offer) {
  const options = game.draftOptions()
  return offer
    .map((id, index) => {
      const p = power(id)
      const level = (game.levels[game.turn][id] || 0) + 1
      const { added, needsEscape } = options.find((o) => o.id === id)
      const hint = added
        ? '+' + added + ' move' + (added === 1 ? '' : 's') + ' now'
        : needsEscape
          ? 'Mate if picked'
          : ''
      return `<button class="offer" data-id="${id}" data-field="${p.field}" style="--i:${index}">
        <span class="vignette">${emblem(id)}</span>
        <span class="details">
          <span class="kind">${p.field ? 'Field' : 'Power'} <i></i> Lv. ${level}</span>
          <strong>${p.name}</strong>
          <span>${p.description}</span><small>${p.upgrade}</small>
          ${hint ? `<b class="${added ? 'adds' : 'danger'}">${hint}</b>` : ''}
        </span>
      </button>`
    })
    .join('')
}
