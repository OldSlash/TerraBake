# Tasks

## 1. Branch

- [x] 1.1 Create the branch `change/05-bake-buildings` from `main` after
  `change/04-city-file-format` is merged; verify `git log -1` shows the `main` tip and
  `git status` lists nothing changed besides the OpenSpec changes not yet committed.

## 2. Pipeline

- [x] 2.1 Implement the input checks (manifest, hashes, columns) in `citybake_cli`;
  verify with tests on a fixture fetch that a wrong hash and a missing column each stop
  the bake with the release, file and column named, and nothing is written.
- [x] 2.2 Implement the layer registry and the pipeline in the fixed order of steps;
  verify with a test layer that every step runs once per feature in that order.
- [x] 2.3 Implement block assignment and Morton order with id tie-break; verify with a
  test of two buildings with equal codes.
- [x] 2.4 Implement `citybake bake <area>` with `--layers` and `--ids`; verify on a
  fixture that the three outputs and, with `--ids`, the side file are written.

## 3. Building rules

- [x] 3.1 Implement keep and drop rules (underground, outside, minimum area) and the
  closing of small holes; verify each rule and its counted reason with tests.
- [x] 3.2 Implement the height chain, its source codes, the lower height and the parts
  flag, with the class defaults in `bake.toml`; verify each scenario of the spec.
- [x] 3.3 Implement the group code mapping; verify every table entry with a test.
- [x] 3.4 Add the building layer to the format: writer, Python reader, `reader.js`,
  dumps and a golden file with a building of every height source; verify both readers
  print its hand-written dump.

## 4. Report and stats

- [x] 4.1 Implement the report: accounting, building figures, sizes, step times, memory,
  settings, release, version; verify with a test that counts add up and sizes sum to the
  file size.
- [x] 4.2 Implement `citybake stats <file>`; verify it equals the report's size section
  on a fixture.

## 5. Licence outputs

- [x] 5.1 Write the attribution table from Overture's attribution page, read on the day,
  with the page's address and the date in the file; verify every dataset that change 02
  counted is in it.
- [x] 5.2 Build the attribution line and the licence field from the kept features'
  sources; stop on an unknown dataset; verify both scenarios with tests.
- [x] 5.3 Write the notice file; verify on a fixture that it holds every item of the spec
  and that its counts add up.

## 6. Real areas

- [x] 6.1 Bake all five areas; verify each bake exits 0 and each report's counts add up.
- [x] 6.2 Bake each area a second time; verify the two city files have the same SHA-256.
- [x] 6.3 Run the conformance check on all five baked files; verify both readers give
  identical dumps.
- [x] 6.4 Update `docs/ARCHITECTURE.md` (pipeline, layer registry as extension point,
  report) and the commands in `AGENTS.md`; verify the commands run as written.

## 7. Verification and acceptance

- [x] 7.1 Run `ruff format --check`, `ruff check`, `pyright`, `pytest` and
  `node --test "viewer/**/*.test.mjs"`; verify all five exit 0 with real-data tests run.
- [x] 7.2 Write `acceptance.md`: the check results; per area the buildings read, written
  and dropped by reason, the height sources, the file size and bytes per building, the
  bake time and memory; the reproducibility and conformance results; the sources named
  in each notice.
- [x] 7.3 List in `acceptance.md` what was not tested (at least: Linux; the picture,
  which change 06 judges; building parts; a release with a new dataset).

## Workflow follow-up

- When the owner says so: one commit on the branch with the code, the docs and this
  change archived (its folder moved to `openspec/changes/archive/<date>-05-bake-buildings`,
  its delta specs merged into `openspec/specs/`), then
  `git merge --no-ff --log change/05-bake-buildings` into `main`.
