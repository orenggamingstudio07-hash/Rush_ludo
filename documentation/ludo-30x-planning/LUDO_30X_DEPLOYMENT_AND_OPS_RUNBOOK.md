# LUDO 30X — Staging & Deployment Architecture, Security Checklist & Operational Runbooks

**Document Version:** Phase 9 (`2026-12-30`)  
**Target Mode:** Guest / Local-Coin Mode Only (`APP_LUDO30X_ENABLED=false` safe default, `APP_LUDO30X_OPERATOR_SETTLEMENT_ENABLED=false`, `APP_LUDO30X_GAME_ID=""`)  
**Scope:** Covers all four Rush Ludo + LUDO 30X applications (`frontend/`, `backend/`, `admin-backend/`, `admin/`), MongoDB Replica Set, and Redis 7 without modifying traditional Rush Ludo.

---

## 1. Deployment Architecture & Network Topology

```mermaid
flowchart LR
    P["Player Browser (Mobile/Desktop)"] -->|"HTTPS (Static Export: next build)"| FE["frontend/ (:3000 dev / Static CDN prod)"]
    FE -->|"REST + X-Session-Token / WSS Ticket"| BE["backend/ (Spring Boot WebFlux :8080)"]

    A["Admin Browser"] -->|"HTTPS (Vite Static: dist/)"| AD["admin/ (:5174 dev / Static Site prod)"]
    AD -->|"VITE_* / /api/v1/admin/tournaments"| BE
    AD -->|"VITE_* / /api/v1/admin/ludo-30x/* + Auth"| AB["admin-backend/ (Node 20 Express 5 :8083)"]

    BE <-->|"Replica Set Transactions + Change-safe Indexes"| MDB[("MongoDB Atlas / Replica Set")]
    BE <-->|"Locks + WS Tickets (fail-closed when require-redis-lock=true)"| RED[("Redis 7")]
    AB <-->|"RBAC + Aggregations + Audit Logs + Config Versions"| MDB

    BE -. "DORMANT / LOCKED (Q4): operator-settlement-enabled=false" .-> OP["External Operator Gateway"]
```

### Key Architectural Boundaries
- **Traditional Rush Ludo Unchanged:** Existing routes (`/play/*`, `/tournaments/*`, `/api/admin/tournaments/*`, `/api/v1/rounds/*`, `/api/v1/admin/profit-loss`, `/api/v1/admin/settings`) remain completely isolated and functional.
- **LUDO 30X Module Isolation:** All LUDO 30X gameplay runs under `com.craft.ludo.ludo30x`, `/ludo-30x`, `/api/v1/ludo-30x/*`, `/ws/ludo-30x/tables/{tableId}`, `/api/v1/admin/ludo-30x/*`, and `ludo30x_*` + `admin_audit_logs` collections.
- **Zero Real-Money Dispatch (`Q4`):** Outbox workers remain dormant and admin retry / operator config toggles return HTTP `423 Q4_OPERATOR_LOCKED` while `operatorSettlementEnabled=false` or `operatorGameId` is unset.

---

## 2. Build, Container & Startup Reference

| Component | Runtime | Build Command | Startup Command | Default Port / Health Probe |
| :--- | :--- | :--- | :--- | :--- |
| **`backend/`** | JDK 21 (Eclipse Temurin 21 JRE), Spring Boot 3.4.4 / Kotlin 2.1.20 | `.\gradlew.bat bootJar --no-daemon` (or [backend/Dockerfile](file:///e:/Ludo/backend/Dockerfile)) | `java -jar /app/app.jar` | `:8080` (`PORT`) — `GET /actuator/health`, `/actuator/health/liveness`, `/actuator/health/readiness` |
| **`admin-backend/`** | Node.js `>=20` Alpine, Express 5.1.0 | `npm ci --omit=dev` (or [admin-backend/Dockerfile](file:///e:/Ludo/admin-backend/Dockerfile)) | `npm start` (`node src/server.js`) | `:8083` (`PORT`) — `GET /health` |
| **`frontend/`** | Next.js 16.2.1 (`output: "export"`), React 19.2.4 | `npm ci && npm run build` -> static `out/` | Serve static `out/` via CDN / Nginx (dev: `npm run dev`) | `:3000` (dev), route `/ludo-30x/` |
| **`admin/`** | React + Vite 8.4.6 + Tailwind CSS | `npm ci && npm run build` -> static `dist/` | Serve static `dist/` via Static Hosting (dev: `npm run dev`) | `:5174` (dev Vite proxy routes `/api/admin/tournaments -> :8080`, `/api -> :8083`) |

---

## 3. Environment Configuration Matrix (Production-Safe Defaults)

### 3.1 `backend/` (`backend/src/main/resources/application.yml`)

| Variable | Production-Safe Default | Staging Guest-Mode Override (Explicit Only) | Notes |
| :--- | :--- | :--- | :--- |
| `MONGODB_URI` | `mongodb://localhost:27017/potludo` | Atlas / Replica Set URI (`retryWrites=true` supported on Atlas; use replica set required for multi-doc transactions) | Multi-doc `TransactionalOperator` requires a Replica Set. |
| `PORT` | `8080` | Provider-injected `$PORT` | Set `server.forward-headers-strategy=framework`. |
| `REDIS_HOST`, `REDIS_PORT`, `REDIS_USERNAME`, `REDIS_PASSWORD`, `REDIS_SSL_ENABLED` | `localhost`, `6379`, empty, empty, `false` | Managed TLS Redis (`REDIS_SSL_ENABLED=true`) | Used for `ludo30x:lock:*` & single-use `ludo30x:ws-ticket:*`. |
| `APP_LUDO30X_ENABLED` | **`false`** (Mandatory Default) | `true` **only** when staging/local guest rollout explicitly enabled | Keep `false` on deployment until explicit rollout approval. |
| `APP_LUDO30X_AUTO_INIT_INDEXES` | `true` | `true` | Runs additive idempotent `Ludo30xMongoIndexInitializer`. |
| `APP_LUDO30X_TABLE_ID` | `main` | `main` | Primary shared table ID. |
| `APP_LUDO30X_GAME_CODE` | `LUDO30X` | `LUDO30X` | Internal staging identifier. |
| `APP_LUDO30X_GAME_ID` | **Empty `""`** (Mandatory) | **Keep Empty** | `Q4`: never invent an operator game ID. |
| `APP_LUDO30X_OPERATOR_SETTLEMENT_ENABLED` | **`false`** (Mandatory) | **`false`** | Real-money settlement permanently blocked. |
| `APP_LUDO30X_REQUIRE_REDIS_LOCK` | `false` | Set `true` whenever Redis is provisioned | Enables fail-closed distributed locks. |
| `APP_LUDO30X_PARTICIPANT_TTL_SECONDS` | `300` | `300` | Controls TTL eviction on `ludo30x_table_participants`. |
| `APP_LUDO30X_MIN_BET_COINS` | `10` | `10` | Multiples of `10`, matching chip minimum. |
| `APP_LUDO30X_MAX_BET_PER_COLOR_COINS` | `10000` | `10000` | Cumulative per-color cap per user per round. |
| `APP_LUDO30X_MAX_TOTAL_BET_PER_ROUND_COINS` | `25000` | `25000` | Cumulative total stake cap across colors per round. |
| `APP_LUDO30X_MAX_PAYOUT_PER_BET_COINS` | `300000` | `300000` | Combined gross payout cap per bet slip (`Q1`). |
| `APP_LUDO30X_MAX_TABLE_EXPOSURE_COINS` | `5000000` | `5000000` | Max round table liability enforced inside tx. |
| `APP_LUDO30X_BETTING_SECONDS` | `15` | `15` | Valid range `5..120` seconds. |
| `APP_WEB_ALLOWED_ORIGIN_PATTERNS` | Localhost + Vercel/prod origins | Exact HTTPS origin allowlist | Restrict to approved frontend/admin domains in prod. |
| `APP_OPERATIONS_WALLET_ENABLED` | `false` | `false` | Keep `false` in Guest / Local-Coin mode. |
| `APP_SESSION_SERVICE_ENABLED` | `false` | `false` | Keep `false` unless operator SSO explicitly integrated. |

### 3.2 `admin-backend/` (`admin-backend/src/config/env.js`)

| Variable | Default / Production Requirement | Notes |
| :--- | :--- | :--- |
| `MONGODB_URI` | Required (no fallback) | Must point to the same MongoDB database cluster as `backend/`. |
| `MONGODB_DATABASE` | Parsed from URI or `potludo` (set `RushLudo` explicitly) | Shared database between `backend` and `admin-backend`. |
| `PORT` | `8083` (or host-injected `PORT`) | HTTP listener port. |
| `CORS_ORIGINS` | `http://localhost:5174,http://127.0.0.1:5174` | Must be exact comma-separated admin UI HTTPS origins (wildcard `*` rejected by `cors.js`). |
| `TRUST_PROXY` | Unset (`false`) | Set `TRUST_PROXY=true` behind Nginx/Cloudflare/Render LB so `request.ip` rate limiter & audit IPs reflect client IP. |
| `NODE_ENV` | `development` (set `production` on deploy) | In `NODE_ENV=production`, default insecure `admin@gmail.com`/`123456` seeding is disabled unless `ADMIN_DEFAULT_EMAIL` + `ADMIN_DEFAULT_PASSWORD` are set. |
| `ADMIN_DEFAULT_EMAIL` / `ADMIN_DEFAULT_PASSWORD` / `ADMIN_DEFAULT_DISPLAY_NAME` | Empty in production | Set strongly when running initial `npm run seed:admin`. |

### 3.3 `frontend/` & `admin/` Build-Time Variables

- **`frontend/.env.local`:**
  - `NEXT_PUBLIC_API_BASE_URL`: Public HTTPS origin of `backend/` (e.g., `https://api.example.com`)
  - `NEXT_PUBLIC_OPERATOR_PLATFORM_ENABLED=false`
  - `NEXT_PUBLIC_CORS_DEBUG=false`
- **`admin/.env.local` (or hosting static env):**
  - `VITE_API_BASE_URL=https://<admin-backend>/api/v1/admin/profit-loss`
  - `VITE_SETTINGS_API_BASE_URL=https://<admin-backend>/api/v1/admin/settings`
  - `VITE_AUTH_API_BASE_URL=https://<admin-backend>/api/v1/admin/auth`
  - `VITE_TOURNAMENT_API_BASE_URL=https://<backend>/api/admin/tournaments`
  - `VITE_LUDO30X_ADMIN_API_BASE_URL=https://<admin-backend>/api/v1/admin/ludo-30x`

---

## 4. Database (MongoDB Replica Set) & Redis Setup

### 4.1 MongoDB Collections & Index Inventory (100% Additive & Idempotent)

1. **`backend` (`Ludo30xIndexCatalog` in [Ludo30xMongoIndexInitializer.kt](file:///e:/Ludo/backend/src/main/kotlin/com/craft/ludo/ludo30x/Ludo30xMongoIndexInitializer.kt)) — 16 indexes across 7 collections:**
   - `ludo30x_configs`: `ux_ludo30x_configs_version` (`version: -1`, unique), `idx_ludo30x_configs_table_active_version` (`tableId, active, version: -1`)
   - `ludo30x_rounds`: `ux_ludo30x_rounds_table_roundNumber` (`tableId, roundNumber: -1`, unique), `idx_ludo30x_rounds_table_status_bettingEndsAt`, `idx_ludo30x_rounds_table_settledAt`, `idx_ludo30x_rounds_status_updatedAt`
   - `ludo30x_bets`: `ux_ludo30x_bets_round_user_clientReq` (`roundId, userId, clientRequestId`, unique), `idx_ludo30x_bets_round_status`, `idx_ludo30x_bets_user_createdAt`, `idx_ludo30x_bets_operator_settledAt`
   - `ludo30x_auto_rolls`: `ux_ludo30x_autoroll_active_user_table` (`tableId, userId`, partial unique where `status == "ACTIVE"`), `idx_ludo30x_autoroll_table_status`
   - `ludo30x_table_participants`: `idx_ludo30x_participants_table_lastSeenAt`, `ttl_ludo30x_participants_lastSeenAt` (TTL `300s`)
   - `ludo30x_credit_outbox`: `ux_ludo30x_outbox_tranId` (unique), `ux_ludo30x_outbox_betId` (unique), `idx_ludo30x_outbox_status_nextRetryAt`
   - `admin_audit_logs`: `idx_admin_audit_createdAt`, `idx_admin_audit_target_createdAt`, `idx_admin_audit_admin_createdAt`
2. **`admin-backend` ([adminAuthService.js](file:///e:/Ludo/admin-backend/src/services/adminAuthService.js)) — Additional auth & reporting indexes:**
   - `admin_accounts`: unique `email`, `idx_admin_accounts_role_disabled`
   - `admin_sessions`: unique `token`, TTL on `expiresAt` (`expireAfterSeconds: 0`)
   - `ludo30x_bets`: `idx_ludo30x_bets_status_settledAt`, `idx_ludo30x_bets_isAutoRoll_createdAt`
   - `ludo30x_auto_rolls`: `idx_ludo30x_autoroll_status_updatedAt`
   - `matches` (shared legacy): `idx_matches_status_updatedAt`, `idx_matches_roomId`

> [!IMPORTANT]
> Multi-document ACID transactions (`TransactionalOperator`) in `Ludo30xBettingService` and `Ludo30xSettlementService` require MongoDB to run as a **Replica Set** (`rs0` / MongoDB Atlas). Co-locate the backend JVM and MongoDB primary in the same cloud region (`< 5ms` RTT) to maximize `serializeRoundTx` throughput.

### 4.2 Redis 7 Keyspaces & Configuration

- Startup reference: [backend/docker-compose.yml](file:///e:/Ludo/backend/docker-compose.yml) (`redis:7-alpine`, port `6379`).
- Key prefixes used by LUDO 30X ([Ludo30xRedisLockService.kt](file:///e:/Ludo/backend/src/main/kotlin/com/craft/ludo/ludo30x/Ludo30xRedisLockService.kt)):
  - `ludo30x:lock:table:{tableId}` — `5s` TTL distributed scheduler lock with owner-verified Lua release script
  - `ludo30x:lock:bet:{roundId}:{userId}` — `5s` TTL per-user round bet serialization lock
  - `ludo30x:ws-ticket:{ticket}` — Single-use short-lived WebSocket auth ticket (`consumeTicket` atomic `GETDEL`)
- Production posture: Set `APP_LUDO30X_REQUIRE_REDIS_LOCK=true` so Redis outages fail closed (`503`) instead of risking split-brain table ticks.

---

## 5. Monitoring, Metrics & Logging Standards

### 5.1 Health & Prometheus Endpoints
- **Spring Boot (`backend/`):** Expose only `health,info,metrics,prometheus` ([application.yml](file:///e:/Ludo/backend/src/main/resources/application.yml#L43-L46)):
  - Liveness: `GET /actuator/health/liveness`
  - Readiness: `GET /actuator/health/readiness` (verifies MongoDB + Redis connectivity)
  - Metrics scrape: `GET /actuator/prometheus`
- **Admin Backend (`admin-backend/`):**
  - Health: `GET /health` -> executes `pingDatabase()` (`{ status: "ok", database: "connected" }`).

### 5.2 Key Signals & Alert Thresholds

| Signal | Alert Condition | Action |
| :--- | :--- | :--- |
| Stuck Round (`SETTLING` or `BETTING_LOCKED` age > `30s`) | Any `ludo30x_rounds` doc unchanged past expected phase duration | Inspect `backend` logs for `settlement` retries / Mongo latency; verify scheduler lock ownership. |
| Failed Bet Settlement (`PLACED` remaining) | Warning log `"Keeping round ... in SETTLING: N bets still PLACED"` | Check `wallet_accounts` / Mongo replica-set primary health; recovery runs automatically on next tick. |
| High Concurrency Exhaustion (`409`) | Spike in `"Betting round is experiencing high concurrency; please retry."` | Check app-to-Mongo RTT and region co-location (`serializeRoundTx` throughput). |
| Redis Failure (when `require-redis-lock=true`) | `503 Service Unavailable` + log `"Fail-closed Redis lock ... aborted"` | Restore Redis connectivity before re-enabling bets; scheduler pauses safely. |
| P&L Observed RTP Drift | Sustained drift > `±5%` from `95.3472%` over `>10,000` rounds | Review `GET /api/v1/admin/ludo-30x/profit-loss/summary` and verify `ux_ludo30x_configs_version` invariants. |
| Unexpected Outbox Records (`ludo30x_credit_outbox`) | Any document created while `operatorSettlementEnabled=false` | Treat as Severity-1 incident; keep `423 Q4_OPERATOR_LOCKED` intact and halt table. |

### 5.3 Logging Hygiene
- Never log `X-Session-Token`, bearer session tokens, passwords, `MONGODB_URI` credentials, or full stack traces to API responses (`errorHandler.js` masks non-HttpErrors cleanly).
- Keep `APP_DEBUG_ENABLED=false` in staging/production.

---

## 6. Backup, Recovery & Rollback Procedures

### 6.1 MongoDB Backup & Restore
- **Automated Snapshots / PITR:** Enable Atlas Continuous Cloud Backup (or daily `mongodump --oplog` every 6 hours with 7–30 day retention) covering both Rush Ludo and LUDO 30X collections (`ludo30x_*`, `wallet_accounts`, `wallet_transactions`, `idempotency_keys`, `admin_accounts`, `admin_audit_logs`).
- **Pre-Rollout Backup Rule:** Before flipping `enabled: true` in any new environment, verify a fresh MongoDB snapshot exists so `ludo30x_*` and wallet state can be audited cleanly.

### 6.2 Crash Recovery Behavior (Verified in Phase 5 & Phase 8)
- **Post-Roll Crash (`SETTLING` with persisted `winningZone`, `dice1`, `dice2`):** Next scheduler tick resumes settling only `PLACED` bets cleanly via idempotency key `l30x:settle:${bet.id}`; already `SETTLED` bets are never re-paid and dice are never rerolled.
- **Pre-Roll Crash (`BETTING_LOCKED` or `ROLLING` stalled without result):** Next tick voids remaining `PLACED` bets (`LUDO30X_VOID_REFUND`), restores original stakes once via `l30x:void:${bet.id}`, and marks round `VOIDED` only after `PLACED == 0`.

### 6.3 Rollback Playbook (Zero Downtime / Graceful Drain)
1. **Immediate Game Disable (Preferred — Zero In-Flight Bet Loss):**
   - Call `PUT /api/v1/admin/ludo-30x/config` (as `SUPER_ADMIN` or `OPS`) with `{ "enabled": false, "reason": "Emergency disable / rollback" }` OR update `enabled=false` via Admin UI Config page.
   - Because of `Q7.3` graceful drain ([Ludo30xRoundScheduler.kt](file:///e:/Ludo/backend/src/main/kotlin/com/craft/ludo/ludo30x/Ludo30xRoundScheduler.kt)), any round with active bets finishes `ROLLING -> SETTLING -> RESULT -> COMPLETED`, active Auto Roll plans cease cleanly without betting on `N+1`, and no new rounds open.
2. **Stop Active Auto Roll Plans (If Required Individually):**
   - Use Admin UI Ops or `POST /api/v1/admin/ludo-30x/auto-rolls/{planId}/stop` (`STOPPED_ADMIN`).
3. **Hard Feature Kill Switch (`backend` Restart):**
   - Ensure `APP_LUDO30X_ENABLED=false` in env and restart `backend`. `/api/v1/ludo-30x/*` (except read-only `/config`) returns `503 Service Unavailable`, while Rush Ludo gameplay continues unaffected.
4. **Artifact / Code Rollback:**
   - Re-deploy previous container tags / static bundles (`dist/`, `out/`). Because all LUDO 30X MongoDB collections (`ludo30x_*`) and indexes are isolated and additive, no destructive schema rollback is needed and traditional Rush Ludo data stays intact.

---

## 7. Pre-Deployment Security Checklist

- [x] `app.ludo30x.enabled=false` default verified in [application.yml](file:///e:/Ludo/backend/src/main/resources/application.yml#L150).
- [x] `app.ludo30x.operator-settlement-enabled=false` & `operator-game-id` empty (`Q4`).
- [x] `APP_DEBUG_ENABLED=false`, `APP_OPERATIONS_WALLET_ENABLED=false`, `APP_SESSION_SERVICE_ENABLED=false`.
- [x] Admin `NODE_ENV=production` suppresses fallback demo admin credentials unless explicitly seeded via `ADMIN_DEFAULT_EMAIL` / `ADMIN_DEFAULT_PASSWORD`.
- [x] Roleless legacy `admin_accounts` fail closed to `VIEWER`; `OPS`/`FINANCE`/`VIEWER` rejected by `/api/admin/tournaments/*` (`TournamentAdminAuthTests` `4/4` pass).
- [x] Admin HTTP hardening active: `x-powered-by` stripped, `nosniff`, `X-Frame-Options: DENY`, `no-referrer`, `Cache-Control: no-store`, 32 KB JSON limit (`413`), malformed JSON (`400`), `NoSQL` / prototype-pollution checks, brute-force `429` login rate limit, CSV formula injection neutralization.
- [x] Single-use WS ticket replay rejection & cross-user history isolation verified.
- [ ] **Production Deployment Pending Items (Must Configure at Deploy Time):**
  - Replace local `CORS_ORIGINS` / `APP_WEB_ALLOWED_ORIGIN_PATTERNS` with exact production HTTPS origins.
  - Set `TRUST_PROXY=true` on `admin-backend` when behind reverse proxy / load balancer.
  - Set `APP_LUDO30X_REQUIRE_REDIS_LOCK=true` with TLS Redis (`REDIS_SSL_ENABLED=true`).
  - Run `npm run seed:admin` in `admin-backend` with strong production credentials (never `admin@gmail.com` / `123456`).

---

## 8. Operational Runbooks

### Runbook A: Admin Enabling / Disabling LUDO 30X in Staging
1. Confirm `backend` (`:8080`) `/actuator/health/readiness` and `admin-backend` (`:8083`) `/health` return `200 OK`.
2. Verify `app.ludo30x.operator-settlement-enabled=false` and `operatorGameId=null` via `GET /api/v1/admin/ludo-30x/config`.
3. As `SUPER_ADMIN` or `OPS`, toggle `enabled: true` with mandatory audit reason (`3–300` chars). Verify audit log entry `LUDO30X_CONFIG_UPDATE` appears in `admin_audit_logs`.
4. If HTTP `409 CONCURRENT_CONFIG_UPDATE` (`E11000`) occurs, reload the Config page to fetch the latest `version` and re-submit.

### Runbook B: Admin P&L & CSV Export Inspection
1. Authenticate as `FINANCE` or `SUPER_ADMIN` (`OPS` can view summary, `VIEWER` gets `403`).
2. `GET /api/v1/admin/ludo-30x/profit-loss/summary` reports all totals in `"COINS"` (`GUEST_LOCAL_COIN` mode) grouped by `Asia/Kolkata` (`IST`) settled dates.
3. Export CSV via `GET /api/v1/admin/ludo-30x/reports/export?type=pnl|rounds|bets` — verify formula-prefixed player display names are escaped with `'`.

### Runbook C: Investigating Q4 / Outbox Retry Requests
- Any `POST /api/v1/admin/ludo-30x/outbox/{id}/retry` MUST return `423 Q4_OPERATOR_LOCKED` and log `LUDO30X_OUTBOX_RETRY_BLOCKED`. Do **not** override this lock without written operator contract sign-off (`Q4`).
