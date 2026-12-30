# LUDO 30X — Phase 10.10: Traditional Rush Ludo Regression Report

**Date:** 2026-12-30  
**Comparison Baseline:** Phase 8 Verification Baseline ([LUDO_30X_PHASE8_VERIFICATION_REPORT.md](file:///e:/Ludo/documentation/ludo-30x-planning/LUDO_30X_PHASE8_VERIFICATION_REPORT.md))

---

## 1. Regression Comparison Summary

Zero Rush Ludo application source files were modified in Phase 9 or Phase 10 (`backend/build.gradle.kts bootJar`, `admin` `vite build`, and `frontend` `next build` verified unchanged traditional Rush Ludo logic).

| Suite / Area | Phase 8 Baseline | Phase 10 Status | Classification | Notes |
| :--- | :---: | :---: | :---: | :--- |
| **`com.craft.ludo.gameplay.*` (`backend`)** | `141` Pass / `1` Pre-Existing Fail | `141` Pass / `1` Pre-Existing Fail (`0` new failures) | **PASS (No Regressions)** | **Pre-Existing Known Failure Preserved:** `BotDiceParityTests > kill favor percentages mirror the offline board` (`BotDiceParityTests.kt:33`). Legacy offline constants in `frontend/app/components/ludo-shell.js` drifted prior to LUDO 30X; intentionally untouched. |
| **`com.craft.ludo.wallet.*`** | `8/8` Pass | `8/8` Pass | **PASS** | `WalletEntryFeeStatementTests` (`2/2`) + `WalletPayoutCalculationTests` (`6/6`). |
| **`com.craft.ludo.tournament.TournamentAdminAuthTests` & `BracketTests`** | `10/10` Pass | `10/10` Pass | **PASS** | Shared `admin_sessions` RBAC boundary prevents Phase 7 roles from touching Rush Ludo Tournaments. |
| **`com.craft.ludo.tournament.TournamentIntegrationTests`** | `6` Skipped | `6` Skipped | **NOT TESTED (Opt-In)** | Requires `RUN_TOURNAMENT_INTEGRATION=true` against disposable DB. |
| **`com.craft.ludo.security.*`, `operator.*`, `provider.*`** | `8/8` Pass | `8/8` Pass | **PASS** | `Phase1SecurityHardeningTests` (`4/4`), `OperationsWalletCreditTransferTests` (`1/1`), `ProviderSessionFailureTests` (`3/3`). |
| **Legacy `admin-backend` (`/api/v1/rounds/ludo`, `/api/v1/admin/settings`)** | `PASS` | `PASS` (verified live on `:8083` `HTTP 200` in `task-2137` + `ludo30xPhase8PerfSecurity.test.js`) | **PASS** | Verified intact alongside LUDO 30X. |
| **Legacy `frontend` (`next build`) & `admin` (`vite build`)** | `PASS` (`29` legacy FE lint / `3` legacy Admin lint pre-existing) | `PASS` (`bootJar` + `out/` + `dist/` intact) | **PASS** | All traditional Rush Ludo routes (`/`, `/levels`, `/play/*`, `/tournaments/*`) preserved untouched. |
