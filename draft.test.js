import test from 'node:test'
import assert from 'node:assert/strict'
import { Game, perks } from './engine.js'
import { legacyOffer, rollOffer } from './draft.js'

function opening() {
  const game = new Game()
  game.move('e2', 'e4')
  game.move('d7', 'd5')
  game.move('e4', 'd5')
  return game
}

test('offers are distinct, varied, useful and mix fields with powers without changing the game', () => {
  const game = opening()
  const fen = game.chess.fen()
  game.levels.b.titan = 3
  const useful = game
    .draftOptions()
    .filter(option => option.added)
    .map(option => option.id)
  const fields = perks.filter(perk => perk.field).map(perk => perk.id)
  const samples = new Set()
  for (const value of [0, 0.25, 0.5, 0.75, 0.999]) {
    const offer = rollOffer(game, () => value)
    assert.equal(offer.length, 3)
    assert.equal(new Set(offer).size, 3)
    assert.ok(offer.every(id => game.canPick(id)))
    assert.ok(offer.some(id => useful.includes(id)))
    assert.ok(offer.some(id => fields.includes(id)))
    assert.ok(offer.some(id => !fields.includes(id)))
    samples.add([...offer].sort().join(','))
  }
  assert.ok(samples.size > 1)
  assert.equal(game.chess.fen(), fen)
  assert.deepEqual(game.levels, { w: {}, b: { titan: 3 } })
  assert.ok(game.pending)
})

test('offers shuffle the slots and shrink if fewer than three upgrades remain', () => {
  const game = opening()
  game.levels.b = Object.fromEntries(perks.map(p => [p.id, p.max]))
  game.levels.b.micro = 2
  game.levels.b.blink = 2
  game.levels.b.wing = 2
  const ids = ['blink', 'micro', 'wing']
  const first = rollOffer(game, () => 0)
  // Draw the same three cards and vary only the shuffle.
  const draws = [0, 0, 0, 0.999, 0.999]
  const last = rollOffer(game, () => draws.shift())
  assert.deepEqual([...first].sort(), ids)
  assert.deepEqual([...last].sort(), ids)
  assert.notDeepEqual(first, last)
  game.levels.b.micro = 3
  assert.deepEqual(rollOffer(game, () => 0).sort(), ['blink', 'wing'])
  game.levels.b.blink = 3
  assert.deepEqual(
    rollOffer(game, () => 0),
    ['wing'],
  )
  game.pick('wing')
  assert.deepEqual(rollOffer(game), [])
  assert.deepEqual(legacyOffer(game), [])
})

test('every draft includes a legal escape from apparent mate, stalemate or a bishop draw', () => {
  for (const [fen, from, to, escapes] of [
    ['8/8/8/8/8/1k6/1N6/K1B4r b - - 0 1', 'h1', 'c1', ['ghost']],
    ['k7/7p/1pK4P/1Q6/8/8/8/8 w - - 0 1', 'b5', 'b6', ['moon', 'micro']],
    // Blink adds a legal jump here but still causes a draw.
    ['7k/8/8/8/2p5/1b1B4/8/K7 w - - 0 1', 'd3', 'c4', ['force', 'ice', 'castle', 'warp']],
  ]) {
    const game = new Game(fen)
    assert.ok(game.move(from, to))
    const fallback = legacyOffer(game)
    assert.deepEqual(legacyOffer(game), fallback)
    assert.ok(fallback.some(id => escapes.includes(id)))
    const draws = [0.999, 0, 0, 0, 0]
    assert.ok(rollOffer(game, () => draws.shift()).some(id => escapes.includes(id)))
    for (const value of [0, 0.25, 0.5, 0.75, 0.999]) {
      const offer = rollOffer(game, () => value)
      assert.ok(
        offer.some(id => escapes.includes(id)),
        fen + ' ' + offer,
      )
    }
    assert.ok(game.pending)
    assert.deepEqual(game.levels, { w: {}, b: {} })
  }
})

test('the first card keeps the game alive whenever an upgrade can avert mate or a forced draw', () => {
  for (const [fen, from, to] of [
    ['8/8/8/8/8/1k6/1N6/K1B4r b - - 0 1', 'h1', 'c1'],
    ['k7/7p/1pK4P/1Q6/8/8/8/8 w - - 0 1', 'b5', 'b6'],
    ['7k/8/8/8/2p5/1b1B4/8/K7 w - - 0 1', 'd3', 'c4'],
  ]) {
    for (const value of [0, 0.25, 0.5, 0.999]) {
      const game = new Game(fen)
      game.move(from, to)
      const [first] = rollOffer(game, () => value)
      assert.ok(game.pick(first))
      assert.equal(game.result, null, first)
    }
    const game = new Game(fen)
    game.move(from, to)
    for (const pick of game.draftOptions()) {
      const trial = new Game(fen)
      trial.move(from, to)
      trial.pick(pick.id)
      const result = { mate: 'checkmate', stalemate: 'stalemate', material: 'insufficient material' }[
        pick.outcome
      ]
      if (result) {
        assert.ok(trial.result.endsWith(result))
        assert.equal(pick.added, 0)
        assert.deepEqual(pick.moves, [])
      } else assert.equal(trial.result, null)
    }
  }
})

test('draft avoids missing piece types and time-only repeats at the cap', () => {
  const game = new Game('7k/8/8/8/3P4/8/1N6/1K1R4 w - - 0 1')
  game.pending = true
  game.levels.w = { titan: 3, doom: 3, wing: 3, ghost: 3, moon: 2, dash: 1 }
  assert.equal(game.seconds, 60)
  for (const value of [0, 0.3, 0.5, 0.8, 0.999]) {
    const offer = rollOffer(game, () => value)
    assert.equal(offer.length, 3)
    assert.ok(
      offer.every(id => !['force', 'blink', 'crown', 'dash'].includes(id)),
      offer.join(','),
    )
  }
})

test('a new pipe rank can activate all its levels of time at once, capped at sixty', () => {
  const game = new Game('7k/8/8/8/8/P7/2N5/3K4 w - - 0 1')
  game.pending = true
  game.levels.w = { warp: 1 }
  const pick = () => game.draftOptions().find(o => o.id === 'warp')
  assert.equal(pick().secondsAdded, 4)
  game.levels.w = { warp: 1, moon: 3, micro: 3, ghost: 3, wing: 3, dash: 2 }
  assert.equal(game.seconds, 58)
  const option = pick()
  assert.equal(option.secondsAdded, 2)
  assert.ok(game.pick(option.id))
  assert.equal(game.seconds, option.secondsAfter)
  assert.equal(game.seconds, 60)
})
