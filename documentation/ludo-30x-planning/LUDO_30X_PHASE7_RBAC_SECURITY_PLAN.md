# LUDO 30X – Phase 7 RBAC & Security Plan

**Date:** 2026-12-30  
**Scope:** Hardening `admin-backend/` authentication, enforcing role-based access control across `/api/v1/admin/ludo-30x/*`, preserving compatibility with `backend/` (`TournamentStore.kt`), protecting financial exports, and locking `Q4` external settlement.

---

## 1. Existing Security Gaps Found in Audit

1. **Missing RBAC in `admin-backend`:** `admin_accounts` lacks `role` and `disabled` fields; `adminAuthService.resolveSession()` only verifies `admin_sessions.token` + `expiresAt > now`.
2. **Missing `disabled` Account Enforcement in Express:** Unlike Spring Boot `TournamentStore.kt:112`, Express does not check if an admin account was disabled after a session token was issued.
3. **Permissive Legacy Role Fallback in `TournamentStore.kt:113`:** Allows `account["role"] == null` for tournament mutations; must remain carefully coordinated when introducing Phase 7 `role` values (`OPS`, `FINANCE`, `VIEWER`, `SUPER_ADMIN`).
4. **No `admin_audit_logs` Writers:** Zero mutation endpoints currently write immutable before/after audit records.
5. **Default Dev Admin Fallback:** `adminAuthService.js` seeds `admin@gmail.com / 123456` outside production unless explicitly configured via env.

---

## 2. Role & Permission Matrix (Fail-Closed Default)

Supported roles on `admin_accounts.role`:
- **`SUPER_ADMIN`**: Full access across config, live monitor, Auto Roll stops, P&L, CSV exports, audit logs, outbox view (still blocked on `Q4`), and future admin-account management.
- **`OPS`**: Config updates (`enabled`, chips, limits, timers), live exposure monitoring, rounds/bets/Auto Roll inspection, emergency Auto Roll stop, audit logs read. *Cannot export financial CSVs or trigger settlement retries without `Q4`.*
- **`FINANCE`**: Read-only config, P&L + RTP analytics, rounds/bets drill-down, CSV export, outbox read, audit logs read. *Cannot mutate game config or stop Auto Rolls.*
- **`VIEWER`**: Read-only config (without sensitive operational levers), live monitor, rounds history & basic dashboard metrics. *Cannot mutate anything, view audit/outbox internals, or export CSVs.*

| Capability / Endpoint | `SUPER_ADMIN` | `OPS` | `FINANCE` | `VIEWER` |
| --- | :---: | :---: | :---: | :---: |
| `GET /config`, `/config/versions`, `/live` | Yes | Yes | Yes | Yes |
| `PUT /config` (requires `reason`) | Yes | Yes | **403** | **403** |
| `GET /rounds`, `GET /rounds/:roundId` | Yes | Yes | Yes | Yes |
| `GET /bets` | Yes | Yes | Yes | Redacted/Limited |
| `GET /auto-rolls` | Yes | Yes | Yes | Read-only |
| `POST /auto-rolls/:planId/stop` (requires `reason`) | Yes | Yes | **403** | **403** |
| `GET /profit-loss/summary` | Yes | Yes | Yes | Summary Only |
| `GET /reports/export` (CSV) | Yes | **403** | Yes | **403** |
| `GET /outbox` | Yes | Yes | Yes | **403** |
| `POST /outbox/:id/retry` | `423 LOCKED` (`Q4`) | `423 LOCKED` (`Q4`) | **403** | **403** |
| `GET /audit-logs` | Yes | Yes | Yes | **403** |

---

## 3. Legacy `admin_accounts` Role Handling & Cross-Service Parity

- **No Implicit `SUPER_ADMIN` Escalation Without Explicit Migration:** Existing roleless `admin_accounts` rows should NOT silently get `VIEWER`-less or `FINANCE`-less arbitrary access in new LUDO 30X endpoints:
  - Phase 7 seed/migration script (`seedAdmin.js` + one-time backfill) updates the primary seeded dev admin (`admin@gmail.com`) or explicit CLI-specified account to `role: "SUPER_ADMIN", disabled: false`.
  - Any account missing `role` defaults conservatively to `VIEWER` (read-only) in `admin-backend` middleware until assigned an explicit role (see `Q7.2`).
- **Coordinate with `TournamentStore.kt`:** `TournamentStore.kt` accepts `role in ["ADMIN", "SUPER_ADMIN", "admin"]`. Assigning `SUPER_ADMIN` cleanly preserves full Tournament access without modifying `TournamentStore.kt`!

---

## 4. Mandatory Security Controls

1. **Per-Request Active Account Verification:** `requireAdminAuth` checks both `admin_sessions` (`expiresAt > now`) AND `admin_accounts` (`disabled !== true`). Disabling an account immediately revokes all its active sessions (`admin_sessions.deleteMany({ adminId })`).
2. **Server-Enforced `Q4` Guard:**
   - `PUT /api/v1/admin/ludo-30x/config` explicitly rejects any attempt to set `operatorSettlementEnabled: true` or assign an unauthorized `operatorGameId` with `423 LOCKED`.
   - `POST /api/v1/admin/ludo-30x/outbox/:id/retry` returns `423 LOCKED` while `operatorSettlementEnabled === false` or `operatorGameId == null`.
3. **Immutable Audit Logging (`admin_audit_logs`):**
   - Every `PUT /config`, `POST /auto-rolls/:id/stop`, `GET /reports/export`, and rejected/attempted outbox retry writes an append-only `AdminAuditLogDocument` (`adminId`, `adminEmail`, `role`, `action`, `targetType`, `targetId`, `before`, `after`, `reason`, `ip`, `createdAt`).
   - `reason` is strictly required (`3..300` trimmed chars) for every mutation.
4. **Strict Multiplier Invariant Enforcement:** Admin UI and API do **NOT** permit modifying `multipliersBps` away from Model 1 canonical values (`CROWN_30X = 300000 bps`, etc.), preventing unauthorized RTP tampering.
5. **CSV Formula Injection Protection:** Exported CSV fields starting with `=`, `+`, `-`, `@`, `\t`, or `\r` are escaped/prefixed (`'`) to neutralize Excel formula injection.
6. **Sensitive Data Minimization:** Never return `passwordHash`, `sessionToken`, `operatorToken`, or player session keys in admin responses or logs.
7. **Token Hygiene:** Store `Cache-Control: no-store`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`; log auth failures without logging passwords or Bearer tokens.
