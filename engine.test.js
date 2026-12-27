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
  const capture = game.move('e4', 'd5')
  assert.equal(capture.captured, 'p')
  assert.equal(capture.captureSquare, 'd5')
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
  const capture = ep.move('e5', 'd6')
  assert.equal(capture.captured, 'p')
  assert.equal(capture.captureSquare, 'd5')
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

test('all 15 powers can be drafted up to their cap, with no wasted picks', () => {
  assert.deepEqual(perks.map(p => p.id), [
    'moon', 'ghost', 'titan', 'force', 'micro', 'doom', 'blink', 'wing', 'crown', 'dash',
    'zone', 'ice', 'warp', 'castle', 'storm',
  ])
  for (const [i, { id, max, field, name, description, upgrade, combo }] of perks.entries()) {
    assert.equal(field, i >= 10)
    assert.ok(name && description && upgrade && combo)
    assert.equal(max, 3)
    const game = new Game()
    play(game, 'e2e4', 'd7d5', 'e4d5')
    assert.equal(game.canPick('constructor'), false)
    for (let level = 1; level <= max; level++) {
      game.pending = true
      assert.ok(game.canPick(id))
      assert.ok(game.pick(id))
      assert.equal(game.levels.b[id], level)
      assert.equal(game.levels.w[id], undefined)
    }
    game.pending = true
    assert.equal(game.canPick(id), false)
    assert.equal(game.pick(id), false)
    assert.ok(game.pending)
    assert.ok(game.pick(perks[(i + 1) % perks.length].id))
  }
})

function position(fen, levels) {
  const game = new Game(fen)
  game.levels[game.turn] = levels
  assert.equal(game.result, null)
  return game
}

test('each scalable move grows one square per level and reports its source', () => {
  const cases = [
    ['moon', '1k6/8/8/8/3P4/8/8/7K w - - 0 1', 'd4', ['d3', 'd2', 'd1']],
    ['ghost', '1k6/8/8/8/3N4/8/8/R6K w - - 0 1', 'd4', ['e4', 'f4', 'g4']],
    ['titan', '1k6/8/8/8/3Rp3/8/8/7K w - - 0 1', 'd4', ['f4', 'g4', 'h4']],
    ['force', '1k6/8/8/8/3B4/8/8/R6K w - - 0 1', 'd4', ['e4', 'f4', 'g4']],
    ['micro', '1k6/8/8/8/3P4/8/8/7K w - - 0 1', 'd4', ['e4', 'f4', 'g4']],
    ['doom', '1k6/8/8/8/3R4/8/8/7K w - - 0 1', 'd4', ['e5', 'f6', 'g7']],
    ['blink', '1k6/8/8/4P3/3B4/8/8/7K w - - 0 1', 'd4', ['f6', 'g7', 'h8']],
    ['wing', '1k6/8/8/8/3NP3/8/8/7K w - - 0 1', 'd4', ['f4', 'g4', 'h4']],
    ['ice', '1k6/8/8/8/2P5/8/8/7K w - - 0 1', 'c4', ['d4', 'e4', 'f4']],
    ['castle', '1k6/8/8/8/8/8/3N4/R6K w - - 0 1', 'd2', ['d3', 'd4', 'd5']],
    ['storm', '1k6/8/8/8/3P4/8/8/7K w - - 0 1', 'd4', ['e5', 'f6', 'g7']],
  ]
  for (const [id, fen, from, moves] of cases) {
    for (const [index, to] of moves.entries()) {
      const game = position(fen, { [id]: index + 1 })
      const choices = game.moves(from).filter(m => m.perk === id)
      assert.ok(choices.some(m => m.to === to), id + to)
      assert.ok(!choices.some(m => m.to === moves[index + 1]))
      assert.equal(game.seconds, 32 + 2 * index)
      assert.equal(game.move(from, to).perk, id)
      assert.equal(game.pending, false)
    }
  }
})

test('vaults require an adjacent blocker and stop at the next piece, Air Jordan clears either', () => {
  const rook = position('1k6/8/8/8/3RP1p1/8/8/7K w - - 0 1', { titan: 3 })
  assert.equal(rook.move('d4', 'g4'), false)
  assert.equal(rook.move('d4', 'h4'), false)
  assert.deepEqual(rook.moves('d4').filter(m => m.perk), [{ from: 'd4', to: 'f4', perk: 'titan' }])
  const bishop = position('1k6/6p1/8/4p3/3B4/8/8/7K w - - 0 1', { blink: 3 })
  assert.equal(bishop.move('d4', 'g7'), false)
  assert.equal(bishop.move('d4', 'h8'), false)
  assert.equal(bishop.move('d4', 'f6').perk, 'blink')
  const knight = position('1k6/8/8/8/3NP1p1/8/8/7K w - - 0 1', { ghost: 3, wing: 3 })
  assert.equal(knight.move('d4', 'g4'), false)
  assert.equal(knight.move('d4', 'h4').perk, 'wing')
})

test('Force Pull stops level with the king, and sliding powers respect other pieces', () => {
  const game = position('1k6/8/8/8/3B4/8/3P4/5K2 w - - 0 1', { force: 3 })
  assert.deepEqual(game.moves('d4').filter(m => m.perk).map(m => m.to).sort(), ['d3', 'e4', 'f4'])
  const pawn = position('1k6/8/5p2/8/3Pp3/8/8/7K w - - 0 1', { micro: 3, storm: 3 })
  for (const to of ['f6', 'g7', 'e4', 'f4']) assert.equal(pawn.move('d4', to), false)
})

test('Royal Flush jumps to empty squares and can activate Hot Zone without adding attacks', () => {
  const game = position('7k/8/8/8/1p6/2P5/2Q1K3/8 w - - 0 1', { crown: 3, zone: 2 })
  assert.equal(game.seconds, 36)
  assert.equal(game.move('c2', 'b4'), false)
  assert.equal(game.chess.isAttacked('a3', 'w'), false)
  assert.equal(game.move('c2', 'd4').perk, 'crown')
  assert.equal(game.secondsFor('w'), 44)
})

test('Fast Forward allows en passant both ways, expires on an extra move, never skips promotion', () => {
  for (const [fen, from, to, attacker, ep] of [
    ['7k/8/8/3p4/8/4P3/8/7K w - - 0 1', 'e3', 'e5', 'd5', 'e4'],
    ['7k/8/3p4/8/4P3/8/8/7K b - - 0 1', 'd6', 'd4', 'e4', 'd5'],
  ]) {
    const game = position(fen, { dash: 3 })
    assert.equal(game.seconds, 36)
    assert.equal(game.move(from, to).perk, 'dash')
    game.levels[game.turn].storm = 1
    assert.deepEqual(game.moves(attacker).filter(m => m.to === ep), [{ from: attacker, to: ep }])
    assert.equal(game.move(attacker, ep).captured, 'p')
    assert.equal(game.chess.get(to), undefined)
    assert.equal(game.pending, true)
    const missed = position(fen, { dash: 1 })
    assert.ok(missed.move(from, to))
    missed.levels[missed.turn].micro = 1
    assert.equal(missed.move(attacker, (attacker[0] === 'd' ? 'c' : 'f') + attacker[1]).perk, 'micro')
    assert.equal(missed.chess.fen().split(' ')[3], '-')
  }
  const game = position('7k/8/2P5/8/4p3/4P3/8/7K w - - 0 1', { dash: 3, storm: 3 })
  assert.equal(game.move('e3', 'e5'), false)
  assert.equal(game.move('c6', 'c8'), false)
  assert.equal(game.move('c6', 'a8'), false)
  play(game, 'c6c7', 'h8h7')
  assert.equal(game.moves('c7').length, 4)
  assert.equal(game.move('c7', 'c8', 'r').perk, undefined)
})

test('field highlights and effects belong to the drafter and Warp Pipes expand symmetrically', () => {
  const game = position('7k/8/8/8/P2p4/8/P7/6K1 w - - 0 1', { zone: 1, warp: 1, storm: 1 })
  assert.equal(game.seconds, 32)
  assert.deepEqual(game.fieldSquares('warp'), ['a4', 'h4', 'a5', 'h5'])
  assert.deepEqual(game.fieldSquares('warp', 'b'), [])
  assert.equal(game.fieldSquares('storm').length, 16)
  assert.equal(game.fieldSquares('zone').length, 4)
  assert.equal(game.move('a2', 'h2'), false)
  game.levels.w.warp = 2
  assert.equal(game.fieldSquares('warp').length, 8)
  assert.equal(game.move('a2', 'h2'), false)
  game.levels.w.warp = 3
  assert.equal(game.fieldSquares('warp').length, 12)
  assert.equal(game.seconds, 36)
  assert.equal(game.move('a4', 'h4').perk, 'warp')
  assert.equal(game.seconds, 30)
  game.levels.b = { castle: 2, ice: 1, storm: 1 }
  assert.equal(game.fieldSquares('castle').length, 16)
  assert.ok(game.fieldSquares('castle').includes('h8'))
  assert.equal(game.fieldSquares('ice').length, 16)
  assert.equal(game.move('d4', 'c3').perk, 'storm')
  assert.equal(game.move('a2', 'h2').perk, 'warp')
})

test('overlapping fields boost piece powers once, Hot Zone stacks separately to the cap', () => {
  const game = position('1k6/8/2P5/8/3P4/8/8/7K w - - 0 1', { ice: 1, storm: 1, moon: 1 })
  assert.equal(game.move('c6', 'c3'), false)
  assert.ok(game.moves('c6').some(m => m.to === 'c4'))
  game.levels.w.zone = 1
  assert.equal(game.move('c6', 'c2'), false)
  assert.ok(game.moves('c6').some(m => m.to === 'e6' && m.perk === 'ice'))
  assert.equal(game.move('c6', 'c3').perk, 'moon')
  const fort = position('1k6/3b4/4p3/8/8/8/8/7K b - - 0 1', { castle: 1, blink: 1 })
  assert.ok(fort.moves('d7').some(m => m.to === 'd6' && m.perk === 'castle'))
  assert.equal(fort.move('d7', 'g4').perk, 'blink')
  const pipe = position('1k6/8/8/8/RP6/8/8/7K w - - 0 1', { warp: 1, titan: 1 })
  assert.equal(pipe.move('a4', 'd4').perk, 'titan')
})

test('normal moves take priority and duplicate power destinations appear only once', () => {
  const game = new Game()
  game.levels.w = Object.fromEntries(perks.map(p => [p.id, p.max]))
  assert.equal(game.seconds, 60)
  assert.deepEqual(game.moves('c2').find(m => m.to === 'c4'), { from: 'c2', to: 'c4' })
  const choices = game.moves('b1')
  assert.equal(new Set(choices.map(m => m.to)).size, choices.length)
  assert.deepEqual(game.move('c2', 'c4'), { from: 'c2', to: 'c4', san: 'c4' })
})

test('all powers respect pins, kings never gain powers, rook vaults revoke castling rights', () => {
  const levels = Object.fromEntries(perks.map(p => [p.id, p.max]))
  for (const piece of ['N', 'P', 'B', 'Q', 'R']) {
    const game = position('2r4k/8/8/8/8/2' + piece + '5/8/2K5 w - - 0 1', levels)
    assert.ok(game.moves('c3').every(m => m.to[0] === 'c'))
    assert.ok(game.moves('c1').every(m => !m.perk))
  }
  const rook = position('4k3/8/8/8/8/8/P7/R3K2R w KQ - 0 1', { titan: 1 })
  assert.equal(rook.move('a1', 'a3').perk, 'titan')
  play(rook, 'e8e7', 'a3a1')
  assert.deepEqual(rook.chess.getCastlingRights('w'), { k: true, q: false })
})

test('a newly drafted field can extend an existing power to save the king', () => {
  const game = new Game('8/8/8/8/8/1kP5/8/K2B3r b - - 0 1')
  game.levels.w.moon = 1
  assert.equal(game.move('h1', 'd1').san, 'Rxd1+')
  assert.ok(game.chess.isCheckmate())
  assert.ok(game.pending)
  assert.ok(game.pick('ice'))
  assert.equal(game.move('c3', 'c1').perk, 'moon')
})

test('checkmate cannot defer to a fourth upgrade', () => {
  const game = new Game('8/8/8/1P6/8/2k5/P7/K1B4r b - - 0 1')
  game.levels.w.moon = 3
  assert.equal(game.move('h1', 'c1').san, 'Rxc1#')
  assert.equal(game.result, 'Black wins by checkmate')
  assert.equal(game.pending, false)
})

test('replay from the opening needs only drafted IDs and move coordinates', () => {
  const game = new Game()
  play(game, 'e2e4', 'd7d5', 'e4d5')
  assert.ok(game.pick('titan'))
  play(game, 'd8d5')
  assert.ok(game.pick('micro'))
  play(game, 'a2a3')
  assert.deepEqual(game.move('a8', 'a6'), { from: 'a8', to: 'a6', perk: 'titan', san: 'Ra8-a6' })
  assert.equal(game.move('a3', 'b3').perk, 'micro')
  assert.equal(game.chess.fen(), '1nb1kbnr/ppp1pppp/r7/3q4/8/1P6/1PPP1PPP/RNBQKBNR b KQk - 0 4')
})

test('same-color bishops can still mate with a power that changes square color', () => {
  const game = position('8/8/8/8/8/1b6/B1k4P/K7 w - - 0 1', {})
  game.levels.b.force = 1
  assert.equal(game.expire(), 'h2')
  assert.ok(game.chess.isInsufficientMaterial())
  assert.equal(game.result, null)
  assert.equal(game.move('b3', 'b2').san, 'Bb3-b2#')
  assert.equal(game.result, 'Black wins by checkmate')
})

test('a capture leaving same-color bishops waits for a relevant draft before drawing', () => {
  for (const id of ['force', 'ice', 'castle', 'warp', 'blink']) {
    const game = new Game('7k/8/8/8/8/1b6/p7/KB6 w - - 0 1')
    play(game, 'b1a2')
    assert.ok(game.pending)
    assert.ok(game.pick(id))
    assert.equal(game.result, id === 'blink' ? 'Draw by insufficient material' : null)
  }
})

test('only a bishop owner can avert the draw, and a lone minor still draws', () => {
  const draw = 'Draw by insufficient material'
  const game = position('7k/8/8/8/8/1B6/p7/KB6 w - - 0 1', {})
  game.levels.b.force = 1
  play(game, 'b1a2')
  assert.equal(game.result, draw)
  assert.equal(game.pending, false)
  for (const piece of ['B', 'N']) {
    const lone = position('7k/8/8/8/8/8/7P/K' + piece + '6 w - - 0 1', { force: 1 })
    assert.equal(lone.expire(), 'h2')
    assert.equal(lone.result, draw)
  }
  assert.equal(new Game('8/8/8/8/8/1b6/B1k5/K7 b - - 0 1').result, draw)
})

test('draft preview counts new escapes and never mutates the position', () => {
  const game = new Game('8/8/8/8/8/1k6/1N6/K1B4r b - - 0 1')
  play(game, 'h1c1')
  const fen = game.chess.fen()
  const picks = game.draftOptions()
  assert.equal(picks.length, 15)
  const ghost = picks.find(p => p.id === 'ghost')
  assert.equal(ghost.needsEscape,true)
  assert.equal(ghost.added,1)
  assert.equal(ghost.outcome,null)
  assert.deepEqual(ghost.moves,[{ from:'b2',to:'b1',perk:'ghost' }])
  assert.equal(picks.find(p=>p.id==='moon').added, 0)
  assert.equal(game.chess.fen(), fen)
  assert.deepEqual(game.levels.w, {})
  assert.ok(game.pending)
})
