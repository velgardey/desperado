import { createHash, randomBytes, randomInt, scrypt, timingSafeEqual } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { homedir } from 'node:os'
import { dirname, extname, isAbsolute, join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { Game, perks } from './engine.js'

const deriveKey = promisify(scrypt)
const sessionSeconds = 30 * 86400
const digest = token => createHash('sha256').update(token).digest()
const same = (a, b) => a && b && a.toLowerCase() === b.toLowerCase()
const validName = name => typeof name === 'string' && /^[A-Za-z0-9_]{3,20}$/.test(name)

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
  const secure = req.socket.encrypted || req.headers['x-forwarded-proto'] === 'https'
  return 'blitz=' + token + '; Path=/api; HttpOnly; SameSite=Strict; Max-Age=' +
    (token ? sessionSeconds : 0) + (secure ? '; Secure' : '')
}

function newCode() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  return Array.from({ length: 12 }, () => alphabet[randomInt(alphabet.length)]).join('')
}

function apply(game, event) {
  switch (event.type) {
    case 'move': return game.move(event.from, event.to, event.promotion)
    case 'pick': return game.pick(event.id)
    case 'expire': return game.expire()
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

function playerEvent(body, game, side) {
  if (body.type === 'resign') return { type: 'resign', side }
  check(side === game.turn, 'Wait for your turn.', 409)
  if (body.type === 'pick') {
    check(typeof body.id === 'string', 'Invalid power.')
    return { type: 'pick', id: body.id }
  }
  const square = s => typeof s === 'string' && /^[a-h][1-8]$/.test(s)
  check(body.type === 'move' && square(body.from) && square(body.to), 'Invalid move.')
  const event = { type: 'move', from: body.from, to: body.to }
  if (body.promotion !== undefined) {
    check(typeof body.promotion === 'string' && /^[qrbn]$/.test(body.promotion), 'Invalid promotion.')
    event.promotion = body.promotion
  }
  return event
}

export function createApi({ dbPath = process.env.BLITZ_DB || join(homedir(), '.blitzbreak', 'arena.sqlite') } = {}) {
  if (dbPath !== ':memory:') {
    if (!isAbsolute(dbPath)) throw new Error('BLITZ_DB must be an absolute path.')
    if (resolve(dbPath).startsWith(fileURLToPath(new URL('./', import.meta.url)))) {
      throw new Error('Keep BLITZ_DB outside the web project.')
    }
    mkdirSync(dirname(dbPath), { recursive: true, mode: 0o700 })
  }
  const db = new DatabaseSync(dbPath)
  db.exec(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS users (
      name TEXT PRIMARY KEY COLLATE NOCASE, salt BLOB NOT NULL, hash BLOB NOT NULL
    );
    CREATE TABLE IF NOT EXISTS sessions (
      digest BLOB PRIMARY KEY, user TEXT NOT NULL, expires INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS friends (
      sender TEXT, recipient TEXT, accepted INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (sender, recipient)
    );
    CREATE TABLE IF NOT EXISTS matches (
      code TEXT PRIMARY KEY, w TEXT NOT NULL, b TEXT, friend TEXT,
      events TEXT NOT NULL DEFAULT '[]', deadline INTEGER, result TEXT, ended INTEGER
    );
    CREATE INDEX IF NOT EXISTS deadlines ON matches(deadline) WHERE deadline IS NOT NULL;
    CREATE INDEX IF NOT EXISTS by_white ON matches(w, ended);
    CREATE INDEX IF NOT EXISTS by_black ON matches(b, ended);
  `)
  const sql = query => db.prepare(query)
  const attempts = new Map()
  async function authenticate(req, res, path, { name, password }) {
    check(validName(name), 'Use 3–20 letters, digits or underscores.')
    check(typeof password === 'string' && password.length >= 8 && password.length <= 128,
      'Use a password with 8–128 characters.')
    const now = Date.now()
    for (const [key, limit] of attempts) if (limit.reset <= now) attempts.delete(key)
    const ip = req.socket.remoteAddress
    const limit = attempts.get(ip) || { reset: now + 60000, count: 0 }
    attempts.set(ip, limit)
    check(++limit.count <= 30, 'Too many attempts. Try again in a minute.', 429)
    const register = path === '/register'
    const account = register ? null : sql('SELECT * FROM users WHERE name = ?').get(name)
    const salt = account?.salt || randomBytes(16)
    const hash = await deriveKey(password, salt, 64, { N: 32768, maxmem: 64 * 1024 * 1024 })
    if (register) {
      check(sql('INSERT OR IGNORE INTO users VALUES (?, ?, ?)').run(name, salt, hash).changes,
        'That name is taken.', 409)
    } else {
      check(account && timingSafeEqual(hash, account.hash), 'Incorrect name or password.', 401)
    }
    const user = account?.name || name
    const token = randomBytes(32).toString('base64url')
    sql('DELETE FROM sessions WHERE expires <= ?').run(now)
    sql('INSERT INTO sessions VALUES (?, ?, ?)').run(digest(token), user, now + sessionSeconds * 1000)
    res.setHeader('Set-Cookie', cookie(req, token))
    return { user }
  }

  const active = user => sql('SELECT code FROM matches WHERE ended IS NULL AND (w = ? OR b = ?)').get(user, user)
  function dashboard(user) {
    const data = { user, friends: [], incoming: [], outgoing: [], invites: [], active: null, history: [] }
    if (!user) return data
    for (const { sender, recipient, accepted } of sql(
      'SELECT * FROM friends WHERE sender = ? OR recipient = ?').all(user, user)) {
      const outgoing = sender === user
      const list = accepted ? data.friends : outgoing ? data.outgoing : data.incoming
      list.push(outgoing ? recipient : sender)
    }
    data.active = active(user)?.code || null
    data.invites = sql('SELECT code, w AS "from" FROM matches WHERE friend = ? AND b IS NULL').all(user)
    data.history = sql(`SELECT code, w, b, result, ended, events FROM matches
      WHERE ended IS NOT NULL AND (w = ? OR b = ?) ORDER BY ended DESC, rowid DESC LIMIT 30`)
      .all(user, user).map(row => ({ ...row, events: JSON.parse(row.events) }))
    return data
  }

  const friendship = (a, b) => sql(`SELECT * FROM friends WHERE
    (sender = ? AND recipient = ?) OR (sender = ? AND recipient = ?)`).get(a, b, b, a)
  function findUser(name, user) {
    check(validName(name), 'Enter a valid username.')
    check(!same(name, user), 'Choose another player.')
    const other = sql('SELECT name FROM users WHERE name = ?').get(name)
    check(other, 'Player not found.', 404)
    return other.name
  }

  // An action and its next deadline are committed together. Only the server
  // generates expirations. Replaying the log also restores repetition counts.
  function advance(match, game, event, at) {
    const applied = apply(game, event)
    check(applied || event.type === 'expire', 'Illegal action.', 409)
    match.events.push(event)
    match.result = game.result
    match.deadline = game.result ? null : at + (game.pending ? 45 : game.seconds) * 1000
    match.ended = game.result ? at : null
  }
  function save(match) {
    sql('UPDATE matches SET events = ?, deadline = ?, result = ?, ended = ? WHERE code = ?')
      .run(JSON.stringify(match.events), match.deadline, match.result, match.ended, match.code)
  }
  let timer, nextDeadline
  function schedule() {
    clearTimeout(timer)
    nextDeadline = sql('SELECT MIN(deadline) AS next FROM matches').get().next
    if (nextDeadline !== null) {
      timer = setTimeout(settle, Math.max(1, nextDeadline - Date.now())).unref()
    }
  }
  function settle() {
    const now = Date.now()
    for (const match of sql('SELECT * FROM matches WHERE deadline <= ?').all(now)) {
      match.events = JSON.parse(match.events)
      const game = replay(match.events)
      // Catch up after a restart from the saved deadlines, never from reconnect time.
      while (match.deadline !== null && match.deadline <= now) {
        const event = game.pending
          ? { type: 'pick', id: perks.find(p => !game.canPick || game.canPick(p.id)).id }
          : { type: 'expire' }
        advance(match, game, event, match.deadline)
      }
      save(match)
    }
    schedule()
  }
  settle()

  function route(path, user, body) {
    const now = Date.now()
    if (nextDeadline !== null && nextDeadline <= now) settle()
    if (path === '/me') return dashboard(user)
    check(user, 'Sign in to play.', 401)
    if (path === '/friend' || path === '/remove') {
      const other = findUser(body.name, user)
      const row = friendship(user, other)
      if (path === '/remove') {
        if (row) sql('DELETE FROM friends WHERE sender = ? AND recipient = ?').run(row.sender, row.recipient)
        sql('DELETE FROM matches WHERE b IS NULL AND ((w = ? AND friend = ?) OR (w = ? AND friend = ?))')
          .run(user, other, other, user)
      } else if (!row) {
        sql('INSERT INTO friends (sender, recipient) VALUES (?, ?)').run(user, other)
      } else if (row.recipient === user) {
        sql('UPDATE friends SET accepted = 1 WHERE sender = ? AND recipient = ?').run(other, user)
      }
      return { ok: true }
    }
    if (path === '/create') {
      check(!active(user), 'Finish your current game first.', 409)
      let friend = null
      if (body.friend !== undefined) {
        friend = findUser(body.friend, user)
        check(friendship(user, friend)?.accepted, 'Choose an accepted friend.', 403)
      }
      const code = newCode()
      sql('INSERT INTO matches (code, w, friend) VALUES (?, ?, ?)').run(code, user, friend)
      return { code }
    }
    const code = typeof body.code === 'string' && body.code.trim().toUpperCase()
    check(code && /^[A-Z0-9]{12}$/.test(code), 'Check the room code.')
    const match = sql('SELECT * FROM matches WHERE code = ?').get(code)
    check(match, 'Room not found.', 404)
    if (path === '/join') {
      check(!match.friend || match.friend === user, 'This invitation is private.', 403)
      check(!match.b, 'This room is full.', 409)
      check(!active(user), 'Finish your current game first.', 409)
      sql('UPDATE matches SET b = ?, deadline = ? WHERE code = ?').run(user, now + new Game().seconds * 1000, code)
      schedule()
      return { code }
    }
    if (path === '/cancel') {
      check(!match.b && (match.w === user || match.friend === user), 'Cannot cancel this room.', 403)
      sql('DELETE FROM matches WHERE code = ?').run(code)
      return { ok: true }
    }
    check(match.w === user || match.b === user, 'Only players can view this game.', 403)
    match.events = JSON.parse(match.events)
    if (path === '/act') {
      check(match.b && !match.result, 'This game is not active.', 409)
      check(body.version === match.events.length, 'Game changed. Refresh and try again.', 409)
      const game = replay(match.events)
      advance(match, game, playerEvent(body, game, match.w === user ? 'w' : 'b'), now)
      save(match)
      schedule()
    }
    return { code, w: match.w, b: match.b, events: match.events, deadline: match.deadline,
      now, result: match.result, friend: match.friend }
  }

  async function api(req, res) {
    res.setHeader('Content-Type', 'application/json; charset=utf-8')
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    try {
      const url = new URL(req.url, 'http://localhost')
      const path = url.pathname.slice(4)
      const get = path === '/me' || path === '/game'
      check(get || ['/register', '/login', '/logout', '/friend', '/remove', '/create', '/join', '/cancel', '/act'].includes(path),
        'Route not found.', 404)
      check(req.method === (get ? 'GET' : 'POST'), 'Wrong method.', 405)
      check(!req.headers['sec-fetch-site'] || ['same-origin', 'none'].includes(req.headers['sec-fetch-site']),
        'Cross-origin request rejected.', 403)
      const body = get ? { code: url.searchParams.get('code') } : await readBody(req)
      const session = /(?:^|;\s*)blitz=([\w-]{43})(?:;|$)/.exec(req.headers.cookie)?.[1]
      const key = digest(session || '')
      const user = sql('SELECT user FROM sessions WHERE digest = ? AND expires > ?').get(key, Date.now())?.user || null
      let data
      if (path === '/register' || path === '/login') {
        data = await authenticate(req, res, path, body)
      } else if (path === '/logout') {
        sql('DELETE FROM sessions WHERE digest = ?').run(key)
        res.setHeader('Set-Cookie', cookie(req, ''))
        data = { ok: true }
      } else {
        data = route(path, user, body)
      }
      res.end(JSON.stringify(data))
    } catch (error) {
      const known = error instanceof ApiError
      if (!known) console.error(error)
      res.statusCode = known ? error.status : 500
      res.end(JSON.stringify({ error: known ? error.message : 'Server error.' }))
    }
  }
  api.close = () => {
    clearTimeout(timer)
    db.close()
  }
  return api
}

const dist = fileURLToPath(new URL('./dist/', import.meta.url))
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css',
  '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.woff': 'font/woff', '.png': 'image/png', '.webp': 'image/webp',
  '.ico': 'image/x-icon' }

async function serve(req, res) {
  try {
    const path = decodeURIComponent(new URL(req.url, 'http://localhost').pathname)
    const file = resolve(dist, '.' + (path === '/' ? '/index.html' : path))
    if (file.startsWith(dist) && ['GET', 'HEAD'].includes(req.method)) {
      const content = await readFile(file)
      res.setHeader('Content-Type', types[extname(file)] || 'application/octet-stream')
      return res.end(content)
    }
  } catch { /* Missing or malformed path. */ }
  res.writeHead(404).end('Not found')
}

export const isApiRequest = req => /^\/api(?:[/?]|$)/.test(req.url)

if (import.meta.main) {
  const api = createApi()
  const server = createServer((req, res) => isApiRequest(req) ? api(req, res) : serve(req, res))
  server.on('close', api.close)
  server.listen(Number(process.env.PORT || 3000), () => console.log('Blitzbreak listening on port', server.address().port))
}
