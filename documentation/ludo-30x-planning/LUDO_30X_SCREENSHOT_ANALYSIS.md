# LUDO 30X — Screenshot Analysis (Phase 2 Verified)

**Reference Asset:** `media_1798546396515_99498510.jpg` (Supplied LUDO 30X Board Reference Image)  
**Audit Method:** Direct visual inspection of the supplied board artwork + cross-check against Master Prompt UI requirements.

---

## 1. Visual Status Summary

> [!NOTE]
> **Board Artwork Supplied and Verified:** `media_1798546396515_99498510.jpg` defines the exact, fixed 4-zone + 4-arm + Center Crown board geometry, tile counts, multiplier values, and green-gold visual theme.
> **Surrounding Casino HUD:** The Master Prompt defines the surrounding UI chrome (logo, player list, countdown, bet controls, Auto Roll, Manual Roll, wallet, recent results, history), which wraps around this fixed board.

---

## 2. Exact Visible Board Geometry (`media_1798546396515_99498510.jpg`)

```text
+-------------------+-------------------+-------------------+
|   RED ZONE        |  [★]  [1.1x]  [★] |   GREEN ZONE      |
|   (4 Red Tokens)  |  [ ]  [2.0x]  [ ] |   (4 Green Tokens)|
|   Top-Left        |  [★]  [1.1x]  [★] |   Top-Right       |
+-------------------+-------------------+-------------------+
|  [0.9x]  [1.1x]   |                   |  [0.5x]  [2.0x]   |
|  [2.0x]  [0.5x]   |   CENTER CROWN    |  [1.1x]  [0.9x]   |
+-------------------+   (Blue + Gold)   +-------------------+
|   BLUE ZONE       |  [★]  [1.1x]  [★] |   YELLOW ZONE     |
|   (4 Blue Tokens) |  [ ]  [2.0x]  [ ] |   (4 Yellow Tok.) |
|   Bottom-Left     |  [★]  [1.1x]  [★] |   Bottom-Right    |
+-------------------+-------------------+-------------------+
```

### Exact Board Component Inventory (Fixed Reference Data)
| Board Element | Exact Observed Layout & Values | Notes / Constraints |
| :--- | :--- | :--- |
| **Outer Frame & Theme** | Dark emerald green radial background with faint crown watermark; thick glossy gold rounded-square outer bezel. | Must preserve proportions and green-gold luxury aesthetic; do **not** convert to a 15×15 traditional Ludo track. |
| **4 Corner Zones** | `RED` (top-left), `GREEN` (top-right), `BLUE` (bottom-left), `YELLOW` (bottom-right); bevelled glossy pads. | Each corner holds **4 glossy 3D dome tokens** arranged 2×2. |
| **Center Crown Tile** | Rounded square vivid blue tile with gold bevel framing a centered **3D gold crown** icon. | Visual focal centerpiece mapped to the `30.0x` jackpot trigger in Model 1. |
| **Top Arm (3×3)** | Col 1: `[★, Blank, ★]` · Col 2 (green tiles, white bold text): `[1.1x, 2.0x, 1.1x]` · Col 3: `[★, Blank, ★]`. | 4 gold stars, 2 blank ivory tiles, 3 green multiplier tiles. |
| **Bottom Arm (3×3)** | Col 1: `[★, Blank, ★]` · Col 2 (green tiles, white bold text): `[1.1x, 2.0x, 1.1x]` · Col 3: `[★, Blank, ★]`. | Exact mirror of Top Arm (4 gold stars, 2 blank ivory tiles, 3 green multiplier tiles). |
| **Left Arm (2×2)** | Top row: `0.9x` \| `1.1x` · Bottom row: `2.0x` \| `0.5x` (ivory/white bevelled tiles, black bold text). | Symmetrically inverted relative to Right Arm. |
| **Right Arm (2×2)** | Top row: `0.5x` \| `2.0x` · Bottom row: `1.1x` \| `0.9x` (ivory/white bevelled tiles, black bold text). | Identical multiset `{0.5x, 0.9x, 1.1x, 2.0x}` as Left Arm. |

**Exact Tile Count Totals Visible on Board:**
- `4` corner zones (`RED`, `GREEN`, `BLUE`, `YELLOW`), `16` decorative dome tokens (`4` per zone)
- `1` Center Crown tile
- `6` green vertical-arm multiplier tiles (`1.1x` ×4, `2.0x` ×2)
- `8` ivory horizontal-arm multiplier tiles (`0.5x` ×2, `0.9x` ×2, `1.1x` ×2, `2.0x` ×2)
- `8` gold star ivory tiles (`★`)
- `4` blank ivory tiles
- Total center/arm tiles = `1 + 9 + 9 + 4 + 4 = 27` tiles + `4` corner zones.

---

## 3. Surrounding HUD & Reusability Mapping

| Requested HUD Element | Source Status | Implementation Plan for `/ludo-30x/` |
| :--- | :--- | :--- |
| **LUDO 30X Glossy 3D Logo** | New UI component | Render gold/emerald 3D badge header above table card. |
| **Table ID, Player Count, Min/Max Bet** | New HUD bar (uses `Ludo30xConfig`) | Display table metadata banner above board; hydrated from `GET /tables/{tableId}/state`. |
| **Wallet Balance & Add Money** | Reuse + extend `MainHeader` ([header-bar.js](file:///e:/Ludo/frontend/app/components/shared/header-bar.js)) | Reuse live balance pill and currency formatting; wire Add Money button to operator cashier/top-up hook (or disabled state in guest/local mode). |
| **Live Player Panel (Avatars & Bets)** | Reuse avatars ([avatar-picker.js](file:///e:/Ludo/frontend/app/components/shared/avatar-picker.js)) + New panel | Display active round participants, avatars, and total round stake per user. |
| **Betting Countdown** | New server-synced component | Show circular/bar countdown synced to `round.bettingEndsAt` + `serverTime` offset; lock UI cleanly when closed. |
| **Four Color Betting Options (`R/G/B/Y`)** | New interactive zone selector | Allow clicking corner zones directly OR bottom 4-color bet buttons; show per-color active stake badges. |
| **Bet Amount Selector + Place Bet** | New chip bar + CTA | Configurable chip presets from `Ludo30xConfig.chipValues` (`10, 50, 100, 500, 1000, 5000`), Clear / Rebet / 2x, and idempotent Place Bet button. |
| **Auto Roll (`5`, `10`, `20`, `unlimited`)** | New toggle & preset strip | Server-managed auto-bet configuration with stop-on-win / stop-loss / Stop CTA. |
| **Dice Display & Manual Roll** | Reuse [dice-3d.js](file:///e:/Ludo/frontend/app/components/dice-3d.js) + New 2-dice tray | Render 2 synchronized `Dice3D` cubes driven purely by server `dice_rolled` payload (no client RNG). |
| **Recent Results Strip** | New component | Horizontal pill strip of last 20 rounds showing winning zone color, `(D1, D2)`, and Crown badge. |
| **Winning / Losing Overlay** | New modal inspired by Rush Ludo result modal | Highlight winning zone, triggered arm tile / Star / Crown `30X` burst, net payout, and updated wallet. |
| **History & Settings** | Reuse [history-drawer.js](file:///e:/Ludo/frontend/app/components/history-drawer.js) & [settings-modal.js](file:///e:/Ludo/frontend/app/components/settings-modal.js) | Extend `HistoryDrawer` with `LUDO30X_*` badge labels and round multiplier breakdown. |
