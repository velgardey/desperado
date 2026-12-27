// Movement caps include both field bonuses. Vault range counts the blocker.
const slide = { start: 1, cap: 3 }
const leap = { start: 2, cap: 4 }
export const turnCap = 60

export function distance(rule, level, bonus = 0) {
  return Math.min(rule.cap, rule.start + level - 1 + bonus)
}
const span = n => (n === 1 ? 'one square' : 'up to ' + n + ' squares')
const jump = n => (n === 2 ? '2 squares' : '2–' + n + ' squares')

function effect(id, piece, name, rule, describe, combo) {
  const field = !piece
  const seconds = id === 'zone' ? 4 : 2
  const repeat = rule
    ? '+1 range per level, max ' + rule.cap + '.'
    : id === 'warp'
      ? 'Each level opens two more ranks.'
      : id === 'zone'
        ? 'Repeat for time only. Range stays +1.'
        : 'Fixed move. Repeat for time only.'
  const upgrade = repeat + ' +' + seconds + 's per level' + (field ? ' while held.' : '.')
  const at = level => describe(rule ? distance(rule, level) : level)
  return { id, piece, name, rule, seconds, at, description: at(1), upgrade, combo, max: 3, field }
}

export const perks = [
  effect(
    'moon',
    'p',
    'Moonwalk',
    slide,
    n => 'Pawns slide back ' + span(n) + '.',
    'On file c or f, Ice Age adds one square of retreat, up to three. Slide sideways on a later turn.',
  ),
  effect(
    'ghost',
    'n',
    "Can't See Me",
    slide,
    n => 'Knights slide ' + span(n) + ' along a rank or file.',
    'Hold Hot Zone to slide a knight two squares along a clear file and block a check.',
  ),
  effect(
    'titan',
    'r',
    'Titan Snap',
    leap,
    n => 'Rooks jump one adjacent piece along a rank or file. Move ' + jump(n) + ' in total.',
    'Jump your pawn, then use Iron Hex on a later turn to change files diagonally.',
  ),
  effect(
    'force',
    'b',
    'Force Pull',
    slide,
    n => 'Bishops slide ' + span(n) + ' along a rank or file toward your king.',
    'Pull a bishop onto file c or f. Ice Age then lets it slide away from your king.',
  ),
  effect(
    'micro',
    'p',
    'Micro Shift',
    slide,
    n => 'Pawns slide sideways ' + span(n) + '.',
    'Shift past a blocked file. On your next turn, use Fast Forward on a clear file.',
  ),
  effect(
    'doom',
    'r',
    'Iron Hex',
    slide,
    n => 'Rooks slide ' + span(n) + ' diagonally.',
    'Step onto an open Warp Pipes entrance. Cross a blocked rank next turn.',
  ),
  effect(
    'blink',
    'b',
    'Blink Drive',
    leap,
    n => 'Bishops jump one adjacent piece diagonally. Move ' + jump(n) + ' in total.',
    'Start on Fort Knox to jump a pawn and land three squares away.',
  ),
  effect(
    'wing',
    'n',
    'Air Jordan',
    leap,
    n => 'Knights jump ' + jump(n) + ' along a rank or file. They can clear blockers.',
    'Jump to the edge on rank 4 or 5. Use Warp Pipes next turn to switch sides.',
  ),
  effect(
    'crown',
    'q',
    'Royal Flush',
    null,
    () => 'Queens jump like knights to empty squares.',
    'Jump onto d4 to activate Hot Zone. Your other powers can gain range next turn.',
  ),
  effect(
    'dash',
    'p',
    'Fast Forward',
    null,
    () => 'Pawns advance two clear squares before promotion. En passant applies.',
    'Reach a long diagonal in one move. Thunder Road then lets you advance diagonally.',
  ),
  effect(
    'zone',
    null,
    'Hot Zone',
    null,
    () => 'Hold d4, d5, e4 or e5 for +1 range on scalable moves.',
    'Hold the center and use Moonwalk from an Ice Age file to retreat three squares at level one.',
  ),
  effect(
    'ice',
    null,
    'Ice Age',
    slide,
    n => 'From files c and f, any piece except a king can slide sideways ' + span(n) + '.',
    'Slide a pawn from c4 to d4. Thunder Road opens a diagonal advance next turn.',
  ),
  effect(
    'warp',
    null,
    'Warp Pipes',
    null,
    n =>
      'Jump between files a and h on ranks ' +
      (n === 1 ? '4 and 5' : 5 - n + '–' + (4 + n)) +
      '. Kings excluded.',
    'A rook on a pipe can use Titan Snap to vault an adjacent piece and land three squares away.',
  ),
  effect(
    'castle',
    null,
    'Fort Knox',
    slide,
    n => 'Bishops and knights on your back two ranks slide forward ' + span(n) + '.',
    'Start a knight on your back rank. Air Jordan can now clear two blockers.',
  ),
  effect(
    'storm',
    null,
    'Thunder Road',
    slide,
    n => 'From a long diagonal, pawns and knights slide ' + span(n) + ' diagonally forward.',
    'A pawn on e4 holds Hot Zone and can slide two squares diagonally with Thunder Road.',
  ),
]

export const perkById = new Map(perks.map(p => [p.id, p]))

export function levelTime(perk, level) {
  return '+' + perk.seconds * level + 's per turn' + (perk.field ? ' while held.' : '.')
}

export function levelText(perk, level) {
  return perk.at(level) + ' ' + levelTime(perk, level)
}

export const center = ['d4', 'd5', 'e4', 'e5']
const files = 'abcdefgh'
const ranks = [1, 2, 3, 4, 5, 6, 7, 8]
const onRanks = numbers => numbers.flatMap(rank => [...files].map(file => file + rank))
const ice = ranks.flatMap(rank => ['c' + rank, 'f' + rank])
const storm = ranks.flatMap(rank => [files[rank - 1] + rank, files[8 - rank] + rank])
const home = { w: onRanks([1, 2]), b: onRanks([7, 8]) }
const pipes = [1, 2, 3].map(level =>
  ranks.filter(rank => rank >= 5 - level && rank <= 4 + level).flatMap(rank => ['a' + rank, 'h' + rank]),
)

export function fieldSquares(id, side, level) {
  if (!level) return []
  switch (id) {
    case 'zone':
      return center
    case 'ice':
      return ice
    case 'warp':
      return pipes[Math.min(3, level) - 1]
    case 'castle':
      return home[side]
    case 'storm':
      return storm
    default:
      return []
  }
}

const horizontal = [
  [1, 0],
  [-1, 0],
]
const straight = [...horizontal, [0, 1], [0, -1]]
const diagonal = [
  [1, 1],
  [-1, 1],
  [1, -1],
  [-1, -1],
]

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
  const range = (id, bonus = local) =>
    levels[id] ? distance(perkById.get(id).rule, levels[id], hot + bonus) : 0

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
      if (adjacent && chess.get(adjacent)) slideAlong(id, dx, dy, range(id), 2)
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
      for (let d = 2; d <= range('wing'); d++) land('wing', square(dx * d, dy * d))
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
