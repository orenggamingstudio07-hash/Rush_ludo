# LUDO 30X – Phase 7 Architecture Audit (Existing `admin/`, `admin-backend/`, and `backend/` Integration)

**Date:** 2026-12-30  
**Status:** Planning Audit Only (Zero Phase 7 application source edits performed)

---

## 1. Executive Summary

Rush Ludo's administration surface spans two backend services and one React/Vite SPA:
1. **`admin/`** (`React 19.2.7`, `Vite 8.1.1`, `Tailwind CSS v4`, port `5174`) — SPA with custom sidebar navigation state in `admin/src/App.jsx` (no `react-router` dependency).
2. **`admin-backend/`** (`Node.js >= 20`, `Express 5.1.0`, `mongodb 6.16.0` official driver, port `8083`) — handles admin email/password authentication (`admin_accounts`, `admin_sessions`), Rush Ludo P&L (`matches`, `rooms`), legacy `platform_settings` (`feePercent`, `gameLevels`), and read-only rounds API.
3. **`backend/`** (`Spring Boot 3.4.4` + `Kotlin 2.1.20`, port `8080`) — owns all core LUDO 30X services/collections (`Ludo30xConfigService`, `Ludo30xConfigValidator`, `Ludo30xRoundScheduler`, `Ludo30xSettlementService`, `Ludo30xAutoRollService`, `AdminAuditLogRepository`), player/WS endpoints, plus `/api/admin/tournaments/*` (`TournamentController` + `TournamentStore`).

**Key Finding:** While `backend/openapi/ludo30x.json` already sketches `/api/v1/admin/ludo-30x/*` endpoints targeting `:8083`, **none of those endpoints exist yet** in `admin-backend/` or `backend/`. Furthermore, `admin-backend` currently lacks **RBAC roles** (`admin_accounts` has no `role` or `disabled` enforcement) and lacks **`admin_audit_logs` writers** or `Ludo30xConfigValidator` Model 1 invariant checks.

---

## 2. Current `admin/` Application Audit

- **Entry & State Routing (`admin/src/App.jsx`):** Uses `activePage` React state (`dashboard`, `platforms`, `profit-loss`, `levels`, `tournaments`, `create-tournament`, `settings`) rendered via `Sidebar.jsx`. No URL hash/path router is installed.
- **Vite Dev Proxy (`admin/vite.config.js`):**
  - `/api/admin/tournaments` -> `http://localhost:8080` (Spring Boot)
  - `/api` -> `http://localhost:8083` (`admin-backend`)
  - *Implication:* Any new route prefixed `/api/v1/admin/ludo-30x` hits `:8083` automatically unless an explicit proxy entry routes specific paths to `:8080`.
- **Auth Token Storage (`admin/src/api/authStorage.js`):** Stores raw opaque Bearer session token under `localStorage` key `potludo_admin_token`, sent as `Authorization: Bearer <token>` by both `admin/src/api/client.js` (to `:8083`) and `admin/src/api/tournaments.js` (to `:8080`).
- **Existing UI Pages:**
  - `LoginPage.jsx` — Email + password login (`admin@gmail.com` prefilled).
  - `DashboardPage.jsx` — Rush Ludo summary cards, recent games, top operators.
  - `PlatformsPage.jsx` — Operator breakdown (`Direct / Guest` vs partner operators).
  - `ProfitLossPage.jsx` — Rush Ludo Games/Users P&L tables with player count (`2`/`4`), operator, and date presets (`Today`, `7d`, `30d`, custom).
  - `LevelsPage.jsx` & `SettingsPage.jsx` — Edits `platform_settings` (`platformFeePercent` & Rush Ludo `gameLevels`).
  - `TournamentsPage.jsx` & `CreateTournamentPage.jsx` — Talks to Spring Boot `:8080/api/admin/tournaments`.

---

## 3. Current `admin-backend/` Application Audit

- **App Wiring (`admin-backend/src/app.js`):**
  - Security headers: disables `x-powered-by`, sets `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, `Cache-Control: no-store` on `/api/v1/admin*`.
  - JSON body limit: `32kb`.
  - Auth rate limit: in-memory `Map` (`15` POST `/login` attempts per `15` min window per `request.ip`). *Gap:* resets on restart; no `trust proxy` setting documented for deployments behind reverse proxies.
  - Active routers: `/health`, `/api/v1/rounds`, `/api/v1/admin/auth`, `/api/v1/admin/profit-loss` (`requireAdminAuth`), `/api/v1/admin/settings` (`requireAdminAuth`).
- **Authentication (`admin-backend/src/services/adminAuthService.js`):**
  - Password hashing uses Node `crypto.scryptSync(password, 16-byte-salt, 64)` + `crypto.timingSafeEqual`.
  - Sessions are random `32-byte` hex tokens stored unhashed in `admin_sessions` with `7-day` TTL (`expiresAt`).
  - **Gap 1 (No RBAC):** `admin_accounts` schema only stores `{ _id, email, passwordHash, displayName, createdAt, updatedAt }`. `publicAdmin()` returns only `{ id, email, displayName }` — zero `role` or `permissions`.
  - **Gap 2 (No disabled flag check in Express):** Unlike `backend/.../TournamentStore.kt:112`, `adminAuthService.resolveSession()` does not verify `account.disabled !== true`.
  - **Gap 3 (No LUDO 30X endpoints):** Zero routes/services read `ludo30x_*` or `admin_audit_logs`.

---

## 4. Shared MongoDB & Backend Integration Audit

- **Spring Boot `:8080` Shared Auth (`backend/.../TournamentStore.kt:95-149`):**
  - Reads `admin_sessions` (`token` + `expiresAt > now`) and cross-checks `admin_accounts` (`disabled != true` and `role == null || role in ["ADMIN", "SUPER_ADMIN", "admin"]`).
  - *Implication:* Both `:8080` and `:8083` already share the exact same `admin_sessions` & `admin_accounts` collections in MongoDB!
- **LUDO 30X Collections Already Built & Indexed (`Ludo30xMongoIndexInitializer.kt`):**
  1. `ludo30x_configs` (versioned snapshots, `active: true/false`, Model 1 `multipliersBps`)
  2. `ludo30x_rounds` (`status`, `roundNumber`, `winningZone`, `dice1/2`, `rngAuditHash`, `totalStakeCoins`, `totalPayoutCoins`, `houseNetProfitCoins`)
  3. `ludo30x_bets` (`status`: `PLACED`/`SETTLED`/`VOID_REFUNDED`, `selections`, `uncappedTotalPayoutCoins`, `capApplied`, `cappedAmountCoins`, `totalPayoutCoins`, `netProfitCoins`, `isAutoRoll`, `operatorId`)
  4. `ludo30x_auto_rolls` (`status`: `ACTIVE`, `STOPPED_*`, `COMPLETED`, `remainingRounds`, `executedRounds`, `cumulativeNetProfitCoins`)
  5. `ludo30x_table_participants` (`5m` TTL presence)
  6. `ludo30x_credit_outbox` (`PENDING`/`SENT`/`FAILED_RETRY`/`DEAD_LETTER` — dormant while `Q4` blocked)
  7. `admin_audit_logs` (`adminId`, `adminEmail`, `role`, `action`, `targetType`, `targetId`, `before`, `after`, `reason`, `ip`, `createdAt`) — **indexed & repository ready, zero writers wired yet**.

---

## 5. Key Architectural Assessment & Compatibility Constraints

1. **Rush Ludo Isolation:** All existing `admin-backend` endpoints (`/api/v1/admin/profit-loss`, `/settings`, `/rounds`) and `admin/` pages must remain untouched so Rush Ludo reporting keeps working seamlessly.
2. **Model 1 Validation Drift Risk:** `Ludo30xConfigValidator.kt` enforces strict invariants (`multipliersBps` immutable for all 13 `Ludo30xOutcomeCode` entries, `minBet <= maxBetPerColor <= maxTotalBetPerRound`, `chipValues` multiple-of-10 including `10`, `maxPayoutPerBet = 300,000`, `bettingSeconds >= 5`, `operatorGameId == null` when `operatorSettlementEnabled=false`). If `admin-backend` mutates `ludo30x_configs` directly in JS without enforcing identical validation (or delegating config/live mutations to `:8080`), an admin edit could seed an invalid config that breaks `Ludo30xConfigService`.
3. **Config Hot-Reload Reality:** Verified in `Ludo30xConfigService.kt` (Phase 5 audit): Spring Boot reads `ludo30x_configs` live from MongoDB without an unbounded stale cache, meaning a new active version published in MongoDB takes effect cleanly on the next round opened (and immediately rejects new `/join`, `/bets`, and `/auto-roll/start` calls if `enabled=false`).
4. **Q4 External Settlement Safety:** `app.ludo30x.operator-settlement-enabled=false` and empty `operatorGameId` MUST remain strictly guarded — Admin UI/APIs must NOT allow flipping `operatorSettlementEnabled=true` in Phase 7.
