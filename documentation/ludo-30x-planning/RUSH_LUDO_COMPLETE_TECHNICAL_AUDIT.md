# Rush Ludo — Complete Technical Audit

**Repository:** `https://github.com/orenggamingstudio07-hash/Rush_ludo`  
**Audit Date:** 2026-12-29  
**Audit Mode:** Read-only inspection of source code, build configs, schemas, and API contracts across `frontend/`, `backend/`, `admin/`, and `admin-backend/`.

---

## 1. Executive Summary & Readiness Assessment

Rush Ludo is a four-application monorepo implementing a real-time multiplayer Ludo platform with guest and external operator wallet support, bot-filled matchmaking, private friend rooms, knockout tournaments, and an administration/reporting suite.

### Overall Production Readiness Snapshot

| Area | Status | Key Evidence & Caveats |
| :--- | :--- | :--- |
| **Player Gameplay (`frontend/` + `backend/`)** | **Working (Demo/Staging Ready)** | Server-authoritative 2P/4P online matchmaking, WebSocket + polling sync, animations, and 3D dice work end-to-end. Offline `/play/computer/` and `/play/local/` are client-only mocks. |
| **Operator Wallet & Session Integration** | **Partially Hardened** | `OperationsWalletClient` (balance 2051 / credit-transfer 2052) and `ProviderGameSdkClient` are implemented, but `POST /api/v1/identity/session/validate` trusts unverified client payloads when external checks are disabled, and `POST /api/v1/admin/credit` is **unauthenticated**. |
| **RNG & Fairness Controls** | **Not Casino-Grade** | Online Classic/Custom dice use `kotlin.random.Random.Default` (non-CSPRNG) and intentionally inject `BotDiceBias` (80% six boost, 80–90% early-roll six window, 30% user kill favor). |
| **Admin Console (`admin/` + `admin-backend/`)** | **Working with Critical Security Gaps** | P&L reporting, level/fee settings, and tournament ops work. Critical gaps: hardcoded default admin (`admin@gmail.com` / `123456`), no RBAC, no rate limiting, and full-collection in-memory scans for P&L. |
| **Automated Test Coverage** | **Disabled in Default Build** | `backend/build.gradle.kts` sets `tasks.test { enabled = false }`; `admin` and `frontend` lint fail on pre-existing React hooks rules; `admin-backend` has no test suite. |

---

## 2. Project Structure & Technology Stack

Measured source footprint (excluding `node_modules`, `build`, `.next`, `dist`, and `backend/src/test`): **39,870 lines across 106 code/config files** (+ 4,395 lines in 28 Kotlin test files).

| Folder | Role | Tech Stack & Verified Versions | Source Size | Entry Point |
| :--- | :--- | :--- | :--- | :--- |
| `frontend/` | Player web application | Next.js `16.2.1` (App Router, `output: "export"`), React `19.2.4`, `Manrope` + `Titan_One` fonts, CSS container queries | 25 files, 20,774 lines | `frontend/app/layout.js`, `frontend/app/page.js` |
| `backend/` | Main game engine, matchmaking, wallet & tournament API | Spring Boot `3.4.4` (WebFlux), Kotlin `2.1.20`, Java `21`, Reactive MongoDB, Reactive Redis, Spring AMQP (`in.oreng:game-sdk:1.0.0`) | 31 files, 11,713 lines (+ 28 test files, 4,395 lines) | `backend/src/main/kotlin/com/craft/ludo/LudoApplication.kt` |
| `admin/` | Administration dashboard | React `19.2.7`, Vite `8.1.1`, Tailwind CSS `4.3.3` | 28 files, 5,318 lines | `admin/index.html`, `admin/src/main.jsx` |
| `admin-backend/` | Admin auth, P&L, settings & round history API | Node.js `>=20`, Express `5.1.0` (`5.2.1` locked), `mongodb` `6.16.0` (`6.21.0` locked), `dotenv` `16.5.0` | 22 files, 2,065 lines | `admin-backend/src/server.js`, `admin-backend/src/app.js` |

---

## 3. Complete System Architecture Diagram

```mermaid
flowchart TB
    subgraph Clients["Client Applications (Browser)"]
        FE["frontend/ (Next.js 16 Static Export, port 3000)"]
        AD["admin/ (React + Vite 8, port 5174)"]
    end

    subgraph Services["Backend Services"]
        BE["backend/ (Spring Boot 3.4.4 WebFlux + Kotlin, port 8080/8082)"]
        AB["admin-backend/ (Node.js + Express 5, port 8083)"]
    end

    subgraph Infra["Shared Data & Messaging Infrastructure"]
        MDB[("MongoDB (Shared DB: potludo / Ludo)")]
        RDS[("Redis 7 (Locks, Heartbeats, Pub/Sub)")]
        RMQ[("RabbitMQ (Configured, unused by code)")]
    end

    subgraph External["External Operator & Provider Systems"]
        OPW["Operations Wallet API (operations.dpbossking.com)"]
        PRV["Provider Game SDK (api.dpbossking.com)"]
    end

    FE -->|"REST / SSE / WS (/api/v1/*, /api/tournaments/*, /ws/*)"| BE
    AD -->|"/api/admin/tournaments/* (Vite proxy -> 8080)"| BE
    AD -->|"/api/v1/admin/* (Vite proxy -> 8083)"| AB
    BE -->|"ReactiveMongoTemplate + Transactions"| MDB
    AB -->|"MongoClient (Read/Write admin & settings, Read/Delete matches)"| MDB
    BE -->|"Distributed Locks, Heartbeats, Pub/Sub"| RDS
    BE -.->|"RabbitTemplate injected, unused"| RMQ
    BE -->|"HTTP Balance (2051) & Credit-Transfer (2052)"| OPW
    BE -->|"Session Validate / Lifecycle Events / SDK Wallet"| PRV
```

---

## 4. Environment Configuration Matrix

### 4.1 `frontend/`
- `NEXT_PUBLIC_API_BASE_URL` — API origin. **Inconsistency:** `frontend/app/lib/server-game.js` defaults to `http://127.0.0.1:8082`, while `frontend/app/lib/tournaments.js` defaults to `http://localhost:8080`.
- `NEXT_PUBLIC_OPERATOR_PLATFORM_ENABLED` — Enables strict operator launch mode (`"1"`, `"true"`, `"enabled"`, `"yes"`).
- `NEXT_PUBLIC_CORS_DEBUG` — Enables diagnostic console logging (`"true"`).

### 4.2 `backend/` (`backend/src/main/resources/application.yml` + optional `backend/.env`)
- **Database & Cache:** `PORT` (`8080`), `MONGODB_URI` (`mongodb://localhost:27017/potludo`), `MONGODB_DATABASE` (resolved via `MongoDatabaseEnvironmentPostProcessor`, fallback `potludo`), `REDIS_HOST` (`localhost`), `REDIS_PORT` (`6379`), `REDIS_USERNAME`, `REDIS_PASSWORD`, `REDIS_SSL_ENABLED` (`false`), `AMQP_URI` (`amqp://guest:guest@localhost:5672`).
- **Session & External Provider:** `APP_SESSION_TTL_DAYS` (`30`), `APP_SESSION_SERVICE_ENABLED` (`false`), `PROVIDER_API_URL` (`https://api.dpbossking.com/api/v1`), `GAME_SERVER_API_KEY`, `APP_OPERATIONS_WALLET_ENABLED` (`false`), `OPERATIONS_API_URL` (`https://operations.dpbossking.com`), `OPERATIONS_INTERNAL_KEY` / `INTERNAL_SERVICE_KEY`.
- **Gameplay & Bot:** `APP_GAMEPLAY_TURN_TIMEOUT_SECONDS` (`30`), `APP_GAMEPLAY_MAX_MISSED_TURNS` (`3`), `APP_GAMEPLAY_ONLINE_ENTRY_FEE` (`100`), `APP_GAMEPLAY_LOBBY_WAIT_MILLIS` (`60000`), `APP_GAMEPLAY_ONLINE_PVP_REAL_PLAYER_THRESHOLD` (`0`), plus 20 `APP_GAMEPLAY_BOT_*` weights.
- **Wallet & Instance:** `APP_WALLET_CURRENCY` (`INR`), `APP_WALLET_GUEST_STARTING_BALANCE` (`100000`), `APP_WALLET_HOUSE_USER_ID` (`house`), `APP_WALLET_GAME_NAME`/`APP_GAME_CODE` (`POTLUDO`), `APP_GAME_ID` (`2`), `APP_INSTANCE_LOCK_KEY_PREFIX` (`potludo:lock`), `APP_INSTANCE_HEARTBEAT_KEY_PREFIX` (`potludo:instance`), `APP_REALTIME_REDIS_CHANNEL` (`potludo:realtime`), `APP_WEB_ALLOWED_ORIGIN_PATTERNS`.

### 4.3 `admin/` (`admin/.env.example`, `admin/vite.config.js`)
- `VITE_API_BASE_URL` (default `/api/v1/admin/profit-loss`)
- `VITE_SETTINGS_API_BASE_URL` (default `/api/v1/admin/settings`)
- `VITE_AUTH_API_BASE_URL` (default `/api/v1/admin/auth`)
- `VITE_TOURNAMENT_API_BASE_URL` (default `/api/admin/tournaments` — present in `admin/src/api/tournaments.js`, missing from `admin/.env.example`)

### 4.4 `admin-backend/` (`admin-backend/.env.example`, `admin-backend/src/config/env.js`)
- `MONGODB_URI` (**required**), `MONGODB_DATABASE` (fallback from URI, else `"Ludo"`), `PORT` (`8083`), `APP_WALLET_CURRENCY` (`INR`), `APP_WALLET_HOUSE_USER_ID` (`house`), `APP_WALLET_PLATFORM_FEE_PER_PLAYER` (`10`), `APP_WALLET_PLATFORM_FEE_PERCENT` (`10`), `APP_WALLET_PAYOUT_RAKE_BASIS_POINTS` (`0`, unused in code), `CORS_ORIGINS` (`http://localhost:5174,http://127.0.0.1:5174`).

---

## 5. Development & Production Startup Commands

| Service | Development Command | Production Build / Run |
| :--- | :--- | :--- |
| **Redis (local)** | `cd backend && docker compose up -d` | Managed Redis (`REDIS_HOST`, `REDIS_PORT`, `REDIS_SSL_ENABLED`) |
| **backend/** | `cd backend && ./gradlew bootRun` | `docker build` (`gradle bootJar --no-daemon` -> `java -jar /app/app.jar`) |
| **admin-backend/** | `cd admin-backend && npm run dev` | `cd admin-backend && npm start` (or `docker compose up --build`) |
| **admin/** | `cd admin && npm run dev` (port `5174`) | `cd admin && npm run build` (static `dist/` bundle) |
| **frontend/** | `cd frontend && npm run dev` (port `3000`) | `cd frontend && npm run build` (static `out/` export) |

**Critical Local Config Pitfall:** `backend/` defaults its MongoDB database fallback to `potludo`, whereas `admin-backend/` defaults its fallback to `Ludo`. In any environment where `MONGODB_URI` omits a database path and `MONGODB_DATABASE` is not explicitly matched across both services, `backend/` and `admin-backend/` will read/write **different MongoDB databases**, breaking admin login, P&L, levels, and tournament admin auth.

---

## 6. Cross-Service Integrations & Communication Summary

1. **`frontend/` → `backend/`**: REST (`X-Session-Token`), SSE (`/api/v1/operator-gateway/logs`), and WebSockets (`/ws/matches/{matchId}`, `/ws/tournaments/{id}`).
2. **`admin/` → `admin-backend/`**: REST with `Authorization: Bearer <token>` for login, P&L summary/games/users, platform fee percentage, and game levels.
3. **`admin/` → `backend/`**: REST with the same `Authorization: Bearer <token>` (shared `admin_sessions` + `admin_accounts` in MongoDB) for `/api/admin/tournaments/*`.
4. **`backend/` → External Services**:
   - Operations Wallet API (`operations.dpbossking.com`) for balance queries and atomic bet/win/refund credit transfers.
   - Provider Game SDK (`in.oreng:game-sdk:1.0.0`, `api.dpbossking.com`) for upstream session validation, event publishing (`TABLE_CREATED`, `ROUND_CREATED`, `ROUND_STARTED`, `ROUND_ENDED`, `ROUND_CANCELLED`), and fallback wallet calls.
   - RabbitMQ (`RabbitTemplate`) is configured in `OperatorCreditRabbitConfig.kt` and injected into `OperatorGatewayClient`, but is never invoked.
