import assert from 'node:assert/strict'
import test from 'node:test'
import { Game, perks } from './engine.js'
import { example } from './examples.js'

for (const { id, name, max } of perks) {
  test(`${name} shows a legal special move at every level for both sides`, () => {
    for (let level = 1; level <= max; level++) {
      for (const side of ['w', 'b']) {
        const { from, to, piece, extras, field, mode, caption } = example(id, level, side)
        const game = new Game(side === 'w' ? '7k/p7/8/8/8/8/8/K7 w - - 0 1' : 'k7/8/8/8/8/8/P7/7K b - - 0 1')
        for (const { piece: type, square } of [{ piece, square: from }, ...extras]) {
          if (type === 'k') game.chess.remove(side === 'w' ? 'a1' : 'a8')
          assert.equal(game.chess.get(square), undefined)
          assert.ok(game.chess.put({ type, color: side }, square))
        }
        game.levels[side][id] = level
        assert.deepEqual(field, game.fieldSquares(id))
        assert.ok(['slide', 'jump', 'warp'].includes(mode))
        assert.ok(caption)
        const preview = () => game.moves(from).find((move) => move.to === to)
        if (id === 'zone') {
          assert.ok(game.inCenter(side))
          assert.equal(preview(), undefined)
          game.levels[side].moon = 1
          assert.equal(preview()?.perk, 'moon')
          game.chess.remove(extras[0].square)
          assert.equal(preview(), undefined)
        } else {
          assert.equal(preview()?.perk, id, `${side} level ${level}, ${from} to ${to}`)
        }
      }
    }
  })
}
