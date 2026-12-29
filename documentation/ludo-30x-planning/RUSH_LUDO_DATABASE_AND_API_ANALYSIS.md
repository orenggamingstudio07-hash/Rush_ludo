# Rush Ludo — Database, Data Flow & API Analysis

## 1. Verified Communication & Data Flow

```mermaid
sequenceDiagram
    participant P as frontend/ (Player Browser)
    participant BE as backend/ (Spring WebFlux 8080)
    participant R as Redis 7
    participant DB as MongoDB
    participant OP as External Operator / Provider
    participant AB as admin-backend/ (Express 8083)
    participant AD as admin/ (Admin Browser)

    P->>BE: POST /api/v1/identity/session/validate or /guest
    BE->>OP: getBalance (2051) / validateSession (if enabled)
    BE->>DB: Save guest_sessions, external_session_bindings, wallet_accounts
    P->>BE: POST /api/v1/lobby/online/join (poll 2s)
    BE->>R: Lock potludo:lock:online-join:userId
    BE->>DB: Find/create WAITING room -> atomic WAITING to STARTING
    BE->>OP: Debit human entry fees (2052) or local wallet tx
    BE->>DB: Persist walletReservations, wallet_transactions, MatchDocument
    P->>BE: WS /ws/matches/{matchId}?sessionToken=...
    BE->>R: Publish/Subscribe potludo:realtime
    BE->>DB: On finish, settle payouts + save FINISHED MatchDocument
    BE->>OP: Enqueue win credit (2052) after tx commit
    AD->>AB: POST /api/v1/admin/auth/login -> GET /profit-loss/*, /settings
    AB->>DB: Query admin_accounts, admin_sessions, matches, rooms, platform_settings
    AD->>BE: GET/POST /api/admin/tournaments/* (same Bearer token)
    BE->>DB: Verify admin_sessions + admin_accounts, mutate tournament_* collections
```

---

## 2. MongoDB Collections & Cross-Service Ownership Matrix

| Collection | Primary Owner | Also Accessed By | Key Fields & Indexes | Consistency Notes |
| :--- | :--- | :--- | :--- | :--- |
| `guest_sessions` | `backend/` | — | `_id` (`sessionToken`), `userId`, `expiresAt` | 30d guest / 16h operator TTL; no explicit TTL index declared in code |
| `external_session_bindings` | `backend/` | — | `_id`, `userId`, `operatorId`, `operatorUserId`, `sessionToken` | Maps external operator tokens to internal `userId` |
| `wallet_accounts` | `backend/` | — | `_id` (`userId`), `availableBalance`, `reservedBalance`, `@Version` | Mutated via `findAndModify` + `@Transactional` |
| `wallet_transactions` | `backend/` | — | `_id` (`roomfee_*`, `rfd_*`, `win_*`), `type`, `roundId`, `createdAt` | Immutable ledger intended; external credit failures logged not rolled back |
| `wallet_entries` | `backend/` | — | `_id`, `transactionId`, `userId`, `direction`, `amount` | Double-entry style rows written by `WalletModule` |
| `idempotency_keys` | `backend/` | — | `_id` (`scope::key`), `responseStatus`, `payload` | Prevents duplicate reservations, refunds, settlements & session events |
| `rooms` | `backend/` | `admin-backend/` (Read) | `_id`, `code`, `mode`, `status`, `seats[]`, `walletReservations[]`, `@Version` | Embedded `walletReservations` is source of truth for P&L bet amounts |
| `matches` | `backend/` | `admin-backend/` (Read & Delete) | `_id`, `roomId`, `status`, `players[]`, `events[]`, `winnerUserId`, `@Version` | **Risk:** `admin-backend` deletes `FINISHED` matches without deleting `rooms` or checking `@Version`; **no indexes** on `(status, updatedAt)` or `roomId` |
| `active_game_players` | `backend/` | — | `_id` (`userId`), `gameId`, `createdAt` | Enforces single active game seat per human |
| `platform_settings` | `admin-backend/` (Write) | `backend/` (Read) | `_id = "global"`, `platformFeePercent`, `platformFeePerPlayer`, `gameLevels[]` | `backend` reads fee % and levels; `admin-backend` auto-seeds and updates |
| `admin_accounts` | `admin-backend/` (Seed/Read) | `backend/` (Read) | `_id`, `email` (**unique**), `passwordHash`, `disabled`, `role` | `backend` checks `disabled` & `role`; `admin-backend` does not |
| `admin_sessions` | `admin-backend/` (Write/Delete) | `backend/` (Read) | `token` (**unique**), `adminId`, `email`, `expiresAt` (**TTL 0**) | Shared session store across Node and Spring Boot |
| `tournaments`, `tournament_*` (6 collections + `tournament_player_locks`) | `backend/` | — | Unique compound indexes on `registrations`, `participants`, `matches`, `rounds`, `rewards` | Managed via `TournamentStore` optimistic `@Version` + 4-attempt retry |

---

## 3. Identified Consistency, Concurrency & Integration Problems

1. **Default Database Name Mismatch (Critical Operational Risk):**
   - `backend/src/main/resources/application.yml` & `MongoDatabaseEnvironmentPostProcessor.kt` fall back to **`potludo`**.
   - `admin-backend/src/config/env.js` falls back to **`Ludo`**.
   - Unless `MONGODB_URI` includes `/dbName` or `MONGODB_DATABASE` is explicitly set identically in both services, `admin/` login, P&L, levels, and tournament admin auth silently diverge across two databases.

2. **Duplicated Financial Calculation Logic Across Services:**
   - `backend/` `WalletModule.kt` computes winner payout and platform fee using `platform_settings.platformFeePercent` and `room.prizePool` at settlement time, storing `potAmount` on `MatchDocument` and writing `wallet_transactions`.
   - `admin-backend/` `RoundsService.js` & `ProfitLossService.js` **re-compute** `winnerAmount` and `platformFee` on the fly from the *current* `platform_settings.platformFeePercent` rather than reading historical settled `wallet_transactions`! Changing `platformFeePercent` in Admin retroactively alters historical P&L reports for old games that do not have an explicit `room.prizePool`.

3. **Unindexed Full-Collection Scans in `admin-backend/`:**
   - `ProfitLossService.loadFinishedGames` fetches every `FINISHED` `MatchDocument` matching the date/player filter into Node memory and performs pagination and operator filtering in JavaScript. Neither `backend/` nor `admin-backend/` creates indexes on `matches(status, updatedAt)` or `matches(roomId)`.

4. **External Operator Credit Split-Brain Risk:**
   - In `WalletModule.payoutWinnerWithFee`, local ledger rows (`MATCH_PAYOUT`, `HOUSE_RAKE`) commit inside `TransactionalOperator` *before* `OperatorGatewayClient.enqueueCredit` calls the external Operations Wallet / Provider SDK. If the external HTTP call fails after retries, local MongoDB records show the payout as settled while the external operator wallet has not received funds, requiring manual log-based replay.

5. **Redis Lock Fail-Open (`AppInstanceCoordinator.withLock`):**
   - When Redis throws an exception, `withLock` catches the error and executes the protected matchmaking/match-tick block *without* a distributed lock (`GameplayModule.kt:1299-1307`), risking double starts or duplicate turn ticks under multi-instance deployments during Redis blips.

6. **Cross-Service `deleteGame` Orphaned State:**
   - `DELETE /api/v1/admin/profit-loss/games/:roundId` in `admin-backend/` deletes the `matches` document without deleting the corresponding `rooms` document or `wallet_transactions`, leaving orphaned rooms and ledger rows.
