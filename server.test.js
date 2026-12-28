import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { legacyOffer } from './draft.js'
import { Game, perks } from './engine.js'
import { createApi } from './server.js'

async function arena(t, random = () => 0) {
  const dir = mkdtempSync(join(tmpdir(), 'blitzbreak-'))
  const dbPath = join(dir, 'test.sqlite')
  let server, api, base
  async function start() {
    api = await createApi({ dbPath, random })
    server = createServer(api)
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
    base = 'http://127.0.0.1:' + server.address().port + '/api'
  }
  async function stop() {
    await new Promise(resolve => server.close(resolve))
    await api.close()
  }
  await start()
  t.after(async () => {
    await stop()
    rmSync(dir, { recursive: true, force: true })
  })
  function client() {
    const headers = { 'X-Blitz': '1', 'Content-Type': 'application/json' }
    async function request(path, body, status = 200) {
      const res = await fetch(base + path, {
        method: body === undefined ? 'GET' : 'POST', headers, body: JSON.stringify(body),
      })
      const data = await res.json()
      assert.equal(res.status, status, path + ' ' + JSON.stringify(data))
      if (status >= 400) assert.equal(typeof data.error, 'string')
      if (res.headers.has('set-cookie')) {
        const set = res.headers.get('set-cookie')
        assert.match(set, /HttpOnly; SameSite=Strict/)
        headers.cookie = set.split(';')[0]
      }
      return data
    }
    return {
      request, headers,
      register: name => request('/register', { name, password: 'pass1234' }),
      me: () => request('/me'),
      game: (code, status) => request('/game?code=' + code, undefined, status),
      move: (code, version, from, to, status) => request('/act', { code, version, type: 'move', from, to }, status),
    }
  }
  const a = client(), b = client()
  await Promise.all([a.register('Carol'), b.register('Max')])
  async function play() {
    const { code } = await a.request('/create', {})
    await b.request('/join', { code })
    return code
  }
  return { a, b, client, dbPath, play, start, stop }
}

test('account validation, salted credentials, login, revocation and expiry', async t => {
  const { a, client, dbPath } = await arena(t)
  const guest = client()
  const credentials = { name: 'carol', password: 'pass1234' }
  assert.equal((await guest.me()).user, null)
  await guest.request('/create', {}, 401)
  await guest.request('/register', { ...credentials, name: 'Bad Name' }, 400)
  await guest.request('/register', { ...credentials, password: 'short' }, 400)
  await guest.request('/register', credentials, 409)
  await guest.request('/login', { ...credentials, password: 'wrong-password' }, 401)
  await guest.request('/login', credentials)
  assert.equal((await guest.me()).user, 'Carol')
  const old = a.headers.cookie
  await a.request('/logout', {})
  a.headers.cookie = old
  assert.equal((await a.me()).user, null)
  delete guest.headers['X-Blitz']
  await guest.request('/logout', {}, 403)
  assert.equal((await guest.me()).user, 'Carol')

  const db = new DatabaseSync(dbPath)
  const users = db.prepare('SELECT * FROM users').all()
  assert.notDeepEqual(users[0].salt, users[1].salt)
  assert.notDeepEqual(users[0].hash, users[1].hash)
  db.exec('UPDATE sessions SET expires = 1')
  db.close()
  assert.equal((await guest.me()).user, null)
})

test('profile pictures persist, use preset IDs and only appear for visible players', async t => {
  const { a, b, client, start, stop } = await arena(t)
  await client().request('/avatar', { avatar: 1 }, 401)
  for (const avatar of [undefined, null, true, -1, 12, 1.5, '1', 'data:image/png;base64,...']) {
    await a.request('/avatar', { avatar }, 400)
  }
  assert.deepEqual((await a.me()).avatars, { Carol: 0 })
  assert.deepEqual(await a.request('/avatar', { avatar: 11, name: 'Max' }), { avatar: 11 })
  assert.deepEqual((await b.me()).avatars, { Max: 0 })
  await b.request('/avatar', { avatar: 3 })
  await a.request('/friend', { name: 'Max' })
  await stop()
  await start()
  const avatars = { Carol: 11, Max: 3 }
  assert.deepEqual((await a.me()).avatars, avatars)
  assert.deepEqual((await b.me()).avatars, avatars)
  await b.request('/friend', { name: 'Carol' })
  const { code } = await a.request('/create', { friend: 'Max' })
  assert.deepEqual((await b.me()).avatars, avatars)
  await b.request('/join', { code })
  assert.deepEqual((await a.game(code)).avatars, avatars)
  await b.request('/avatar', { avatar: 0 })
  avatars.Max = 0
  assert.deepEqual((await a.request('/game?code=' + code + '&version=0')).avatars, avatars)
  assert.deepEqual((await a.move(code, 0, 'e2', 'e4')).avatars, avatars)
})

test('matchmaking pairs two distinct players once, starts the clock and survives late cancellation', async t => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: Date.now() })
  const { a, b, client } = await arena(t)
  for (const path of ['/queue', '/unqueue']) await client().request(path, {}, 401)
  await a.request('/avatar', { avatar: 9 })
  assert.deepEqual(await a.request('/queue', {}), { code: null })
  assert.deepEqual(await a.request('/queue', {}), { code: null })
  assert.equal((await a.me()).active, null)
  const c = client()
  await c.register('Gene')
  const contenders = [b, c]
  const results = await Promise.all(contenders.map(player => player.request('/queue', {})))
  const matched = results.findIndex(result => result.code)
  assert.notEqual(matched, -1)
  const { code } = results[matched]
  const waiting = contenders[1 - matched]
  assert.deepEqual(results[1 - matched], { code: null })
  await waiting.game(code, 403)
  assert.deepEqual(await waiting.request('/unqueue', {}), { code: null })
  assert.deepEqual(await a.request('/unqueue', {}), { code })
  assert.deepEqual(await a.request('/queue', {}), { code })
  assert.equal((await contenders[matched].me()).active, code)
  const game = await a.game(code)
  const opponent = ['Max', 'Gene'][matched]
  assert.deepEqual(new Set([game.w, game.b]), new Set(['Carol', opponent]))
  assert.deepEqual(game.avatars, { Carol: 9, [opponent]: 0 })
  assert.equal(game.deadline, Date.now() + new Game().seconds * 1000)
  t.mock.timers.tick(new Game().seconds * 1000)
  await new Promise(setImmediate)
  assert.deepEqual((await a.game(code)).events, [{ type: 'expire' }])
})

test('cancel, inactivity and sign-out remove searches while a heartbeat renews them', async t => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: Date.now() })
  const { a, b } = await arena(t)
  const search = async player => assert.deepEqual(await player.request('/queue', {}), { code: null })
  await search(a)
  assert.deepEqual(await a.request('/unqueue', {}), { code: null })
  await search(b)
  t.mock.timers.tick(12000)
  await search(a)
  await a.request('/logout', {})
  await search(b)
  await a.request('/login', { name: 'Carol', password: 'pass1234' })
  t.mock.timers.tick(9000)
  await search(b)
  t.mock.timers.tick(9000)
  const { code } = await a.request('/queue', {})
  assert.ok(code)
  assert.deepEqual(await b.request('/queue', {}), { code })
})

test('a quick resignation before the first queue poll still delivers the finished game once', async t => {
  const { a, b } = await arena(t)
  await a.request('/queue', {})
  const { code } = await b.request('/queue', {})
  await b.request('/act', { code, type: 'resign', version: 0 })
  assert.deepEqual(await a.request('/queue', {}), { code })
  assert.match((await a.game(code)).result, /wins by resignation/)
  assert.deepEqual(await a.request('/queue', {}), { code: null })
})

test('a search cannot outlive its authenticated session', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() })
  const { a, b } = await arena(t)
  t.mock.timers.tick(30 * 86400 * 1000 - 1)
  await a.request('/queue', {})
  t.mock.timers.tick(2)
  await a.request('/queue', {}, 401)
  await b.request('/login', { name: 'Max', password: 'pass1234' })
  assert.deepEqual(await b.request('/queue', {}), { code: null })
})

test('creating or joining a room leaves matchmaking without queuing active players', async t => {
  const { a, b } = await arena(t)
  await a.request('/queue', {})
  const room = await a.request('/create', {})
  await a.request('/queue', {}, 409)
  assert.deepEqual(await a.request('/unqueue', {}), { code: null })
  assert.deepEqual(await b.request('/queue', {}), { code: null })
  await b.request('/join', room)
  assert.deepEqual(await b.request('/queue', {}), room)
  await a.request('/act', { ...room, type: 'resign', version: 0 })
  assert.deepEqual(await a.request('/queue', {}), { code: null })
})

test('reciprocal friendships, multiple friends, invitations and room access', async t => {
  const { a, b, client } = await arena(t)
  const c = client()
  await c.register('Gene')
  await a.request('/friend', { name: 'Carol' }, 400)
  await a.request('/friend', { name: 'max' })
  await a.request('/friend', { name: 'Max' })
  assert.deepEqual((await a.me()).outgoing, ['Max'])
  assert.deepEqual((await b.me()).incoming, ['Carol'])
  await a.request('/create', { friend: 'Max' }, 403)
  await b.request('/friend', { name: 'Carol' })
  await c.request('/friend', { name: 'Carol' })
  await a.request('/friend', { name: 'Gene' })
  assert.deepEqual((await a.me()).friends.sort(), ['Gene', 'Max'])
  assert.deepEqual((await b.me()).friends, ['Carol'])

  const { code } = await a.request('/create', { friend: 'MAX' })
  assert.deepEqual((await b.me()).invites, [{ code, from: 'Carol' }])
  assert.equal((await a.me()).active, code)
  assert.equal((await a.game(code)).deadline, null)
  await b.game(code, 403)
  await c.request('/join', { code }, 403)
  await c.request('/cancel', { code }, 403)
  await a.request('/create', {}, 409)
  await b.request('/cancel', { code })
  assert.equal((await a.me()).active, null)
  const next = await a.request('/create', { friend: 'Max' })
  await b.request('/join', { code: next.code.toLowerCase() })
  assert.deepEqual((await b.me()).invites, [])
  assert.equal((await b.me()).active, next.code)
  await b.request('/cancel', next, 403)
  await c.game(next.code, 403)
  await c.request('/act', { ...next, version: 0, type: 'resign' }, 403)
  await b.request('/remove', { name: 'Carol' })
  assert.deepEqual((await a.me()).friends, ['Gene'])
  assert.equal((await a.me()).active, next.code)
})

test('server enforces turn, move legality, version and resignation identity', async t => {
  const { a, b, play } = await arena(t)
  const code = await play()
  await b.move(code, 0, 'e2', 'e4', 409)
  await a.move(code, 0, 'e2', 'e5', 409)
  await a.request('/act', { code, type: 'expire', version: 0 }, 400)
  await a.request('/act', { code, type: 'pick', id: 'moon', version: 0 }, 409)
  const after = await a.move(code, 0, 'e2', 'e4')
  assert.deepEqual(after.events, [{ type: 'move', from: 'e2', to: 'e4' }])
  assert.equal((await b.request('/game?code=' + code + '&version=1')).events, null)
  assert.deepEqual((await b.request('/game?code=' + code + '&version=0')).events, after.events)
  await b.move(code, 0, 'd7', 'd5', 409)
  await b.move(code, 1, 'd7', 'd5')
  const forged = ['ghost', 'moon', 'dash']
  const pending = await a.request('/act', { code, version: 2, type: 'move', from: 'e4', to: 'd5', offer: forged })
  const { offer } = pending.events.at(-1)
  assert.notDeepEqual(offer, forged)
  assert.equal(offer.length, 3)
  assert.equal(new Set(offer).size, 3)
  assert.ok(offer.every(id => perks.some(p => p.id === id)))
  assert.deepEqual((await b.game(code)).events, pending.events)
  const excluded = perks.find(p => !offer.includes(p.id)).id
  await b.request('/act', { code, type: 'pick', id: excluded, offer: [excluded], version: 3 }, 409)
  assert.deepEqual((await b.game(code)).events, pending.events)
  assert.equal(pending.deadline - pending.now, 45000)
  await b.move(code, 3, 'd8', 'd5', 409)
  await b.request('/act', { code, type: 'pick', id: 'bogus', version: 3 }, 409)
  const power = perks.find(p => !p.field && offer.includes(p.id))
  const picked = await b.request('/act', { code, type: 'pick', id: power.id, version: 3 })
  assert.equal(picked.deadline - picked.now, 32000)
  const final = await a.request('/act', { code, type: 'resign', side: 'b', version: 4 })
  assert.equal(final.result, 'Black wins by resignation')
  assert.deepEqual(final.events.at(-1), { type: 'resign', side: 'w' })
  assert.equal(final.deadline, null)
  await b.move(code, 5, 'd8', 'd5', 409)
  assert.deepEqual((await b.me()).history[0].events, final.events)
  assert.equal((await a.me()).active, null)
})

test('draw by repetition, checkmate and newest-first match history', async t => {
  const { a, b, play } = await arena(t)
  let code = await play()
  for (let i = 0; i < 8; i += 4) {
    await a.move(code, i, 'g1', 'f3')
    await b.move(code, i + 1, 'g8', 'f6')
    await a.move(code, i + 2, 'f3', 'g1')
    await b.move(code, i + 3, 'f6', 'g8')
  }
  assert.equal((await a.game(code)).result, 'Draw by repetition')
  code = await play()
  await a.move(code, 0, 'f2', 'f3')
  await b.move(code, 1, 'e7', 'e5')
  await a.move(code, 2, 'g2', 'g4')
  const end = await b.move(code, 3, 'd8', 'h4')
  assert.equal(end.result, 'Black wins by checkmate')
  assert.deepEqual((await b.me()).history.map(game => game.result), [end.result, 'Draw by repetition'])
})

test('clocks run without clients, auto-pick the first offer and catch up across restarts', async t => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: Date.now() })
  const { a, b, play, dbPath, stop, start } = await arena(t, () => 0.5)
  const code = await play()
  await a.move(code, 0, 'e2', 'e4')
  await b.move(code, 1, 'd7', 'd5')
  const pending = await a.move(code, 2, 'e4', 'd5')
  const [first] = pending.events.at(-1).offer
  assert.notEqual(first, 'moon')
  const db = new DatabaseSync(dbPath)
  const stored = () => db.prepare('SELECT * FROM matches WHERE code = ?').get(code)
  t.mock.timers.tick(44999)
  await new Promise(setImmediate)
  assert.deepEqual(JSON.parse(stored().events), pending.events)
  t.mock.timers.tick(1)
  await new Promise(setImmediate)
  assert.deepEqual(JSON.parse(stored().events).at(-1), { type: 'pick', id: first })
  assert.equal(stored().deadline, Date.now() + 32000)
  t.mock.timers.tick(32000)
  await new Promise(setImmediate)
  assert.deepEqual(JSON.parse(stored().events).at(-1), { type: 'expire' })
  await stop()
  t.mock.timers.tick(65000)
  await new Promise(setImmediate)
  await start()
  assert.equal(JSON.parse(stored().events).length, 7)
  assert.equal(stored().deadline, Date.now() + 27000)
  assert.equal((await a.game(code)).events.length, 7)
  t.mock.timers.tick(3600000)
  await new Promise(setImmediate)
  assert.ok(stored().result)
  assert.equal(stored().deadline, null)
  assert.equal((await b.me()).history[0].result, stored().result)
  db.close()
})

test('online draft timer skips a max-level upgrade', async t => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: Date.now() })
  const { a, b, play } = await arena(t)
  const code = await play()
  await a.move(code, 0, 'e2', 'e4')
  await b.move(code, 1, 'd7', 'd5')
  await a.move(code, 2, 'e4', 'd5')
  for (const [version, from, to, pawn, target] of [
    [3, 'c7', 'c6', 'd5', 'c6'],
    [6, 'a7', 'a6', 'c6', 'b7'],
    [9, 'a6', 'a5', 'b7', 'a8'],
  ]) {
    await b.request('/act', { code, type: 'pick', id: 'moon', version })
    await b.move(code, version + 1, from, to)
    await a.move(code, version + 2, pawn, target)
  }
  const { offer } = (await b.game(code)).events.at(-1)
  assert.ok(!offer.includes('moon'))
  await b.request('/act', { code, type: 'pick', id: 'moon', version: 12 }, 409)
  t.mock.timers.tick(45000)
  await new Promise(setImmediate)
  assert.deepEqual((await a.game(code)).events.at(-1), { type: 'pick', id: offer[0] })
})

test('a pending draft survives reconnect, restart, rejection and a missed deadline without a reroll', async t => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: Date.now() })
  let allowRoll = true
  const { a, b, play, stop, start } = await arena(t, () => {
    assert.ok(allowRoll)
    return 0.5
  })
  const code = await play()
  await a.move(code, 0, 'e2', 'e4')
  await b.move(code, 1, 'd7', 'd5')
  const { events } = await a.move(code, 2, 'e4', 'd5')
  const { offer } = events.at(-1)
  allowRoll = false
  await stop()
  await start()
  assert.deepEqual((await b.game(code)).events, events)
  const excluded = perks.find(p => !offer.includes(p.id)).id
  await b.request('/act', { code, type: 'pick', version: 3, id: excluded }, 409)
  await stop()
  t.mock.timers.tick(45001)
  await start()
  assert.deepEqual((await b.game(code)).events, [...events, { type: 'pick', id: offer[0] }])
})

test('legacy captures use a stable fallback for new picks and keep historical picks intact', async t => {
  const { a, b, play, dbPath } = await arena(t, () => 0.5)
  const code = await play()
  const events = [
    { type: 'move', from: 'e2', to: 'e4' },
    { type: 'move', from: 'd7', to: 'd5' },
    { type: 'move', from: 'e4', to: 'd5' },
    { type: 'pick', id: 'wing' },
    { type: 'move', from: 'd8', to: 'd5' },
  ]
  const db = new DatabaseSync(dbPath)
  db.prepare('UPDATE matches SET events = ? WHERE code = ?').run(JSON.stringify(events), code)
  db.close()
  const game = new Game()
  for (const event of events) {
    if (event.type === 'move') assert.ok(game.move(event.from, event.to))
    else {
      assert.ok(!legacyOffer(game).includes(event.id))
      assert.ok(game.pick(event.id))
    }
  }
  const offer = legacyOffer(game)
  const excluded = perks.find(p => !offer.includes(p.id)).id
  await a.request('/act', { code, type: 'pick', version: 5, id: excluded }, 409)
  assert.deepEqual((await b.game(code)).events, events)
  const picked = await a.request('/act', { code, type: 'pick', version: 5, id: offer[1] })
  assert.deepEqual(picked.events, [...events, { type: 'pick', id: offer[1] }])
})

test('a stale tab cannot enroll, cancel or change a portrait for a new session owner', async t => {
  const { a, b } = await arena(t)
  const stale = { expectedUser: 'Carol' }
  await b.request('/queue', stale, 409)
  await b.request('/avatar', { ...stale, avatar: 8 }, 409)
  assert.equal((await b.me()).avatars.Max, 0)
  assert.deepEqual(await a.request('/queue', stale), { code: null })
  await a.request('/unqueue', { expectedUser: 'Max' }, 409)
  assert.ok((await b.request('/queue', { expectedUser: 'Max' })).code)
})
