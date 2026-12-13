# Echo Heist: Crew of One — CrazyGames QA checklist

Verified 2026-12-13 (v2.0.0) on the production build (`npm run release`) with three suites:
- `npm test`: node simulation suite, results in tests/sim-report.json.
- `npm run test:e2e`: 21 headless-Chromium tests against dist/, results in tests/e2e-report.json, screenshots in docs/screens/.
- `node tests/e2e_extra.mjs`: 11 edge cases.

Status: ✅ verified automatically · 👁 verified by review · ⏳ to confirm on CrazyGames after upload.

| # | Item | Status | How it was verified |
|---|---|---|---|
| 1 | Initial download ≤ 20 MB, total ≤ 250 MB, ≤ 1,500 files, all paths relative (`./`) | ✅ | `scripts/zip_release.mjs` checks the limits and fails the release otherwise.<br>dist = **5 files, 159.8 KB**; zip 60.1 KB with `index.html` at the zip root. Vite `base: './'`.<br>E2E **E19**: no non-relative or external URLs, no `<a>` links, no fullscreen API use. |
| 2 | Game feel and fairness: the core loop is understood and every level is beatable | ✅ | `npm test` §1: for all 24 vaults the AutoPilot crew:<br>• clears in **exactly par** loops at Lv.0 gear;<br>• **cannot** clear in par−1 loops (echo co-op is required);<br>• still clears with maxed upgrades.<br>Max loops = par + 2.<br>**X1**: all 24 vaults clear through the real game loop and renderer with zero errors. |
| 3 | 60 Hz and 144 Hz give tick-identical results | ✅ | `npm test` §3: the same tick inputs give identical per-tick state on vaults 1, 6, 9, 12, 16, 18, 21 and 24, at 30/60/144/165/240 Hz and with 50–200 Hz jitter.<br>§4: an echo recorded at 144 Hz replays identically at 60/144/165 Hz.<br>§5: 15 mechanics checks pass (auto-fire range and LOS, pylons, guard shields, dash i-frames, echoes fighting and going down, bombers, factories, sentries, timer, undo/overclock, solid core). |
| 4 | At 821×462, 907×510, 1920×1080, 800×450 the bottom timeline and buttons never overlap or clip | ✅ | E2E **E14**: at all four sizes the timeline ends before the dash panel, every HUD control is inside the viewport, and the Upgrades sheet needs no scroll.<br>**E13**: touch controls fit inside 800×450; the dash button is 93 px. |
| 5 | One click in; understandable within 10 s without reading | ✅ 👁 | **E1**: title → PLAY → vault 01 in one click (`gameplayStart` fired).<br>**E2**: walking into range is enough, because shooting is automatic. Loop 1 alone dents the core; loop 2 with the echo breaks it (3 stars, 50 Shards).<br>**E21**: the objective pill walks vault 01 step by step (move → stay near the core → *not enough alone? press REWIND* → *your echo repeats the last run — now you are two*). New threats get a one-line tip.<br>The title screen runs a live AutoPilot crew demo and a 3-step how-to strip. |
| 6 | No custom fullscreen button, external game links or app-store links | ✅ | **E19**: `fullscreen=false anchors=false externalUrls=` (none). |
| 7 | English UI by default; content | ✅ 👁 | **E11**: `en`/`fr-FR` → English, `ko-KR` → Korean. **X8**: no Korean overflow.<br>Content: shooting security robots, turrets and a vault core; no humans, no blood. Going down only ends the current loop, and the run still joins the crew (**E4**). |
| 8 | AdBlock / Basic Launch (ads off): no freeze, no dead buttons | ✅ | **E8**: rewarded `adError` on Overclock → "Ad unavailable — try again later", spinner hidden, retry works.<br>**E9**: with AdBlock the ad button is disabled with the note, the Shards Overclock works, and NEXT continues with no midgame call.<br>**E10**: a midgame `adError` continues to the next vault.<br>**E18**: tab blur pauses and resumes cleanly. |
| 9 | Rewarded offers show non-ad options at the same size, immediately | ✅ | **E6**: out-of-loops choices are equal size and shown at once (268×64 ×3, 409×64 ×2); no midgame right after an Overclock.<br>**E7**: no ads on pause, settings or Upgrades; midgame only on NEXT VAULT, every 2–3 vaults. |
| 10 | CrazyGames Preview Tool logs `loadingStart/Stop`, `gameplayStart/Stop`, `requestAd`, `SDK.data` without errors | ✅ ⏳ | **E20** loads the real SDK v3 script (local environment). It logs `loadingStart, init:local, data.getItem, loadingStop, gameplayStart, gameplayStop, requestAd:rewarded, adStarted, adFinished…` with zero page errors.<br>Still to do: run the uploaded build in the CrazyGames **Preview / QA tool**. |

## Other checks run
- Daily Vault: 14 sample days × 3 stages, generated identically twice. Each stage's core HP comes from measured crew damage, and each stage is bot-cleared within par (npm test §2). **E16** plays a full daily vault, claims once, streak = 1.
- Save:
  - **E2** writes stars, best loops and Shards.
  - **E17**: upgrades persist across reload and a maxed stat shows MAX.
  - **E5**: upgrades bought from the pause menu apply to the next loop, and a v1 save migrates (Shards + 10 per old clear).
  - **X7**: corrupt or foreign saves never brick the game.
  - **E12**: mute persists and follows the SDK `muteAudio` setting.
- Input:
  - **E3**: Space, arrows and Backspace never scroll the page.
  - **X4**: mashing every key in every phase leaves the game playable.
  - **X9/X10**: the touch joystick, DASH, REWIND and modal taps all land once.
- Performance: **X3** measures about 1–2 ms per frame at 1920×1080 on the heaviest vaults.
- Crew Replay re-simulates the winning loop deterministically (**E15**).
- Test-only URL flags (`?test=1`, `?manual=1`, `?nosdk=1`, `?adfast=1`) are never set by the game.
