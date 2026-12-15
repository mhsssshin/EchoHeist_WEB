# Echo Heist: Crew of One

A time-loop co-op arena shooter for the web (HTML5, TypeScript, Canvas 2D, CrazyGames SDK v3).
You get **10 seconds** to break a vault core. You are never strong enough alone. When the loop ends (or you press
REWIND), your run becomes an **echo** that fights beside you in the next loop. Echoes replay your exact path and keep
shooting, and they can be shot down too. Loop by loop you build a crew of yourselves until the core cracks.

![Gameplay](docs/screens/gameplay_c24_1920x1080.png)

- 24 vaults in 4 sectors + a Daily Vault (3 stages from the `YYYYMMDD` seed)
- Simple controls: move, and DASH (invulnerable mid-dash). Shooting is automatic at the nearest target in line of sight
- Threats that make the crew cooperate: turrets, drone swarms, **shield pylons** (the core is immune while one stands),
  **guards** (frontal shield, flank them), drone **factories**, **bombers**, sweeping **laser sentries**, cores that fire back
- Upgrades (Cipher Shards): Power Cell, Rapid Fire, Armor Plating, Quick Dash. Echoes keep the gear they were recorded with
- 100% deterministic 60 Hz fixed-step simulation: identical at 30/60/144/165/240 Hz
- English + Korean (auto from the CrazyGames locale), keyboard / mouse / touch

## v2.0: redesign after the CrazyGames review

v1.x was a slow, precise stealth puzzle (pads, doors, lasers, 8 s routes). CrazyGames declined it on overall quality.
v2 keeps only the core idea, **cooperating with your past selves through rewind**, and rebuilds the rest around a
faster, more readable action loop:

| | v1 (8-Second Loop) | v2 (Crew of One) |
|---|---|---|
| Goal | sneak a data vault to the exit | break the vault core within one 10 s loop |
| Verb | precise routes, gadget timing | move + dash, auto-fire |
| Echoes | hold pads / block lasers | fight with you, draw enemy fire, can go down |
| Failure | touch a laser → loop restarts | going down still adds your run to the crew |
| Difficulty | find the one solution | more loops = more firepower; stars for par |
| Progression | 4 gadgets | 4 upgrades |

The first seconds are self-explanatory: you walk toward the core and your gun fires on its own. The core HP bar barely
moves, the objective pill says *"Not enough alone? Press REWIND"*, and in loop 2 your echo is shooting beside you.

**Balance is proven by machine.** `src/game/Bot.ts` is an AutoPilot that plays like a decent player: it picks posts
near pylons or the core, flanks guards, dodges bolts, avoids drones and beams, and dashes through hits.
`scripts/tune_vaults.mjs` measures how much core damage the AutoPilot crew deals per loop and sets each vault's
core HP between the damage of `par−1` and `par` loops. `npm test` then checks every vault against the bot:
- it clears in **exactly par** loops at Lv.0 gear;
- it **cannot** clear in par−1 loops, so echoes are required;
- it still clears with maxed upgrades.

The same AutoPilot runs the title-screen demo, the daily-vault verification and the preview videos.

## Play locally
```bash
npm install
npm run dev            # http://localhost:5173
```
Controls: WASD / arrows move · Space / Shift / click = dash · R/E = rewind · Z/Backspace = undo last echo ·
P/Esc = pause · M = mute. Touch: left joystick, DASH button, top-bar buttons.

URL flags (development only, never set by the game): `?nosdk=1` skip the CrazyGames SDK, `?test=1` expose `window.__eh`
test hooks and unlock all vaults, `?manual=1` frames advanced by tests, `?adfast=1` instant fake ads.

## Build and release
```bash
npm run build          # tsc --noEmit + vite build -> dist/ (relative paths, base './')
npm run release        # build + scripts/zip_release.mjs -> release/echo-heist-web-v2.0.0.zip
npm run release:single # build + scripts/single_html.mjs -> release/single_ready/index.html (one self-contained file)
```
`zip_release.mjs` puts `index.html` at the zip root, rejects absolute asset paths and checks the CrazyGames limits
(≤ 20 MB initial download, ≤ 1,500 files). It is pure Node (no `zip` CLI), so it runs on Windows too.
The zip is committed: upload `release/echo-heist-web-v2.0.0.zip` as the HTML5 build on the CrazyGames developer portal.
If a portal takes a single `index.html` instead of a zip, upload `release/single_ready/index.html` (also committed):
the game script and stylesheet are inlined and the font is a base64 `data:` URI, so it needs no other file. Only the
CrazyGames SDK `<script>` stays external, and the Chakra Petch OFL licence travels inside the file as a comment.
`single_html.mjs` fails if anything else is still referenced by URL; e2e E23 boots that file alone and clears vault 01.

## Tests
```bash
npm test               # node: 24-vault balance (par / par-1 / maxed), daily vaults, frame-rate determinism, echo replay, 15 mechanics
npm run test:e2e       # headless Chromium vs dist/ (run `npm run build` first): 24 tests — onboarding, keyboard clear of vault 01,
                       # going down, upgrades + v1 save migration, out-of-loops/overclock, ads/adblock fallbacks, 4 QA resolutions,
                       # mobile joystick + dash, save (incl. corrupt daily fields), SDK call log, locale, mute, real SDK,
                       # the single-file bundle booting on its own
node tests/e2e_extra.mjs  # 11 edge cases: all 24 vaults through the real game, daily stages, render cost, input spam,
                       # pause during rewind, resize, corrupt saves, overflow, mobile flow, tap after joystick, keyboard Enter
node scripts/tune_vaults.mjs [ids] [--write]   # per-loop crew damage and suggested core HP
```
Reports: `tests/sim-report.json`, `tests/e2e-report.json`; screenshots: `docs/screens/`. QA mapping: `docs/QA_CHECKLIST.md`.
Playwright needs Chromium (`npx playwright install chromium`), or set `CHROME=<path to an installed Chrome>`.

## Store assets
`store_assets/`: covers (1920×1080, 800×1200, 800×800), preview videos (1920×1080, 1080×1620) and `listing.md`
(title, descriptions, controls, tags, category, submission settings).
```bash
npm run covers                 # covers from a real AutoPilot crew moment (scripts/cover_entry.ts)
npm run build
npm run store_assets           # both preview videos (scripts/make_store_assets.mjs; set CHROME=<path to Chrome>)
```
The videos are real gameplay from `dist/` in real time, driven by the AutoPilot crew (`?test=1` only), encoded in the
browser with WebCodecs (H.264) and muxed by `mp4-muxer`, so no ffmpeg is needed. Storyboard:
1. vault 01 alone;
2. loop 2 with the first echo;
3. the crew splitting up on shield pylons;
4. six selves breaking Omega Core.

![Landscape cover](store_assets/cover_landscape_1920x1080.png)

## Structure
```
index.html                 SDK v3 script tag + DOM HUD/modals shell
src/main.ts                Game: screens, HUD, modals, ads flow, save, daily vault, crew replay, test hooks
src/core/                  Engine (60 Hz FixedStepper, letterboxed 16:9 stage), InputManager, AudioManager (Web Audio SFX + music), SaveManager
src/game/Simulation.ts     deterministic tick simulation: agents + echoes, auto-fire, enemies, bullets, core, pylons, waves
src/game/EchoRecorder.ts   loop recording, rewind/down -> echo, undo, out-of-loops, overclock
src/game/level.ts          ASCII map -> vault schema;  data/chambers.ts (24 vaults), upgrades.ts, locales.ts
src/game/Bot.ts            AutoPilot crew (balance tests, title demo, daily verification, preview videos)
src/game/DailyGenerator.ts seeded daily vault generator (core HP from measured crew damage, bot-verified)
src/sdk/CrazyGamesAdapter.ts SDK v3 wrapper with stub/fallbacks (ads, data, settings, locale, happytime)
src/ui/                    CanvasRenderer (arena, crew, enemies, timeline, FX), ModalManager
scripts/                   zip_release, covers, store videos (make_store_assets + store_tool/store_lib), tune_vaults
tests/                     simulation suite, e2e suites, static server
```
Save key: `echo_heist_save_v2` (via `SDK.data`, localStorage fallback). A v1 save is migrated once: Shards carry over
(+10 per old clear), plus language and mute.
