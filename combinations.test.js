import assert from 'node:assert/strict'
import test from 'node:test'
import { Game, perks } from './engine.js'
import { fieldSquares, targets } from './powers.js'

const mirror = square => square[0] + (9 - square[1])
const allFields = '1k6/8/5P2/8/N3P3/2Rp4/1B2Q3/7K'
const noFields = '1k6/8/8/1P4N1/8/4K3/8/8'

function boards(layout) {
  const flipped = layout
    .split('/')
    .reverse()
    .join('/')
    .replace(/[a-z]/gi, piece => (piece === piece.toUpperCase() ? piece.toLowerCase() : piece.toUpperCase()))
  return [new Game(layout + ' w - - 0 1'), new Game(flipped + ' b - - 0 1')]
}

function* pairs() {
  for (const [i, first] of perks.entries()) {
    for (const second of perks.slice(i + 1)) {
      for (let a = 1; a <= 3; a++) {
        for (let b = 1; b <= 3; b++) {
          yield [first, second, { [first.id]: a, [second.id]: b }]
        }
      }
    }
  }
}

test('every pair at all nine level combinations preserves moves and stacks only eligible bonuses', () => {
  for (const layout of [
    allFields, // Friendly and enemy vaults, overlapping fields.
    '1k6/8/8/1P4N1/8/B3K3/7N/8', // No center, different Warp Pipes thresholds.
  ]) {
    const [white, black] = boards(layout)
    const pieces = white.chess
      .board()
      .flat()
      .filter(p => p?.color === 'w' && p.type !== 'k')
    for (const piece of pieces) {
      const from = piece.square
      const opposite = mirror(from)
      const twin = black.chess.get(opposite)
      const solo = {}
      for (const { id } of perks) {
        solo[id] = [new Set()]
        for (let level = 1; level <= 3; level++) {
          const moves = targets(white.chess, from, piece, { [id]: level }, 0)
          for (const to of solo[id][level - 1]) assert.ok(moves.has(to), id + ' lost ' + from + to)
          if (level > 1 && ['crown', 'dash'].includes(id)) assert.equal(moves.size, solo[id][1].size)
          solo[id].push(new Set(moves.keys()))
        }
      }

      for (const [first, second, levels] of pairs()) {
        // A single partner can grant at most one extra level of movement.
        function expected({ id, field }, partner) {
          const fixed = ['crown', 'dash', 'zone', 'warp'].includes(id)
          const bonus =
            partner.id === 'zone'
              ? white.inCenter('w')
              : !field && fieldSquares(partner.id, 'w', levels[partner.id]).includes(from)
          return solo[id][Math.min(3, levels[id] + (bonus && !fixed ? 1 : 0))]
        }

        const label = from + ' ' + JSON.stringify(levels)
        const hot = levels.zone && white.inCenter('w') ? 1 : 0
        const actual = targets(white.chess, from, piece, levels, hot)
        const reflected = targets(black.chess, opposite, twin, levels, hot)
        const a = expected(first, second)
        const b = expected(second, first)
        assert.equal(actual.size, new Set([...a, ...b]).size, label)
        assert.equal(reflected.size, actual.size, label)
        for (const [to, id] of actual) {
          assert.ok((id === first.id && a.has(to)) || (id === second.id && b.has(to)), label + ' to ' + to)
          assert.equal(reflected.get(mirror(to)), id, label)
          assert.match(to, /^[a-h][1-8]$/, label)
          assert.equal(white.chess.get(to), undefined, label)
          if (piece.type === 'p') assert.notEqual(to[1], '8', label)
        }
      }
    }
  }
})

test('both picks add time at every level, with field bonuses only while held', () => {
  for (const layout of [allFields, noFields]) {
    for (const game of boards(layout)) {
      for (const [first, second, levels] of pairs()) {
        game.levels[game.turn] = levels
        const bonus = ({ id, field }) =>
          field && layout === noFields ? 0 : levels[id] * (id === 'zone' ? 4 : 2)
        assert.equal(game.seconds, 30 + bonus(first) + bonus(second), JSON.stringify(levels))
        assert.equal(game.secondsFor(game.turn === 'w' ? 'b' : 'w'), 30)
      }
    }
  }
})

test('no pair or level lets a pinned knight expose its king, for either color', () => {
  for (const game of boards('2r4k/8/8/8/8/2N5/8/2K5')) {
    const from = game.turn === 'w' ? 'c3' : 'c6'
    for (const [, , levels] of pairs()) {
      game.levels[game.turn] = levels
      for (const { to } of game.moves(from)) assert.equal(to[0], 'c', JSON.stringify(levels))
    }
  }
})

test('a stacked draft reports exactly the new playable destinations for every upgrade', () => {
  for (const game of boards(allFields)) {
    const side = game.turn
    const pieces = game.chess.board().flat().filter(p => p?.color === side)
    const moves = () => pieces.flatMap(p => game.moves(p.square))
    const key = m => m.from + m.to
    for (const level of [0, 1, 2]) {
      const levels = Object.fromEntries(perks.map(p => [p.id, level]))
      game.levels[side] = levels
      game.pending = false
      const before = new Set(moves().map(key))
      game.pending = true
      const options = game.draftOptions()
      assert.equal(options.length, perks.length)
      for (const option of options) {
        game.levels[side] = { ...levels }
        game.pending = true
        assert.ok(game.pick(option.id))
        const added = moves().filter(m => !before.has(key(m)))
        const label = side + ' ' + option.id + ' ' + option.level
        assert.deepEqual(option.moves, added, label)
        assert.equal(option.added, new Set(added.map(key)).size, label)
        assert.equal(game.seconds, option.secondsAfter, label)
      }
    }
  }
})
