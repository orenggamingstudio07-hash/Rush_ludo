# LUDO 30X — Phase 10.1 & 10.2: Staging Infrastructure Audit & Staging Configuration

**Date:** 2026-12-30  
**Repository:** `E:\Ludo` (`https://github.com/orenggamingstudio07-hash/Rush_ludo.git`)  
**Mode:** Guest / Local-Coin Mode Staging Configuration Only (`APP_LUDO30X_ENABLED=false` safe default, `APP_LUDO30X_OPERATOR_SETTLEMENT_ENABLED=false`, `APP_LUDO30X_GAME_ID=""`)

---

## 1. Phase 10.1 — Observed Local Infrastructure & Staging Blocker Audit

Direct inspection on `2026-12-30`:
- **Cloud Staging Hosting Credentials:** **NONE CONFIGURED** (no Render, Vercel, Railway, AWS, or Kubernetes staging hosts/tokens present).
- **Primary Environment Files (`backend/.env`, `admin-backend/.env`):** Both point to `cluster0.dvcroj5.mongodb.net/RushLudo` (`MONGODB_DATABASE=RushLudo`). Per **Rule #9** and **Rule #15**, staging deployments and tests MUST NOT use the `RushLudo` database or share production credentials.
- **Local Docker Engine (`docker --version` = `29.1.3`):** Installed on host, **but Docker Desktop daemon (`dockerDesktopLinuxEngine`) is NOT running**, preventing local containerized `redis:7-alpine` or Dockerized MongoDB Replica Set containers from starting automatically.
- **Local MongoDB (`127.0.0.1:27017`, PID `7132`):** Running as **standalone (`setName: null`, `maxWireVersion: 21`)**, which cannot execute multi-document MongoDB ACID transactions required by `Ludo30xBettingService` and `Ludo30xSettlementService`.
- **Local Redis (`localhost:6379`):** **Not listening** (TCP connect failed; no local `redis-server` executable on `PATH`).

**Audit Result for Phase 10.1:** **PASS (Audit Completed)** — Verified build files, Dockerfiles, health endpoints, CORS, WebSocket configuration, and identified exact infrastructure blockers before staging rollout.

---

## 2. Staging vs. Production Environment Separation Matrix

| Component | Staging Target Requirement | Production Target (`Rush Ludo` Default) | Observed Current Workspace State |
| :--- | :--- | :--- | :--- |
| **`backend/`** | Dedicated staging JVM container (`potludo-server-0.1.0.jar`, port `8080`) with staging-only env | Existing production deployment (`APP_LUDO30X_ENABLED=false`) | JAR builds cleanly (`48.4 MB`); **no staging cloud host provisioned** |
| **`admin-backend/`** | Dedicated staging Node 20 container (`src/server.js`, port `8083`) | Existing production deployment | Passes `5/5` tests; **no staging cloud host provisioned** |
| **`frontend/`** | Separate staging static CDN (`next build` -> `out/`, `NEXT_PUBLIC_API_BASE_URL` -> staging backend) | Production URL | Static export `out/` builds cleanly; **no staging CDN provisioned** |
| **`admin/`** | Separate staging static site (`vite build` -> `dist/`, pointing only to staging APIs) | Production Admin URL | Static bundle `dist/` builds cleanly; **no staging host provisioned** |
| **MongoDB** | Dedicated isolated **Replica Set** (`rs0` / separate Atlas staging project & cluster `ludo30x_staging`) | Existing Atlas `RushLudo` DB | Local `:27017` is standalone (`setName: null`); no dedicated staging Atlas URI |
| **Redis 7** | Dedicated isolated Redis 7 TLS instance (`APP_LUDO30X_REQUIRE_REDIS_LOCK=true`) | Existing Redis | `:6379` down, Docker daemon stopped |
| **Secrets & Credentials** | Distinct staging DB user, distinct staging admin password (`seed:admin`), non-prod CORS origins | Production secrets (`RushLudo`) | **Staging secrets not provisioned** |

---

## 3. Infrastructure Configuration Verified Against Source

| Service | Verified Source Artifact | Key Verified Behavior |
| :--- | :--- | :--- |
| **`backend/` Container** | [backend/Dockerfile](file:///e:/Ludo/backend/Dockerfile) | Multi-stage `gradle:jdk21` `bootJar` -> `eclipse-temurin:21-jre`, exposes `8080`. |
| **`admin-backend/` Container** | [admin-backend/Dockerfile](file:///e:/Ludo/admin-backend/Dockerfile), [admin-backend/docker-compose.yml](file:///e:/Ludo/admin-backend/docker-compose.yml) | Non-root `node:20-alpine`, `npm ci --omit=dev`, healthcheck polling `GET /health` on `PORT` (`8083`). |
| **`frontend/` Export** | [frontend/next.config.mjs](file:///e:/Ludo/frontend/next.config.mjs) | `output: "export"`, `trailingSlash: true`, builds static route `/ludo-30x/`. |
| **`admin/` Bundle** | [admin/vite.config.js](file:///e:/Ludo/admin/vite.config.js) | Tailwind + React SPA built to `dist/`; dev proxy splits `/api/admin/tournaments -> :8080` & `/api -> :8083`. |
| **CORS & Headers** | [WebConfig.kt](file:///e:/Ludo/backend/src/main/kotlin/com/craft/ludo/shared/config/WebConfig.kt), [app.js](file:///e:/Ludo/admin-backend/src/app.js) | Backend maps `/api/**` and `/ws/**` using `APP_WEB_ALLOWED_ORIGIN_PATTERNS` (`X-Session-Token` exposed); Admin Backend enforces explicit `CORS_ORIGINS` allowlist + security headers (`nosniff`, `DENY`, `no-store`). |
| **Health Probes** | [application.yml](file:///e:/Ludo/backend/src/main/resources/application.yml#L29-L46), [healthController.js](file:///e:/Ludo/admin-backend/src/controllers/healthController.js) | Backend exposes `/actuator/health`, `/actuator/health/liveness`, `/actuator/health/readiness`, `metrics`, `prometheus`; Admin Backend exposes `/health` (`pingDatabase()`). |

---

## 4. Isolated Staging-Only Environment Templates (Ready for Provisioning)

> [!CAUTION]
> **Do NOT copy production `RushLudo` DB URIs, production passwords, or production API keys into these staging configs.** Keep `APP_LUDO30X_OPERATOR_SETTLEMENT_ENABLED=false` and `APP_LUDO30X_GAME_ID=` empty at all times.

### 4.1 Staging `backend` Env Template
```ini
# Dedicated isolated staging MongoDB Replica Set (NEVER RushLudo production DB)
MONGODB_URI=mongodb+srv://<STAGING_DB_USER>:<STAGING_DB_PASS>@<STAGING-CLUSTER>/ludo30x_staging?retryWrites=true&w=majority
PORT=8080

# Dedicated staging Redis 7
REDIS_HOST=<STAGING_REDIS_HOST>
REDIS_PORT=6379
REDIS_USERNAME=<STAGING_REDIS_USER>
REDIS_PASSWORD=<STAGING_REDIS_PASS>
REDIS_SSL_ENABLED=true

# Explicit staging Guest/Local-Coin activation (NEVER enable in production config defaults)
APP_LUDO30X_ENABLED=true
APP_LUDO30X_AUTO_INIT_INDEXES=true
APP_LUDO30X_TABLE_ID=main
APP_LUDO30X_GAME_CODE=LUDO30X
APP_LUDO30X_GAME_ID=
APP_LUDO30X_OPERATOR_SETTLEMENT_ENABLED=false
APP_LUDO30X_REQUIRE_REDIS_LOCK=true
APP_LUDO30X_BETTING_SECONDS=15

# Strict staging isolation flags
APP_DEBUG_ENABLED=false
APP_SESSION_SERVICE_ENABLED=false
APP_SESSION_ALLOW_UNVERIFIED_OPERATOR_LAUNCH=false
APP_OPERATIONS_WALLET_ENABLED=false
APP_WALLET_GUEST_STARTING_BALANCE=100000
APP_WEB_ALLOWED_ORIGIN_PATTERNS=https://staging-player.example.com,https://staging-admin.example.com
```

### 4.2 Staging `admin-backend` Env Template
```ini
NODE_ENV=production
PORT=8083
TRUST_PROXY=true
MONGODB_URI=mongodb+srv://<STAGING_DB_USER>:<STAGING_DB_PASS>@<STAGING-CLUSTER>/ludo30x_staging?retryWrites=true&w=majority
MONGODB_DATABASE=ludo30x_staging
CORS_ORIGINS=https://staging-admin.example.com
ADMIN_DEFAULT_EMAIL=staging-superadmin@example.com
ADMIN_DEFAULT_PASSWORD=<STRONG_UNIQUE_STAGING_SECRET>
ADMIN_DEFAULT_DISPLAY_NAME=Staging Super Admin
```

### 4.3 Staging `frontend` & `admin` Build-Time Env Templates
```ini
# frontend (.env.staging)
NEXT_PUBLIC_API_BASE_URL=https://staging-api.example.com
NEXT_PUBLIC_OPERATOR_PLATFORM_ENABLED=false
NEXT_PUBLIC_CORS_DEBUG=false

# admin (.env.staging)
VITE_API_BASE_URL=https://staging-admin-api.example.com/api/v1/admin/profit-loss
VITE_SETTINGS_API_BASE_URL=https://staging-admin-api.example.com/api/v1/admin/settings
VITE_AUTH_API_BASE_URL=https://staging-admin-api.example.com/api/v1/admin/auth
VITE_TOURNAMENT_API_BASE_URL=https://staging-api.example.com/api/admin/tournaments
VITE_LUDO30X_ADMIN_API_BASE_URL=https://staging-admin-api.example.com/api/v1/admin/ludo-30x
```

**Production Defaults Check ([application.yml](file:///e:/Ludo/backend/src/main/resources/application.yml#L149-L156)):** Verified untouched (`APP_LUDO30X_ENABLED:false`, `APP_LUDO30X_OPERATOR_SETTLEMENT_ENABLED:false`, empty `APP_LUDO30X_GAME_ID`).
