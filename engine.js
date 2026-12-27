import { Chess } from 'chess.js'
import { center, fieldSquares, perks, targets, turnCap } from './powers.js'

export { perks }

const value = { p: 1, n: 3, b: 3, r: 5, q: 9 }
const files = 'abcdefgh'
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

  fieldSquares(id, side = this.turn) {
    return [...fieldSquares(id, side, this.levels[side][id])]
  }

  secondsFor(side, levels = this.levels[side]) {
    let seconds = 30
    for (const { id, field, seconds: bonus } of perks) {
      const level = levels[id]
      if (!level) continue
      if (field && !fieldSquares(id, side, level).some(s => this.chess.get(s)?.color === side)) continue
      seconds += level * bonus
    }
    return Math.min(turnCap, seconds)
  }

  #specialMoves(from, levels = this.levels[this.turn], ordinary = []) {
    const piece = this.chess.get(from)
    if (piece?.color !== this.turn || piece.type === 'k') return []
    const hot = levels.zone && this.inCenter(this.turn) ? 1 : 0
    const moves = []
    for (const [to, perk] of targets(this.chess, from, piece, levels, hot)) {
      if (ordinary.some(move => move.to === to)) continue
      const board = copyBoard(this.chess)
      board.remove(from)
      board.put(piece, to)
      if (!board.isCheck()) moves.push({ from, to, perk, board })
    }
    return moves
  }

  #choices(from) {
    if (this.result || this.pending || this.chess.get(from)?.color !== this.turn) return []
    const ordinary = this.chess.moves({ square: from, verbose: true })
    return ordinary.concat(this.#specialMoves(from, this.levels[this.turn], ordinary))
  }

  moves(from) {
    return this.#choices(from).map(({ to, promotion, perk }) => {
      if (promotion) return { from, to, promotion }
      return perk ? { from, to, perk } : { from, to }
    })
  }

  move(from, to, promotion = 'q') {
    const choice = this.#choices(from)
      .find(move => move.to === to && (!move.promotion || move.promotion === promotion))
    if (!choice) return false
    let san, captured
    if (choice.board) {
      const { type } = this.chess.get(from)
      san = (type === 'p' ? '' : type.toUpperCase()) + from + '-' + to
      const ep = choice.perk === 'dash' ? from[0] + ((Number(from[1]) + Number(to[1])) / 2) : '-'
      this.#pass(choice.board, type === 'p', ep)
    } else {
      const move = this.chess.move(choice)
      captured = move.captured
      san = move.san.replace(/[+#]$/, '')
    }
    this.#finishTurn(Boolean(captured))
    // Standard SAN cannot account for a perk that makes check escapable.
    if (this.chess.isCheck()) san += this.result?.endsWith('checkmate') ? '#' : '+'
    if (choice.perk) return { from, to, san, perk: choice.perk }
    if (!captured) return { from, to, san }
    const captureSquare = choice.isEnPassant() ? to[0] + from[1] : to
    return { from, to, san, captured, captureSquare }
  }

  canPick(id) {
    const perk = perks.find(p => p.id === id)
    return Boolean(perk && (this.levels[this.turn][id] || 0) < perk.max)
  }

  // Evaluate picks on the current position, without touching live clocks, levels or history.
  draftOptions() {
    if (!this.pending) return []
    const levels = this.levels[this.turn]
    const pieces = this.chess.board().flat().filter(p => p?.color === this.turn && p.type !== 'k')
    const ordinary = this.chess.moves({ verbose: true })
    const options = pieces.map(({square}) => {
      const standard = ordinary.filter(m => m.from === square)
      const before = this.#specialMoves(square, levels, standard)
      return {square, standard, before: new Set(before.map(m => m.to))}
    })
    const trapped = !ordinary.length && options.every(p => !p.before.size)
    const needsEscape = trapped && this.chess.isCheck()
    const seconds = this.seconds
    const lowMaterial = this.chess.isInsufficientMaterial()
    return perks.filter(p => this.canPick(p.id)).map(({id, piece, rule}) => {
      const level = (levels[id] || 0) + 1
      const after = { ...levels, [id]: level }
      const moves = []
      for (const {square, standard, before} of options) {
        for (const move of this.#specialMoves(square, after, standard)) {
          if (!before.has(move.to)) moves.push({ from: square, to: move.to, perk: move.perk })
        }
      }
      const outcome = trapped && !moves.length ? (needsEscape ? 'mate' : 'stalemate')
        : lowMaterial && this.#deadMaterial(false, after) ? 'material' : null
      // A move that leaves a dead position is never playable after the pick.
      if (outcome) moves.length = 0
      const secondsAfter = this.secondsFor(this.turn, after)
      const secondsAdded = secondsAfter - seconds
      const missing = !!piece && !pieces.some(p => p.type === piece)
      const timeOnly = level > 1 && !rule && id !== 'warp'
      return { id, level, added: moves.length, moves, needsEscape, outcome, secondsAfter, secondsAdded, missing, timeOnly }
    })
  }

  pick(id) {
    if (!this.pending || !this.canPick(id)) return false
    const levels = this.levels[this.turn]
    levels[id] = (levels[id] || 0) + 1
    this.pending = false
    this.#checkPosition()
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
    if (capture && perks.some(({ id }) => this.canPick(id) &&
      this.#hasSpecial({ ...levels, [id]: (levels[id] || 0) + 1 }))) return
    if (this.chess.isCheck()) this.#loss('checkmate')
    else this.result = 'Draw by stalemate'
  }

  #checkPosition(capture = false) {
    this.#checkForMate(capture)
    if (!this.result && this.chess.isInsufficientMaterial() && this.#deadMaterial(capture)) {
      this.result = 'Draw by insufficient material'
    }
  }

  #deadMaterial(capture, own = this.levels[this.turn]) {
    // Two or more same-color bishops can still mate if a bishop can
    // change square color. Resolve a potential color-changing pick first.
    const bishops = this.chess.board().flat().filter(piece => piece?.type === 'b')
    const canSwitch = ({ color }) => {
      const drafting = capture && color === this.turn
      const levels = color === this.turn ? own : this.levels[color]
      return ['force', 'ice', 'castle', 'warp'].some(id =>
        levels[id] || (drafting && this.canPick(id)))
    }
    return bishops.length < 2 || !bishops.some(canSwitch)
  }

  #finishTurn(capture = false) {
    // Board edits reset chess.js history. Keep the repetition count across them.
    const key = this.chess.fen().split(' ').slice(0, 4).join(' ')
    const count = (this.#positions.get(key) || 0) + 1
    this.#positions.set(key, count)
    this.#checkPosition(capture)
    if (this.result) return
    if (this.chess.isDrawByFiftyMoves()) this.result = 'Draw by fifty-move rule'
    else if (count >= 3) this.result = 'Draw by repetition'
    else this.pending = capture && perks.some(({ id }) => this.canPick(id))
  }

  // Advance a nonstandard move. Board edits revoke castling rights. Only a fresh dash grants en passant.
  #pass(board, resetHalfMoves, ep = '-') {
    const [layout, turn, rights, , half, full] = board.fen().split(' ')
    const next = [layout, other(turn), rights, ep, resetHalfMoves ? 0 : Number(half) + 1,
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
