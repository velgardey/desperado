import { mkdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, isAbsolute, join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath } from 'node:url'
import pg from 'pg'

// Use the same tables for local and hosted games. SQLite's implicit rowid
// and PostgreSQL's identity column break ties in the history view.
function schema(postgres) {
  const bytes = postgres ? 'BYTEA' : 'BLOB'
  return `
    CREATE TABLE IF NOT EXISTS users (
      name TEXT PRIMARY KEY, salt ${bytes} NOT NULL, hash ${bytes} NOT NULL
    );
    CREATE UNIQUE INDEX IF NOT EXISTS users_name_ci ON users (lower(name));
    CREATE TABLE IF NOT EXISTS avatars (
      name TEXT PRIMARY KEY REFERENCES users(name),
      avatar INTEGER NOT NULL CHECK (avatar BETWEEN 0 AND 11)
    );
    CREATE TABLE IF NOT EXISTS matchmaking (
      name TEXT PRIMARY KEY REFERENCES users(name), expires BIGINT NOT NULL, code TEXT
    );
    CREATE TABLE IF NOT EXISTS sessions (
      digest ${bytes} PRIMARY KEY, "user" TEXT NOT NULL, expires BIGINT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS sessions_expiry ON sessions(expires);
    CREATE TABLE IF NOT EXISTS friends (
      sender TEXT NOT NULL, recipient TEXT NOT NULL, accepted INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (sender, recipient)
    );
    CREATE TABLE IF NOT EXISTS matches (
      ${postgres ? 'rowid BIGINT GENERATED ALWAYS AS IDENTITY,' : ''}
      code TEXT PRIMARY KEY, w TEXT NOT NULL, b TEXT, friend TEXT,
      events TEXT NOT NULL DEFAULT '[]', deadline BIGINT, result TEXT, ended BIGINT
    );
    CREATE INDEX IF NOT EXISTS deadlines ON matches(deadline) WHERE deadline IS NOT NULL;
    CREATE INDEX IF NOT EXISTS by_white ON matches(w, ended);
    CREATE INDEX IF NOT EXISTS by_black ON matches(b, ended);
    CREATE INDEX IF NOT EXISTS invites ON matches(friend) WHERE b IS NULL;
  `
}

function sqlite(path) {
  if (path !== ':memory:') {
    if (!isAbsolute(path)) throw new Error('BLITZ_DB must be an absolute path.')
    if (resolve(path).startsWith(fileURLToPath(new URL('./', import.meta.url)))) {
      throw new Error('Keep BLITZ_DB outside the web project.')
    }
    mkdirSync(dirname(path), { recursive: true, mode: 0o700 })
  }
  const db = new DatabaseSync(path)
  db.exec('PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;')
  db.exec(schema(false))
  const sql = {
    one: (q, ...args) => db.prepare(q).get(...args),
    all: (q, ...args) => db.prepare(q).all(...args),
    run: (q, ...args) => db.prepare(q).run(...args).changes,
    lock: '',
    eventCount: 'json_array_length(events)',
  }
  // Async handlers can yield between statements. Queue all access to this
  // connection so another request cannot see or join a partial transaction.
  let tail = Promise.resolve()
  function enqueue(task) {
    const result = tail.then(task)
    tail = result.catch(() => {})
    return result
  }
  return {
    read: (fn) => enqueue(() => fn(sql)),
    write: (fn) =>
      enqueue(async () => {
        db.exec('BEGIN IMMEDIATE')
        try {
          const result = await fn(sql)
          db.exec('COMMIT')
          return result
        } catch (error) {
          db.exec('ROLLBACK')
          throw error
        }
      }),
    close: () => enqueue(() => db.close()),
  }
}

export function postgresConfig(connectionString) {
  let url
  try {
    url = new URL(connectionString)
  } catch {
    throw new Error('Invalid DATABASE_URL')
  }
  if (!['postgres:', 'postgresql:'].includes(url.protocol) || !url.hostname || !url.pathname.slice(1)) {
    throw new Error('Expected a PostgreSQL URL with a database name')
  }
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
  // Set TLS explicitly. Driver URL defaults for sslmode=require vary by version.
  const tls = !local || ['require', 'verify-ca', 'verify-full'].includes(url.searchParams.get('sslmode'))
  const types = new pg.TypeOverrides()
  // Only millisecond timestamps are read from int8 columns in this database.
  types.setTypeParser(20, Number)
  return {
    host: url.hostname.replace(/^\[|\]$/g, ''),
    port: Number(url.port || 5432),
    user: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
    database: decodeURIComponent(url.pathname.slice(1)),
    ssl: tls ? { rejectUnauthorized: true } : false,
    enableChannelBinding: true,
    types,
    max: 5,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 12000,
    query_timeout: 15000,
  }
}

function pgQueries(client) {
  function query(q, args) {
    let i = 0
    return client.query(
      q.replace(/\?/g, () => '$' + ++i),
      args,
    )
  }
  return {
    one: async (q, ...args) => (await query(q, args)).rows[0],
    all: async (q, ...args) => (await query(q, args)).rows,
    run: async (q, ...args) => (await query(q, args)).rowCount,
    lock: ' FOR UPDATE',
    eventCount: 'json_array_length(events::json)',
  }
}

async function postgres(url) {
  const pool = new pg.Pool(postgresConfig(url))
  pool.on('error', (err) => console.error('Idle PostgreSQL connection lost', err.code))
  async function write(fn, lobby = false) {
    const client = await pool.connect()
    let discard = false
    try {
      await client.query('BEGIN')
      // Transaction-scoped locks also work with Neon's pooled endpoint. Serialize
      // room, matchmaking and friendship changes across overlapping deployments.
      if (lobby) await client.query('SELECT pg_advisory_xact_lock(77215001)')
      const result = await fn(pgQueries(client))
      await client.query('COMMIT')
      return result
    } catch (error) {
      try {
        await client.query('ROLLBACK')
      } catch {
        discard = true
      }
      throw error
    } finally {
      client.release(discard)
    }
  }
  try {
    await write((sql) => sql.run(schema(true)), true)
  } catch (err) {
    await pool.end()
    throw err
  }
  return { read: (fn) => fn(pgQueries(pool)), write, close: () => pool.end() }
}

export function openDatabase(options = {}) {
  if (options.dbPath) return sqlite(options.dbPath)
  const url = options.databaseUrl ?? process.env.DATABASE_URL
  if (url) return postgres(url)
  if (process.env.RENDER === 'true' || process.env.BLITZ_REQUIRE_POSTGRES === 'true') {
    throw new Error('DATABASE_URL is required for this deployment')
  }
  return sqlite(process.env.BLITZ_DB || join(homedir(), '.blitzbreak', 'arena.sqlite'))
}
