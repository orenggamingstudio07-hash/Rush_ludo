# LUDO 30X — Phase 2 Decision Closure & Remaining Sign-Off Items

> [!NOTE]
> Following the visual board specification (`media_1798546396515_99498510.jpg`) and the mathematically audited ruleset in [LUDO_30X_PROPOSED_GAME_RULES.md](./LUDO_30X_PROPOSED_GAME_RULES.md), all board-layout items (`#1–#5` previously open) are **resolved**. Only product/operator sign-offs remain before Phase 3 database & backend coding begins.

---

## 1. Closed & Resolved Items (Phase 2 Defaults Proposed)

| # | Item | Resolution in Phase 2 Spec | Document Reference |
| :--- | :--- | :--- | :--- |
| 1 | **Board Artwork & Tiles** | **Resolved:** Exact 4-corner + 4-arm + Center Crown layout fixed from `media_1798546396515_99498510.jpg`. | [LUDO_30X_SCREENSHOT_ANALYSIS.md](./LUDO_30X_SCREENSHOT_ANALYSIS.md) |
| 2 | **Round Mode** | **Resolved (Proposed Default):** Shared multiplayer continuous round per `tableId` (`BETTING_OPEN -> BETTING_LOCKED -> ROLLING -> SETTLING -> RESULT`, `15s` betting window). | [LUDO_30X_PROPOSED_GAME_RULES.md](./LUDO_30X_PROPOSED_GAME_RULES.md#L168-L185) |
| 3 | **Bet Targets & Multi-Color Bets** | **Resolved (Proposed Default):** Players bet on `RED`, `GREEN`, `BLUE`, `YELLOW` corner zones; multi-zone bets in the same round supported via `selections[]` (bounded by per-color max and table exposure cap). | [LUDO_30X_PROPOSED_GAME_RULES.md](./LUDO_30X_PROPOSED_GAME_RULES.md#L129-L133) |
| 4 | **Dice, Tiles, Star, Crown `30X` Math** | **Resolved (Model 1 Recommended):** Uniform 4-zone draw + 2 fair `SecureRandom` dice (`144` states); `30.0x` Crown on `Z==C` & `(6,6)`; `2.0x`/`1.1x`/`0.9x`/`0.5x`/Gold Star `1.0x` Refund/Blank `0.0x`; `95.3472%` RTP (`4.6528%` house edge). | [LUDO_30X_PROPOSED_GAME_RULES.md](./LUDO_30X_PROPOSED_GAME_RULES.md#L38-L60) |
| 5 | **Auto Roll Presets & Stop Rules** | **Resolved (Proposed Default):** Presets `5`, `10`, `20`, `unlimited` (session safety cap `500`), server-managed with stop-on-click, insufficient funds, optional stop-on-win, and stop-loss guards. | [LUDO_30X_PROPOSED_GAME_RULES.md](./LUDO_30X_PROPOSED_GAME_RULES.md#L187-L197) |
| 6 | **Join Game vs. Place Bet** | **Resolved (Proposed Default):** Joining a table (`POST /tables/{tableId}/join` or entering `/ludo-30x/`) binds player presence to `ludo30x_table_participants` with zero buy-in charge; wallet is only debited when placing an active round bet (`POST /rounds/{roundId}/bets`). | [backend/openapi/ludo30x.json](../../backend/openapi/ludo30x.json) |
| 7 | **Manual Roll Control Meaning** | **Clarified:** Because the game uses a **shared table countdown**, `RollDiceButton` triggers server-side dice animations cleanly on schedule OR acts as an optional **client-paced Instant Round table** (`roundMode = INSTANT` vs `SHARED`) if single-player mode is ever enabled in `Ludo30xConfig`. Shared-table v1 runs `SHARED` mode with server countdown. | [LUDO_30X_DATABASE_AND_API_SPEC.md](./LUDO_30X_DATABASE_AND_API_SPEC.md) |
| 8 | **Deployment Topology** | **Resolved (Recommended):** Modular `com.craft.ludo.ludo30x` package inside `backend/` + dedicated `/ludo-30x/` route in `frontend/` + LUDO 30X tabs/routes inside `admin/` & `admin-backend/`, reusing hardened Phase 1 auth, wallet, Redis, and Atlas MongoDB (`RushLudo`). | [LUDO_30X_PROPOSED_ARCHITECTURE.md](./LUDO_30X_PROPOSED_ARCHITECTURE.md) |
| 9 | **Phase 1 Security Prerequisites** | **Done:** Implemented and verified in commit `df76ddb` (`AdminWalletController`, `BuildDebugController`, `SessionValidate`, DB indexes, `"Real"`→`"Bot"` labels, shared frontend primitives). | Git commit `df76ddb` |

---

## 2. Final 4 Items Awaiting Your Sign-Off (Before Phase 3 Coding)

Unless you instruct otherwise, Phase 3 will proceed using the **Proposed Defaults** below:

| # | Decision Item | Proposed Phase 2 Default | Alternative / Action Needed |
| :--- | :--- | :--- | :--- |
| **Q1** | **Canonical Math Model** | **Model 1** (Zone + 2 Fair Dice, `95.3472%` RTP, `1/144` Crown `30X`) | Confirm **Model 1** vs Model 2 (`95.3241%` RTP, 3 dice, global Crown). |
| **Q2** | **Default Betting Limits (INR / Coins)** | `chipValues: [10, 50, 100, 500, 1000, 5000]`, `minBet: 10`, `maxBetPerColor: 10000`, `maxTotalBetPerRound: 25000`, `maxPayoutPerBet: 300000`, `maxTableExposure: 5000000`, `bettingSeconds: 15`. | Confirm or adjust amounts/timers for initial `ludo30x_configs` seed. |
| **Q3** | **Operator `gameCode` & `gameId`** | Config-driven via `APP_LUDO30X_GAME_CODE` (default `LUDO30X`) and `APP_LUDO30X_GAME_ID` (distinct from Rush Ludo's `POTLUDO` / `2`). | Confirm exact registered `gameCode` / `gameId` issued by upstream operator before production launch. |
| **Q4** | **Guest/Test vs. Real-Money Gate** | Enable **guest coin mode + staging simulation first**; keep real-money operator settlement disabled via `ludo30x.operatorSettlementEnabled=false` until legal/RNG compliance sign-off. | Confirm staging rollout policy. |
