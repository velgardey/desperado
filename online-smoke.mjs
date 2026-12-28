import { chromium } from 'playwright'
import { existsSync } from 'node:fs'
import { once } from 'node:events'
import { randomUUID } from 'node:crypto'
import { createApp } from './server.js'
import assert from 'node:assert/strict'

const databaseUrl = process.env.TEST_DATABASE_URL
if (databaseUrl) assert.notEqual(databaseUrl, process.env.DATABASE_URL)
const suffix = randomUUID().slice(0, 6)
const server = await createApp(databaseUrl ? { databaseUrl } : { dbPath: ':memory:' })
server.listen(0, '127.0.0.1')
await once(server, 'listening')
const base = 'http://127.0.0.1:' + server.address().port
assert.equal((await fetch(base + '/healthz')).status, 200)
const browser = await chromium.launch({
  executablePath: existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined,
})
const errors = []
async function player(name) {
  const page = await browser.newPage({
    viewport: { width: 375, height: 812 },
    hasTouch: true,
    isMobile: true,
  })
  page.setDefaultTimeout(9500)
  page.on('pageerror', (err) => errors.push(err))
  const el = (s) => page.locator(s)
  const tap = (s) => el(s).tap()
  const action = (id) => tap('[data-action="' + id + '"]')
  const move = async (from, to) => {
    await page.getByText('Your turn', { exact: true }).waitFor()
    for (const square of [from, to]) await tap('[data-square="' + square + '"]')
  }
  await page.goto(base)
  async function login(register) {
    await tap('#account')
    if (register) await tap('#panel .switch')
    await el('[name="name"]').fill(name)
    await el('[name="password"]').fill('demo-test-only')
    await tap('form .cta')
    await el('#panel').waitFor({ state: 'hidden' })
    assert.equal(await el('#account').textContent(), name)
  }
  await login(true)
  return { page, el, tap, action, move, login }
}
try {
  const [a, b] = await Promise.all([player('Nova' + suffix), player('Celeste' + suffix)])
  await a.tap('#account')
  assert.equal(await a.el('.avatar-grid button').count(), 12)
  await a.tap('[data-action=avatar][data-value="7"]')
  await a.action('save-avatar')
  await a.el('#account [data-portrait="7"]').waitFor()
  await a.page.reload()
  await a.el('#account [data-portrait="7"]').waitFor()
  await a.tap('#tabs [data-action="friends"]')
  await a.action('add')
  await a.el('[name="name"]').fill('Celeste' + suffix)
  await a.tap('form .cta')
  await b.tap('#tabs [data-action="friends"]')
  await b.action('friend')
  await a.action('challenge')
  await b.action('accept')
  await b.el('#w [data-portrait="7"]').waitFor()
  await a.move('e2', 'e4')
  await b.move('d7', 'd5')
  await b.page.evaluate(() => {
    window.captureOrder = []
    const observer = new MutationObserver(() => {
      const phase = document.querySelector('.capture')
        ? 'capture'
        : document.querySelector('.draft[open]')
          ? 'draft'
          : ''
      if (phase && phase !== window.captureOrder.at(-1)) window.captureOrder.push(phase)
      if (phase === 'draft') observer.disconnect()
    })
    observer.observe(document.body, { childList: true, subtree: true })
  })
  await a.move('e4', 'd5')
  async function draftIds() {
    await b.el('.draft .offer').first().waitFor()
    assert.equal(await b.el('.draft .fuse').getAttribute('aria-valuemax'), '45')
    return b.el('.draft .offer').evaluateAll((cards) => cards.map((card) => card.dataset.id))
  }
  const choices = await draftIds()
  assert.deepEqual(await b.page.evaluate(() => window.captureOrder), ['capture', 'draft'])
  assert.equal(new Set(choices).size, 3)
  await b.el('.draft .demo-open').first().tap()
  await b.el('.demo-back').waitFor()
  await b.page.waitForFunction(() => !document.documentElement.dataset.cardTurn)
  const time = await b.el('.draft .fuse').getAttribute('aria-valuenow')
  await b.page.waitForFunction(
    (t) => Number(document.querySelector('.draft .fuse').getAttribute('aria-valuenow')) < Number(t),
    time,
  )
  await b.tap('.demo-back')
  assert.deepEqual(await draftIds(), choices)
  await b.page.reload()
  await b.action('resume')
  assert.deepEqual(await draftIds(), choices)
  await b.el('.draft .offer[data-field="true"]').first().tap()
  await b.move('d8', 'd5')
  await a.el('.draft .offer[data-field="false"]').first().tap()
  await a.move('g1', 'f3')
  await a.page.reload()
  // A late room load must never replace a local match.
  const delayed = Promise.withResolvers()
  const apiGame = /\/api\/game\?code=/
  await a.page.route(
    apiGame,
    async (route) => {
      const response = await route.fetch()
      await delayed.promise
      await route.fulfill({ response })
    },
    { times: 1 },
  )
  await a.action('resume')
  await a.action('local')
  await a.tap('[data-square="a2"]')
  await a.tap('[data-square="a4"]')
  const received = a.page.waitForResponse(apiGame)
  delayed.resolve()
  await received
  await a.page.waitForFunction(() => !document.querySelector('[data-action="resume"]').disabled)
  assert.equal(await a.el('[data-square="a4"]').getAttribute('aria-label'), 'a4 White pawn')
  await a.tap('#home')
  await a.tap('#panel .cta')

  // Simulate a stale time sample. The next poll must correct the clock.
  await a.page.route(
    apiGame,
    async (route) => {
      const response = await route.fetch()
      const data = await response.json()
      await route.fulfill({ json: { ...data, now: data.now - 6000 } })
    },
    { times: 1 },
  )
  await a.action('resume')
  await a.page.getByText('Opponent', { exact: true }).waitFor()
  const sample = await (await a.page.waitForResponse(apiGame)).json()
  const limit = Math.ceil((sample.deadline - sample.now) / 1000)
  await a.page.waitForFunction(
    (max) => Number(document.querySelector('#b .fuse').getAttribute('aria-valuenow')) <= max,
    limit,
    { timeout: 2000 },
  )
  await b.move('e7', 'e6')
  await a.move('f3', 'g5')
  await b.page.getByText('Your turn', { exact: true }).waitFor()
  assert.equal(await b.el('[data-square="g5"]').getAttribute('aria-label'), 'g5 White knight')
  await b.tap('[aria-label="Match menu"]')
  await b.tap('#match button.small:not(.close)')
  await b.tap('#match .primary')
  await a.page.getByText('White wins by resignation').waitFor()
  await a.tap('#match .primary')
  await a.tap('#account')
  await a.action('logout')
  await a.page.getByText('Sign in', { exact: true }).waitFor()
  await a.login(false)
  await a.tap('#tabs [data-action="history"]')
  await a.action('replay')
  await a.page.keyboard.press('ArrowLeft')
  assert.doesNotMatch(await a.el('.status').textContent(), /Black resigned/)
  await a.tap('[aria-label="Next move"]')
  assert.match(await a.el('.status').textContent(), /Black resigned/)
  await a.tap('#home')
  await a.tap('#tabs [data-action="powers"]')
  assert.equal(await a.el('.power').count(), 15)
  await a.el('.search').fill('moonwalk')
  assert.equal(await a.el('.power:visible').count(), 1)
  await a.el('.search').fill('')
  await a.tap('[data-filter="fields"]')
  assert.equal(await a.el('.power:visible').count(), 5)
  await a.tap('[data-filter="all"]')
  for (const btn of await a.el('.power').all()) {
    await btn.tap()
    await a.el('#panel .demo-piece').waitFor()
    await a.page.waitForFunction(() => !document.documentElement.dataset.cardTurn)
    const id = await btn.getAttribute('data-perk')
    assert.equal(await a.el('#panel .demo-piece').count(), 1)
    assert.equal(
      (await a.el('#panel .demo-board .affected').count()) > 0,
      (await btn.getAttribute('data-field')) === 'true',
    )
    if (id === 'moon') {
      assert.match(await a.el('.demo-copy').innerText(), /d6 → d5/)
      await a.tap('[data-level="3"]')
      assert.match(await a.el('.demo-copy').innerText(), /d6 → d3/)
      assert.match(await a.el('.demo-rule').innerText(), /up to 3 squares.*6s/)
      await a.tap('.demo-icon')
      assert.equal(await a.el('#panel .cast').count(), 1)
    }
    await a.tap('#panel button.close')
    await a.el('#panel').waitFor({ state: 'hidden' })
    await a.page.waitForFunction(() => !document.documentElement.dataset.cardTurn)
  }
  // Enter the public queue, leave it, then match two accounts without a room code.
  await a.tap('#tabs [data-action=play]')
  await b.tap('#match .primary')
  await a.action('queue')
  await a.el('#panel .queue').waitFor()
  await a.action('unqueue')
  await a.el('#panel').waitFor({ state: 'hidden' })
  // Simulate a lost response after the server already accepted the search.
  await a.page.route(
    '**/api/queue',
    async (route) => {
      await route.fetch()
      await route.abort()
    },
    { times: 1 },
  )
  const cleanup = a.page.waitForResponse('**/api/unqueue')
  await a.action('queue')
  assert.deepEqual(await (await cleanup).json(), { code: null })
  await a.el('#panel').waitFor({ state: 'hidden' })
  await Promise.all([a.action('queue'), b.action('queue')])
  for (const player of [a, b]) {
    await player.el('.player .portrait[data-portrait="7"]').waitFor()
    assert.equal(await player.el('.cell img').count(), 32)
  }
  const whiteName = await a.el('#w .name').innerText()
  assert.equal(await b.el('#w .name').innerText(), whiteName)
  const [white, black] = whiteName === 'Nova' + suffix ? [a, b] : [b, a]
  await white.move('e2', 'e4')
  await black.page.getByText('Your turn', { exact: true }).waitFor()
  assert.equal(await black.el('[data-square="e4"]').getAttribute('aria-label'), 'e4 White pawn')
  await black.tap('[aria-label="Match menu"]')
  await black.tap('#match button.small:not(.close)')
  await black.tap('#match .primary')
  await white.page.getByText('White wins by resignation').waitFor()
  assert.deepEqual(errors, [])
  console.log(
    'Quick match, cancel, avatars, two accounts, friends, invite, online draft, reconnect, saved choices, resignation, login, replay and all 15 previews passed.',
  )
} catch (error) {
  for (const context of browser.contexts())
    for (const page of context.pages()) {
      console.error((await page.locator('body').innerText()).slice(-450))
    }
  console.error(errors)
  throw error
} finally {
  await browser.close()
  await new Promise((resolve) => server.close(resolve))
}
