# Tasks

## 1. Branch

- [x] 1.1 Create the branch `change/10-poc-wrap-up` from `main` after
  `change/09-bake-green-areas` is merged; verify `git log -1` shows the `main` tip and
  `git status` lists nothing changed besides this change.

## 2. Clean run

- [x] 2.1 Move `data/baked/` aside and bake all five areas from their raw files with the
  current settings; verify every bake exits 0 and every report's counts add up.
- [x] 2.2 Compare each new city file with the file accepted in change 09; verify the
  SHA-256 values are equal, or explain each difference by a fix made after change 09.
- [x] 2.3 Run the conformance check on all five files; verify both readers agree.

## 3. Final visual acceptance

- [x] 3.1 Shoot every named view of every area with all layers, and with the layer sets
  of changes 06 to 09 for regression; verify the automatic checks pass and the
  regression differences are zero or explained.
- [x] 3.2 Look at every screenshot and judge it against the general checks and all items
  of its area; verify by one row per view in `acceptance.md`.
- [x] 3.3 Fix only what the clean run shows broken, re-run 2 and 3 for the affected
  areas, and record every fix; verify the final table has no failing view without an
  owner-accepted known issue.

## 4. Numbers

- [x] 4.1 Collect per area, from the bake reports: file size per layer, bytes per
  building, per building vertex, per line vertex and per square kilometre, bake time per
  step, peak memory; verify each number against its report.
- [x] 4.2 Collect per area, from `shots.json`: time to ready, frame rate, draw calls,
  triangles and uploaded bytes at the overview; verify each against its file.
- [x] 4.3 Profile the Tokyo bake with `cProfile` and give the share of time in Python
  itself per step, next to the share measured in change 03; verify the profile file is
  kept with the numbers.

## 5. The report

- [x] 5.1 Keep one accepted screenshot per named view as `<area>-<view>.png` on the
  owner's machine, out of git (`.gitignore` hides report pictures); verify each shows the
  credit line.
- [x] 5.2 Write `docs/reports/POC-result.md`: the machine and the release; per area the
  numbers, and the commands that make the pictures; what went wrong and the known issues; the licence position
  (ODbL share-alike for baked files and its open question for a game; what is owed when
  the tool with GEOS is handed on); the v1 requirement list (partial loading, levels of
  detail, picking, the road graph, building parts, terrain, better heights, places,
  Linux support); a recommendation with its reason on the Rust rewrite, on v1 and on when
  Linux support starts; verify every number comes from a file named in the report and
  every link points to a file in git.
- [x] 5.3 Update `docs/ARCHITECTURE.md` and the status in `README.md`; verify they match
  the code as it stands.

## 6. Verification and acceptance

- [x] 6.1 Run `ruff format --check`, `ruff check`, `pyright`, `pytest` and
  `node --test "viewer/**/*.test.mjs"`; verify all five exit 0 with real-data tests run.
- [x] 6.2 Complete `acceptance.md`: check results, clean-run results, conformance and
  regression results, the view table.
- [x] 6.3 List in `acceptance.md` and in the report what was not tested (at least: Linux;
  browsers other than the one used; other machines; releases other than the one fetched;
  areas other than the five).

## Workflow follow-up

- The owner reads the report and takes the three decisions.
- When the owner says so: one commit on the branch with the code, the docs and this
  change archived (its folder moved to `openspec/changes/archive/<date>-10-poc-wrap-up`),
  then `git merge --no-ff --log change/10-poc-wrap-up` into `main`.
