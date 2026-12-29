# Rush Ludo — Main Backend Architecture (`backend/`)

## 1. Spring Boot & Kotlin Architecture

- **Framework:** Spring Boot `3.4.4` (WebFlux reactive stack on Netty), Kotlin `2.1.20`, Java `21` toolchain (`backend/build.gradle.kts`).
- **Entrypoint:** `LudoApplication` (`backend/src/main/kotlin/com/craft/ludo/LudoApplication.kt`) with `@SpringBootApplication`, `@ConfigurationPropertiesScan`, `@EnableScheduling`.
- **Database Configuration:** `MongoDatabaseEnvironmentPostProcessor` (registered in `backend/src/main/resources/META-INF/spring.factories`) resolves database name in order: explicit `spring.data.mongodb.database` -> `MONGODB_DATABASE` -> URI path -> fallback `"potludo"`. `PersistenceConfig.kt` configures `ReactiveMongoTransactionManager` and `TransactionalOperator`.
- **CORS & Startup Diagnostics:** `WebConfig.kt` configures `CorsWebFilter` from `app.web.allowed-origin-patterns` and logs presence/absence of key env vars at startup (`ApplicationReadyEvent`).
- **Module Layout (`backend/src/main/kotlin/com/craft/ludo/`):**
  - `identity/` — `IdentityModule.kt` (guest & operator session lifecycle, profile updates)
  - `session/` — `SessionServiceModule.kt` (`ExternalSessionBindingDocument`, `SessionLifecyclePublisher`)
  - `provider/` — `ProviderGameSdkClient.kt` (upstream REST `/sessions/validate`, `/sessions/events`, and `in.oreng.gamesdk.ProviderGameServerSDK`)
  - `operator/` — `OperationsWalletClient.kt`, `OperatorGatewayModule.kt`, `OperatorCreditRabbitConfig.kt`
  - `wallet/` — `WalletModule.kt` (accounts, reservations, refunds, payouts, house profit, 7-day ledger, platform settings mirror)
  - `gameplay/` — `GameplayModule.kt`, `OnlineMatchmakingService.kt`, `GameParticipationGate.kt`, `TournamentMatchRules.kt`, `bot/*` (`BotDiceBias.kt`, `BotKillStalk.kt`, `BotModels.kt`, `SuperiorBotConfiguration.kt`, `SuperiorBotEngine.kt`)
  - `tournament/` — `TournamentController.kt`, `TournamentService.kt`, `TournamentBracketService.kt`, `TournamentStore.kt`, `TournamentModels.kt`, `TournamentRealtime.kt`
  - `shared/` — `ApiSupport.kt`, `BuildDebugController.kt`, `AppProperties.kt`, `MongoDatabaseEnvironmentPostProcessor.kt`, `PersistenceConfig.kt`, `WebConfig.kt`, `SupportTypes.kt`

---

## 2. REST & WebSocket API Reference

### 2.1 Identity, Operator Gateway & Wallet
| Controller (`File`) | Method & Path | Auth | Purpose |
| :--- | :--- | :--- | :--- |
| `IdentityController` (`IdentityModule.kt`) | `POST /api/v1/identity/guest` | None | Create guest session (30d TTL) + seed 100,000 INR wallet |
| `IdentityController` | `POST /api/v1/identity/session/validate` | None | Bind operator launch params to local session + sync balance |
| `IdentityController` | `GET /api/v1/identity/me` | `X-Session-Token` | Return active session profile |
| `IdentityController` | `PATCH /api/v1/identity/profile` | `X-Session-Token` | Update `displayName` |
| `OperatorGatewayLogController` (`OperatorGatewayModule.kt`) | `GET /api/v1/operator-gateway/logs` | `?sessionToken=` | SSE stream of operator gateway debug/telemetry events |
| `WalletController` (`WalletModule.kt`) | `GET /api/v1/wallet` | `X-Session-Token` | Balances + last 7 days of `wallet_transactions` |
| `AdminWalletController` (`WalletModule.kt`) | `POST /api/v1/admin/credit` | **None (Unauthenticated)** | Credit arbitrary `amount` to any `userId` |
| `BuildDebugController` (`BuildDebugController.kt`) | `GET /api/v1/debug/build` | **None (Unauthenticated)** | Exposes local build path, bean names, classloader info |

### 2.2 Lobby, Match Engine & Realtime
| Controller / Handler (`File`) | Method & Path | Auth | Purpose |
| :--- | :--- | :--- | :--- |
| `LobbyController` (`GameplayModule.kt`) | `GET /api/v1/lobby/rooms` | None | List all rooms & seats |
| `LobbyController` | `GET /api/v1/lobby/levels` | None | List enabled levels from `platform_settings` (`?players=2\|4`) |
| `LobbyController` | `POST /api/v1/lobby/online/join` | `X-Session-Token` | Join/poll public matchmaking or resume active match |
| `LobbyController` | `POST /api/v1/lobby/online/leave` | `X-Session-Token` | Leave waiting lobby or forfeit active online match |
| `LobbyController` | `GET /api/v1/lobby/private/current` | `X-Session-Token` | Current private room or active match |
| `LobbyController` | `POST /api/v1/lobby/private/create` | `X-Session-Token` | Create 2P/4P private room (entry fee from config) |
| `LobbyController` | `POST /api/v1/lobby/private/join` | `X-Session-Token` | Join private room by case-insensitive code |
| `LobbyController` | `POST /api/v1/lobby/private/host` | `X-Session-Token` | Transfer host to `{ targetUserId }` |
| `LobbyController` | `POST /api/v1/lobby/private/start` | `X-Session-Token` | Host-only start when room is full |
| `LobbyController` | `POST /api/v1/lobby/private/leave` | `X-Session-Token` | Leave private lobby or forfeit round |
| `MatchController` (`GameplayModule.kt`) | `GET /api/v1/matches/{matchId}` | `X-Session-Token` + member | Fetch authoritative `MatchSnapshotResponse` |
| `MatchController` | `POST /api/v1/matches/{matchId}/roll` | `X-Session-Token` + turn | Roll dice for current human turn |
| `MatchController` | `POST /api/v1/matches/{matchId}/moves` | `X-Session-Token` + turn | Submit `{ tokenIndex }` move |
| `RealtimeController` (`GameplayModule.kt`) | `GET /api/v1/realtime/webrtc/config` | **None** | Returns ICE/TURN servers (including TURN credentials) |
| `RealtimeController` | `POST /api/v1/realtime/webrtc/signal` | `X-Session-Token` + member | Relay WebRTC signal over match stream |
| `MatchWebSocketHandler` (`GameplayModule.kt`) | `WS /ws/matches/{matchId}` | `?sessionToken=` + member | Live `match_snapshot` stream + 2s periodic DB sync |

### 2.3 Tournaments (`TournamentController.kt`, `TournamentRealtime.kt`)
- **Player Public/Session Routes:** `GET /api/tournaments`, `GET /api/tournaments/my`, `GET /api/tournaments/{id}`, `GET /api/tournaments/{id}/bracket`, `GET /api/tournaments/{id}/players`, `GET /api/tournaments/{id}/results`, `POST /api/tournaments/{id}/register`, `POST /api/tournaments/{id}/cancel-registration`, `GET /api/tournament-matches/my`, `GET /api/tournament-matches/{id}`, `POST /api/tournament-matches/{id}/join`, `GET /api/tournament-rewards/my`, `WS /ws/tournaments/{id}`.
- **Payment Routes:** `/api/tournament-payments/**` always throw HTTP `423 LOCKED`.
- **Admin Routes (`/api/admin/tournaments/**`):** Require `Authorization: Bearer <token>` validated against Mongo `admin_sessions` + `admin_accounts` (`TournamentStore.kt:85-148`). Supports `GET` list/detail/analytics/audit, `POST`/`PUT`/`DELETE` drafts, `/preview`, `/publish`, `/start`, `/cancel`, `/disqualify`, `/restart-match`, `/resolve-match`, `/force-complete`.

---

## 3. Core Engines & Concurrency Mechanisms

### 3.1 Matchmaking & Participation Gate
- `GameParticipationGate` (`GameParticipationGate.kt`) uses an atomic `active_game_players` collection (`_id = userId`) to guarantee a user cannot occupy two simultaneous matches across Classic, Custom, and Tournament modes, with a 60s scheduled stale-claim cleaner (`recoverAbortedStarts`, >120s).
- `OnlineMatchmakingService` (`OnlineMatchmakingService.kt`) acquires Redis lock `online-join:<userId>`, blocks same `userId` or same `(operatorId, operatorUserId)` from sharing a public table (`isSameSourceRealPlayerSeat`), waits up to `60_000ms`, atomically transitions `WAITING -> STARTING` via `mongoTemplate.findAndModify`, pads empty seats with bots (`bot-usernames.txt`), debits human seats sequentially (rolling back on partial failure), and recovers hung `STARTING` locks (>12s/15s).

### 3.2 Dice Engine, RNG & Bot Engine
- **RNG Source:** `GameplayModule.kt:1207-1213` (`randomDice`) and `BotDiceBias.kt:408, 444` use **`kotlin.random.Random.Default`** (NOT `java.security.SecureRandom`). `SecureRandom` is only used in `TournamentService.kt` for bracket seeding.
- **Dice Bias (`BotDiceBias.kt`):**
  - `rollBotDice`: `80%` six boost (`DEFAULT_SIX_BOOST_PERCENT`), `80–90%` six probability during roll 2–3 hunt window, `+0.18..0.30` yard-opening nudge, `7:11` player-to-bot six balancer, and caps consecutive sixes at `2`.
  - `rollUserDice`: `30%` forced capture-face favor (`DEFAULT_USER_KILL_FAVOR_PERCENT`) + the same six boost, hunt window, yard nudge, and six balancer.
  - Tournament matches bypass bias and use `randomDice`.
- **Bot AI (`SuperiorBotEngine.kt`):** Evaluates legal moves using 20+ configurable weights, depth-2 Expectimax (`maxDecisionMillis = 300`), 4-turn hunt projection, 2-turn threat probabilities, and multi-bot pack-hunt multipliers against human seats (`isPackHuntHumanTable`).

### 3.3 Board, Turn Lifecycle & Settlement
- **Board Geometry (`GameplayModule.kt`):** 52-cell cyclic path, start offsets (`red=0`, `green=13`, `yellow=26`, `blue=39`), yard `-1`, path `0..50`, home lane `51..55`, finished `56`, 8 safe squares (`ludoSafeCellKeys`). Capturing removes 1 opponent token; extra turn on `6`, capture, or home arrival (`56`).
- **Scheduler & Cluster Coordination:** `MatchLifecycleScheduler.tickMatches()` runs every `150ms`, refreshes `potludo:instance:<instanceId>` heartbeat (15s TTL), acquires Redis lock `potludo:lock:match-tick:<matchId>` (5s TTL), and advances due matches. `MatchRealtimeService` fans out updates via Redis Pub/Sub channel `potludo:realtime`. **Caveat:** `AppInstanceCoordinator.withLock` fails open if Redis errors, executing `action()` without a lock.
- **Missed Turns:** Classic/Custom counts **total** missed turns in the match; at `3`, marks `abandoned_<id>`. True 2-seat matches award instant win to opponent; multi-seat matches continue or settle to highest-progress bot (`ABANDON_BOT`) / `house` (`HOUSE`).
- **Wallet Settlement (`WalletModule.kt`):** Uses `idempotency_keys` (`wallet:room-reservation:...`, `wallet:room-refund:...`, `wallet:settlement:...`) and `ReactiveMongoTransactionManager` for local guest balances/ledgers. External operator credits execute **after** MongoDB transaction commit; failures are logged for manual replay rather than rolled back.
- **Bot/House Win Accounting:** When `winnerUserId == "house"` or a synthetic bot reservation wins, `calculateHouseWinAmount` credits `house` with the sum of real human entry fees (`HOUSE_WIN`), and no external credit is dispatched.

---

## 4. Test Suite & Error Handling

- **Error Handling (`ApiSupport.kt`):** `@RestControllerAdvice` maps `DomainException` and `IllegalArgumentException` to `ApiErrorResponse`. Unmapped exceptions use default Spring WebFlux error responses.
- **Tests:** 28 Kotlin test files exist in `backend/src/test/kotlin/`, but `backend/build.gradle.kts:43-45` disables tests by default (`tasks.test { enabled = false }`). Running them requires `-I gradle/tournament-tests.init.gradle`. During this audit, running `BotDiceParityTests` after the `frontend/` rename confirmed 3/4 tests passed and 1 (`kill favor percentages mirror the offline board()`) failed due to a pre-existing mismatch between `BotDiceSettings.DEFAULT` and `frontend/app/components/ludo-shell.js`.
