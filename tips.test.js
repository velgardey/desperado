import assert from 'node:assert/strict'
import test from 'node:test'
import { Game, perks } from './engine.js'
import { boardExample } from './examples.js'

// Each line plays the corresponding library tip at level one. An intervening
// opponent move makes sure a setup never implies two actions in one turn.
const tips = {
  moon: ['ice', 'pc5', 'c5c3 moon', 'c3b3 ice'],
  titan: ['doom', 'rb2 pb3', 'b2b4 titan', 'b4c5 doom'],
  force: ['ice', 'bb4', 'b4c4 force', 'c4b4 ice'],
  micro: ['dash', 'pc3 pc4', 'c3d3 micro', 'd3d5 dash'],
  doom: ['warp', 'rb3 pd4', 'b3a4 doom', 'a4h4 warp'],
  blink: ['castle', 'bb2 pc3', 'b2e5 blink'],
  wing: ['warp', 'nc4 pb4', 'c4a4 wing', 'a4h4 warp'],
  crown: ['zone', 'qc2', 'c2d4 crown'],
  dash: ['storm', 'pd3', 'd3d5 dash', 'd5e6 storm'],
  zone: ['moon ice', 'pc6 nd4', 'c6c3 moon'],
  ice: ['storm', 'pc4', 'c4d4 ice', 'd4e5 storm'],
  warp: ['titan', 'ra4 pb4', 'a4d4 titan'],
  castle: ['wing', 'nb1 pb2 pb3', 'b1b4 wing'],
  storm: ['zone', 'pe4', 'e4g6 storm'],
}

test('each level-one combo tip works in play, with separate turns for follow-up moves', () => {
  assert.deepEqual([...Object.keys(tips), 'ghost'].sort(), perks.map((p) => p.id).sort())
  for (const [id, [partners, layout, ...line]] of Object.entries(tips)) {
    const game = new Game('7k/7p/8/8/8/8/8/6K1 w - - 0 1')
    for (const piece of layout.split(' ')) {
      assert.ok(game.chess.put({ type: piece[0], color: 'w' }, piece.slice(1)))
    }
    for (const key of [id, ...partners.split(' ')]) game.levels.w[key] = 1
    for (const step of line) {
      if (game.turn === 'b') assert.ok(game.move('h7', 'h6'), id)
      const [move, source] = step.split(' ')
      assert.equal(game.move(move.slice(0, 2), move.slice(2)).perk, source, id)
    }
    if (id === 'crown') assert.equal(game.secondsFor('w'), 36)
  }

  const game = new Game('7k/8/8/4P3/r5K1/8/3N4/8 w - - 0 1')
  game.levels.w = { ghost: 1, zone: 1 }
  assert.ok(game.chess.isCheck())
  assert.equal(game.move('d2', 'd4').perk, 'ghost')
})

test('the preview explains a three-power stack and keeps the actual board intact', () => {
  const game = new Game('7k/7p/2P5/8/3N4/8/8/6K1 w - - 0 1')
  game.pending = true
  game.levels.w = { moon: 1, ice: 1 }
  const before = game.chess.fen()
  const option = game.draftOptions().find((o) => o.id === 'zone')
  const demo = boardExample(game, option)
  assert.equal(demo.from, 'c6')
  assert.equal(demo.to, 'c3')
  assert.match(demo.caption, /Ice Age.*Hot Zone.*Moonwalk/)
  assert.ok(demo.field.includes('d4') && demo.field.includes('c6'))
  assert.ok(demo.extras.some((p) => p.square === 'h7' && p.color === 'b'))
  assert.equal(game.chess.fen(), before)
  assert.ok(game.pick('zone'))
  assert.equal(game.move(demo.from, demo.to).perk, 'moon')
})

test('live previews only show genuinely new moves and never show a move after a terminal pick', () => {
  for (const [fen, from, to] of [
    ['7k/8/8/8/2p5/1b1B4/8/K7 w - - 0 1', 'd3', 'c4'],
    ['8/8/8/8/8/1k6/1N6/K1B4r b - - 0 1', 'h1', 'c1'],
    ['rnbqkbnr/ppp1pppp/8/3p4/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2', 'e4', 'd5'],
  ]) {
    const game = new Game(fen)
    game.move(from, to)
    for (const pick of game.draftOptions()) {
      const demo = boardExample(game, pick)
      if (pick.outcome || !pick.added) {
        assert.equal(demo, null)
        continue
      }
      const trial = new Game(fen)
      trial.move(from, to)
      trial.pending = false
      assert.ok(!trial.moves(demo.from).some((m) => m.to === demo.to))
      trial.pending = true
      assert.ok(trial.pick(pick.id))
      assert.equal(trial.seconds, pick.secondsAfter)
      assert.ok(trial.move(demo.from, demo.to).perk, pick.id)
    }
  }
})
