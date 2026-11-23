# Tasks

## 1. Branch

- [x] 1.1 Create the branch `change/04-city-file-format` from `main` after
  `change/03-format-measurement` is merged; verify `git log -1` shows the `main` tip and
  `git status` lists nothing changed besides the OpenSpec changes not yet committed.

## 2. The layout, before any code

- [x] 2.1 Add the layout of the form the owner chose to `specs/city-file-format/spec.md`
  as ADDED requirements, following design.md and the change 03 numbers: every field,
  type, order, encoding, limit and checksum; verify that every point of the format-neutral
  requirements has a layout answer.
- [ ] 2.2 Present the completed spec to the owner and get it accepted; verify by
  recording the acceptance in `acceptance.md`. No writer code before this.
- [x] 2.3 Delete the prototype of the form not chosen from `experiments/format-bench/`;
  verify the harness still runs for the chosen form.

## 3. Python writer and reader

- [x] 3.1 Implement the writer in `citymap` from the spec; verify that a hand-built city
  writes without error and that its header holds every required fact.
- [x] 3.2 Implement the reader into flat arrays with `CityFileError`, the limits and the
  checksum checks; verify read-back of the hand-built city equals what was written.
- [x] 3.3 Implement the canonical dump and `citybake dump <file>`; verify the notation
  rules of the spec, including the hexadecimal floats, with a test.

## 4. Golden files and randomized tests

- [x] 4.1 Write the golden file assembled byte by byte from the spec, and its dump by
  hand; verify the Python reader prints exactly that dump.
- [x] 4.2 Write the other golden cities (every header field, a hole, several outer
  rings, the whole-map block, an unknown code) with hand-written dumps; verify each.
- [x] 4.3 Add the test that fails when the writer's bytes for a golden city change;
  verify it fails after a deliberate one-byte change to the writer's output.
- [x] 4.4 Add randomized write-and-read-back tests and the damaged-variant tests with
  fixed seeds; verify that only `CityFileError` is ever raised and that a failing seed
  is printed.

## 5. The independent reader

- [x] 5.1 Copy `fzstd` 0.1.1 (and for Parquet `hyparquet` 1.33.1,
  `hyparquet-compressors` 1.1.3, `hysnappy` 1.1.1) into `viewer/vendor/<name>/` with
  their licence files and a `source.json` each; verify the licence test of group 7
  passes.
- [x] 5.2 Write `viewer/reader.js` from the spec alone, without reading the Python code;
  verify with `node --test "viewer/**/*.test.mjs"` on the golden files.
- [x] 5.3 Write `viewer/tools/dump.mjs`; verify it prints the hand-written dump of every
  golden file and rejects every damaged variant with exit code 1.

## 6. Conformance

- [x] 6.1 Add the conformance test that dumps every golden file and every city file in
  `data/baked/` with both readers and compares; verify it passes on the golden files and
  fails with the file and first differing line when one dump is altered by hand.

## 7. Checks and documents

- [x] 7.1 Add the vendored-library licence test; verify it fails for a folder without a
  licence file.
- [x] 7.2 Add `node --test "viewer/**/*.test.mjs"` to the checks in `AGENTS.md`; verify the command
  runs as written.
- [x] 7.3 Update `docs/ARCHITECTURE.md`: the format, the two readers, the dump and the
  conformance check; verify it links only to files in git.

## 8. Verification and acceptance

- [x] 8.1 Run `ruff format --check`, `ruff check`, `pyright`, `pytest` and
  `node --test "viewer/**/*.test.mjs"`; verify all five exit 0.
- [x] 8.2 Complete `acceptance.md`: the owner's acceptance of the spec, the check results,
  the golden files with both readers' results, and the damaged-variant counts per reader.
- [x] 8.3 List in `acceptance.md` what was not tested (at least: Linux; reading in a
  browser, which change 06 does; files larger than the five areas).

## Workflow follow-up

- When the owner says so: one commit on the branch with the code, the docs and this
  change archived (its folder moved to `openspec/changes/archive/<date>-04-city-file-format`,
  its delta specs merged into `openspec/specs/`), then
  `git merge --no-ff --log change/04-city-file-format` into `main`.
