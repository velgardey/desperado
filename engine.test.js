import assert from 'node:assert/strict'
import test from 'node:test'
import { Game, perks } from './engine.js'

function play(game, ...moves) {
  for (const move of moves) {
    assert.ok(game.move(move.slice(0, 2), move.slice(2)), move)
  }
}

test('legal moves, side to play, and illegal moves are enforced', () => {
  const game = new Game()
  assert.equal(game.turn, 'w')
  assert.equal(game.seconds, 30)
  assert.deepEqual(game.moves('e2'), [{ from: 'e2', to: 'e3' }, { from: 'e2', to: 'e4' }])
  assert.deepEqual(game.moves('e7'), [])
  assert.equal(game.pick('moon'), false)
  assert.equal(game.move('e2', 'e5'), false)
  assert.deepEqual(game.move('e2', 'e4'), { from: 'e2', to: 'e4', san: 'e4' })
  assert.equal(game.turn, 'b')
  assert.equal(game.move('e4', 'e5'), false)
})

test('only the player suffering a capture can draft, and play is paused until then', () => {
  const game = new Game()
  play(game, 'e2e4', 'd7d5')
  assert.equal(game.move('e4', 'd5').captured, 'p')
  assert.equal(game.pending, true)
  assert.equal(game.turn, 'b')
  assert.deepEqual(game.moves('d8'), [])
  assert.equal(game.move('d8', 'd5'), false)
  assert.equal(game.expire(), null)
  assert.equal(game.pick('invalid'), false)
  assert.equal(game.pick('moon'), true)
  assert.equal(game.seconds, 32)
  assert.equal(game.pick('moon'), false)
  play(game, 'd8d5')
  assert.equal(game.pick('ghost'), true)
  assert.deepEqual(game.levels, { w: { ghost: 1 }, b: { moon: 1 } })
  assert.deepEqual(perks.map(p => p.id), ['moon', 'ghost', 'zone'])
})

test('bonuses stack across repeated drafts and Hot Zone needs a friendly center piece', () => {
  const game = new Game()
  play(game, 'e2e4', 'd7d5', 'e4d5')
  assert.ok(game.pick('zone'))
  assert.equal(game.seconds, 30)
  play(game, 'd8d5')
  assert.ok(game.pick('ghost'))
  play(game, 'b1c3', 'd5e5')
  assert.equal(game.seconds, 32)
  play(game, 'f1e2')
  assert.equal(game.seconds, 34)
  play(game, 'e5e2')
  assert.ok(game.pick('ghost'))
  assert.equal(game.seconds, 34)
  assert.equal(game.levels.w.ghost, 2)
  game.levels.w = { moon: 2, ghost: 2, zone: 3 }
  assert.equal(game.seconds, 38)
  play(game, 'g1e2')
  assert.ok(game.pick('zone'))
  play(game, 'g8f6', 'e2d4', 'e7e6')
  assert.equal(game.seconds, 50)
  game.levels.w.zone = 10
  assert.equal(game.seconds, 60)
})

test('Moonwalk and Can’t See Me combine, stay on the board, and cannot capture', () => {
  const game = new Game('7k/2p5/8/8/1p6/1N6/P7/7K w - - 0 1')
  game.levels.w = { moon: 1, ghost: 1 }
  game.levels.b.moon = 1
  assert.equal(game.move('b3', 'b4'), false)
  assert.equal(game.move('b3', 'b1'), false)
  assert.ok(game.moves('b3').some(m => m.to === 'a3'))
  play(game, 'b3a3', 'c7c8', 'a2a1')
  assert.equal(game.chess.get('a1').type, 'p')
  play(game, 'c8c7', 'a1a2')
  assert.ok(game.moves('c7').every(m => /^[a-h][1-8]$/.test(m.to)))
})

test('perk moves respect pins and blockers', () => {
  const game = new Game('4r2k/8/8/8/8/8/4N3/4K3 w - - 0 1')
  game.levels.w.ghost = 1
  assert.equal(game.move('e2', 'f2'), false)
  assert.equal(game.move('e2', 'e1'), false)
  play(game, 'e2e3')
  const pawn = new Game('7k/8/8/8/8/K2P3r/8/8 w - - 0 1')
  pawn.levels.w.moon = 1
  assert.equal(pawn.move('d3', 'd2'), false)
})

test('castling and en passant work and en passant triggers a draft', () => {
  const game = new Game('r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1')
  play(game, 'e1g1', 'e8c8')
  assert.equal(game.chess.get('f1').type, 'r')
  assert.equal(game.chess.get('d8').type, 'r')
  const ep = new Game()
  play(ep, 'e2e4', 'a7a6', 'e4e5', 'd7d5')
  assert.equal(ep.move('e5', 'd6').captured, 'p')
  assert.equal(ep.chess.get('d5'), undefined)
  assert.equal(ep.pending, true)
})

test('promotion defaults to queen, allows underpromotion, rejects invalid choice', () => {
  const fen = '7k/P7/8/8/8/8/7p/4K3 w - - 0 1'
  const game = new Game(fen)
  assert.deepEqual(game.moves('a7').map(m => m.promotion).sort(), ['b', 'n', 'q', 'r'])
  assert.equal(game.move('a7', 'a8', 'k'), false)
  assert.ok(game.move('a7', 'a8', 'n'))
  assert.equal(game.chess.get('a8').type, 'n')
  const other = new Game(fen)
  play(other, 'a7a8')
  assert.equal(other.chess.get('a8').type, 'q')
})

test('timeout chooses lowest value by rank then file, passes, and skips the draft', () => {
  const game = new Game()
  assert.equal(game.victim, 'a2')
  assert.equal(game.expire(), 'a2')
  assert.equal(game.chess.get('a2'), undefined)
  assert.equal(game.turn, 'b')
  assert.equal(game.pending, false)
  assert.equal(game.expire(), 'a7')
  assert.equal(game.victim, 'b2')
  assert.equal(game.chess.moveNumber(), 2)
  const rook = new Game('4k2r/8/8/8/8/8/8/R3K2R w KQk - 0 1')
  assert.equal(rook.expire(), 'a1')
  assert.deepEqual(rook.chess.getCastlingRights('w'), { k: true, q: false })
})

test('timeout never uncovers a check to either king', () => {
  const game = new Game('k7/8/8/8/8/8/P6P/R6K w - - 0 1')
  assert.equal(game.expire(), 'h2')
  assert.equal(game.chess.isCheck(), false)
  const pinned = new Game('r6k/8/8/8/8/8/P6P/K7 w - - 0 1')
  assert.equal(pinned.expire(), 'h2')
})

test('timeout loses in check, with a lone king, or without a safe victim', () => {
  for (const fen of [
    'r6k/8/8/8/8/8/7P/K7 w - - 0 1',
    'r6k/8/8/8/8/8/8/1K6 w - - 0 1',
    'r6k/8/8/8/8/8/P7/K7 w - - 0 1',
  ]) {
    const game = new Game(fen)
    assert.equal(game.victim, null)
    assert.equal(game.expire(), null)
    assert.match(game.result, /Black wins by timeout/)
  }
})

test('checkmate ends play even on capture if no perk can help', () => {
  const game = new Game()
  play(game, 'e2e4', 'e7e5', 'd1h5', 'b8c6', 'f1c4', 'g8f6', 'h5f7')
  assert.equal(game.result, 'White wins by checkmate')
  assert.equal(game.pending, false)
  assert.equal(game.move('e8', 'e7'), false)
  assert.equal(game.pick('moon'), false)
  assert.equal(game.expire(), null)
})

test('a capture checkmate is deferred if a knight can interpose using a perk', () => {
  const fen = '8/8/8/8/8/1k6/1N6/K1B4r b - - 0 1'
  const game = new Game(fen)
  assert.equal(game.move('h1', 'c1').san, 'Rxc1+')
  assert.equal(game.chess.isCheckmate(), true)
  assert.equal(game.pending, true)
  assert.equal(game.result, null)
  assert.ok(game.pick('ghost'))
  play(game, 'b2b1')
  assert.equal(game.result, null)
  const missed = new Game(fen)
  play(missed, 'h1c1')
  assert.ok(missed.pick('zone'))
  assert.equal(missed.result, 'Black wins by checkmate')
})

test('stalemate, material and the fifty-move rule end play', () => {
  assert.equal(new Game('k7/8/1QK5/8/8/8/8/8 b - - 0 1').result, 'Draw by stalemate')
  assert.equal(new Game('k7/8/2K5/8/8/8/8/8 b - - 0 1').result, 'Draw by insufficient material')
  const game = new Game('k7/8/2K5/8/8/8/8/4N2R w - - 99 1')
  game.levels.w.ghost = 1
  play(game, 'e1e2')
  assert.equal(game.result, 'Draw by fifty-move rule')
})

test('threefold repetition includes special moves', () => {
  const game = new Game('k7/8/2K5/8/8/8/8/4N2R w - - 0 1')
  game.levels.w.ghost = 1
  for (let i = 0; i < 2; i++) play(game, 'e1e2', 'a8b8', 'e2e1', 'b8a8')
  assert.equal(game.result, 'Draw by repetition')
})

test('repeated picks extend range to three, without jumping or capturing', () => {
  const game = new Game('7k/8/8/P7/1n6/8/8/1N5K w - - 0 1')
  game.levels.w = { moon: 2, ghost: 3 }
  assert.equal(game.move('a5', 'a2'), false)
  assert.ok(game.moves('a5').some(m => m.to === 'a3'))
  assert.equal(game.move('b1', 'b4'), false)
  assert.ok(game.moves('b1').some(m => m.to === 'b3'))
  game.levels.w = { moon: 5, ghost: 5 }
  assert.equal(game.move('a5', 'a1'), false)
  assert.equal(game.move('b1', 'f1'), false)
  play(game, 'b1e1')
  const blocked = new Game('7k/8/8/P7/8/n7/8/1N5K w - - 0 1')
  blocked.levels.w = { moon: 3, ghost: 3 }
  assert.equal(blocked.move('a5', 'a2'), false)
  assert.equal(blocked.move('b1', 'b5'), false)
})

test('Hot Zone boosts both unlocked ranges once and uses occupancy before moving', () => {
  const game = new Game('7k/8/8/8/3P4/8/8/1N5K w - - 0 1')
  game.levels.w = { zone: 3 }
  assert.equal(game.move('d4', 'd3'), false)
  assert.equal(game.move('b1', 'b2'), false)
  Object.assign(game.levels.w, { moon: 1, ghost: 1 })
  assert.equal(game.move('b1', 'b4'), false)
  assert.ok(game.moves('b1').some(m => m.to === 'b3'))
  assert.equal(game.move('d4', 'd1'), false)
  play(game, 'd4d2', 'h8h7')
  assert.equal(game.move('b1', 'b3'), false)
  assert.equal(game.seconds, 34)
})

test('an occupied intermediate square stops an extended knight move', () => {
  const game = new Game('7k/8/8/8/8/1P6/8/1N5K w - - 0 1')
  game.levels.w.ghost = 3
  assert.equal(game.move('b1', 'b4'), false)
  assert.ok(game.move('b1', 'b2'))
})

test('a second pick can extend the only interposition against checkmate', () => {
  const game = new Game('8/8/8/8/8/1Pk5/P7/K1B4r b - - 0 1')
  game.levels.w.moon = 1
  play(game, 'h1c1')
  assert.equal(game.pending, true)
  assert.ok(game.pick('moon'))
  play(game, 'b3b1')
  assert.equal(game.result, null)
})

test('a position needing two upgrades ends immediately', () => {
  const game = new Game('8/8/8/8/8/1Pk5/P7/K1B4r b - - 0 1')
  assert.equal(game.move('h1', 'c1').san, 'Rxc1#')
  assert.equal(game.pending, false)
  assert.equal(game.result, 'Black wins by checkmate')
})

test('timeout ties favor the home rank for both sides', () => {
  const game = new Game()
  play(game, 'a2a4', 'a7a5')
  assert.equal(game.expire(), 'b2')
  assert.equal(game.expire(), 'b7')
})

test('a pawn can advance twice again on its start rank', () => {
  const game = new Game()
  game.levels.w.moon = 1
  play(game, 'e2e3', 'a7a6', 'e3e2', 'a6a5', 'e2e4')
  assert.equal(game.chess.get('e4').type, 'p')
})
