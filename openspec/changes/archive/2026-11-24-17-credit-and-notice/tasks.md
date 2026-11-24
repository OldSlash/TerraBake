# Tasks

## 1. Branch

- [x] 1.1 Create the branch `change/17-credit-and-notice` from `change/16-fetch-retries`
  (change 16 is committed there and not merged into `main`); verify `git log -1` shows the
  change 16 commit and `git status` lists nothing changed besides this OpenSpec change.

## 2. Viewer

- [x] 2.1 In `viewer/index.html` hide the strip by default and add the button in the
  bottom-right corner; in `viewer/main.js` show the strip and no button with `?still=1`,
  and otherwise let the button show and hide the strip; verify both scenarios of the
  viewer delta in a browser on the Tokyo file, with and without `?still=1`, and that the
  console shows no errors.
- [x] 2.2 Describe the button and the strip in screenshot mode in the viewer part of
  `docs/ARCHITECTURE.md` (the page, `?still=1`), and change "the viewer shows the credit"
  in the ODbL rule of `AGENTS.md`; verify no tracked file links to an ignored one.

## 3. Notice

- [x] 3.1 Drop the summary of the bake's steps from `notice_text` in
  `src/citybake_cli/bake.py`; extend `test_notice_holds_every_item_and_counts_add_up` in
  `tests/test_bake.py` so that "How this file was made" holds the tool line, the settings
  line and the credits-page line and nothing else; verify the test passes.
- [x] 3.2 Update the notice item in the bake outputs of `docs/ARCHITECTURE.md`; verify it
  lists what the notice now holds.

## 4. Licence statement

- [x] 4.1 In `DATA-LICENSE.md` drop the sentence that calls the notice the description
  share-alike asks for, add the rule that city files are never encrypted or locked and
  travel with their notice, and replace "Anyone who shows a baked file…" with where a
  shown map is credited and the offer of the file when it is not handed on; verify both
  scenarios of the licensing delta by reading the file.

## 5. Verification

- [x] 5.1 Record the SHA-256 of every city file in `data/baked/`, bake every area again,
  and verify every city file has the same SHA-256 and every notice ends with the new
  "How this file was made"; record it in `acceptance.md`.
- [x] 5.2 Serve the repository, run `node viewer/tools/shoot.mjs --all --run 17/all
  --compare data/screens/accepted/15`; verify no view fails and no pixel differs above the
  strip; look at every picture and fill one row per view in `acceptance.md`.
- [x] 5.3 Run `ruff format --check`, `ruff check`, `pyright`, `pytest` and
  `node --test "viewer/**/*.test.mjs"`; verify all five exit 0 and record the results in
  `acceptance.md`.
- [x] 5.4 List in `acceptance.md` what was not tested (at least: Linux; browsers other than
  the installed Edge or Chrome; the button by keyboard or touch; a game showing the
  credit).

## Workflow follow-up

- When the owner says so: one commit on the branch with the code, the docs and this change
  archived.
