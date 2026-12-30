# LUDO 30X — Proposed Architecture (Phase 2 Finalized)

**Canonical Game Model:** Model 1 (`Zone ∈ {RED, GREEN, BLUE, YELLOW}` + `2 Fair 6-Sided Dice (D1, D2)`, `144` equiprobable states, `95.3472%` RTP)  
**Canonical Specs:** [backend/openapi/ludo30x.json](../../backend/openapi/ludo30x.json) · [LUDO_30X_DATABASE_AND_API_SPEC.md](./LUDO_30X_DATABASE_AND_API_SPEC.md) · [LUDO_30X_PROPOSED_GAME_RULES.md](./LUDO_30X_PROPOSED_GAME_RULES.md)

---

## 1. Strategic Isolation Architecture

Keep **Rush Ludo** 100% isolated (`GameplayModule.kt`, `OnlineMatchmakingService.kt`, `ludo-shell.js`, `matches`, `rooms`), while adding **LUDO 30X** as an independent domain package/route family inside the existing monorepo:

- **`backend/` (`com.craft.ludo.ludo30x`):** Independent Kotlin/WebFlux controllers, round scheduler, `SecureRandom` dice engine, Model 1 multiplier evaluator, betting validator, transactional settlement + credit outbox, and WebSocket handler (`/ws/ludo-30x/tables/{tableId}`).
- **`frontend/` (`app/ludo-30x/` + `app/components/ludo30x/`):** Dedicated `/ludo-30x/` static-exportable route reusing `app/components/shared/*`, `Dice3D`, `HistoryDrawer`, `SettingsModal`, and `lib/server-game.js` auth/session helpers.
- **`admin-backend/` + `admin/`:** Dedicated `/api/v1/admin/ludo-30x/*` endpoints (config, live rounds, aggregated P&L, bets, outbox retry, RBAC, `admin_audit_logs`) consumed by dedicated LUDO 30X tabs in `admin/`.

```mermaid
flowchart LR
    subgraph FE["frontend/ (Next.js)"]
        SH["Shared Primitives (app/components/shared/*, Dice3D, HistoryDrawer, SettingsModal)"]
        RL["Rush Ludo Routes (Isolated)"]
        L30["/ludo-30x/ UI (Board 30X, Bet Bar, AutoRoll, Countdown, Players, Recent Results)"]
    end

    subgraph BE["backend/ (Spring WebFlux 8080)"]
        CORE["Shared Core (Identity, Wallet Ledger, Operator Gateway, WebConfig)"]
        RLE["Rush Ludo Engine (Isolated)"]
        E30["com.craft.ludo.ludo30x (Config, Fail-Closed Redis Lock, RoundScheduler, CSPRNG Dice, Model 1 Multiplier, Betting, Settlement + Outbox, WS)"]
    end

    subgraph ADM["Admin Plane"]
        AD["admin/ (React + Vite)"]
        AB["admin-backend/ (Express 8083) — RBAC, Audit Logs, Mongo Aggregations"]
    end

    DB[("MongoDB Atlas: RushLudo (ludo30x_* + shared wallet/sessions/admin)")]
    RD[("Redis (ludo30x:lock:*, ludo30x:realtime Pub/Sub)")]

    L30 -->|"REST + WS /ws/ludo-30x/tables/{tableId}"| E30
    RL --> RLE
    E30 --> CORE
    E30 --> DB
    E30 --> RD
    AD --> AB
    AB --> DB
```

---

## 2. Backend Module Breakdown (`backend/src/main/kotlin/com/craft/ludo/ludo30x/`)

1. **`Ludo30xConfigService`:** Loads active versioned `Ludo30xConfigDocument` (`minBet`, `maxBetPerColor`, `maxTotalBetPerRound`, `maxPayoutPerBet`, `maxTableExposure`, `chipValues`, `bettingSeconds`, `rollingMillis`, `resultPauseMillis`, `multipliersBps`, `enabled`).
2. **`Ludo30xRedisLockService` (Fail-Closed):** Acquires `SET NX PX` lease on `ludo30x:lock:table:<tableId>` and `ludo30x:lock:bet:<roundId>:<userId>`. **If Redis is unavailable during multi-instance coordination (`ludo30x.requireRedisLock=true`), fails closed** (aborts tick / rejects bet with `503`) rather than executing unlocked. Single-node dev mode sets `requireRedisLock=false` explicitly.
3. **`Ludo30xRoundScheduler`:** Manages `BETTING_OPEN -> BETTING_LOCKED -> ROLLING -> SETTLING -> RESULT` (and crash recovery `VOIDED` refund path if a `BETTING_LOCKED` / `ROLLING` round stalls past recovery SLA).
4. **`Ludo30xDiceService`:** Uses `java.security.SecureRandom` unbiased rejection sampling (`nextInt(4)` for winning zone `Z`, `nextInt(6) + 1` twice for `(D1, D2)`). Records SHA-256 round audit digest.
5. **`Ludo30xMultiplierEngine`:** Pure deterministic integer basis-points (`bps`) Model 1 evaluator given `(betColor, winningZone, d1, d2, maxPayoutPerBet)`.
6. **`Ludo30xBettingService`:** Validates `X-Session-Token`, round phase (`BETTING_OPEN` & `now < bettingEndsAt - 200ms`), stake limits, projected worst-case `MaxTableLiability <= maxTableExposure`, unique `(roundId, userId, clientRequestId)`, and executes atomic debit (`wallet_accounts` or `OperationsWalletClient` / `ProviderGameSdkClient`) before inserting `ludo30x_bets`.
7. **`Ludo30xAutoRollService`:** Persists active `ludo30x_auto_rolls` plans (`5`, `10`, `20`, `unlimited` capped at `500`), places auto-bets at each new `BETTING_OPEN` transition, and enforces stop conditions (`remaining == 0`, insufficient balance, `stopOnWin`, `stopLossLimit`, manual cancel).
8. **`Ludo30xSettlementService` & `Ludo30xOutboxWorker`:** Settles rounds inside `ReactiveMongoTransactionManager` + `@Version` lock on `ludo30x_rounds`, crediting local wallets and writing external operator credit requests into `ludo30x_credit_outbox` for guaranteed retry.
9. **`Ludo30xWebSocketHandler`:** Serves `/ws/ludo-30x/tables/{tableId}`, authenticates via short-lived one-time `POST /api/v1/identity/ws-ticket` (or header), tracks `sequence` numbers, and broadcasts real-time round lifecycle events.

---

## 3. Frontend Architecture (`frontend/app/ludo-30x/`)

- **`Ludo30xPageShell`:** Wraps shared `AppFrame` (`420px` mobile-first frame with responsive desktop sidebar/rail support on wider viewports), `MainHeader`, `HistoryDrawer`, `SettingsModal`, and `soundController`.
- **`Ludo30xBoard`:** Exact visual recreation of `media_1798546396515_99498510.jpg`:
  - 4 clickable corner zone pads (`RED`, `GREEN`, `BLUE`, `YELLOW`) with 4 glossy 3D tokens each, bet badges, and active/winner glow states.
  - Top & Bottom 3×3 arms (`★ / 1.1x / ★`, `Blank / 2.0x / Blank`, `★ / 1.1x / ★`).
  - Left 2×2 arm (`0.9x, 1.1x / 2.0x, 0.5x`) and Right 2×2 arm (`0.5x, 2.0x / 1.1x, 0.9x`).
  - Center Blue-Gold Crown tile (`30X` jackpot pulse animation).
- **`Ludo30xDiceTray`:** Two synchronized `Dice3D` instances revealing `(D1, D2)` + winning zone badge (`Z`).
- **`Ludo30xBetControls` & `Ludo30xAutoRollControls`:** Chip bar (`10..5000`), zone selection multi-toggle, Clear / Rebet / 2x, idempotent **Place Bet** button (generates UUID `clientRequestId`), and **Auto Roll** drawer (`5 / 10 / 20 / ∞`, stop-on-win, stop-loss).
- **`Ludo30xLiveHud`:** Server-offset-compensated `Countdown` ring, live player feed + bet totals, `RecentResultsStrip` (last 20 rounds), and `ResultOverlay`.

---

## 4. Database, API & Security Contracts

Full collection schemas, MongoDB indexes, integer money semantics (`Long` base units, `bps` multipliers), REST OpenAPI 3.1.0 schema, and WebSocket AsyncAPI-style event contracts are frozen in:
- [LUDO_30X_DATABASE_AND_API_SPEC.md](./LUDO_30X_DATABASE_AND_API_SPEC.md)
- [backend/openapi/ludo30x.json](../../backend/openapi/ludo30x.json)
