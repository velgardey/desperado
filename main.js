import './style.css'
import { Game, perks } from './engine.js'
import { sprites, icon } from './art.js'

const $ = selector => document.querySelector(selector)
const board = $('#board')
const dialog = $('dialog')
const names = { w:'White', b:'Black' }
const pieces = { p:'pawn', n:'knight', b:'bishop', r:'rook', q:'queen', k:'king' }
const squares = Array.from({length:64}, (_,i) => 'abcdefgh'[i%8] + (8 - Math.floor(i/8)))
let game = new Game()
let flipped = false
let started = false
let selected, last, target
let deadline = 0
let remaining = 30000
let sound = true
let audio
let log = []
let noticeTimeout

function beep(freq = 500, duration = .09) {
  if (!sound || !window.AudioContext) return
  audio ??= new AudioContext()
  if (audio.state === 'suspended') audio.resume()
  const osc = audio.createOscillator()
  const gain = audio.createGain()
  osc.type = 'square'
  osc.frequency.value = freq
  gain.gain.value = .045
  gain.gain.exponentialRampToValueAtTime(.001, audio.currentTime + duration)
  osc.connect(gain).connect(audio.destination)
  osc.start()
  osc.stop(audio.currentTime + duration)
}
function notice(message) {
  clearTimeout(noticeTimeout)
  $('#notice').textContent = message
  $('#notice').style.display = 'block'
  noticeTimeout = setTimeout(() => $('#notice').style.display = '',1800)
}

for (const side of ['b','w']) {
  const panel = document.createElement('div')
  panel.className = 'player'
  panel.id = side
  panel.innerHTML = `<img class="avatar" alt="" src="${sprites[side]}">
    <div><div class="name">${names[side]}</div><button class="build"></button></div>
    <div class="badges"></div>
    <div class="timer">${icon('clock')}<span>00:30</span></div>`
  panel.querySelector('button').onclick = () => guide(side)
  $('section').append(panel)
}
function paintClock(side, seconds) {
  const timer = $('#'+side+' .timer')
  timer.querySelector('span').textContent = seconds === 60 ? '01:00' : '00:'+String(seconds).padStart(2,'0')
  timer.classList.toggle('urgent', seconds <= 5)
}
function players() {
  for (const side of ['b','w']) {
    const panel = $('#'+side)
    panel.style.order = (side === 'w') !== flipped ? 2 : -1
    panel.classList.toggle('active',side === game.turn && !game.result)
    const levels = game.levels[side]
    const n = Object.values(levels).reduce((a,b)=>a+b,0)
    panel.querySelector('.build').innerHTML = icon('bolt')+n+' Power-up'+(n===1?'':'s')
    panel.querySelector('.badges').innerHTML = perks.filter(p=>levels[p.id])
      .map(p=>`<span title="${p.name}">${icon(p.id)}×${levels[p.id]}</span>`).join('')
    paintClock(side,side === game.turn ? Math.ceil(remaining/1000) : game.secondsFor(side))
  }
}
function drawBoard() {
  const moves = selected ? game.moves(selected) : []
  const check = game.chess.isCheck()
  const focused = document.activeElement.dataset.square
  board.innerHTML = (flipped ? [...squares].reverse() : squares).map((s,i)=>{
    const piece = game.chess.get(s)
    const classes = ['cell']
    if ((Math.floor(i/8)+i)%2) classes.push('dark')
    if (last?.from === s || last?.to === s) classes.push('last')
    if (s === selected) classes.push('selected')
    if (moves.some(m=>m.to===s)) classes.push('legal')
    if (piece?.type==='k' && piece.color===game.turn && check) classes.push('check')
    if (game.levels[game.turn].zone && /^[de][45]$/.test(s)) classes.push('zone')
    const label = piece ? names[piece.color]+' '+pieces[piece.type] : 'empty'
    return `<button data-square="${s}" class="${classes.join(' ')}" aria-label="${s} ${label}" aria-pressed="${s===selected}" ${game.result?'disabled':''}>
      ${piece?`<img alt="" draggable="false" src="${sprites[piece.color+piece.type]}">`:''}
      ${i%8===0?`<small class="rank">${s[1]}</small>`:''}
      ${i>=56?`<small class="file">${s[0]}</small>`:''}
    </button>`
  }).join('')
  if (focused) board.querySelector('[data-square="'+focused+'"]')?.focus({preventScroll:true})
}

function action(label, fn) {
  $('#controls').innerHTML = `<button class="primary">${icon('play')}${label}</button>`
  $('#controls button').onclick = fn
}
function render() {
  drawBoard()
  players()
  if (!started) return action('Start match', start)
  if (game.result) return action('New match', start)
  if (game.pending) return action('Pick power-up', draft)
  const warning = target ? 'Blast at '+target.toUpperCase() : 'Timeout loses'
  $('#controls').innerHTML = `<div class="status"><strong>${names[game.turn]} ${game.chess.isCheck()?'in check':'to move'}</strong><span>${warning}</span></div>
    <button class="small" aria-label="Pause match">${icon('pause')}</button>`
  $('#controls button').onclick = pauseMenu
}
function start() {
  game = new Game()
  log = []
  started = true
  last = null
  beep(680)
  nextTurn()
}
function nextTurn() {
  stopDrag()
  dialog.close()
  selected = null
  remaining = game.seconds*1000
  target = game.victim
  deadline = game.pending || game.result ? 0 : Date.now()+remaining
  render()
  if (game.result) {
    popup(game.result,'<button class="primary">Play again</button>')
    dialog.querySelector('.primary').onclick = start
  } else if (game.pending) draft()
}
function tick() {
  if (!deadline) return false
  const before = Math.ceil(remaining/1000)
  remaining = Math.max(0,deadline-Date.now())
  const seconds = Math.ceil(remaining/1000)
  if (seconds !== before) {
    paintClock(game.turn,seconds)
    if (seconds && seconds<=5) beep(280)
  }
  if (remaining) return false
  deadline = 0
  const victim = game.expire()
  last = null
  log.push(victim ? '×'+victim : 'Timeout')
  nextTurn()
  beep(85,.5)
  if (victim) {
    const cell = board.querySelector('[data-square="'+victim+'"]')
    cell.insertAdjacentHTML('beforeend','<i class="boom"></i>')
    setTimeout(()=>cell.querySelector('.boom')?.remove(),680)
    notice(victim.toUpperCase()+' exploded')
  }
  return true
}
setInterval(tick,100)
document.addEventListener('visibilitychange',tick)

function commit(to,promotion) {
  if (tick()) return
  const move = game.move(selected,to,promotion)
  if (!move) return
  last = move
  log.push(move.san)
  beep(move.captured ? 160 : 420)
  nextTurn()
}
function select(s) {
  if (tick() || game.result) return
  if (game.pending) return draft()
  if (!started) {
    if (game.chess.get(s)?.color !== 'w') return
    start()
  }
  const move = selected && game.moves(selected).find(m=>m.to===s)
  if (move?.promotion) {
    popup('Promote pawn', '<div class="line">'+['q','r','b','n'].map(type=>
      `<button class="choice" data-type="${type}" aria-label="${pieces[type]}"><img alt="" src="${sprites[game.turn+type]}"></button>`
    ).join('')+'</div>',true)
    dialog.querySelectorAll('.choice').forEach(btn=>btn.onclick=()=>commit(s,btn.dataset.type))
  } else if (move) commit(s)
  else {
    selected = s !== selected && game.chess.get(s)?.color === game.turn ? s : null
    drawBoard()
  }
}
// Keep taps and keyboard clicks native. Begin a drag only after actual motion.
let drag
function stopDrag() {
  $('#floating')?.remove()
  $('.dragging')?.classList.remove('dragging')
  drag = null
}
board.onpointerdown = e => {
  const from = e.target.dataset.square
  if (!e.isPrimary || e.button || !from || game.pending || game.result ||
      game.chess.get(from)?.color !== game.turn) return
  drag = { from, id:e.pointerId, x:e.clientX, y:e.clientY }
}
window.addEventListener('pointermove', e => {
  if (drag?.id !== e.pointerId) return
  if (!drag.image) {
    if (Math.hypot(e.clientX-drag.x, e.clientY-drag.y)<8) return
    const from = drag.from
    if (selected !== from) select(from)
    if (selected !== from) return stopDrag()
    // Starting a new match clears any previous pointer state.
    drag = {from,id:e.pointerId}
    const cell = board.querySelector('[data-square="'+from+'"]')
    cell.classList.add('dragging')
    drag.image = cell.querySelector('img').cloneNode()
    drag.image.id = 'floating'
    drag.image.width = cell.clientWidth
    document.body.append(drag.image)
    board.setPointerCapture(e.pointerId)
  }
  drag.image.style.left = e.clientX+'px'
  drag.image.style.top = e.clientY+'px'
})
window.addEventListener('pointerup', e => {
  if (drag?.id !== e.pointerId) return
  const to = document.elementFromPoint(e.clientX,e.clientY)?.closest('.legal')
  const moved = drag.image && to
  stopDrag()
  if (moved) select(to.dataset.square)
})
window.addEventListener('pointercancel',stopDrag)
board.onclick = e => {
  const s = e.target.closest('button')?.dataset.square
  if (s) select(s)
}

function resume() {
  dialog.close()
  if (started && !game.result && !game.pending && !deadline) deadline = Date.now()+remaining
}
dialog.oncancel = e => { e.preventDefault(); resume() }
function popup(title,html,keepClock=false) {
  if (!keepClock && deadline) {
    if (tick()) return
    deadline = 0
  }
  dialog.innerHTML = `<div class="line"><h2 id="title">${title}</h2><button class="small close" aria-label="Close">${icon('close')}</button></div>${html}`
  dialog.querySelector('.close').onclick = resume
  dialog.showModal()
  dialog.scrollTop = 0
}
function cards(side, choose=false) {
  return perks.map(p=>{
    const level = side && game.levels[side][p.id] || 0
    const tag = choose ? 'button' : 'div'
    return `<${tag} class="perk" data-id="${p.id}">${icon(p.id)}<span>${p.name} ${side?'×'+(level+Number(choose)):''}<small>${p.description}</small></span></${tag}>`
  }).join('')
}
function draft() {
  popup(names[game.turn]+' • Pick one',
    '<p>You lost a piece. Clock paused. Effects stack.</p>'+cards(game.turn,true)+
    '<p>Extra moves cannot capture. Time limit 60s.</p><button class="small">View board</button>')
  dialog.querySelectorAll('.perk').forEach(btn=>btn.onclick=()=>{
    if (game.pick(btn.dataset.id)) {
      beep(940,.22)
      nextTurn()
    }
  })
  dialog.querySelector('.small:not(.close)').onclick = resume
}
function guide(side) {
  const intro = side ? '' : `<p>Two players. One device. White moves first. Drag a piece or tap it and a marked square. Checkmate wins.</p>
  <p>Each turn starts with 30 seconds. At zero, your lowest-value safe piece explodes. Ties start at your home rank, then file A. You lose the turn. Check the blast square below the board. If no piece is safe or you are in check, you lose the match.</p>`
  popup(side ? names[side]+' powers':'How to play', intro+
    '<p>After a capture, the player who lost the piece picks one power. The clock stops for the pick. Explosions give no power.</p>'+
    cards(side)+'<p>Powers stack for the match. Pawns can move two squares again from their start rank. Extra moves cannot capture. Hot Zone adds one square to unlocked powers. Time limit 60s per turn.</p>')
}
function pauseMenu() {
  const moves = log.map((m,i)=>(i%2?'':(i/2+1)+'. ')+m).join(' ')
  popup('Paused',`<p>${moves || 'No moves yet.'}</p><button class="primary">Resume</button><button class="small">Restart match</button>`)
  dialog.querySelector('.primary').onclick = resume
  dialog.querySelector('.small:not(.close)').onclick = () => {
    popup('Restart match?', '<p>This ends the current match.</p><button class="primary">Restart</button><button class="small">Cancel</button>')
    dialog.querySelector('.primary').onclick = start
    dialog.querySelector('.small:not(.close)').onclick = resume
  }
}
$('#flip').innerHTML = icon('flip')
$('#flip').onclick = () => { flipped = !flipped; render() }
$('#help').insertAdjacentHTML('beforeend',icon('book'))
$('#help').onclick = () => guide()
$('#sound').innerHTML = icon('sound')
$('#sound').onclick = () => {
  sound = !sound
  $('#sound').innerHTML = icon(sound?'sound':'mute')
  $('#sound').title = sound?'Mute sound':'Enable sound'
  beep()
}
render()
