# LUDO 30X — Code Reusability Matrix

## 1. Classification Key

- **A — Reuse Directly:** Cleanly transferable with zero or trivial configuration changes.
- **B — Reuse with Modifications:** Core architecture/pattern is reusable, but domain models, security, or queries must be adapted for LUDO 30X.
- **C — Develop Independently:** Traditional Ludo-specific logic or missing casino mechanics that must be built fresh.
- **D — Requires Gameplay Clarification:** Depends on the missing LUDO 30X screenshot and unconfirmed game math/rules.

---

## 2. Module-by-Module Reusability Matrix

| Domain | Rush Ludo Source File(s) | Class | Rationale & Action Required |
| :--- | :--- | :--- | :--- |
| **Identity & Operator Session** | `backend/.../identity/IdentityModule.kt`, `session/SessionServiceModule.kt`, `provider/ProviderGameSdkClient.kt`, `frontend/app/lib/server-game.js` | **B** | Launch param validation (`token`, `partner_code`, `close_url`), `X-Session-Token`, `GuestSessionDocument`, and `ExternalSessionBindingDocument` are reusable, **but** `/identity/session/validate` must be hardened to verify upstream signatures/tokens instead of trusting client payloads. |
| **Operator Wallet Gateway** | `backend/.../operator/OperationsWalletClient.kt`, `OperatorGatewayModule.kt`, `OperatorCreditRabbitConfig.kt` | **B** | Balance (2051) and credit-transfer (2052) HTTP clients + retry logic are reusable; fix `gameCode`/`gameId` config for LUDO 30X and resolve post-tx failure reconciliation (or wire dead RabbitMQ DLQ). |
| **Core Wallet & Ledger** | `backend/.../wallet/WalletModule.kt` | **B** | `WalletAccountDocument`, `WalletTransactionDocument`, `WalletEntryDocument`, `IdempotencyKeyDocument`, and 7-day ledger endpoint are reusable. Replace room-pot `reserveEntryFee` / `payoutWinnerWithFee` with round-betting debit/credit settlement and **remove/secure** unauthenticated `POST /api/v1/admin/credit`. |
| **WebSocket & Redis Cluster Sync** | `backend/.../gameplay/GameplayModule.kt` (`AppInstanceCoordinator`, `MatchRealtimeService`, `MatchWebSocketHandler`), `frontend/app/lib/server-game.js` (`toWebSocketUrl`) | **B** | Redis lock + heartbeat + Pub/Sub fan-out and sequence-checked WS reconnect pattern are reusable, **but** extract out of 3,266-line `GameplayModule.kt` and fix Redis lock fail-open behavior. |
| **Dice Engine & RNG** | `backend/.../gameplay/GameplayModule.kt` (`randomDice`), `bot/BotDiceBias.kt`, `frontend/app/components/dice-3d.js` | **B / C** | **Frontend `Dice3D`** (`167` lines) is **A/B** (reusable visual cube). **Backend RNG** is **C** (must replace `kotlin.random.Random.Default` and `BotDiceBias` entirely with `java.security.SecureRandom` / certified casino RNG). |
| **Board Logic & Token Movement** | `backend/.../gameplay/GameplayModule.kt` (`boardPath`, `moveToken`), `frontend/app/components/ludo-shell.js` (`LudoBoard`), `classic-board.css` | **D** | Traditional 4-player 52-cell turn-based Ludo movement is not casino multiplier gameplay. Whether LUDO 30X uses dice-stepped path tiles, zone selection, or instant roll outcomes depends on the screenshot and spec. |
| **Matchmaking & Bot AI** | `backend/.../gameplay/OnlineMatchmakingService.kt`, `bot/SuperiorBotEngine.kt`, `bot/BotKillStalk.kt`, `frontend/` `WaitingLobbyScreen` | **C / D** | Traditional 60s room matchmaking + Expectimax bots are unnecessary if LUDO 30X is a single-player or shared-table continuous casino round game. |
| **Game Lifecycle & Betting Engine** | `backend/.../gameplay/GameplayModule.kt` (`MatchService`, `MatchLifecycleScheduler`) | **C** | Scheduler pattern (`150ms` tick + Redis lease) can inspire a LUDO 30X round timer loop, but state machine (`BETTING_OPEN -> BETTING_LOCKED -> ROLLING -> SETTLING -> RESULT`), multi-bet slips, and Auto Roll are new. |
| **Multiplier Engine** | *(Not present)* | **C + D** | Completely new module; RTP, weights, and tile multiplier rules require business/math specification. |
| **Frontend Shell, Drawers & Audio** | `frontend/app/components/history-drawer.js`, `settings-modal.js`, `level-selection.js`, `globals.css`, `ludo-shell.js` (`AppFrame`, `MainHeader`, `soundController`, `ConfirmDialog`, `ProfileAvatarPickerDialog`) | **A / B** | `history-drawer.js` (`1,008` lines), `settings-modal.js` (`847` lines), `soundController`, and the `420px` responsive portrait frame are directly reusable once decoupled from `ludo-shell.js` (`9,955` lines). |
| **Frontend Betting & LUDO 30X Board UI** | *(Not present)* | **C + D** | Chip selector, bet placement on zones/multipliers, countdown ring, Auto Roll / Manual Roll controls, and round-result history strip must be built new after screenshot review. |
| **Player Management & Auth (Admin)** | `admin-backend/` `AdminAuthService`, `admin/` `LoginPage`, `Sidebar`, `App.jsx`, `UsersTable.jsx` | **B / C** | `AdminAuthService` + `admin/` shell are reusable (**B** after removing default `123456` creds and adding RBAC). Player ban, wallet inspection, and search do not exist (**C**). |
| **Admin Reporting, P&L & Config** | `admin-backend/` `ProfitLossService`, `PlatformSettingsService`, `admin/` `DashboardPage`, `PlatformsPage`, `ProfitLossPage`, `SummaryCards`, `SettingsPage` | **B / C** | Date filters, operator split, and `SummaryCards` layout are reusable (**B**), but `ProfitLossService` must move from full-collection in-memory JS scans to MongoDB aggregations on new LUDO 30X round/bet schemas. `AdminLudoBoard` / `TournamentsPage` / `LevelsPage` are Rush Ludo specific (**C** for LUDO 30X equivalents). |
| **Round History & Operator Statements** | `admin-backend/` `RoundsService` | **B** | The `/api/v1/rounds/.../single` HTML statement endpoint pattern is reusable, but queries and HTML rendering must adapt to LUDO 30X bet slips and multiplier payouts. |

---

## 3. Source-Grounded Reusable Code Estimate

Based on verified line counts across the **39,870 production source lines** in the repository:

| Application | Total Production Lines | Group A (Direct Reuse) | Group B (Modified Reuse) | Total Reusable Lines | Estimated Reuse % |
| :--- | ---: | ---: | ---: | ---: | ---: |
| `frontend/app/` | 20,774 | ~6,557 | ~2,215 | ~8,772 | **~42%** |
| `backend/src/main/` | 11,713 | ~2,683 | ~1,400 | ~4,083 | **~35%** |
| `admin/src/` | 5,318 | ~766 | ~1,200 | ~1,966 | **~37%** |
| `admin-backend/src/` | 2,065 | ~850 | ~600 | ~1,450 | **~70%** |
| **Combined Monorepo** | **39,870** | **~10,856** | **~5,415** | **~16,271** | **~41%** |

**Key Qualification:** Because `frontend/app/components/ludo-shell.js` (9,955 lines) and `globals.css` (8,543 lines) bundle reusable UI primitives alongside traditional Ludo board/AI code, extracting shared components cleanly into a `shared/` UI folder before building LUDO 30X is essential to realize this ~35–42% reuse without duplicating technical debt.
