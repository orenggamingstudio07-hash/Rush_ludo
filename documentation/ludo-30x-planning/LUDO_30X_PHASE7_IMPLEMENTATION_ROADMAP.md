# LUDO 30X – Phase 7 Implementation Roadmap

**Date:** 2026-12-30  
**Prerequisite:** Explicit user approval of all Phase 7 planning documents and resolution of blocking questions in `LUDO_30X_PHASE7_OPEN_QUESTIONS.md`.

---

## Step 7.1 – RBAC & Auth Foundation (`admin-backend` & Data Backfill)

- **Objective:** Upgrade `admin_accounts` and `admin_sessions` with fail-closed RBAC (`SUPER_ADMIN`, `OPS`, `FINANCE`, `VIEWER`) and `disabled` enforcement.
- **Tasks:**
  - Extend `admin-backend/src/services/adminAuthService.js` (`publicAdmin` returns `role`, `permissions`, `disabled`; `resolveSession` checks `account.disabled !== true`).
  - Create `admin-backend/src/middleware/requireRole.js`.
  - Update `admin-backend/src/seedAdmin.js` (idempotent `role: "SUPER_ADMIN"`, `disabled: false` backfill for explicit/default admin without stripping custom accounts).
  - Add additive MongoDB indexes (`idx_admin_accounts_role_disabled`, `idx_ludo30x_bets_status_settledAt`, etc.).
- **Tests:** Auth & RBAC unit/integration tests covering valid roles, `403 FORBIDDEN` on unauthorized roles, and immediate session rejection for disabled accounts.
- **Completion Criteria:** Existing Rush Ludo `/api/v1/admin/profit-loss`, `/settings`, and Spring Boot `/api/admin/tournaments` logins continue working seamlessly.

---

## Step 7.2 – Admin Backend APIs (`admin-backend` + Optional `:8080` Coordination per `Q7.1`)

- **Objective:** Implement all `/api/v1/admin/ludo-30x/*` endpoints cleanly without mutating Rush Ludo endpoints.
- **Tasks:**
  - Implement `ludo30xConfigService.js` (versioned immutable publish + Model 1 validator + `Q4` `423 LOCKED` guard + `admin_audit_logs` write).
  - Implement `ludo30xRoundsService.js` (`live`, `rounds`, `rounds/:roundId`, `bets`, worst-case exposure calculation).
  - Implement `ludo30xProfitLossService.js` (round & bet aggregations, observed RTP %, CSV formula-safe export + audit log).
  - Implement `ludo30xAutoRollAdminService.js` (list + conditional stop with audit log), `ludo30xOutboxService.js` (list + `423` gate), and `ludo30xAuditLogService.js`.
  - Mount routes under `/api/v1/admin/ludo-30x` in `admin-backend/src/app.js` (and coordinate `:8080` endpoints/proxy if Option A selected in `Q7.1`).
- **Tests:** Supertest / Node `node:test` API + disposable MongoDB tests covering every endpoint, validation error (`400`), RBAC (`403`), `Q4` lock (`423`), config version atomicity, CSV escaping, and P&L math accuracy.

---

## Step 7.3 – Admin Panel Frontend (`admin/`)

- **Objective:** Build dedicated LUDO 30X admin pages and components inside `admin/src/`.
- **Tasks:**
  - Add `admin/src/api/ludo30x.js` client using existing `getAdminToken()` Bearer flow.
  - Update `admin/src/components/Sidebar.jsx` & `admin/src/App.jsx` with the LUDO 30X navigation group & role badge.
  - Implement `Ludo30xOverviewPage.jsx`, `Ludo30xConfigPage.jsx`, `Ludo30xRoundsPage.jsx` (+ `Ludo30xRoundDetailModal.jsx`), `Ludo30xProfitLossPage.jsx`, `Ludo30xAuditAndOutboxPage.jsx`, and reusable `components/ludo30x/*`.
  - Ensure `admin/vite.config.js` proxies cleanly for both Rush Ludo and LUDO 30X.
- **Tests & Build:** `npm run lint` (`0` errors) and `npm run build` in `admin/`.

---

## Step 7.4 – End-to-End Integration, Security & Regression QA

- **Objective:** Verify live admin controls propagate to the running LUDO 30X game safely and Rush Ludo remains intact.
- **Verification Scenarios:**
  1. Login as `SUPER_ADMIN` / `OPS` / `FINANCE` / `VIEWER` -> verify RBAC UI + API `403` boundaries.
  2. Toggle `enabled` (`false -> true -> false`) with `reason` -> verify `admin_audit_logs` record written (`before`/`after` exact) and Player UI (`/ludo-30x/`) switches between active play and `Ludo30xDisabledState`.
  3. Inspect live round pot/exposure, settled round `rngAuditHash`, and capped bet allocations match Phase 5 DB records.
  4. Verify P&L summary & observed RTP % match raw `ludo30x_rounds` & `ludo30x_bets` sums and CSV export neutralizes `=CMD(...)` injection.
  5. Verify `Outbox` retry remains strictly `423 LOCKED` while `Q4` is disabled.
  6. Regression check all existing Rush Ludo Admin screens (`Dashboard`, `Platforms`, `Profit & Loss`, `Levels`, `Tournaments`, `Settings`) + backend tests (`mvn/gradle test`).
