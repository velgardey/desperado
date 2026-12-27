import { Game, perks } from './engine.js'

const fields = new Set(perks.filter(perk => perk.field).map(perk => perk.id))

function preferred(game, options) {
  // Same-color bishops may need a color-changing power to prevent a draw,
  // even if other upgrades add moves. Let the engine resolve each candidate.
  if (game.chess.isInsufficientMaterial()) {
    const fen = game.chess.fen()
    return options.filter(({ id }) => {
      const trial = new Game(fen)
      trial.levels = structuredClone(game.levels)
      trial.result = null
      trial.pending = true
      return trial.pick(id) && !trial.result
    })
  }
  // A new legal move is also an escape in apparent mate or stalemate.
  return options.filter(option => option.added > 0)
}

export function rollOffer(game, random = Math.random) {
  const remaining = game.draftOptions()
  const offer = []
  function take(candidates) {
    const pool = candidates.length ? candidates : remaining
    const choice = pool[Math.floor(random() * pool.length)]
    offer.push(choice.id)
    remaining.splice(remaining.indexOf(choice), 1)
  }

  if (remaining.length) take(preferred(game, remaining))
  if (remaining.length) take(remaining.filter(({ id }) => fields.has(id) !== fields.has(offer[0])))
  if (remaining.length) take(remaining)

  // Give each card an equal chance to occupy the automatic pick slot.
  for (let i = offer.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    ;[offer[i], offer[j]] = [offer[j], offer[i]]
  }
  return offer
}

// Only pending captures from before offers were saved need a fallback.
export function legacyOffer(game) {
  return rollOffer(game, () => 0)
}
