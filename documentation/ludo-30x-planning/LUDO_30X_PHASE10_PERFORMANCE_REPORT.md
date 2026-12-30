# LUDO 30X — Phase 10.7: Performance & Load Testing Report

**Date:** 2026-12-30  
**Environment:** Co-Located Isolated Docker Staging (`backend :8080` + `MongoDB 7.0 rs0 :27117` + `Redis 7.2 :6389`)

---

## 1. Live Concurrent Load Measurements (`20`, `50`, `100` Concurrent Players)

| Workload | Requests / Success | Wall Clock | Throughput | Min | p50 | p95 | p99 | Max | Status |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **20 Concurrent Players (`POST /bets`)** | `20 / 20` (`100%` HTTP `201`) | `465.79 ms` | **`42.94 tx/s`** | `77.78 ms` | `267.14 ms` | `448.84 ms` | `463.74 ms` | `463.74 ms` | **PASS** |
| **50 Concurrent Players (`POST /bets`)** | `50 / 50` (`100%` HTTP `201`) | `1183.67 ms` | **`42.24 tx/s`** | `152.38 ms` | `714.78 ms` | `1139.73 ms` | `1176.26 ms` | `1176.26 ms` | **PASS** |
| **100 Concurrent Players (`POST /bets`)** | `100 / 100` (`100%` HTTP `201`) | `2326.70 ms` | **`42.98 tx/s`** | `326.30 ms` | `1308.64 ms` | `2219.42 ms` | `2283.54 ms` | `2307.17 ms` | **PASS** |
| **25-Conn WebSocket Ticket + Storm** | `25 / 25` (`100%`) | `279.27 ms` | — | — | — | — | — | — | **PASS** |
| **Admin `GET /live` (Under Staging Load)** | `4 / 4` (`100%` HTTP `200`) | — | — | `12.86 ms` | `13.03 ms` | `24.32 ms` | `24.32 ms` | `24.32 ms` | **PASS** |
| **Admin `GET /profit-loss/summary`** | `4 / 4` (`100%` HTTP `200`) | — | — | `13.53 ms` | `13.84 ms` | `21.74 ms` | `21.74 ms` | `21.74 ms` | **PASS** |
| **Multiple Simultaneous Tables** | — | — | — | — | — | — | — | — | **NOT TESTED** |

### Actuator Telemetry Snapshot Post-Load
- `jvm.memory.used`: `223,512,776` bytes (`~213.2 MB`)
- `process.cpu.usage`: `0.0551` (`5.51%`)
- `http.server.requests` count: `408`
- MongoDB `WriteConflict` failures returned to clients: **`0`** (`serializeRoundTx` handled 100 simultaneous bets in `2.33s`!).

---

## 2. Comparison With Phase 8 WAN Atlas Baseline

| Metric | Phase 8 (Remote Atlas M0 WAN) | Phase 10 (Co-Located Docker `rs0` + Redis 7) | Observed Delta |
| :--- | :---: | :---: | :---: |
| **20-Player `p95` Latency** | `3638.67 ms` | **`448.84 ms`** | **~8.1x faster** on low-RTT DB |
| **Serialized Per-Round Throughput** | `~5.5 tx/sec` | **`~42.9 tx/sec`** | **~7.8x higher** when DB & backend share region/host |
| **Admin P&L `p95` Latency** | `732.36 ms` (`2,000` bets) | **`21.74 ms`** (`~173` staging bets) | Low-latency local aggregation |

**Capacity Note:** At `~42.9 tx/sec`, a default `15s` betting window sustains **~600 single-table bets per round** with zero write conflicts when MongoDB Primary is co-located (`< 2ms` RTT). Multi-table testing remains **NOT TESTED**.
