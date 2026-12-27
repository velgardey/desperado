import { fieldSquares } from './powers.js'

export function example(id, level = 1, side = 'w') {
  const distance = ['one square', 'two squares', 'three squares'][level - 1]
  const pipes = 5 - level
  const orient = (square) => (side === 'w' ? square : square[0] + (9 - square[1]))

  function move(piece, from, to, caption, mode = 'slide', extras = []) {
    return {
      from: orient(from),
      to: orient(to),
      piece,
      caption,
      mode,
      extras: extras.map(([piece, square]) => ({ piece, square: orient(square) })),
      field: fieldSquares(id, side, level),
    }
  }

  switch (id) {
    case 'moon':
      return move('p', 'd6', 'd' + (6 - level), `The pawn retreats ${distance}.`)
    case 'ghost':
      return move('n', 'd3', 'd' + (3 + level), `The knight slides ${distance} straight ahead.`)
    case 'titan':
      return move(
        'r',
        'c4',
        ['e4', 'f4', 'g4'][level - 1],
        `The rook jumps the pawn and lands ${distance} beyond it.`,
        'jump',
        [['p', 'd4']],
      )
    case 'force':
      return move('b', 'e6', 'e' + (6 - level), `The bishop slides ${distance} toward its king.`, 'slide', [
        ['k', 'e2'],
      ])
    case 'micro':
      return move('p', 'c4', ['d4', 'e4', 'f4'][level - 1], `The pawn shifts ${distance} sideways.`)
    case 'doom':
      return move('r', 'c3', ['d4', 'e5', 'f6'][level - 1], `The rook slides ${distance} diagonally.`)
    case 'blink':
      return move(
        'b',
        'b2',
        ['d4', 'e5', 'f6'][level - 1],
        `The bishop jumps diagonally and lands ${distance} past the pawn.`,
        'jump',
        [['p', 'c3']],
      )
    case 'wing':
      return move(
        'n',
        'c3',
        'c' + (4 + level),
        `The knight jumps ${level + 1} squares straight over the pawn.`,
        'jump',
        [['p', 'c4']],
      )
    case 'crown':
      return move('q', 'c4', 'd6', 'The queen jumps two squares forward and one sideways.', 'jump')
    case 'dash':
      return move('p', 'e4', 'e6', 'The pawn advances two squares from the center.')
    case 'zone':
      return move(
        'p',
        'f6',
        'f4',
        'Holding the center lets the pawn Moonwalk two squares instead of one.',
        'slide',
        [['n', 'd4']],
      )
    case 'ice':
      return move(
        'b',
        'c5',
        ['d5', 'e5', 'f5'][level - 1],
        `The bishop slides ${distance} sideways from the ice.`,
      )
    case 'warp':
      return move(
        'r',
        'a' + pipes,
        'h' + pipes,
        'The rook skips the pawn and exits on the opposite edge.',
        'warp',
        [['p', 'd' + pipes]],
      )
    case 'castle':
      return move('b', 'd2', 'd' + (2 + level), `The bishop slides ${distance} forward from home.`)
    case 'storm':
      return move(
        'p',
        'c3',
        ['d4', 'e5', 'f6'][level - 1],
        `The pawn advances ${distance} diagonally without capturing.`,
      )
  }
}
