import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { spawnSync } from 'node:child_process'
import { openDatabase, postgresConfig } from './database.js'
import { createApi } from './server.js'

test('Neon connections verify TLS and support channel binding and URL-encoded credentials', () => {
  const config = postgresConfig(
    'postgresql://user:a%40b%23c@eu-pooler.neon.tech/game?sslmode=require&channel_binding=require',
  )
  assert.equal(config.password, 'a@b#c')
  assert.equal(config.ssl.rejectUnauthorized, true)
  assert.equal(config.enableChannelBinding, true)
  assert.equal(config.host, 'eu-pooler.neon.tech')
  assert.equal(postgresConfig('postgresql://user@remote/db?sslmode=disable').ssl.rejectUnauthorized, true)
  assert.throws(() => postgresConfig('bad-url'), /Invalid DATABASE_URL/)
})

test('Render startup refuses missing database configuration', () => {
  const result = spawnSync(process.execPath, ['server.js'], {
    env: { ...process.env, RENDER: 'true', DATABASE_URL: '', PORT: '0', BLITZ_DB: ':memory:' },
    timeout: 4000,
    encoding: 'utf8',
  })
  assert.equal(result.status, 1)
  assert.match(result.stderr, /DATABASE_URL/)
})

// Run only on a dedicated disposable database. Never take the live app URL.
const databaseUrl = process.env.TEST_DATABASE_URL
test(
  'PostgreSQL persists sessions, friends, clocks and drafts across workers and restarts',
  {
    skip: databaseUrl ? false : 'Set TEST_DATABASE_URL to a disposable PostgreSQL database',
  },
  async (t) => {
    assert.notEqual(databaseUrl, process.env.DATABASE_URL)
    async function worker() {
      const api = await createApi({ databaseUrl })
      const server = createServer(api)
      server.listen(0, '127.0.0.1')
      await once(server, 'listening')
      let closed = false
      async function close() {
        if (closed) return
        closed = true
        await new Promise((resolve) => server.close(resolve))
        await api.close()
      }
      t.after(close)
      return { url: 'http://127.0.0.1:' + server.address().port + '/api/', close }
    }
    const first = await worker()
    const second = await worker()
    function player() {
      const name = 'u' + randomUUID().slice(0, 8)
      const password = randomUUID()
      let cookie = ''
      async function send(worker, route, body) {
        const res = await fetch(worker.url + route, {
          headers: {
            'X-Blitz': '1',
            cookie,
            'Content-Type': 'application/json',
            'X-Forwarded-Proto': 'https',
          },
          method: body ? 'POST' : 'GET',
          body: JSON.stringify(body),
        })
        if (res.headers.has('set-cookie')) {
          const header = res.headers.get('set-cookie')
          assert.match(header, /; Secure/)
          cookie = header.split(';')[0]
        }
        return { status: res.status, data: await res.json() }
      }
      async function ok(worker, route, body) {
        const result = await send(worker, route, body)
        assert.equal(result.status, 200, route + ' ' + JSON.stringify(result.data))
        return result.data
      }
      return { name, password, send, ok }
    }
    const a = player(),
      b = player()
    for (const { ok, name, password } of [a, b]) await ok(first, 'register', { name, password })
    assert.equal(
      (await b.send(second, 'register', { name: a.name.toUpperCase(), password: b.password })).status,
      409,
    )
    await a.ok(second, 'friend', { name: b.name.toUpperCase() })
    await b.ok(first, 'friend', { name: a.name })
    const created = await Promise.all([first, second].map((w) => a.send(w, 'create', { friend: b.name })))
    assert.deepEqual(created.map((r) => r.status).sort(), [200, 409])
    const { code } = created.find((r) => r.status === 200).data
    assert.deepEqual((await b.ok(second, 'me')).invites, [{ code, from: a.name }])
    await b.ok(second, 'join', { code })
    const move = { type: 'move', from: 'e2', to: 'e4', version: 0, code }
    const concurrent = await Promise.all([first, second].map((w) => a.send(w, 'act', move)))
    assert.deepEqual(concurrent.map((r) => r.status).sort(), [200, 409])
    await b.ok(first, 'act', { ...move, from: 'd7', to: 'd5', version: 1 })
    const draft = await a.ok(second, 'act', { ...move, from: 'e4', to: 'd5', version: 2 })
    assert.equal(draft.deadline - draft.now, 45000)
    const { offer } = draft.events.at(-1)
    assert.equal(offer.length, 3)
    assert.deepEqual((await b.ok(first, 'game?code=' + code)).events, draft.events)
    await first.close()
    await second.close()

    // Simulate a deployment sleeping through a pick deadline.
    const db = await openDatabase({ databaseUrl })
    try {
      await db.write((sql) => sql.run('UPDATE matches SET deadline=? WHERE code=?', Date.now() - 500, code))
    } finally {
      await db.close()
    }
    const [x, y] = await Promise.all([worker(), worker()])
    const room = await b.ok(x, 'game?code=' + code)
    assert.equal(room.events.length, 4)
    assert.deepEqual(room.events, [...draft.events, { type: 'pick', id: offer[0] }])
    assert.equal(typeof room.deadline, 'number')
    assert.ok(room.deadline > room.now)
    await b.ok(y, 'act', { type: 'resign', version: 4, code })
    await a.ok(x, 'logout', {})
    await a.ok(y, 'login', { name: a.name.toUpperCase(), password: a.password })
    const dashboard = await a.ok(x, 'me')
    assert.deepEqual(dashboard.friends, [b.name])
    assert.equal(dashboard.active, null)
    assert.equal(dashboard.history[0].result, 'White wins by resignation')
    assert.equal(typeof dashboard.history[0].ended, 'number')

    await a.ok(x, 'avatar', { avatar: 11 })
    assert.deepEqual((await b.ok(y, 'me')).avatars, { [a.name]: 11, [b.name]: 0 })
    const searches = await Promise.all([a.ok(x, 'queue', {}), b.ok(y, 'queue', {})])
    const paired = searches.filter(result => result.code)
    assert.equal(paired.length, 1)
    assert.deepEqual(await a.ok(y, 'queue', {}), paired[0])
    assert.deepEqual(await b.ok(x, 'unqueue', {}), paired[0])
    const game = await a.ok(y, 'game?code=' + paired[0].code + '&version=0')
    assert.deepEqual(game.avatars, { [a.name]: 11, [b.name]: 0 })
    assert.deepEqual(new Set([game.w, game.b]), new Set([a.name, b.name]))
    await b.ok(x, 'act', { ...paired[0], type: 'resign', version: 0 })
  },
)
