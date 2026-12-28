import { perks } from './engine.js'

export const pickSeconds = 45
const fields = new Set(perks.filter(perk => perk.field).map(perk => perk.id))

// Give priority to real moves and setup options. A clock-only repeat can still
// be useful, but cannot displace an upgrade at the time cap.
function viable(options) {
  const useful = options.filter(o => !o.outcome && !o.missing && !(o.timeOnly && !o.secondsAdded))
  return useful.length ? useful : options
}

function deal(game, random, legacy) {
  const remaining = game.draftOptions()
  const offer = []
  function take(candidates) {
    const pool = candidates.length ? candidates : remaining
    const choice = pool[Math.floor(random() * pool.length)]
    offer.push(choice)
    remaining.splice(remaining.indexOf(choice), 1)
  }

  if (remaining.length) {
    const pool = legacy ? remaining : viable(remaining)
    const preferred = game.chess.isInsufficientMaterial()
      ? pool.filter(o => !o.outcome)
      : pool.filter(o => o.added > 0)
    take(preferred.length ? preferred : pool)
  }
  if (remaining.length) {
    const pool = legacy ? remaining : viable(remaining)
    const other = pool.filter(o => fields.has(o.id) !== fields.has(offer[0].id))
    take(other.length ? other : pool)
  }
  if (remaining.length) take(legacy ? remaining : viable(remaining))

  for (let i = offer.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    ;[offer[i], offer[j]] = [offer[j], offer[i]]
  }
  // The online deadline selects the first card. Keep a way out when one exists.
  if (!legacy && offer[0]?.outcome) {
    const rescue = offer.findIndex(option => !option.outcome)
    if (rescue >= 0) [offer[0], offer[rescue]] = [offer[rescue], offer[0]]
  }
  return offer.map(option => option.id)
}

export function rollOffer(game, random = Math.random) {
  return deal(game, random, false)
}

// Preserve the deterministic order for pending captures from before saved offers.
export function legacyOffer(game) {
  return deal(game, () => 0, true)
}
