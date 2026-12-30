# LUDO 30X — Phase 10.6: Admin Panel Security & RBAC Validation Report

**Date:** 2026-12-30  
**Environment:** Live Isolated Local Staging (`admin-backend :8083`, `backend :8080`, `admin :5174`, `ludo30x_staging`)

---

## 1. Live RBAC & Security Verification Matrix

| Check | Staging Result | Observed Live Evidence |
| :--- | :---: | :--- |
| Disabled account login (`disabled@staging.local`) | **PASS** | Rejected with HTTP `403`. |
| All 4 active roles (`SUPER_ADMIN`, `OPS`, `FINANCE`, `VIEWER`) login & role claim | **PASS** | Logged into `POST /api/v1/admin/auth/login`; verified exact role & permission lists returned. |
| Server-side RBAC enforcement | **PASS** | `VIEWER` -> `403` on `/profit-loss/summary` and `/bets?userId=...` (and `userId` redacted as `***` on `/bets`); `OPS` -> `403` on `/reports/export`; `FINANCE` -> `403` on `PUT /config`. |
| Live P&L & CSV Export (`FINANCE`) | **PASS** | `GET /profit-loss/summary` HTTP `200` (`roundsCompleted >= 4`); `GET /reports/export?type=bets` HTTP `200` valid CSV stream. |
| Live Config versioning & rollback (`SUPER_ADMIN`) | **PASS** | Extended `bettingSeconds: 25`, verified `enable/disable` transitions recorded in `admin_audit_logs`. |
| Cross-Service Tournament Admin boundary (`:8080`) | **PASS** | `OPS` token rejected HTTP `401` on `:8080/api/admin/tournaments`; `SUPER_ADMIN` accepted HTTP `200`. |
| `Q4` Outbox Retry Lock | **PASS** | `POST /api/v1/admin/ludo-30x/outbox/obx_stg_test/retry` returned HTTP `423` with `error.code = "Q4_OPERATOR_LOCKED"`. |
| Logout session invalidation (`VIEWER`) | **PASS** | `POST /api/v1/admin/auth/logout` HTTP `200`; immediate subsequent `GET /live` with same token returned HTTP `401`. |
| Manual wallet credit/debit controls | **PASS** | Confirmed absent (`0` endpoints, `0` UI controls). |
| Cloud-hosted Staging Admin UI Browser Click-Through | **BLOCKED** *(Cloud URL)* | `:5174` Vite proxy HTTP `200` verified; cloud Admin click-through pending cloud hosting. |
