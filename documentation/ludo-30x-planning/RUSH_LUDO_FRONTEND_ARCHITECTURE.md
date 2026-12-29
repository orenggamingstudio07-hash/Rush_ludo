# Rush Ludo — Frontend Architecture (`frontend/`)

## 1. Next.js Application Structure & Configuration

- **Framework:** Next.js `16.2.1` (App Router), React `19.2.4`, `jsconfig.json` path alias `@/* -> ./*`.
- **Static Export (`frontend/next.config.mjs`):** `output: "export"`, `trailingSlash: true`, `turbopack.root: __dirname`. Outputs static HTML/JS/CSS into `frontend/out/` (no Node.js SSR runtime in production).
- **Fonts & Metadata (`frontend/app/layout.js`):** `Titan_One` (`--font-brand`) and `Manrope` (`--font-ui`), page title `"Rush Ludo"`, `viewportFit: "cover"`.
- **Unused Dependency:** `@gamotech/game-sdk-client` (`^1.0.0`) is listed in `frontend/package.json` but never imported (`getProviderSdk()` in `server-game.js` returns `null`).

### Routes (`frontend/app/`)
| Route | Page Component | Mode / Behavior |
| :--- | :--- | :--- |
| `/` | `MenuPageShell` | Home menu, session/wallet hydration, 2P/4P online buttons; Friends & Tournament links hidden via `features.js` (`false`) |
| `/levels/` | `OnlineLevelsPageShell` | Stake/level selection (`?players=2\|4`) fetched from `/api/v1/lobby/levels` |
| `/play/online/` | `OnlineBoardPageShell` | Waiting lobby (`WaitingLobbyScreen`) -> live online match (`BoardScreen` + WS + fallback polling) |
| `/play/private-room/` | `PrivateRoomPageShell` | Redirects to `/` while `IS_FRIENDS_MODE_VISIBLE` is `false`; otherwise create/join private lobby + WS |
| `/play/computer/` | `LocalBoardPageShell` | Client-only mock match vs bots (`mock-state.js`) |
| `/play/local/` | `LocalBoardPageShell` | Client-only mock match (currently behaves like bot match because `normalizeMatchPlayers` marks seats 1–3 as `isBot = true`) |
| `/tournaments/` | `TournamentHome` | Tournament list across 6 category tabs |
| `/tournaments/details/` | `TournamentDetails` | Single tournament overview, bracket preview/live bracket, registration, check-in (`?id=`) |
| `/tournaments/match/` | `TournamentMatchScreen` | Live tournament match reusing `BoardScreen` (`TournamentGameBoard`) |

---

## 2. Authentication, Session & Storage

- **Session Resolution (`ensureGuestSession` in `frontend/app/lib/server-game.js:585-621`):**
  1. Inspects `window.location.search` for operator launch parameter `token` (plus `partner_code`, `gid`, `game_code`, `username`, `user_id`, `currency`, `lang`, `extsess`, `close_url`) -> calls `POST /api/v1/identity/session/validate`.
  2. Falls back to `localStorage["ludo.guest-session"]` and validates via `GET /api/v1/identity/me`.
  3. If `NEXT_PUBLIC_OPERATOR_PLATFORM_ENABLED` is `true` and no valid session exists, blocks access via `OperatorAccessBlockedScreen` (`"This page is not accessible."`).
  4. Otherwise auto-provisions a guest session via `POST /api/v1/identity/guest`.
- **Header & Transport:** REST calls send `X-Session-Token`; SSE and Tournament WS pass `?sessionToken=`; Match WS uses server-supplied `websocketPath`.
- **Client Storage:**
  - `localStorage["ludo.guest-session"]` — session state
  - `localStorage["ludo-profile-avatar-id"]` — selected avatar (`leo`, `maya`, `dev`, `zara`, `sam`, `rohan`) synced via `useSyncExternalStore` + `ludo-profile-avatar-changed` event
  - `localStorage["ludo-sound-muted"]` — mute preference
  - `sessionStorage["ludo.match-end-notes"]` — auto-leave/missed-turn notes merged into `HistoryDrawer`
  - Module-level cache (`ludo-shell.js`): `cachedHydratedGuestState`, `cachedLevelsByPlayerCount`.

---

## 3. UI Screens, Game Board & Animations (`ludo-shell.js`, `globals.css`, `classic-board.css`)

- **Monolithic Shell (`ludo-shell.js` — 9,955 lines):** Houses Home, Online Lobby, Private Lobby, BoardScreen, LudoBoard, Dice/Move animations, Local AI, SoundController, Dialogs, and Drawers in one file.
- **15×15 Ludo Board (`LudoBoard` + `classic-board.css` + `globals.css`):**
  - Dynamically rotated by `90° * quarterTurns` so the local player always sits bottom-right (`--token-upright-rotation` keeps pins upright).
  - Container-query sizing (`container-type: size` on `.board-stage-shell`, `100cqw / 15` tile unit).
  - Multi-token fanning (`stack-count-2`..`8`), custom metallic SVG `TokenPin` with spinning `.token-choice-ring`, 200ms per-step forward hop animation, and 28ms capture-return path animation.
- **3D Dice (`frontend/app/components/dice-3d.js`):** CSS `preserve-3d` 6-face cube with infinite tumble (`rolling`), 2-turn settle spin to target face (`DICE_FACE_ROTATIONS`), and `useImmediatePress` (`onPointerDown` + `onClick` dedup).
- **Turn Timer & Audio (`soundController`):** 250ms tick drives `conic-gradient` progress ring around `PlayerStatusCard`, turning red with WebAudio tick SFX at `<= 5s`. Unlocks HTML5 `<audio>` / `AudioContext` on first interaction.
- **Wallet UI & History (`history-drawer.js`):** Header wallet pill is read-only (`onOpenWallet` is `undefined` across all pages). `HistoryDrawer` provides a scroll-snap slide-over panel filtering 7-day `ROOM_RESERVATION` / `MATCH_PAYOUT` / `ROOM_REFUND` transactions with Debits/Credits chips and copyable Bet/Match IDs.
- **Settings & Modals (`settings-modal.js`):** Slide-in left/right drawer with profile summary, avatar `<dialog>`, sound toggle, quick mode switch, Leave Room, and operator Exit Game (`close_url`).
- **Responsive Design:** Desktop (`hover: hover` & `min-width: 700px`) frames the entire app inside a `420px`-wide portrait device card over a blurred backdrop; mobile stretches full viewport with `env(safe-area-inset-*)` and `prefers-reduced-motion` support.

---

## 4. API & WebSocket Integration Summary

- **REST (`server-game.js`):** Calls `/api/v1/identity/*`, `/api/v1/wallet`, `/api/v1/lobby/levels`, `/api/v1/lobby/online/{join,leave}`, `/api/v1/lobby/private/{current,create,join,host,start,leave}`, `/api/v1/matches/{id}/{,roll,moves}` (10s `AbortSignal.timeout` on roll/move/leave).
- **SSE (`server-game.js`):** Subscribes to `/api/v1/operator-gateway/logs?sessionToken=...` and logs gateway events to `console.info`.
- **WebSockets:**
  - `/ws/matches/{id}?sessionToken=...` with `1500ms` auto-reconnect on unexpected close, `sequence`-based deduplication (`applyFreshMatch`), and fallback HTTP snapshot polling (`5000ms` socket-closed sync, `[750, 2000]ms` post-action sync, `1800ms` bot sync, `[200, 600, 1500, 3500]ms` 2P forfeit sync).
  - `/ws/tournaments/{id}?sessionToken=...` (`tournaments.js`) + 5s / 2.5s polling.

---

## 5. Directly Reusable Frontend Components for LUDO 30X

1. **Portrait Casino/Mobile Frame & Responsive Shell** (`globals.css`, `AppFrame`)
2. **Operator Session, Launch-Param Parser, Wallet/Error Normalizer & SSE Client** (`server-game.js`)
3. **Slide-Over Transaction History Drawer** (`history-drawer.js`)
4. **Settings Drawer & Native Avatar Picker Dialog** (`settings-modal.js`, `ProfileAvatarPickerDialog`)
5. **Arena / Stake Level Selection Cards & Skeletons** (`level-selection.js`)
6. **3D CSS Dice Cube & Sound Controller** (`dice-3d.js`, `soundController` in `ludo-shell.js`)
7. **Overlay Primitives** (`ConfirmDialog`, `MissTurnWarningToast`, `MatchPotIntroOverlay`, `MatchResultDialog`, `ProviderOpeningScreen`, `OperatorAccessBlockedScreen`, `useImmediatePress`)

*Note:* `ludo-shell.js` (9,955 lines) and `globals.css` (8,543 lines) are tightly coupled monoliths; reusable primitives should be extracted into dedicated modules rather than duplicating `ludo-shell.js` for LUDO 30X.
