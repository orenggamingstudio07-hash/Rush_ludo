# LUDO 30X — Proposed Architecture

> [!NOTE]
> Because the LUDO 30X screenshot and game math specification have not yet been supplied, gameplay-specific components (tile map, multiplier rules, and single-player vs. shared-round mode) are designed behind clean **Strategy/Engine interfaces** so Rush Ludo remains untouched while LUDO 30X plugs in cleanly once rules are confirmed.

---

## 1. Strategic Architecture Approach

Keep **Rush Ludo** completely isolated and intact, while introducing LUDO 30X as an **independent game module/service family** sharing proven infrastructure (identity, operator wallet gateway, idempotency, Redis pub/sub, and hardened admin auth):

- **Option 1 (Recommended for Speed & Zero Blast Radius on Rush Ludo):** Dedicated LUDO 30X game route/package inside `backend/` (or separate Spring Boot service sharing the core wallet/operator library) + dedicated route `/ludo-30x/` (or separate Next.js app sharing extracted UI primitives) + dedicated LUDO 30X section in `admin/` and `admin-backend/`.
- **Critical Prerequisite:** Extract shared primitives out of `frontend/app/components/ludo-shell.js` and `backend/.../gameplay/GameplayModule.kt`, and unify MongoDB database config (`MONGODB_DATABASE`) across services.

```mermaid
flowchart LR
    subgraph FE["Frontend (Next.js)"]
        SH["Shared Shell (Auth, Wallet Pill, HistoryDrawer, SettingsModal, Dice3D, Sound)"]
        RL["Rush Ludo Routes (Untouched)"]
        L30["LUDO 30X UI (Betting Panel, 30X Board, Countdown, Auto/Manual Roll)"]
    end

    subgraph BE["Backend (Spring WebFlux + Kotlin)"]
        CORE["Shared Platform Core (Identity, Operator Gateway, Wallet Ledger, Redis Pub/Sub)"]
        RLE["Rush Ludo Engine (Untouched)"]
        E30["LUDO 30X Engine (Round Scheduler, CSPRNG Dice, Multiplier Engine, Betting & Settlement)"]
    end

    subgraph ADM["Admin Plane"]
        AD["admin/ (React + Vite) — Role-Gated Console"]
        AB["admin-backend/ (Express) — Hardened Auth, RBAC, Aggregated P&L, Round Reports"]
    end

    DB[("MongoDB (ludo30x_* collections + shared auth/wallet)")]
    RD[("Redis (Round State, Locks, Pub/Sub)")]

    L30 -->|"REST + WS /ws/ludo-30x/*"| E30
    RL --> RLE
    E30 --> CORE
    E30 --> DB
    E30 --> RD
    AD --> AB
    AB --> DB
```

---

## 2. Proposed Backend Architecture (`LUDO 30X` Engine)

1. **Game Configuration Service (`Ludo30xConfigService`)**
   - Manages chip denominations, min/max bet per tile/zone, max payout cap per round, round countdown duration, Auto Roll limits, and enabled multiplier tables (backed by `ludo30x_configs`).
2. **Round Lifecycle & State Machine (`Ludo30xRoundScheduler`)**
   - Supports either shared-table continuous rounds (`BETTING_OPEN -> BETTING_LOCKED -> ROLLING -> SETTLING -> RESULT`) or on-demand player rounds (`IDLE -> BETTING -> ROLLING -> SETTLED`), depending on clarification.
   - Uses Redis distributed locks **fail-closed** (if Redis lock fails, abort tick rather than executing unlocked).
3. **CSPRNG Dice Engine (`Ludo30xDiceService`)**
   - Uses `java.security.SecureRandom` (`SHA1PRNG` / OS entropy) — **zero `BotDiceBias`**.
   - Records cryptographic round seed/commit or full audit trail per roll.
4. **Board & Multiplier Engine (`Ludo30xBoardEngine`, `Ludo30xMultiplierEngine`)**
   - Pure deterministic Kotlin state transition given `(boardConfig, currentPosition/zone, diceOutcome, multiplierTable)`.
   - Evaluates active multiplier tiles, central crown bonus (if applicable), and winning zones strictly server-side.
5. **Betting & Atomic Settlement (`Ludo30xBettingService`, `Ludo30xSettlementService`)**
   - Enforces idempotency keys per `(userId, roundId, clientBetRequestId)` to block duplicate bets.
   - Debits stake before round lock (via `WalletModule` / `OperationsWalletClient`).
   - Settles payouts inside `TransactionalOperator` (local wallets) with an outbox queue (`ludo30x_credit_outbox`, backed by RabbitMQ or MongoDB retry worker) for external operator credits so transient HTTP failures never cause silent split-brain.
6. **Real-Time Communication (`Ludo30xWebSocketHandler`)**
   - WS endpoint `/ws/ludo-30x/tables/{tableId}?sessionToken=...` (preferred: short-lived WS ticket or header/subprotocol rather than long-lived session token in query string).
   - Emits `ROUND_OPEN`, `BET_ACCEPTED`, `COUNTDOWN_TICK`, `BETTING_LOCKED`, `DICE_ROLLED`, `ROUND_SETTLED`, `ROUND_HISTORY_UPDATE`.

---

## 3. Proposed Frontend Architecture

- **Extracted Shared Primitives:** `AppFrame`, `MainHeader`, `HistoryDrawer`, `SettingsModal`, `Dice3D`, `soundController`, `ConfirmDialog`, `ProviderOpeningScreen`, `OperatorAccessBlockedScreen`.
- **LUDO 30X Components:**
  - `Ludo30xHome` / entry card (gated behind feature flag until launch).
  - `Ludo30xBoard`: 4-color board, Red/Green/Blue/Yellow zones, multiplier tile overlays, central crown centerpiece, token/selector indicator.
  - `Ludo30xBetControls`: Chip presets, zone/multiplier selection toggles, Clear / Rebet / Double actions, **Join Game / Place Bet** CTA, **Manual Roll** and **Auto Roll** (configurable spin count + stop-on-win/loss limits).
  - `Ludo30xCountdown`: Server-synchronized round timer (`serverTime` offset compensation).
  - `Ludo30xParticipantsAndFeed`: Live player list / recent round multiplier strip.
  - `Ludo30xResultModal`: Win/loss multiplier breakdown + instant wallet balance refresh.
  - `Wallet` & `History`: Reuse `MainHeader` balance pill + `HistoryDrawer` extended with LUDO 30X round badges and multiplier tags.

---

## 4. Proposed Admin Architecture

- **Game Configuration:** Manage chip limits, min/max bets, max win cap, round timer, and multiplier table versions (with audit history).
- **Player Management:** Search users by `userId`/`operatorId`, view wallet balance & recent bets, suspend/ban accounts, and perform RBAC-gated, audited manual adjustments.
- **Round Monitoring & History:** Live active round status view + completed round inspector (bets placed, dice outcome, active multipliers, total staked, total payout, net house profit).
- **Betting Reports & Profit/Loss:** MongoDB **aggregation pipelines** (not in-memory JS loops) with date, operator, multiplier-tier, and user filters.
- **Transactions & Audit Logs:** Dedicated ledger view (`ludo30x_bets`, `ludo30x_credit_outbox`, `admin_audit_logs`) replacing manual log inspection.

---

## 5. Proposed Database Schemas & Indexes (MongoDB)

| Collection | Purpose | Key Fields | Required Indexes |
| :--- | :--- | :--- | :--- |
| `ludo30x_configs` | Game rules, bet limits, multiplier config | `_id`, `version`, `active`, `minBet`, `maxBet`, `maxPayout`, `chipValues[]`, `multipliers{}`, `updatedBy`, `updatedAt` | `{ active: 1, version: -1 }` |
| `ludo30x_rounds` | Authoritative round state & outcome | `_id` (`roundId`), `tableId`, `configVersion`, `status`, `bettingEndsAt`, `diceValues[]`, `winningZone`, `appliedMultiplier`, `totalBet`, `totalPayout`, `netProfit`, `createdAt`, `settledAt`, `@Version` | `{ tableId: 1, status: 1 }`, `{ settledAt: -1 }`, `{ status: 1, bettingEndsAt: 1 }` |
| `ludo30x_bets` | Individual player bets per round | `_id` (`betId`), `roundId`, `userId`, `operatorId`, `operatorUserId`, `clientRequestId`, `selections[]` (`zone`/`tile`/`stake`), `totalStake`, `payoutAmount`, `netProfit`, `status`, `isAutoRoll`, `createdAt`, `settledAt` | Unique `{ roundId: 1, userId: 1, clientRequestId: 1 }`, `{ userId: 1, createdAt: -1 }`, `{ operatorId: 1, settledAt: -1 }`, `{ roundId: 1, status: 1 }` |
| `ludo30x_credit_outbox` | Guaranteed delivery for operator credits | `_id`, `betId`, `roundId`, `userId`, `operatorId`, `amount`, `tranId`, `status` (`PENDING\|SENT\|FAILED`), `attempts`, `nextRetryAt`, `lastError` | `{ status: 1, nextRetryAt: 1 }`, Unique `{ tranId: 1 }` |
| `admin_audit_logs` | Immutable log of all admin actions | `_id`, `adminId`, `adminEmail`, `role`, `action`, `targetType`, `targetId`, `before`, `after`, `reason`, `ip`, `createdAt` | `{ createdAt: -1 }`, `{ targetType: 1, targetId: 1 }` |

---

## 6. Proposed REST & WebSocket API Contracts

### Player REST Endpoints (`/api/v1/ludo-30x/...`, auth: `X-Session-Token`)
- `GET /api/v1/ludo-30x/config` — Returns active chip values, limits, zone/multiplier metadata.
- `GET /api/v1/ludo-30x/tables/{tableId}/state` — Current round state, server timestamp, countdown, user's active bets, recent 20 round outcomes.
- `POST /api/v1/ludo-30x/rounds/{roundId}/bets` — Body: `{ clientRequestId, selections: [{ target, amount }], autoRoll?: { remaining, stopOnWin } }`. Returns `201` with bet receipt + updated balance (idempotent on `clientRequestId`).
- `POST /api/v1/ludo-30x/rounds/{roundId}/roll` — Manual Roll trigger (for player-paced mode; server-only RNG).
- `POST /api/v1/ludo-30x/auto-roll/stop` — Cancels pending server-side or client-side Auto Roll.
- `GET /api/v1/ludo-30x/history?page=1&limit=20` — Paginated user bet & payout history.

### WebSocket Stream (`/ws/ludo-30x/tables/{tableId}`)
- Auth: Short-lived one-time WS ticket (`POST /api/v1/identity/ws-ticket`) or bearer subprotocol.
- Server → Client events:
  - `{ "type": "round_state", "serverTime": "...", "round": { ... } }`
  - `{ "type": "bet_confirmed", "bet": { ... }, "walletBalance": ... }`
  - `{ "type": "round_locked", "roundId": "..." }`
  - `{ "type": "dice_rolled", "roundId": "...", "dice": [...], "winningTarget": "...", "multiplier": ... }`
  - `{ "type": "round_settled", "roundId": "...", "yourPayout": ..., "walletBalance": ... }`

### Admin Endpoints (`/api/v1/admin/ludo-30x/...`, auth: RBAC `Authorization: Bearer <token>`)
- `GET / PUT /api/v1/admin/ludo-30x/config`
- `GET /api/v1/admin/ludo-30x/rounds` & `GET /api/v1/admin/ludo-30x/rounds/{roundId}`
- `GET /api/v1/admin/ludo-30x/bets`
- `GET /api/v1/admin/ludo-30x/profit-loss/summary` (Mongo aggregation)
- `GET / POST /api/v1/admin/ludo-30x/outbox/{id}/retry`
- `GET / POST /api/v1/admin/players/{userId}/{,suspend,unsuspend,adjust}`
