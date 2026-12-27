# Blitzbreak

Mobile browser chess for two players on one device. No network calls during play.
Use the flip button to change sides. Tap or drag to move. Open the book for rules.

## Play

Checkmate wins. Normal moves, promotion, en passant and castling apply.
A capture gives the player who lost a piece one pick. The clock stops for the pick.
All choices stay available. No random rolls.

| Power | Effect | Repeat pick |
| --- | --- | --- |
| Moonwalk | Move a pawn back one square. | +1 range. Each pick adds 2 seconds. |
| Can't See Me | Slide a knight one square along a rank or file. | +1 range. Each pick adds 2 seconds. |
| Hot Zone | Hold d4, d5, e4 or e5. Add one square to both unlocked powers. | Each pick adds 4 seconds while active. Range bonus applies once. |

Extra moves need a clear path and an empty target. Maximum range is three squares.
A pawn can move back to its own back rank. From its start rank it can advance two squares again.
Check center control before the move. For example, one Moonwalk pick plus active Hot Zone
lets a pawn retreat two squares. That turn lasts 36 seconds.

A capture can leave a player in apparent mate. If a pick can save the king, the player gets that choice.
The wrong pick can end the match. A forced mate still wins. Standard draw conditions apply.
The game applies the threefold and fifty-move draws automatically.

## Clock

Each turn gets 30 seconds plus bonuses, up to 60 seconds.
At zero, the indicated piece explodes. The turn ends. No pick.
The game selects the least valuable piece that leaves both kings safe.
For ties, start at the player's home rank, then scan files A to H.
Timeout in check or without a safe piece loses the game.
Use pause to see moves or restart. Reloading ends the match.

## Development

Use Node.js 22.12+ or 24. Run these commands from the project root.

```sh
npm ci
npm run dev
```

Run `npm test` for rules. Run `npm run build` for static files in `dist/`.
Then run `npm run smoke` for the Chromium tests. If system Chromium is absent,
run `npx playwright install chromium` first.
