# LUDO 30X — Phase 10.3: Database & Redis Validation Report

**Date:** 2026-12-30  
**Target:** Isolated Local Staging Containers (`ludo30x-staging-mongo` 7.0 `rs0` on `127.0.0.1:27117` + `ludo30x-staging-redis` 7.2 on `127.0.0.1:6389`, database `ludo30x_staging`)

---

## 1. Execution Status Summary

| Validation Category | Status | Live Execution Evidence |
| :--- | :---: | :--- |
| **Isolated Staging MongoDB 7.0 Replica Set (`rs0`, `ludo30x_staging`)** | **PASS** | Initialized `rs0:true` primary (`127.0.0.1:27117`), `16` collections verified including `ludo30x_configs`, `ludo30x_rounds`, `ludo30x_bets`, `ludo30x_auto_rolls`, `ludo30x_table_participants`, `ludo30x_credit_outbox`, `admin_audit_logs`, `admin_accounts`, `admin_sessions`. |
| **MongoDB Startup & Phase 7 Indexes** | **PASS** | Verified live via `mongosh`: `ludo30x_rounds` (`5` indexes incl. `ux_ludo30x_rounds_table_roundNumber`), `ludo30x_bets` (`7` indexes incl. `ux_ludo30x_bets_round_user_clientReq`, `idx_ludo30x_bets_status_settledAt`, `idx_ludo30x_bets_isAutoRoll_createdAt`), auto-roll partial unique index, participant `300s` TTL, and outbox unique constraints. |
| **MongoDB Replica Set ACID Transactions & Coin Conservation** | **PASS** | `173` live settled bets across load & E2E rounds (`18,200` staked, `18,500` paid, `0` non-terminal `PLACED` remaining, `0` `ludo30x_credit_outbox` rows). |
| **Live Redis 7 (`ludo30x-staging-redis`, `6389`)** | **PASS** | `PING -> PONG`; `POST /api/v1/identity/ws-ticket` stored `ludo30x:ws-ticket:<ticket>` with live `TTL=30s`; atomic `GETDEL` deleted key upon WebSocket connect (`""` after consume); replay closed with `0` frames. |
| **Redis Fail-Closed Outage & Restart Recovery (`require-redis-lock=true`)** | **PASS** | Stopped `ludo30x-staging-redis` -> bet attempt returned `503` (fail-closed); started `ludo30x-staging-redis` -> `PING=PONG` and bet returned `201 CREATED`. |
| **Multi-Instance Scheduler Redis Lock (`ludo30x:lock:table:main`)** | **PASS** | Dual backend nodes (`:8080` + `:8081`) ran simultaneously on `ludo30x_staging`; Round `#8` completed with `0` duplicate round numbers (`uniqueRoundCount == 9`). |

**Note on Cloud Managed Staging:** Verified against isolated local Docker Replica Set + Redis 7 containers (`ludo30x-staging-*`, torn down cleanly post-test; primary `RushLudo` Atlas cluster untouched). External managed cloud staging DB/Redis URIs remain separate until cloud infrastructure is provisioned.
