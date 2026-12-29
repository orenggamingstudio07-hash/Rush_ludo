# LUDO 30X — Open Questions & Clarifications Required

Implementation of LUDO 30X **must not start** until the items below—especially the missing screenshot and core game rules—are provided and approved.

---

## 1. Missing Visual Specification
1. **Supply the LUDO 30X Screenshot / Figma Design:** No LUDO 30X screenshot was attached to the audit request or found in the repository (`frontend/public/assets/reference.png` is a traditional Ludo victory screen). Please provide the LUDO 30X screen(s) covering:
   - Main board & 4-color zone layout
   - Multiplier tiles & central crown placement
   - Bet/chip selection, Join Game, Manual Roll, and Auto Roll controls
   - Countdown, player list, winning screen, wallet, and history strip

## 2. Core Gameplay & Mathematical Mechanics (Cannot Be Inferred)
2. **Game Mode (Shared Round vs. Solo):** Is LUDO 30X a **multiplayer shared-table round** (all players bet on the same global countdown/dice roll, like crash/roulette) or a **solo instant round** (each player rolls on their own schedule), or a 4-seat timed match?
3. **Win Condition & Board Movement:**
   - Do players bet on a color/zone (Red, Green, Blue, Yellow), on specific tile numbers, or move a token across multiplier tiles based on dice rolls?
   - Can a player place multiple bets across different zones/multipliers in the same round?
4. **Multiplier Mechanics & Central Crown:**
   - What exact multiplier values exist (up to `30x`)?
   - Are multipliers static on specific board tiles, or randomly assigned to tiles/zones before each round?
   - What triggers the **Central Crown** (e.g., landing exact roll, jackpot bonus, or `30x` top multiplier)?
5. **Dice Configuration:** Does LUDO 30X roll 1 six-sided die, 2 dice, or custom faces? What happens on rolling a 6 (re-roll / bonus / fixed resolution)?
6. **Target RTP & House Edge:** What is the target Return-to-Player percentage (e.g., 94%–97%) and maximum payout cap per round/player?
7. **Auto Roll Behavior:** How many Auto Roll presets exist (e.g., 10 / 25 / 50 / 100), can bets change between auto-rolls, and what stop conditions are required (stop on win, stop on balance drop, server-side vs. client-side execution)?
8. **Join Game vs. Place Bet Flow:** Does clicking **Join Game** buy into a seat/table with an entry balance, or does each round work via direct bet placement during the countdown?

## 3. Platform, Operator & Admin Decisions
9. **Operator Game Code & ID:** What `gameCode` (`APP_GAME_CODE`) and `gameId` (`APP_GAME_ID`) should LUDO 30X send to `OperationsWalletClient` (opType 2052) and `ProviderGameSdkClient` (distinct from `POTLUDO` / `2`)?
10. **Deployment Topology:** Should LUDO 30X run inside the existing `backend/` Spring Boot deployment (separate route/module) or as a standalone microservice? Same question for `frontend/` (new route `/ludo-30x/` vs. separate Next.js app).
11. **Consolidating `admin-backend/`:** Should LUDO 30X admin APIs be added to `admin-backend/` (after fixing default credentials, adding RBAC, and moving P&L to Mongo aggregations) or gradually consolidated into `backend/`?
12. **Rush Ludo Security Fixes Timing:** Confirm approval to fix the Critical/High findings in Rush Ludo (`POST /api/v1/admin/credit` auth, default `admin@gmail.com` / `123456` seed, `MONGODB_DATABASE` mismatch) during Phase 1 before any LUDO 30X development begins.
