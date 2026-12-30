# LUDO 30X — Phase 10.4: Staging Deployment Report

**Date:** 2026-12-30  
**Environment:** Isolated Local Docker Staging (`backend :8080` + optional node `:8081`, `admin-backend :8083`, `frontend :3000`, `admin :5174`, `ludo30x-staging-mongo :27117 rs0`, `ludo30x-staging-redis :6389`)

---

## 1. Service Build & Live Staging Verification Results

| Service | Build / Runtime | Port / Health Probe | Live Verification | Status |
| :--- | :--- | :--- | :--- | :---: |
| **`backend/`** | `.\gradlew.bat bootJar --no-daemon` -> `potludo-server-0.1.0.jar` (`48.4 MB`) | `:8080` (`/actuator/health`, `/liveness`, `/readiness`) -> `{"status":"UP"}`; `:8081` (node 2) -> `UP` | Connected to `rs0` (`127.0.0.1:27117/ludo30x_staging`) & Redis (`127.0.0.1:6389`); `APP_LUDO30X_ENABLED=true`, `OPERATOR_SETTLEMENT_ENABLED=false`; zero `RushLudo` traffic | **PASS** |
| **`admin-backend/`** | Node 20 `src/server.js` | `:8083` `/health` -> `{"status":"ok","database":"connected"}` | Connected to `ludo30x_staging`; seeded default `SUPER_ADMIN` + test `OPS`/`FINANCE`/`VIEWER`/disabled accounts | **PASS** |
| **`frontend/`** | Next.js 16.2.1 (`next build` static `out/` + `npm run dev`) | `:3000` `/ludo-30x/` -> HTTP `200` | Static export (`13` routes) + dev route verified | **PASS** |
| **`admin/`** | Vite 8.4.6 (`vite build` `dist/` + `npm run dev`) | `:5174` -> HTTP `200` | Production bundle (`47` modules, `286ms`) + dev proxy verified | **PASS** |
| **External Cloud Hosting (Render/Vercel)** | Cloud Staging URLs | External HTTPS URLs | **NOT DEPLOYED / BLOCKED** (No external cloud staging credentials; verified end-to-end on isolated local Docker staging stack instead) | **BLOCKED** *(Cloud only)* |
