# Tasks

## 1. Branch

- [x] 1.1 Once changes 18 and 19 are committed and archived, create the branch
  `change/20-no-credit-on-screen` from `change/19-road-markings`; verify `git log -1`
  shows the change 19 commit and `git status` lists nothing changed besides this OpenSpec
  change.
- [x] 1.2 Revise this change so that it also modifies the four requirements changes 18 and
  19 added ("Terrain only on request", "Terrain does not change views without it",
  "Markings only on request", "Markings do not change views without them"): their
  comparisons cover the whole picture instead of the part above the credit strip; verify
  `openspec validate 20-no-credit-on-screen --strict` passes.

## 2. Viewer

- [x] 2.1 Remove the strip, the "ⓘ" button and their styles from `viewer/index.html`, and
  from `viewer/main.js` the code that shows them and fills the credit, the terrain credit
  and the hash; keep `window.viewerState.sha256`; update the `?still=1` comment in
  `viewer/params.js`; verify both scenarios of the viewer delta in a browser on the Tokyo
  file, without and with `?still=1` and with `&terrain=1`, and that the console shows no
  errors.
- [x] 2.2 Update the viewer part of `docs/ARCHITECTURE.md` and the ODbL rule in
  `AGENTS.md`; verify neither says the viewer or a screenshot shows the credit.

## 3. Screenshot tool

- [x] 3.1 In `viewer/tools/shoot.mjs` drop the credit-strip check and the strip's top, and
  make `--compare` count differing pixels over the whole picture and fail on any; remove
  `creditStripFilled` from `viewer/tools/png.mjs` and its tests; verify
  `node --test "viewer/**/*.test.mjs"` passes and that `shots.json` still gives each shot's
  SHA-256.
- [x] 3.2 Update the screenshot part of `docs/ARCHITECTURE.md` and the `--compare` note in
  `AGENTS.md`; verify neither mentions the credit strip.

## 4. Verification

- [x] 4.1 Serve the repository and shoot every view without, and with `--terrain` and
  `--markings` as changes 18 and 19 shoot them; compare each plain view with the newest
  accepted set above row 934; verify every view passes the automatic checks, no plain view
  differs above row 934, and no picture shows credit text; look at every picture and fill
  one row per view in `acceptance.md`; copy the plain set to `data/screens/accepted/20/`.
- [x] 4.2 Run `ruff format --check`, `ruff check`, `pyright`, `pytest` and
  `node --test "viewer/**/*.test.mjs"`; verify all five exit 0 and record the results in
  `acceptance.md`.
- [x] 4.3 List in `acceptance.md` what was not tested (at least: Linux; browsers other than
  the installed Edge or Chrome).

## Workflow follow-up

- When the owner says so: one commit on the branch with the code, the docs and this change
  archived.
