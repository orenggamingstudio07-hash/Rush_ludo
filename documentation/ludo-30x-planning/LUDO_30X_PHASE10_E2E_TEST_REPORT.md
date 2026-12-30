# LUDO 30X — Phase 10.5: End-to-End Gameplay Validation Report

**Date:** 2026-12-30  
**Environment:** Live Isolated Local Staging Stack (`:8080`, `:8083`, `mongo:7.0 rs0 :27117`, `redis:7.2 :6389`)

---

## 1. Live E2E Gameplay Evidence (`phase10_live_staging_suite.mjs`)

| Workflow Step | Verification Result | Observed Live Evidence |
| :--- | :---: | :--- |
| Guest session creation, table join, state & config | **PASS** | `POST /identity/guest` (`100,000` coins), `POST /tables/main/join`, `operatorSettlementEnabled === false`. |
| Invalid stake & client tampering protection | **PASS** | Odd stake `15` -> `400`; forged `userId` & `totalPayout: 999999` ignored (`totalPayout === 0` pre-settlement); cross-user `GET /history` isolated. |
| Multi-color betting & wallet debit | **PASS** | `RED 500 + GREEN 500 = 1,000` coins on Round `#4` -> HTTP `201`, `walletBalance = 99,000`. |
| Live WebSocket ticket & full round events | **PASS** | Single-use Redis ticket handshake (`TTL=30s`, `GETDEL` consumed, replay blocked); observed all 7 live WS event types: `round_state`, `bet_accepted`, `round_locked`, `dice_rolled`, `round_settled`, `balance_updated`, `bet_settled`. |
| Server dice outcome, payout & wallet credit | **PASS** | Round `#4` settled live (`winningZone: BLUE`, `dice: [6, 2]`, `crownTriggered: false`), payout `450` coins (`0.9x * 500`), final `walletBalance = 99,450`. |
| `Q5` Auto Roll start, Round `N+1` execution & stop | **PASS** | Started 5-round plan on `guestB` during Round `#4` (`startFromRoundNumber = 5`), verified auto-bet `isAutoRoll: true` executed in Round `#5`, stopped cleanly via `POST /auto-roll/stop` (`stopped: true`). |
| Multi-instance cross-node bet & state reconciliation | **PASS** | Placed bet via node `:8081`, settled Round `#8`, verified updated balance (`100,200`) from `:8081`. |
| **Interactive Browser Click-Through on Staging Cloud URL** | **BLOCKED** *(Cloud URLs)* | Local staging `/ludo-30x/` HTTP `200` + WS verified via API/WebSocket; cloud CDN click-through awaits cloud host provisioning (Phase 6 verified 7 local Chrome screenshots). |
