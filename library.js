import { perks } from './engine.js'
import { icon } from './art.js'
import { showPreview, flipPreview } from './preview.js'
import { color, emblem } from './effects.js'

export const power = (id) => perks.find((p) => p.id === id)
export const filters = () =>
  '<div class="filters"><button data-filter="all" class="on">All</button><button data-filter="powers">Power-ups</button><button data-filter="fields">Fields</button></div>'
export function library(root, detail) {
  root.innerHTML =
    '<div class="find">' +
    filters() +
    '<input class="search" aria-label="Find power-ups" type="search" placeholder="Search by power or piece…"></div><p class="no-match" hidden>No matching powers. Try another name or piece.</p>' +
    '<div class="collection">' +
    perks
      .map(
        (p) =>
          `<button class="power" data-perk="${p.id}" data-field="${!!p.field}" style="--tint:${color(p.id)}">
      <span class="artwell">${emblem(p.id)}</span><span class="category">${p.field ? 'Field effect' : 'Power-up'}</span>
      <strong>${p.name}</strong><small>${p.description}</small>
      <span class="demo-label">${icon('play')} Preview</span>
    </button>`,
      )
      .join('') +
    '</div>'
  filterCards(root)
  root.querySelectorAll('.power').forEach(
    (btn) =>
      (btn.onclick = () => {
        const p = power(btn.dataset.perk)
        const panel = document.querySelector('#panel')
        flipPreview(btn, panel, () => {
          detail(
            p.name,
            `<div class="demo"></div>
          <p>${p.description}</p><p>${p.upgrade} Max level ${p.max}.</p>
          <h3>Combo tip</h3><p>${p.combo}</p>`,
          )
          showPreview(panel.querySelector('.demo'), p)
          function close(e) {
            e.preventDefault()
            e.stopPropagation()
            flipPreview(btn, panel, () => panel.close(), true)
          }
          panel.querySelector('button.close').onclick = close
          panel.addEventListener('cancel', close)
          panel.addEventListener('close', () => panel.removeEventListener('cancel', close), { once: true })
        })
      }),
  )
}
function filterCards(root) {
  const search = root.querySelector('.search')
  function update() {
    const filter = root.querySelector('.filters .on').dataset.filter
    const query = search.value.trim().toLowerCase()
    for (const item of root.querySelectorAll('[data-field]')) {
      const { name, description } = power(item.dataset.perk)
      item.hidden =
        (filter !== 'all' && (item.dataset.field === 'true') !== (filter === 'fields')) ||
        !`${name} ${description}`.toLowerCase().includes(query)
    }
    root.querySelector('.no-match').hidden = !!root.querySelector('.power:not([hidden])')
  }
  search.oninput = update
  root.querySelectorAll('[data-filter]').forEach(
    (btn) =>
      (btn.onclick = () => {
        root.querySelector('.filters .on').classList.remove('on')
        btn.classList.add('on')
        update()
      }),
  )
}
