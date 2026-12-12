# Echo Heist — 8-Second Loop

A solo "co-op with yourself" time-loop stealth puzzle for the web (HTML5, TypeScript, Canvas 2D, CrazyGames SDK v3).
Every loop lasts 8 seconds; when it ends (or you press Rewind) it becomes an **Echo** that replays your moves tick-for-tick
while you play the next loop beside it. Hold doors, block lasers with a Prism Shield, stun drones, sync terminals, grab the vault.

- 24 handcrafted chambers in 4 sectors + a Daily Seeded Vault (3 stages from the `YYYYMMDD` seed)
- 4 gadgets (Phase Dash, Prism Shield, EMP Pulse, Holo-Lure) with a Gadget Lab (Cipher Shards)
- 100% deterministic 60 Hz fixed-step simulation: identical at 30/60/144/165/240 Hz
- English + Korean (auto from the CrazyGames locale), keyboard / mouse / touch

## v1.2 quality pass (after the CrazyGames review)

CrazyGames declined v1.1 because overall quality did not yet meet the platform bar. v1.2 goes after
first impressions, readability and onboarding:

![v1.2 chamber intro](docs/screens/v12_c03_intro.png)

- **Sector themes**: each sector has its own palette, applied to floor, walls, glow edges, light pools and the
  backdrop: Glass Corridor cyan, Prism Grid violet, Drone Foundry amber, Omega Core crimson, Daily Vault gold.
  The floor is brighter, with a two-tone checker and painted markers on the spawn, vault and exit.
- **Guided first chamber**: an objective pill in the top wall row gives one instruction at a time
  (move → step on the pad → press REWIND → your echo holds the door, grab the vault → escape). After that it
  shows the heist goal (vault / exit / last loop).
- **Chamber intro card + "NEW" tips**: chamber name, sector, par, and a one-line explanation the first time a
  mechanic appears (time loop, more echoes, lasers, inverted doors, Phase Dash, Prism Shield, all-pads doors,
  drones + EMP, dash stealth, sync terminals, Holo-Lure, phase bridge, chrono relay). The card sits in the band
  that hides the fewest key objects and fades out soon after you move.
- **Planning readability**: every echo's remaining route is drawn as a dotted line with an end marker. The
  player is bigger and has a dashed "you" ring.
- **Juice**: blast doors slide open, footstep dust, a "LOOP 2/3" stinger with the number of replaying echoes,
  red edge pulse in the last 2 s of a loop, confetti on extraction, sheet pop-in, a shard count-up and a
  FIRST CLEAR / NEW BEST badge.
- **Title**: a 3-step "act for 8 s → rewind → team up with your echoes" strip.
- **Performance**: the rewind chromatic effect no longer reads back the live canvas (about 125 ms → 2 ms per
  frame at 1080p with a software canvas).
- Covers and preview videos re-rendered with the new look.

## v1.1 art & polish pass

![Gameplay](docs/screens/gameplay_c24_v11.png)

- **Characters**: top-down heist agent sprite (helmet visor, shoulder pads, backpack) for the
  player; echoes render as tinted holograms with scanlines and numbered badges.
- **Arena**: beveled deck plates with vents/hatches, raised armoured walls with front faces
  and cast shadows, hazard-striped pit lips, ambient light pools, laser emitter housings.
- **Drones**: quad-rotor chassis with spinning rotors and a glowing sensor eye (yellow /
  red when seeing / green when lured / grey when stunned).
- **FX**: additive glows on pads, lasers, the exit and characters; streak sparks; popping
  float text; "VAULT SECURED" stinger and an escape arrow toward the exit while carrying.
- **UI**: metallic gradient logo with glitch, chamfered glossy buttons, panels and cards.
- **Music**: generative stealth groove (`src/core/Music.ts`) with reverb; menu bed vs. heist
  groove, and tension rises when a drone spots you or the loop is about to run out.

## Play locally
```bash
npm install
npm run dev            # http://localhost:5173
```
Controls: WASD / arrows move · Space or click = gadget · Q/Tab or 1–4 = switch gadget · R/E = rewind ·
Z/Backspace = undo last echo · H = hint · P/Esc = pause · M = mute. Touch: left joystick, GADGET button, top-bar buttons.

URL flags (development only, never set by the game): `?nosdk=1` skip the CrazyGames SDK, `?test=1` expose `window.__eh`
test hooks and unlock all chambers, `?manual=1` frames advanced by tests, `?adfast=1` instant fake ads.

## Build and release
```bash
npm run build          # tsc --noEmit + vite build -> dist/ (relative paths, base './')
npm run release        # build + scripts/zip_release.mjs -> release/echo-heist-web-v1.2.0.zip
```
`zip_release.mjs` puts `index.html` at the zip root, rejects absolute asset paths and checks the CrazyGames limits
(≤ 20 MB initial download, ≤ 1,500 files). It is pure Node (no `zip` CLI), so it runs on Windows too.
Current build: 5 files, ~174 KB; zip ~64 KB. The zip is committed: upload `release/echo-heist-web-v1.2.0.zip`
as the HTML5 build on the CrazyGames developer portal.

## Tests
```bash
npm test               # node: 24-chamber solver (Lv1 + Lv4), daily vaults, frame-rate determinism, echo replay, mechanics
npm run test:e2e       # headless Chromium vs dist/ (run `npm run build` first): 21 tests — onboarding (incl. the v1.2 guided chamber 01 + mechanic tips), input, ads/adblock
                       # fallbacks, equal-size reward buttons, 4 QA resolutions, save, SDK call log, locale, mute
node tests/e2e_extra.mjs  # 11 edge cases: all 24 chambers, daily stages, render cost, input spam, pause during
                       # rewind, resize, corrupt saves, overflow, mobile joystick + rewind, tap after joystick, keyboard Enter
```
Reports: `tests/sim-report.json`, `tests/e2e-report.json`; screenshots: `docs/screens/`. QA mapping: `docs/QA_CHECKLIST.md`.
Playwright needs Chromium (`npx playwright install chromium`), or set `CHROME=<path to an installed Chrome>`.

## Store assets
`store_assets/`: covers (1920×1080, 800×1200, 800×800), preview videos (1920×1080, 1080×1620) and `listing.md`
(title, descriptions, controls, tags, category, submission settings).
```bash
npm run covers                 # covers from a real in-game scene (scripts/cover_entry.ts)
npm run build
npm run store_assets           # both preview videos (scripts/make_store_assets.mjs; set CHROME=<path to Chrome>)
```
The videos are real gameplay from `dist/` in real time, driven by each chamber's verified solution (autopilot
hook, `?test=1` only), encoded in the browser with WebCodecs (H.264) and muxed by `mp4-muxer`: no ffmpeg needed.
They open and close on the covers; the portrait version frames the full game view between the title and a caption.

![Landscape cover](store_assets/cover_landscape_1920x1080.png)

## Structure
```
index.html                 SDK v3 script tag + DOM HUD/modals shell
src/main.ts                Game: screens, HUD, modals, ads flow, save, daily vault, master replay, test hooks
src/core/                  Engine (60 Hz FixedStepper, letterboxed 16:9 stage), InputManager, AudioManager (Web Audio SFX), SaveManager
src/game/Simulation.ts     deterministic tick simulation: movement, pads/doors, lasers + shields, drones/FOV, EMP, lure, terminals, bridges, relays
src/game/EchoRecorder.ts   loop recording, rewind, undo, out-of-loops, overclock
src/game/level.ts          ASCII map -> chamber schema;  data/chambers.ts (24 chambers + solutions), gadgets.ts, locales.ts
src/game/Bot.ts            ScriptDriver for verified solutions (tests, attract mode, preview recording)
src/game/DailyGenerator.ts seeded daily vault generator (bot-verified)
src/sdk/CrazyGamesAdapter.ts SDK v3 wrapper with stub/fallbacks (ads, data, settings, locale, happytime)
src/ui/                    CanvasRenderer (arena, echoes, timeline, FX), ModalManager
scripts/                   zip_release, covers, store videos (make_store_assets + store_tool/store_lib)
tests/                     simulation suite, e2e suite, static server
```
Save key: `echo_heist_save_v1` (via `SDK.data`, localStorage fallback).
