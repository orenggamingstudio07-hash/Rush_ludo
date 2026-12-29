# LUDO 30X — Sequential Development Roadmap (14 Phases)

No implementation should begin until Phases 1–2 resolve the missing screenshot, game math, and security prerequisites.

---

## Phase 1: Project Preparation & Prerequisite Hardening
- **Objective:** Establish safe branch/env hygiene, fix critical Rush Ludo shared security/DB risks, and extract shared UI/backend primitives without changing Rush Ludo gameplay.
- **Backend Tasks:** Unify `MONGODB_DATABASE` defaults across `backend/` and `admin-backend/`; remove/authenticate `POST /api/v1/admin/credit` and `GET /api/v1/debug/build`; enforce signature verification on `/identity/session/validate`; enable Gradle tests by default (`build.gradle.kts`).
- **Frontend Tasks:** Extract reusable primitives (`AppFrame`, `MainHeader`, `soundController`, `ConfirmDialog`) out of `frontend/app/components/ludo-shell.js` (`9,955` lines) into `frontend/app/components/shared/`; reconcile `NEXT_PUBLIC_API_BASE_URL` defaults across `server-game.js` and `tournaments.js`.
- **Admin Tasks:** Add `VITE_TOURNAMENT_API_BASE_URL` to `admin/.env.example`; fix `"Real"` -> `"Bot"` label bugs in `DashboardPage`, `GamesTable`, `GameDetailModal`.
- **Database Tasks:** Add missing indexes on existing `matches(status, updatedAt)`, `matches(roomId)`, and `wallet_transactions(userId, createdAt)`.
- **Files Affected:** `backend/build.gradle.kts`, `WalletModule.kt`, `IdentityModule.kt`, `BuildDebugController.kt`, `admin-backend/src/config/env.js`, `frontend/app/components/ludo-shell.js`, `admin/.env.example`.
- **Dependencies:** Approval of audit findings.
- **Testing:** Verify Rush Ludo builds (`frontend`, `admin`), syntax checks (`admin-backend`), and full Kotlin unit test suite (`./gradlew test`).
- **Deliverables:** Hardened shared platform baseline & extracted UI component library.
- **Completion Criteria:** Zero unauthenticated admin/debug endpoints; all existing Rush Ludo flows regress-tested and green.

## Phase 2: Architecture & Game Spec Finalization
- **Objective:** Capture the LUDO 30X screenshot, finalize game math (RTP, multipliers, round mode, Auto Roll rules), and sign off API & DB contracts.
- **Backend / Frontend / Admin / DB Tasks:** Complete [LUDO_30X_SCREENSHOT_ANALYSIS.md](./LUDO_30X_SCREENSHOT_ANALYSIS.md) and close all items in [LUDO_30X_OPEN_QUESTIONS.md](./LUDO_30X_OPEN_QUESTIONS.md); finalize OpenAPI + AsyncAPI (WebSocket) specs.
- **Files Affected:** `documentation/ludo-30x-planning/*`, `backend/openapi/ludo30x.json`.
- **Dependencies:** Phase 1 + product/math sign-off + LUDO 30X screenshot.
- **Testing:** Peer review & mathematical Monte Carlo simulation of payout table (RTP verification).
- **Deliverables:** Frozen LUDO 30X Game Design Document, OpenAPI spec, and DB schema spec.
- **Completion Criteria:** Every `D`-classified item moved to `A`/`B`/`C` with signed-off RTP bounds.

## Phase 3: Database Design & Migrations
- **Objective:** Provision `ludo30x_*` and `admin_audit_logs` collections, unique constraints, and TTL/query indexes.
- **Backend / Admin-Backend Tasks:** Add Kotlin `@Document` classes (`Ludo30xConfig`, `Ludo30xRound`, `Ludo30xBet`, `Ludo30xCreditOutbox`) and startup index initializers in `backend/` and `admin-backend/`.
- **Database Tasks:** Create unique indexes on `ludo30x_bets(roundId, userId, clientRequestId)` and `ludo30x_credit_outbox(tranId)`; query indexes on `ludo30x_rounds`, `ludo30x_bets`, `admin_audit_logs`.
- **Files Affected:** `backend/.../ludo30x/Ludo30xModels.kt`, `admin-backend/src/config/indexes.js`.
- **Dependencies:** Phase 2.
- **Testing:** Integration test verifying duplicate `clientRequestId` / `tranId` triggers unique key violation.
- **Deliverables:** Idempotent MongoDB index bootstrap and sample seed config.
- **Completion Criteria:** All collections and indexes verified against MongoDB replica set.

## Phase 4: Backend Foundation (LUDO 30X Module)
- **Objective:** Scaffold isolated `com.craft.ludo.ludo30x` package, feature flags, config loader, and fail-closed Redis lock utilities.
- **Backend Tasks:** Implement `Ludo30xConfigService`, fail-closed `RedisLockService`, `Ludo30xController` skeleton, and WS ticket auth endpoint.
- **Files Affected:** `backend/src/main/kotlin/com/craft/ludo/ludo30x/*`, `application.yml`.
- **Dependencies:** Phase 3.
- **Testing:** Spring WebFlux context load tests and fail-closed Redis lock unit tests (mocking Redis failure -> aborts operation).
- **Deliverables:** Bootable LUDO 30X backend skeleton with active config read/write.
- **Completion Criteria:** `GET /api/v1/ludo-30x/config` returns validated versioned config; fail-closed locks verified.

## Phase 5: Game Engine (Board & Dice)
- **Objective:** Implement server-authoritative LUDO 30X board state transitions, round countdown loop, and `SecureRandom` dice service.
- **Backend Tasks:** Implement `Ludo30xDiceService` (`java.security.SecureRandom`), `Ludo30xBoardEngine`, and `Ludo30xRoundScheduler` (`BETTING_OPEN -> BETTING_LOCKED -> ROLLING -> SETTLING -> RESULT`).
- **Database Tasks:** Persist round state transitions with `@Version` optimistic locking on `ludo30x_rounds`.
- **Files Affected:** `backend/.../ludo30x/Ludo30xDiceService.kt`, `Ludo30xBoardEngine.kt`, `Ludo30xRoundScheduler.kt`.
- **Dependencies:** Phase 4.
- **Testing:** Unit tests for state machine transitions, invalid phase rejections, and chi-square uniformity check on `Ludo30xDiceService` (100k+ rolls).
- **Deliverables:** Authoritative dice & round lifecycle engine.
- **Completion Criteria:** Zero client-trusted dice/outcome paths; scheduler handles multi-instance contention cleanly.

## Phase 6: Multiplier Engine
- **Objective:** Implement deterministic multiplier selection, tile/zone evaluation, max-payout capping, and round audit snapshots.
- **Backend Tasks:** Implement `Ludo30xMultiplierEngine` reading versioned `configVersion` bound to each `Ludo30xRound` at round start.
- **Files Affected:** `backend/.../ludo30x/Ludo30xMultiplierEngine.kt`.
- **Dependencies:** Phase 2 (approved math) + Phase 5.
- **Testing:** Deterministic table-driven unit tests for every multiplier tier, edge case, and max-win cap; 1M-round simulation verifying expected RTP within tolerance.
- **Deliverables:** Tested multiplier & payout calculator.
- **Completion Criteria:** 100% deterministic payout calculation given `(configVersion, diceOutcome, betSelection)`.

## Phase 7: Betting Engine (Manual & Auto Roll)
- **Objective:** Support single/multi-zone bet placement, bet validation, duplicate prevention, and Auto Roll lifecycle.
- **Backend Tasks:** Implement `Ludo30xBettingService` validating session, balance, round phase (`BETTING_OPEN`), min/max stake per selection & total round exposure, and `AutoRoll` state/cancellation.
- **Database Tasks:** Insert `ludo30x_bets` with unique `(roundId, userId, clientRequestId)`.
- **Files Affected:** `backend/.../ludo30x/Ludo30xBettingService.kt`.
- **Dependencies:** Phase 5 & Phase 6.
- **Testing:** Concurrent duplicate-bet tests (20 parallel identical `clientRequestId` requests -> exactly 1 accepted), phase-locked rejection tests, stake limit tests.
- **Deliverables:** Idempotent, race-safe betting endpoints.
- **Completion Criteria:** Zero double-bets or late bets accepted after `bettingEndsAt`.

## Phase 8: Wallet & Atomic Settlement
- **Objective:** Integrate local guest wallets and external `OperationsWalletClient` / `ProviderGameSdkClient` with atomic ledger writes and outbox-backed credit delivery.
- **Backend Tasks:** Debit on bet placement; settle winning bets via `ReactiveMongoTransactionManager` updating `ludo30x_bets`, `wallet_transactions`, `wallet_entries`, and inserting `ludo30x_credit_outbox`; implement `@Scheduled` outbox dispatcher + RabbitMQ/HTTP retry.
- **Files Affected:** `backend/.../ludo30x/Ludo30xSettlementService.kt`, `Ludo30xOutboxWorker.kt`, `WalletModule.kt`.
- **Dependencies:** Phase 7.
- **Testing:** Integration tests for insufficient funds, operator timeout + retry with same `tranId`, outbox recovery after simulated downstream 503, and idempotent settlement re-runs.
- **Deliverables:** Atomic bet debit + outbox-guaranteed payout pipeline.
- **Completion Criteria:** Zero lost credits or double payouts under simulated network failures.

## Phase 9: Frontend UI (LUDO 30X)
- **Objective:** Build the LUDO 30X casino interface reusing extracted Rush Ludo shell, wallet pill, history drawer, settings modal, 3D dice, and sound engine.
- **Frontend Tasks:** Build `/ludo-30x/` route, `Ludo30xBoard` (4-color zones, multiplier tiles, central crown), chip selector, zone/multiplier bet controls, countdown ring, Manual Roll & Auto Roll controls, Join Game flow, win/loss overlay, and recent multiplier strip.
- **Files Affected:** `frontend/app/ludo-30x/**`, `frontend/app/components/ludo30x/*`, `frontend/app/components/shared/*`.
- **Dependencies:** Phase 1 & Phase 2 (screenshot-verified UI).
- **Testing:** Component tests, responsive viewport verification (`340px`, `375px`, `420px` desktop frame), `prefers-reduced-motion` check, `npm run build` + `npm run lint`.
- **Deliverables:** Complete static-exportable LUDO 30X frontend.
- **Completion Criteria:** All controls match approved screenshot and operate cleanly against mock/staging API.

## Phase 10: Real-Time Integration & Reconnection
- **Objective:** Connect `frontend/` LUDO 30X UI to `backend/` REST & WebSocket streams with full reconnect and state-resync recovery.
- **Backend & Frontend Tasks:** Wire `/ws/ludo-30x/tables/{tableId}`, implement server-clock offset sync for countdowns, sequence deduplication, mid-round reconnect hydration (`GET /state`), and fallback polling on WS drop.
- **Files Affected:** `frontend/app/lib/ludo30x-client.js`, `backend/.../ludo30x/Ludo30xWebSocketHandler.kt`.
- **Dependencies:** Phase 8 & Phase 9.
- **Testing:** E2E reconnect tests (disconnect WS during `BETTING_OPEN` -> `ROLLING` -> `SETTLED` and verify client displays exact server outcome and updated wallet).
- **Deliverables:** End-to-end playable LUDO 30X client + server.
- **Completion Criteria:** Zero UI desyncs across browser refreshes and simulated network drops.

## Phase 11: Admin Panel & Admin Backend Integration
- **Objective:** Add LUDO 30X configuration, live round monitoring, player management, aggregated P&L, transaction/outbox views, and RBAC to `admin/` and `admin-backend/`.
- **Admin-Backend Tasks:** Remove hardcoded default `123456` password; implement RBAC (`SUPER_ADMIN`, `OPS`, `FINANCE`, `VIEWER`), password rotation, login rate limiting, MongoDB aggregation P&L pipelines for `ludo30x_rounds`/`ludo30x_bets`, `admin_audit_logs`, and LUDO 30X round history/outbox endpoints.
- **Admin Tasks:** Add URL routing (`react-router-dom` or hash/path routes), role-gated navigation, LUDO 30X Config page, Live Rounds monitor, Betting Reports, Outbox Retry button, and Player Search/Suspend/History view.
- **Files Affected:** `admin-backend/src/**`, `admin/src/**`.
- **Dependencies:** Phase 8 & Phase 10.
- **Testing:** API integration tests for RBAC (`403` for unauthorized roles), P&L aggregation accuracy tests against seeded bets/rounds, `admin` `npm run build` + `npm run lint`.
- **Deliverables:** Full LUDO 30X admin & reporting suite.
- **Completion Criteria:** Every financial figure in Admin P&L matches raw `ludo30x_bets` / `wallet_transactions` totals to the paisa/unit.

## Phase 12: Security Hardening
- **Objective:** Perform dedicated security remediation across all four apps before load/QA sign-off.
- **Tasks:** Enforce WS ticket auth (remove session tokens from URLs where possible), add Express `helmet` + rate limiting + strict input schema validation (Zod/Joi) in `admin-backend/`, verify CORS allowlists (remove localhost defaults in prod configs), run secret & dependency vulnerability scans (`npm audit`, Gradle dependency check).
- **Dependencies:** Phase 11.
- **Testing:** Security checklist verification: replay attacks, negative/overflow bet amounts, unauthorized admin/operator endpoints, cross-user bet cancellation/inspection.
- **Deliverables:** Signed-off security verification report.
- **Completion Criteria:** Zero Critical or High security findings open.

## Phase 13: Testing (Unit, Integration, Load & Fairness)
- **Objective:** Validate correctness, concurrency, and stability under realistic casino traffic.
- **Tasks:** Enable and run full Kotlin unit + Mongo/Redis integration suite; add Node test suite for `admin-backend/`; execute k6/Gatling load tests (concurrent betting spikes before countdown expiry, WS fan-out to 1,000+ viewers, P&L aggregation under 100k+ rounds); execute UI E2E tests (Playwright).
- **Dependencies:** Phase 12.
- **Testing:** Automated CI pipeline passing 100% of unit, integration, E2E, and load thresholds.
- **Deliverables:** Test coverage & load benchmark reports.
- **Completion Criteria:** Zero race-condition failures, p95 bet placement < 150ms, zero dropped settlements.

## Phase 14: Deployment & Launch Readiness
- **Objective:** Deploy Rush Ludo + LUDO 30X safely with observability, backups, alerting, and rollback plan.
- **Tasks:** Configure production secrets/env vars (`MONGODB_DATABASE` unified, `CORS_ORIGINS`, `GAME_SERVER_API_KEY`, `OPERATIONS_INTERNAL_KEY`, rotated admin creds), enable MongoDB replica set backups & Prometheus/Grafana alerts (outbox queue depth, failed external credits, Redis disconnects, abnormal RTP drift), deploy behind feature flag for staged rollout.
- **Dependencies:** Phase 13 + compliance sign-off.
- **Testing:** Staging smoke suite + synthetic round end-to-end verification in production canary.
- **Deliverables:** Production deployment runbook, monitoring dashboards, and rollback procedure.
- **Completion Criteria:** Clean canary rounds settled and reconciled with operator wallet before opening traffic.
