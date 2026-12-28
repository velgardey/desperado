import { sprites } from './art.js'

// Positions in the 5 × 3 atlas. Each power has a different entrance and trail.
const fx = {
  moon: ['#ffdf78', 'translate(55%,0) rotate(-22deg)', 'translate(-14%,-12%)', 'slide'],
  ghost: ['#75ff84', 'skew(-35deg) scaleX(2)', 'skew(25deg)', 'echo'],
  titan: ['#eb6aff', 'scale(2.4) rotate(18deg)', 'scale(.65)', 'snap'],
  force: ['#ff486b', 'translateY(-60%) scale(.6)', 'scale(1.2)', 'pull'],
  micro: ['#ff5e4b', 'scale(1.4)', 'scale(.16)', 'swarm'],
  doom: ['#33ff9d', 'rotateY(110deg)', 'rotateY(-30deg)', 'hex'],
  blink: ['#b055ff', 'rotate(240deg) scale(0)', 'rotate(-60deg)', 'vortex'],
  wing: ['#ff8495', 'translate(-48%,28%)', 'translateY(-40%) rotate(-24deg)', 'jump'],
  crown: ['#ffba37', 'translateY(-80%)', 'translateY(10%) scaleY(.8)', 'royal'],
  dash: ['#4ceaff', 'translateX(-95%) skew(-24deg)', 'translateX(22%)', 'speed'],
  zone: ['#ff7833', 'translateY(60%) scale(.2)', 'scale(1.25)', 'burn'],
  ice: ['#7ddfff', 'scaleY(.02)', 'scaleY(1.3)', 'freeze'],
  warp: ['#76ff44', 'translateY(80%) scaleY(.1)', 'translateY(-35%)', 'pipe'],
  castle: ['#ffc659', 'translateY(40%)', 'translateY(-8%) scaleX(.9)', 'wall'],
  storm: ['#fef053', 'scaleY(2) skew(-30deg)', 'skew(18deg)', 'zap'],
}
export function emblem(id) {
  const i = Object.keys(fx).indexOf(id)
  const position = `${(i % 5) * 25}% ${Math.floor(i / 5) * 50}%`
  return `<i class="emblem" aria-hidden="true" style="--art:${position};--tint:${color(id)}"></i>`
}
export const color = (id) => fx[id][0]
const reduced = matchMedia('(prefers-reduced-motion:reduce)')

function particle(kind, i) {
  const a = (i * Math.PI) / 6,
    x = Math.cos(a),
    y = Math.sin(a)
  const paths = {
    slide: [-i * 5, (i % 3) * 7],
    echo: [(i % 2 ? -1 : 1) * 45, y * 25],
    snap: [x * 52, y * 52],
    pull: [x * 45, y * 45],
    swarm: [x * 22, y * 14],
    hex: [x * 35, y * 35],
    vortex: [y * 33, -x * 33],
    jump: [35 * x, -50 * y * y],
    royal: [(i - 6) * 6, -35 - Math.abs(x) * 8],
    speed: [-50, y * 32],
    burn: [x * 20, -30 - i * 3],
    freeze: [x * 35, Math.round(y) * 34],
    pipe: [x * 17, -i * 5],
    wall: [((i % 6) - 2.5) * 11, Math.floor(i / 6) * 15 + 16],
    zap: [(i % 2) * 22 - 11, (i - 6) * 8],
  }
  return paths[kind]
}
export function cast(root, id) {
  const [tint, first, second, kind] = fx[id]
  const stamp = document.createElement('span')
  stamp.className = 'cast'
  stamp.style.setProperty('--glow', tint)
  stamp.innerHTML = emblem(id)
  root.append(stamp)
  const item = stamp.firstChild
  const frames = reduced.matches
    ? [{ opacity: 1 }, { opacity: 0 }]
    : [
        { transform: first, opacity: 0.2 },
        { transform: second, opacity: 1, offset: 0.32 },
        { transform: 'none', opacity: 1, offset: 0.55 },
        { transform: 'none', opacity: 1, offset: 0.75 },
        { opacity: 0, transform: 'scale(.8)' },
      ]
  item.animate(frames, { duration: 850, easing: 'ease-out', fill: 'both' }).onfinish = () => stamp.remove()
  if (reduced.matches) return
  for (let i = 0; i < 12; i++) {
    const dot = document.createElement('i')
    const [x, y] = particle(kind, i)
    const end = `translate(${x * 10}%,${y * 10}%)`
    dot.style.background = i % 3 ? tint : '#fff'
    stamp.append(dot)
    dot.animate(
      [
        { transform: kind === 'pull' ? end : 'none', opacity: 1 },
        { transform: kind === 'pull' ? 'none' : end, opacity: 1, offset: 0.68 },
        { transform: end + ' scale(0)', opacity: 0 },
      ],
      { duration: 500, delay: i * 14, fill: 'both', easing: 'ease-out' },
    )
  }
}

// Rebuild the lost sprite on its original square. The attacker arrives first,
// then the sprite flashes and breaks into tiles cut from the same artwork.
function shatter(square, sprite, impact) {
  const layer = document.createElement('span')
  layer.className = 'capture'
  layer.setAttribute('aria-hidden', 'true')
  layer.style.setProperty('--sprite', `url(${sprite})`)
  square.append(layer)
  layer.animate(
    [
      { filter: 'brightness(1)' },
      { filter: 'brightness(4) sepia(1)', offset: 0.34 },
      { filter: 'brightness(1.3)' },
    ],
    { delay: impact, duration: 120 },
  )
  const shards = []
  for (let i = 0; i < 16; i++) {
    const col = i % 4,
      row = Math.floor(i / 4)
    const tile = document.createElement('i')
    tile.style.left = 25 * col + '%'
    tile.style.top = 25 * row + '%'
    tile.style.backgroundPosition = `${(100 * col) / 3}% ${(100 * row) / 3}%`
    layer.append(tile)
    const dx = (col - 1.5) * (140 + row * 30)
    const dy = (row - 1.5) * 110
    const tilt = (col - 1.5) * 48
    shards.push(
      tile.animate(
        [
          { transform: 'none', opacity: 1 },
          {
            transform: `translate(${dx * 0.72}%, ${dy - 130}%) rotate(${tilt}deg)`,
            opacity: 1,
            offset: 0.48,
          },
          { transform: `translate(${dx}%, ${dy + 80}%) rotate(${tilt * 2}deg) scale(.15)`, opacity: 0 },
        ],
        { delay: impact + 55, duration: 420, fill: 'both', easing: 'ease-out' },
      ).finished,
    )
  }
  return Promise.allSettled(shards).then(() => layer.remove())
}

export function travel(board, move, capturedSide) {
  if (!move || reduced.matches) return
  const cell = (s) => board.querySelector('[data-square="' + s + '"]')
  const piece = cell(move.to)?.querySelector('img')
  if (!piece) return
  const start = cell(move.from).getBoundingClientRect()
  const end = cell(move.to).getBoundingClientRect()
  const x = start.left - end.left,
    y = start.top - end.top
  const jump = ['wing', 'titan', 'crown'].includes(move.perk)
  const shrink = ['warp', 'blink', 'micro'].includes(move.perk)
  const mid = `translate(${x / 2}px,${y / 2 - (jump ? end.height * 0.6 : 0)}px) scale(${shrink ? 0.15 : jump ? 1.25 : 1})`
  piece.style.position = 'relative'
  piece.style.zIndex = 4
  const impact = 180
  if (move.captured) {
    piece.animate(
      [
        { transform: `translate(${x}px,${y}px)` },
        { transform: 'scale(1.15)', offset: 0.5 },
        { transform: 'scale(.9)', offset: 0.68 },
        { transform: 'none' },
      ],
      { duration: impact * 2, easing: 'linear' },
    ).onfinish = () => (piece.style.zIndex = '')
    return shatter(cell(move.captureSquare), sprites[capturedSide + move.captured], impact)
  }
  piece.animate([{ transform: `translate(${x}px,${y}px)` }, { transform: mid }, { transform: 'none' }], {
    duration: move.perk ? 340 : 165,
    easing: 'ease-out',
  }).onfinish = () => (piece.style.zIndex = '')
  if (move.perk) cast(cell(move.to), move.perk)
}
