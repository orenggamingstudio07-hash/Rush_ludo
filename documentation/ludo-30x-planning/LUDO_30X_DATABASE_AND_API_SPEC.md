# LUDO 30X — Frozen Database, Multiplier & WebSocket Specification (Phase 2)

**Status:** Phase 2 Specification Ready for Sign-Off  
**Canonical Rules:** Model 1 (`Zone ∈ {RED, GREEN, BLUE, YELLOW}` + `(D1, D2) ∈ {1..6}²`, `144` states, `95.3472%` RTP)  
**REST Contract:** [backend/openapi/ludo30x.json](../../backend/openapi/ludo30x.json)

---

## 1. Money & Multiplier Representation Rules

To prevent floating-point rounding drift and ensure parity across Kotlin (`backend/`), Node.js (`admin-backend/`), MongoDB, and Next.js (`frontend/`):

1. **Monetary Amounts (`Long` Integer Coins / Base Units):**
   - Match Rush Ludo's existing `WalletAccountDocument.availableBalance: Long` and `WalletTransactionDocument.amount: Long` in [WalletModule.kt](../../backend/src/main/kotlin/com/craft/ludo/wallet/WalletModule.kt#L46-L70).
   - Never use `Double` or `Float` for stakes, balances, payouts, or house P&L.
2. **Multipliers (`Int` Basis Points, `1.0x = 10_000 bps`):**
   - `0.0x` = `0` bps (Loss)
   - `0.5x` = `5_000` bps (`HORIZ_0_5X` partial return)
   - `0.9x` = `9_000` bps (`HORIZ_0_9X` partial return)
   - `1.0x` = `10_000` bps (`VERT_STAR_REFUND` / `VOID_REFUND`)
   - `1.1x` = `11_000` bps (`DIRECT_1_1X`, `VERT_GREEN_1_1X`, `HORIZ_1_1X`)
   - `2.0x` = `20_000` bps (`DIRECT_2_0X`, `VERT_GREEN_2_0X`, `HORIZ_2_0X`)
   - `30.0x` = `300_000` bps (`CROWN_30X`)
3. **Deterministic Integer Payout Formula:**
   $$\text{grossPayout} = \min\!\left(\left\lfloor \frac{\text{stake} \times \text{multiplierBps} + 5000}{10000} \right\rfloor,\; \text{config.maxPayoutPerBet}\right)$$
   - `netProfit = grossPayout - stake`
   - Exact tie half-up (`+ 5000`) ensures deterministic results (e.g., `stake = 10`, `0.5x` → `5`; `0.9x` → `9`; `1.1x` → `11`; `2.0x` → `20`; `30.0x` → `300`).

---

## 2. Canonical Model 1 Lookup Matrix (`144` States)

Let winning zone `Z ∈ {RED, GREEN, BLUE, YELLOW}` and fair dice `(D1, D2) ∈ {1..6}²`, `S = D1 + D2`. For each bet color `C`:

- **Vertical Neighbor pairs:** `(RED, GREEN)` and `(BLUE, YELLOW)`
- **Horizontal Neighbor pairs:** `(RED, BLUE)` and `(GREEN, YELLOW)`
- **Opposite pairs:** `(RED, YELLOW)` and `(GREEN, BLUE)`

| Relation(`C`, `Z`) | Dice Condition | Outcome Code | Visual Board Highlight | `multiplierBps` | States (/144) |
| :--- | :--- | :--- | :--- | ---: | ---: |
| `Z == C` | `D1 == 6 && D2 == 6` | `CROWN_30X` | `CENTER_CROWN` + `C` Zone | `300000` (`30.0x`) | `1` |
| `Z == C` | `(D1 + D2 >= 8 || D1 == D2) && !(D1 == 6 && D2 == 6)` | `DIRECT_2_0X` | `C` Zone + `2.0x` pulse | `20000` (`2.0x`) | `17` |
| `Z == C` | `D1 + D2 <= 7 && D1 != D2` | `DIRECT_1_1X` | `C` Zone + `1.1x` pulse | `11000` (`1.1x`) | `18` |
| `VerticalNeighbor` | `S in {2, 12}` | `VERT_GREEN_2_0X` | Top/Bottom center `2.0x` | `20000` (`2.0x`) | `2` |
| `VerticalNeighbor` | `S in {9, 10, 11}` | `VERT_GREEN_1_1X` | Top/Bottom center `1.1x` | `11000` (`1.1x`) | `9` |
| `VerticalNeighbor` | `S in {6, 8}` | `VERT_STAR_REFUND` | Top/Bottom Gold Star `★` | `10000` (`1.0x`) | `10` |
| `VerticalNeighbor` | `S in {3, 4, 5, 7}` | `VERT_BLANK_LOSS` | Top/Bottom Blank tile | `0` (`0.0x`) | `15` |
| `HorizontalNeighbor` | `S in {11, 12}` | `HORIZ_2_0X` | Left/Right `2.0x` tile | `20000` (`2.0x`) | `3` |
| `HorizontalNeighbor` | `S in {9, 10}` | `HORIZ_1_1X` | Left/Right `1.1x` tile | `11000` (`1.1x`) | `7` |
| `HorizontalNeighbor` | `S in {7, 8}` | `HORIZ_0_9X` | Left/Right `0.9x` tile | `9000` (`0.9x`) | `11` |
| `HorizontalNeighbor` | `S in {4, 5, 6}` | `HORIZ_0_5X` | Left/Right `0.5x` tile | `5000` (`0.5x`) | `12` |
| `HorizontalNeighbor` | `S in {2, 3}` | `HORIZ_MISS_LOSS` | No tile hit | `0` (`0.0x`) | `3` |
| `Opposite` | Any `(D1, D2)` | `OPPOSITE_LOSS` | Diagonal miss | `0` (`0.0x`) | `36` |

**Verified Closed-Form Sum:** `1 + 17 + 18 + 2 + 9 + 10 + 15 + 3 + 7 + 11 + 12 + 3 + 36 = 144`.  
**Verified Exact EV:** `137.3 / 144 = 0.95347222...` (**`95.3472%` RTP**, **`4.6528%` House Edge**).

---

## 3. MongoDB Collections & Indexes (`RushLudo` Database)

Existing collections (`guest_sessions`, `external_session_bindings`, `wallet_accounts`, `wallet_transactions`, `wallet_entries`, `idempotency_keys`, `admin_accounts`, `admin_sessions`) remain shared without altering traditional Ludo collections (`rooms`, `matches`).

### 3.1 `ludo30x_configs`
- **Purpose:** Immutable versioned game configuration snapshots. Every `ludo30x_rounds` document pins the exact `configVersion` active at round creation.
- **Fields:**
  - `_id`: String (`cfg30x_v1`, etc.)
  - `version`: Int (monotonically increasing, unique)
  - `active`: Boolean
  - `tableId`: String (`"main"` default)
  - `enabled`: Boolean (`true` / `false` global kill switch)
  - `operatorSettlementEnabled`: Boolean (`false` in guest/staging until compliance sign-off)
  - `minBet`: Long (`10`)
  - `maxBetPerColor`: Long (`10_000`)
  - `maxTotalBetPerRound`: Long (`25_000`)
  - `maxPayoutPerBet`: Long (`300_000`)
  - `maxTableExposure`: Long (`5_000_000`)
  - `chipValues`: `List<Long>` (`[10, 50, 100, 500, 1000, 5000]`)
  - `bettingSeconds`: Int (`15`)
  - `betLockBufferMillis`: Long (`1000`)
  - `rollingMillis`: Long (`3000`)
  - `resultPauseMillis`: Long (`4000`)
  - `autoRollPresets`: `List<Int>` (`[5, 10, 20]`, plus `-1` for `unlimited` capped at `maxUnlimitedAutoRolls = 500`)
  - `multipliersBps`: `Map<String, Int>` (Model 1 default bps table)
  - `updatedBy`: String (admin email/id)
  - `updatedAt`: Instant
- **Indexes:**
  - Unique: `{ version: -1 }`
  - Query: `{ tableId: 1, active: 1, version: -1 }`

### 3.2 `ludo30x_rounds`
- **Purpose:** Authoritative state machine record for every round (`BETTING_OPEN -> BETTING_LOCKED -> ROLLING -> SETTLING -> RESULT -> COMPLETED`, or `VOIDED` on crash recovery).
- **Fields:**
  - `_id`: String (`l30x_rnd_<id>`)
  - `roundNumber`: Long (monotonic per table)
  - `tableId`: String
  - `configVersion`: Int
  - `status`: Enum (`BETTING_OPEN`, `BETTING_LOCKED`, `ROLLING`, `SETTLING`, `RESULT`, `COMPLETED`, `VOIDED`)
  - `bettingStartsAt`: Instant
  - `bettingEndsAt`: Instant
  - `lockedAt`: Instant?
  - `rolledAt`: Instant?
  - `settledAt`: Instant?
  - `completedAt`: Instant?
  - `winningZone`: Enum? (`RED`, `GREEN`, `BLUE`, `YELLOW`)
  - `dice1`: Int? (`1..6`)
  - `dice2`: Int? (`1..6`)
  - `diceSum`: Int? (`2..12`)
  - `crownTriggered`: Boolean (`false` unless `D1 == 6 && D2 == 6` on `winningZone`)
  - `rngAuditHash`: String? (SHA-256 of `roundId|winningZone|d1|d2|nonce` recorded post-roll)
  - `colorTotals`: `Map<String, Long>` (`{ RED: 0, GREEN: 0, BLUE: 0, YELLOW: 0 }`)
  - `betCount`: Int
  - `playerCount`: Int
  - `totalStake`: Long
  - `totalPayout`: Long
  - `houseNetProfit`: Long
  - `@Version version`: Long?
- **Indexes:**
  - Unique: `{ tableId: 1, roundNumber: -1 }`
  - Query: `{ tableId: 1, status: 1, bettingEndsAt: 1 }`
  - Query: `{ tableId: 1, settledAt: -1 }`
  - Query: `{ status: 1, updatedAt: -1 }`

### 3.3 `ludo30x_bets`
- **Purpose:** Immutable per-submission bet slip containing 1..4 zone selections placed by one player in one round.
- **Fields:**
  - `_id`: String (`l30x_bet_<id>`)
  - `roundId`: String
  - `roundNumber`: Long
  - `tableId`: String
  - `userId`: String
  - `displayName`: String
  - `avatarId`: String
  - `operatorId`: String (`"GUEST"` or partner `operatorId`)
  - `operatorUserId`: String?
  - `clientRequestId`: String (UUID supplied by frontend/auto-roll)
  - `isAutoRoll`: Boolean
  - `autoRollPlanId`: String?
  - `selections`: `List<Ludo30xBetSelection>`
    - `color`: Enum (`RED`, `GREEN`, `BLUE`, `YELLOW`)
    - `stake`: Long
    - `outcomeCode`: String? (`CROWN_30X`, `VERT_STAR_REFUND`, etc.)
    - `multiplierBps`: Int?
    - `grossPayout`: Long?
    - `netProfit`: Long?
  - `totalStake`: Long
  - `totalPayout`: Long
  - `netProfit`: Long
  - `debitTransactionId`: String
  - `settlementTransactionId`: String?
  - `status`: Enum (`PLACED`, `SETTLED`, `VOID_REFUNDED`)
  - `createdAt`: Instant
  - `settledAt`: Instant?
- **Indexes:**
  - Unique: `{ roundId: 1, userId: 1, clientRequestId: 1 }`
  - Query: `{ roundId: 1, status: 1 }`
  - Query: `{ userId: 1, createdAt: -1 }`
  - Query: `{ operatorId: 1, settledAt: -1 }`

### 3.4 `ludo30x_auto_rolls`
- **Purpose:** Active and historical Auto Roll plans managed server-side so brief network disconnects do not skip scheduled rounds.
- **Fields:**
  - `_id`: String (`l30x_ar_<id>`)
  - `userId`: String
  - `tableId`: String
  - `selections`: `List<{ color, stake }>`
  - `requestedRounds`: Int? (`5`, `10`, `20`, or `null` for `unlimited`)
  - `maxRoundsCap`: Int (`500` when `requestedRounds == null`)
  - `executedRounds`: Int
  - `remainingRounds`: Int
  - `stopOnWinAmount`: Long? (stops if single round `totalPayout >= stopOnWinAmount`)
  - `stopOnCrown`: Boolean (`false`)
  - `stopLossLimit`: Long? (stops if `cumulativeNetLoss >= stopLossLimit`)
  - `cumulativeNetProfit`: Long
  - `status`: Enum (`ACTIVE`, `COMPLETED`, `STOPPED_USER`, `STOPPED_INSUFFICIENT_FUNDS`, `STOPPED_WIN_LIMIT`, `STOPPED_LOSS_LIMIT`, `STOPPED_TABLE_DISABLED`)
  - `createdAt`: Instant
  - `updatedAt`: Instant
- **Indexes:**
  - Partial Unique (one active plan per user+table): `{ tableId: 1, userId: 1, status: 1 }` (where `status == "ACTIVE"`)
  - Query: `{ tableId: 1, status: 1 }`

### 3.5 `ludo30x_table_participants`
- **Purpose:** Lightweight live table presence (created on `POST /tables/{tableId}/join`, updated by heartbeats/WS, cleaned up by TTL index).
- **Fields:** `_id` (`tableId::userId`), `tableId`, `userId`, `displayName`, `avatarId`, `joinedAt`, `lastSeenAt`
- **Indexes:** `{ tableId: 1, lastSeenAt: -1 }`, TTL `{ lastSeenAt: 1 }` (`expireAfterSeconds: 300`)

### 3.6 `ludo30x_credit_outbox`
- **Purpose:** Transactional outbox guaranteeing external operator win/refund credits retry idempotently until acknowledged.
- **Fields:**
  - `_id`: String (`l30x_obx_<id>`)
  - `betId`: String
  - `roundId`: String
  - `userId`: String
  - `operatorId`: String?
  - `operatorUserId`: String?
  - `txType`: String (`LUDO30X_PAYOUT`, `LUDO30X_PARTIAL_PAYOUT`, `LUDO30X_REFUND`, `LUDO30X_VOID_REFUND`)
  - `amount`: Long
  - `tranId`: String (unique external idempotency key)
  - `status`: Enum (`PENDING`, `SENT`, `FAILED_RETRY`, `DEAD_LETTER`)
  - `attempts`: Int
  - `nextRetryAt`: Instant
  - `lastError`: String?
  - `createdAt`: Instant
  - `sentAt`: Instant?
- **Indexes:**
  - Unique: `{ tranId: 1 }`
  - Unique: `{ betId: 1 }`
  - Query: `{ status: 1, nextRetryAt: 1 }`

### 3.7 `admin_audit_logs`
- **Purpose:** Immutable audit trail across `backend/` and `admin-backend/` for all LUDO 30X config edits, outbox retries, and player actions.
- **Fields:** `_id`, `adminId`, `adminEmail`, `role`, `action`, `targetType`, `targetId`, `before`, `after`, `reason`, `ip`, `createdAt`
- **Indexes:** `{ createdAt: -1 }`, `{ targetType: 1, targetId: 1, createdAt: -1 }`, `{ adminId: 1, createdAt: -1 }`

---

## 4. Wallet Transaction Type Additions (`WalletModule.kt`)

Extend `WalletTransactionType` cleanly (zero changes to existing Rush Ludo enum values):
- `LUDO30X_BET` (Debit at bet placement)
- `LUDO30X_PAYOUT` (Credit for `1.1x`, `2.0x`, `30.0x` wins)
- `LUDO30X_PARTIAL_PAYOUT` (Credit for `0.5x`, `0.9x` partial returns)
- `LUDO30X_REFUND` (Credit for `1.0x` Gold Star Safe Shield refund)
- `LUDO30X_VOID_REFUND` (Credit for `1.0x` crashed/cancelled round void)

---

## 5. WebSocket Contract (`/ws/ludo-30x/tables/{tableId}`)

### 5.1 Authentication & Handshake
1. Client calls `POST /api/v1/identity/ws-ticket` (header `X-Session-Token`) → receives `{ "ticket": "wst_...", "expiresAt": "..." }` (`30s` single-use TTL stored in Redis/Mongo).
2. Client connects to `ws(s)://<host>/ws/ludo-30x/tables/{tableId}?ticket=wst_...` (fallback compatibility header `X-Session-Token` allowed only for non-browser clients).
3. On connect, server immediately sends `round_state` snapshot including `serverTime` so client calculates `clockOffsetMs = serverTime - Date.now()`.

### 5.2 Server → Client Events (Monotonic `seq` per table connection)
Every frame follows:
```json
{
  "type": "round_state | bet_accepted | round_locked | dice_rolled | round_settled | auto_roll_updated | round_voided | pong",
  "seq": 42,
  "tableId": "main",
  "serverTime": "2026-12-30T07:30:00.125Z",
  "payload": {}
}
```

| Event `type` | Trigger | Key `payload` Fields |
| :--- | :--- | :--- |
| `round_state` | Initial connect & new `BETTING_OPEN` round | `roundId`, `roundNumber`, `status`, `bettingEndsAt`, `colorTotals`, `activePlayersCount`, `yourBets[]`, `recentResults[]`, `autoRoll` |
| `bet_accepted` | Broadcast summary + user receipt | `roundId`, `userId`, `displayName`, `avatarId`, `selections[]`, `colorTotals`, `totalStake`, `walletBalance` (self only) |
| `round_locked` | Transition to `BETTING_LOCKED` | `roundId`, `roundNumber`, `colorTotals`, `totalStake`, `lockedAt` |
| `dice_rolled` | Transition to `ROLLING` | `roundId`, `roundNumber`, `winningZone`, `dice1`, `dice2`, `diceSum`, `crownTriggered`, `rngAuditHash` |
| `round_settled` | Transition to `RESULT` | `roundId`, `roundNumber`, `winningZone`, `dice1`, `dice2`, `crownTriggered`, `totalPayout`, `yourResult` (`settledBets[]`, `totalPayout`, `netProfit`, `walletBalance`), `recentResultsEntry` |
| `auto_roll_updated` | Auto-roll placed or stopped (user-targeted) | `autoRollPlan` (`status`, `remainingRounds`, `executedRounds`, `stopReason`) |
| `round_voided` | Crash recovery voided an incomplete round | `roundId`, `reason`, `refundedAmount`, `walletBalance` |
| `pong` | Response to client `{ "type": "ping" }` | `clientTs`, `serverTime` |

### 5.3 Client → Server Frames
- `{ "type": "ping", "clientTs": 1735543800000 }`
- `{ "type": "resync" }` → Server responds with fresh `round_state` snapshot.
*(Note: Financial actions — Join Table, Place Bet, Cancel/Stop Auto Roll — intentionally go through idempotent REST endpoints rather than un-acknowledged WS frames.)*
