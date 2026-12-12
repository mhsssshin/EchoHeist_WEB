# CrazyGames listing — Echo Heist: 8-Second Loop

## Title
Echo Heist: 8-Second Loop

## Short description (≤ 160 chars)
Record 8 seconds, rewind, and team up with your own echoes: hold doors, block lasers and stun drones to crack 24 vaults in this time-loop heist puzzle.

## Description
Every heist takes a crew. In **Echo Heist**, the crew is you.

Each run lasts just **8 seconds**. When time runs out, or when you press Rewind, that loop is saved as an **Echo**, a ghost of yourself that replays every step exactly. Then you go again, side by side with your past selves. One echo stands on a pressure pad to hold the blast door open. Another raises a Prism Shield in front of a laser so you can slip past. A third fires an EMP at the right moment to freeze a patrol drone. Line up the timing, grab the Data Vault and reach the exit.

- **Time-loop co-op with yourself:** up to five colour-coded echoes, each replaying its loop to the exact frame.
- **Six security systems:** pressure pads and blast doors, laser emitters, patrol drones with vision cones, two-key Sync Terminals, Phase Bridges and Chrono Relays (+3 seconds).
- **Four gadgets:** Phase Dash, Prism Shield (blocks lasers), EMP Pulse (stuns drones) and Holo-Lure (distracts them). Unlock and upgrade them in the Gadget Lab with Cipher Shards.
- **24 handcrafted chambers** in four sectors: Glass Corridor, Prism Grid, Drone Foundry and Omega Core. Clear each with as few loops as possible for three stars.
- **Daily Seeded Vault:** a fresh three-stage vault every day, the same for every player, with a streak reward.
- **Learn by playing:** Chamber 01 guides you one step at a time, and every new security system gets a one-line tip the first time you meet it. Dotted lines show where each echo is about to walk.
- **No frustration:** getting caught only restarts the current loop (your echoes stay), Undo removes your last echo, and a bottom timeline shows exactly when each echo acts.
- **Master Replay:** after a clear, watch the whole crew pull off the heist together.

No violence: getting spotted or touching a laser simply rewinds the loop.

## Controls
**Keyboard and mouse**
- Move: W A S D or arrow keys
- Use gadget: Space or left click
- Switch gadget: Q or Tab (or 1–4)
- Rewind (save this loop as an echo): R or E
- Undo last echo: Z or Backspace
- Hint: H (between loops)
- Pause: P or Esc
- Mute: M

**Touch**
- Move: floating joystick on the left half of the screen
- Gadget: large button bottom right
- Rewind, Undo, Mute and Pause: buttons along the top bar

## Tags (suggested)
Puzzle, Time Loop, Stealth, Heist, Logic, Strategy, Singleplayer, Mobile, Daily Challenge, Brain

## Category
Puzzle (secondary: Strategy)

## Orientation / devices
Desktop and mobile. Landscape 16:9 layout (letterboxed on any screen); portrait phones get a "rotate your device" hint but the game still plays.

## Submission settings to choose
- Progress save: **Yes, using the Data module from the CrazyGames SDK** (enable the Data module for this game in the developer portal). The game saves cleared chambers and stars, Cipher Shards, unlocked and upgraded gadgets, Daily Vault progress and streak, and mute/language settings under the key `echo_heist_save_v1` via `SDK.data` (localStorage fallback when the SDK is not available).
- Uses the CrazyGames SDK v3 (HTML5): yes (`loadingStart/Stop`, `gameplayStart/Stop`, `happytime`, `requestAd`, `data`, settings mute listener, `systemInfo.locale`).
- Ads: midgame (on NEXT CHAMBER, every 2–3 chambers) + rewarded (Echo Hint, +1 Overclock Loop, 2× Shards on sector / Daily Vault clear), through the SDK only. Every rewarded offer has an equal-size non-ad option (Shards, RESTART, CLAIM 1×).
- In-game purchases: none.
- Multiplayer / chat: none.
- Languages: English (default), Korean (auto-selected from the CrazyGames locale).

## Cover files (in this folder)
| File | Size | Use |
|---|---|---|
| cover_landscape_1920x1080.png | 1920×1080 (16:9) | Landscape cover (required) |
| cover_portrait_800x1200.png | 800×1200 (2:3) | Portrait cover (required) |
| cover_square_800x800.png | 800×800 (1:1) | Square cover (required) |

The covers show only the game title over a real in-game scene drawn by the game's own renderer: no "Play" text, borders, store icons or logos.

## Preview videos (in this folder)
| File | Size | Content |
|---|---|---|
| preview_landscape_1920x1080.mp4 | 1920×1080, 21.1 s, 30 fps, H.264, no audio, 7.3 MB | Cover → Chamber 01: loop 1 stands on the pad, rewind, the echo holds the door while the player grabs the vault → Chamber 07: an echo's Prism Shield blocks the laser while the player runs the corridor → Chamber 12 Master Replay: four echoes clear the vault together → cover |
| preview_portrait_1080x1620.mp4 | 1080×1620 (2:3), 20.9 s, 30 fps, H.264, no audio, 4.5 MB | Same scenes in a portrait card: title on top, the full gameplay view (HUD included, nothing cropped) in the middle, a caption per scene below |

All footage is real gameplay from the production build in real time, driven through each chamber's verified solution; setup loops are skipped while the recorder is paused. Regenerate with `npm run build && npm run store_assets` (covers: `npm run covers`).

## Upload file
`release/echo-heist-web-v1.2.0.zip` (64.2 KB, 5 files, `index.html` at the zip root, relative asset paths). Build it again with `npm run release`.
