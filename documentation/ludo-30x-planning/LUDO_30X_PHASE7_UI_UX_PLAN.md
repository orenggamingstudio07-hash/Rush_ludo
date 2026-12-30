# LUDO 30X – Phase 7 Admin UI / UX Plan

**Date:** 2026-12-30  
**Target:** `admin/` (React 19.2.7 + Vite 8.1.1 + Tailwind CSS v4)  
**Design Language:** Match existing Rush Ludo Admin Panel visual system (`--bg-sidebar`, `--accent`, white cards with `--shadow-card` & `--color-line`, responsive mobile drawer + desktop sidebar).

---

## 1. Navigation & Role-Based Visibility (`Sidebar.jsx` & `App.jsx`)

Preserve existing Rush Ludo sidebar menu items unchanged, and add a cleanly separated **"LUDO 30X"** section beneath `Menu`:
- `LUDO 30X Overview` (`ludo30x-overview`) — All roles
- `LUDO 30X Config` (`ludo30x-config`) — View all roles; Edit form locked for `FINANCE`/`VIEWER`
- `LUDO 30X Rounds & Bets` (`ludo30x-rounds`) — All roles
- `LUDO 30X Profit & Loss` (`ludo30x-pnl`) — `SUPER_ADMIN`, `OPS`, `FINANCE`
- `LUDO 30X Ops & Audit` (`ludo30x-ops`) — `SUPER_ADMIN`, `OPS`, `FINANCE` (Auto Rolls, Credit Outbox `Q4`, Audit Logs)

Header displays the signed-in admin's **displayName + Role badge** (`SUPER_ADMIN`, `OPS`, `FINANCE`, `VIEWER`) beside the existing `Sign out` / `Refresh` controls.

---

## 2. Screen-by-Screen UI Specifications

### Screen 1: `Ludo30xOverviewPage.jsx` (Live Monitor & Risk Exposure)
- **Top Status Banner:** Shows Table `main`, active status badge (`ENABLED` green vs `DISABLED (Safe Staging)` amber), and prominent read-only banner: `Mode: Guest / Local-Coin · External Operator Settlement: DISABLED (Q4)`.
- **Live Round Card (5-second auto-poll toggle + manual Refresh):**
  - Round `#`, status (`BETTING_OPEN` .. `COMPLETED`), countdown/phase timestamps.
  - 4-Zone Live Pot bar chart (`RED`, `GREEN`, `BLUE`, `YELLOW` coin totals + total pot).
  - Connected Players count (`ludo30x_table_participants`) and Active Auto Roll plans count.
- **Risk & Exposure Meter:**
  - Progress bar comparing `worstCaseLiabilityCoins` (`30x winning + 2x vert + 2x horiz`) vs `maxTableExposureCoins` (`5,000,000`), highlighting threshold warnings (`>= 70%` amber, `>= 90%` red).
- **4 Quick KPI Cards:** Today's Rounds, Handle (Coins), House Net Profit, Observed RTP % (vs `95.3472%` Model 1 baseline).

### Screen 2: `Ludo30xConfigPage.jsx` (Table Controls & Version History)
- **Master Game Toggle (`enabled`):** Clear confirmation prompt explaining immediate effect on `/join`, `/bets`, `/auto-roll/start`, plus mandatory `reason` input (`>= 3` chars).
- **Betting & Timer Form:**
  - `minBetCoins`, `maxBetPerColorCoins`, `maxTotalBetPerRoundCoins`, `maxPayoutPerBetCoins` (300,000 cap), `maxTableExposureCoins`.
  - Chip denominations editor (`[10, 50, 100, 500, 1000, 5000]`).
  - Phase timers (`bettingSeconds`, `betLockBufferMillis`, `rollingMillis`, `resultPauseMillis`).
- **Locked Invariants Card (Read-Only):**
  - Displays all 13 `multipliersBps` Model 1 rules (`30.0x Crown`, `2.0x`, `1.1x`, `1.0x Star`, `0.9x`, `0.5x`, `0.0x`) with a lock badge explaining they are invariant-protected.
  - Displays `operatorSettlementEnabled: false` and `operatorGameId: (empty / Q4 Blocked)` with locked badge.
- **Version History Table:** Lists historical `ludo30x_configs` versions (`v1`, `v2`, ...) with `updatedBy`, `updatedAt`, and diff summary.

### Screen 3: `Ludo30xRoundsPage.jsx` + `Ludo30xRoundDetailModal.jsx`
- **Two Sub-Tabs:** `Rounds` | `All Bet Slips`.
- **Filters:** Date range (`Today`, `7d`, `30d`, Custom), Round Status, Crown-Only checkbox, User ID / Round ID search.
- **Round Detail Modal (`Ludo30xRoundDetailModal`):**
  - Round metadata, `(dice1, dice2, diceSum)`, `winningZone`, `crownTriggered`, `rngAuditHash` (full SHA-256 copyable).
  - Full list of bet slips on that round showing selections, `rawPayoutCoins`, `allocatedPayoutCoins`, `capApplied` / `cappedAmountCoins`, `debitTransactionId`, and `settlementTransactionId`.

### Screen 4: `Ludo30xProfitLossPage.jsx`
- **Summary Cards:** Total Handle (Coins), Total Gross Payout, House Net Profit (GGR), Observed RTP % (with drift vs `95.3472%` theoretical baseline), Crown Hits, Capped Payout Savings, Voided Refunds.
- **Breakdown Table & CSV Export:** Daily trend / Operator split (`GUEST` vs partner IDs when applicable), plus `Export CSV` button (`SUPER_ADMIN` / `FINANCE` only).

### Screen 5: `Ludo30xAuditAndOutboxPage.jsx`
- **Tab 1 — Auto Roll Monitor:** Active & recent plans (`userId`, selections, `remainingRounds`/`executedRounds`, `cumulativeNetProfitCoins`, status, plus `OPS`/`SUPER_ADMIN` emergency **Stop Plan** button requiring a reason).
- **Tab 2 — Credit Outbox (`Q4` Locked):** Shows clear lock notice (`Operator Settlement Disabled / Blocked Pending Q4`) + filtered table of outbox records (`retry` button disabled while `Q4` blocked).
- **Tab 3 — Admin Audit Logs:** Chronological immutable table (`Timestamp`, `Admin Email`, `Role`, `Action`, `Target`, `Reason`, collapsible JSON `Before / After` diff).

---

## 3. UX & Responsiveness Standards

- Consistent empty, loading, error (`403 Forbidden` clear message if role lacks permission, `423 Locked` for `Q4`), and confirmation states.
- All data tables wrapped in `overflow-x-auto` containers so `375px` mobile and `768px` tablet admin viewports never break page layout.
- Numeric coin values formatted consistently using `formatAmount` / locale integer formatting with clear `COINS` labeling (no misleading currency sign in Guest / Local-Coin mode).
