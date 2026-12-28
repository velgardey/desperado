import './avatars.css'

export const avatarNames = [
  'Suncrest',
  'Foxglove',
  'Nightquill',
  'Cinder',
  'Aurelia',
  'Sprout',
  'Bones',
  'Tigerheart',
  'Hex',
  'King Croak',
  'Flint',
  'Jade',
]

export function portrait(id) {
  const slot = Number.isInteger(id) && avatarNames[id] ? id : 0
  return `<span class="portrait" aria-hidden="true" data-portrait="${slot}" style="background-position:${((slot % 4) * 100) / 3}% ${Math.floor(slot / 4) * 50}%"></span>`
}
