import './style.css'
import './lobby.css'
import './theme.css'
import './preview.css'
import { relic } from './interface.js'
import { icon, sprites } from './art.js'
import { avatarNames, portrait } from './avatars.js'
import { quickMatch } from './matchmaking.js'
import { library } from './library.js'
import { startLocal, updateRoom, leaveMatch, notice, showReplay, guide } from './match.js'

const $ = (s) => document.querySelector(s)
const lobby = $('#lobby')
const panel = $('#panel')
const tabs = {
  play: ['playroom', 'Play'],
  friends: ['friends', 'Friends'],
  history: ['history', 'History'],
  powers: ['bolt', 'Power-ups'],
}
let me = { user: null, history: [], invites: [], incoming: [], friends: [], outgoing: [] }
let view = 'play',
  room = null,
  epoch = 0,
  syncing = false,
  sending = false
let localGames = []
try {
  localGames = JSON.parse(localStorage.getItem('blitz-games') || '[]')
} catch {}
const inviteCode = new URL(location.href).searchParams.get('join')
const escape = (text) => String(text).replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';')
const button = (action, label, cls = '', value = '') =>
  `<button class="${cls}" data-action="${action}" data-value="${escape(value)}">${label}</button>`
const primary = (action, label, value) => button(action, label, 'cta', value)
const small = (action, label, value) => button(action, label, 'small', value)

async function api(route, body, options) {
  let res
  try {
    res = await fetch('/api/' + route, {
      signal: AbortSignal.timeout(20000),
      ...options,
      ...(body && {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Blitz': '1' },
        body: JSON.stringify(body),
      }),
    })
  } catch {
    throw new Error('Connection lost. Check your network.')
  }
  if (!res.headers.get('Content-Type')?.includes('application/json')) throw new Error('Server unavailable.')
  const data = await res.json()
  if (!res.ok) throw Object.assign(new Error(data.error), { status: res.status })
  return data
}
function error(err) {
  const output = panel.querySelector('[role=alert]')
  if (panel.open && output) output.textContent = err.message
  else notice(err.message)
}
function modal(title, html) {
  const art = html.includes('<form>')
    ? relic(title === 'Add friend' ? 'duo' : title === 'Join room' ? 'duel' : 'key')
    : ''
  panel.innerHTML = `<div class="line">${art}<h2 id="heading">${title}</h2>${button('close', icon('close'), 'small close')}</div>${html}<div role="alert"></div>`
  panel.querySelector('.close').ariaLabel = 'Close'
  panel.showModal()
  panel.scrollTop = 0
}
function form(title, fields, label, submit, footer = '') {
  modal(title, `<form>${fields}<button class="cta">${label}</button></form>${footer}`)
  panel.querySelector('form').onsubmit = async (e) => {
    e.preventDefault()
    const submitter = e.target.querySelector('button')
    submitter.disabled = true
    submitter.textContent = 'Connecting…'
    try {
      await submit(Object.fromEntries(new FormData(e.target)))
    } catch (err) {
      error(err)
    } finally {
      submitter.disabled = false
      submitter.textContent = label
    }
  }
}
const nameInput =
  '<label>Username<input name="name" required minlength="3" maxlength="20" pattern="[a-zA-Z0-9_]{3,20}" placeholder="Player name" autocomplete="username" autocapitalize="none"></label>'
function auth(after = () => navigate(view), register = false, intro = '') {
  const label = register ? 'Create account' : 'Sign in'
  form(
    label,
    intro +
      nameInput +
      `<label>Password<input name="password" type="password" required minlength="8" maxlength="128" placeholder="8 or more characters" autocomplete="${register ? 'new' : 'current'}-password"></label>
    ${register ? '<p>Use 3–20 letters, digits or underscores for your name.</p>' : ''}`,
    label,
    async (values) => {
      const form = panel.querySelector('form')
      await api(register ? 'register' : 'login', values)
      await refresh()
      if (!panel.open || !form.isConnected) return
      panel.close()
      await after()
    },
    `<button class="switch">${register ? 'Already registered? Sign in' : 'New player? Create account'}</button>`,
  )
  panel.querySelector('.switch').onclick = () => auth(after, !register, intro)
}
const avatarOf = (name) => portrait(me.avatars?.[name] ?? 0)
function account() {
  if (!me.user) return auth()
  const current = me.avatars?.[me.user] ?? 0
  const friends = me.friends.length
  const games = me.history.length
  modal(
    me.user,
    `<div class="profile-line">${avatarOf(me.user)}
      <div><strong>${avatarNames[current]}</strong>
      <span>${friends} friend${friends === 1 ? '' : 's'} · ${games} recent online game${games === 1 ? '' : 's'}</span></div>
    </div>
    <h3 id="avatar-heading">Choose your avatar</h3>
    <div class="avatar-grid" role="group" aria-labelledby="avatar-heading">
      ${avatarNames.map((name, id) => `<button data-action="avatar" data-value="${id}" aria-label="${escape(name)}" title="${escape(name)}" aria-pressed="${id === current}">${portrait(id)}</button>`).join('')}
    </div>
    <div class="profile-actions">${small('logout', 'Sign out')}${primary('save-avatar', 'Save avatar', current)}</div>`,
  )
  panel.querySelector('[data-action=save-avatar]').disabled = true
}
function selectAvatar(id) {
  for (const option of panel.querySelectorAll('[data-action=avatar]'))
    option.setAttribute('aria-pressed', option.dataset.value === id)
  $('.profile-line .portrait').outerHTML = portrait(Number(id))
  $('.profile-line strong').textContent = avatarNames[id]
  const save = panel.querySelector('[data-action=save-avatar]')
  save.dataset.value = id
  save.disabled = Number(id) === (me.avatars?.[me.user] ?? 0)
}
async function saveAvatar(id) {
  const user = me.user
  const options = $('.avatar-grid')
  options.inert = true
  try {
    const { avatar } = await api('avatar', { avatar: Number(id), expectedUser: user })
    if (user !== me.user) return
    if (options.isConnected && panel.open) {
      panel.close()
      notice('Avatar saved')
    }
    me.avatars[me.user] = avatar
    profile()
  } finally {
    options.inert = false
  }
}
function profile() {
  $('#account').ariaLabel = me.user || 'Sign in'
  $('#account').title = me.user ? 'Profile and avatar' : 'Sign in'
  $('#account').innerHTML = me.user
    ? `${avatarOf(me.user)}<span class="username">${me.user}</span>`
    : icon('user') + 'Sign in'
  $('#tabs').innerHTML = Object.entries(tabs)
    .map(([id, [glyph, name]]) =>
      button(
        id,
        icon(glyph) + name + (id === 'friends' && requests() ? '<i></i>' : ''),
        view === id ? 'current' : '',
      ),
    )
    .join('')
  $('#tabs .current')?.setAttribute('aria-current', 'page')
}
const requests = () => me.invites.length + me.incoming.length
const records = () => [...me.history, ...localGames].sort((a, b) => b.ended - a.ended)
function games(all = false) {
  const data = records().slice(0, all ? 60 : 3)
  const wins = me.history.filter((g) => g.result.startsWith(g.w === me.user ? 'White' : 'Black')).length
  return (
    (all && me.user
      ? `<div class="stats">${[
          ['Online games', me.history.length],
          ['Wins', wins],
          ['Draws', me.history.filter((g) => g.result.startsWith('Draw')).length],
        ]
          .map(([label, num]) => `<div><b>${num}</b>${label}</div>`)
          .join('')}</div>`
      : '') +
    `<div class="list">${
      data.length
        ? data
            .map((g, i) => {
              const winner = g.result.startsWith('White') ? 'w' : g.result.startsWith('Black') ? 'b' : ''
              const label =
                g.local || !winner ? g.result : winner && g[winner] === me.user ? 'Victory' : 'Defeat'
              const date = new Date(g.ended).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
              return button(
                'replay',
                `<img class="avatar" src="${sprites[winner || 'w']}" alt=""><span>${escape(g.w)} vs ${escape(g.b)}<small>${date} · ${g.local ? 'Local' : 'Online'} · ${g.events.filter((e) => e.type === 'move').length} moves</small></span><b>${escape(label)}</b>${icon('right')}`,
                'record',
                i,
              )
            })
            .join('')
        : `<div class="empty">${relic('scroll')}<span>No matches yet</span><small>Finish a match to unlock its replay.</small></div>`
    }</div>`
  )
}
function alerts() {
  return (
    me.invites
      .map(
        ({ from, code }) =>
          `<div class="row">${avatarOf(from)}<span>${from} invites you to play.</span>${small('accept', 'Join', code)}${small('decline', 'Decline', code)}</div>`,
      )
      .join('') +
    (me.incoming.length && view === 'play'
      ? button('friends', icon('friends') + 'Friend requests (' + me.incoming.length + ')', 'row')
      : '')
  )
}
function dashboard() {
  const actions = me.active
    ? primary('resume', icon('play') + 'Resume room')
    : primary('queue', icon('swords') + 'Quick match') +
      button('create', icon('plus') + 'Create room', 'secondary') +
      button('join', icon('join') + 'Join room', 'secondary')
  lobby.innerHTML =
    alerts() +
    `<article class="hero">
    <div class="eyebrow">Online ${icon('clock')} 30s turns</div>
    <h2>Power-up <span>Chess</span></h2>
    <div class="actions">${actions}</div>
    <div class="sparks" aria-hidden="true">${Array.from({ length: 14 }, (_, i) => `<i style="left:${48 + i * 3.6}%;bottom:${(i * 23) % 75}%;animation-delay:-${i * 0.47}s"></i>`).join('')}</div>
  </article>
  <div class="modes">
    <button class="mode local" data-action="local"><strong>Local play</strong><span>Two players. One device.</span><b>Play now ${icon('right')}</b></button>
    <button class="mode magic" data-action="powers"><strong>Power-ups</strong><span>10 powers. 5 field effects.</span><b>Explore ${icon('right')}</b></button>
  </div>
  <div class="line recent"><h3>${icon('history')}Recent matches</h3>${button('history', 'View all ' + icon('right'))}</div>${games()}`
}
function page(title, body) {
  const picture = { friends: 'duo', history: 'cup', powers: 'duel' }[view]
  lobby.innerHTML = `<div class="line heading">${relic(picture)}<h2>${title}</h2>${button('play', icon('home') + '<span>Back to play</span>', 'small')}</div>${body}`
  $('#lobby .heading button').ariaLabel = 'Back to play'
}
function friends() {
  if (!me.user)
    return page(
      'Friends',
      `<article class="guild">${relic('duel')}<h3>Challenge a friend</h3><p>Sign in to add friends and send private invites.</p><div class="actions">${primary('account', 'Sign in')}${small('register', 'Create account')}</div></article>`,
    )
  const rows = (list, a, b) =>
    list
      .map(
        (name) =>
          `<div class="row">${avatarOf(name)}<span>${name}</span>${a ? small(...a, name) : ''}${small(...b, name)}</div>`,
      )
      .join('')
  page(
    'Friends',
    alerts() +
      primary('add', icon('plus') + 'Add friend') +
      (me.incoming.length
        ? '<h3>Requests</h3>' + rows(me.incoming, ['friend', 'Accept'], ['remove', 'Decline'])
        : '') +
      (me.outgoing.length ? '<h3>Sent requests</h3>' + rows(me.outgoing, null, ['remove', 'Cancel']) : '') +
      '<h3>My friends</h3>' +
      (rows(me.friends, ['challenge', 'Challenge'], ['remove', 'Remove']) ||
        '<p>Add a friend by username.</p>'),
  )
}
function draw() {
  profile()
  lobby.dataset.view = view
  if (view === 'play') dashboard()
  if (view === 'history') page('Match history', games(true))
  if (view === 'friends') friends()
  if (view === 'powers') {
    page(
      'Power-ups',
      '<p>Choose one of three upgrades after a capture. Tap a card to preview its moves and combos.</p><div id="library"></div>',
    )
    library($('#library'), modal)
  }
}
function navigate(next = 'play') {
  ++epoch
  room = null
  leaveMatch()
  panel.close()
  view = next
  document.body.classList.remove('playing')
  $('main').hidden = true
  lobby.hidden = false
  draw()
  window.scrollTo(0, 0)
}
function enter() {
  panel.close()
  $('main').hidden = false
  lobby.hidden = true
  document.body.classList.add('playing')
  window.scrollTo(0, 0)
}
async function refresh() {
  const revision = epoch
  const cached = me.history
  const data = await api(cached.length ? 'me?latest=' + me.user + ':' + cached[0].code : 'me')
  if (data.history === null) data.history = cached
  if (revision !== epoch) return
  // The avatar picker belongs to the account that opened it.
  if (me.user !== data.user && panel.querySelector('.avatar-grid')) panel.close()
  const changed = JSON.stringify(me) !== JSON.stringify(data)
  me = data
  if (changed && !room && !lobby.hidden) draw()
}
async function home() {
  navigate()
  await refresh()
}
function saveLocal(g) {
  localGames = [g, ...localGames].slice(0, 30)
  try {
    localStorage.setItem('blitz-games', JSON.stringify(localGames))
  } catch {}
}
function join(code = '') {
  form(
    'Join room',
    `<label>Room code<input name="code" required maxlength="12" placeholder="Enter 12 characters" autocapitalize="characters" value="${escape(code)}"></label>`,
    'Join room',
    ({ code }) => connect('join', { code }),
  )
}
async function connect(route, body) {
  const revision = ++epoch
  const { code } = await api(route, body)
  if (revision !== epoch) return
  await load(code)
}
async function load(code, onReady) {
  const revision = ++epoch
  const data = await api('game?code=' + encodeURIComponent(code))
  if (onReady && revision === epoch) {
    const start = Date.now()
    await onReady(data)
    data.now += Date.now() - start
  }
  if (revision !== epoch) return
  panel.close()
  me.active = code
  receive(data)
  schedule(650)
}
function receive(data) {
  if (room && (room.code !== data.code || room.events.length > data.events.length)) return
  if (room && !data.b) return
  room = data
  if (!data.b) {
    profile()
    lobby.innerHTML = `<article class="waiting">${relic('duel')}<h2>Room ready</h2><p>${data.friend ? 'Waiting for ' + data.friend : 'Share this code with a friend.'}</p>
    <output>${data.code}</output><div class="actions">${primary('copy', 'Copy code')}${small('link', 'Copy link')}</div>
    <p>White moves first. Clock starts when Black joins.</p>${button('cancel', 'Cancel room', 'switch')}</article>`
  } else {
    if (!lobby.hidden) enter()
    updateRoom(data, me.user, act, home)
  }
}
async function act(event) {
  if (sending || !room) return
  sending = true
  const revision = epoch
  try {
    const data = await api('act', { code: room.code, version: room.events.length, ...event })
    if (revision === epoch) receive(data)
  } catch (err) {
    error(err)
  } finally {
    sending = false
  }
}
async function poll() {
  if (syncing || sending || document.hidden || $('#panel[open] .queue')) return
  syncing = true
  const revision = epoch
  try {
    if (room && !room.result) {
      const events = room.events
      const data = await api('game?code=' + room.code + '&version=' + events.length)
      if (data.events === null) data.events = events
      if (revision === epoch && !sending) receive(data)
    } else if (!lobby.hidden && me.user) await refresh()
    document.body.classList.remove('offline')
  } catch (err) {
    if (revision !== epoch) return
    if ([401, 403, 404].includes(err.status)) {
      navigate()
      error(err)
      await refresh().catch(error)
    } else document.body.classList.add('offline')
  } finally {
    syncing = false
  }
}
let pollTimer
function schedule(delay) {
  clearTimeout(pollTimer)
  pollTimer = setTimeout(loop, delay)
}
async function loop() {
  await poll()
  schedule(room && !room.result ? 650 : 4500)
}
document.addEventListener('visibilitychange', poll)
async function copy(value) {
  try {
    await navigator.clipboard.writeText(value)
    notice('Copied')
  } catch {
    modal('Copy invitation', `<input readonly value="${escape(value)}">`)
    panel.querySelector('input').select()
  }
}
async function handle(id, value) {
  if (id === 'close') return panel.close()
  if (id === 'account') return account()
  if (id === 'avatar') return selectAvatar(value)
  if (id === 'save-avatar') return saveAvatar(value)
  if (id === 'register') return auth(undefined, true)
  if (id === 'logout') {
    await api('logout', {})
    return home()
  }
  if (id === 'add') return form('Add friend', nameInput, 'Send request', ({ name }) => handle('friend', name))
  if (id === 'remove' && me.friends.includes(value))
    return modal('Remove friend?', small('confirm', 'Remove ' + value, value))
  if (['confirm', 'friend', 'remove', 'decline'].includes(id)) {
    await api(
      id === 'decline' ? 'cancel' : id === 'confirm' ? 'remove' : id,
      id === 'decline' ? { code: value } : { name: value },
    )
    panel.close()
    return refresh()
  }
  if (id === 'copy') return copy(room.code)
  if (id === 'link') return copy(location.origin + '/?join=' + room.code)
  if (id === 'cancel') {
    await api('cancel', { code: room.code })
    return home()
  }
  if (id === 'local' || id === 'replay') {
    ++epoch
    enter()
    if (id === 'local') return startLocal(home, saveLocal)
    return showReplay(records()[Number(value)], home)
  }
  if (id in tabs) return navigate(id)
  if (id === 'queue') {
    if (!me.user)
      return auth(
        () => handle('queue'),
        false,
        '<p>Quick match pairs you with another player online. The search starts after you sign in.</p>',
      )
    if (me.active) return load(me.active)
    ++epoch
    try {
      await quickMatch(me, panel, api, load)
    } catch (err) {
      panel.close()
      refresh().catch(error)
      throw err
    }
    return
  }
  if (!me.user) return auth(() => handle(id, value))
  if (id === 'resume') return load(me.active)
  if (id === 'create') return connect('create', {})
  if (id === 'challenge') return connect('create', { friend: value })
  if (id === 'accept') return connect('join', { code: value })
  if (id === 'join') return join(value)
}
document.addEventListener('click', async (e) => {
  const btn = e.target.closest('[data-action]')
  if (!btn) return
  btn.disabled = true
  try {
    await handle(btn.dataset.action, btn.dataset.value)
  } catch (err) {
    error(err)
  } finally {
    btn.disabled = false
  }
})
$('#account').onclick = account
$('#home').innerHTML = icon('home')
$('#home').onclick = $('#brand').onclick = () => {
  if (!lobby.hidden) return navigate()
  if (room?.result || $('#controls [aria-label="Previous move"]')) return home().catch(error)
  modal(
    'Leave board?',
    `<p>${room ? 'Online clocks keep running. Resume from Play.' : 'An unfinished local game will be lost.'}</p>${primary('play', 'Go to dashboard')}`,
  )
  panel.querySelector('.cta').onclick = (e) => {
    e.stopPropagation()
    home().catch(error)
  }
}
$('#help').onclick = () => guide()
draw()
refresh()
  .then(() => {
    if (inviteCode) {
      history.replaceState({}, '', location.pathname)
      handle('join', inviteCode).catch(error)
    }
  })
  .catch(error)
loop()
