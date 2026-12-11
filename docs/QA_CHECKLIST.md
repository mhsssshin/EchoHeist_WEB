# Echo Heist — CrazyGames QA checklist (PRD §9.2)

Verified 2026-12-12 on the production build (`npm run release`) with `npm test` (node simulation suite, tests/sim-report.json)
and `npm run test:e2e` (20 headless-Chromium tests against dist/, tests/e2e-report.json, screenshots in docs/screens/).
Status: ✅ verified automatically · 👁 verified by review · ⏳ to confirm on CrazyGames after upload.

| # | PRD §9.2 item | Status | How it was verified |
|---|---|---|---|
| 1 | Initial download ≤ 20 MB, total ≤ 250 MB, ≤ 1,500 files, all paths relative (`./`) | ✅ | `scripts/zip_release.mjs` checks limits and fails the release otherwise: dist = **5 files, 134.6 KB**; zip 51 KB, `index.html` at the zip root. Vite `base: './'`. E2E **E19**: no non-relative or external URLs in HTML/CSS/JS, no `<a>` links, no fullscreen API use. |
| 2 | 60 Hz and 144 Hz give tick-identical echo movement, pad occupancy and laser blocking | ✅ | `npm test` §3: same tick-indexed inputs give identical per-tick state at 30/60/144/165/240 Hz and with 50–200 Hz jitter on chambers 1, 6, 9, 12, 16, 18, 20, 23, 24. §4: an echo recorded at 144 Hz replays identically at 60/144/165 Hz and matches the recording. §5 mechanics: pad/door, shield-blocks-laser, EMP, FOV, sync terminals, bridge, relay all PASS. |
| 3 | At 821×462, 907×510, 1920×1080, 800×450 the bottom timeline and buttons never overlap or clip | ✅ | E2E **E14**: at all four sizes the timeline ends before the gadget panel (e.g. 821×462: 686 ≤ 692 px), every HUD control is inside the viewport, Gadget Lab needs no scroll. **E13**: touch controls inside 800×450, gadget button 93 px. Screens: docs/screens/*_821x462.png etc. |
| 4 | One click in, echo co-op understandable within 10 s without reading | ✅ 👁 | **E1**: title → PLAY → Chamber 01 in one click (`gameplayStart` fired). **E2**: Chamber 01 teaches with two short in-world labels ("1. STAND ON PAD" → "2. YOUR ECHO HOLDS IT — GRAB VAULT!"); the door visibly opens while the echo stands on the pad; cleared in 2 loops. The title screen runs an attract-mode demo of echoes cooperating. Judged by review of docs/screens/c01_*.png and the preview video. |
| 5 | No custom fullscreen button, external game links or app-store links | ✅ | **E19**: `fullscreen=false anchors=false externalUrls=` (none). No fullscreen toggle exists in the UI. |
| 6 | English UI by default; PEGI 12 (non-violent, no blood) | ✅ 👁 | **E11**: `en`/`fr-FR` → English, `ko-KR` → Korean; unsupported locales fall back to English. Content review: no weapons, combat or blood; being spotted or touching a laser only rewinds the current loop (**E4**). |
| 7 | AdBlock / Basic Launch (ads off): no freeze, no dead buttons | ✅ | **E8**: `adError` on a rewarded hint → "Ad unavailable — try again later", spinner hidden, game resumes. **E9**: ads unavailable → ad button disabled with the note (non-ad options stay active), NEXT goes on to chamber 3 without a midgame call. **E10**: midgame `adError` → continues to the next chamber. **E18**: tab blur pauses and resumes cleanly. |
| 8 | Rewarded offers show SKIP / CLAIM 1× / RESTART at the same size and style as the ad button, immediately | ✅ | **E5**: hint modal, ad button and Shards button both 407×64, `Ad` label + video icon present, no gameplay during the ad. **E6**: out-of-loops modal, all options 266×64 / 407×64 shown at once; no midgame right after the overclock offer. **E7**: no ads on pause, settings or Gadget Lab; midgame only on NEXT CHAMBER every 2–3 chambers. |
| 9 | CrazyGames Preview Tool logs `loadingStart/Stop`, `gameplayStart/Stop`, `requestAd`, `SDK.data` without errors | ✅ ⏳ | **E20** loads the real CrazyGames SDK v3 script (local environment): `loadingStart, init:local, data.getItem, loadingStop, gameplayStart, gameplayStop, requestAd:rewarded, adStarted, adFinished, gameplayStart…` with zero page errors. **E1/E10** cover the stubbed path. Still to do on CrazyGames: run the uploaded build in the developer **Preview / QA tool** and confirm the same events and `SDK.data` saves appear there (needs the Data module enabled). |

## Other checks run
- All 24 chambers clear with their scripted solutions within max loops at gadget Lv.1 and Lv.4, loops = par (npm test §1).
- Daily Seeded Vault: 21 sample days × 3 stages generated identically twice and bot-cleared (npm test §2); E2E **E16** plays a full daily vault, claims once, streak = 1.
- Save/progress: **E2** writes stars/best loops/shards; **E17** gadget unlock and upgrade persist; **E12** mute persists and follows the SDK `muteAudio` setting.
- Input: **E3** Space/arrows/Tab/Backspace do not scroll the page (`preventDefault`).
- Master Replay re-simulates the winning run deterministically (**E15**).
- Test-only URL flags (`?test=1`, `?manual=1`, `?nosdk=1`, `?adfast=1`) are never set by the game; `?test=1` (exposes `window.__eh` and unlocks all chambers) is unreachable in normal play because CrazyGames does not add it.
