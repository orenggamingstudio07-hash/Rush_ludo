# LUDO 30X — Screenshot Analysis

## 1. Screenshot Availability Status (Verified Fact)

> [!IMPORTANT]
> **No LUDO 30X screenshot was attached to the audit request or found anywhere in the repository.**

During the read-only workspace check, all image assets in `e:\Ludo` were inventoried. The only screen mockup present in the repository is `frontend/public/assets/reference.png`, which was visually inspected and confirmed to be a **traditional Ludo "YOU WON!" victory screen** ("You are the Ludo King!", Rank #1, Total Moves 23, Accuracy 87%, Game Time 06:42, Daily Win Bonus) — **not** a LUDO 30X casino-style multiplier screen.

In strict adherence to audit accuracy rules, **no visual layout, tile counts, multiplier values, or gameplay rules have been invented or assumed below**.

---

## 2. Element-by-Element Status Matrix

| Requested LUDO 30X Element | Verified Status in Repo | What Exists Today (Rush Ludo) vs. What Awaits Screenshot |
| :--- | :--- | :--- |
| **Four-colour board** | **[Awaiting Screenshot]** | Rush Ludo uses a traditional 15×15 4-color cross board (`frontend/app/components/ludo-shell.js`, `classic-board.css`). LUDO 30X layout (linear/loop/grid/slot/wheel) cannot be confirmed without the screenshot. |
| **Red, Green, Blue and Yellow zones** | **[Awaiting Screenshot]** | Existing Rush Ludo has 4 corner yards + 4 colored home lanes. How R/G/B/Y zones act as betting/outcome targets in LUDO 30X is unverified. |
| **Multiplier tiles** | **[Awaiting Screenshot]** | Not present anywhere in Rush Ludo (`backend/` or `frontend/`). Exact multiplier tiers (e.g., up to 30x), placement, and trigger rules require the screenshot and game spec. |
| **Central crown** | **[Awaiting Screenshot]** | Rush Ludo has a 4-triangle conic center home diamond (and a crown graphic inside `frontend/public/assets/brand.webp` and `reference.png`). LUDO 30X central crown role (jackpot / 30x / win zone / decorative) is unverified. |
| **Dice** | **[Awaiting Screenshot]** | Rush Ludo has a 3D CSS 6-face dice (`frontend/app/components/dice-3d.js`). Whether LUDO 30X uses 1 die, 2 dice, special faces, or shared round dice is unverified. |
| **Player list** | **[Awaiting Screenshot]** | Rush Ludo shows 2 or 4 fixed `PlayerStatusCard`s around the board and an opponent reel in `WaitingLobbyScreen`. Casino-style multi-bettor participant list/feed is unverified. |
| **Countdown** | **[Awaiting Screenshot]** | Rush Ludo has a 60s matchmaking lobby countdown and 30s per-player turn ring. LUDO 30X betting-window countdown vs roll-window countdown is unverified. |
| **Auto Roll** | **[Awaiting Screenshot]** | Not present in Rush Ludo (only forced timeout auto-roll/auto-move after 30s). Auto-bet / auto-roll toggle count, stop conditions, and UI controls require the screenshot. |
| **Manual Roll** | **[Awaiting Screenshot]** | Rush Ludo has `RollDiceButton` (`useImmediatePress`). How Manual Roll interacts with bets/rounds in LUDO 30X is unverified. |
| **Bet selection** | **[Awaiting Screenshot]** | Rush Ludo uses fixed table entry fees selected on `/levels/`. Casino chip selector / stake presets / multi-zone bets do not exist yet. |
| **Multiplier selection** | **[Awaiting Screenshot]** | Not present in Rush Ludo. Whether players bet directly on specific multiplier tiles/colors or receive random tile multipliers per round requires clarification. |
| **Join Game** | **[Awaiting Screenshot]** | Rush Ludo has `JOIN NOW` on `/levels/`. How `Join Game` maps to continuous table entry, seat claiming, or round betting in LUDO 30X is unverified. |
| **Winning screen** | **[Awaiting Screenshot]** | Rush Ludo has `MatchResultDialog` (`ludo-shell.js:6756-6986`). LUDO 30X multiplier payout summary / win celebration needs the screenshot. |
| **Wallet** | **[Verified Existing + Gap]** | Existing Rush Ludo shows a read-only balance pill (`MainHeader`, `GameScreenHeader`). Any inline chip balance / quick-top-up UI in LUDO 30X awaits the screenshot. |
| **History** | **[Verified Existing + Gap]** | Existing Rush Ludo has `HistoryDrawer` (7-day Debits/Credits). Whether LUDO 30X also needs a recent-rounds / multiplier-result strip (e.g., last 10–20 outcomes) awaits the screenshot. |

---

## 3. Visible Facts vs. Unverified Assumptions

- **Verified Facts:**
  - The repository currently implements only traditional 2P/4P Ludo (Classic public, Custom private, Tournament, and mocked Computer/Local modes) plus operator wallet & admin reporting infrastructure.
  - Zero multiplier-tile, casino-betting, Auto Roll, or 30x payout code exists in `frontend/`, `backend/`, `admin/`, or `admin-backend/`.
- **Strict Non-Invention Boundary:**
  - No mathematical algorithm, RTP (Return to Player), house edge, hit frequency, multiplier distribution, or win condition for LUDO 30X can be inferred without the screenshot and an approved game ruleset.
  - See [LUDO_30X_OPEN_QUESTIONS.md](./LUDO_30X_OPEN_QUESTIONS.md) for the exact questions required before Phase 4+ implementation can start.
