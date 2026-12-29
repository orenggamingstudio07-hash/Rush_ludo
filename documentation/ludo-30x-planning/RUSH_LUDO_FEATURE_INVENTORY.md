# Rush Ludo — Feature Inventory

This inventory classifies every feature observed across `frontend/`, `backend/`, `admin/`, and `admin-backend/` into **Implemented**, **Partially Implemented**, **Mocked**, and **Missing**.

---

## 1. Player Gameplay & Frontend Features

| Feature | Status | Location & Evidence | Notes |
| :--- | :--- | :--- | :--- |
| **Home Screen & 2P/4P Mode Selection** | **Implemented** | `frontend/app/components/ludo-shell.js` (`MenuPageShell`, `MenuScreen`) | Routes to `/levels/?players=2` and `/levels/?players=4`. |
| **Dynamic Arena / Level Selection** | **Implemented** | `frontend/app/components/level-selection.js`, `backend/` `LobbyController.getGameLevels` | Reads enabled levels and prize pools from `platform_settings` (via `backend/`). |
| **Online Public Matchmaking & Bot Fill** | **Implemented** | `backend/` `OnlineMatchmakingService.kt`, `frontend/` `WaitingLobbyScreen` | 60s countdown (`APP_GAMEPLAY_LOBBY_WAIT_MILLIS`), atomic `WAITING -> STARTING`, bot fill, diagonal 2P colors. |
| **Server-Authoritative Ludo Match Engine** | **Implemented** | `backend/` `GameplayModule.kt` (`MatchService`, `MatchLifecycleScheduler`) | 150ms scheduler tick, 52-cell track + home lanes, safe stars, single-token capture, extra turns on 6/capture/home, forced single/yard auto-move. |
| **Real-Time WebSocket Sync + Polling Fallback** | **Implemented** | `backend/` `MatchWebSocketHandler`, `frontend/` `ludo-shell.js` | Sequence-checked snapshots, 2s periodic WS resync, 1.5s reconnect, fallback HTTP polling when socket closed. |
| **3D Dice & Sound Effects** | **Implemented** | `frontend/app/components/dice-3d.js`, `ludo-shell.js` (`soundController`) | CSS 3D cube tumble/settle + WebAudio/MP3 sound manager with persistent mute toggle. |
| **Missed-Turn Auto-Leave & Forfeit Settlement** | **Implemented** | `backend/` `GameplayModule.kt` (`processDueMatch`), `frontend/` `MissTurnWarningToast` | Removes player at `maxMissedTurns = 3` (Classic/Custom) or on 1st timeout (Tournament). |
| **Reconnection to Active Match** | **Implemented** | `backend/` `OnlineMatchmakingService.joinOnlineMatch`, `LobbyService.currentPrivateRoom` | Re-joining or opening `/play/online/` restores active match snapshot and WS path. |
| **Profile Avatar Picker** | **Implemented (Local Only)** | `frontend/app/components/ludo-shell.js` (`ProfileAvatarPickerDialog`) | Persisted only in browser `localStorage["ludo-profile-avatar-id"]`; not synced to backend or opponents. |
| **Private Friend Rooms** | **Partially Implemented (Feature-Flagged Off)** | `frontend/app/lib/features.js` (`IS_FRIENDS_MODE_VISIBLE = false`), `frontend/app/play/private-room/page.js`, `backend/` `LobbyService` | Backend and UI are implemented; entry point on Home is hidden and `/play/private-room/` redirects to `/`. |
| **Knockout Tournaments (Player)** | **Partially Implemented (Feature-Flagged Off)** | `frontend/app/lib/features.js` (`IS_TOURNAMENT_MODE_VISIBLE = false`), `frontend/app/tournaments/**`, `backend/src/main/kotlin/com/craft/ludo/tournament/*` | Direct URL `/tournaments/` works, though hidden from Home; `tournaments.js` defaults to port `8080` while `server-game.js` defaults to `8082`. |
| **WebRTC Voice/Peer Signaling** | **Partially Implemented** | `backend/` `RealtimeController` (`/api/v1/realtime/webrtc/*`) | Backend ICE/TURN config and signal relay exist; `frontend/` does not call these endpoints. |
| **Play vs Computer (`/play/computer/`)** | **Mocked** | `frontend/app/play/computer/page.js`, `frontend/app/lib/mock-state.js`, `LocalBoardPageShell` | 100% client-side state, zero backend calls, zero wallet impact. |
| **Pass-and-Play Local (`/play/local/`)** | **Mocked (Broken Semantics)** | `frontend/app/play/local/page.js`, `ludo-shell.js` (`normalizeMatchPlayers`) | Forces non-user seats to `isBot = true`, behaving as bot match rather than multi-human local play. |
| **In-Game Chat / Emojis / Daily Rewards** | **Missing** | Unused asset `frontend/public/assets/OfferBanner.png` | Not implemented in frontend or backend. |

---

## 2. Authentication, Identity, Wallet & Operator Features

| Feature | Status | Location & Evidence | Notes |
| :--- | :--- | :--- | :--- |
| **Guest Session Creation & Refresh** | **Implemented** | `backend/` `IdentityModule.kt`, `frontend/` `server-game.js` | 30-day TTL in `guest_sessions`, `X-Session-Token` header. |
| **Operations Wallet Integration (2051/2052)** | **Implemented** | `backend/` `OperationsWalletClient.kt`, `OperatorGatewayModule.kt` | Balance check, debit, win credit, and refund credit-transfer with retry on `502/503/504`/`ERR-0020`/`ERR-0021`. |
| **Provider Game SDK Integration** | **Implemented (Backend) / Unused (Frontend)** | `backend/` `ProviderGameSdkClient.kt`, `frontend/package.json` (`@gamotech/game-sdk-client`) | Backend uses `in.oreng:game-sdk:1.0.0`; frontend dependency is installed but `getProviderSdk()` returns `null`. |
| **7-Day Transaction History Drawer** | **Implemented** | `frontend/app/components/history-drawer.js`, `backend/` `WalletModule.kt` | Shows `ROOM_RESERVATION`, `MATCH_PAYOUT`, `ROOM_REFUND` with copyable Bet/Match IDs. |
| **Operator Session Launch Validation** | **Partially Implemented (Insecure Fallback)** | `backend/` `IdentityController.validateSession`, `frontend/` `server-game.js` | If `OperationsWalletClient` is disabled, accepts client-supplied `token`/`userId`/`partnerCode` without upstream signature verification. `withOperatorLaunchParams` in `ludo-shell.js` propagates `?id=&game_id=` instead of `?token=&partner_code=`. |
| **Wallet UI in Frontend** | **Partially Implemented (Read-Only Pill)** | `frontend/app/components/ludo-shell.js` (`onOpenWallet` always `undefined`) | Displays balance only; no deposit, withdrawal, or cashier screen. |
| **Async RabbitMQ Cashout Queue** | **Partially Implemented (Dead Code)** | `backend/` `OperatorCreditRabbitConfig.kt`, `OperatorGatewayModule.kt:116` | `RabbitTemplate` is injected with `@Suppress("unused")` and never invoked; all credits run over HTTP. |
| **Paid Tournament Payment Gateway** | **Partially Implemented (Contradictory)** | `backend/` `TournamentRewardsController` (`423 LOCKED`) vs `TournamentPolicy` (`PAID_ENTRY_ENABLED = true`) | Payment routes return HTTP 423, yet `TournamentService` allows creating/publishing/registering/settling `PAID` tournaments via `WalletService`. |

---

## 3. Administration & Reporting Features (`admin/` + `admin-backend/` + `backend/`)

| Feature | Status | Location & Evidence | Notes |
| :--- | :--- | :--- | :--- |
| **Admin Login & 7-Day Bearer Sessions** | **Implemented (Insecure Defaults)** | `admin-backend/` `AdminAuthService`, `admin/` `LoginPage.jsx` | Uses `scryptSync` + `timingSafeEqual`; auto-seeds weak `admin@gmail.com` / `123456`. |
| **Dashboard, Platform & P&L Analytics** | **Implemented** | `admin-backend/` `ProfitLossService`, `admin/` `DashboardPage`, `PlatformsPage`, `ProfitLossPage` | Filters by 2P/4P, operator, date range; multi-operator profit split; displays 15×15 final Ludo board replay. |
| **Platform Fee % & Game Levels CRUD** | **Implemented** | `admin-backend/` `PlatformSettingsService`, `admin/` `LevelsPage`, `SettingsPage` | `SettingsPage` and `LevelsPage` duplicate level editing (`SettingsPage` lacks `prizePool2p`/`prizePool4p` inputs). |
| **Tournament Admin Operations** | **Implemented** | `backend/` `TournamentAdminController`, `admin/` `TournamentsPage`, `CreateTournamentPage` | Draft/publish/start/cancel/delete, bracket preview, disqualify, restart/resolve disputed matches, CSV export, audit log. |
| **Round History JSON & HTML Statement API** | **Implemented** | `admin-backend/` `RoundsService` (`/api/v1/rounds/ludo`, `/single`) | Unauthenticated JSON list and HTML statement page for completed matches. |
| **Delete Finished Game Record** | **Partially Implemented (Backend Only)** | `admin-backend/` `DELETE /api/v1/admin/profit-loss/games/:roundId`, `admin/src/api/client.js` | Implemented in `admin-backend` and `client.js`, but not wired to any UI button in `admin/`. |
| **Player Management (Ban, Wallet Adjust, Profile)** | **Missing** | `admin/src/components/UsersTable.jsx` | Read-only stats derived from finished games; no search, ban/unban, balance lookup, or manual adjustment UI (and `backend` `POST /api/v1/admin/credit` has no auth or UI). |
| **Live Match / Active Room Monitoring** | **Missing** | — | Admin sees only `FINISHED` matches (except polling tournament matches). No live room viewer or force-abort/refund tool. |
| **Admin RBAC & Password Management** | **Missing** | `admin-backend/src/services/adminAuthService.js`, `admin/src/App.jsx` | Single admin privilege level; no roles/permissions, password change, or admin account CRUD UI. |
| **Admin Audit Trail (Non-Tournament)** | **Missing** | — | Only tournaments record `tournament_audit_logs`; P&L deletions and fee/level edits are unaudited. |
