# Blitzbreak

Mobile-first chess for two players. Play on one device or challenge a friend online.
Checkmate wins. Castling, promotion, en passant, stalemate and automatic draw rules apply.

## Play together

- **Local play** — Tap a piece and a marked square, or drag. Flip the board to change seats. Pause to see moves or restart. Reloading ends an unfinished local match.
- **Online** — Open the same server on both devices. Each player needs a separate account. Select **Create room**. Share the link or the 12-character code. The guest selects **Join room**. The host plays White. The clock starts when Black joins.
- **Friends** — Add a player by username. After acceptance, select **Challenge** for a private room. Only that friend can join. An open room accepts anyone with the code.
- **Reconnect** — Sign in and select **Resume room**. Each account can have one active room. Online clocks run while disconnected. Use the match menu to resign.
- **History** — Select a result to step through moves, explosions and upgrades. The dashboard shows up to 30 recent online games per account and 30 local games per browser. Online statistics cover those recent online games. Local records are shared on the device.

## Rules

After a capture, the player who lost a piece picks an upgrade. No random draws. All picks stay active for that side. Pick up to three levels per effect. The clock stops for a local pick. Online, the first available upgrade applies after 45 seconds.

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

Hold a field with any friendly piece for two extra seconds per level, or four for Hot Zone. Field slides start at one square. They gain one square per repeat. Start on an owned field other than Hot Zone for one extra square of range on scalable piece powers. Overlapping local fields grant this bonus once. Hot Zone stacks with that bonus. Range limits still apply.

For example, hold d4 with Hot Zone and put a pawn on c5 with Ice Age and Moonwalk. If the path is clear, that pawn can retreat to c2. Micro Shift can move it to an open file on a later turn.

## Clock

Each turn lasts 30 seconds plus bonuses, up to 60 seconds. At zero, the indicated piece explodes. The turn ends. No pick.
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

## Host the game

Run one Node process on a persistent host. Use a private database path outside the checkout.
The server serves the web client and the API on the same port. Static hosting alone cannot run online play.

```sh
npm ci
npm run build
PORT=3000 npm start
```

Use the host's network address on a trusted LAN. For internet play, use HTTPS, a reverse proxy that sets X-Forwarded-Proto to https, and access controls appropriate for your group. The login limit is 30 attempts per minute per direct peer. A reverse proxy shares this limit across its users. Use one server process per database so clocks have one owner. Do not run dev and production against the same database at once.

SQLite defaults to `~/.blitzbreak/arena.sqlite`. Set `BLITZ_DB` to an absolute path on a persistent volume to override it. For tests use `:memory:`. Keep database backups private. Accounts use salted scrypt hashes and 30-day session cookies. This version has no password recovery or email verification. The database keeps match event logs for replay. The server validates turns, choices and timers. Clients poll the server and can resume from the recorded events.
