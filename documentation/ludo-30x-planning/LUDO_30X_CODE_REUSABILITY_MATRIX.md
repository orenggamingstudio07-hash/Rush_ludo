# LUDO 30X — Code Reusability Matrix (Phase 2 Finalized)

> [!NOTE]
> Updated for **Phase 2**: all former `D` (*Requires Gameplay Clarification*) items have been promoted to `A`/`B`/`C` following board verification (`media_1798546396515_99498510.jpg`), Phase 1 extraction (`frontend/app/components/shared/*`), and Model 1 game math (`95.3472%` RTP).

## 1. Classification Key

- **A — Reuse Directly:** Cleanly transferable with zero or trivial configuration changes.
- **B — Reuse with Modifications:** Core architecture/pattern is reusable, but domain models, security, or endpoints must be adapted for LUDO 30X.
- **C — Develop Independently:** New LUDO 30X casino-round, multiplier, betting, or reporting logic built fresh without modifying traditional Rush Ludo gameplay.

---

## 2. Module-by-Module Reusability Matrix

| Domain | Rush Ludo Source File(s) | Class | Rationale & Phase 2 Action Plan |
| :--- | :--- | :--- | :--- |
| **Identity & Operator Session** | `backend/.../identity/IdentityModule.kt`, `session/SessionServiceModule.kt`, `provider/ProviderGameSdkClient.kt`, `frontend/app/lib/server-game.js` | **A / B** | Phase 1 hardened `/identity/session/validate`. Reuse `X-Session-Token`, `GuestSessionDocument`, and `ExternalSessionBindingDocument` directly (**A**); add short-lived `POST /api/v1/identity/ws-ticket` (**B**) so WS connects avoid long-lived tokens in URLs. |
| **Operator Wallet Gateway** | `backend/.../operator/OperationsWalletClient.kt`, `OperatorGatewayModule.kt`, `OperatorCreditRabbitConfig.kt` | **B** | Reuse balance (2051) & debit/credit (2052) HTTP clients, parameterized by `app.ludo30x.gameCode` / `gameId` and gated behind a transactional `ludo30x_credit_outbox` retry worker. |
| **Core Wallet & Ledger** | `backend/.../wallet/WalletModule.kt` | **B** | Phase 1 secured `AdminWalletController` (`admin/credit`). Reuse `WalletAccountDocument`, `WalletTransactionDocument`, `WalletEntryDocument`, and `IdempotencyKeyDocument`; add `LUDO30X_BET`, `LUDO30X_PAYOUT`, `LUDO30X_PARTIAL_PAYOUT`, `LUDO30X_REFUND`, `LUDO30X_VOID_REFUND` tx types. |
| **WebSocket & Redis Cluster Sync** | `backend/.../gameplay/GameplayModule.kt`, `frontend/app/lib/server-game.js` (`toWebSocketUrl`) | **B** | Reuse WS frame serialization & Redis pub/sub pattern (`ludo30x:realtime` channel), **but** build a dedicated fail-closed `RedisLockService` for LUDO 30X rather than inheriting Rush Ludo's fail-open `AppInstanceCoordinator`. |
| **Dice Engine & RNG** | `frontend/app/components/dice-3d.js`, `backend/.../gameplay/GameplayModule.kt` | **A / C** | **Frontend `Dice3D`** (`167` lines) is **A** (render two synchronized server-driven 3D dice). **Backend RNG** is **C** (`Ludo30xDiceService` using `java.security.SecureRandom` rejection sampling, zero bias). |
| **Board Geometry & Resolution** | *(New Model 1 board engine)* | **C** | Traditional 15×15 52-cell path movement is **not** reused. Build `Ludo30xBoardEngine` implementing the `144`-state Zone + 2-Dice matrix (4 corner zones, 14 multiplier tiles, 8 Stars, 4 Blanks, Center Crown `30X`). |
| **Matchmaking & Bots** | `OnlineMatchmakingService.kt`, `bot/*` | **C (Not Reused)** | LUDO 30X runs continuous shared-table rounds (`SHARED`) with zero bots or 60s lobby matching; only lightweight `ludo30x_table_participants` seat/presence tracking is needed. |
| **Round Lifecycle & Betting Engine** | *(New LUDO 30X engine)* | **C** | New `Ludo30xRoundScheduler` (`BETTING_OPEN -> BETTING_LOCKED -> ROLLING -> SETTLING -> RESULT`), `Ludo30xBettingService` (multi-color bets, exposure guard, idempotency), and `Ludo30xAutoRollService` (`5/10/20/unlimited`). |
| **Multiplier & Settlement Engine** | *(New LUDO 30X engine)* | **C** | New integer basis-points `Ludo30xMultiplierEngine` + `Ludo30xSettlementService` wrapped in `ReactiveMongoTransactionManager` + `ludo30x_credit_outbox`. |
| **Frontend Shell, Header, Audio, Modals** | `frontend/app/components/shared/app-frame.js`, `avatar-picker.js`, `header-bar.js`, `sound.js`, `use-immediate-press.js`, `history-drawer.js`, `settings-modal.js` | **A / B** | Already extracted in Phase 1! Reuse `AppFrame`, `MainHeader`, `ProfileAvatarPickerDialog`, `soundController`, `useImmediatePress` (**A**); extend `HistoryDrawer` & `SettingsModal` with LUDO 30X labels/badges (**B**). |
| **Frontend LUDO 30X Board & Betting HUD** | *(New `/ludo-30x/` route)* | **C** | Build `Ludo30xBoard` (4 corner pads + 4×4 tokens + 3×3/2×2 arms + Crown centerpiece), `Ludo30xBetPanel`, `Ludo30xCountdown`, `Ludo30xAutoRollModal`, `Ludo30xPlayersPanel`, and `Ludo30xRecentResults`. |
| **Admin Auth, Shell & Reporting UI** | `admin-backend/` (`adminAuthService`, `app.js`), `admin/` (`LoginPage`, `Sidebar`, `SummaryCards`, `ProfitLossPage`) | **B / C** | Reuse hardened login, rate limiting, and dashboard shell (**B**); add LUDO 30X config, live rounds, Mongo aggregation P&L pipelines, outbox retry console, RBAC, and `admin_audit_logs` (**C**). |
| **Round History & Operator Statements** | `admin-backend/src/services/roundsService.js` | **B** | Reuse HTML single-round statement route pattern for `/api/v1/ludo-30x/rounds/:roundId/single` rendered from `ludo30x_rounds` + `ludo30x_bets`. |

---

## 3. Updated Reuse & New-Code Summary

- **Zero `D` items remain.** Every component is mapped to **A**, **B**, or **C**.
- **Phase 1 Prerequisite Achieved:** Shared frontend primitives (`1,312` lines across `frontend/app/components/shared/*`), `Dice3D`, `HistoryDrawer`, `SettingsModal`, `IdentityModule`, `WalletModule`, and `admin-backend` auth are ready for reuse without disturbing Rush Ludo.
