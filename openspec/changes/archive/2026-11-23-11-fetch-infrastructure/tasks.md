# Tasks

## 1. Branch

- [x] 1.1 Create the branch `change/11-fetch-infrastructure` from `main`; verify `git log -1`
  shows the `main` tip and `git status` lists nothing changed besides the OpenSpec changes
  not yet committed.

## 2. Fetch

- [x] 2.1 Add `infrastructure` (theme `base`) to the fetch's type table with a JSON copy of
  `sources`, and its SQL file; extend the synthetic release of the tests with an
  infrastructure file in the real column types; verify with a test that a fetch writes
  ten files and the manifest lists ten types.
- [x] 2.2 Add the JSON copies of `connectors` and `access_restrictions` to the segment SQL
  and of `source_tags` to the land use SQL, with the synthetic files; verify with a test
  that a fetched segment file has eight JSON text columns, a land use file a copy of
  `source_tags`, and that the copies parse back to the nested values.
- [x] 2.3 Update the fetch section of `docs/ARCHITECTURE.md` (ten types, the new copies);
  verify it links only to files in git.

## 3. Inspection

- [x] 3.1 Add the queries for barrier counts, walls along moats and other infrastructure
  counts; verify each scenario of the delta spec on the synthetic release (a wall within
  5 m of a moat counted, one 6 m away not).
- [x] 3.2 Add the counts of one-way roads and of indoor and covered flags; verify on the
  synthetic release that a backward restriction with a mode condition is not counted as
  one-way.
- [x] 3.3 Add the list of land use features tagged `historic=castle`; verify on the
  synthetic release.

## 4. Fetch again and report

- [x] 4.1 Run `citybake fetch --all --force`; verify every manifest names the same release
  and lists ten types, and record the time and bytes per type.
- [x] 4.2 Run `citybake inspect --all`; verify every `inspection.json` holds the new sections.
- [x] 4.3 Add a section to `docs/reports/M0-data.md` with the new counts per area (release,
  machine and date stated); verify every number in it comes from an `inspection.json`.
- [x] 4.4 Add the confirmed facts to the facts list of `AGENTS.md` (one-way in
  `access_restrictions`, the barrier classes, castle walls mapped as retaining walls,
  `historic=castle` in land use tags); verify each names where it was confirmed.

## 5. Bake and pictures

- [x] 5.1 Bake all five areas; if the release did not change, verify each city file's
  SHA-256 equals the one before the fetch; if it changed, verify both readers agree
  (`pytest` conformance) on every file.
- [x] 5.2 If the release changed: shoot every view, compare with
  `data/screens/accepted/10/`, look at every image, explain each difference in
  `acceptance.md` and copy the accepted images to `data/screens/accepted/11/`; verify one
  row per view in `acceptance.md`.

## 6. Verification

- [x] 6.1 Run `ruff format --check`, `ruff check`, `pyright`, `pytest` and
  `node --test "viewer/**/*.test.mjs"`; verify all five exit 0 and record the results in
  `acceptance.md`.
- [x] 6.2 List in `acceptance.md` what was not tested (at least: Linux; infrastructure
  classes that no planned change uses; whether ids of infrastructure features are stable
  between releases).

## Workflow follow-up

- The owner looks at the data report section before the commit.
- When the owner says so: one commit on the branch with the code, the docs and this change
  archived, then `git merge --no-ff --log change/11-fetch-infrastructure` into `main`.
