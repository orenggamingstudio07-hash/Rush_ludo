# LUDO 30X – Phase 7 Admin API Specification

**Base Path:** `/api/v1/admin/ludo-30x`  
**Authentication:** `Authorization: Bearer <adminSessionToken>` (resolved via `admin_sessions` + `admin_accounts`)  
**Standard Error Envelope (matching `admin-backend/src/errors/httpError.js`):**
```json
{
  "error": {
    "code": "FORBIDDEN",
    "message": "Role FINANCE cannot modify table configuration."
  }
}
```

---

## 1. Admin Auth Extension (Existing Endpoint Upgrade)

### `GET /api/v1/admin/auth/me`
Updates `admin` object returned by login & `/me`:
```json
{
  "admin": {
    "id": "66f1...",
    "email": "ops@rushludo.com",
    "displayName": "Ops Lead",
    "role": "OPS",
    "permissions": ["ludo30x:read", "ludo30x:config:write", "ludo30x:autoroll:stop"]
  },
  "expiresAt": "2027-01-06T10:30:00.000Z"
}
```

---

## 2. Configuration Management

### `GET /api/v1/admin/ludo-30x/config`
- **Roles:** `SUPER_ADMIN`, `OPS`, `FINANCE`, `VIEWER`
- **Query:** `?tableId=main`
- **Response (`200 OK`):** Active `Ludo30xConfigDocument` normalized view (`version`, `tableId`, `enabled`, `operatorSettlementEnabled`, `gameCode`, `minBetCoins`, `maxBetPerColorCoins`, `maxTotalBetPerRoundCoins`, `maxPayoutPerBetCoins`, `maxTableExposureCoins`, `chipValuesCoins`, `bettingSeconds`, `betLockBufferMillis`, `rollingMillis`, `resultPauseMillis`, `autoRollPresets`, `maxUnlimitedAutoRolls`, `multipliersBps`, `updatedBy`, `updatedAt`).

### `GET /api/v1/admin/ludo-30x/config/versions`
- **Roles:** `SUPER_ADMIN`, `OPS`, `FINANCE`, `VIEWER`
- **Query:** `?tableId=main&page=1&limit=20`
- **Response (`200 OK`):** Paginated historical immutable versions sorted by `version DESC`.

### `PUT /api/v1/admin/ludo-30x/config`
- **Roles:** `SUPER_ADMIN`, `OPS`
- **Request Body:**
```json
{
  "tableId": "main",
  "enabled": true,
  "minBetCoins": 10,
  "maxBetPerColorCoins": 10000,
  "maxTotalBetPerRoundCoins": 25000,
  "maxPayoutPerBetCoins": 300000,
  "maxTableExposureCoins": 5000000,
  "chipValuesCoins": [10, 50, 100, 500, 1000, 5000],
  "bettingSeconds": 15,
  "rollingMillis": 3000,
  "resultPauseMillis": 4000,
  "reason": "Enable staging local-coin table for QA team verification"
}
```
- **Validation Rules:**
  - `reason` required (`3..300` chars).
  - `operatorSettlementEnabled` & `operatorGameId` are **immutable / rejected with `423 LOCKED`** if client attempts to set `operatorSettlementEnabled: true` (`Q4`).
  - `multipliersBps` cannot violate Model 1 exact basis points invariants (rejected with `400 INVALID_CONFIG`).
  - All coin fields must be positive integers; `chipValuesCoins` must stay positive multiples of `10` with `minBetCoins` formable; `minBetCoins <= maxBetPerColorCoins <= maxTotalBetPerRoundCoins`.
- **Behavior:** Inserts `version = current.version + 1, active = true`, deactivates previous version, writes immutable `admin_audit_logs` entry with `before` and `after` snapshots.
- **Response (`200 OK`):** Updated active config view.

---

## 3. Live Monitor & Risk Exposure

### `GET /api/v1/admin/ludo-30x/live`
- **Roles:** `SUPER_ADMIN`, `OPS`, `FINANCE`, `VIEWER`
- **Query:** `?tableId=main`
- **Response (`200 OK`):**
```json
{
  "tableId": "main",
  "serverTime": "2026-12-30T10:45:00.000Z",
  "configEnabled": true,
  "operatorSettlementEnabled": false,
  "activePlayersCount": 3,
  "activeAutoRollPlansCount": 1,
  "currentRound": {
    "roundId": "l30x_rnd_...",
    "roundNumber": 42,
    "status": "BETTING_OPEN",
    "bettingEndsAt": "2026-12-30T10:45:11.000Z",
    "colorTotalsCoins": { "RED": 2000, "GREEN": 500, "BLUE": 0, "YELLOW": 1000 },
    "totalStakeCoins": 3500,
    "betCount": 4
  },
  "exposure": {
    "maxTableExposureCoins": 5000000,
    "worstCaseWinningZone": "RED",
    "worstCaseLiabilityCoins": 61000,
    "utilizationPercent": 1.22
  }
}
```
> *Worst-case liability mirrors `Ludo30xBoardEngine.calculateMaxTableLiabilityCoins`: max over candidate zone Z of `(30.0x * Z + 2.0x * verticalNeighbor(Z) + 2.0x * horizontalNeighbor(Z))`.*

---

## 4. Rounds & Bets Inspection

### `GET /api/v1/admin/ludo-30x/rounds`
- **Roles:** `SUPER_ADMIN`, `OPS`, `FINANCE`, `VIEWER`
- **Query:** `?tableId=main&status=COMPLETED&from=...&to=...&crownOnly=false&page=1&limit=25`
- **Response (`200 OK`):** `{ data: RoundAdminSummary[], pagination: { page, limit, total, totalPages } }`

### `GET /api/v1/admin/ludo-30x/rounds/:roundId`
- **Roles:** `SUPER_ADMIN`, `OPS`, `FINANCE`, `VIEWER`
- **Response (`200 OK`):** Complete `Ludo30xRoundDocument` (`rngAuditHash`, timestamps, `winningZone`, `dice1/2`, `crownTriggered`, `colorTotalsCoins`) + `bets[]` joined from `ludo30x_bets` (including `rawPayoutCoins`, `allocatedPayoutCoins`, `capApplied`, `cappedAmountCoins`, `debitTransactionId`, `settlementTransactionId`).

### `GET /api/v1/admin/ludo-30x/bets`
- **Roles:** `SUPER_ADMIN`, `OPS`, `FINANCE`, `VIEWER`
- **Query:** `?tableId=main&userId=...&roundId=...&status=SETTLED&isAutoRoll=true&from=...&to=...&page=1&limit=25`
- **Response (`200 OK`):** `{ data: BetAdminView[], pagination }` (omits sensitive `operatorToken` / session secrets).

---

## 5. Profit & Loss + Observed RTP Analytics

### `GET /api/v1/admin/ludo-30x/profit-loss/summary`
- **Roles:** `SUPER_ADMIN`, `OPS`, `FINANCE` (`VIEWER` excluded from financial export/detailed breakdown if configured strict — see RBAC matrix)
- **Query:** `?tableId=main&from=...&to=...&operatorId=all`
- **Response (`200 OK`):**
```json
{
  "currency": "COINS",
  "mode": "GUEST_LOCAL_COIN",
  "operatorSettlementEnabled": false,
  "theoreticalRtpPercent": 95.3472,
  "totals": {
    "roundsCompleted": 124,
    "roundsVoided": 0,
    "crownHits": 2,
    "totalBets": 318,
    "totalStakeCoins": 185000,
    "totalGrossPayoutCoins": 171420,
    "houseNetProfitCoins": 13580,
    "observedRtpPercent": 92.6595,
    "cappedBetsCount": 1,
    "totalCappedReductionCoins": 18000,
    "voidRefundedCoins": 0
  },
  "byOperator": [],
  "dailySeries": []
}
```

### `GET /api/v1/admin/ludo-30x/reports/export`
- **Roles:** `SUPER_ADMIN`, `FINANCE`
- **Query:** `?type=bets|rounds|pnl&from=...&to=...`
- **Response (`200 OK`):** `text/csv; charset=utf-8` (`Content-Disposition: attachment`) with CSV formula-injection escaping (`=`, `+`, `-`, `@` prefixed with `'`). Writes `EXPORT_REPORT` entry to `admin_audit_logs`.

---

## 6. Auto Roll Governance

### `GET /api/v1/admin/ludo-30x/auto-rolls`
- **Roles:** `SUPER_ADMIN`, `OPS`, `FINANCE`, `VIEWER`
- **Query:** `?tableId=main&status=ACTIVE&userId=...&page=1&limit=25`

### `POST /api/v1/admin/ludo-30x/auto-rolls/:planId/stop`
- **Roles:** `SUPER_ADMIN`, `OPS`
- **Body:** `{ "reason": "Emergency maintenance stop" }` (`reason` mandatory)
- **Behavior:** Conditional atomic update (`status == "ACTIVE"` -> `"STOPPED_USER"` or `"STOPPED_ADMIN"` depending on `Q7.4`), logs `AUTO_ROLL_ADMIN_STOP` to `admin_audit_logs`.

---

## 7. Credit Outbox (`Q4` Locked in Phase 7) & Audit Logs

### `GET /api/v1/admin/ludo-30x/outbox`
- **Roles:** `SUPER_ADMIN`, `OPS`, `FINANCE`
- **Query:** `?status=PENDING|FAILED_RETRY|DEAD_LETTER|SENT&page=1&limit=25`
- **Response (`200 OK`):** `{ operatorSettlementEnabled: false, operatorGameId: null, blockedReason: "Pending written Q4 provider ttype contract", data: [...] }`

### `POST /api/v1/admin/ludo-30x/outbox/:id/retry`
- **Roles:** `SUPER_ADMIN`, `OPS`
- **Response while `operatorSettlementEnabled == false` OR `operatorGameId == null`:** **`423 LOCKED`** (`OUTBOX_OPERATOR_DISABLED`) — strictly prevents accidental external API calls in Phase 7.

### `GET /api/v1/admin/ludo-30x/audit-logs`
- **Roles:** `SUPER_ADMIN`, `OPS`, `FINANCE`
- **Query:** `?targetType=LUDO30X_CONFIG&adminId=...&page=1&limit=50`
- **Response (`200 OK`):** Paginated immutable records from `admin_audit_logs`.
