import { Chess } from 'chess.js'

export const perks = [
  {
    id: 'moon',
    name: 'Moonwalk',
    description: 'Pawns step back through empty squares. +1 range (max 3) and +2s per pick.',
  },
  {
    id: 'ghost',
    name: "Can't See Me",
    description: 'Knights also slide like rooks to empty squares. +1 range (max 3), +2s per pick.',
  },
  {
    id: 'zone',
    name: 'Hot Zone',
    description: 'Hold d4, d5, e4 or e5. +1 range to unlocked perks, +4s per pick.',
  },
]

const center = ['d4', 'd5', 'e4', 'e5']
const value = { p: 1, n: 3, b: 3, r: 5, q: 9 }
const files = 'abcdefgh'
const steps = [[0, 1], [0, -1], [1, 0], [-1, 0]]
const other = color => color === 'w' ? 'b' : 'w'

// Moonwalk can put a pawn on its own back rank, outside standard FEN rules.
// Only skip validation for positions the game itself has produced.
function copyBoard(chess) {
  return new Chess(chess.fen(), { skipValidation: true })
}

export class Game {
  levels = { w: {}, b: {} }
  pending = false
  result = null
  #positions = new Map()

  constructor(fen) {
    this.chess = new Chess(fen)
    this.#finishTurn()
  }

  get turn() {
    return this.chess.turn()
  }

  inCenter(side) {
    return center.some(square => this.chess.get(square)?.color === side)
  }

  get seconds() {
    return this.secondsFor(this.turn)
  }

  secondsFor(side) {
    const { moon = 0, ghost = 0, zone = 0 } = this.levels[side]
    return Math.min(60, 30 + 2 * (moon + ghost) + (this.inCenter(side) ? 4 * zone : 0))
  }

  #specialMoves(from, levels = this.levels[this.turn]) {
    const piece = this.chess.get(from)
    if (piece?.color !== this.turn) return []
    const level = piece.type === 'p' ? levels.moon : piece.type === 'n' ? levels.ghost : 0
    if (!level) return []
    const range = Math.min(3, level + (levels.zone && this.inCenter(this.turn) ? 1 : 0))
    const directions = piece.type === 'p' ? [[0, this.turn === 'w' ? -1 : 1]] : steps

    const moves = []
    for (const [dx, dy] of directions) {
      for (let distance = 1; distance <= range; distance++) {
        const file = files[files.indexOf(from[0]) + dx * distance]
        const rank = Number(from[1]) + dy * distance
        if (!file || rank < 1 || rank > 8) break
        const to = file + rank
        if (this.chess.get(to)) break
        const board = copyBoard(this.chess)
        board.remove(from)
        board.put(piece, to)
        if (!board.isCheck()) moves.push({ from, to, board })
      }
    }
    return moves
  }

  #choices(from) {
    if (this.result || this.pending || this.chess.get(from)?.color !== this.turn) return []
    return this.chess.moves({ square: from, verbose: true }).concat(this.#specialMoves(from))
  }

  moves(from) {
    return this.#choices(from).map(({ to, promotion }) =>
      promotion ? { from, to, promotion } : { from, to })
  }

  move(from, to, promotion = 'q') {
    const choice = this.#choices(from)
      .find(move => move.to === to && (!move.promotion || move.promotion === promotion))
    if (!choice) return false
    let san, captured
    if (choice.board) {
      const pawn = this.chess.get(from).type === 'p'
      san = (pawn ? '' : 'N') + from + '-' + to
      this.#pass(choice.board, pawn)
    } else {
      const move = this.chess.move(choice)
      captured = move.captured
      san = move.san.replace(/[+#]$/, '')
    }
    this.#finishTurn(Boolean(captured))
    // Standard SAN cannot account for a perk that makes check escapable.
    if (this.chess.isCheck()) san += this.result?.endsWith('checkmate') ? '#' : '+'
    return captured ? { from, to, san, captured } : { from, to, san }
  }

  pick(id) {
    if (!this.pending || !perks.some(perk => perk.id === id)) return false
    const levels = this.levels[this.turn]
    levels[id] = (levels[id] || 0) + 1
    this.pending = false
    this.#checkForMate()
    return true
  }

  #loss(reason) {
    const winner = this.turn === 'w' ? 'Black' : 'White'
    this.result = winner + ' wins by ' + reason
  }

  #hasSpecial(levels) {
    return this.chess.board().flat().some(piece =>
      piece?.color === this.turn && this.#specialMoves(piece.square, levels).length > 0)
  }

  #checkForMate(capture = false) {
    if (!(this.chess.isCheckmate() || this.chess.isStalemate()) || this.#hasSpecial()) return
    // Test each possible pick independently. Only a single upgrade is available.
    const levels = this.levels[this.turn]
    if (capture && perks.some(({ id }) =>
      this.#hasSpecial({ ...levels, [id]: (levels[id] || 0) + 1 }))) return
    if (this.chess.isCheck()) this.#loss('checkmate')
    else this.result = 'Draw by stalemate'
  }

  #finishTurn(capture = false) {
    // Board edits reset chess.js history. Keep the repetition count across them.
    const key = this.chess.fen().split(' ').slice(0, 4).join(' ')
    const count = (this.#positions.get(key) || 0) + 1
    this.#positions.set(key, count)
    this.#checkForMate(capture)
    if (this.result) return
    if (this.chess.isInsufficientMaterial()) this.result = 'Draw by insufficient material'
    else if (this.chess.isDrawByFiftyMoves()) this.result = 'Draw by fifty-move rule'
    else if (count >= 3) this.result = 'Draw by repetition'
    else this.pending = capture
  }

  // Advance a nonstandard move. Rights reflect any lost rook and en passant expires.
  #pass(board, resetHalfMoves) {
    const [layout, turn, rights, , half, full] = board.fen().split(' ')
    const next = [layout, other(turn), rights, '-', resetHalfMoves ? 0 : Number(half) + 1,
      Number(full) + (turn === 'b' ? 1 : 0)]
    this.chess.load(next.join(' '), { skipValidation: true })
  }

  get victim() {
    if (this.pending || this.result || this.chess.isCheck()) return null
    // Resolve ties from the player's own home rank, then from file a.
    const direction = this.turn === 'w' ? 1 : -1
    const candidates = this.chess.board().flat()
      .filter(piece => piece?.color === this.turn && piece.type !== 'k')
      .sort((a, b) => value[a.type] - value[b.type] || direction * (a.square[1] - b.square[1]) ||
        files.indexOf(a.square[0]) - files.indexOf(b.square[0]))
    const [enemyKing] = this.chess.findPiece({ color: other(this.turn), type: 'k' })
    for (const { square } of candidates) {
      const board = copyBoard(this.chess)
      board.remove(square)
      if (!board.isCheck() && !board.isAttacked(enemyKing, this.turn)) return square
    }
    return null
  }

  expire() {
    if (this.pending || this.result) return null
    const victim = this.victim
    if (!victim) {
      this.#loss('timeout')
      return null
    }
    this.chess.remove(victim)
    this.#pass(this.chess, true)
    this.#finishTurn()
    return victim
  }
}
