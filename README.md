# Blitzbreak

[Deploy on Render with Neon](DEPLOY.md) · [Render Blueprint](render.yaml)

Mobile-first chess for two players. Play on one device, challenge a friend or find an online opponent.
Checkmate wins. Castling, promotion, en passant, stalemate and automatic draw rules apply.

## Play together

- **Local play** — Tap a piece and a marked square, or drag. Flip the board to change seats. Pause to see moves or restart. Reloading ends an unfinished local match.
- **Quick match** — Sign in and select **Quick match**. Stay on the search screen. The server pairs two waiting players, assigns colors at random and starts the clock. Select **Cancel search** to leave. If pairing already happened, the board opens. Unmatched entries expire after 12 seconds without contact.
- **Profile** — Select your account, choose one of 12 pixel portraits, then select **Save avatar**. Friends and opponents can see your choice.
- **Room codes** — Open the same server on both devices. Each player needs a separate account. Select **Create room**. Share the link or the 12-character code. The guest selects **Join room**. The host plays White. The clock starts when Black joins.
- **Friends** — Add a player by username. After acceptance, select **Challenge** for a private room. Only that friend can join. An open room accepts anyone with the code.
- **Reconnect** — Sign in and select **Resume room**. Each account can have one active room. Online clocks run while disconnected. Use the match menu to resign.
- **History** — Select a result to step through moves, explosions and upgrades. The dashboard shows up to 30 recent online games per account and 30 local games per browser. Online statistics cover those recent online games. Local records are shared on the device.

## Board controls

Red brackets mark captures, including the empty landing square for en passant. Dots show ordinary moves and diamonds show power moves. A plus on a portrait shows the material lead. Pawns count as one, knights and bishops as three, rooks as five and queens as nine. Powers have no material value.

Select the pencil to mark squares by tapping or draw arrows by dragging. On desktop you can also use the right mouse button. Repeat a mark to remove it. Select the pencil again or press Escape to clear all marks. The clock keeps running. Marks stay on this device.

## Rules

After a capture, the player who lost a piece chooses one of three random upgrades. Offers favor powers for pieces you still have. They mix powers and fields when possible. Each card shows the new legal moves and extra seconds you get this turn. A warning identifies picks that end the game. Picks stay active for that side. An effect stops appearing at level three.

Use **Preview** on a card to see a new legal move on your board. If the pick adds no move now, **Example only** shows a sample position. Both use the offered level. Select **Back to choices** or press Escape to return without picking. The choice timer continues during a preview and while you inspect the board. In **Power-ups**, change the level to compare moves. Select **Replay** to watch again.

The captured piece breaks apart before the choices appear. Enable reduced motion in your system settings to skip this animation. Select **View board** to check the position. Reopen the same cards with **Pick power-up**. Both modes give you a separate 45-second choice clock. At zero, the game selects the first card and starts the turn clock. If a new offer includes a way to avoid mate or a forced draw, the game puts a safe pick first. Reconnecting online keeps the same cards and deadline.

Hover, focus or tap a slot to read its effect and watch an example at the current level. The board highlights matching pieces or field squares. View the field status to see if you hold its time bonus. Each player can collect all 15 effects. The row expands on desktop. Use the mouse wheel, arrow buttons or a swipe to see more slots. Select the power count for the full list and combo tips. Search the Power-ups page by name or piece. In a replay, use the left and right arrow keys to step through events. The browser saves your sound setting.

An upgrade adds movement options. Extra moves need an empty destination and cannot capture. They never change attack squares. Only a normal move can promote a pawn. Check still requires a legal reply. If an upgrade can save the king after a capture, the player can pick it before mate is final.

| Power | First level |
| --- | --- |
| Moonwalk | Slide a pawn back one square. Return to the start rank for a new two-step. |
| Can't See Me | Slide a knight one square along a rank or file. |
| Titan Snap | Vault a rook over one adjacent piece along a rank or file. |
| Force Pull | Slide a bishop one square toward your king along a rank or file. |
| Micro Shift | Slide a pawn one square sideways. |
| Iron Hex | Slide a rook one square diagonally. |
| Blink Drive | Vault a bishop diagonally over one adjacent piece. |
| Air Jordan | Jump a knight two squares along a rank or file. |
| Royal Flush | Jump a queen like a knight. |
| Fast Forward | Advance a pawn two clear squares before promotion. En passant applies. |

Each power level adds two seconds. Repeats add one square of range to slides and jumps, up to three for slides and four for jumps. Royal Flush and Fast Forward have fixed range. Their repeats add time only.

| Field | Effect |
| --- | --- |
| Hot Zone | Hold d4, d5, e4 or e5. Add one square to scalable powers and field slides. |
| Ice Age | From file c or f, slide any piece except the king sideways. |
| Warp Pipes | Cross between files a and h on ranks 4 and 5. Level two adds ranks 3 and 6. Level three adds ranks 2 and 7. Kings excluded. |
| Fort Knox | From your first two ranks, slide bishops and knights forward. |
| Thunder Road | From a long diagonal, slide pawns and knights diagonally forward. |

Hold a field with any friendly piece for two extra seconds per level, or four for Hot Zone. Hot Zone repeats add time only. Field slides start at one square. They gain one square per repeat. Start on an owned field other than Hot Zone for one extra square of range on scalable piece powers. Overlapping local fields grant this bonus once. Hot Zone stacks with that bonus. The same three-square slide and four-square jump limits apply after all bonuses. Each destination counts once. Normal moves take priority.

For example, hold d4 with Hot Zone and put a pawn on c5 with Ice Age and Moonwalk. If the path is clear, that pawn can retreat to c2. Micro Shift can move it to an open file on a later turn.

## Clock

The bar under the active player shows time left. Each turn lasts 30 seconds plus bonuses, up to 60 seconds. In the last five seconds the bar turns red and the board marks the piece at risk. At zero, the indicated piece explodes. The turn ends. No pick.
The game selects the lowest-value piece that leaves both kings safe. Resolve ties from the player's home rank, then file A to H.
Timeout in check or without a safe piece loses the game.

## Development

Use Node.js 24. Run from the repository root.

```sh
npm ci
npm run dev
```

Run the following checks. The browser suites use system Chromium or Playwright Chromium. If needed, install it with `npx playwright install chromium`.

```sh
npm test
npm run build
npm run smoke
npm run online
```

## Database and production server

The [deployment guide](DEPLOY.md) covers Render, Neon, secret setup and verification.
Use Node.js 24.11 or later in the 24.x line. Serve both the built client and API with the same process.

```sh
npm ci --include=dev
npm run build
npm start
```

The server binds to `0.0.0.0` on `PORT` (default 3000). Put it behind HTTPS for internet access.
Use `DATABASE_URL` for PostgreSQL. For local testing copy `.env.example` to `.env`, set a development URL, then use `node --env-file=.env server.js`. Render injects environment variables directly.
The application uses a pool of up to five PostgreSQL connections. It uses database transactions and row locks to handle concurrent moves and recover deadlines after a restart.

Without a URL, local development uses SQLite at `~/.blitzbreak/arena.sqlite`. Set `BLITZ_DB` to another absolute path outside the checkout if needed. When `RENDER=true` or `BLITZ_REQUIRE_POSTGRES=true`, the standalone server requires PostgreSQL. Account passwords use salted scrypt hashes. Sessions use 30-day HTTP-only cookies. There is no email verification or password recovery.

### PostgreSQL verification

Set `TEST_DATABASE_URL` in the shell to a **disposable** PostgreSQL database. Keep it separate from `DATABASE_URL`. Tests create accounts and matches and exercise deadline recovery. Run `npm test` and `npm run build && npm run online`. Without this test URL, the PostgreSQL integration test is skipped and the two-player browser test runs against in-memory SQLite. Tests never use the production URL as a fallback.
