import { perks } from './engine.js'
import { cast, color, emblem } from './effects.js'

export const power = (id) => perks.find((p) => p.id === id)
export const filters = () =>
  '<div class="filters"><button data-filter="all" class="on">All</button><button data-filter="powers">Power-ups</button><button data-filter="fields">Fields</button></div>'
export function library(root, detail) {
  root.innerHTML =
    filters() +
    '<div class="collection">' +
    perks
      .map(
        (p) =>
          `<button class="power" data-perk="${p.id}" data-field="${!!p.field}" style="--tint:${color(p.id)}">
      ${emblem(p.id)}<span class="category">${p.field ? 'Field effect' : 'Power-up'}</span>
      <strong>${p.name}</strong><small>${p.description}</small>
    </button>`,
      )
      .join('') +
    '</div>'
  filterCards(root)
  root.querySelectorAll('.power').forEach(
    (btn) =>
      (btn.onclick = () => {
        const p = power(btn.dataset.perk)
        detail(
          p.name,
          `<button class="preview" aria-label="Play effect">${emblem(p.id)}</button>
      <p>${p.description}</p><p>${p.upgrade || ''} Max level ${p.max}.</p><h3>Combo tip</h3><p>${p.combo}</p>
      <button class="small replay">Play effect</button>`,
        )
        const preview = document.querySelector('#panel .preview')
        preview.onclick = () => cast(preview, p.id)
        document.querySelector('.replay').onclick = preview.onclick
        preview.click()
      }),
  )
}
export function filterCards(root) {
  root.querySelectorAll('[data-filter]').forEach(
    (btn) =>
      (btn.onclick = () => {
        root.querySelector('.filters .on').classList.remove('on')
        btn.classList.add('on')
        const filter = btn.dataset.filter
        root.querySelectorAll('[data-field]').forEach((item) => {
          item.hidden = filter !== 'all' && (item.dataset.field === 'true') !== (filter === 'fields')
        })
      }),
  )
}
