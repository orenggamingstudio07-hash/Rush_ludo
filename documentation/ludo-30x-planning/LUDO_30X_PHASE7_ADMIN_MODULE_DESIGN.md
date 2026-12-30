# LUDO 30X – Phase 7 Admin Module Design

**Date:** 2026-12-30  
**Objective:** Define the modular structure, ownership boundaries, and integration pattern for LUDO 30X administration across `admin-backend/`, `backend/`, and `admin/` without altering Rush Ludo functionality.

---

## 1. Service Ownership Decision (Recommended Architecture vs Alternatives)

Because `admin/` connects to both `admin-backend` (`:8083`, P&L/auth/settings) and `backend` (`:8080`, tournaments/game engine), two ownership patterns exist for `/api/v1/admin/ludo-30x/*`:

### Recommended: **Split Read/Analytics (`admin-backend :8083`) + Authoritative Mutation Option** OR **Unified `:8083` with Strict Shared Contract**
Wait — let's compare both cleanly so the user can approve the preferred option (`Q7.1` in `LUDO_30X_PHASE7_OPEN_QUESTIONS.md`):

- **Option A — Analytics & RBAC in `admin-backend (:8083)`, Engine Mutations in `backend (:8080)` (Recommended for Zero Drift):**
  - **`admin-backend (:8083)`** serves:
    - Upgraded `/api/v1/admin/auth/*` (RBAC `role`, `disabled`, session checks)
    - `GET /api/v1/admin/ludo-30x/profit-loss/summary` (MongoDB aggregations on `ludo30x_rounds` & `ludo30x_bets`)
    - `GET /api/v1/admin/ludo-30x/rounds`, `/rounds/:roundId`, `/bets`, `/auto-rolls`, `/audit-logs`, `/outbox`
  - **`backend (:8080)`** serves mutations requiring JVM engine/validator coupling via shared `admin_sessions` Bearer auth (same pattern as `TournamentController`):
    - `PUT /api/v1/admin/ludo-30x/config` (runs `Ludo30xConfigValidator` + `Ludo30xConfigService.publishNewVersion` + `AdminAuditLogRepository` atomically — guarantees Model 1 & `Q4` invariants in one canonical codebase)
    - `POST /api/v1/admin/ludo-30x/auto-rolls/:planId/stop` (runs `Ludo30xAutoRollService.stopPlanById` + WS `auto_roll_updated` event!)
    - `POST /api/v1/admin/ludo-30x/outbox/:id/retry` (`423 LOCKED` while `Q4` blocked)
    - `GET /api/v1/admin/ludo-30x/live` (live table exposure + connected participants + current round state)
  - *Trade-off:* Requires a proxy rule in `admin/vite.config.js` (`/api/v1/admin/ludo-30x/config` + mutations -> `:8080`, or proxy forwarding from `admin-backend`), OR putting `/api/v1/admin/ludo-30x/*` behind `:8080` / `:8083`.

- **Option B — All `/api/v1/admin/ludo-30x/*` Endpoints in `admin-backend (:8083)` (Matches Draft `openapi/ludo30x.json`):**
  - Every `/api/v1/admin/ludo-30x/*` route lives inside `admin-backend (:8083)` — single Vite `/api` proxy, single Express RBAC middleware stack.
  - `admin-backend` validates `ludo30x_configs` edits with a strict JS mirror of `Ludo30xConfigValidator`, atomically inserts new immutable `version = current + 1, active = true` + deactivates old version + writes `admin_audit_logs`.
  - Stopping an Auto Roll plan updates `ludo30x_auto_rolls` status to `STOPPED_ADMIN` (`updatedAt`), and live engine reflects it on the next scheduler tick / reconciliation (no direct WS emit from `:8083`).
  - *Trade-off:* Simpler deployment/CORS/proxy (zero `:8080` admin routes added), requires automated parity tests keeping JS config validation aligned with Kotlin `Ludo30xConfigValidator`.

> **Design Note:** Both modules below are structured cleanly so the REST contract (`LUDO_30X_PHASE7_API_SPECIFICATION.md`) stays identical for `admin/` regardless of whether Option A or Option B is selected in `Q7.1`!

---

## 2. `admin-backend/` Module Structure

```text
admin-backend/src/
  middleware/
    requireAdminAuth.js          # Upgraded to attach role, disabled check, session lookup
    requireRole.js               # NEW: RBAC middleware requireRole(["SUPER_ADMIN", "OPS", ...])
  services/
    adminAuthService.js          # Updated: role, disabled flag, RBAC seeding/bootstrap
    ludo30x/
      ludo30xConfigService.js    # NEW: Read active/versioned ludo30x_configs + strict validation + audit write
      ludo30xRoundsService.js    # NEW: Round list, live table monitor, single round + bet slip drill-down
      ludo30xProfitLossService.js# NEW: Aggregated handle, payout, GGR, observed RTP, Crown stats, CSV data
      ludo30xAutoRollAdminService.js # NEW: Auto Roll plan monitoring + admin stop
      ludo30xOutboxService.js    # NEW: Credit outbox viewer + Q4 safety lock enforcement
      ludo30xAuditLogService.js  # NEW: Immutable admin_audit_logs reader/writer
  controllers/
    ludo30xAdminController.js    # NEW: HTTP input validation, query parsing, response envelopes
  routes/
    ludo30xAdminRoutes.js        # NEW: Mounted at /api/v1/admin/ludo-30x (RBAC-gated per endpoint)
```

---

## 3. `backend/` Coordination Requirements (Minimal / Backward-Compatible)

- **If Option A is chosen:** Add `Ludo30xAdminController.kt` + shared `Ludo30xAdminAuthService.kt` reading `admin_sessions` + `admin_accounts` (checking `role` + `disabled != true` per Phase 7 RBAC) inside `com.craft.ludo.ludo30x`.
- **If Option B is chosen:** **Zero modifications to `backend/`** needed for Phase 7 unless an admin-triggered WS broadcast (`round_state` / `auto_roll_updated`) on live emergency stop is desired.
- **Invariant Under Both Options:** `app.ludo30x.operator-settlement-enabled` remains `false`; `Ludo30xConfigService` continues reading active `ludo30x_configs` directly from MongoDB.

---

## 4. `admin/` Frontend Module Structure

```text
admin/src/
  api/
    ludo30x.js                   # NEW: Dedicated API client for all /api/v1/admin/ludo-30x/* endpoints + CSV download
  components/
    Sidebar.jsx                  # Add "LUDO 30X" navigation group gated cleanly by admin.role
    ludo30x/
      Ludo30xConfigCard.jsx      # NEW: Toggle enabled, timers, chipValues, min/max limits, immutable Model 1 lock view
      Ludo30xLiveMonitor.jsx     # NEW: Active round status, colorTotals bar, worst-case liability meter
      Ludo30xRoundsTable.jsx     # NEW: Filterable rounds table + RNG hash + Crown indicator
      Ludo30xRoundDetailModal.jsx# NEW: Complete single-round inspection + bet slips + capped payout breakdown
      Ludo30xBetsTable.jsx       # NEW: Cross-round bet slip lookup + status/Auto Roll filters
      Ludo30xAutoRollTable.jsx   # NEW: Active/historical Auto Roll plans + admin stop action
      Ludo30xProfitLossCards.jsx # NEW: Total handle, gross payout, net GGR, observed vs 95.3472% theoretical RTP
      Ludo30xOutboxPanel.jsx     # NEW: Dormant/Q4-blocked indicator + read-only outbox list
      Ludo30xAuditLogsTable.jsx  # NEW: Immutable config/action audit trail viewer
  pages/
    Ludo30xOverviewPage.jsx      # NEW: Live table state, risk exposure meter, quick P&L snapshot
    Ludo30xConfigPage.jsx        # NEW: Config editor + version history + mandatory reason dialog
    Ludo30xRoundsPage.jsx        # NEW: Rounds & Bet Slips explorer + CSV export
    Ludo30xProfitLossPage.jsx    # NEW: Analytics, daily trend, RTP drift & Guest/Operator split
    Ludo30xAuditAndOutboxPage.jsx# NEW: Auto Roll monitor, Credit Outbox (Q4 lock), and Audit Logs
```
