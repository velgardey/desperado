// All powers are permanent for the side that picked them. Extra moves never
// capture or extend attack maps. A level adds clock time even at a range cap.
const slide = '+1 range per repeat, max 3 squares.'
const leap = '+1 range per repeat, max 4 squares.'
const fixed = 'Fixed range. Repeat for time.'

function power(id, piece, name, description, upgrade, combo) {
  return { id, piece, name, description, upgrade: upgrade + ' +2s per level.', combo, max: 3, field: false }
}

function field(id, name, description, upgrade, combo) {
  const bonus = id === 'zone' ? 4 : 2
  return { id, name, description, upgrade: upgrade + ' +' + bonus + 's per level while held.',
    combo, max: 3, field: true }
}

export const perks = [
  power('moon', 'p', 'Moonwalk', 'Pawns slide back one square.', slide,
    'Retreat onto an Ice Age square to set up a sideways slide.'),
  power('ghost', 'n', "Can't See Me", 'Knights slide one square along a rank or file.', slide,
    'Hold the center with Hot Zone to slide two and block a check.'),
  power('titan', 'r', 'Titan Snap', 'Rooks jump an adjacent piece in a straight line and land just beyond it.', leap,
    'Vault your pawn, then use Iron Hex to change files.'),
  power('force', 'b', 'Force Pull', 'Bishops slide one square along a rank or file toward your king.', slide,
    'Pull a bishop onto a Fort Knox square to open a forward slide.'),
  power('micro', 'p', 'Micro Shift', 'Pawns slide sideways one square.', slide,
    'Shift to an open file before using Fast Forward.'),
  power('doom', 'r', 'Iron Hex', 'Rooks slide one square diagonally.', slide,
    'Step onto the edge, then take Warp Pipes across the board.'),
  power('blink', 'b', 'Blink Drive', 'Bishops jump an adjacent piece diagonally and land just beyond it.', leap,
    'Jump your pawn from a Fort Knox square and land up to three away.'),
  power('wing', 'n', 'Air Jordan', 'Knights jump two squares along a rank or file.', leap,
    'Jump a pawn to reach a pipe on the edge.'),
  power('crown', 'q', 'Royal Flush', 'Queens can jump like knights.', fixed,
    'Jump onto d4 to activate Hot Zone for your team.'),
  power('dash', 'p', 'Fast Forward', 'Pawns can advance two clear squares, stopping short of promotion. En passant applies.', fixed,
    'Race onto a long diagonal to use Thunder Road.'),
  field('zone', 'Hot Zone', 'Hold d4, d5, e4 or e5 for +1 range to all scalable powers and fields.', 'Range bonus applies once.',
    'Combine with Ice Age to retreat three squares with one Moonwalk.'),
  field('ice', 'Ice Age', 'From files c and f, any piece except a king can slide sideways one square.', slide,
    'Slide a pawn onto a long diagonal to unlock Thunder Road.'),
  field('warp', 'Warp Pipes', 'Jump between files a and h on ranks 4 and 5. Kings excluded.', 'Level 2 adds ranks 3 and 6. Level 3 adds 2 and 7.',
    'Move a rook across a blocked rank, then jump with Titan Snap.'),
  field('castle', 'Fort Knox', 'Bishops and knights on your back two ranks can slide forward one square.', slide,
    'Develop a bishop straight ahead, then jump a blocker with Blink Drive.'),
  field('storm', 'Thunder Road', 'From either long diagonal, pawns and knights slide one square diagonally forward.', slide,
    'Hold e4 with Hot Zone to cross two diagonally in one turn.'),
]

export const center = ['d4', 'd5', 'e4', 'e5']
const files = 'abcdefgh'
const ranks = [1, 2, 3, 4, 5, 6, 7, 8]
const onRanks = numbers => numbers.flatMap(rank => [...files].map(file => file + rank))
const ice = ranks.flatMap(rank => ['c' + rank, 'f' + rank])
const storm = ranks.flatMap(rank => [files[rank - 1] + rank, files[8 - rank] + rank])
const home = { w: onRanks([1, 2]), b: onRanks([7, 8]) }
const pipes = [1, 2, 3].map(level =>
  ranks.filter(rank => rank >= 5 - level && rank <= 4 + level)
    .flatMap(rank => ['a' + rank, 'h' + rank]))

export function fieldSquares(id, side, level) {
  if (!level) return []
  switch (id) {
    case 'zone': return center
    case 'ice': return ice
    case 'warp': return pipes[Math.min(3, level) - 1]
    case 'castle': return home[side]
    case 'storm': return storm
    default: return []
  }
}

const horizontal = [[1, 0], [-1, 0]]
const straight = [...horizontal, [0, 1], [0, -1]]
const diagonal = [[1, 1], [-1, 1], [1, -1], [-1, -1]]

// This handles geometry only. The engine checks king safety and prefers an
// ordinary move (including en passant) over a power with the same destination.
export function targets(chess, from, piece, levels, hot) {
  const { type, color } = piece
  const x = files.indexOf(from[0])
  const y = Number(from[1])
  const forward = color === 'w' ? 1 : -1
  const promotion = color === 'w' ? 8 : 1
  const moves = new Map()
  const on = id => fieldSquares(id, color, levels[id]).includes(from)
  // Overlapping local fields count once. Hot Zone is a separate global bonus.
  const local = on('ice') || on('warp') || on('castle') || on('storm') ? 1 : 0
  const range = (id, bonus = local) => levels[id] ? Math.min(3, levels[id] + hot + bonus) : 0

  function square(dx, dy) {
    const file = files[x + dx]
    const rank = y + dy
    if (!file || rank < 1 || rank > 8 || (type === 'p' && rank === promotion)) return
    return file + rank
  }

  function land(id, to) {
    if (!to || chess.get(to)) return false
    if (!moves.has(to)) moves.set(to, id)
    return true
  }

  function slideAlong(id, dx, dy, distance, start = 1) {
    for (let d = start; d <= distance; d++) {
      if (!land(id, square(dx * d, dy * d))) break
    }
  }

  function vault(id, directions) {
    if (!levels[id]) return
    for (const [dx, dy] of directions) {
      const adjacent = square(dx, dy)
      if (adjacent && chess.get(adjacent)) slideAlong(id, dx, dy, 1 + range(id), 2)
    }
  }

  if (type === 'p') {
    slideAlong('moon', 0, -forward, range('moon'))
    for (const [dx] of horizontal) slideAlong('micro', dx, 0, range('micro'))
    const middle = square(0, forward)
    if (levels.dash && middle && !chess.get(middle)) land('dash', square(0, 2 * forward))
  }
  if (type === 'n') {
    for (const [dx, dy] of straight) {
      slideAlong('ghost', dx, dy, range('ghost'))
      for (let d = 2; d <= 1 + range('wing'); d++) land('wing', square(dx * d, dy * d))
    }
  }
  if (type === 'r') {
    vault('titan', straight)
    for (const [dx, dy] of diagonal) slideAlong('doom', dx, dy, range('doom'))
  }
  if (type === 'b') {
    if (levels.force) {
      const [king] = chess.findPiece({ type: 'k', color })
      const dx = files.indexOf(king[0]) - x
      const dy = Number(king[1]) - y
      slideAlong('force', Math.sign(dx), 0, Math.min(Math.abs(dx), range('force')))
      slideAlong('force', 0, Math.sign(dy), Math.min(Math.abs(dy), range('force')))
    }
    vault('blink', diagonal)
  }
  if (type === 'q' && levels.crown) {
    for (const [dx, dy] of diagonal) {
      land('crown', square(2 * dx, dy))
      land('crown', square(dx, 2 * dy))
    }
  }

  if (on('ice')) {
    for (const [dx] of horizontal) slideAlong('ice', dx, 0, range('ice', 0))
  }
  if (on('warp')) land('warp', (x === 0 ? 'h' : 'a') + y)
  if (on('castle') && (type === 'b' || type === 'n')) {
    slideAlong('castle', 0, forward, range('castle', 0))
  }
  if (on('storm') && (type === 'p' || type === 'n')) {
    for (const [dx] of horizontal) slideAlong('storm', dx, forward, range('storm', 0))
  }
  return moves
}
