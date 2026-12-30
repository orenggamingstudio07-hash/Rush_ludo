# LUDO 30X – Phase 7 Database & Reporting Design

**Date:** 2026-12-30  
**Scope:** Exact MongoDB collection usage, Phase 7 RBAC schema additions, additive reporting indexes, P&L / RTP aggregation pipelines, and zero-mutation guarantee for Rush Ludo data.

---

## 1. Authoritative MongoDB Collections Used

### A. Existing LUDO 30X & Audit Collections (Created & Indexed in Phase 3)
1. **`ludo30x_configs`** — Immutable versioned configuration snapshots. Existing indexes:
   - `ux_ludo30x_configs_version` (`{ version: -1 }`, unique)
   - `idx_ludo30x_configs_table_active_version` (`{ tableId: 1, active: 1, version: -1 }`)
2. **`ludo30x_rounds`** — Shared round lifecycle documents. Existing indexes:
   - `ux_ludo30x_rounds_table_roundNumber` (`{ tableId: 1, roundNumber: -1 }`, unique)
   - `idx_ludo30x_rounds_table_status_bettingEndsAt` (`{ tableId: 1, status: 1, bettingEndsAt: 1 }`)
   - `idx_ludo30x_rounds_table_settledAt` (`{ tableId: 1, settledAt: -1 }`)
   - `idx_ludo30x_rounds_status_updatedAt` (`{ status: 1, updatedAt: -1 }`)
3. **`ludo30x_bets`** — Idempotent bet slips. Existing indexes:
   - `ux_ludo30x_bets_round_user_clientReq` (`{ roundId: 1, userId: 1, clientRequestId: 1 }`, unique)
   - `idx_ludo30x_bets_round_status` (`{ roundId: 1, status: 1 }`)
   - `idx_ludo30x_bets_user_createdAt` (`{ userId: 1, createdAt: -1 }`)
   - `idx_ludo30x_bets_operator_settledAt` (`{ operatorId: 1, settledAt: -1 }`)
4. **`ludo30x_auto_rolls`** — Server Auto Roll plans. Existing indexes:
   - `ux_ludo30x_autoroll_active_user_table` (`{ tableId: 1, userId: 1 }`, partial unique on `status == "ACTIVE"`)
   - `idx_ludo30x_autoroll_table_status` (`{ tableId: 1, status: 1 }`)
5. **`ludo30x_table_participants`** — Live seated presence (`300s` TTL on `lastSeenAt`).
6. **`ludo30x_credit_outbox`** — Operator credit outbox (`PENDING`/`SENT`/`FAILED_RETRY`/`DEAD_LETTER`).
7. **`admin_audit_logs`** — Immutable admin audit trail (`createdAt DESC`, `targetType+targetId`, `adminId`).

### B. Existing Auth Collections Requiring Non-Destructive Schema Extension
8. **`admin_accounts`** — Existing fields: `_id`, `email`, `passwordHash`, `displayName`, `createdAt`, `updatedAt`.
   - **Phase 7 Additive Fields (non-destructive backfill):**
     - `role`: `"SUPER_ADMIN" | "OPS" | "FINANCE" | "VIEWER"`
     - `disabled`: `Boolean` (default `false`)
     - `disabledAt`: `Date | null`
     - `lastLoginAt`: `Date | null`
     - `updatedBy`: `String | null`
9. **`admin_sessions`** — Existing fields: `token` (unique), `adminId`, `email`, `createdAt`, `expiresAt` (`TTL 0s`).
   - **Phase 7 Enhancement:** Store `role` snapshot (still re-validated against `admin_accounts.disabled` & `admin_accounts.role` on request!).

### C. Shared Read-Only Inspection Collection (Phase 5 Written)
10. **`wallet_transactions`** — Queried read-only when inspecting a bet slip's linked `debitTransactionId` (`LUDO30X_BET`) or `settlementTransactionId` (`LUDO30X_PAYOUT`, `LUDO30X_PARTIAL_PAYOUT`, `LUDO30X_REFUND`, `LUDO30X_VOID_REFUND`).

---

## 2. Proposed Additive Indexes (Safe, Background/Idempotent)

To keep Phase 7 admin queries fast without scanning full collections as round/bet volume grows:
1. **`ludo30x_bets`:**
   - `idx_ludo30x_bets_status_settledAt`: `{ status: 1, settledAt: -1 }` — optimizes time-bounded P&L aggregations and capped-bet reporting across all operators.
   - `idx_ludo30x_bets_isAutoRoll_createdAt`: `{ isAutoRoll: 1, createdAt: -1 }` — optimizes Auto Roll participation analytics.
2. **`ludo30x_auto_rolls`:**
   - `idx_ludo30x_autoroll_status_updatedAt`: `{ status: 1, updatedAt: -1 }` — optimizes paginated Admin Auto Roll filtering.
3. **`admin_accounts`:**
   - `idx_admin_accounts_role_disabled`: `{ role: 1, disabled: 1 }` — supports fast admin user listing and active super-admin count checks (preventing disabling the last `SUPER_ADMIN`).

---

## 3. Authoritative Aggregation Pipelines (P&L, RTP & Exposure)

### Pipeline 1: Round-Level GGR & Crown Stats (`ludo30x_rounds`)
```js
[
  {
    $match: {
      tableId,
      status: { $in: ["COMPLETED", "VOIDED"] },
      ...(from || to ? { settledAt: { ...(from && { $gte: from }), ...(to && { $lte: to }) } } : {})
    }
  },
  {
    $group: {
      _id: null,
      roundsCompleted: { $sum: { $cond: [{ $eq: ["$status", "COMPLETED"] }, 1, 0] } },
      roundsVoided: { $sum: { $cond: [{ $eq: ["$status", "VOIDED"] }, 1, 0] } },
      crownHits: { $sum: { $cond: [{ $eq: ["$crownTriggered", true] }, 1, 0] } },
      roundStakeCoins: { $sum: { $cond: [{ $eq: ["$status", "COMPLETED"] }, "$totalStakeCoins", 0] } },
      roundPayoutCoins: { $sum: { $cond: [{ $eq: ["$status", "COMPLETED"] }, "$totalPayoutCoins", 0] } },
      houseNetProfitCoins: { $sum: { $cond: [{ $eq: ["$status", "COMPLETED"] }, "$houseNetProfitCoins", 0] } }
    }
  }
]
```

### Pipeline 2: Bet-Level Handle, Capped Reduction & Operator Split (`ludo30x_bets`)
```js
[
  {
    $match: {
      tableId,
      status: { $in: ["SETTLED", "VOID_REFUNDED"] },
      ...(operatorId && operatorId !== "all" ? { operatorId } : {}),
      ...(from || to ? { createdAt: { ...(from && { $gte: from }), ...(to && { $lte: to }) } } : {})
    }
  },
  {
    $group: {
      _id: "$operatorId",
      totalBets: { $sum: 1 },
      settledStakeCoins: { $sum: { $cond: [{ $eq: ["$status", "SETTLED"] }, "$totalStakeCoins", 0] } },
      grossPayoutCoins: { $sum: { $cond: [{ $eq: ["$status", "SETTLED"] }, "$totalPayoutCoins", 0] } },
      cappedBetsCount: { $sum: { $cond: [{ $eq: ["$capApplied", true] }, 1, 0] } },
      totalCappedReductionCoins: { $sum: { $ifNull: ["$cappedAmountCoins", 0] } },
      voidRefundedCoins: { $sum: { $cond: [{ $eq: ["$status", "VOID_REFUNDED"] }, "$totalStakeCoins", 0] } }
    }
  }
]
```
- **Observed RTP % Formula:**
  $$\text{Observed RTP \%} = \begin{cases} 0.0000 & \text{if } \text{settledStakeCoins} = 0 \\ \text{round}\left(\frac{\text{grossPayoutCoins}}{\text{settledStakeCoins}} \times 100, 4\right) & \text{otherwise} \end{cases}$$
- **Theoretical Reference:** `95.3472%` (`13,730,000 / 144` bps — single-color / equal-spread Model 1 baseline).

---

## 4. Rush Ludo Isolation Guarantee

- Legacy collections (`matches`, `rooms`, `platform_settings`, `tournaments`, `tournament_*`) are **never modified** by Phase 7 LUDO 30X reporting.
- Rush Ludo `ProfitLossPage` (`/api/v1/admin/profit-loss/*`) remains separate from LUDO 30X (`LUDO 30X` tab queries `/api/v1/admin/ludo-30x/profit-loss/summary`), preventing accidental mixing of entry-fee rake (`Rush Ludo`) with probabilistic multiplier GGR (`LUDO 30X`).
