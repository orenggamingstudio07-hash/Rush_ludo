# LUDO 30X – Phase 7 Open Questions & Decisions Required Before Implementation

**Date:** 2026-12-30  
**Purpose:** Resolve architecture, RBAC, config-lifecycle, and operational policy decisions before modifying `admin/`, `admin-backend/`, or `backend/`.

---

## Q7.1 – Service Ownership for `/api/v1/admin/ludo-30x/*` (Option A vs Option B)

- **Context:** `admin/vite.config.js` currently sends `/api/admin/tournaments` to Spring Boot (`:8080`) and all other `/api/*` calls to `admin-backend` (`:8083`). Meanwhile `backend/openapi/ludo30x.json` drafted `/api/v1/admin/ludo-30x/*` under `:8083`, yet `Ludo30xConfigValidator` (with Model 1 multiplier checks) and `Ludo30xAutoRollService` / live WS publishers reside in Spring Boot (`:8080`).
- **Options:**
  - **Option A (Split Engine/Analytics):** Put P&L, Round/Bet history, Auto Roll read, Outbox read, Audit Logs, and RBAC auth in `admin-backend (:8083)`, while delegating `PUT /config`, `POST /auto-rolls/:id/stop`, and `GET /live` (or all mutations) to Spring Boot (`:8080`, authenticated via shared `admin_sessions` + RBAC) so zero validation logic is duplicated and stops emit WS updates immediately.
  - **Option B (Unified `:8083` per `openapi/ludo30x.json`):** Implement all `/api/v1/admin/ludo-30x/*` endpoints directly in `admin-backend (:8083)` reading/writing MongoDB (`ludo30x_configs`, `admin_audit_logs`, `ludo30x_auto_rolls`) with a strict JS validator mirror + automated Kotlin-vs-JS parity tests.
- **Decision Needed:** Approve Option A or Option B. *(Proposed recommendation: Option B for simpler single-origin proxy & `openapi/ludo30x.json` alignment if JS-vs-Kotlin config parity test is enforced, OR Option A if immediate WS `auto_roll_updated` push on admin stop is mandatory in Phase 7.)*

---

## Q7.2 – Role Assignment & Migration Policy for Existing `admin_accounts`

- **Context:** Existing `admin_accounts` documents in MongoDB do not yet have a `role` or `disabled` field. In addition, `backend/.../TournamentStore.kt:113` currently permits `role == null`.
- **Options:**
  - **Option 1 (Conservative Default + Explicit Super-Admin Seed):** Migration/startup ensures the configured bootstrap admin (`ADMIN_DEFAULT_EMAIL` / existing single seeded account) receives `role: "SUPER_ADMIN"`, while any other roleless account falls back to `VIEWER` (read-only) until upgraded explicitly.
  - **Option 2 (One-Time Upgrade All Existing Accounts to `SUPER_ADMIN`):** Upgrades all existing accounts created before Phase 7 to `SUPER_ADMIN`, requiring explicit role choice for newly created accounts.
- **Decision Needed:** Which migration rule should run on existing MongoDB `admin_accounts`?

---

## Q7.3 – Mid-Round Behavior When Admin Disables LUDO 30X (`enabled: true -> false`)

- **Context:** In Phase 4/5 (`Ludo30xRoundScheduler`), once `config.enabled` becomes `false`, `tickTable()` pauses (`returns Mono.empty()`) while `/join`, `/bets`, and `/auto-roll/start` return `503`. If an active `BETTING_OPEN` round already accepted bets right when an admin clicks **Disable Table**, pausing the scheduler leaves that round unrolled/unsettled until re-enabled unless a drain/void rule runs!
- **Options:**
  - **Option 1 (Finish Current Round Naturally, Do Not Open Next Round):** Allow an already-in-progress round with `betCount > 0` to finish rolling & settling, while blocking new `/join` and `/bets` and refusing to open round `N + 1`.
  - **Option 2 (Immediate Auto-Void):** Clicking Disable marks table disabled and triggers immediate `voidRoundBets` (`LUDO30X_VOID_REFUND`) on any open/unrolled round.
- **Decision Needed:** Confirm Option 1 (graceful drain) vs Option 2 (immediate void refund) — note that if Option 1 or 2 is chosen, a small `backend` `Ludo30xRoundScheduler` update should be scoped cleanly into Phase 7.

---

## Q7.4 – Auto Roll Admin Stop Terminal Status Naming

- **Context:** `Ludo30xAutoRollStatus` in Phase 3 `Ludo30xModels.kt` currently defines: `ACTIVE`, `COMPLETED`, `STOPPED_USER`, `STOPPED_INSUFFICIENT_FUNDS`, `STOPPED_WIN_LIMIT`, `STOPPED_LOSS_LIMIT`, `STOPPED_TABLE_DISABLED`. There is no separate `STOPPED_ADMIN` enum yet.
- **Options:**
  - Reuse existing `STOPPED_USER` / `STOPPED_TABLE_DISABLED` when admin stops a plan (avoiding touching `Ludo30xModels.kt` unless needed), **OR** add `STOPPED_ADMIN` to `Ludo30xAutoRollStatus` cleanly in both `backend` and `admin-backend`.
- **Decision Needed:** Reuse existing enum vs add `STOPPED_ADMIN`.

---

## Q7.5 – Outbox Retry Action Visibility While `Q4` Operator Settlement Is Blocked

- **Context:** `app.ludo30x.operator-settlement-enabled=false` and `operatorGameId=""` are mandatory in Guest/Local-Coin staging.
- **Options:**
  - Show the Credit Outbox tab with a locked `Q4 Pending` status banner and keep the `Retry` button strictly disabled in UI + returning `423 LOCKED` on backend (`POST /outbox/:id/retry`).
- **Decision Needed:** Confirm `423 LOCKED` + disabled UI button satisfies Phase 7 compliance until Phase 8/production operator sign-off.

---

## Q7.6 – Profit & Loss Reporting Timezone & Label Currency

- **Context:** Existing Rush Ludo `ProfitLossPage` renders amounts using `INR` (`currency`), while LUDO 30X Phase 5–6 operates in `Guest / Local Coins` (no real-money `INR` until `Q4` resolution). Existing date presets (`Today`, `7d`, `30d`) in `admin/src/utils/dates.js` convert local browser dates.
- **Decision Needed:** Confirm that LUDO 30X P&L screens label amounts explicitly as `Coins (Guest / Local-Coin Mode)` rather than `₹ INR`, and confirm whether P&L daily series groups by `UTC` or `Asia/Kolkata (IST)`.
