import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { preview } from 'vite'

process.env.BLITZ_DB = ':memory:'
const server = await preview({ preview: { host: '127.0.0.1', port: 4173 } })
let browser
try {
  const executablePath = existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined
  browser = await chromium.launch({ executablePath })
  const page = await browser.newPage({ hasTouch: true, isMobile: true })
  const errors = []
  page.on('pageerror', (error) => errors.push(error))
  page.setDefaultTimeout(3000)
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
  await moves('e2', 'e4', 'd7', 'd5', 'e4', 'd5')
  assert.match(await $('#title').innerText(), /Black/)
  const offered = () => $('.draft .offer').evaluateAll((cards) => cards.map((card) => card.dataset.id))
  const choices = await offered()
  assert.equal(choices.length, 3)
  assert.equal(new Set(choices).size, 3)
  await $('.view-board').tap()
  await $('#controls .primary').tap()
  assert.deepEqual(await offered(), choices)
  await page.clock.fastForward(35000)
  await $('.offer[data-field="false"]').first().tap()
  assert.equal(await $('#b .fuse').getAttribute('aria-valuemax'), '32')
  const slot = $('#b .slot:not(.vacant)')
  assert.ok((await slot.locator('.emblem').boundingBox()).width > 20)
  await slot.tap()
  await $('#tooltip').waitFor()
  assert.match(await $('#tooltip').innerText(), /Lv. 1/)
  await slot.tap()
  await $('#tooltip').waitFor({ state: 'hidden' })
  await slot.hover()
  await $('#tooltip').waitFor()
  await moves('d8', 'd5')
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
  assert.deepEqual(errors, [])
  console.log('Layout, touch, drag, drafting, slot tap and hover, pause, timeout, mate and rematch passed.')
} finally {
  await browser?.close()
  await server.close()
}
