import { portrait } from './avatars.js'
import { icon } from './art.js'

export async function quickMatch(me, panel, api, load) {
  panel.innerHTML = `<div class="queue">
    <div class="duel"></div>
    <div class="pairing">
      <div>${portrait(me.avatars?.[me.user] ?? 0)}<strong>You</strong></div>
      <b>VS</b>
      <div class="rival"><span aria-hidden="true">?</span><strong>Opponent</strong></div>
    </div>
    <h2 id="heading" role="status">Finding a match</h2>
    <div class="search-time">${icon('clock')} <time>0:00</time></div>
    <p>Stay here. Play starts as soon as another player joins.</p>
    <button class="secondary" data-action="unqueue">Cancel search</button>
  </div>`
  // Another tab can switch the shared session while we wait.
  const searcher = { expectedUser: me.user }
  const cancel = panel.querySelector('button')
  const time = panel.querySelector('time')
  const start = Date.now()
  const timer = setInterval(() => {
    const seconds = Math.floor((Date.now() - start) / 1000)
    time.textContent = Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0')
  }, 1000)

  let stopping = false
  let unloading
  let wake
  function stop(event) {
    event.preventDefault()
    event.stopPropagation()
    if (cancel.disabled) return
    stopping = true
    cancel.disabled = true
    cancel.textContent = 'Canceling…'
    wake?.()
  }
  function leave(event) {
    if (cancel.disabled) return
    stop(event)
    // On navigation the page may freeze before an outstanding heartbeat returns.
    unloading = api('unqueue', searcher, { keepalive: true }).catch(() => ({ code: null }))
  }
  function waitForHeartbeat() {
    return new Promise((resolve) => {
      const timeout = setTimeout(resolve, 2200)
      wake = () => {
        clearTimeout(timeout)
        resolve()
      }
    })
  }
  async function search() {
    // Serialize cancellation with the last heartbeat so a late request can't re-enter the queue.
    while (!stopping) {
      try {
        const { code } = await api('queue', searcher, { signal: AbortSignal.timeout(8000) })
        if (code) return code
      } catch (error) {
        // A lost response can hide an accepted pairing or a live queue entry.
        const result = await (unloading || api('unqueue', searcher, { signal: AbortSignal.timeout(4000) })).catch(
          () => null,
        )
        if (result?.code) return result.code
        if (stopping && result) return null
        throw error
      }
      if (!stopping) await waitForHeartbeat()
    }
    // If pairing won the race, the server returns the room even on cancel.
    const { code } = await (unloading || api('unqueue', searcher))
    return code
  }
  async function reveal(data) {
    const rival = data.w === me.user ? data.b : data.w
    const slot = panel.querySelector('.rival')
    slot.querySelector('span').outerHTML = portrait(data.avatars?.[rival] ?? 0)
    slot.querySelector('strong').textContent = rival
    panel.querySelector('p').textContent = data.w === me.user ? 'You play White.' : 'You play Black.'
    await new Promise((resolve) => setTimeout(resolve, 850))
  }

  cancel.onclick = stop
  panel.addEventListener('cancel', stop)
  window.addEventListener('pagehide', leave)
  panel.showModal()
  try {
    const code = await search()
    if (!code) return panel.close()
    cancel.disabled = true
    cancel.textContent = 'Opening board…'
    panel.querySelector('h2').textContent = 'Match found!'
    clearInterval(timer)
    await load(code, reveal)
  } finally {
    clearInterval(timer)
    panel.removeEventListener('cancel', stop)
    window.removeEventListener('pagehide', leave)
  }
}
