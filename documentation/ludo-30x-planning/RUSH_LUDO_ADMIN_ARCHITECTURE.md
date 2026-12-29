# Rush Ludo — Admin Architecture (`admin/` + `admin-backend/`)

## 1. Split-Backend Admin Design

Rush Ludo's administration plane (`admin/`) communicates with **two** backends:
1. **`admin-backend/` (Node.js + Express 5, port `8083`)** — handles admin authentication/sessions, finished-game Profit & Loss analytics, platform fee/level configuration, and external operator round history APIs.
2. **`backend/` (Spring Boot + Kotlin, port `8080`)** — handles knockout tournament CRUD, bracket preview, lifecycle controls (`publish`, `start`, `cancel`), player disqualification, and disputed match resolution via `/api/admin/tournaments/*`.

Both backends validate the **same opaque Bearer token** against shared MongoDB collections (`admin_sessions` and `admin_accounts`).

### Why the Split Exists vs. Long-Term Ownership
- `admin-backend/` originated as a standalone read-only round history API (`ludo-rounds-server`) for external operators (`/api/v1/rounds/ludo*`), and later absorbed admin auth, P&L aggregation, and `platform_settings` management.
- `backend/` owns live game state, wallets, and tournament state machines (`TournamentAdminController`), so tournament admin actions live in `backend/` rather than duplicating Kotlin bracket/transaction logic in Node.js.
- **Architectural Friction:** Because `admin-backend/` and `backend/` share MongoDB directly without a unified service boundary, they currently suffer from default database name divergence (`potludo` vs `Ludo`), duplicate `platform_settings` models, and `admin-backend/` bypassing `backend/`'s `@Version` optimistic locking on `matches` (e.g., `DELETE /api/v1/admin/profit-loss/games/:roundId`).

---

## 2. `admin-backend/` Technical Audit (Node.js + Express)

- **Runtime & Packages:** Node `>=20`, `express` `^5.1.0` (`5.2.1`), `mongodb` `^6.16.0` (`6.21.0`), `dotenv` `^16.5.0` (`16.6.1`). Zero dev/test dependencies.
- **Entrypoint (`admin-backend/src/server.js`, `app.js`):** Connects to MongoDB, runs `prepareAdminAuth(database)` (ensures indexes + seeds default admin if missing), disables `x-powered-by`, mounts CORS (`CORS_ORIGINS`), `express.json({ limit: "32kb" })`, routes, `notFoundHandler`, and `errorHandler`.

### 2.1 Routes & Controllers
| Route | Auth | Controller / Service | MongoDB Collections |
| :--- | :--- | :--- | :--- |
| `GET /health` | None | `healthController` | Ping |
| `GET /api/v1/rounds/ludo` | **None** | `roundsController.listLudoRounds` | Reads `matches`, `rooms`, `platform_settings` |
| `GET /api/v1/rounds/ludo/single` | **None** | `roundsController.getSingleLudoRoundHtml` | Reads `rooms`, `matches`, `platform_settings` |
| `POST /api/v1/admin/auth/login` | None | `adminAuthController.login` | Reads `admin_accounts`, writes `admin_sessions` |
| `POST /api/v1/admin/auth/logout` | Optional Bearer | `adminAuthController.logout` | Deletes from `admin_sessions` |
| `GET /api/v1/admin/auth/me` | `requireAdminAuth` | `adminAuthController.me` | Reads `admin_sessions`, `admin_accounts` |
| `GET /api/v1/admin/profit-loss/summary` | `requireAdminAuth` | `profitLossController.getSummary` | Reads `matches`, `rooms`, `platform_settings` |
| `GET /api/v1/admin/profit-loss/games` | `requireAdminAuth` | `profitLossController.listGames` | Reads `matches`, `rooms`, `platform_settings` |
| `DELETE /api/v1/admin/profit-loss/games/:roundId` | `requireAdminAuth` | `profitLossController.deleteGame` | Deletes from `matches` (`_id`, `status: "FINISHED"`) |
| `GET /api/v1/admin/profit-loss/users` | `requireAdminAuth` | `profitLossController.listUsers` | Reads `matches`, `rooms`, `platform_settings` |
| `GET /api/v1/admin/settings` | `requireAdminAuth` | `platformSettingsController.getSettings` | Reads/seeds `platform_settings` |
| `PUT /api/v1/admin/settings` | `requireAdminAuth` | `platformSettingsController.updateSettings` | Upserts `platform_settings` (`_id: "global"`) |

### 2.2 Auth, P&L Logic & Security Findings
- **Authentication (`adminAuthService.js`):** Passwords hashed with `crypto.scryptSync` (16-byte random hex salt, 64-byte key) and checked via `crypto.timingSafeEqual`. Sessions use 32-byte random hex tokens with a 7-day TTL (`expiresAt` TTL index).
- **Profit & Loss Calculation (`profitLossService.js`):**
  - `loadFinishedGames` loads **all** `FINISHED` matches (filtered only by `playerCount` and `updatedAt`) and joins `rooms` in Node.js memory — **no MongoDB aggregation pipeline is used** and no indexes are created on `matches` or `rooms`.
  - Multi-operator games attribute `platformProfit` proportionally by each operator's real-income share.
  - Bot/house wins yield `winnerPayout = 0`, so `platformProfit = totalRealIncome`.
- **Key Risks:**
  1. Hardcoded weak default admin (`admin@gmail.com` / `123456`) seeded automatically on startup with no password-change endpoint or env override.
  2. No RBAC (`admin_accounts` has no role checks in `admin-backend/`).
  3. No rate limiting on `POST /api/v1/admin/auth/login`.
  4. Public unauthenticated `/api/v1/rounds/ludo*` endpoints expose player IDs, names, room codes, and bet/win amounts.
  5. `APP_WALLET_PAYOUT_RAKE_BASIS_POINTS` is parsed in `env.js` and documented in `.env.example`, but unused in services.

---

## 3. `admin/` Frontend Audit (React 19 + Vite 8 + Tailwind 4)

- **Routing & State:** State-driven navigation in `admin/src/App.jsx` (`activePage` state; no `react-router`). Refreshing the page resets to `"dashboard"`.
- **Dev Proxy (`admin/vite.config.js`):** Port `5174`. Proxies `/api/admin/tournaments` -> `http://localhost:8080`, and all other `/api` -> `http://localhost:8083`.
- **Token Storage (`admin/src/api/authStorage.js`):** `localStorage["potludo_admin_token"]`, sent as `Authorization: Bearer <token>`.
- **RBAC:** None in `admin/`; every logged-in admin sees all pages and actions.

### Screen-to-API Mapping
| Admin Page / Component | Backend Endpoints Called | Target Service |
| :--- | :--- | :--- |
| `LoginPage.jsx` | `POST /api/v1/admin/auth/login` | `admin-backend` |
| `App.jsx` (boot/logout) | `GET /api/v1/admin/auth/me`, `POST /api/v1/admin/auth/logout` | `admin-backend` |
| `DashboardPage.jsx` | `GET /api/v1/admin/profit-loss/summary`, `/games` | `admin-backend` |
| `PlatformsPage.jsx` | Uses `summary.byOperator` from `/profit-loss/summary` | `admin-backend` |
| `ProfitLossPage.jsx` | `GET /api/v1/admin/profit-loss/summary`, `/games`, `/users` | `admin-backend` |
| `GameDetailModal.jsx` + `AdminLudoBoard.jsx` | Uses selected game record (renders 15×15 final board + end narrative) | `admin-backend` data |
| `LevelsPage.jsx` | `GET` / `PUT /api/v1/admin/settings/` | `admin-backend` |
| `SettingsPage.jsx` | `GET` / `PUT /api/v1/admin/settings/` | `admin-backend` |
| `TournamentsPage.jsx` | `GET /api/admin/tournaments`, `/:id/audit`, `POST /:id/{publish,start,cancel,disqualify,restart-match,resolve-match}`, `DELETE /:id` (5s poll) | `backend` |
| `CreateTournamentPage.jsx` | `POST /api/admin/tournaments/preview`, `POST /`, `PUT /:id`, `POST /:id/publish` | `backend` |

### Admin Gaps & Bugs Observed
- `deleteGame()` in `admin/src/api/client.js` has no UI trigger.
- `DashboardPage.jsx:206`, `GamesTable.jsx:107`, and `GameDetailModal.jsx:50` mislabel `botPlayerCount` as `"Real"` instead of `"Bot"`.
- `VITE_TOURNAMENT_API_BASE_URL` (`tournaments.js:3`) is missing from `admin/.env.example`.
- No live match monitoring, no user ban/wallet adjustment UI, no non-tournament audit log, and no admin RBAC.
