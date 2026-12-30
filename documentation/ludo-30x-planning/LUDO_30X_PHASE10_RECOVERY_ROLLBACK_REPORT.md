# LUDO 30X — Phase 10.8 & 10.9: Recovery, Multi-Instance, Monitoring & Rollback Rehearsal Report

**Date:** 2026-12-30  
**Environment:** Isolated Local Staging (`backend :8080` + `:8081`, `admin-backend :8083`, `ludo30x-staging-mongo :27117 rs0`, `ludo30x-staging-redis :6389`)

---

## 1. Multi-Instance & Fault Recovery Verification

| Scenario | Status | Live Staging Execution Evidence |
| :--- | :---: | :--- |
| **Dual Backend / Scheduler Instances + Redis Distributed Lock (`:8080` & `:8081`)** | **PASS** | Started 2nd JVM (`--server.port=8081`, `APP_INSTANCE_ID=stg_node_2`). Both competed on `ludo30x:lock:table:main`; bet placed via `:8081`, Round `#8` completed cleanly (`uniqueRoundCount == 9`, `0` duplicates), `walletAfter81 = 100200`. |
| **Multi-Instance WebSocket Broadcast Fan-Out** | **PASS (Resolved)** | Implemented Redis Pub/Sub cross-instance broadcasting in `Ludo30xRealtimePublisher` (`${redisChannel}:ludo30x`) with `originId` deduplication and `targetUserId` private filtering; verified unit (`Phase4EngineTests` `10/10`) AND live dual-node (`:8080` -> Redis `:6389` -> `:8081`) where `UserA` received `bet_accepted` + `balance_updated` and `UserB` received only `bet_accepted`. |
| **Redis Outage Fail-Closed & Restart Recovery (`require-redis-lock=true`)** | **PASS** | Stopped `ludo30x-staging-redis` -> bet rejected **`503`** (fail-closed); started `ludo30x-staging-redis` -> `PING=PONG` and immediate subsequent bet returned **`201`**. |
| **Mongo Transient Failure & Crash Recovery (`Q6`)** | **PASS** *(Phase 5/8)* | Pre-roll void & post-roll crash recovery (`Ludo30xPhase5IntegrationTests`) and `WriteConflict` recovery (`Ludo30xPhase5BettingSettlementTests`) passed. |
| **Live Container Restart During Active Round / Cloud Admin Restart** | **NOT TESTED** | Local graceful drain tested; hard `kill -9` mid-roll on live container not separately triggered during Phase 10 script (covered in Phase 5 unit/Mongo recovery tests). |

---

## 2. Monitoring & Staging Rollback Rehearsal Results

| Check | Status | Observed Live Evidence |
| :--- | :---: | :--- |
| **`/actuator/health`, `/liveness`, `/readiness`, `admin-backend /health`** | **PASS** | Backend health probes `UP`; Admin Backend `{"status":"ok","database":"connected"}`. |
| **`/actuator/metrics` (63 metric families)** | **PASS** | Verified live post-load metrics (`jvm.memory.used = 223,512,776`, `process.cpu.usage = 0.0551`, `http.server.requests = 408`). |
| **`/actuator/prometheus` Endpoint** | **PASS (Resolved)** | Added `io.micrometer:micrometer-registry-prometheus` to `backend/build.gradle.kts`; rebuilt `potludo-server-0.1.0.jar` and verified live `GET :8080/actuator/prometheus` returned **HTTP `200 OK`** (`435` metric lines incl. `jvm_memory_used_bytes`, `http_server_requests_seconds`). |
| **Live Staging Graceful Drain Rollback (`enabled: false` mid-round)** | **PASS** | Admin disabled LUDO 30X via `PUT /config` (`enabled: false`) mid-Round `#7`; Round `#7` drained to `COMPLETED`, subsequent `POST /join` returned **`503`**, all **`173`** bets `SETTLED` (`0` `PLACED`, `18,200` staked, `18,500` paid, `0` outbox docs). |
| **Cloud Container Tag Rollback Rehearsal** | **BLOCKED** *(Cloud only)* | Blocked only for external cloud hosting platform. |
