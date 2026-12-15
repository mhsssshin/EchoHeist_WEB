# CrazyGames listing — Echo Heist: Crew of One

## Title
Echo Heist: Crew of One

## Short description (≤ 160 chars)
10 seconds to crack the vault. Too weak alone? Rewind, and your past runs fight beside you. Build a crew of yourselves and break 24 vaults.

## Description
Every heist takes a crew. In **Echo Heist**, the crew is you.

You have **10 seconds** to break the vault core, and you can't do it alone. When the loop ends, or when you press
**Rewind**, your run becomes an **echo**: a copy of yourself that walks your exact path and keeps shooting. Next loop
you fight beside it. Then beside two of them. Then five. Loop by loop your crew grows until the core cracks.

- **Co-op with your past selves:** every loop adds one more echo to the fight, each colour-coded and numbered.
- **Easy to pick up:** move, dash, and your gun fires automatically at the nearest target. Dashing makes you briefly invulnerable.
- **Plan your crew:** send one loop to break a shield pylon, the next to flank a guard, and the last straight at the core. Enemies shoot at your echoes too, so later loops protect earlier ones.
- **Security that needs teamwork:** turrets, drone swarms, shield pylons (the core is immune while one stands), shielded guards that must be hit from behind, drone factories, bombers, sweeping laser sentries and cores that fire back.
- **24 vaults** in four sectors (Glass Corridor, Prism Grid, Drone Foundry, Omega Core). Crack each in as few loops as possible for three stars.
- **Upgrades:** spend Cipher Shards on Power, Rapid Fire, Armor and Quick Dash.
- **Daily Vault:** a fresh three-stage heist every day, the same for every player, with a streak reward.
- **No dead ends:** going down still adds your run to the crew, Undo removes your last echo, and a timeline shows how much of the core each loop took off.
- **Crew Replay:** after a clear, watch the whole crew pull off the heist together.

Your targets are security robots, turrets and a vault core. There are no human enemies and no blood.

## Controls
**Keyboard and mouse**
- Move: W A S D or arrow keys
- Dash: Space, Shift or left click
- Shooting: automatic
- Rewind (end this loop, it joins the crew): R or E
- Undo last echo: Z or Backspace
- Pause: P or Esc
- Mute: M

**Touch**
- Move: floating joystick on the left half of the screen
- Dash: large button bottom right
- Rewind, Undo, Mute and Pause: buttons along the top bar

## Tags (suggested)
Action, Shooter, Time Loop, Arena, Strategy, Heist, Singleplayer, Mobile, Daily Challenge, Robots

## Category
Action (secondary: Strategy)

## Orientation / devices
Desktop and mobile. Landscape 16:9 layout (letterboxed on any screen). Portrait phones get a "rotate your device" hint, but the game still plays.

## Submission settings to choose
- Progress save: **Yes, using the Data module from the CrazyGames SDK** (enable the Data module for this game in the developer portal).
  - The game saves cleared vaults and stars, Cipher Shards, upgrades, Daily Vault progress and streak, and mute/language settings.
  - The key is `echo_heist_save_v2`, via `SDK.data` (localStorage fallback when the SDK is not available).
  - A v1 save is migrated once: Shards carry over, plus 10 per old clear.
- Uses the CrazyGames SDK v3 (HTML5): yes (`loadingStart/Stop`, `gameplayStart/Stop`, `happytime`, `requestAd`, `data`, settings mute listener, `systemInfo.locale`).
- Ads, through the SDK only:
  - Midgame: on NEXT VAULT, every 2–3 vaults.
  - Rewarded: +1 Overclock Loop, and 2× Shards on a sector or Daily Vault clear.
  - Every rewarded offer has an equal-size non-ad option (Shards, RETRY LOOP, CLAIM 1×).
- In-game purchases: none.
- Multiplayer / chat: none.
- Languages: English (default), Korean (auto-selected from the CrazyGames locale).

## Cover files (in this folder)
| File | Size | Use |
|---|---|---|
| cover_landscape_1920x1080.png | 1920×1080 (16:9) | Landscape cover (required) |
| cover_portrait_800x1200.png | 800×1200 (2:3) | Portrait cover (required) |
| cover_square_800x800.png | 800×800 (1:1) | Square cover (required) |

The covers show only the game title over a real in-game moment drawn by the game's own renderer: the crew's final loop
in vault 22. There is no "Play" text, border, store icon or logo.

The square cover is composed for the ~250 px store thumbnail (2026-12-15): the title "ECHO HEIST" alone (no
subtitle), the vault core bursting in the centre, and three large crew members (you with the dashed ring, two echoes
with fading replay trails) firing into it, each with a dark outline and a light rim, over the vault-22 arena one
exposure step brighter. `npm run check:cover` measures it at 250×250: title and every figure ≥ 7:1 contrast (now
15.7–17.4:1, the v2.0 cover's figures were 1.1–1.3:1), the burst is the brightest region, mean luminance ×6 the v2.0
cover. Before/after: `docs/screens/cover_square_250_before_after.png`.

## Preview videos (in this folder)
| File | Size | Content |
|---|---|---|
| preview_landscape_1920x1080.mp4 | 1920×1080, 19.4 s, 30 fps, H.264 High yuv420p, no audio, faststart, 17.4 MB | Cover → vault 01 alone ("10 seconds to crack the vault") → loop 2 with the first echo breaks the core → vault 12: the crew splits up on the shield pylons → vault 24: six selves break Omega Core → closing card |
| preview_portrait_1080x1620.mp4 | 1080×1620 (2:3), 19.6 s, 30 fps, H.264 High yuv420p, no audio, faststart, 11.9 MB | Same scenes in a portrait card: title on top, the full gameplay view (HUD included, nothing cropped) in the middle, a caption per scene below |

Re-recorded 2026-12-15 from the current build (vault-01 REWIND hint at 7 s; echo readability pass: `YOU` tag over the
player, echo replay trails, an echo palette with no enemy-red or player-cyan). Both fit the portal's 20 s cap without
editing: the vault-24 scene joins its last loop later (`V24T`, real-time play, no speed-up), the frozen canvas behind
the vault-01 result sheet is cut, and `make_store_assets.mjs` now fails unless each video probes at 19.0–20.0 s.
Portrait renders the game at 1280×720 and paints its logo/frame glow once, so the recorder no longer fills lag with
duplicated frames (8 of 589, was 432 of 708); long captions shrink to fit the portrait frame.

All footage is real gameplay from the production build in real time, driven by the AutoPilot crew. Setup loops are
skipped while the recorder is paused. Regenerate with `npm run build && npm run store_assets` (covers: `npm run covers`).

## Upload file
`release/echo-heist-web-v2.0.0.zip` (60.1 KB, 5 files, `index.html` at the zip root, relative asset paths). Rebuild it with `npm run release`.
