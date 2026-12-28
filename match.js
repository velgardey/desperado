import { cast, color, emblem, travel } from './effects.js'
import { power } from './library.js'
import { showPreview, flipPreview } from './preview.js'
import { rollOffer, legacyOffer, pickSeconds } from './draft.js'
import { meter, paintMeter, inventory, hideTip, offerCards, relic } from './interface.js'
import { Game, perks } from './engine.js'
import { levelText, turnCap } from './powers.js'
import { boardExample } from './examples.js'
import { sprites, icon } from './art.js'
import { annotations } from './annotations.js'
import { portrait } from './avatars.js'

const $ = (selector) => document.querySelector(selector)
const board = $('#board')
const marks = annotations(board)
const dialog = $('dialog')
const names = { w: 'White', b: 'Black' }
const pieces = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' }
const squares = Array.from({ length: 64 }, (_, i) => 'abcdefgh'[i % 8] + (8 - Math.floor(i / 8)))
let game = new Game()
let flipped = false
let started = false
let selected, last, target, capture
let deadline = 0
let remaining = 30000
let sound = true
try {
  sound = localStorage.getItem('blitz-sound') !== 'off'
} catch {}
let audio
let log = [],
  events = []
let online, side, submit, goHome, save, replay, cursor
const mine = () => !online || side === game.turn
const pendingChoice = () => game.pending && mine() && !replay
function record(event) {
  events.push(event)
  if (game.result && save)
    save({ local: true, w: 'White', b: 'Black', events, result: game.result, ended: Date.now() })
}
let noticeTimeout

function beep(freq = 500, duration = 0.09) {
  if (!sound || !window.AudioContext) return
  audio ??= new AudioContext()
  if (audio.state === 'suspended') audio.resume()
  const osc = audio.createOscillator()
  const gain = audio.createGain()
  osc.type = 'square'
  osc.frequency.value = freq
  gain.gain.value = 0.045
  gain.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + duration)
  osc.connect(gain).connect(audio.destination)
  osc.start()
  osc.stop(audio.currentTime + duration)
}
export function notice(message) {
  clearTimeout(noticeTimeout)
  $('#notice').textContent = message
  $('#notice').style.display = 'block'
  noticeTimeout = setTimeout(() => ($('#notice').style.display = ''), 1800)
}

function inspect(side, perk) {
  const affected = perk.field
    ? game.fieldSquares(perk.id, side)
    : game.chess.findPiece({ type: perk.piece, color: side })
  board.style.setProperty('--inspect', color(perk.id))
  for (const square of affected) {
    board.querySelector('[data-square="' + square + '"]').classList.add('inspected')
  }
  if (perk.field) {
    return affected.some((square) => game.chess.get(square)?.color === side)
      ? game.secondsFor(side) === turnCap
        ? 'Field held · Clock at cap'
        : 'Field held · Time bonus active'
      : 'Field open · No time bonus'
  }
  return affected.length ? '' : 'No matching pieces on the board'
}

const updateSlots = {}
for (const side of ['b', 'w']) {
  const panel = document.createElement('div')
  panel.className = 'player'
  panel.id = side
  panel.innerHTML = `<div class="avatar"></div>
    <div class="identity"><div class="name">${names[side]}</div><button class="build"></button></div>
    <div class="inventory"></div>
    ${meter(names[side] + ' turn time')}`
  panel.querySelector('button').onclick = () => guide(side)
  $('section').append(panel)
  updateSlots[side] = inventory(panel.querySelector('.inventory'), names[side], (perk) => inspect(side, perk))
}
function paintClock() {
  board.classList.toggle('urgent', !!deadline && !game.pending && remaining <= 5000)
  const max = game.pending ? pickSeconds : game.seconds
  paintMeter($('#' + game.turn + ' .fuse'), remaining, max)
  if (dialog.open && dialog.classList.contains('draft')) {
    paintMeter(dialog.querySelector('.fuse'), remaining, max)
    const countdown = dialog.querySelector('.pick-seconds')
    const text = Math.ceil(remaining / 1000) + 's'
    if (countdown.textContent !== text) countdown.textContent = text
  }
}
function players() {
  hideTip()
  const values = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 }
  const lead = game.chess
    .board()
    .flat()
    .reduce((total, p) => (p ? total + (p.color === 'w' ? 1 : -1) * values[p.type] : total), 0)
  for (const side of ['b', 'w']) {
    const panel = $('#' + side)
    const name = online?.[side] || replay?.[side] || names[side]
    const advantage = side === 'w' ? lead : -lead
    const avatar = panel.querySelector('.avatar')
    avatar.innerHTML = online ? portrait(online.avatars?.[name]) : `<img alt="" src="${sprites[side]}">`
    if (advantage > 0)
      avatar.insertAdjacentHTML(
        'beforeend',
        `<b class="lead" title="Material advantage" aria-label="Ahead by ${advantage} material points">+${advantage}</b>`,
      )
    panel.querySelector('.name').textContent = name
    panel.querySelector('.name').title = name
    panel.style.order = (side === 'w') !== flipped ? 2 : -1
    panel.classList.toggle('active', side === game.turn && !game.result)
    const levels = game.levels[side]
    const count = Object.keys(levels).length
    const build = panel.querySelector('.build')
    build.innerHTML =
      icon('bolt') +
      (online || replay ? names[side] + ' · ' + count : count + ' power' + (count === 1 ? '' : 's'))
    build.ariaLabel = name + ' powers'
    updateSlots[side](levels)
    panel.querySelector('.fuse').hidden = !!(!started || replay || game.result || side !== game.turn)
  }
  paintClock()
}
function drawBoard() {
  marks.clear()
  const moves = selected ? game.moves(selected) : []
  const fields = new Map()
  for (const p of perks.filter((p) => p.field && game.levels[game.turn][p.id])) {
    for (const square of game.fieldSquares(p.id, game.turn)) {
      const current = fields.get(square) || []
      current.push(p.id)
      fields.set(square, current)
    }
  }
  const check = game.chess.isCheck()
  const focused = document.activeElement.dataset.square
  board.innerHTML = (flipped ? [...squares].reverse() : squares)
    .map((s, i) => {
      const piece = game.chess.get(s)
      const classes = ['cell']
      if (s === target) classes.push('at-risk')
      if ((Math.floor(i / 8) + i) % 2) classes.push('dark')
      if (last?.from === s || last?.to === s) classes.push('last')
      if (s === selected) classes.push('selected')
      const move = moves.find((m) => m.to === s)
      if (move) {
        classes.push('legal')
        // En passant lands on an empty diagonal. Pawn powers cannot capture.
        if (piece || (!move.perk && selected[0] !== s[0] && game.chess.get(selected).type === 'p'))
          classes.push('can-capture')
      }
      if (piece?.type === 'k' && piece.color === game.turn && check) classes.push('check')
      const effect = move?.perk
      const ground = fields.get(s) || []
      if (effect) classes.push('enhanced')
      if (ground.length) classes.push('field')
      const label = piece ? names[piece.color] + ' ' + pieces[piece.type] : 'empty'
      return `<button data-square="${s}" style="--boost:${effect ? color(effect) : 'transparent'}" title="${effect ? power(effect).name : ground.map((id) => power(id).name).join(', ')}" class="${classes.join(' ')}" aria-label="${s} ${label}" aria-pressed="${s === selected}" ${game.result ? 'disabled' : ''}>
      ${ground.map((id, i) => `<i class="ground" style="--tile:${color(id)};left:${i * 15 + 4}%"></i>`).join('')}
      ${piece ? `<img alt="" draggable="false" src="${sprites[piece.color + piece.type]}">` : ''}
      ${i % 8 === 0 ? `<small class="rank">${s[1]}</small>` : ''}
      ${i >= 56 ? `<small class="file">${s[0]}</small>` : ''}
    </button>`
    })
    .join('')
  if (focused) board.querySelector('[data-square="' + focused + '"]')?.focus({ preventScroll: true })
}

function action(label, fn) {
  $('#controls').innerHTML = `<button class="primary">${icon('play')}${label}</button>`
  $('#controls button').onclick = fn
}
function render() {
  // A newer online event supersedes any capture still on screen.
  capture = null
  $('#flip').disabled = false
  drawBoard()
  players()
  if (replay) return replayActions()
  if (online && game.result) return action('Dashboard', goHome)
  if (online && game.pending && mine()) return action('Pick power-up', draft)
  if (!started) return action('Start match', start)
  if (game.result) return action('New match', start)
  if (!online && game.pending) return action('Pick power-up', draft)
  const warning = game.pending
    ? 'Picking a power'
    : target
      ? 'Blast at ' + target.toUpperCase()
      : 'Timeout loses'
  $('#controls').innerHTML =
    `<div class="status"><strong>${online ? (mine() ? 'Your turn' : 'Opponent') : names[game.turn] + ' to move'}${game.chess.isCheck() ? ' • Check' : ''}</strong><span>${warning}</span></div>
    <button class="small mark" aria-pressed="false" aria-label="Draw on board" title="Tap to mark or drag to draw. Press again to clear.">${icon('pencil')}</button>
    <button class="small" aria-label="${online ? 'Match menu' : 'Pause match'}">${icon(online ? 'book' : 'pause')}</button>`
  marks.attach($('#controls .mark'))
  $('#controls button:last-child').onclick = pauseMenu
}
export function leaveMatch() {
  marks.clear()
  capture = null
  $('#flip').disabled = false
  hideTip()
  deadline = 0
  started = false
  dialog.close()
  stopDrag()
  replay = online = save = submit = last = selected = target = null
  game = new Game()
  events = []
  log = []
  remaining = 30000
}
export function startLocal(home, store) {
  leaveMatch()
  flipped = false
  goHome = home
  save = store
  render()
}
function start() {
  events = []
  game = new Game()
  log = []
  started = true
  last = null
  beep(680)
  nextTurn()
}
function presentMove(move, after) {
  const effect = move && travel(board, move, game.turn)
  if (!effect) return after()
  capture = effect
  $('#flip').disabled = true
  const action = $('#controls .primary')
  if (action) action.disabled = true
  function finish() {
    if (capture !== effect) return
    // Help or the leave confirmation can open during impact.
    const open = $('dialog[open]')
    if (open) return open.addEventListener('close', finish, { once: true })
    capture = null
    $('#flip').disabled = false
    if (action) action.disabled = false
    after()
  }
  effect.then(finish)
}

function nextTurn(move) {
  stopDrag()
  dialog.close()
  selected = null
  remaining = (game.pending ? pickSeconds : game.seconds) * 1000
  target = game.victim
  deadline = game.pending || game.result ? 0 : Date.now() + remaining
  render()
  presentMove(move, () => {
    if (game.result) {
      popup(game.result, relic('cup') + '<button class="primary">Play again</button>')
      dialog.querySelector('.primary').onclick = start
    } else if (game.pending) draft()
  })
}
function tick() {
  if (!deadline) return false
  const before = Math.ceil(remaining / 1000)
  remaining = Math.max(0, deadline - Date.now())
  const seconds = Math.ceil(remaining / 1000)
  paintClock()
  if (seconds !== before) {
    if (seconds && seconds <= 5) beep(280)
  }
  if (online) {
    return remaining === 0
  }
  if (remaining) return false
  deadline = 0
  if (game.pending) {
    const id = events.at(-1).offer[0]
    chooseLocal(id)
    notice('Auto-pick · ' + power(id).name)
    return true
  }
  const victim = game.expire()
  record({ type: 'expire' })
  last = null
  log.push(victim ? '×' + victim : 'Timeout')
  nextTurn()
  return explosion(victim)
}
function explosion(victim) {
  beep(85, 0.5)
  if (victim) {
    const cell = board.querySelector('[data-square="' + victim + '"]')
    cell.insertAdjacentHTML('beforeend', '<i class="boom"></i>')
    setTimeout(() => cell.querySelector('.boom')?.remove(), 680)
    notice(victim.toUpperCase() + ' exploded')
  }
  return true
}
setInterval(tick, 100)
document.addEventListener('visibilitychange', tick)

function commit(to, promotion) {
  if (tick()) return
  const event = { type: 'move', from: selected, to, promotion: promotion || 'q' }
  if (online) return submit(event)
  const move = game.move(selected, to, promotion)
  if (!move) return
  if (game.pending) event.offer = rollOffer(game)
  record(event)
  last = move
  log.push(move.san)
  beep(move.captured ? 160 : 420)
  nextTurn(move)
}
function select(s) {
  if (replay || !mine() || tick() || game.result) return
  if (game.pending) return draft()
  if (!started) {
    if (game.chess.get(s)?.color !== 'w') return
    start()
  }
  const move = selected && game.moves(selected).find((m) => m.to === s)
  if (move?.promotion) {
    popup(
      'Promote pawn',
      '<div class="line">' +
        ['q', 'r', 'b', 'n']
          .map(
            (type) =>
              `<button class="choice" data-type="${type}" aria-label="${pieces[type]}"><img alt="" src="${sprites[game.turn + type]}"></button>`,
          )
          .join('') +
        '</div>',
      true,
    )
    dialog.querySelectorAll('.choice').forEach((btn) => (btn.onclick = () => commit(s, btn.dataset.type)))
  } else if (move) commit(s)
  else {
    selected = s !== selected && game.chess.get(s)?.color === game.turn ? s : null
    drawBoard()
  }
}
// Keep taps and keyboard clicks native. Begin a drag only after actual motion.
let drag
function stopDrag() {
  drag?.over?.classList.remove('drop-target')
  $('#floating')?.remove()
  $('.dragging')?.classList.remove('dragging')
  drag = null
}
board.onpointerdown = (e) => {
  const from = e.target.dataset.square
  if (
    replay ||
    !mine() ||
    !e.isPrimary ||
    e.button ||
    !from ||
    game.pending ||
    game.result ||
    game.chess.get(from)?.color !== game.turn
  )
    return
  drag = { from, id: e.pointerId, x: e.clientX, y: e.clientY }
}
window.addEventListener('pointermove', (e) => {
  if (drag?.id !== e.pointerId) return
  if (!drag.image) {
    if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 8) return
    const from = drag.from
    if (selected !== from) select(from)
    if (selected !== from) return stopDrag()
    // Starting a new match clears any previous pointer state.
    drag = { from, id: e.pointerId }
    const cell = board.querySelector('[data-square="' + from + '"]')
    cell.classList.add('dragging')
    drag.image = cell.querySelector('img').cloneNode()
    drag.image.id = 'floating'
    drag.image.width = cell.clientWidth
    document.body.append(drag.image)
    board.setPointerCapture(e.pointerId)
  }
  const over = document.elementFromPoint(e.clientX, e.clientY)?.closest('.cell')
  if (drag.over !== over) {
    drag.over?.classList.remove('drop-target')
    over?.classList.add('drop-target')
    drag.over = over
  }
  drag.image.style.left = e.clientX + 'px'
  drag.image.style.top = e.clientY + 'px'
})
window.addEventListener('pointerup', (e) => {
  if (drag?.id !== e.pointerId) return
  const to = document.elementFromPoint(e.clientX, e.clientY)?.closest('.legal')
  const moved = drag.image && to
  stopDrag()
  if (moved) select(to.dataset.square)
})
window.addEventListener('pointercancel', stopDrag)
board.onclick = (e) => {
  if (board.classList.contains('drawing')) return
  const s = e.target.closest('button')?.dataset.square
  if (s) select(s)
}

function resume() {
  const back = dialog.querySelector('.demo-back')
  if (back) return back.click()
  dialog.close()
  if (!online && !replay && started && !game.result && !game.pending && !deadline)
    deadline = Date.now() + remaining
}
dialog.oncancel = (e) => {
  e.preventDefault()
  resume()
}
function popup(title, html, keepClock = false) {
  if (!online && !game.pending && !keepClock && deadline) {
    if (tick()) return
    deadline = 0
  }
  hideTip()
  dialog.className = ''
  dialog.innerHTML = `<div class="line"><h2 id="title">${title}</h2><button class="small close" aria-label="Close">${icon('close')}</button></div>${html}`
  dialog.querySelector('.close').onclick = resume
  dialog.showModal()
  dialog.scrollTop = 0
}
function cards(player) {
  const levels = game.levels[player]
  return (
    Object.keys(levels)
      .map((id) => {
        const p = power(id)
        return `<div class="perk">${emblem(id)}<span><b>${p.name}</b> <em>Lv. ${levels[id]}</em><small>${levelText(p, levels[id])}</small><small class="hint">${p.combo}</small></span></div>`
      })
      .join('') || '<p>Lose a piece to a capture to unlock your first power.</p>'
  )
}
function chooseLocal(id) {
  if (!game.pick(id)) return
  record({ type: 'pick', id })
  log.push(power(id).name)
  beep(940, 0.22)
  nextTurn()
  cast(board, id)
}

function draft() {
  if (capture || !pendingChoice() || tick()) return
  // Start after the capture animation. Reopening the draft keeps its deadline.
  if (!online && !deadline) deadline = Date.now() + remaining
  const offer = (online?.events || events).at(-1)?.offer || legacyOffer(game)
  const picks = game.draftOptions()
  popup(
    online ? 'Your pick' : names[game.turn] + ' picks',
    `<div class="pick-clock">${icon('clock')}<p>At zero, you get the first card.</p>
    <span class="pick-seconds" aria-hidden="true"></span>${meter('Choice time')}</div>
    <div class="draft-options"><div class="choices">${offerCards(picks, offer)}</div>
    <button class="small view-board">${icon('playroom')} View board</button></div>`,
  )
  dialog.className = 'draft'
  paintClock()
  dialog.querySelectorAll('.offer').forEach(
    (btn) =>
      (btn.onclick = () => {
        const id = btn.dataset.id
        if (tick() || !pendingChoice() || !offer.includes(id)) return
        if (online) return submit({ type: 'pick', id })
        chooseLocal(id)
      }),
  )
  dialog.querySelector('.view-board').onclick = resume
  for (const button of dialog.querySelectorAll('.demo-open')) {
    button.onclick = () => {
      const id = button.dataset.preview
      const pick = picks.find((o) => o.id === id)
      const live = boardExample(game, pick)
      const options = dialog.querySelector('.draft-options')
      const title = dialog.querySelector('#title')
      const instructions = dialog.querySelector('p')
      const prompt = instructions.textContent
      const previous = title.textContent
      const scroll = dialog.scrollTop
      const demo = document.createElement('div')
      demo.className = 'demo'
      const card = button.closest('.offer-frame')
      flipPreview(card, dialog, () => {
        options.hidden = true
        options.classList.add('returned')
        title.textContent = 'Preview'
        const context = live ? 'New move on your board.' : 'Example only.'
        instructions.textContent = context
        dialog.append(demo)
        showPreview(demo, power(id), {
          side: game.turn,
          level: pick.level,
          live,
          back() {
            flipPreview(
              card,
              dialog,
              () => {
                demo.remove()
                options.hidden = false
                title.textContent = previous
                instructions.textContent = prompt
                dialog.scrollTop = scroll
                button.focus({ preventScroll: true })
              },
              true,
            )
          },
        })
        dialog.scrollTop = 0
        demo.querySelector('.demo-back').focus({ preventScroll: true })
      })
    }
  }
}
export function guide(player) {
  if (player) return popup(names[player] + ' powers', cards(player))
  popup(
    'How to play',
    `<div class="rule-art">${relic('duel')}</div><p>White moves first. Drag a piece or tap it and a marked square. Checkmate wins. A plus on your portrait shows your material lead. Powers do not count toward it.</p>
    <h3>Plan a move</h3><p>Select the pencil. Tap a square to mark it or drag to draw an arrow. Select the pencil again to clear. You can also use the right mouse button. Marks stay on this device. The clock keeps running.</p>
    <h3>Build your powers</h3><p>Lose a piece to a capture. Choose one of three random upgrades. Pick within ${pickSeconds} seconds or get the first card. The timer keeps running in previews. Tap or hover over a slot to see an example and highlight its pieces or field. Swipe, scroll or use the arrows to see more. Select the power count for combo tips. Repeat picks increase levels.</p>
    <p>Red brackets show captures. Dots show ordinary moves. Diamonds show extra moves. These moves cannot capture. Use them to set up normal attacks. A pawn on its start rank can advance two squares again.</p>
    <h3>Stack field effects</h3><p>Small marks show your fields. Start on any field except Hot Zone for +1 range on scalable piece powers. Overlapping fields count once. Hold Hot Zone for +1 on scalable powers and field slides. Slides stop at three squares and jumps at four. Warp Pipes use fixed exits.</p>
    <h3>Beat the clock</h3><p>The bar under your name shows your time. Each turn starts at 30 seconds. Bonuses can raise this to 60. At zero, your lowest-value safe piece explodes. Ties start at your home rank, then file A. You lose the turn. No free pick.</p>
    <p>If no piece is safe or you are in check, timeout loses the match. Online clocks keep running in menus.</p>`,
  )
}
function pauseMenu() {
  const moves = log.join(' · ')
  if (online) {
    popup(
      'Match menu',
      `${relic('hourglass')}<p>Clock running.</p><p>${moves || 'No moves yet.'}</p><button class="primary">Return</button><button class="small">Resign</button>`,
    )
    dialog.querySelector('.primary').onclick = resume
    dialog.querySelector('.small:not(.close)').onclick = () => {
      popup('Resign match?', '<p>Your opponent wins.</p><button class="primary">Resign</button>')
      dialog.querySelector('.primary').onclick = () => submit({ type: 'resign' })
    }
    return
  }
  popup(
    'Paused',
    `${relic('hourglass')}<p>${moves || 'No moves yet.'}</p><button class="primary">Resume</button><button class="small">Restart match</button>`,
  )
  dialog.querySelector('.primary').onclick = resume
  dialog.querySelector('.small:not(.close)').onclick = () => {
    popup(
      'Restart match?',
      '<p>This ends the current match.</p><button class="primary">Restart</button><button class="small">Cancel</button>',
    )
    dialog.querySelector('.primary').onclick = start
    dialog.querySelector('.small:not(.close)').onclick = resume
  }
}
$('#flip').innerHTML = icon('flip')
$('#flip').onclick = () => {
  flipped = !flipped
  render()
}
$('#help').innerHTML = icon('book')
$('#help').onclick = () => guide()
function paintSound() {
  $('#sound').innerHTML = icon(sound ? 'sound' : 'mute')
  $('#sound').ariaLabel = $('#sound').title = sound ? 'Mute sound' : 'Enable sound'
}
paintSound()
$('#sound').onclick = () => {
  sound = !sound
  try {
    localStorage.setItem('blitz-sound', sound ? 'on' : 'off')
  } catch {}
  paintSound()
  beep()
}

function apply(event) {
  let victim
  if (event.type === 'move') {
    last = game.move(event.from, event.to, event.promotion)
    log.push(last.san)
  } else if (event.type === 'pick') {
    game.pick(event.id)
    log.push(power(event.id).name)
  } else if (event.type === 'expire') {
    victim = game.expire()
    last = null
    log.push(victim ? '×' + victim : 'Timeout')
  } else if (event.type === 'resign') log.push(names[event.side] + ' resigned')
  return victim
}

export function updateRoom(data, user, send, home) {
  if (online && online.events.length === data.events.length) {
    for (const seat of ['w', 'b']) {
      const player = data[seat]
      if (data.avatars?.[player] !== online.avatars?.[player]) {
        const face = $('#' + seat + ' .portrait')
        if (face) face.outerHTML = portrait(data.avatars?.[player])
      }
    }
    online.avatars = data.avatars
    // A faster poll can correct network lag without disturbing a move or an open dialog.
    deadline = Math.min(deadline, Date.now() + data.deadline - data.now)
    return
  }
  const first = !online
  if (first) {
    leaveMatch()
    side = data.w === user ? 'w' : 'b'
    flipped = side === 'b'
    submit = send
    goHome = home
    started = true
  }
  dialog.close()
  stopDrag()
  selected = null
  let victim
  for (const event of data.events.slice(online?.events.length || 0)) victim = apply(event)
  online = data
  game.result = data.result
  remaining = data.result ? game.seconds * 1000 : Math.max(0, data.deadline - data.now)
  deadline = data.result ? 0 : Date.now() + remaining
  target = game.victim
  render()
  const event = data.events.at(-1)
  if (!first && event) {
    if (event.type === 'move') {
      beep(last.captured ? 160 : 420)
    }
    if (event.type === 'expire') explosion(victim)
    if (event.type === 'pick') {
      cast(board, event.id)
      beep(940, 0.22)
      notice(power(event.id).name)
    }
  }
  // Resume a saved draft immediately. Animate only new arrivals.
  presentMove(!first && event?.type === 'move' ? last : null, () => {
    if (data.result) {
      popup(data.result, relic('cup') + '<button class="primary">Dashboard</button>')
      dialog.querySelector('.primary').onclick = home
    } else if (pendingChoice()) draft()
  })
}
export function showReplay(record, home) {
  leaveMatch()
  replay = record
  goHome = home
  flipped = false
  cursor = null
  seek(record.events.length)
}
function seek(index) {
  game = new Game()
  log = []
  last = null
  const playMove = cursor !== null && index === cursor + 1 && replay.events[cursor]?.type === 'move'
  cursor = index
  for (const event of replay.events.slice(0, index)) apply(event)
  render()
  if (playMove) travel(board, last, game.turn)
}
function replayActions() {
  $('#controls').innerHTML =
    `<button class="small" aria-label="Previous move" ${cursor ? '' : 'disabled'}>${icon('right')}</button>
    <div class="status"><strong>${cursor}/${replay.events.length}</strong><span>${log.at(-1) || 'Start position'}</span></div>
    <button class="small" aria-label="Next move" ${cursor < replay.events.length ? '' : 'disabled'}>${icon('right')}</button>`
  $('#controls button').onclick = () => seek(cursor - 1)
  $('#controls button:last-child').onclick = () => seek(cursor + 1)
}

window.addEventListener('keydown', (event) => {
  if ($('main').hidden || $('dialog[open]') || event.altKey || event.metaKey || event.ctrlKey) return
  if (event.key === 'Escape') marks.clear()
  if (event.key === 'Escape' && selected) {
    selected = null
    drawBoard()
  }
  if (event.target.closest('.inventory')) return
  if (replay && event.key === 'ArrowLeft' && cursor > 0) seek(cursor - 1)
  if (replay && event.key === 'ArrowRight' && cursor < replay.events.length) seek(cursor + 1)
})
