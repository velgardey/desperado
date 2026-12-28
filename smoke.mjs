import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { preview } from 'vite'
import { Game, perks } from './engine.js'

process.env.BLITZ_DB = ':memory:'
const server = await preview({ preview: { host: '127.0.0.1', port: 4173 } })
let browser
try {
  const executablePath = existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined
  browser = await chromium.launch({ executablePath })
  const page = await browser.newPage({ hasTouch: true, isMobile: true })
  const errors = []
  page.on('pageerror', (error) => errors.push(error))
  page.setDefaultTimeout(9500)
  await page.clock.install()
  await page.goto(server.resolvedUrls.local[0])
  await page.locator('.mode.local').tap()
  await page.waitForSelector('.cell')
  await page.evaluate(() => document.fonts.ready)
  const $ = (s) => page.locator(s)
  const cell = (s) => $('[data-square="' + s + '"]')
  const moves = async (...list) => {
    for (const s of list) await cell(s).tap()
  }
  for (const [width, height] of [
    [1440, 900],
    [320, 568],
    [844, 390],
    [390, 844],
  ]) {
    await page.setViewportSize({ width, height })
    const bounds = await $('section').boundingBox()
    assert.ok(bounds.x >= 0 && bounds.y + bounds.height <= height, JSON.stringify(bounds))
    assert.equal(await $('.cell img').count(), 32)
  }
  await $('#help').tap()
  await $('button.close').tap()
  await $('#sound').tap()
  await $('#flip').tap()
  assert.equal(await $('.cell').first().getAttribute('data-square'), 'h1')
  await $('#flip').tap()
  await $('#controls .primary').tap()
  await $('#controls .mark').tap()
  await cell('d5').tap()
  await cell('e2').dragTo(cell('e4'))
  assert.equal(await $('.marks rect').count(), 1)
  assert.equal(await $('.marks path').count(), 1)
  assert.equal(await cell('e2').getAttribute('aria-label'), 'e2 White pawn')
  await $('#controls .mark').tap()
  assert.equal(await $('.marks').count(), 0)
  await cell('d5').click({ button: 'right' })
  assert.equal(await $('.marks rect').count(), 1)
  await moves('e2', 'e4', 'd7', 'd5', 'e4')
  assert.equal(await $('.marks').count(), 0)
  assert.equal(await $('.can-capture').getAttribute('data-square'), 'd5')
  await moves('d5')
  await cell('d5').locator('.capture').waitFor()
  assert.equal(await $('#match[open]').count(), 0)
  assert.equal(await $('#controls .primary').isDisabled(), true)
  await $('.draft[open]').waitFor()
  assert.equal(await $('.capture').count(), 0)
  assert.match(await $('#title').innerText(), /Black/)
  assert.equal(await $('.draft .fuse').getAttribute('aria-valuemax'), '45')
  assert.match(await $('.pick-seconds').innerText(), /^4[45]s$/)
  assert.equal(await $('#w .lead').innerText(), '+1')
  const offered = () => $('.draft .offer').evaluateAll((cards) => cards.map((card) => card.dataset.id))
  const choices = await offered()
  assert.equal(choices.length, 3)
  assert.equal(new Set(choices).size, 3)
  for (const id of choices) {
    const trigger = $('.demo-open[data-preview="' + id + '"]')
    const active = await trigger.evaluate((btn) => !!btn.parentElement.querySelector('.adds'))
    await trigger.tap()
    await $('.draft .demo-board').waitFor()
    await page.waitForFunction(() => !document.documentElement.dataset.cardTurn)
    assert.equal(await $('.draft .demo-board span').count(), 64)
    assert.equal(await $('.draft .live-example').count(), Number(active))
    if (active) assert.equal(await $('.draft .demo-board span img').count(), 30)
    assert.equal(await $('.draft .offer:visible').count(), 0)
    assert.equal(await $('.demo-board .rank').first().innerText(), '1')
    await $('.demo-replay').tap()
    assert.equal(await $('.demo-piece').evaluate((el) => el.getAnimations().length), 1)
    if (id === choices[0]) await page.keyboard.press('Escape')
    else await $('.demo-back').tap()
    await trigger.waitFor()
    await page.waitForFunction(() => !document.documentElement.dataset.cardTurn)
    assert.deepEqual(await offered(), choices)
    assert.equal(await $('#b .slot:not(.vacant)').count(), 0)
  }
  await $('.view-board').tap()
  await $('#controls .primary').tap()
  assert.deepEqual(await offered(), choices)
  await page.clock.fastForward(18000)
  assert.ok(parseInt(await $('.pick-seconds').innerText()) <= 27)
  await $('.offer[data-field="false"]').first().tap()
  assert.equal(await $('#b .fuse').getAttribute('aria-valuemax'), '32')
  const slot = $('#b .slot:not(.vacant)')
  assert.ok((await slot.locator('.emblem').boundingBox()).width > 20)
  await slot.tap()
  await $('#tooltip').waitFor()
  assert.match(await $('#tooltip').innerText(), /Lv. 1/)
  assert.equal(await $('#tooltip .demo-piece').evaluate((el) => el.getAnimations().length), 1)
  assert.equal(await $('#tooltip .destination').count(), 1)
  assert.ok(await $('.inspected').count())
  await slot.tap()
  await $('#tooltip').waitFor({ state: 'hidden' })
  assert.equal(await $('.inspected').count(), 0)
  await slot.hover()
  await $('#tooltip').waitFor()
  await moves('d8')
  // Open Help in the same frame to exercise the interrupted animation.
  await page.evaluate(() => {
    document.querySelector('[data-square="d5"]').click()
    document.querySelector('#help').click()
  })
  assert.match(await $('#title').innerText(), /How to play/)
  await $('.capture').waitFor({ state: 'detached' })
  await $('#match button.close').tap()
  await $('.offer[data-field="false"]').first().tap()
  await moves('g1', 'f3', 'e7', 'e6', 'f3', 'g5')
  assert.equal(await cell('g5').getAttribute('aria-label'), 'g5 White knight')
  await $('[aria-label="Pause match"]').tap()
  await page.clock.fastForward(40000)
  await $('dialog .primary').tap()
  await page.clock.fastForward(28000)
  assert.equal(await $('#b .fuse.urgent').count(), 1)
  assert.equal(await $('#board.urgent .at-risk').getAttribute('data-square'), 'a7')
  await page.clock.fastForward(5000)
  assert.equal(await cell('a7').getAttribute('aria-label'), 'a7 empty')
  assert.match(await $('.status').innerText(), /White/)
  await page.reload()
  assert.equal(await $('#sound').getAttribute('aria-label'), 'Enable sound')
  await page.locator('.mode.local').tap()
  await cell('f2').dragTo(cell('f3'))
  assert.equal(await cell('f3').getAttribute('aria-label'), 'f3 White pawn')
  await moves('e7', 'e5', 'g2', 'g4', 'd8', 'h4')
  assert.match(await $('#title').innerText(), /Black wins by checkmate/)
  await $('dialog .primary').tap()
  assert.equal(await $('.cell img').count(), 32)
  // A reduced-motion en passant capture should go directly to the cards.
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await moves('e2', 'e4', 'a7', 'a6', 'e4', 'e5', 'd7', 'd5', 'e5')
  assert.equal(await $('.can-capture').getAttribute('data-square'), 'd6')
  await moves('d6')
  assert.equal(await $('.capture').count(), 0)
  assert.equal(await $('.draft[open] .offer').count(), 3)
  await $('.demo-open').first().tap()
  assert.equal(await $('.demo-piece').evaluate((el) => el.getAnimations().length), 0)
  assert.equal(await $('.demo-board .destination').count(), 1)
  await $('#match button.close').tap()
  assert.equal(await $('.draft[open] .offer:visible').count(), 3)
  const firstName = await $('.offer strong').first().innerText()
  await $('.view-board').tap()
  await page.clock.fastForward(41000)
  await $('#controls .primary').tap()
  assert.equal(await $('.pick-clock .urgent').count(), 1)
  await $('.demo-open').last().tap()
  await page.clock.fastForward(5000)
  assert.equal(await $('#match[open]').count(), 0)
  assert.equal(await $('#b button.slot').getAttribute('aria-label'), firstName + ' level 1')
  assert.equal(await $('.boom').count(), 0)
  await page.evaluate(
    (events) =>
      localStorage.setItem(
        'blitz-games',
        JSON.stringify([
          {
            local: true,
            w: 'White',
            b: 'Black',
            result: 'Black wins by resignation',
            ended: Date.now(),
            events,
          },
        ]),
      ),
    longBuild(),
  )
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.reload()
  await $('[data-action="replay"]').click()
  const rack = $('#w .slots')
  await $('#w .page-next').waitFor()
  assert.equal(await rack.locator('button').count(), 13)
  assert.ok(await rack.evaluate((el) => el.clientWidth > 6 * el.firstChild.offsetWidth))
  await rack.locator('button').first().hover()
  assert.equal(await $('.inspected').count(), 4)
  assert.equal(await $('#tooltip .demo-piece').evaluate((el) => el.getAnimations().length), 0)
  await page.mouse.wheel(0, 400)
  await page.waitForFunction(() => document.querySelector('#w .slots').scrollLeft > 0)
  await $('#w .page-back').click()
  await page.waitForFunction(() => document.querySelector('#w .slots').scrollLeft === 0)
  await $('#w .page-next').click()
  await page.waitForFunction(() => document.querySelector('#w .page-next').disabled)
  await page.setViewportSize({ width: 390, height: 844 })
  assert.ok(await rack.evaluate((el) => el.scrollWidth > el.clientWidth))
  assert.deepEqual(errors, [])
  console.log(
    'Layout, touch, drag, drafting, slot inspection, scrolling, reduced motion, pause, timeout, mate and rematch passed.',
  )
} finally {
  await browser?.close()
  await server.close()
}

// Replay a capture-heavy game with thirteen different upgrades for White.
function longBuild() {
  const moves =
    'g1f3 a7a6 b2b4 b7b5 a2a4 b5a4 a1a4 g7g6 a4a6 b8a6 e2e3 a6b4 f3g5 b4c2 d1c2 d7d5 c2c7 d8c7 g5h7 c7c1 e1e2 c1f1 e2f1 h8h7 b1c3 h7h2 c3d5 h2h1 f1e2 h1h2 d5e7 f8e7 f2f3 h2g2 e2d3 g2d2'
  const game = new Game()
  const events = []
  for (const move of moves.split(' ')) {
    const from = move.slice(0, 2),
      to = move.slice(2)
    assert.ok(game.move(from, to))
    events.push({ type: 'move', from, to })
    if (game.pending) {
      const id = perks[Object.keys(game.levels[game.turn]).length].id
      assert.ok(game.pick(id))
      events.push({ type: 'pick', id })
    }
  }
  events.push({ type: 'resign', side: 'w' })
  return events
}
