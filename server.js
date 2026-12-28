import { createHash, randomBytes, randomInt, scrypt, timingSafeEqual } from 'node:crypto'
import { openDatabase } from './database.js'
import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { extname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { Game } from './engine.js'
import { legacyOffer, rollOffer, pickSeconds } from './draft.js'

const deriveKey = promisify(scrypt)
const sessionSeconds = 30 * 86400
const queueLifetime = 12000
const digest = (token) => createHash('sha256').update(token).digest()
const same = (a, b) => a && b && a.toLowerCase() === b.toLowerCase()
const validName = (name) => typeof name === 'string' && /^[A-Za-z0-9_]{3,20}$/.test(name)

class ApiError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

function check(condition, message, status = 400) {
  if (!condition) throw new ApiError(status, message)
}

async function readBody(req) {
  check(req.headers['x-blitz'] === '1', 'Missing request header.', 403)
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    check(size <= 4096, 'Request too large.', 413)
    chunks.push(chunk)
  }
  let body
  try {
    body = JSON.parse(Buffer.concat(chunks).toString())
  } catch {
    throw new ApiError(400, 'Invalid JSON.')
  }
  check(body && typeof body === 'object' && !Array.isArray(body), 'Invalid request.')
  return body
}

function cookie(req, token) {
  const secure =
    process.env.RENDER === 'true' || req.socket.encrypted || req.headers['x-forwarded-proto'] === 'https'
  return (
    'blitz=' +
    token +
    '; Path=/api; HttpOnly; SameSite=Strict; Max-Age=' +
    (token ? sessionSeconds : 0) +
    (secure ? '; Secure' : '')
  )
}

function newCode() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  return Array.from({ length: 12 }, () => alphabet[randomInt(alphabet.length)]).join('')
}

function apply(game, event) {
  switch (event.type) {
    case 'move':
      return game.move(event.from, event.to, event.promotion)
    case 'pick':
      return game.pick(event.id)
    case 'expire':
      return game.expire()
    case 'resign':
      game.result = (event.side === 'w' ? 'Black' : 'White') + ' wins by resignation'
      return true
  }
}

function replay(events) {
  const game = new Game()
  for (const event of events) apply(game, event)
  return game
}

function pendingOffer(match, game) {
  return match.events.at(-1).offer ?? legacyOffer(game)
}

function playerEvent(body, game, side) {
  if (body.type === 'resign') return { type: 'resign', side }
  check(side === game.turn, 'Wait for your turn.', 409)
  if (body.type === 'pick') {
    check(typeof body.id === 'string', 'Invalid power.')
    return { type: 'pick', id: body.id }
  }
  const square = (s) => typeof s === 'string' && /^[a-h][1-8]$/.test(s)
  check(body.type === 'move' && square(body.from) && square(body.to), 'Invalid move.')
  const event = { type: 'move', from: body.from, to: body.to }
  if (body.promotion !== undefined) {
    check(typeof body.promotion === 'string' && /^[qrbn]$/.test(body.promotion), 'Invalid promotion.')
    event.promotion = body.promotion
  }
  return event
}

export async function createApi(options = {}) {
  const db = await openDatabase(options)
  const attempts = new Map()
  async function authenticate(req, res, path, { name, password }) {
    check(validName(name), 'Use 3–20 letters, digits or underscores.')
    check(
      typeof password === 'string' && password.length >= 8 && password.length <= 128,
      'Use a password with 8–128 characters.',
    )
    const now = Date.now()
    for (const [key, limit] of attempts) if (limit.reset <= now) attempts.delete(key)
    // Only trust the proxy's last hop on Render.
    const forwarded = req.headers['x-forwarded-for']?.split(',').at(-1).trim()
    const ip = (process.env.RENDER === 'true' && forwarded) || req.socket.remoteAddress
    const limit = attempts.get(ip) || { reset: now + 60000, count: 0 }
    attempts.set(ip, limit)
    check(++limit.count <= 30, 'Too many attempts. Try again in a minute.', 429)
    const register = path === '/register'
    const account = register
      ? null
      : await db.read((sql) => sql.one('SELECT * FROM users WHERE lower(name) = lower(?)', name))
    const salt = account?.salt || randomBytes(16)
    const hash = await deriveKey(password, salt, 64, { N: 32768, maxmem: 64 * 1024 * 1024 })
    if (!register) {
      check(account && timingSafeEqual(hash, account.hash), 'Incorrect name or password.', 401)
    }
    const user = account?.name || name
    const token = randomBytes(32).toString('base64url')
    await db.write(async (sql) => {
      if (register) {
        check(
          await sql.run(
            'INSERT INTO users (name, salt, hash) VALUES (?, ?, ?) ON CONFLICT DO NOTHING',
            name,
            salt,
            hash,
          ),
          'That name is taken.',
          409,
        )
      }
      await sql.run('DELETE FROM sessions WHERE expires <= ?', now)
      await sql.run(
        'INSERT INTO sessions (digest, "user", expires) VALUES (?, ?, ?)',
        digest(token),
        user,
        now + sessionSeconds * 1000,
      )
    })
    res.setHeader('Set-Cookie', cookie(req, token))
    return { user }
  }

  const active = (sql, user) =>
    sql.one('SELECT code, b FROM matches WHERE ended IS NULL AND (w = ? OR b = ?)', user, user)

  // Lobby writes run under the same transaction lock as room creation and
  // joining. A cancel racing a pairing must return the game if pairing won.
  async function matchmaking(sql, { user, expires }, cancel) {
    const now = Date.now()
    await sql.run('DELETE FROM matchmaking WHERE expires <= ?', now)
    // Deliver the pairing once, even if the opponent already resigned before
    // the waiting player's next poll. Further retries use the active room.
    const queued = await sql.one('DELETE FROM matchmaking WHERE name = ? RETURNING code', user)
    if (queued?.code) return queued
    const room = await active(sql, user)
    if (room?.b) return { code: room.code }
    if (cancel) return { code: null }
    check(!room, 'Finish your current game first.', 409)
    const other = await sql.one(
      `SELECT name FROM matchmaking q WHERE q.code IS NULL AND NOT EXISTS (
         SELECT 1 FROM matches WHERE ended IS NULL AND (w = q.name OR b = q.name)
       ) ORDER BY expires LIMIT 1`,
    )
    if (!other) {
      const until = Math.min(expires, now + queueLifetime)
      await sql.run('INSERT INTO matchmaking (name, expires) VALUES (?, ?)', user, until)
      return { code: null }
    }
    const [w, b] = randomInt(2) ? [user, other.name] : [other.name, user]
    const code = newCode()
    const deadline = now + new Game().seconds * 1000
    await sql.run(
      'UPDATE matchmaking SET code = ?, expires = ? WHERE name = ?',
      code,
      now + queueLifetime,
      other.name,
    )
    await sql.run('INSERT INTO matches (code, w, b, deadline) VALUES (?, ?, ?, ?)', code, w, b, deadline)
    return { code, deadline }
  }

  // Avoid sending up to 30 full replays on every lobby poll.
  async function recentGames(sql, user, known) {
    const recent = 'FROM matches WHERE ended IS NOT NULL AND (w = ? OR b = ?) ORDER BY ended DESC, rowid DESC'
    if (
      known &&
      known.startsWith(user + ':') &&
      (await sql.one('SELECT code ' + recent + ' LIMIT 1', user, user))?.code === known.slice(user.length + 1)
    )
      return null
    return sql.all('SELECT code, w, b, result, ended, events ' + recent + ' LIMIT 30', user, user)
  }
  async function dashboard(sql, user, known) {
    const data = { user, friends: [], incoming: [], outgoing: [], invites: [], active: null, history: [] }
    if (!user) return data
    const [friends, room, invites, history] = await Promise.all([
      sql.all('SELECT * FROM friends WHERE sender = ? OR recipient = ?', user, user),
      active(sql, user),
      sql.all('SELECT code, w AS "from" FROM matches WHERE friend = ? AND b IS NULL', user),
      recentGames(sql, user, known),
    ])
    for (const { sender, recipient, accepted } of friends) {
      const outgoing = sender === user
      const list = accepted ? data.friends : outgoing ? data.outgoing : data.incoming
      list.push(outgoing ? recipient : sender)
    }
    data.active = room?.code || null
    data.invites = invites
    const names = [user, ...data.friends, ...data.incoming, ...data.outgoing, ...invites.map((i) => i.from)]
    const avatars = await sql.all(
      `SELECT name, COALESCE(avatar, 0) AS avatar FROM users LEFT JOIN avatars USING (name)
       WHERE name IN (${names.map(() => '?').join(',')})`,
      ...names,
    )
    data.avatars = Object.fromEntries(avatars.map(({ name, avatar }) => [name, avatar]))
    data.history = history && history.map((row) => ({ ...row, events: JSON.parse(row.events) }))
    return data
  }

  const friendship = (sql, a, b) =>
    sql.one(
      `SELECT * FROM friends WHERE
    (sender = ? AND recipient = ?) OR (sender = ? AND recipient = ?)`,
      a,
      b,
      b,
      a,
    )
  async function findUser(sql, name, user) {
    check(validName(name), 'Enter a valid username.')
    check(!same(name, user), 'Choose another player.')
    const other = await sql.one('SELECT name FROM users WHERE lower(name) = lower(?)', name)
    check(other, 'Player not found.', 404)
    return other.name
  }

  // An action and its next deadline are committed together. Only the server
  // generates expirations. Replaying the log also restores repetition counts.
  function advance(match, game, event, at) {
    if (event.type === 'pick') {
      check(game.pending && pendingOffer(match, game).includes(event.id), 'Choose an offered upgrade.', 409)
    }
    const applied = apply(game, event)
    check(applied || event.type === 'expire', 'Illegal action.', 409)
    if (event.type === 'move' && game.pending) event.offer = rollOffer(game, options.random)
    match.events.push(event)
    match.result = game.result
    match.deadline = game.result ? null : at + (game.pending ? pickSeconds : game.seconds) * 1000
    match.ended = game.result ? at : null
  }
  function save(sql, match) {
    return sql.run(
      'UPDATE matches SET events = ?, deadline = ?, result = ?, ended = ? WHERE code = ?',
      JSON.stringify(match.events),
      match.deadline,
      match.result,
      match.ended,
      match.code,
    )
  }

  // Absolute deadlines survive Render restarts. Row locks let an old worker
  // finish alongside a new worker without applying the same timeout twice.
  function catchUp(match, now) {
    if (match.deadline === null || match.deadline > now) return false
    const game = replay(match.events)
    while (match.deadline !== null && match.deadline <= now) {
      const event = game.pending
        ? { type: 'pick', id: pendingOffer(match, game)[0] }
        : { type: 'expire' }
      advance(match, game, event, match.deadline)
    }
    return true
  }
  let timer,
    nextDeadline,
    settling,
    closed = false
  function arm(at) {
    if (closed || at == null || nextDeadline <= at) return
    clearTimeout(timer)
    nextDeadline = at
    timer = setTimeout(
      () =>
        settle().catch((err) => {
          console.error('Clock update failed', err.code)
        }),
      Math.max(1, at - Date.now()),
    ).unref()
  }
  function settle() {
    if (settling) return settling
    clearTimeout(timer)
    nextDeadline = undefined
    settling = db
      .write(async (sql) => {
        const now = Date.now()
        const due = await sql.all('SELECT * FROM matches WHERE deadline <= ? ORDER BY code' + sql.lock, now)
        for (const match of due) {
          match.events = JSON.parse(match.events)
          if (catchUp(match, now)) await save(sql, match)
        }
        return (await sql.one('SELECT MIN(deadline) AS next FROM matches')).next
      })
      .then(arm)
      .catch((err) => {
        arm(Date.now() + 2000)
        throw err
      })
      .finally(() => {
        settling = null
      })
    return settling
  }
  try {
    await settle()
  } catch (err) {
    await db.close()
    throw err
  }

  async function route(sql, path, session, body) {
    const user = session?.user || null
    if (path === '/me') return dashboard(sql, user, body.latest)
    check(user, 'Sign in to play.', 401)
    if (body.expectedUser !== undefined)
      check(body.expectedUser === user, 'Your account changed. Refresh and try again.', 409)
    if (path === '/avatar') {
      const { avatar } = body
      check(Number.isInteger(avatar) && avatar >= 0 && avatar <= 11, 'Choose a valid profile picture.')
      await sql.run(
        `INSERT INTO avatars (name, avatar) VALUES (?, ?)
         ON CONFLICT (name) DO UPDATE SET avatar = excluded.avatar`,
        user,
        avatar,
      )
      return { avatar }
    }
    if (path === '/queue' || path === '/unqueue') return matchmaking(sql, session, path === '/unqueue')
    if (path === '/friend' || path === '/remove') {
      const other = await findUser(sql, body.name, user)
      const row = await friendship(sql, user, other)
      if (path === '/remove') {
        if (row)
          await sql.run('DELETE FROM friends WHERE sender = ? AND recipient = ?', row.sender, row.recipient)
        await sql.run(
          'DELETE FROM matches WHERE b IS NULL AND ((w = ? AND friend = ?) OR (w = ? AND friend = ?))',
          user,
          other,
          other,
          user,
        )
      } else if (!row) {
        await sql.run('INSERT INTO friends (sender, recipient) VALUES (?, ?)', user, other)
      } else if (row.recipient === user) {
        await sql.run('UPDATE friends SET accepted = 1 WHERE sender = ? AND recipient = ?', other, user)
      }
      return { ok: true }
    }
    if (path === '/create') {
      check(!(await active(sql, user)), 'Finish your current game first.', 409)
      let friend = null
      if (body.friend !== undefined) {
        friend = await findUser(sql, body.friend, user)
        check((await friendship(sql, user, friend))?.accepted, 'Choose an accepted friend.', 403)
      }
      const code = newCode()
      await sql.run('DELETE FROM matchmaking WHERE name = ?', user)
      await sql.run('INSERT INTO matches (code, w, friend) VALUES (?, ?, ?)', code, user, friend)
      return { code }
    }
    const code = typeof body.code === 'string' && body.code.trim().toUpperCase()
    check(code && /^[A-Z0-9]{12}$/.test(code), 'Check the room code.')
    // Match logs are append-only. Polls with the current version only need
    // the players, result and clock. Mutations always load and lock the log.
    const poll = path === '/game' && /^\d{1,8}$/.test(body.version)
    const events = poll ? `CASE WHEN ${sql.eventCount} = ? THEN NULL ELSE events END` : 'events'
    const match = await sql.one(
      `SELECT code,w,b,friend,deadline,result,${events} AS events,
         (SELECT avatar FROM avatars WHERE name = w) AS white_avatar,
         (SELECT avatar FROM avatars WHERE name = b) AS black_avatar
       FROM matches WHERE code = ?${path === '/game' ? '' : sql.lock}`,
      ...(poll ? [Number(body.version), code] : [code]),
    )
    const now = Date.now()
    check(match, 'Room not found.', 404)
    if (path === '/join') {
      check(!match.friend || match.friend === user, 'This invitation is private.', 403)
      check(!match.b, 'This room is full.', 409)
      check(!(await active(sql, user)), 'Finish your current game first.', 409)
      const deadline = now + new Game().seconds * 1000
      await sql.run('DELETE FROM matchmaking WHERE name = ?', user)
      await sql.run('UPDATE matches SET b = ?, deadline = ? WHERE code = ?', user, deadline, code)
      return { code, deadline }
    }
    if (path === '/cancel') {
      check(!match.b && (match.w === user || match.friend === user), 'Cannot cancel this room.', 403)
      await sql.run('DELETE FROM matches WHERE code = ?', code)
      return { ok: true }
    }
    check(match.w === user || match.b === user, 'Only players can view this game.', 403)
    if (match.events !== null) match.events = JSON.parse(match.events)
    if (match.deadline !== null && match.deadline <= now) {
      // Even if this worker missed a timer, never accept a move after zero.
      if (path === '/game') return { overdue: true }
      if (catchUp(match, now)) await save(sql, match)
      return { expired: true, deadline: match.deadline }
    }
    if (path === '/act') {
      check(match.b && !match.result, 'This game is not active.', 409)
      check(body.version === match.events.length, 'Game changed. Refresh and try again.', 409)
      const game = replay(match.events)
      advance(match, game, playerEvent(body, game, match.w === user ? 'w' : 'b'), now)
      await save(sql, match)
    }
    return {
      code,
      w: match.w,
      b: match.b,
      avatars: match.b
        ? { [match.w]: match.white_avatar ?? 0, [match.b]: match.black_avatar ?? 0 }
        : undefined,
      events: match.events,
      deadline: match.deadline,
      now,
      result: match.result,
      friend: match.friend,
    }
  }

  async function api(req, res) {
    res.setHeader('Content-Type', 'application/json; charset=utf-8')
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    try {
      const url = new URL(req.url, 'http://localhost')
      const path = url.pathname.slice(4)
      const get = path === '/me' || path === '/game'
      check(
        get ||
          [
            '/register',
            '/login',
            '/logout',
            '/avatar',
            '/queue',
            '/unqueue',
            '/friend',
            '/remove',
            '/create',
            '/join',
            '/cancel',
            '/act',
          ].includes(path),
        'Route not found.',
        404,
      )
      check(req.method === (get ? 'GET' : 'POST'), 'Wrong method.', 405)
      check(
        !req.headers['sec-fetch-site'] || ['same-origin', 'none'].includes(req.headers['sec-fetch-site']),
        'Cross-origin request rejected.',
        403,
      )
      const body = get
        ? {
            code: url.searchParams.get('code'),
            version: url.searchParams.get('version'),
            latest: url.searchParams.get('latest'),
          }
        : await readBody(req)
      const session = /(?:^|;\s*)blitz=([\w-]{43})(?:;|$)/.exec(req.headers.cookie)?.[1]
      if (!session && !['/me', '/register', '/login', '/logout'].includes(path))
        throw new ApiError(401, 'Sign in to play.')
      const key = digest(session || '')
      let data
      if (path === '/register' || path === '/login') {
        data = await authenticate(req, res, path, body)
      } else if (path === '/logout') {
        await db.write(async (sql) => {
          await sql.run(
            'DELETE FROM matchmaking WHERE name = (SELECT "user" FROM sessions WHERE digest = ? AND expires > ?)',
            key,
            Date.now(),
          )
          await sql.run('DELETE FROM sessions WHERE digest = ?', key)
        }, true)
        res.setHeader('Set-Cookie', cookie(req, ''))
        data = { ok: true }
      } else {
        if (settling) await settling
        if (nextDeadline <= Date.now()) await settle()
        const run = async (sql) => {
          const row =
            session &&
            (await sql.one('SELECT "user", expires FROM sessions WHERE digest = ? AND expires > ?', key, Date.now()))
          return route(sql, path, row, body)
        }
        data = get ? await db.read(run) : await db.write(run, path !== '/act')
        if (data.overdue) {
          await settle()
          data = await db.read(run)
        }
        arm(data.deadline)
        check(!data.expired, 'Time expired. Refresh the board.', 409)
        if (path === '/join' || path === '/queue') data = { code: data.code }
      }
      res.end(JSON.stringify(data))
    } catch (error) {
      const known = error instanceof ApiError
      if (!known) console.error('Request failed', error.code || 'internal')
      res.statusCode = known ? error.status : 500
      res.end(JSON.stringify({ error: known ? error.message : 'Server error.' }))
    }
  }
  api.close = async () => {
    closed = true
    clearTimeout(timer)
    await settling?.catch(() => {})
    await db.close()
  }
  return api
}

const dist = fileURLToPath(new URL('./dist/', import.meta.url))
const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
}

async function serve(req, res) {
  try {
    const path = decodeURIComponent(new URL(req.url, 'http://localhost').pathname)
    const file = resolve(dist, '.' + (path === '/' ? '/index.html' : path))
    if (file.startsWith(dist) && ['GET', 'HEAD'].includes(req.method)) {
      const content = await readFile(file)
      if (path.startsWith('/assets/')) res.setHeader('Cache-Control', 'public, max-age=31536000, immutable')
      else if (path === '/') res.setHeader('Cache-Control', 'no-cache')
      res.setHeader('Content-Type', types[extname(file)] || 'application/octet-stream')
      return res.end(content)
    }
  } catch {
    /* Missing or malformed path. */
  }
  res.writeHead(404).end('Not found')
}

export const isApiRequest = (req) => /^\/api(?:[/?]|$)/.test(req.url)

export async function createApp(options) {
  const api = await createApi(options)
  const server = createServer((req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; object-src 'none'",
    )
    // Render checks liveness frequently. Avoid waking an idle Neon compute.
    if (req.url === '/healthz') return res.writeHead(200, { 'Cache-Control': 'no-store' }).end('ok')
    return isApiRequest(req) ? api(req, res) : serve(req, res)
  })
  server.on('close', api.close)
  return server
}

if (import.meta.main) {
  const server = await createApp().catch((error) => {
    // Never print a connection URL, authentication details or query parameters.
    console.error(
      'Database initialization failed. Check DATABASE_URL and schema permissions.',
      error.code || '',
    )
    process.exit(1)
  })
  const shutdown = () => server.close()
  process.once('SIGTERM', shutdown)
  process.once('SIGINT', shutdown)
  server.listen(Number(process.env.PORT || 3000), '0.0.0.0', () =>
    console.log('Blitzbreak listening on port', server.address().port),
  )
}
